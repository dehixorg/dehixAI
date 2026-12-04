'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// service.js reads these when called, so set them before requiring.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-svc-'));
process.env.PROMPTLENS_HOME = path.join(tmp, 'home');
process.env.CLAUDE_PROJECTS_DIR = path.join(tmp, 'projects');
const logs = path.join(process.env.CLAUDE_PROJECTS_DIR, '-proj');
fs.mkdirSync(logs, { recursive: true });
const svc = require('../cli/lib/service');
const line = (c, t) => JSON.stringify({ type: 'user', sessionId: 's', timestamp: t, message: { role: 'user', content: c } });
const SECRET = 'hunter2-private-text';
fs.writeFileSync(path.join(logs, 'a.jsonl'), [line('fix the bug in app.js', '2026-03-01T10:00:00Z'), line(`my secret ${SECRET}`, '2026-03-01T11:00:00Z')].join('\n'));

test('before consent: nothing is read, state says so', async () => {
  const s = svc.state();
  assert.strictEqual(s.consented, false);
  assert.deepStrictEqual(s.supported.map(a => a.id), ['claude-code']);
  assert.ok(s.neverRead.includes('ChatGPT'));
  assert.deepStrictEqual(await svc.tick(), { skipped: 'no-consent' });
  assert.ok(!fs.existsSync(process.env.PROMPTLENS_HOME));
});

test('grant rejects empty, unknown and general-purpose apps', () => {
  assert.throws(() => svc.grant([]), /nothing was enabled/);
  assert.throws(() => svc.grant(['chatgpt']), /cannot be enabled/);
  assert.throws(() => svc.grant('claude-code'), /Invalid/);
  assert.strictEqual(svc.state().consented, false);
});

test('consent click -> tick collects numbers only; second tick adds nothing', async () => {
  const s = svc.grant(['claude-code']);
  assert.strictEqual(s.consented, true);
  const t = await svc.tick();
  assert.strictEqual(t.skipped, null);
  assert.strictEqual(t.kept, 2);
  assert.strictEqual((await svc.tick()).kept, 0);
  assert.strictEqual(svc.summary().prompts, 2);
  const all = fs.readdirSync(process.env.PROMPTLENS_HOME).map(f => fs.readFileSync(path.join(process.env.PROMPTLENS_HOME, f), 'utf8')).join('\n');
  assert.ok(!all.includes(SECRET));
});

test('pause stops collection; resume continues with new prompts', async () => {
  assert.strictEqual(svc.setPaused(true).paused, true);
  fs.appendFileSync(path.join(logs, 'a.jsonl'), '\n' + line('add a jest test for parse.js', '2026-03-02T09:00:00Z'));
  assert.deepStrictEqual(await svc.tick(), { skipped: 'paused' });
  assert.strictEqual(svc.summary().prompts, 2);
  assert.strictEqual(svc.setPaused(false).paused, false);
  assert.strictEqual((await svc.tick()).kept, 1);
  assert.strictEqual(svc.summary().prompts, 3);
});

test('re-granting keeps collected history', () => {
  svc.grant(['claude-code']);
  assert.strictEqual(svc.summary().prompts, 3);
});

test('delete everything removes all local data and consent', async () => {
  const r = await svc.deleteAll();
  assert.strictEqual(r.serverDeleted, null);
  assert.ok(!fs.existsSync(process.env.PROMPTLENS_HOME));
  assert.strictEqual(svc.state().consented, false);
  assert.deepStrictEqual(await svc.tick(), { skipped: 'no-consent' });
});
