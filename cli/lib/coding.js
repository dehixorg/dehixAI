'use strict';
// Local, rule-based labels for a coding prompt. Only these labels (never text) leave the machine.
const KINDS = ['debug', 'test', 'refactor', 'build', 'explain', 'other'];
const LANGS = ['ts', 'js', 'py', 'java', 'go', 'rust', 'cpp', 'csharp', 'web', 'sql', 'shell', 'other', 'none'];

const KIND_RULES = [
  ['test', /\b(?:unit tests?|tests?|spec|jest|pytest|mocha|coverage)\b/i],
  ['debug', /\b(?:error|bug|fix|exception|crash(?:es|ed)?|fails?|failing|not working|traceback|stack ?trace|undefined|broken)\b/i],
  ['refactor', /\b(?:refactor|clean ?up|rename|simplify|optimi[sz]e|restructure|reorgani[sz]e)\b/i],
  ['build', /\b(?:add|create|implement|build|write|make|generate|feature|endpoint|component|set ?up)\b/i],
  ['explain', /\b(?:explain|what is|what does|why|how does|understand|difference between|meaning)\b/i],
];
const LANG_RULES = [
  ['ts', /\.tsx?\b|\btypescript\b/i], ['js', /\.jsx?\b|\b(?:javascript|node(?:\.js)?|npm|react|express|fastify)\b/i],
  ['py', /\.py\b|\b(?:python|pip|django|flask|pandas)\b/i], ['java', /\.java\b|\b(?:java|spring|maven|gradle)\b/i],
  ['go', /\.go\b|\bgolang\b/i], ['rust', /\.rs\b|\b(?:rust|cargo)\b/i], ['cpp', /\.(?:cpp|hpp|cc)\b|\bc\+\+/i],
  ['csharp', /\.cs\b|\b(?:c#|csharp|dotnet|\.net)\b/i], ['sql', /\.sql\b|\b(?:sql|postgres|mysql|sqlite)\b/i],
  ['web', /\.(?:html|css|scss)\b|\b(?:html|css|tailwind)\b/i], ['shell', /\.sh\b|\b(?:bash|powershell|shell script)\b/i],
];

function classify(text) {
  const kind = (KIND_RULES.find(([, re]) => re.test(text)) || ['other'])[0];
  const lang = (LANG_RULES.find(([, re]) => re.test(text)) || ['none'])[0];
  return { kind, lang };
}

function breakdown(rows, key, labels) {
  const known = rows.filter(r => labels.includes(r[key]));
  const out = {};
  labels.forEach(l => { out[l] = known.length ? Math.round((1000 * known.filter(r => r[key] === l).length) / known.length) / 10 : 0; });
  return out;
}
const codingBreakdown = rows => (rows.some(r => r.kind)
  ? { kindPercent: breakdown(rows, 'kind', KINDS), languagePercent: breakdown(rows, 'lang', LANGS) }
  : null);

module.exports = { KINDS, LANGS, classify, codingBreakdown };
