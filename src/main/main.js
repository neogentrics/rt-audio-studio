'use strict';
// RT Audio Studio, v1.0 slice 1: projects, recording, listening back, finished files and bringing audio in.
// This process owns the disk and the numbers. The window owns the microphone, the speakers and the two encoders.
const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, clipboard, ipcMain, dialog, Menu, powerSaveBlocker, protocol, safeStorage, screen, session, shell, systemPreferences, utilityProcess } = require('electron');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { readGuides } = require('../core/guides');
const installed = require('../core/installed');
const { checkForUpdate, RELEASES_PAGE, REPOSITORY } = require('../core/update');
const { createUpdater, canSelfUpdate } = require('./updater');
const { createLinking, linkAllFrom } = require('./link');
const appsPanel = require('../core/apps-panel');
const versions = require('../core/versions');
const { appById } = require('../core/suite-apps');
const api = require('./api');
const words = require('../core/words');
const { Settings, remembered } = require('../core/settings');
const { due: whatsNewDue } = require('./core/whats-new-notes/notes');
const { COMMANDS, CHOICES, menuTemplate, forProject, withUpdate, named, themeGroups } = require('../core/commands');
const { list: themeList, followed } = require('../core/themes');
const sharedThemes = require('../core/shared-themes');
const { list: lookList } = require('../core/looks');
const { list: fontList } = require('../core/fonts');
const effects = require('../core/effects');
const { ACX } = require('../core/store-check');
const smartEngine = require('../core/denoise');
const { speechModels } = require('../core/speech-model');
const { listener } = require('./listener');
const { checkSystem, refusePortable } = require('./core/system-check/system-check');

// On a Windows that isn't supported, the portable file says so and closes before anything is read or written (the
// installer turns it away itself: build/installer.nsh). A copy that's already installed carries on.
if (refusePortable({ app, dialog, name: 'RT Audio Studio' })) return;

const ROOT = path.join(__dirname, '..', '..');
const RENDERER = path.join(ROOT, 'src', 'renderer');
// Made from build/icon.svg by `npm run icon`.
const ICON = path.join(ROOT, 'build', 'icon.png');
const module_ = (...parts) => path.join(ROOT, 'node_modules', ...parts);

/**
 * What the window may load from the shared theme: every stylesheet, script, list and typeface in its folder, in its
 * sub-folders too. Not the licences (text for people) and not fonts-folder.mjs, which only this process runs. The folder is
 * the copy theme.lock describes: test/suite.test.cjs fails if anything else is in it.
 */
function sharedTheme(dir = path.join(RENDERER, 'shared', 'theme'), prefix = '') {
  const fs = require('node:fs');
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory()
    ? sharedTheme(path.join(dir, entry.name), `${prefix}${entry.name}/`)
    : /\.(css|js|json|woff2|svg)$/.test(entry.name) ? [`${prefix}${entry.name}`] : []));
}

