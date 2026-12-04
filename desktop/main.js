'use strict';
// PromptLens desktop app. Shows the consent window, then keeps collecting quietly from the tray.
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, powerMonitor, shell, protocol, net } = require('electron');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const path = require('node:path');

// Packaged builds carry the shared code in ./core; in development it is read from ../cli/lib.
const corePath = fs.existsSync(path.join(__dirname, 'core', 'service.js')) ? path.join(__dirname, 'core') : path.join(__dirname, '..', 'cli', 'lib');
const service = require(path.join(corePath, 'service.js'));

const INTERVAL_MS = 15 * 60 * 1000;
let win = null;
let tray = null;
let timer = null;
let quitting = false;

// The window is served from a private app:// scheme (not file://) so the strict CSP can apply.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
const UI_DIR = path.join(__dirname, 'renderer');
function serveUi() {
  protocol.handle('app', req => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(UI_DIR, rel));
    if (!file.startsWith(UI_DIR + path.sep)) return new Response('Not found', { status: 404 }); // no path traversal
    return net.fetch(pathToFileURL(file).toString());
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => showWindow());

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 760, height: 780, minWidth: 560, minHeight: 560, show: false, title: 'PromptLens',
    backgroundColor: '#0f1219', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.removeMenu();
  win.loadURL('app://ui/index.html');
  win.once('ready-to-show', () => win.show());
  // Never navigate away or open new windows from the app window; links go to the real browser.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  // Closing the window hides it; collection continues from the tray.
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.on('closed', () => { win = null; });
}

function buildTray() {
  const png = path.join(__dirname, 'build', 'icon.png');
  const img = fs.existsSync(png) ? nativeImage.createFromPath(png).resize({ width: 16, height: 16 }) : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip('PromptLens');
  const refresh = () => {
    const s = service.state();
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: s.consented ? (s.paused ? 'PromptLens: paused' : 'PromptLens: running') : 'PromptLens: not enabled', enabled: false },
      { label: 'Open', click: showWindow },
      { label: s.paused ? 'Resume collecting' : 'Pause collecting', enabled: s.consented, click: () => { service.setPaused(!s.paused); refresh(); notifyWindow(); } },
      { type: 'separator' },
      { label: 'Quit (stops collecting)', click: () => { quitting = true; app.quit(); } },
    ]));
  };
  refresh();
  tray.on('click', showWindow);
  return refresh;
}
let refreshTray = () => {};
const notifyWindow = () => { if (win && !win.isDestroyed()) win.webContents.send('pl:changed'); };

async function runTick() {
  try { await service.tick(); } catch (e) { console.error('tick failed:', e.message); }
  refreshTray(); notifyWindow();
}
function startBackground() {
  clearInterval(timer);
  timer = setInterval(runTick, INTERVAL_MS);
  setTimeout(runTick, 15 * 1000);
}

// Only our own window may call the bridge.
const fromOurWindow = e => !!win && e.sender === win.webContents && String(e.senderFrame?.url || '').startsWith('app://ui/');
const handle = (channel, fn) => ipcMain.handle(channel, async (e, ...args) => {
  if (!fromOurWindow(e)) throw new Error('Not allowed.');
  return fn(...args);
});
const loginOn = () => app.getLoginItemSettings().openAtLogin;

handle('pl:state', () => ({ ...service.state(), startAtLogin: loginOn() }));
handle('pl:grant', (apps, startAtLogin) => {
  const s = service.grant(apps);
  app.setLoginItemSettings({ openAtLogin: startAtLogin === true });
  refreshTray(); startBackground(); setTimeout(runTick, 500);
  return { ...s, startAtLogin: loginOn() };
});
handle('pl:pause', paused => { const s = service.setPaused(paused === true); refreshTray(); return { ...s, startAtLogin: loginOn() }; });
handle('pl:collect', async () => { const r = await service.tick(); refreshTray(); return r; });
handle('pl:summary', () => service.summary());
handle('pl:login', on => { app.setLoginItemSettings({ openAtLogin: on === true }); return loginOn(); });
handle('pl:delete', async () => {
  const r = await service.deleteAll();
  app.setLoginItemSettings({ openAtLogin: false });
  refreshTray();
  return r;
});
handle('pl:quit', () => { quitting = true; app.quit(); });

app.whenReady().then(() => {
  serveUi();
  refreshTray = buildTray();
  createWindow();
  if (service.state().consented) startBackground();
  powerMonitor.on('resume', () => { if (service.state().consented) setTimeout(runTick, 5000); });
});
app.on('before-quit', () => { quitting = true; clearInterval(timer); });
app.on('window-all-closed', () => { /* keep running in the tray */ });
