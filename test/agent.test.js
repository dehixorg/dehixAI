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
const runWith = (opts, ...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...env, ...(opts.env || {}) }, input: opts.input });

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
  assert.strictEqual(run('consent', 'grant', '--yes', '--app', 'claude-code', '--quiet').status, 0);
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

// ---- per-app consent ----
const SECRET_PROJECT = 'client-secret-project';
const mk = (content, extra = {}) => JSON.stringify({ type: 'user', sessionId: 'a1', timestamp: '2026-02-03T09:00:00Z', message: { role: 'user', content }, ...extra });
function fresh(name) {
  const base = path.join(tmp, name);
  fs.mkdirSync(path.join(base, 'projects', `-home-${SECRET_PROJECT}`), { recursive: true });
  const e = { ...env, PROMPTLENS_HOME: path.join(base, 'home'), CLAUDE_PROJECTS_DIR: path.join(base, 'projects') };
  return { base, e, logs: path.join(base, 'projects', `-home-${SECRET_PROJECT}`) };
}

test('consent box: ticks each app, then needs YES; declining everything enables nothing', () => {
  const { e } = fresh('box');
  const go = (input, ...a) => spawnSync(process.execPath, [CLI, 'consent', 'grant', ...a], { encoding: 'utf8', env: e, input });
  const no = go('n\n');
  assert.notStrictEqual(no.status, 0);
  assert.match(no.stdout, /Allow PromptLens to read Claude Code on this computer\? \[y\/N\]/);
  assert.ok(!fs.existsSync(e.PROMPTLENS_HOME));
  assert.notStrictEqual(go('y\nno\n').status, 0, 'anything but YES must not enable');
  assert.ok(!fs.existsSync(e.PROMPTLENS_HOME));
  assert.notStrictEqual(go('').status, 0, 'end of input must not hang or enable');
  assert.strictEqual(go('y\nYES\n').status, 0);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(e.PROMPTLENS_HOME, 'consent.json'), 'utf8')).apps, ['claude-code']);
});

test('general-purpose apps cannot be granted; --yes needs --app', () => {
  const { e } = fresh('general');
  const go = (...a) => spawnSync(process.execPath, [CLI, 'consent', 'grant', ...a], { encoding: 'utf8', env: e });
  assert.match(go('--yes', '--app', 'chatgpt').stderr, /cannot be enabled/);
  assert.match(go('--yes', '--app', 'nonsense').stderr, /Unknown app/);
  assert.match(go('--yes').stderr, /name the apps/);
  assert.ok(!fs.existsSync(e.PROMPTLENS_HOME));
});

test('ticked app is read whole: every prompt counted, none stored as text, no paths on disk', () => {
  const { e, logs } = fresh('whole');
  fs.writeFileSync(path.join(logs, 's.jsonl'), [
    mk('TypeError in src/app.js, fix it'),
    mk('write a jest test for the parser'),
    mk('No, still wrong, again'),
    mk('what should I cook tonight password hunter2'),
    mk('sub-agent task text', { isSidechain: true }),
    mk('[Request interrupted by user]'),
    mk('<command-name>/model</command-name>'),
    mk([{ type: 'tool_result', content: 'big file' }]),
  ].join('\n'));
  const go = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', env: e });
  assert.strictEqual(go('consent', 'grant', '--yes', '--app', 'claude-code', '--quiet').status, 0);
  const r = go('collect');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /Kept 4 coding prompts; dropped 0 non-coding/);
  const all = fs.readdirSync(e.PROMPTLENS_HOME).map(f => fs.readFileSync(path.join(e.PROMPTLENS_HOME, f), 'utf8')).join('\n');
  for (const secret of ['hunter2', 'cook', 'jest', SECRET_PROJECT, e.CLAUDE_PROJECTS_DIR]) assert.ok(!all.includes(secret), secret);
});

test('an app that is not ticked is never opened; general-purpose exports are skipped', () => {
  const { e, base } = fresh('skip');
  const go = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', env: e });
  assert.strictEqual(go('consent', 'grant', '--yes', '--app', 'claude-code', '--quiet').status, 0);
  // ChatGPT export dropped inside the ticked app's folder, and another passed by hand
  const chat = JSON.stringify([{ id: 'x', mapping: { n: { message: { author: { role: 'user' }, create_time: 1767600000, content: { parts: ['fix this bug in app.js'] } } } } }]);
  fs.writeFileSync(path.join(base, 'projects', 'conversations.json'), chat);
  const manual = path.join(base, 'manual.json'); fs.writeFileSync(manual, chat);
  const r = go('collect', manual);
  assert.match(r.stdout, /Kept 0 coding prompts/);
  assert.match(r.stdout, /Ignored 2 file\(s\) from general-purpose apps/);
  assert.strictEqual(JSON.parse(go('profile', '--json').stdout).totals.prompts, 0);
  // with --no-auto the ticked folder is not touched at all
  fs.writeFileSync(path.join(base, 'projects', 'late.jsonl'), mk('fix the bug in a.js'));
  assert.match(go('collect', '--no-auto').stdout, /Scanned 0 files/);
});

test('old consent (version 2, no apps) is not accepted; store files are private', () => {
  const { e } = fresh('old');
  fs.mkdirSync(e.PROMPTLENS_HOME, { recursive: true });
  fs.writeFileSync(path.join(e.PROMPTLENS_HOME, 'consent.json'), JSON.stringify({ version: 2, grantedAt: 'x' }));
  const go = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', env: e });
  assert.match(go('collect').stderr, /No consent/);
  assert.strictEqual(go('consent', 'grant', '--yes', '--app', 'claude-code', '--quiet').status, 0);
  if (process.platform !== 'win32') {
    assert.strictEqual(fs.statSync(e.PROMPTLENS_HOME).mode & 0o077, 0);
    assert.strictEqual(fs.statSync(path.join(e.PROMPTLENS_HOME, 'consent.json')).mode & 0o077, 0);
  }
});
