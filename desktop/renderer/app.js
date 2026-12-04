'use strict';
// Two screens: the consent window, and the dashboard shown after consent. All text is set with textContent.
const root = document.getElementById('app');
const api = window.promptlens;
let editing = false;

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v; // CSSOM is allowed by the CSP; a style attribute is not
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return n;
}
const list = items => el('ul', {}, items.map(i => el('li', {}, i)));
const when = iso => (iso ? new Date(iso).toLocaleString() : 'not yet');

function consentScreen(s) {
  const boxes = s.supported.map(a => {
    const input = el('input', { type: 'checkbox', id: `app-${a.id}`, 'data-app': a.id, checked: editing && s.apps.includes(a.id) });
    return el('label', { class: 'card app', for: input.id }, input,
      el('span', {}, el('strong', {}, `Allow reading ${a.label}`), el('span', { class: 'muted small' }, `Reads its local logs on this computer: ${a.where}`)));
  });
  const login = el('input', { type: 'checkbox', id: 'login', checked: !!s.startAtLogin });
  const go = el('button', { class: 'primary', disabled: true }, 'I consent');
  const err = el('div', { class: 'msg err', hidden: true });
  const sync = () => { go.disabled = !boxes.some(b => b.querySelector('input').checked); };
  boxes.forEach(b => b.querySelector('input').addEventListener('change', sync));
  sync();
  go.addEventListener('click', async () => {
    go.disabled = true;
    try {
      const apps = boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.dataset.app);
      await api.grant(apps, login.checked);
      editing = false;
      await render();
render();
    } catch (e) { err.hidden = false; err.textContent = e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); go.disabled = false; }
  });
  return [
    el('h1', {}, 'PromptLens'),
    el('p', { class: 'muted' }, 'Learns how you prompt and what you work on, over months, from the coding apps you choose. You decide below. Nothing is read until you click.'),
    el('h2', {}, 'Tick the apps you allow'),
    ...boxes,
    el('div', { class: 'card never' }, el('strong', {}, 'Never read, cannot be turned on'), el('p', { class: 'muted small' }, s.neverRead.join(', ') + '. These are general-purpose apps.')),
    el('h2', {}, 'What is collected'), el('div', { class: 'card' }, list(s.scope.collects)),
    el('h2', {}, 'What is never collected'), el('div', { class: 'card' }, list(s.scope.neverCollects)),
    el('h2', {}, 'Your control'), el('div', { class: 'card' }, list(s.scope.yourControl.map(t => t.replace(/Run "promptlens consent revoke" any time/, 'Press "Delete everything" any time').replace(/Run "promptlens profile" to see exactly what is stored about you/, 'The dashboard shows exactly what is stored about you').replace(/Run "promptlens consent status" to see which apps are ticked/, 'Pause any time from the window or the tray icon')))),
    el('div', { class: 'check' }, login, el('label', { for: 'login' }, 'Also start PromptLens when I sign in to this computer (otherwise it stops when you restart)')),
    el('div', { class: 'row' }, go, editing ? el('button', { onclick: () => { editing = false; render(); } }, 'Cancel') : el('button', { onclick: () => api.quit() }, 'No thanks, quit')),
    err,
  ];
}

function bars(values, labels) {
  const max = Math.max(1, ...values);
  return [el('div', { class: 'bars', role: 'img', 'aria-label': 'activity chart' }, values.map((v, i) => el('i', { style: `height:${Math.max(3, Math.round((v / max) * 100))}%`, title: `${labels[i]}: ${v}` }))),
    el('div', { class: 'axis' }, el('span', {}, labels[0]), el('span', {}, labels[labels.length - 1]))];
}
const topChips = obj => Object.entries(obj || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => el('span', { class: 'chip' }, `${k} ${v}%`));

