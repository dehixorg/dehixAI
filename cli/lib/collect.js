'use strict';
// Reads local log files, keeps features only, de-duplicates, updates the profile.
//
// Two kinds of input:
//  1. Ticked apps (consent.json -> apps): their log folders are opened and EVERY prompt is counted.
//     Filtering is decided per app, not per prompt.
//  2. Files the user passes by hand: these could come from any app, so general-purpose exports
//     (ChatGPT, Claude.ai, Gemini) are skipped entirely and the rest go through the per-prompt filter.
// Apps that are not ticked are never opened.
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const consent = require('./consent');
const apps = require('./apps');
const { detect, features, buildReport } = require('./analyze');
const { filterPrompt } = require('./filter');
const { classify } = require('./coding');

function walk(target, out = []) {
  let stat;
  try { stat = fs.statSync(target); } catch { return out; }
  if (stat.isDirectory()) {
    for (const n of fs.readdirSync(target)) if (!n.startsWith('.') && n !== 'node_modules') walk(path.join(target, n), out);
  } else if (/\.(json|jsonl)$/i.test(target)) out.push(target);
  return out;
}

// Kept for older callers/tests: where Claude Code writes its session logs.
const claudeCodeDir = () => apps.SUPPORTED['claude-code'].dir();

function collect({ paths = [], auto = true } = {}) {
  const granted = consent.grantedApps(); // throws if there is no (current) consent or no ticked app

  // path -> app id (whole-app reading) or null (manual file, per-prompt filter)
  const queue = new Map();
  if (auto) for (const id of granted) for (const f of walk(apps.SUPPORTED[id].dir())) queue.set(path.resolve(f), id);
  for (const f of paths.flatMap(p => walk(p))) if (!queue.has(path.resolve(f))) queue.set(path.resolve(f), null);

  const state = store.readJson('state.json', {});
  const seen = new Set(store.readJsonl('records.jsonl').map(r => r.id));
  const stats = { filesScanned: 0, filesUnchanged: 0, promptsSeen: 0, kept: 0, excludedNonCoding: 0, duplicates: 0, skippedGeneralApp: 0, errors: [] };
  const fresh = [];

  for (const [f, appId] of queue) {
    const st = fs.statSync(f);
    const fingerprint = `${st.size}:${Math.floor(st.mtimeMs)}`;
    const key = store.sha(f); // hashed: file paths contain project names and must not be written to disk
    if (state[key] === fingerprint) { stats.filesUnchanged++; continue; }
    stats.filesScanned++;
    try {
      const { prompts, source } = detect(fs.readFileSync(f, 'utf8'), path.basename(f));
      if (apps.isGeneralSource(source)) { stats.skippedGeneralApp++; state[key] = fingerprint; continue; } // never counted or timed
      if (appId && source !== apps.SUPPORTED[appId].source) { stats.errors.push(`${path.basename(f)}: not a ${apps.SUPPORTED[appId].label} log`); continue; }
      for (const p of prompts) {
        stats.promptsSeen++;
        const id = store.sha(`${p.source}|${p.conversationId}|${p.timestamp}|${p.text}`);
        if (seen.has(id)) { stats.duplicates++; continue; }
        if (!appId && !filterPrompt(p.text).keep) { stats.excludedNonCoding++; continue; }
        const row = { id, ...features(p), ...classify(p.text), conversationId: store.keyed(`${p.source}|${p.conversationId}`) };
        seen.add(id);
        fresh.push(row);
        stats.kept++;
      }
      state[key] = fingerprint;
    } catch (e) {
      stats.errors.push(`${path.basename(f)}: ${e.message}`);
    }
  }

  store.appendJsonl('records.jsonl', fresh);
  store.writeJson('state.json', state);
  const report = profile();
  store.appendJsonl('history.jsonl', [{
    at: new Date().toISOString(), newPrompts: stats.kept, excludedNonCoding: stats.excludedNonCoding,
    prompts: report.totals.prompts, style: report.style.name, averageWords: report.totals.averageWords,
    correctionPercent: report.totals.correctionPercent, codeBlockPercent: report.totals.codeBlockPercent,
  }]);
  return stats;
}

function profile() {
  consent.require();
  return buildReport(store.readJsonl('records.jsonl'));
}
const history = () => { consent.require(); return store.readJsonl('history.jsonl'); };

module.exports = { collect, profile, history, claudeCodeDir };