// Everything the window can load, and nothing else. The encoders stay their own unchanged files, never bundled
// into the app's code, so the LGPL encoder inside the MP3 one can be replaced (decision 6).
const FILES = new Map([
  ['/index.html', path.join(RENDERER, 'index.html')],
  ['/style.css', path.join(RENDERER, 'style.css')],
  ['/app.js', path.join(RENDERER, 'app.js')],
  ['/compare.js', path.join(RENDERER, 'compare.js')],
  ['/room-meter.js', path.join(RENDERER, 'room-meter.js')],
  ...['prompter.html', 'prompter.css', 'prompter.js', 'follow.js'].map((name) => [`/${name}`, path.join(RENDERER, name)]),
  ['/audio.js', path.join(RENDERER, 'audio.js')],
  ['/media.js', path.join(RENDERER, 'media.js')],
  ['/mic-worklet.js', path.join(RENDERER, 'mic-worklet.js')],
  ['/words.js', path.join(RENDERER, 'words.js')],
  ['/explain.js', path.join(RENDERER, 'explain.js')],
  ['/ui.js', path.join(RENDERER, 'ui.js')],
  ['/look-parts.js', path.join(RENDERER, 'look-parts.js')],
  ['/apps.js', path.join(RENDERER, 'apps.js')],
  ['/help.js', path.join(RENDERER, 'help.js')],
  ['/tabs.js', path.join(RENDERER, 'tabs.js')],
  ['/icon.svg', path.join(ROOT, 'build', 'icon.svg')],
  // The What's new window, the same in every app, as copied from recon-core (core.lock).
  ...['whats-new.js', 'whats-new.css'].map((name) => [`/core/whats-new/${name}`, path.join(RENDERER, 'core', 'whats-new', name)]),
  // The shared update card, as copied from recon-core at a tag (core.lock), and the line that lets its plain script load.
  ['/notice-shim.js', path.join(RENDERER, 'notice-shim.js')],
  ...['update-notice.js', 'update-notice.css'].map((name) => [`/core/update-notice/${name}`, path.join(RENDERER, 'core', 'update-notice', name)]),
  // The shared theme, as copied from recon-theme at a tag (theme.lock): its stylesheets, lists, scripts and typefaces.
  ...sharedTheme().map((name) => [`/shared/theme/${name}`, path.join(RENDERER, 'shared', 'theme', name)]),
  ['/vendor/mediabunny.js', module_('mediabunny', 'dist', 'bundles', 'mediabunny.min.cjs')],
  ['/vendor/mp3-encoder.js', module_('@mediabunny', 'mp3-encoder', 'dist', 'bundles', 'mediabunny-mp3-encoder.min.js')],
  ['/vendor/flac-encoder.js', module_('@mediabunny', 'flac-encoder', 'dist', 'bundles', 'mediabunny-flac-encoder.min.js')],
]);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2' };
// 'wasm-unsafe-eval' lets the encoders' WebAssembly run, and they make their workers from blob: addresses.
// Nothing can be fetched from anywhere but the app itself.
const CSP = "default-src 'none'; img-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; style-src 'self'; font-src 'self'; connect-src 'self' data:; base-uri 'none'; form-action 'none'";
const ORIGIN = 'app://rtas';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// For the end-to-end tests only, and never in a built app: file dialogs answer from a folder.
const testDir = !app.isPackaged && process.env.RTAS_TEST_DIALOGS;
const fakeAudio = () => app.commandLine.hasSwitch('use-fake-device-for-media-stream');

let win = null;
let updater = null;
let linking = null;

