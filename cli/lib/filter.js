'use strict';
// Safety filter. Runs on the user's computer BEFORE anything is stored.
// Non-coding prompts are dropped completely (not even their timing is kept).
const STRONG = [
  /```|~~~/,
  /\b[\w./\\-]+\.(?:js|jsx|ts|tsx|py|java|go|rs|cpp|cs|rb|php|html|css|json|ya?ml|sql|sh|toml|ipynb)\b/i,
  /\b(?:TypeError|ReferenceError|SyntaxError|Exception|Traceback|stack ?trace|segfault|cannot find module|npm ERR)\b/i,
  /^\s*(?:\$|>)\s*(?:npm|git|node|pip|docker|curl|yarn|pnpm|python)\b/m,
];
const WEAK = /\b(?:function|class|method|variable|array|loop|compile|build|bug|debug|refactor|unit test|api|endpoint|database|query|regex|deploy|docker|repo|commit|branch|merge|import|async|await|component|framework|library|package|dependency|server|frontend|backend|json|schema|sql|algorithm|syntax|code|script|cli|terminal|lint|typescript|javascript|python|react|node)\b/gi;
const PERSONAL = /\b(?:my (?:wife|husband|girlfriend|boyfriend|partner|therapist|doctor|salary|divorce|family|mom|dad)|diagnos\w*|depress\w*|anxiety|lonely|relationship|breakup|medication|lawsuit)\b/i;

function filterPrompt(text) {
  if (STRONG.some(re => re.test(text))) return { keep: true, reason: 'coding-signal' };
  const weak = new Set((text.match(WEAK) || []).map(w => w.toLowerCase()));
  if (PERSONAL.test(text)) return { keep: false, reason: 'personal-topic' };
  if (weak.size >= 2) return { keep: true, reason: 'coding-keywords' };
  return { keep: false, reason: 'not-coding' };
}

module.exports = { filterPrompt };
