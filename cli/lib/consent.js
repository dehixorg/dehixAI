'use strict';
// Explicit, revocable consent. Nothing is collected without it, and revoking deletes local data.
const store = require('./store');

const SCOPE = {
  version: 2,
  collects: [
    'Only prompts you typed that look like coding work (code, errors, files, dev tools)',
    'For each: word count, has a question mark, has correction words, has a code block, hour and weekday',
    'A task label (debug, build, test...) and a language label (js, py...) per prompt',
    'Hashed conversation IDs (cannot be reversed to a conversation)',
  ],
  uploads: [
    'Nothing leaves your computer until you run "promptlens connect" with a token from the team running this',
    'After you connect, the numbers and labels above (never text) are sent to the server address you confirm',
    '"promptlens consent revoke" also asks that server to delete your data',
  ],
  neverCollects: [
    'The text of any prompt or any AI reply',
    'Prompts that are not about coding (they are dropped on your computer and only counted)',
    'Passwords, tokens, files, or your Claude / ChatGPT account access',
  ],
  yourControl: [
    'Run "promptlens consent revoke" any time to stop collection and delete all local data',
    'Run "promptlens profile" to see exactly what is stored about you',
  ],
};

function status() { return store.readJson('consent.json', null); }
function grant() {
  const record = { version: SCOPE.version, grantedAt: new Date().toISOString(), scope: SCOPE };
  store.writeJson('consent.json', record);
  return record;
}
function revoke() { store.wipe(); }
function require_() {
  const c = status();
  if (!c || c.version !== SCOPE.version) throw new Error('No consent on file. Run "promptlens consent grant" first.');
  return c;
}
function describe() {
  const list = items => items.map(i => `  - ${i}`).join('\n');
  return `What PromptLens will collect:\n${list(SCOPE.collects)}\n\nWhat leaves your computer:\n${list(SCOPE.uploads)}\n\nWhat it will NEVER collect:\n${list(SCOPE.neverCollects)}\n\nYour control:\n${list(SCOPE.yourControl)}\n`;
}

module.exports = { SCOPE, status, grant, revoke, require: require_, describe };
