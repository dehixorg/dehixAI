'use strict';
// AI analysis via Groq (OpenAI-compatible API). Only the numeric aggregate profile is sent:
// no prompt text, no conversation IDs, no file names. The payload is built from a whitelist.
const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
// Model names change; override with GROQ_MODEL or --model. See https://console.groq.com/docs/models
const DEFAULT_MODEL = 'llama-3.3-70b-versatile';

const NUMERIC = ['prompts', 'conversations', 'activeDays', 'averageWords', 'medianWords', 'under10WordsPercent', 'over100WordsPercent', 'questionPercent', 'correctionPercent', 'codeBlockPercent', 'averagePromptsPerConversation', 'undatedPrompts'];
const pickNumbers = obj => Object.fromEntries(NUMERIC.map(k => [k, Number(obj[k]) || 0]));

function buildPayload(report) {
  return {
    styleByRules: String(report.style.name),
    totals: { ...pickNumbers(report.totals), byHour: report.totals.byHour.map(Number), byWeekday: report.totals.byWeekday.map(Number) },
    perTool: report.perTool.map(t => ({ tool: String(t.source), ...pickNumbers(t) })),
  };
}

const SYSTEM = `You coach software developers on how they prompt AI coding assistants.
You receive ONLY aggregate numbers about one developer's coding prompts (never the prompts themselves).
Base every statement on the numbers given; do not invent details, and do not guess personal information.
Reply with JSON only, shaped exactly: {"summary": string, "strengths": string[], "improvements": string[], "nextSteps": string[]}.
Keep summary under 60 words and each list to at most 3 short items.`;

async function analyze(report, { apiKey, model, fetchImpl = fetch } = {}) {
  if (!apiKey) throw new Error('GROQ_API_KEY is not set. Create a key at console.groq.com and set it as an environment variable.');
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: model || process.env.GROQ_MODEL || DEFAULT_MODEL,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify(buildPayload(report)) }],
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.error?.message || ''; } catch {}
    throw new Error(`Groq request failed (${res.status}). ${detail}`.trim());
  }
  const data = await res.json();
  let parsed;
  try { parsed = JSON.parse(data.choices[0].message.content); } catch { throw new Error('Groq returned an unreadable answer. Try again or choose another model.'); }
  const list = v => (Array.isArray(v) ? v.map(String).slice(0, 3) : []);
  return { summary: String(parsed.summary || ''), strengths: list(parsed.strengths), improvements: list(parsed.improvements), nextSteps: list(parsed.nextSteps), model: data.model || model || DEFAULT_MODEL };
}

function renderInsights(r) {
  const list = (title, items) => (items.length ? `${title}\n${items.map(i => `  - ${i}`).join('\n')}\n\n` : '');
  return `AI analysis (${r.model})\n${'='.repeat(12)}\n${r.summary}\n\n${list('Strengths', r.strengths)}${list('To improve', r.improvements)}${list('Next steps', r.nextSteps)}`;
}

module.exports = { buildPayload, analyze, renderInsights, DEFAULT_MODEL, ENDPOINT };
