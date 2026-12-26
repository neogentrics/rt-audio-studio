'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const calls = ['state', 'newProject', 'openProject', 'closeProject', 'micAccess', 'monitor', 'recStart', 'recStop', 'takeOpen', 'takeView', 'takeRead', 'takeEdit', 'takeStep', 'takeReadings', 'chapters', 'coverPick', 'coverRemove', 'm4bStart', 'm4bNext', 'm4bFrame', 'm4bFinish', 'm4bAbort', 'bookExportStart', 'bookExportItem', 'bookExportEnd', 'recipes', 'recipeSave', 'recipeDelete', 'recipeApply', 'takeRetake', 'takeKeep', 'takeRemove', 'takeRestore', 'takeUse', 'takePick', 'takesExport', 'compareOpen', 'compareRead', 'compareClose', 'takeSentence', 'takePauses', 'takeMark', 'recMark',
  'exportStart', 'exportNext', 'exportWrite', 'exportSize', 'exportRead', 'exportMeasure', 'exportLevels', 'exportAgain', 'exportFinish', 'exportAbort',
  'checkStart', 'checkFile', 'checkRead', 'checkPiece', 'checkFileEnd', 'checkReport', 'checkEnd', 'importPick', 'importRead', 'importBegin', 'importChunk', 'importEnd', 'guestSet', 'guestRemove', 'guestLineUp', 'guestMatch', 'ui', 'setSettings',
  'scriptGet', 'scriptPick', 'scriptTrace', 'scriptGuess', 'scriptUnlock', 'scriptChapters', 'scriptSentDone', 'prompterOpen', 'fields', 'draft', 'recovery', 'workAs', 'outsideSeen', 'recentList', 'openRecent', 'forgetRecent', 'showNew', 'episodeNew', 'showSet', 'recordStyleSet', 'musicSet', 'lengthsSet', 'bedSet', 'soundsList', 'soundAdd', 'soundRemove', 'soundRead', 'episodeNotes', 'episodeNotesText', 'episodeExportStart', 'copyText',
  'smartStatus', 'smartGet', 'smartRemove', 'transcriptStatus', 'transcriptModelGet', 'transcriptModelChoose', 'transcriptModelRemove', 'transcriptGet', 'transcriptStart', 'transcriptStop', 'transcriptSave', 'transcriptFix', 'transcriptWho', 'transcriptName', 'transcriptEngine', 'practice', 'guides', 'aboutInfo', 'whatsNew', 'copyDetails', 'openLink', 'document', 'checkUpdates', 'updateStatus', 'installUpdate', 'linkState', 'linkSet', 'linkPair', 'linkUnlink', 'apps', 'appOpen', 'appGet', 'appDownload', 'themesList', 'themeSave', 'themeUse', 'themeLoad'];

const rt = Object.fromEntries(calls.map((name) => [name, (...args) => ipcRenderer.invoke(`rt:${name}`, ...args)]));
rt.closing = (changes) => ipcRenderer.sendSync('rt:closing', changes);
rt.onOutside = (cb) => ipcRenderer.on('rt:outside', (_e, one) => cb(one));
rt.onAsk = (cb) => ipcRenderer.on('rt:ask', (_e, what) => cb(what));
rt.follow = (message) => ipcRenderer.send('rt:follow', message);
rt.recChunk = (samples) => ipcRenderer.send('rt:recChunk', samples);
rt.onRecStatus = (cb) => ipcRenderer.on('rt:recStatus', (_e, status) => cb(status));
rt.onProgress = (cb) => ipcRenderer.on('rt:progress', (_e, fraction) => cb(fraction));
rt.onCommand = (cb) => ipcRenderer.on('rt:command', (_e, id) => cb(id));
rt.onTranscript = (cb) => ipcRenderer.on('rt:transcript', (_e, what) => cb(what));
rt.onUpdate = (cb) => ipcRenderer.on('rt:update', (_e, status) => cb(status));
contextBridge.exposeInMainWorld('rt', rt);
// The fonts a person adds, for the theme's fonts-user.js (theme/README.md, section 8).
contextBridge.exposeInMainWorld('reconFonts', {
  list: () => ipcRenderer.invoke('fonts:list'),
  read: (id) => ipcRenderer.invoke('fonts:read', id),
  write: (meta, bytes) => ipcRenderer.invoke('fonts:write', meta, bytes),
  remove: (id) => ipcRenderer.invoke('fonts:remove', id),
});
