'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const OWNER = 'promptlens-local-v1';
// Production callers cannot supply a path through an environment variable or API.
const defaultRoot = () => path.join(os.homedir(), '.promptlens-local-v1');
class Storage {
  constructor(root = defaultRoot()) { this.root = path.resolve(root); }
  verify() {
    if (path.basename(this.root) !== '.promptlens-local-v1') throw Error('Unsafe storage directory');
    let cursor = this.root;
    while (true) {
      if (fs.existsSync(cursor) && fs.lstatSync(cursor).isSymbolicLink()) throw Error('Unsafe storage link');
      const parent = path.dirname(cursor); if (parent === cursor) break; cursor = parent;
    }
    if (!fs.existsSync(this.root)) return false;
    if (!fs.statSync(this.root).isDirectory()) throw Error('Unsafe storage directory');
    const marker = path.join(this.root, 'owner');
    if (!fs.existsSync(marker) || fs.lstatSync(marker).isSymbolicLink() || fs.readFileSync(marker, 'utf8') !== OWNER) throw Error('Unrecognized storage directory');
    for (const item of fs.readdirSync(this.root, { withFileTypes: true })) {
      if (!['owner', 'state.json', 'state.tmp'].includes(item.name) || !item.isFile() || item.isSymbolicLink()) throw Error('Unexpected storage contents');
    }
    return true;
  }
  create() {
    if (this.verify()) return;
    fs.mkdirSync(this.root, { mode: 0o700 });
    if (process.platform === 'win32') {
      // Fail closed if Windows cannot restrict this directory to the current account.
      execFileSync('icacls.exe', [this.root, '/inheritance:r', '/grant:r', `${os.userInfo().username}:(OI)(CI)F`], { stdio: 'ignore', windowsHide: true });
    }
    fs.writeFileSync(path.join(this.root, 'owner'), OWNER, { mode: 0o600, flag: 'wx' });
  }
  read() {
    if (!this.verify() || !fs.existsSync(path.join(this.root, 'state.json'))) return null;
    try {
      const file = path.join(this.root, 'state.json');
      if (fs.statSync(file).size > 16 * 1024 * 1024) throw Error();
      const envelope = JSON.parse(fs.readFileSync(file, 'utf8'));
      const body = JSON.stringify(envelope.data);
      if (crypto.createHash('sha256').update(body).digest('hex') !== envelope.checksum || envelope.data.version !== 1) throw Error();
      return envelope.data;
    } catch { throw Error('Local storage is corrupt. Collection stopped; close the app and restore a backup or use Delete local data.'); }
  }
  write(data) {
    this.create();
    const body = JSON.stringify(data);
    const text = JSON.stringify({ checksum: crypto.createHash('sha256').update(body).digest('hex'), data });
    if (Buffer.byteLength(text) > 16 * 1024 * 1024) throw Error('Storage capacity reached');
    const tmp = path.join(this.root, 'state.tmp');
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, path.join(this.root, 'state.json'));
  }
  delete() {
    if (!this.verify()) return;
    // No recursive deletion and no caller-supplied paths. Source logs are never targets.
    for (const name of ['state.tmp', 'state.json']) fs.rmSync(path.join(this.root, name), { force: true });
    fs.unlinkSync(path.join(this.root, 'owner')); fs.rmdirSync(this.root);
  }
}
module.exports = { Storage, defaultRoot };
