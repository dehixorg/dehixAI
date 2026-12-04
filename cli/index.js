#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { detect, features, buildReport, sampleRows } = require('./lib/analyze');
const { renderText } = require('./lib/render');
const consent = require('./lib/consent');
const agent = require('./lib/collect');
const schedule = require('./lib/schedule');
const insights = require('./lib/insights');
const remote = require('./lib/remote');
const apps = require('./lib/apps');

// Asks one question on one shared line reader, so piped input (several answers at once) is not lost.
// If input ends (piped stdin, Ctrl+D) the answer is '' instead of hanging.
let reader = null;
function ask(question) {
  if (!reader) {
    const rl = require('node:readline').createInterface({ input: process.stdin, terminal: process.stdin.isTTY });
    reader = { rl, lines: [], waiting: null, closed: false };
    rl.on('line', l => { if (reader.waiting) { const w = reader.waiting; reader.waiting = null; w(l.trim()); } else reader.lines.push(l.trim()); });
    rl.on('close', () => { reader.closed = true; if (reader.waiting) { const w = reader.waiting; reader.waiting = null; w(''); } });
  }
  process.stdout.write(question);
  if (reader.lines.length) return Promise.resolve(reader.lines.shift());
  if (reader.closed) return Promise.resolve('');
  return new Promise(resolve => { reader.waiting = resolve; });
}

const HELP = `PromptLens CLI: local prompt analytics for ChatGPT, Claude.ai, Claude Code and Gemini exports.

Usage:
  promptlens analyze <file|folder>... [options]   One-off report, nothing is saved
  promptlens sample [options]                     Report on fictional data
  promptlens consent grant|revoke|status          Tick the apps PromptLens may read / stop and delete everything
  promptlens collect [file|folder]...             Read your ticked apps and add new prompts to your local profile
  promptlens profile [--json]                     Show your stored profile
  promptlens history                              Show how your profile changed run by run
  promptlens insights [--dry-run] [--model <name>]  AI analysis of your numbers via Groq (needs GROQ_API_KEY)
  promptlens connect --server <url> --token <token>   Link to a team server (asks you to confirm)
  promptlens sync                                 collect + upload new numbers (what the schedule runs)
  promptlens schedule install|remove [--time HH:MM] [--dry-run]   Run collect daily

Options:
  --json           Print the aggregate report as JSON instead of text
  --out <file>     Write the report to a file instead of the terminal
  --app <id>       consent grant: tick an app without asking (repeatable; with --yes). Ids: ${apps.supportedIds().join(', ')}
  --yes            Skip the confirmation question (consent grant needs --app with it)
  --quiet          Print nothing except errors (for scheduled runs)
  --no-auto        collect: do not read the ticked apps, only the files you pass
  -h, --help       Show this help
  -v, --version    Show version

Input: unzipped exports (.json / .jsonl). Folders are searched recursively.
Privacy: only apps you tick are read, locally. Nothing is sent anywhere unless you connect, and only numbers are stored or output.
`;

function collect(target, found = []) {
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(target).sort()) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      collect(path.join(target, name), found);
    }
  } else if (/\.(json|jsonl)$/i.test(target)) {
    found.push(target);
  }
  return found;
}

