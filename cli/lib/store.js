'use strict';
// Local profile store. Everything lives in ~/.promptlens (override: PROMPTLENS_HOME).
// Files: consent.json, salt, state.json, records.jsonl (features only), history.jsonl (one line per run).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const home = () => process.env.PROMPTLENS_HOME || path.join(os.homedir(), '.promptlens');
const file = name => path.join(home(), name);
const ensure = () => fs.mkdirSync(home(), { recursive: true });

function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; }
}
function writeJson(name, value) {
  ensure();
  fs.writeFileSync(file(name), JSON.stringify(value, null, 2));
}
function readJsonl(name) {
  try {
    return fs.readFileSync(file(name), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  } catch { return []; }
}
function appendJsonl(name, items) {
  if (!items.length) return;
  ensure();
  fs.appendFileSync(file(name), items.map(i => JSON.stringify(i)).join('\n') + '\n');
}
function salt() {
  ensure();
  if (!fs.existsSync(file('salt'))) fs.writeFileSync(file('salt'), crypto.randomBytes(16).toString('hex'));
  return fs.readFileSync(file('salt'), 'utf8');
}
const sha = text => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
const keyed = text => crypto.createHmac('sha256', salt()).update(text).digest('hex').slice(0, 16);
function wipe() { fs.rmSync(home(), { recursive: true, force: true }); }

module.exports = { home, readJson, writeJson, readJsonl, appendJsonl, sha, keyed, wipe };
