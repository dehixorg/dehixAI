'use strict';
// Reads local export / log files, filters, keeps features only, de-duplicates, updates the profile.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('./store');
const consent = require('./consent');
const { detect, features, buildReport } = require('./analyze');
const { filterPrompt } = require('./filter');
const { classify } = require('./coding');

function walk(target, out = []) {
  let stat;
  try { stat = fs.statSync(target); } catch { return out; }
  if (stat.isDirectory()) {
    for (const n of fs.readdirSync(target)) if (!n.startsWith('.') && n !== 'node_modules') walk(path.join(target, n), out);
  } else if (/\.(json|jsonl)$/i.test(target)) out.push(target);
  return out;
}

// Claude Code writes every session to ~/.claude/projects/**/*.jsonl on the user's own machine.
const claudeCodeDir = () => process.env.CLAUDE_PROJECTS_DIR || path.join(os.homedir(), '.claude', 'projects');

function collect({ paths = [], auto = true } = {}) {
  consent.require();
  const files = [...(auto ? walk(claudeCodeDir()) : []), ...paths.flatMap(p => walk(p))];
  const state = store.readJson('state.json', {});
  const seen = new Set(store.readJsonl('records.jsonl').map(r => r.id));
  const stats = { filesScanned: 0, filesUnchanged: 0, promptsSeen: 0, kept: 0, excludedNonCoding: 0, duplicates: 0, errors: [] };
  const fresh = [];

  for (const f of files) {
    const st = fs.statSync(f);
    const fingerprint = `${st.size}:${Math.floor(st.mtimeMs)}`;
    if (state[f] === fingerprint) { stats.filesUnchanged++; continue; }
    stats.filesScanned++;
    try {
      const { prompts } = detect(fs.readFileSync(f, 'utf8'), path.basename(f));
      for (const p of prompts) {
        stats.promptsSeen++;
        const id = store.sha(`${p.source}|${p.conversationId}|${p.timestamp}|${p.text}`);
        if (seen.has(id)) { stats.duplicates++; continue; }
        if (!filterPrompt(p.text).keep) { stats.excludedNonCoding++; continue; }
        const row = { id, ...features(p), ...classify(p.text), conversationId: store.keyed(`${p.source}|${p.conversationId}`) };
        seen.add(id);
        fresh.push(row);
        stats.kept++;
      }
      state[f] = fingerprint;
    } catch (e) {
      stats.errors.push(`${path.basename(f)}: ${e.message}`);
    }
  }

  store.appendJsonl('records.jsonl', fresh);
  store.writeJson('state.json', state);
  const report = profile();
  store.appendJsonl('history.jsonl', [{
    at: new Date().toISOString(), newPrompts: stats.kept, excludedNonCoding: stats.excludedNonCoding,
    prompts: report.totals.prompts, style: report.style.name, averageWords: report.totals.averageWords,
    correctionPercent: report.totals.correctionPercent, codeBlockPercent: report.totals.codeBlockPercent,
  }]);
  return stats;
}

function profile() {
  consent.require();
  return buildReport(store.readJsonl('records.jsonl'));
}
const history = () => { consent.require(); return store.readJsonl('history.jsonl'); };

module.exports = { collect, profile, history, claudeCodeDir };