function parseArgs(argv) {
  const opts = { apps: [], json: false, out: null, help: false, version: false, yes: false, quiet: false, noAuto: false, dryRun: false, time: '18:00', positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--out' || a === '-o') {
      opts.out = argv[++i];
      if (!opts.out) throw new Error('--out needs a file name.');
    } else if (a === '--yes') opts.yes = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--app') { const v = argv[++i]; if (!v) throw new Error('--app needs an app id.'); opts.apps.push(v); }
    else if (a === '--no-auto') opts.noAuto = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--server') { opts.server = argv[++i]; if (!opts.server) throw new Error('--server needs a URL.'); }
    else if (a === '--token') { opts.token = argv[++i]; if (!opts.token) throw new Error('--token needs a value.'); }
    else if (a === '--model') { opts.model = argv[++i]; if (!opts.model) throw new Error('--model needs a name.'); }
    else if (a === '--time') { opts.time = argv[++i]; if (!opts.time) throw new Error('--time needs HH:MM.'); }
    else if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '-v' || a === '--version') opts.version = true;
    else if (a.startsWith('-')) throw new Error(`Unknown option: ${a}`);
    else opts.positional.push(a);
  }
  return opts;
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.version) { console.log(require('../package.json').version); return 0; }
  const [command, ...targets] = opts.positional;
  if (opts.help || !command) { process.stdout.write(HELP); return opts.help ? 0 : 1; }

  const say = text => { if (!opts.quiet) console.log(text); };
  const emit = text => { if (opts.out) { fs.writeFileSync(opts.out, text); console.error(`Written to ${opts.out}`); } else process.stdout.write(text); };

  if (command === 'consent') {
    const action = targets[0];
    if (action === 'status') {
      const c = consent.status();
      const k = remote.connection();
      let ticked = '';
      try { ticked = consent.grantedApps().map(id => apps.SUPPORTED[id].label).join(', '); } catch {}
      say(c && ticked ? `Consent granted on ${c.grantedAt} for: ${ticked}. ${k ? `Connected to ${k.server}.` : 'Not connected: nothing leaves this computer.'}`
        : c ? 'Consent on file is out of date or has no app ticked. Run "promptlens consent grant". Nothing is collected.'
        : 'No consent on file. Nothing is collected.');
      return 0;
    }
    if (action === 'revoke') {
      const deleted = await remote.deleteMe();
      schedule.remove(); consent.revoke();
      say('Consent revoked. Schedule removed and all local data deleted.');
      if (deleted === true) say('The team server was asked to delete your data and confirmed.');
      if (deleted === false) console.error('Could not reach the team server to delete your uploaded data. Ask the team to delete it.');
      return 0;
    }
    if (action === 'grant') {
      say(consent.describe());
      let chosen = [];
      if (opts.apps.length) {
        chosen = opts.apps; // validated by consent.grant()
      } else if (opts.yes) {
        throw new Error(`With --yes, name the apps: --app ${apps.supportedIds()[0]}`);
      } else {
        say('Tick the apps PromptLens may read on this computer (anything you do not tick is never opened):');
        for (const id of apps.supportedIds()) {
          const a = apps.SUPPORTED[id];
          if ((await ask(`  Allow PromptLens to read ${a.label} on this computer? [y/N] `)).toLowerCase().startsWith('y')) chosen.push(id);
        }
        say(`  (${apps.NEVER.map(n => n.label).join(', ')} are general-purpose apps: never read, and cannot be ticked.)`);
        if (!chosen.length) { console.error('No app ticked. Nothing was enabled.'); return 1; }
      }
      if (!opts.yes) {
        const answer = await ask(`You ticked: ${chosen.map(id => apps.SUPPORTED[id]?.label || id).join(', ')}.\nType YES to confirm: `);
        if (answer !== 'YES') { console.error('Not agreed. Nothing was enabled.'); return 1; }
      }
      consent.grant(chosen);
      say('Consent saved. Run "promptlens collect" to build your profile.');
      return 0;
    }
    throw new Error('Use: consent grant | revoke | status');
  }

  if (command === 'collect') {
    const stats = agent.collect({ paths: targets, auto: !opts.noAuto });
    stats.errors.forEach(e => console.error(`Skipped: ${e}`));
    say(`Scanned ${stats.filesScanned} files (${stats.filesUnchanged} unchanged). Kept ${stats.kept} coding prompts; dropped ${stats.excludedNonCoding} non-coding and ${stats.duplicates} duplicates.${stats.skippedGeneralApp ? ` Ignored ${stats.skippedGeneralApp} file(s) from general-purpose apps (never read).` : ''}`);
    return 0;
  }
  if (command === 'connect') {
    if (!opts.server || !opts.token) throw new Error('Use: connect --server <https://...> --token <token>');
    if (!opts.yes) {
      const answer = await ask(`After this, your numbers and labels (never prompt text) are sent to ${opts.server}.\nType YES to connect: `);
      if (answer !== 'YES') { console.error('Not connected. Nothing leaves this computer.'); return 1; }
    }
    say(`Connected to ${await remote.connect(opts.server, opts.token)}. Run "promptlens sync" or schedule it.`);
    return 0;
  }
  if (command === 'sync') {
    const stats = agent.collect({ paths: targets, auto: !opts.noAuto });
    stats.errors.forEach(e => console.error(`Skipped: ${e}`));
    const up = await remote.upload();
    say(`Kept ${stats.kept} new coding prompts (dropped ${stats.excludedNonCoding} non-coding). ${up.skipped ? 'Not connected, nothing uploaded.' : `Uploaded ${up.sent} rows.`}`);
    return 0;
  }
  if (command === 'profile') {
    const report = agent.profile();
    emit(opts.json ? JSON.stringify(report, null, 2) + '\n' : renderText(report));
    return 0;
  }
  if (command === 'history') {
    const h = agent.history();
    emit(opts.json ? JSON.stringify(h, null, 2) + '\n' : (h.length ? h.map(r => `${r.at}  +${r.newPrompts} new  total ${r.prompts}  style ${r.style}  avgWords ${r.averageWords}  corrections ${r.correctionPercent}%`).join('\n') + '\n' : 'No runs yet.\n'));
    return 0;
  }
  if (command === 'insights') {
    const payload = insights.buildPayload(agent.profile());
    if (opts.dryRun) { emit(`This is everything that would be sent to Groq (numbers only):\n${JSON.stringify(payload, null, 2)}\n`); return 0; }
    console.error('Sending aggregate numbers (no prompt text) to Groq...');
    const result = await insights.analyze(agent.profile(), { apiKey: process.env.GROQ_API_KEY, model: opts.model });
    emit(opts.json ? JSON.stringify(result, null, 2) + '\n' : insights.renderInsights(result));
    return 0;
  }
  if (command === 'schedule') {
    const action = targets[0];
    if (action === 'install') { say(schedule.install(opts.time, { dryRun: opts.dryRun })); return 0; }
    if (action === 'remove') { say(schedule.remove()); return 0; }
    throw new Error('Use: schedule install | remove');
  }

  let rows = [];
  if (command === 'sample') {
    rows = sampleRows();
    console.error('Using 96 fictional sample prompts.');
  } else if (command === 'analyze') {
    if (!targets.length) throw new Error('Give at least one file or folder. Example: promptlens analyze conversations.json');
    const files = targets.flatMap(t => {
      if (!fs.existsSync(t)) throw new Error(`Not found: ${t}`);
      return collect(t);
    });
    if (!files.length) throw new Error('No .json or .jsonl files found.');
    files.forEach((file, i) => {
      try {
        const result = detect(fs.readFileSync(file, 'utf8'), `file-${i + 1}`);
        const note = result.badLines ? ` (${result.badLines} malformed lines skipped)` : '';
        console.error(`${path.basename(file)}: ${result.source}, ${result.prompts.length} prompts${note}`);
        rows.push(...result.prompts.map(features));
      } catch (error) {
        console.error(`${path.basename(file)}: skipped. ${error.message}`);
      }
    });
    if (!rows.length) throw new Error('No usable user prompts found in the given files.');
    console.error('Overlapping exports are counted again.');
  } else {
    throw new Error(`Unknown command: ${command}`);
  }

  const report = buildReport(rows);
  const output = opts.json ? JSON.stringify(report, null, 2) + '\n' : renderText(report);
  if (opts.out) { fs.writeFileSync(opts.out, output); console.error(`Report written to ${opts.out}`); }
  else process.stdout.write(output);
  return 0;
}

const finish = () => { if (reader) reader.rl.close(); };
main(process.argv.slice(2)).then(code => { finish(); process.exitCode = code; }, error => {
  finish();
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
