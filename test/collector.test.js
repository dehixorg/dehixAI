'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createCollector } = require('../collector/app');

const run = promisify(execFile);
const ADMIN = 'admin-secret-token';
const mk = () => createCollector({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pl-col-')), adminToken: ADMIN });
const auth = t => ({ authorization: `Bearer ${t}` });
const goodRow = (id = '0123456789abcdef') => ({ id, source: 'Claude Code', conversationId: 'fedcba9876543210', words: 7, question: false, correction: true, code: false, day: '2026-1-5', hour: 10, weekday: 1, kind: 'debug', lang: 'js' });

async function invite(app, name = 'Asha') {
  const r = await app.inject({ method: 'POST', url: '/api/admin/invites', headers: auth(ADMIN), payload: { name } });
  return r.json();
}

test('admin routes need the admin token (and are off without one)', async t => {
  const app = mk(); t.after(() => app.close());
  assert.strictEqual((await app.inject({ method: 'POST', url: '/api/admin/invites', payload: { name: 'x' } })).statusCode, 401);
  assert.strictEqual((await app.inject({ method: 'GET', url: '/api/admin/users', headers: auth('wrong') })).statusCode, 401);
  const off = createCollector({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pl-col-')), adminToken: '' });
  t.after(() => off.close());
  assert.strictEqual((await off.inject({ method: 'GET', url: '/api/admin/users', headers: auth('') })).statusCode, 503);
});

test('ingest needs a valid user token', async t => {
  const app = mk(); t.after(() => app.close());
  const r = await app.inject({ method: 'POST', url: '/api/ingest', headers: auth('pl_nope'), payload: { rows: [goodRow()] } });
  assert.strictEqual(r.statusCode, 401);
});

test('ingest REJECTS any extra field, so prompt text can never be uploaded', async t => {
  const app = mk(); t.after(() => app.close());
  const { token } = await invite(app);
  for (const bad of [{ ...goodRow(), text: 'my secret prompt' }, { ...goodRow(), source: 'Notepad' }, { ...goodRow(), words: '7' }, { ...goodRow(), id: 'not-a-hash' }, { ...goodRow(), hour: 99 }]) {
    const r = await app.inject({ method: 'POST', url: '/api/ingest', headers: auth(token), payload: { rows: [bad] } });
    assert.strictEqual(r.statusCode, 400, JSON.stringify(bad));
  }
  assert.strictEqual((await app.inject({ method: 'POST', url: '/api/ingest', headers: auth(token), payload: { rows: [goodRow()], note: 'hi' } })).statusCode, 400);
});

test('accepts good rows, de-duplicates, and the admin can read the profile', async t => {
  const app = mk(); t.after(() => app.close());
  const { token, userId } = await invite(app, 'Asha');
  const send = ids => app.inject({ method: 'POST', url: '/api/ingest', headers: auth(token), payload: { rows: ids.map(goodRow) } });
  assert.deepStrictEqual((await send(['0123456789abcdef', '1123456789abcdef'])).json(), { accepted: 2, duplicates: 0 });
  assert.deepStrictEqual((await send(['0123456789abcdef'])).json(), { accepted: 0, duplicates: 1 });
  const me = (await app.inject({ method: 'GET', url: '/api/me', headers: auth(token) })).json();
  assert.strictEqual(me.prompts, 2);
  const profile = (await app.inject({ method: 'GET', url: `/api/admin/users/${userId}/profile`, headers: auth(ADMIN) })).json();
  assert.strictEqual(profile.totals.prompts, 2);
  assert.strictEqual(profile.coding.kindPercent.debug, 100);
  assert.strictEqual((await app.inject({ method: 'GET', url: '/api/admin/users/..%2F..%2Fx/profile', headers: auth(ADMIN) })).statusCode, 400);
});

test('a user can delete everything the server holds about them', async t => {
  const app = mk(); t.after(() => app.close());
  const { token } = await invite(app);
  await app.inject({ method: 'POST', url: '/api/ingest', headers: auth(token), payload: { rows: [goodRow()] } });
  assert.strictEqual((await app.inject({ method: 'DELETE', url: '/api/me', headers: auth(token) })).statusCode, 200);
  assert.strictEqual((await app.inject({ method: 'GET', url: '/api/me', headers: auth(token) })).statusCode, 401);
  assert.deepStrictEqual((await app.inject({ method: 'GET', url: '/api/admin/users', headers: auth(ADMIN) })).json(), []);
});

test('end to end: real CLI -> consent -> connect -> sync -> server profile -> revoke deletes server data', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-col-e2e-'));
  const app = createCollector({ dataDir, adminToken: ADMIN }); t.after(() => app.close());
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  const { token, userId } = await invite(app, 'E2E');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-e2e-'));
  const env = { ...process.env, PROMPTLENS_HOME: path.join(tmp, 'home'), CLAUDE_PROJECTS_DIR: path.join(tmp, 'none') };
  const cli = (...a) => run(process.execPath, [path.join(__dirname, '..', 'cli', 'index.js'), ...a], { env });
  const input = path.join(tmp, 's.jsonl');
  const line = (content, ts) => JSON.stringify({ type: 'user', sessionId: 's1', timestamp: ts, message: { role: 'user', content } });
  fs.writeFileSync(input, [line('TypeError in src/app.js, fix this again', '2026-01-05T10:00:00Z'), line('my wife and I had a breakup talk about my therapist', '2026-01-05T11:00:00Z')].join('\n'));

  await cli('consent', 'grant', '--yes', '--app', 'claude-code', '--quiet');
  await assert.rejects(cli('connect', '--server', 'http://example.com', '--token', token, '--yes'), /https/);
  await assert.rejects(cli('connect', '--server', address, '--token', 'pl_wrong', '--yes'), /401|not accepted/);
  await cli('connect', '--server', address, '--token', token, '--yes', '--quiet');
  const out = await cli('sync', input, '--no-auto');
  assert.match(out.stdout, /Uploaded 1 rows/);

  const profile = (await app.inject({ method: 'GET', url: `/api/admin/users/${userId}/profile`, headers: auth(ADMIN) })).json();
  assert.strictEqual(profile.totals.prompts, 1);
  const onDisk = [path.join(dataDir, 'users.json'), path.join(dataDir, 'rows', `${userId}.jsonl`)].map(f => fs.readFileSync(f, 'utf8')).join('\n');
  for (const secret of ['TypeError', 'app.js', 'wife', 'therapist', 'fix this again']) assert.ok(!onDisk.includes(secret), secret);
  assert.match(onDisk, /"kind":"debug"/);
  assert.match((await cli('sync', input, '--no-auto')).stdout, /Uploaded 0 rows/);

  await cli('consent', 'revoke');
  assert.deepStrictEqual((await app.inject({ method: 'GET', url: '/api/admin/users', headers: auth(ADMIN) })).json(), []);
});
