'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Engine } = require('./engine');
const PORT = 43127;
function createLocalApp({ engine = new Engine(), token = crypto.randomBytes(32).toString('hex'), port = PORT } = {}) {
  const app = require('fastify')({ logger: false, bodyLimit: 2048 });
  const origin = `http://127.0.0.1:${port}`;
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer').header('X-Frame-Options', 'DENY')
      .header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if (request.headers.host !== `127.0.0.1:${port}` || !['127.0.0.1', '::ffff:127.0.0.1'].includes(request.ip)) return reply.code(403).send({ error: 'Forbidden' });
    if (request.headers.origin && request.headers.origin !== origin) return reply.code(403).send({ error: 'Forbidden' });
    if (request.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(request.headers['sec-fetch-site'])) return reply.code(403).send({ error: 'Forbidden' });
    if (request.url.startsWith('/api/')) {
      const supplied = request.headers.authorization || '';
      const expected = `Bearer ${token}`;
      if (supplied.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) return reply.code(401).send({ error: 'Unauthorized' });
      if (request.method !== 'GET' && (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json')) return reply.code(403).send({ error: 'Forbidden' });
    }
  });
  app.setErrorHandler((_error, _request, reply) => reply.code(400).send({ error: 'Operation failed. Check collection status; no diagnostic content is retained.' }));
  for (const [url, name, type] of [['/', 'index.html', 'text/html'], ['/ui.js', 'ui.js', 'application/javascript'], ['/ui.css', 'ui.css', 'text/css']]) {
    app.get(url, (_request, reply) => reply.type(type).send(fs.readFileSync(path.join(__dirname, name))));
  }
  app.get('/api/state', () => engine.state());
  app.get('/api/export', () => ({ schema: 1, source: 'Claude Code', interpretation: 'Observed prompting habits, not proof of coding ability', ...engine.summary() }));
  app.post('/api/consent', async request => {
    const body = request.body;
    if (!body || Object.keys(body).some(k => !['app', 'history'].includes(k)) || typeof body.history !== 'boolean') throw Error('Invalid consent');
    await engine.grant(body); return engine.state();
  });
  app.post('/api/control', request => {
    if (!request.body || Object.keys(request.body).join() !== 'action' || !['pause', 'resume', 'disable', 'revoke', 'delete'].includes(request.body.action)) throw Error('Invalid control');
    engine.control(request.body.action); return engine.state();
  });
  app.post('/api/collect', async () => { await engine.tick(); return engine.state(); });
  app.post('/api/shutdown', async () => {
    engine.epoch++;
    setImmediate(() => app.close()); return { stopped: true };
  });
  return { app, token, origin };
}
async function main() {
  const engine = new Engine();
  const { app, token, origin } = createLocalApp({ engine });
  await app.listen({ host: '127.0.0.1', port: PORT });
  const timer = setInterval(() => engine.tick(), 15000);
  app.addHook('onClose', async () => { clearInterval(timer); engine.epoch++; });
  const stop = () => { engine.epoch++; app.close(); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  const url = `${origin}/#${token}`;
  // Fragment capability is never sent to the HTTP server or persisted by the app.
  if (process.platform === 'win32') require('node:child_process').spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
  console.log(`PromptLens local is running. Open this private session link if the browser did not open:\n${url}\nUse Shutdown in the window or Ctrl+C to stop.`);
}
if (require.main === module) main().catch(() => { console.error('Unable to start local app. Check whether it is already running or storage is unavailable.'); process.exitCode = 1; });
module.exports = { createLocalApp };
