'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CLI = path.join(__dirname, '..', 'cli', 'index.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-agent-'));
const env = { ...process.env, PROMPTLENS_HOME: path.join(tmp, 'home'), CLAUDE_PROJECTS_DIR: path.join(tmp, 'none') };
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env });

const SECRET_PERSONAL = 'my wife and I had a breakup talk about my therapist';
const SECRET_CODE = 'TypeError in src/app.js when I call parse()';
const lines = [
  { type: 'user', sessionId: 's1', timestamp: '2026-01-05T10:00:00Z', message: { role: 'user', content: SECRET_CODE } },
  { type: 'user', sessionId: 's1', timestamp: '2026-01-05T11:00:00Z', message: { role: 'user', content: SECRET_PERSONAL } },
  { type: 'user', sessionId: 's1', timestamp: '2026-01-05T12:00:00Z', message: { role: 'user', content: 'what should I cook tonight' } },
];
const input = path.join(tmp, 'session.jsonl');
fs.writeFileSync(input, lines.map(l => JSON.stringify(l)).join('\n'));

test('collect refuses to run without consent', () => {
  const r = run('collect', input, '--no-auto');
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /No consent/);
});

test('with consent: keeps coding prompts, drops personal and non-coding ones', () => {
  assert.strictEqual(run('consent', 'grant', '--yes', '--quiet').status, 0);
  const r = run('collect', input, '--no-auto');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /Kept 1 coding prompts; dropped 2 non-coding/);
});

test('stored data contains no prompt text', () => {
  const dir = env.PROMPTLENS_HOME;
  const all = fs.readdirSync(dir).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  for (const secret of [SECRET_CODE, SECRET_PERSONAL, 'cook tonight', 'TypeError', 'wife']) assert.ok(!all.includes(secret), secret);
});

test('running collect again does not double count', () => {
  fs.appendFileSync(input, '\n' + JSON.stringify({ type: 'user', sessionId: 's2', timestamp: '2026-01-06T09:00:00Z', message: { role: 'user', content: 'npm ERR cannot find module express' } }));
  const r = run('collect', input, '--no-auto');
  assert.match(r.stdout, /Kept 1 coding prompts/);
  assert.strictEqual(JSON.parse(run('profile', '--json').stdout).totals.prompts, 2);
  assert.strictEqual(run('history').stdout.trim().split('\n').length, 2);
});

test('schedule dry-run prints a scheduler command', () => {
  const r = run('schedule', 'install', '--dry-run', '--time', '07:30');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, process.platform === 'win32' ? /schtasks/ : /^30 7 \* \* \*/);
  assert.notStrictEqual(run('schedule', 'install', '--dry-run', '--time', '25:99').status, 0);
});

test('revoke deletes everything', () => {
  assert.strictEqual(run('consent', 'revoke', '--quiet').status, 0);
  assert.ok(!fs.existsSync(env.PROMPTLENS_HOME));
  assert.notStrictEqual(run('profile').status, 0);
});
