'use strict';
// Turns collection into a regular job using the OS scheduler (Task Scheduler on Windows, cron elsewhere).
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const consent = require('./consent');

const TASK = 'PromptLensCollect';
const MARK = '# promptlens-collect';
const script = path.resolve(__dirname, '..', 'index.js');
const command = () => `"${process.execPath}" "${script}" sync --quiet`;

function plan(time = '18:00', platform = process.platform) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Time must look like 18:00 (24-hour).');
  if (platform === 'win32') {
    return { kind: 'schtasks', args: ['/Create', '/TN', TASK, '/TR', command(), '/SC', 'DAILY', '/ST', time, '/F'] };
  }
  const [h, m] = time.split(':').map(Number);
  return { kind: 'cron', line: `${m} ${h} * * * ${command()} ${MARK}` };
}

function install(time, { dryRun = false } = {}) {
  consent.require();
  const p = plan(time);
  if (dryRun) return p.kind === 'schtasks' ? `schtasks ${p.args.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}` : p.line;
  if (p.kind === 'schtasks') {
    const r = spawnSync('schtasks', p.args, { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr || r.stdout || 'schtasks failed');
    return `Scheduled daily at ${time} (Task Scheduler: ${TASK}).`;
  }
  const current = (spawnSync('crontab', ['-l'], { encoding: 'utf8' }).stdout || '').split('\n').filter(l => l && !l.includes(MARK));
  const r = spawnSync('crontab', ['-'], { input: [...current, p.line].join('\n') + '\n', encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || 'crontab failed');
  return `Scheduled daily at ${time} (cron).`;
}

function remove() {
  if (process.platform === 'win32') {
    spawnSync('schtasks', ['/Delete', '/TN', TASK, '/F'], { encoding: 'utf8' });
  } else {
    const current = (spawnSync('crontab', ['-l'], { encoding: 'utf8' }).stdout || '').split('\n').filter(l => l && !l.includes(MARK));
    spawnSync('crontab', ['-'], { input: current.join('\n') + (current.length ? '\n' : ''), encoding: 'utf8' });
  }
  return 'Scheduled collection removed.';
}

module.exports = { plan, install, remove };
