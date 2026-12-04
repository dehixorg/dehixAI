'use strict';
// Logic behind the desktop app (and usable from any front end): consent state, pause, the background
// collection tick, a short profile summary, and delete-everything. No UI and no Electron in here.
const store = require('./store');
const consent = require('./consent');
const apps = require('./apps');
const agent = require('./collect');
const remote = require('./remote');
const schedule = require('./schedule');

const SETTINGS = 'settings.json';
const settings = () => store.readJson(SETTINGS, { paused: false, lastRun: null, lastStats: null });
const save = patch => store.writeJson(SETTINGS, { ...settings(), ...patch });

function state() {
  let granted = [];
  let consented = false;
  try { granted = consent.grantedApps(); consented = true; } catch {}
  const s = settings();
  return {
    consented,
    grantedAt: consented ? consent.status().grantedAt : null,
    apps: granted,
    paused: consented && !!s.paused,
    lastRun: s.lastRun,
    lastStats: s.lastStats,
    supported: Object.entries(apps.SUPPORTED).map(([id, a]) => ({ id, label: a.label, where: a.where })),
    neverRead: apps.NEVER.map(n => n.label),
    scope: consent.SCOPE,
  };
}

// The click on the consent button. Unticked apps are never opened.
function grant(appIds) {
  if (!Array.isArray(appIds) || appIds.some(id => typeof id !== 'string')) throw new Error('Invalid app list.');
  const prev = settings();
  consent.grant(appIds);
  store.writeJson(SETTINGS, { ...prev, paused: false });
  return state();
}

function setPaused(paused) {
  consent.require();
  save({ paused: !!paused });
  return state();
}

let running = false;
// One background pass. Safe to call often: does nothing without consent, while paused, or if already running.
async function tick() {
  if (running) return { skipped: 'busy' };
  let granted;
  try { granted = consent.grantedApps(); } catch { return { skipped: 'no-consent' }; }
  if (!granted.length) return { skipped: 'no-consent' };
  if (settings().paused) return { skipped: 'paused' };
  running = true;
  try {
    const stats = agent.collect({ auto: true });
    let uploaded = null;
    try { uploaded = (await remote.upload()).sent; } catch { uploaded = null; } // never lets a network error stop collection
    const lastStats = { kept: stats.kept, duplicates: stats.duplicates, filesScanned: stats.filesScanned, errors: stats.errors.length, uploaded };
    save({ lastRun: new Date().toISOString(), lastStats });
    return { ...lastStats, skipped: null };
  } finally { running = false; }
}

// Numbers for the window. Aggregates only.
function summary() {
  const r = agent.profile();
  return {
    prompts: r.totals.prompts, conversations: r.totals.conversations, activeDays: r.totals.activeDays,
    averageWords: r.totals.averageWords, correctionPercent: r.totals.correctionPercent, codeBlockPercent: r.totals.codeBlockPercent,
    style: r.style.name, styleExplanation: r.style.explanation,
    kindPercent: r.coding ? r.coding.kindPercent : null, languagePercent: r.coding ? r.coding.languagePercent : null,
    byHour: r.totals.byHour, byWeekday: r.totals.byWeekday,
    runs: agent.history().length,
  };
}

// Stops everything and deletes all local data (and asks a connected team server to delete its copy).
async function deleteAll() {
  const serverDeleted = await remote.deleteMe();
  try { schedule.remove(); } catch {}
  consent.revoke();
  return { serverDeleted };
}

module.exports = { state, grant, setPaused, tick, summary, deleteAll };