function dashboard(s, m) {
  const msg = el('div', { class: 'msg', hidden: true });
  const flash = (t, bad) => { msg.hidden = false; msg.className = 'msg' + (bad ? ' err' : ''); msg.textContent = t; };
  const names = s.supported.filter(a => s.apps.includes(a.id)).map(a => a.label).join(', ');
  const pill = el('span', { class: 'pill' + (s.paused ? ' paused' : '') }, el('span', { class: 'dot' }), s.paused ? 'Paused' : 'Running quietly');
  const login = el('input', { type: 'checkbox', id: 'login2', checked: !!s.startAtLogin });
  login.addEventListener('change', () => api.setStartAtLogin(login.checked));
  const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return [
    el('div', { class: 'row', style: 'margin-top:0;justify-content:space-between' }, el('h1', {}, 'PromptLens'), pill),
    el('p', { class: 'muted' }, `Reading: ${names}. Consent given ${when(s.grantedAt)}. Last check: ${when(s.lastRun)}.`),
    el('div', { class: 'stats' },
      el('div', { class: 'stat' }, el('b', {}, m.prompts), el('span', {}, 'prompts counted')),
      el('div', { class: 'stat' }, el('b', {}, m.activeDays), el('span', {}, 'active days')),
      el('div', { class: 'stat' }, el('b', {}, m.averageWords), el('span', {}, 'avg words / prompt')),
      el('div', { class: 'stat' }, el('b', {}, `${m.correctionPercent}%`), el('span', {}, 'correction wording'))),
    m.prompts ? [
      el('h2', {}, 'Your style so far'), el('div', { class: 'card' }, el('strong', {}, m.style), el('p', { class: 'muted small' }, m.styleExplanation)),
      el('h2', {}, 'What you ask for'), el('div', { class: 'card' }, el('div', { class: 'chips' }, topChips(m.kindPercent)), el('div', { class: 'chips', style: 'margin-top:8px' }, topChips(m.languagePercent))),
      el('h2', {}, 'When you work (by hour)'), el('div', { class: 'card' }, bars(m.byHour, Array.from({ length: 24 }, (_, i) => `${i}h`))),
      el('h2', {}, 'By weekday'), el('div', { class: 'card' }, bars(m.byWeekday, dayLabels)),
    ] : el('div', { class: 'card muted' }, 'Nothing counted yet. Use a ticked app, then press "Check now" or wait for the next background check (every 15 minutes).'),
    el('div', { class: 'row' },
      el('button', { onclick: async () => { const r = await api.setPaused(!s.paused); await render(); } }, s.paused ? 'Resume' : 'Pause'),
      el('button', { onclick: async () => { try { const r = await api.collectNow(); if (r.skipped) flash(r.skipped === 'paused' ? 'Paused. Resume to collect.' : 'Nothing to do.'); else flash(`Added ${r.kept} new prompts.`); await render(); } catch (e) { flash(e.message, true); } } }, 'Check now'),
      el('button', { onclick: () => { editing = true; render(); } }, 'Change apps')),
    el('div', { class: 'check' }, login, el('label', { for: 'login2' }, 'Start PromptLens when I sign in')),
    el('h2', {}, 'Delete'),
    el('div', { class: 'card' }, el('p', { class: 'small muted' }, 'Stops collecting and permanently erases everything PromptLens stored on this computer.'),
      el('button', { class: 'danger', onclick: async () => {
        if (!confirm('Delete everything PromptLens stored and turn collection off? This cannot be undone.')) return;
        await api.deleteAll(); await render();
render();
      } }, 'Delete everything')),
    el('p', { class: 'small muted' }, 'Closing this window keeps PromptLens running in the tray. Use the tray icon to quit.'),
    msg,
  ];
}

async function render() {
  const s = await api.state();
  let nodes;
  if (!s.consented || editing) nodes = consentScreen(s);
  else { let m; try { m = await api.summary(); } catch { m = { prompts: 0, activeDays: 0, averageWords: 0, correctionPercent: 0, byHour: Array(24).fill(0), byWeekday: Array(7).fill(0) }; } nodes = dashboard(s, m); }
  root.replaceChildren(...nodes.flat(Infinity).filter(Boolean));
  window.scrollTo(0, 0);
}
api.onChanged(() => { if (!editing) render(); });
render();