function chooser() {
  return async (kind, { name = '', extensions = [], folder = '', title = 'Where to put the book’s files' } = {}) => {
    if (testDir) {
      const fs = require('node:fs');
      if (kind === 'import' || kind === 'cover' || kind === 'check' || kind === 'script' || kind === 'theme') return fs.readFileSync(path.join(testDir, 'pick.txt'), 'utf8').trim();
      if (kind === 'export') return path.join(testDir, `export.${extensions[0]}`);
      if (kind === 'folder') return testDir;
      if (kind === 'outside') return fs.existsSync(path.join(testDir, 'outside-yes.txt'));
      if (kind === 'newShow' || kind === 'show') return path.join(testDir, 'Show.rtshow');
      if (kind === 'newEpisode') return path.join(testDir, 'Episode.rtaudio');
      return path.join(testDir, 'Test.rtaudio');
    }
    if (kind === 'new') {
      const r = await dialog.showSaveDialog(win, { title: 'New project', buttonLabel: 'Create', defaultPath: path.join(app.getPath('documents'), 'My project.rtaudio') });
      if (r.canceled) return null;
      return r.filePath.endsWith('.rtaudio') ? r.filePath : `${r.filePath}.rtaudio`;
    }
    if (kind === 'newShow' || kind === 'newEpisode') {
      const [ext, title, start] = kind === 'newShow' ? ['.rtshow', 'New show', 'My show'] : ['.rtaudio', 'New episode', 'Episode 1'];
      const r = await dialog.showSaveDialog(win, { title, buttonLabel: 'Create', defaultPath: path.join(app.getPath('documents'), `${start}${ext}`) });
      if (r.canceled) return null;
      return r.filePath.endsWith(ext) ? r.filePath : `${r.filePath}${ext}`;
    }
    if (kind === 'show') {
      const r = await dialog.showOpenDialog(win, { title: 'Choose a show', defaultPath: app.getPath('documents'), properties: ['openDirectory'] });
      return r.canceled ? null : r.filePaths[0];
    }
    if (kind === 'export') {
      const r = await dialog.showSaveDialog(win, { title: 'Export a finished file', defaultPath: path.join(folder, `${name}.${extensions[0]}`), filters: [{ name: extensions[0].toUpperCase(), extensions }] });
      return r.canceled ? null : r.filePath;
    }
    if (kind === 'folder') {
      const picked = await dialog.showOpenDialog(win, { title, defaultPath: folder, properties: ['openDirectory', 'createDirectory'] });
      return picked.canceled ? null : picked.filePaths[0];
    }
    if (kind === 'check') {
      const picked = await dialog.showOpenDialog(win, { title: 'The folder of files to check', defaultPath: folder, properties: ['openDirectory'] });
      return picked.canceled ? null : picked.filePaths[0];
    }
    if (kind === 'cover') {
      const picked = await dialog.showOpenDialog(win, { title: 'Choose a cover picture', properties: ['openFile'], filters: [{ name: 'Picture', extensions }] });
      return picked.canceled ? null : picked.filePaths[0];
    }
    if (kind === 'outside') {
      // The warning every Recon Towers app gives before a file is saved where the others won't find it.
      const r = await dialog.showMessageBox(win, { type: 'warning', message: 'Save outside the book folder?', detail: 'If you keep it outside this folder, these apps won\u2019t be able to track it.', buttons: ['Save it there', 'Cancel'], defaultId: 1, cancelId: 1 });
      return r.response === 0;
    }
    if (kind === 'script') {
      // Asked from the teleprompter's window, the dialog opens on that screen.
      const picked = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() ?? win, { title: 'Words for the teleprompter', properties: ['openFile'], filters: [{ name: 'Text, Markdown, Word or a book', extensions }] });
      return picked.canceled ? null : picked.filePaths[0];
    }
    const r = await dialog.showOpenDialog(win, kind === 'open'
      ? { title: 'Open a project', properties: ['openDirectory'] }
      : kind === 'theme' ? { title: 'Load a theme file', properties: ['openFile'], filters: [{ name: 'Theme', extensions }] }
      : { title: 'Bring in audio', properties: ['openFile'], filters: [{ name: 'Audio', extensions }] });
    return r.canceled ? null : r.filePaths[0];
  };
}

/**
 * Tell the suite's other apps where this one is. Only an installed copy does: running from the source isn't installed.
 * That is only a file saying where the app is. App Link itself is off until the person turns it on (link.js): nothing listens
 * and no endpoint is published before then.
 */
/** The per-user folder the suite's apps share. Only the tests of the app run from its source say another. */
const sharedDir = () => (!app.isPackaged && process.env.RTAS_LINK_DIR) || installed.sharedFolder();

function sayInstalled() {
  const underTest = !app.isPackaged && process.env.RTAS_INSTALLED_LAUNCH;
  if (!app.isPackaged && !underTest) return;
  const shared = sharedDir();
  const launch = underTest || installed.launchPathFor({ execPath: process.execPath, appImage: process.env.APPIMAGE, portable: process.env.PORTABLE_EXECUTABLE_FILE });
  try { installed.writeInstalled(api.disk, shared, { version: app.getVersion(), launch }); } catch (err) { console.error(err.message); }
}

