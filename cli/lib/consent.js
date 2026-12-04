'use strict';
// Explicit, revocable, per-app consent. Nothing is read without it, and revoking deletes local data.
const store = require('./store');
const apps = require('./apps');

const SCOPE = {
  version: 3, // bumped: consent is now per app and discloses the date. Everyone must re-grant.
  collects: [
    'Only from apps you tick below: every prompt you typed in that app is counted',
    'For each prompt: word count, has a question mark, has correction words, has a code block',
    'When you typed it: the date, hour and weekday',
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
    'Any app you did not tick: it is never opened, counted or timed',
    'General-purpose chat apps (ChatGPT, Claude.ai chat, Gemini): they cannot be enabled at all',
    'File names, project names, passwords, tokens, or your account access',
  ],
  yourControl: [
    'Run "promptlens consent revoke" any time to stop collection and delete all local data',
    'Run "promptlens profile" to see exactly what is stored about you',
    'Run "promptlens consent status" to see which apps are ticked',
  ],
};

function status() { return store.readJson('consent.json', null); }

function grant(appIds) {
  const ids = [...new Set(appIds || [])];
  if (!ids.length) throw new Error('No app was ticked, so nothing was enabled.');
  for (const id of ids) {
    if (!apps.isSupported(id)) {
      const general = apps.NEVER.find(n => n.id === id);
      throw new Error(general
        ? `${general.label} is a general-purpose app and cannot be enabled.`
        : `Unknown app "${id}". Supported: ${apps.supportedIds().join(', ')}.`);
    }
  }
  const record = { version: SCOPE.version, grantedAt: new Date().toISOString(), apps: ids, scope: SCOPE };
  store.writeJson('consent.json', record);
  return record;
}

function revoke() { store.wipe(); }

function require_() {
  const c = status();
  if (!c || c.version !== SCOPE.version) throw new Error('No consent on file. Run "promptlens consent grant" first.');
  if (!Array.isArray(c.apps) || !c.apps.some(apps.isSupported)) throw new Error('No app is enabled. Run "promptlens consent grant" and tick an app.');
  return c;
}

// Apps the user has ticked (and that this version still supports).
const grantedApps = () => require_().apps.filter(apps.isSupported);

function describe() {
  const list = items => items.map(i => `  - ${i}`).join('\n');
  const known = Object.values(apps.SUPPORTED).map(a => `${a.label} (${a.where})`);
  return `Apps you can tick:\n${list(known)}\n\nWhat PromptLens will collect:\n${list(SCOPE.collects)}\n\nWhat leaves your computer:\n${list(SCOPE.uploads)}\n\nWhat it will NEVER collect:\n${list(SCOPE.neverCollects)}\n\nYour control:\n${list(SCOPE.yourControl)}\n`;
}

module.exports = { SCOPE, status, grant, revoke, require: require_, grantedApps, describe };
