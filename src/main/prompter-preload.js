'use strict';
// What the teleprompter window can ask for: the project's words, to choose them, the app's words, and to close.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('prompter', {
  get: () => ipcRenderer.invoke('rt:scriptGet'),
  pick: () => ipcRenderer.invoke('rt:scriptPick'),
  trace: (take, samples) => ipcRenderer.invoke('rt:scriptTrace', { take, samples }),
  guess: (request) => ipcRenderer.invoke('rt:scriptGuess', request),
  unlock: (password, keep) => ipcRenderer.invoke('rt:scriptUnlock', { password, keep }),
  addChapters: () => ipcRenderer.send('rt:prompterAsk', 'chapters'),
  inReader: () => ipcRenderer.invoke('rt:scriptInReader'),
  sentDone: () => ipcRenderer.invoke('rt:scriptSentDone'),
  onWords: (cb) => ipcRenderer.on('rt:words', () => cb()),
  ui: () => ipcRenderer.invoke('rt:ui'),
  close: () => ipcRenderer.send('rt:prompterClose'),
  onFollow: (cb) => ipcRenderer.on('rt:follow', (_e, message) => cb(message)),
});