/** Start another of the suite's apps with one file. A Mac's launch path is the .app, which `open` starts. */
async function openWith(program, file = null) {
  if (testDir) { require('node:fs').writeFileSync(path.join(testDir, 'launched.json'), JSON.stringify([program, file])); return; }
  const files = file ? [file] : [];
  const [run, args] = process.platform === 'darwin' ? ['/usr/bin/open', ['-a', program, ...files]] : [program, files];
  await new Promise((resolve, reject) => {
    const child = spawn(run, args, { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

function open() {
  sayInstalled();
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    const file = url.host === 'rtas' && FILES.get(url.pathname);
    if (!file) return new Response('Not found', { status: 404 });
    return new Response(api.disk.readFile(file), { headers: { 'content-type': TYPES[path.extname(url.pathname)] || 'text/javascript', 'content-security-policy': CSP } });
  });

  // The microphone and the choice of speakers are allowed, to this app's own page. Nothing else is.
  const allowed = (permission) => permission === 'media' || permission === 'speaker-selection';
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(allowed(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => allowed(permission) && String(origin).startsWith(ORIGIN));
  // The app uploads nothing and needs no network, so every request to the network is refused.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_d, callback) => callback({ cancel: true }));

  smartEngine.setFolder(path.join(app.getPath('userData'), 'engines'));
  // Transcripts: the model is kept with the other downloads, and a process of its own does the listening.
  const ears = listener((file) => utilityProcess.fork(file, [], { serviceName: 'RT Audio Studio transcripts' }));
  // Under test, and never in a built app, RTAS_SPEECH=fake stands in for the model and the listening.
  const speech = !app.isPackaged && process.env.RTAS_SPEECH === 'fake'
    ? require('../../test/fake-speech.cjs')()
    : { model: speechModels(path.join(app.getPath('userData'), 'engines')), hear: ears.hear, stop: ears.stop, check: ears.check };
  const service = api.create({
    choose: chooser(),
    send: (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); },
    practiceDir: path.join(app.getPath('userData'), 'Practice.rtaudio'),
    draftsDir: path.join(app.getPath('userData'), 'drafts'),
    scratchDir: path.join(app.getPath('userData'), 'recording'),
    soundsDir: path.join(app.getPath('userData'), 'sounds'),
    installedApps: () => installed.readInstalled(api.disk, sharedDir()),
    launchApp: openWith,
    // The optional downloads (smart noise removal, the speech model): plain requests for fixed addresses, with nothing of
    // the person's in them. Under test, and never in a built app, RTAS_ENGINE_URL says where a local copy of the first is.
    fetchFile: async (url, { timeout = 120000, onBytes = null } = {}) => {
      const from = !app.isPackaged && process.env.RTAS_ENGINE_URL && url.endsWith('.wasm') ? process.env.RTAS_ENGINE_URL : url;
      const res = await fetch(from, { headers: { 'user-agent': 'rt-audio-studio' }, signal: AbortSignal.timeout(timeout) });
      if (!res.ok) throw new Error(`The download answered ${res.status}`);
      if (!onBytes) return Buffer.from(await res.arrayBuffer());
      const parts = [];
      let got = 0;
      let said = 0;
      for await (const piece of res.body) {
        parts.push(piece);
        got += piece.length;
        if (got - said >= 1000000) { said = got; onBytes(got); }
      }
      return Buffer.concat(parts);
    },
    speech,
    speechChoice: { get: () => settings.value.speechModel, set: (id) => settings.set({ speechModel: id }) },
    // The projects opened last, kept in the settings file by the app only (the window can't set them).
    recent: { list: () => settings.value.recent, add: (entry) => settings.set({ recent: remembered(settings.value.recent, entry) }), remove: (dir) => settings.set({ recent: settings.value.recent.filter((r) => r.dir !== dir) }) },
    keepAwake: () => { const id = powerSaveBlocker.start('prevent-app-suspension'); return () => powerSaveBlocker.stop(id); },
  });
  for (const [name, handler] of Object.entries(service.calls)) {
    ipcMain.handle(`rt:${name}`, (event, ...args) => {
      if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed');
      return handler(...args);
    });
  }
  // Asked and answered at once, so the window can't go before what was typed in it is saved.
  ipcMain.on('rt:closing', (event, changes) => {
    if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) { event.returnValue = { close: true }; return; }
    try { event.returnValue = service.closing(changes); } catch (err) { console.error(err); event.returnValue = { close: false, why: err.message, outside: [] }; }
  });
  ipcMain.on('rt:recChunk', (event, samples) => { if (event.senderFrame?.url.startsWith(`${ORIGIN}/`)) service.recChunk(samples); });
  ipcMain.handle('rt:micAccess', () => (process.platform === 'darwin' && !fakeAudio() ? systemPreferences.askForMediaAccess('microphone') : true));

  const settings = new Settings(api.disk, path.join(app.getPath('userData'), 'settings.json'));
  const tables = words.load(api.disk);
  const podcast = words.loadPodcast(api.disk);
  // App Link. Under test, and never in a built app, RTAS_LINK_ANSWER answers its questions as a person would: yes or no.
  const answers = !app.isPackaged && ['yes', 'no'].includes(process.env.RTAS_LINK_ANSWER) ? { answer: process.env.RTAS_LINK_ANSWER, plainKeys: true } : null;
  const say = (key, values = {}) => {
    const flat = words.flatten(tables, words.pickLanguage(settings.value.language, app.getLocale()));
    return (flat[key] ?? key).replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);
  };
  let prompter = null;        // the teleprompter's window, opened below
  linking = createLinking({ electron: { app, dialog, safeStorage }, disk: api.disk, settings, say, window: () => win, folder: sharedDir(), answer: answers,
    // A linked app changed how it looks: follow it, unless that's been turned off here.
    appearance: async (params) => {
      if (!settings.value.followThemes) return false;
      const changes = followed(params, require('../core/settings').LOOKS);
      if (!Object.keys(changes).length) return false;
      settings.set(changes);
      if (win && !win.isDestroyed()) win.webContents.send('rt:ask', 'appearance');
      return true;
    },
    // A linked app's chapter shows in the teleprompter, which opens for it.
    open: async (document) => {
      service.calls.scriptReceive(document);
      if (prompter && !prompter.isDestroyed()) prompter.webContents.send('rt:words');
      openPrompter();
    },
  });
  /** Link all answers `status` for the window: `error` is a code, so the window can say it in the person's language. */
  const linkReply = async (work) => {
    try { return { ...(await work()), error: '' }; } catch (err) { return { ...(await linking.state()), error: String(err?.code || 'failed') }; }
  };
  const english = words.flatten(tables, 'en');
  const run = (id) => { if (win && !win.isDestroyed()) win.webContents.send('rt:command', id); };
  /** Everything the window needs to draw itself in the person's language, and the menu bar to match. */
  const ui = () => {
    const value = settings.value;
    const lang = words.pickLanguage(value.language, app.getLocale());
    const project = service.openKind();
    const flat = words.flatten(tables, lang, project.purpose === 'podcast' ? podcast : {});
    const t = (key, values = {}) => (flat[key] ?? key).replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);
    const version = app.getVersion();
    const update = updater?.status() ?? null;
    Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate({ t, run, settings: value, version, update, mac: process.platform === 'darwin', ...project })));
    const commands = [
      ...COMMANDS.filter(Boolean).map((command) => forProject(command, project)).filter(Boolean).map((command) => withUpdate(command, update, t)).map(([id, menu, key, keys, label]) => ({ id, label: label ?? t(key, { version }), group: t(`menu.${menu}`), keys: keys?.replace('CmdOrCtrl', process.platform === 'darwin' ? '⌘' : 'Ctrl') ?? '' })),
      ...CHOICES.map((c) => ({ id: c.id, label: named(t, c.key, c.name), group: t(`menu.${c.group}`), keys: '' })),
      { id: 'colorSafe', label: t('menu.colorSafe'), group: t('menu.view'), keys: '' },
      { id: 'explain', label: t('menu.explain'), group: t('menu.view'), keys: '' },
    ];
    const themes = { groups: themeGroups(t), families: themeList.families.map(({ id, group, light, dark }) => ({ id, group, light, dark })) };
    // The shared lists, whole, for the picker: it draws the colours, looks and typefaces from them (README, section 9).
    const shared = { themes: themeList, looks: lookList, fonts: fontList };
    return { settings: value, version, commands, themes, shared, moved: settings.moved, languages: words.LANGUAGES, effects: { order: effects.ORDER, schema: effects.EFFECTS }, pack: { lang, dir: words.direction(lang), words: flat, english, podcast: project.purpose === 'podcast' } };
  };
  const trusted = (handler) => (event, ...args) => {
    if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed');
    return handler(...args);
  };
  ipcMain.handle('rt:ui', trusted(ui));

  // The fonts a person adds: kept as plain files in one folder of this app's own data folder, checked again here, never uploaded.
  // The four handlers and createFolderStorage are the theme's (theme/README.md, section 8); the page is not trusted to have checked.
  const fonts = import(pathToFileURL(path.join(RENDERER, 'shared', 'theme', 'fonts-folder.mjs')).href)
    .then((m) => m.createFolderStorage(path.join(app.getPath('userData'), 'fonts')));
  ipcMain.handle('fonts:list', trusted(async () => (await fonts).list()));
  ipcMain.handle('fonts:read', trusted(async (id) => (await fonts).read(id)));
  ipcMain.handle('fonts:write', trusted(async (meta, bytes) => (await fonts).write(meta, new Uint8Array(bytes))));
  ipcMain.handle('fonts:remove', trusted(async (id) => (await fonts).remove(id)));

  const LINKS = {
    website: 'https://recontowers.com/projects/rt-audio-studio/',
    whatsNew: `https://github.com/${REPOSITORY}/blob/main/CHANGELOG.md`,
    report: `https://github.com/${REPOSITORY}/issues`,
    source: `https://github.com/${REPOSITORY}`,
    download: RELEASES_PAGE,
    acxRules: ACX.url,
    patreon: 'https://www.patreon.com/ReconTowersSoftware',
  };
  const DOCUMENTS = { license: 'LICENSE', notices: 'THIRD_PARTY_NOTICES.md' };
  const details = () => `RT Audio Studio ${app.getVersion()}. Electron ${process.versions.electron}, Chromium ${process.versions.chrome}, Node ${process.versions.node}. ${os.type()} ${os.release()} ${process.arch}`;
  ipcMain.handle('rt:guides', trusted(() => readGuides(api.disk, path.join(ROOT, 'help'))));
  ipcMain.handle('rt:aboutInfo', trusted(() => ({ name: 'RT Audio Studio', version: app.getVersion(), details: details(), year: new Date().getFullYear() })));
  ipcMain.handle('rt:copyDetails', trusted(() => clipboard.writeText(details())));
  ipcMain.handle('rt:copyText', trusted((text) => clipboard.writeText(String(text).slice(0, 100000))));
  // The window names a link, never an address.
  ipcMain.handle('rt:openLink', trusted((which) => { if (!Object.hasOwn(LINKS, which)) return null;
    // Under test no browser is started: the address is written down instead.
    if (testDir) return require('node:fs').writeFileSync(path.join(testDir, 'opened.txt'), LINKS[which]);
    return shell.openExternal(LINKS[which]);
  }));
  ipcMain.handle('rt:document', trusted((which) => (Object.hasOwn(DOCUMENTS, which) ? api.disk.readFile(path.join(ROOT, DOCUMENTS[which])).toString('utf8') : '')));
  const selfUpdates = canSelfUpdate({ platform: process.platform, env: process.env, packaged: app.isPackaged, supported: checkSystem().ok });
  updater = createUpdater({
    version: app.getVersion(),
    engine: selfUpdates ? require('electron-updater').autoUpdater : null,
    // Under test, GitHub isn't asked: the answer is the one for an app with no release.
    ask: () => checkForUpdate(app.getVersion(), testDir ? async () => ({ status: 404 }) : fetch),
    busy: () => service.busy(),
    quit: (then) => { app.prependOnceListener('quit', then); app.quit(); },
    onStatus: (status) => {
      ui();   // the menus change with it
      if (win && !win.isDestroyed()) win.webContents.send('rt:update', status);
    },
  });
  ipcMain.handle('rt:checkUpdates', trusted(() => updater.check()));
  // Under test, and never in a built app, RTAS_FAKE_UPDATE says an update is ready, so the card can be seen.
  const fakeUpdate = !app.isPackaged && /^\d+\.\d+\.\d+$/.test(process.env.RTAS_FAKE_UPDATE ?? '') ? { state: 'ready', version: process.env.RTAS_FAKE_UPDATE } : null;
  ipcMain.handle('rt:updateStatus', trusted(() => fakeUpdate ?? updater.status()));
  // The new version starts while this one is still closing, so this one stops claiming to be the only one running.
  ipcMain.handle('rt:installUpdate', trusted(() => updater.install({ before: () => app.releaseSingleInstanceLock(), failed: () => app.requestSingleInstanceLock() })));
  ipcMain.handle('rt:setSettings', trusted(({ appLink: _never, seenVersion: _kept, recent: _recent, speechModel: _model, ...changes }) => {
    settings.set(changes);
    if (settings.value.followThemes && ['theme', 'mode', 'surface', 'crystal', 'colorSafe'].some((key) => key in changes)) {
      const { theme, mode, surface, crystal, colorSafe } = settings.value;
      // Auto goes as the name linked apps already know for it.
      linking.tell('appearance', { theme: mode === 'auto' ? 'system' : theme, mode, surface, crystal, colorSafe }).catch((err) => console.error(`App Link: ${err.message}`));
    }
    return ui();
  }));
  // A person's own themes, kept once for every app in the suite's shared folder.
  ipcMain.handle('rt:themesList', trusted(() => sharedThemes.listThemes(api.disk, sharedDir())));
  ipcMain.handle('rt:themeSave', trusted((name) => { sharedThemes.saveTheme(api.disk, sharedDir(), name, settings.value.brand); return sharedThemes.listThemes(api.disk, sharedDir()); }));
  ipcMain.handle('rt:themeUse', trusted((id) => {
    const found = sharedThemes.listThemes(api.disk, sharedDir()).find((one) => one.id === id);
    if (found) settings.set({ brand: found.brand });
    return ui();
  }));
  // A theme file from anywhere: checked, kept for every app, and put on.
  ipcMain.handle('rt:themeLoad', trusted(async () => {
    const file = await chooser()('theme', { extensions: ['json'] });
    if (!file) return null;
    const { name, brand } = sharedThemes.readTheme(api.disk.readFile(file).toString('utf8'));
    sharedThemes.saveTheme(api.disk, sharedDir(), name, brand);
    settings.set({ brand });
    return ui();
  }));
  // What's new. After an update, once for each version: the notes of the versions since the one last shown. A first run has
  // nothing to be new since, and is only noted. `onStart` is the window asking after it opens; without it, it is the person
  // asking for this version's notes again (About), which changes nothing.
  ipcMain.handle('rt:whatsNew', trusted(({ onStart } = {}) => {
    const current = app.getVersion();
    let changelog = '';
    try { changelog = api.disk.readFile(path.join(ROOT, 'CHANGELOG.md')).toString('utf8'); } catch { /* a copy without it has nothing to show */ }
    const { notes, remember } = whatsNewDue({ changelog, current, seen: settings.value.seenVersion, fresh: settings.fresh, onStart: !!onStart });
    if (remember) settings.set({ seenVersion: remember });
    return notes;
  }));
  // App Link's switch cannot be turned on by a setting changed behind its back: it goes through linking.set, which starts it.
  ipcMain.handle('rt:linkState', trusted(() => linkReply(() => linking.state())));
  ipcMain.handle('rt:linkSet', trusted((on) => linkReply(() => linking.set(on === true))));
  ipcMain.handle('rt:linkPair', trusted((id) => linkReply(() => linking.pair(id))));
  ipcMain.handle('rt:linkUnlink', trusted((id) => linkReply(() => linking.unlink(id))));
  // The apps panel: what is installed here (a file each app leaves) and, with App Link on, what answers.
  const installedApps = () => installed.readInstalled(api.disk, sharedDir());
  // The first look waits for App Link to have started, so the dot doesn't say it's off while it's still coming on.
  let linkStarted = Promise.resolve();
  // The latest versions, asked for only when the panel is opened or refreshed. Under test, a file stands in for the site.
  const newest = versions.latestVersions({
    read: async () => {
      if (testDir) {
        const file = path.join(testDir, 'versions.json');
        try { return { status: 200, text: api.disk.readFile(file).toString('utf8') }; } catch { return { status: 404, text: '' }; }
      }
      const res = await fetch(versions.VERSIONS_URL, { headers: { 'user-agent': 'rt-audio-studio' }, signal: AbortSignal.timeout(10000) });
      return { status: res.status, text: await res.text() };
    },
  });
  // The installer leaves its uninstaller beside the program: that copy updates itself.
  const byInstaller = (entry) => process.platform === 'win32' && api.disk.exists(path.join(path.dirname(entry.launch), `Uninstall ${path.basename(entry.launch)}`));
  ipcMain.handle('rt:apps', trusted(async (check) => {
    await linkStarted;
    const latest = check === true ? await newest() : null;
    return appsPanel.panel({ installed: installedApps(), link: await linking.state(), self: installed.ID, latest, byInstaller });
  }));
  // Only the store's own page for that app, as its versions file says and versions.parse allows.
  ipcMain.handle('rt:appDownload', trusted(async (id) => {
    const url = (await newest()).apps[id]?.url;
    if (url) await shell.openExternal(url);
    return !!url;
  }));
  ipcMain.handle('rt:appOpen', trusted(async (id) => {
    const other = installedApps().find((entry) => entry.id === id && entry.id !== installed.ID);
    if (!other || !appById(other.id)) return false;
    try { await openWith(other.launch); return true; } catch (err) { console.error(err.message); return false; }
  }));
  // Only the suite's own store pages, never an address the window names.
  ipcMain.handle('rt:appGet', trusted((id) => { const other = appById(id); return other ? shell.openExternal(other.page) : null; }));

  win = new BrowserWindow({
    width: 1100,
    height: 820,
    minWidth: 700,
    minHeight: 500,
    title: 'RT Audio Studio',
    icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  // A Mac takes no window icon: the Dock's is set instead, while the app runs from its source.
  if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(ICON);
  // ---- The teleprompter: a window of its own, on a second screen when there is one ----

  function openPrompter() {
    if (prompter && !prompter.isDestroyed()) { prompter.focus(); return; }
    const home = screen.getDisplayMatching(win.getBounds());
    const other = screen.getAllDisplays().find((d) => d.id !== home.id);
    prompter = new BrowserWindow({
      ...(other ? { ...other.workArea } : { width: 900, height: 600 }),
      minWidth: 480,
      minHeight: 320,
      title: 'RT Audio Studio',
      icon: ICON,
      backgroundColor: '#000000',
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'prompter-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    if (other) prompter.maximize();
    prompter.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    prompter.webContents.on('will-navigate', (event) => event.preventDefault());
    prompter.on('closed', () => { prompter = null; });
    prompter.loadURL(`${ORIGIN}/prompter.html`);
  }
  const fromApp = (event) => event.senderFrame?.url.startsWith(`${ORIGIN}/`);
  ipcMain.handle('rt:prompterOpen', trusted(() => openPrompter()));
  ipcMain.on('rt:prompterClose', (event) => { if (fromApp(event)) prompter?.close(); });
  ipcMain.on('rt:prompterAsk', (event, what) => { if (fromApp(event) && what === 'chapters') win.webContents.send('rt:ask', what); });
  ipcMain.on('rt:follow', (event, message) => { if (fromApp(event) && prompter && !prompter.isDestroyed()) prompter.webContents.send('rt:follow', message); });
  // It goes when the app's window goes.
  win.on('closed', () => prompter?.destroy());

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  // However the window goes, a take being recorded is finished and kept first.
  // The window itself asks first (rt:closing). This is for a window that went without asking.
  win.on('closed', () => service.shutDown());
  win.webContents.on('render-process-gone', () => service.shutDown());
  // Windows sign-out or shutdown closes a window without asking it. With something unsaved it is held, and the app is
  // quit the ordinary way, which saves first. (Linux gives no warning: the copy of what is typed covers it.)
  win.on('query-session-end', (event) => { if (service.unsaved()) { event.preventDefault(); app.quit(); } });
  // Not before-quit: that comes before the window has had its say, and a quit it stops must leave a take running.
  app.on('will-quit', () => service.shutDown());
  win.loadURL(`${ORIGIN}/index.html`);
  updater.start();
  // On only if the person turned it on before. Then, if another app's Link all started this one, it's asked about.
  linkStarted = linking.start().catch((err) => console.error(`App Link: ${err.message}`));
  app.on('will-quit', () => { linking.stop(); });
  const startedByLinkAll = linkAllFrom(process.argv);
  if (startedByLinkAll.asked) win.webContents.once('did-finish-load', () => { linking.linkAllAsked(startedByLinkAll).catch((err) => console.error(`App Link: ${err.message}`)); });
  if (process.env.RTAS_SMOKE) win.webContents.once('did-finish-load', () => { console.log('rtas: window loaded'); app.quit(); });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
    // Link all starts an app that is already open the same way: a second start, which hands this one its argument.
    const asked = linkAllFrom(argv);
    if (asked.asked && linking) linking.linkAllAsked(asked).catch((err) => console.error(`App Link: ${err.message}`));
  });
  app.whenReady().then(open);
  app.on('window-all-closed', () => app.quit());
}
