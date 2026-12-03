'use strict';
// File-based store for the collector (fine for one server / local use; see README for production).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(path.join(dir, 'rows'), { recursive: true });
  }
  get usersFile() { return path.join(this.dir, 'users.json'); }
  rowsFile(id) { return path.join(this.dir, 'rows', `${id}.jsonl`); }
  users() { try { return JSON.parse(fs.readFileSync(this.usersFile, 'utf8')); } catch { return {}; } }
  saveUsers(u) { fs.writeFileSync(this.usersFile, JSON.stringify(u, null, 2)); }

  addUser(name) {
    const users = this.users();
    const userId = crypto.randomBytes(6).toString('hex');
    const token = 'pl_' + crypto.randomBytes(24).toString('base64url');
    users[userId] = { name, tokenHash: sha(token), createdAt: new Date().toISOString(), lastUpload: null };
    this.saveUsers(users);
    return { userId, token };
  }
  findByToken(token) {
    const h = sha(String(token || ''));
    const users = this.users();
    const id = Object.keys(users).find(k => same(users[k].tokenHash, h));
    return id ? { userId: id, ...users[id] } : null;
  }
  rows(id) {
    try { return fs.readFileSync(this.rowsFile(id), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; }
  }
  addRows(id, rows) {
    const seen = new Set(this.rows(id).map(r => r.id));
    const fresh = [];
    for (const r of rows) if (!seen.has(r.id)) { seen.add(r.id); fresh.push(r); }
    if (fresh.length) fs.appendFileSync(this.rowsFile(id), fresh.map(r => JSON.stringify(r)).join('\n') + '\n');
    const users = this.users();
    users[id].lastUpload = new Date().toISOString();
    this.saveUsers(users);
    return { accepted: fresh.length, duplicates: rows.length - fresh.length };
  }
  deleteUser(id) {
    const users = this.users();
    delete users[id];
    this.saveUsers(users);
    fs.rmSync(this.rowsFile(id), { force: true });
  }
}
module.exports = { Store, sha, same };
