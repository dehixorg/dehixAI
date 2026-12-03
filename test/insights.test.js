'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildPayload, analyze } = require('../cli/lib/insights');
const { buildReport, features, normalized } = require('../cli/lib/analyze');

const SECRET = 'my secret prompt about src/app.js bug';
const report = buildReport([features(normalized('Claude Code', '2026-01-05T10:00:00Z', SECRET, 'conv-123'))]);
const okFetch = body => async () => ({ ok: true, status: 200, json: async () => body });
const reply = obj => okFetch({ model: 'm', choices: [{ message: { content: JSON.stringify(obj) } }] });

test('payload has numbers only: no text, ids or notes', () => {
  const json = JSON.stringify(buildPayload(report));
  for (const leak of ['secret', 'app.js', 'conv-123', 'Correction cues']) assert.ok(!json.includes(leak), leak);
  assert.strictEqual(buildPayload(report).totals.prompts, 1);
});

test('requires an API key', async () => {
  await assert.rejects(analyze(report, {}), /GROQ_API_KEY/);
});

test('sends to Groq with bearer key and the safe payload only', async () => {
  let seen;
  const fetchImpl = async (url, init) => { seen = { url, init }; return reply({ summary: 'ok', strengths: ['a'], improvements: [], nextSteps: ['x', 'y', 'z', 'w'] })(); };
  const r = await analyze(report, { apiKey: 'gsk_test', fetchImpl });
  assert.strictEqual(seen.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.strictEqual(seen.init.headers.Authorization, 'Bearer gsk_test');
  assert.ok(!seen.init.body.includes('secret'));
  assert.strictEqual(r.nextSteps.length, 3);
});

test('errors are clear and never include the key', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'Invalid API Key' } }) });
  await assert.rejects(analyze(report, { apiKey: 'gsk_secretkey', fetchImpl }), e => /401/.test(e.message) && !e.message.includes('gsk_secretkey'));
  await assert.rejects(analyze(report, { apiKey: 'k', fetchImpl: okFetch({ choices: [{ message: { content: 'not json' } }] }) }), /unreadable/);
});
