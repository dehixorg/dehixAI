'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { Storage } = require('./storage');
const { features } = require('./filter');
const empty = () => ({ version: 1, salt: crypto.randomBytes(32).toString('hex'), enabled: false,
  paused: false, since: null, history: false, cursors: {}, seen: {}, days: {}, lastSuccess: null });
const total = () => ({ prompts: 0, words: 0, question: 0, correction: 0, code: 0, tasks: {}, languages: {} });
class Engine {
  constructor({ storage = new Storage(), source = path.join(os.homedir(), '.claude', 'projects'), beforeCommit = async () => {} } = {}) {
    this.storage = storage; this.source = source; this.beforeCommit = beforeCommit;
    this.epoch = 0; this.busy = false; this.error = null;
    try { this.data = storage.read() || empty(); } catch { this.data = empty(); this.error = 'Storage corrupt or unsafe. Collection stopped. Delete local data or restore a backup.'; }
  }
  hash(value) { return crypto.createHmac('sha256', this.data.salt).update(value).digest('hex'); }
  valid(epoch) { return epoch === this.epoch && this.data.enabled && !this.data.paused && !this.error; }
  async *files(dir = this.source, budget = { entries: 0 }, depth = 0) {
    if (depth > 8) throw Error('capacity');
    let handle;
    try {
      if (fs.lstatSync(dir).isSymbolicLink()) throw Error('unsafe-source');
      handle = await fs.promises.opendir(dir);
    } catch (e) { if (e.code === 'ENOENT') return; throw e; }
    for await (const entry of handle) {
      if (++budget.entries > 10000) throw Error('capacity');
      if (entry.isSymbolicLink()) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) yield* this.files(file, budget, depth + 1);
      else if (entry.isFile() && entry.name.endsWith('.jsonl')) yield file;
    }
  }
  async grant({ app, history = false }) {
    if (app !== 'claude-code' || typeof history !== 'boolean') throw Error('Unsupported consent');
    if (this.error) throw Error('Storage unavailable');
    if (this.data.enabled) throw Error('Disable source before changing history consent');
    const epoch = ++this.epoch;
    const next = structuredClone(this.data);
    next.enabled = true; next.paused = false; next.history = history; next.since = new Date().toISOString(); next.cursors = {};
    // Explicit consent has now been supplied. Only metadata and a final byte are read for the baseline.
    if (!history) for await (const file of this.files()) {
      if (epoch !== this.epoch) return;
      const stat = await fs.promises.lstat(file);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      let discard = false;
      if (stat.size) {
        const handle = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
        try { const b = Buffer.alloc(1); await handle.read(b, 0, 1, stat.size - 1); discard = b[0] !== 10; } finally { await handle.close(); }
      }
      next.cursors[this.hash(file)] = { offset: stat.size, identity: this.hash(`${stat.dev}:${stat.ino}:${stat.birthtimeMs}`), discard };
    }
    if (epoch !== this.epoch) return;
    this.storage.write(next); this.data = next;
  }
  control(action) {
    ++this.epoch; // Immediately invalidate every outstanding read/commit, before other work.
    if (action === 'delete') {
      this.data = empty();
      try { this.storage.delete(); this.error = null; } catch { this.error = 'Unsafe storage: deletion refused.'; throw Error(this.error); }
      return;
    }
    if (!['pause', 'resume', 'disable', 'revoke'].includes(action)) throw Error('Invalid control');
    if (action === 'disable' || action === 'revoke') this.data.enabled = false;
    if (action === 'pause') this.data.paused = true;
    if (action === 'resume') this.data.paused = false;
    if (this.error) throw Error('Storage unavailable');
    this.storage.write(this.data);
  }
  accept(record, next) {
    if (record?.type !== 'user' || record.message?.role !== 'user' || record.isMeta || record.isSidechain) return;
    const time = new Date(record.timestamp);
    if (typeof record.timestamp !== 'string' || !Number.isFinite(+time) || +time > Date.now() || (!next.history && +time < Date.parse(next.since))) return;
    const content = record.message.content;
    const text = typeof content === 'string' ? content : Array.isArray(content)
      ? content.filter(p => p?.type === 'text' && typeof p.text === 'string').map(p => p.text).join('\n') : '';
    if (/^\s*(?:\[Request interrupted|<command-|<local-command-|Caveat:)/.test(text)) return;
    const f = features(text); if (!f) return;
    const id = this.hash(typeof record.uuid === 'string' ? record.uuid : `${record.timestamp}\0${record.sessionId || ''}\0${text}`);
    if (next.seen[id]) return;
    if (Object.keys(next.seen).length >= 50000) throw Error('capacity');
    next.seen[id] = 1;
    const day = time.toISOString().slice(0, 10);
    const bucket = next.days[day] ||= total();
    bucket.prompts++; bucket.words += f.words;
    for (const key of ['question', 'correction', 'code']) bucket[key] += f[key];
    bucket.tasks[f.kind] = (bucket.tasks[f.kind] || 0) + 1;
    bucket.languages[f.lang] = (bucket.languages[f.lang] || 0) + 1;
  }
  async tick() {
    const epoch = this.epoch;
    if (this.busy || !this.valid(epoch)) return;
    this.busy = true;
    const next = structuredClone(this.data);
    let bytes = 0;
    try {
      for await (const file of this.files()) {
        if (!this.valid(epoch)) return;
        const key = this.hash(file);
        const handle = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
        try {
          const stat = await handle.stat();
          if (!stat.isFile()) continue;
          const identity = this.hash(`${stat.dev}:${stat.ino}:${stat.birthtimeMs}`);
          let cursor = next.cursors[key];
          if (!cursor || cursor.identity !== identity || stat.size < cursor.offset) cursor = { offset: 0, identity, discard: false };
          const length = Math.min(stat.size - cursor.offset, 256 * 1024, 2 * 1024 * 1024 - bytes);
          if (length <= 0) { next.cursors[key] = cursor; continue; }
          const buffer = Buffer.alloc(length);
          const { bytesRead } = await handle.read(buffer, 0, length, cursor.offset); bytes += bytesRead;
          const chunk = buffer.subarray(0, bytesRead);
          let start = 0;
          for (let end = chunk.indexOf(10); end !== -1; end = chunk.indexOf(10, start)) {
            if (!this.valid(epoch)) return;
            if (!cursor.discard) {
              let record; try { record = JSON.parse(chunk.subarray(start, end).toString('utf8')); } catch {}
              if (record) this.accept(record, next);
            }
            cursor.discard = false; start = end + 1;
          }
          // Never retain partial raw text. Reread from its offset on the next pass/restart.
          // An oversized single line is discarded across chunks to guarantee forward progress.
          if (start === 0 && bytesRead === 256 * 1024) { cursor.offset += bytesRead; cursor.discard = true; }
          else cursor.offset += start;
          next.cursors[key] = cursor;
        } finally { await handle.close(); }
        if (bytes >= 2 * 1024 * 1024) break;
        await new Promise(resolve => setImmediate(resolve));
      }
      if (Object.keys(next.cursors).length > 10000) throw Error('capacity');
      await this.beforeCommit();
      if (!this.valid(epoch)) return;
      next.lastSuccess = new Date().toISOString();
      this.storage.write(next); this.data = next;
    } catch {
      if (epoch === this.epoch) { this.error = 'Collection stopped: source, storage, or capacity error. No pending batch saved. Restart after resolving the problem.'; }
    } finally { this.busy = false; }
  }
  summary() {
    const cumulative = total(), weekly = total();
    const today = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    for (const [day, value] of Object.entries(this.data.days)) for (const target of day >= start && day <= today ? [cumulative, weekly] : [cumulative]) {
      for (const key of ['prompts', 'words', 'question', 'correction', 'code']) target[key] += value[key];
      for (const key of ['tasks', 'languages']) for (const [label, count] of Object.entries(value[key])) target[key][label] = (target[key][label] || 0) + count;
    }
    return { cumulative, weekly };
  }
  state() { return { enabled: this.data.enabled, paused: this.data.paused, history: this.data.history,
    since: this.data.since, lastSuccess: this.data.lastSuccess, status: this.error || (this.busy ? 'Collecting' : !this.data.enabled ? 'Consent required / disabled' : this.data.paused ? 'Paused' : 'Waiting for next collection'), ...this.summary() }; }
}
module.exports = { Engine };
