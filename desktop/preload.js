'use strict';
// The only bridge between the window and the app. The window gets these few functions and nothing else.
const { contextBridge, ipcRenderer } = require('electron');
const call = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld('promptlens', {
  state: () => call('pl:state'),
  grant: (apps, startAtLogin) => call('pl:grant', apps, startAtLogin),
  setPaused: paused => call('pl:pause', paused),
  collectNow: () => call('pl:collect'),
  summary: () => call('pl:summary'),
  setStartAtLogin: on => call('pl:login', on),
  deleteAll: () => call('pl:delete'),
  quit: () => call('pl:quit'),
  onChanged: fn => ipcRenderer.on('pl:changed', () => fn()),
});
