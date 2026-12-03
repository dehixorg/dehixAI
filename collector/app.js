'use strict';
// PromptLens collector: receives consented, numbers-only rows from the CLI.
// Separate from the public web app (app.js), which never receives data.
const Fastify = require('fastify');
const os = require('node:os');
const path = require('node:path');
const { Store, sha, same } = require('./store');
const { SOURCES, buildReport } = require('../cli/lib/analyze');
const { KINDS, LANGS } = require('../cli/lib/coding');

const bool = { type: 'boolean' };
const row = {
  type: 'object', additionalProperties: false,
  required: ['id', 'source', 'conversationId', 'words', 'question', 'correction', 'code', 'day', 'hour', 'weekday', 'kind', 'lang'],
  properties: {
    id: { type: 'string', pattern: '^[0-9a-f]{16}$' },
    source: { enum: SOURCES },
    conversationId: { type: 'string', pattern: '^[0-9a-f]{16}$' },
    words: { type: 'integer', minimum: 1, maximum: 200000 },
    question: bool, correction: bool, code: bool,
    day: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{1,2}-\\d{1,2}$' },
    hour: { type: ['integer', 'null'], minimum: 0, maximum: 23 },
    weekday: { type: ['integer', 'null'], minimum: 0, maximum: 6 },
    kind: { enum: KINDS }, lang: { enum: LANGS },
  },
};
const ingestSchema = { body: { type: 'object', additionalProperties: false, required: ['rows'], properties: { rows: { type: 'array', minItems: 1, maxItems: 1000, items: row } } } };
const idParam = { params: { type: 'object', properties: { id: { type: 'string', pattern: '^[0-9a-f]{12}$' } }, required: ['id'] } };
const inviteSchema = { body: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string', minLength: 1, maxLength: 80 } } } };

function createCollector({ dataDir = process.env.COLLECTOR_DATA || path.join(os.tmpdir(), 'promptlens-collector'), adminToken = process.env.ADMIN_TOKEN } = {}) {
  const store = new Store(dataDir);
  const app = Fastify({
    logger: false,
    bodyLimit: 512 * 1024,
    // removeAdditional must be off: otherwise unknown fields (like "text") are silently dropped instead of rejected.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, allErrors: false } },
  });
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
    return payload;
  });

  const bearer = req => (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const needUser = async (req, reply) => {
    const u = store.findByToken(bearer(req));
    if (!u) return reply.code(401).send({ error: 'unauthorized' });
    req.pl = u;
  };
  const needAdmin = async (req, reply) => {
    if (!adminToken) return reply.code(503).send({ error: 'admin disabled: set ADMIN_TOKEN' });
    if (!same(sha(bearer(req)), sha(adminToken))) return reply.code(401).send({ error: 'unauthorized' });
  };

  app.get('/health', async () => ({ ok: true }));

  // --- user routes (token from an invite) ---
  app.post('/api/ingest', { schema: ingestSchema, preHandler: needUser }, async req => store.addRows(req.pl.userId, req.body.rows));
  app.get('/api/me', { preHandler: needUser }, async req => ({ userId: req.pl.userId, name: req.pl.name, prompts: store.rows(req.pl.userId).length, lastUpload: req.pl.lastUpload }));
  app.delete('/api/me', { preHandler: needUser }, async req => { store.deleteUser(req.pl.userId); return { deleted: true }; });

  // --- admin routes ---
  app.post('/api/admin/invites', { schema: inviteSchema, preHandler: needAdmin }, async req => store.addUser(req.body.name));
  app.get('/api/admin/users', { preHandler: needAdmin }, async () => {
    const users = store.users();
    return Object.entries(users).map(([userId, u]) => {
      const rows = store.rows(userId);
      return { userId, name: u.name, prompts: rows.length, style: rows.length ? buildReport(rows).style.name : null, lastUpload: u.lastUpload };
    });
  });
  app.get('/api/admin/users/:id/profile', { schema: idParam, preHandler: needAdmin }, async (req, reply) => {
    const u = store.users()[req.params.id];
    if (!u) return reply.code(404).send({ error: 'not found' });
    return { name: u.name, ...buildReport(store.rows(req.params.id)) };
  });
  return app;
}
module.exports = { createCollector };
