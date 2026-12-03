'use strict';
// Connects to a team's PromptLens collector and uploads the numeric rows (never text).
const store = require('./store');
const consent = require('./consent');

const FIELDS = ['id', 'source', 'conversationId', 'words', 'question', 'correction', 'code', 'day', 'hour', 'weekday', 'kind', 'lang'];
const safeRow = r => ({ ...Object.fromEntries(FIELDS.map(k => [k, r[k]])), kind: r.kind || 'other', lang: r.lang || 'none' });
const connection = () => store.readJson('connection.json', null);

function checkServer(server) {
  const url = new URL(server);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('The server address must start with https:// (http:// is only allowed for localhost).');
  return url.origin;
}

async function call(method, route, { server, token }, body, fetchImpl = fetch) {
  const res = await fetchImpl(server + route, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Server answered ${res.status}${res.status === 401 ? ' (token not accepted)' : ''}.`);
  return res.json();
}

async function connect(server, token, fetchImpl) {
  consent.require();
  const conn = { server: checkServer(server), token };
  await call('GET', '/api/me', conn, null, fetchImpl); // proves the token works before saving it
  store.writeJson('connection.json', { ...conn, connectedAt: new Date().toISOString() });
  return conn.server;
}

async function upload(fetchImpl) {
  consent.require();
  const conn = connection();
  if (!conn) return { skipped: true, sent: 0 };
  const rows = store.readJsonl('records.jsonl');
  const sync = store.readJson('sync.json', { cursor: 0 });
  let sent = 0;
  while (sync.cursor < rows.length) {
    const batch = rows.slice(sync.cursor, sync.cursor + 500).map(safeRow);
    await call('POST', '/api/ingest', conn, { rows: batch }, fetchImpl);
    sync.cursor += batch.length;
    sent += batch.length;
    store.writeJson('sync.json', sync); // progress is saved after every accepted batch
  }
  return { skipped: false, sent };
}

async function deleteMe(fetchImpl) {
  const conn = connection();
  if (!conn) return null;
  try { await call('DELETE', '/api/me', conn, null, fetchImpl); return true; } catch { return false; }
}

module.exports = { connect, upload, deleteMe, connection, safeRow, FIELDS };
