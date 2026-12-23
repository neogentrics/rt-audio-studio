'use strict';
// When a copy updates itself (v1.4), against a stand-in for electron-updater. A real download and a real restart are
// test/update/, which runs a built app against a feed on this computer.
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { createUpdater, canSelfUpdate, NOBODY, FIRST_LOOK_MS, LOOK_EVERY_MS } = require('../src/main/updater');
const { offered } = require('../src/core/update');
const { menuTemplate } = require('../src/core/commands');

test('only the installed Windows app and the AppImage update themselves', () => {
  const can = (platform, env = {}, packaged = true) => canSelfUpdate({ platform, env, packaged });
  // A computer the installer would turn away is never updated by itself.
  assert.strictEqual(canSelfUpdate({ platform: 'win32', env: {}, packaged: true, supported: false }), false);
  assert.strictEqual(can('win32'), true);
  assert.strictEqual(can('win32', { PORTABLE_EXECUTABLE_DIR: 'C:\\Tools' }), false, 'the portable file');
  assert.strictEqual(can('linux', { APPIMAGE: '/home/a/RTAudioStudio.AppImage' }), true);
  assert.strictEqual(can('linux'), false, 'the .deb');
  assert.strictEqual(can('darwin'), false, 'a Mac: only a signed app may replace itself');
  assert.strictEqual(can('win32', {}, false), false, 'run from source');
  assert.strictEqual(can('win32', { RTAS_NO_UPDATES: '1' }), false);
});

test('only a later version is offered, and a finished one is never offered an early one', () => {
  assert.strictEqual(offered('1.0.0', '1.4.0'), true);
  assert.strictEqual(offered('1.0.0', '1.4.0-alpha.1'), false);
  assert.strictEqual(offered('1.4.0', '1.5.0-beta.1'), false);
  assert.strictEqual(offered('1.4.0-alpha.1', '1.4.0-alpha.2'), true);
  assert.strictEqual(offered('1.4.0-alpha.2', '1.4.0'), true);
  assert.strictEqual(offered('1.4.0', '1.0.0'), false);
  assert.strictEqual(offered('1.4.0', '1.4.0'), false);
});

/** A stand-in for electron-updater's autoUpdater: it says what it's asked to say. */
function standIn(answer = async () => ({ isUpdateAvailable: false })) {
  const engine = new EventEmitter();
  engine.calls = [];
  engine.isUpdateSupported = (info) => !info.tooNewForThisComputer;
  engine.checkForUpdates = () => { engine.calls.push('check'); return answer(engine); };
  engine.quitAndInstall = (...args) => engine.calls.push(['quitAndInstall', ...args]);
  return engine;
}

function make({ version = '1.4.0', engine = standIn(), ask = async () => ({ state: 'current', version }) } = {}) {
  const seen = { states: [], timers: [], soon: [] };
  const doing = { now: null };
  const updater = createUpdater({
    version, engine, ask, busy: () => doing.now, onStatus: (s) => seen.states.push(`${s.state} ${s.version}`),
    timers: { setTimeout: (run, ms) => seen.timers.push({ run, ms }), setInterval: (run, ms) => { seen.timers.push({ run, ms }); }, setImmediate: (run) => seen.soon.push(run) },
  });
  return { updater, engine, seen, doing };
}

test('it downloads by itself, takes no early version for a finished one, and sends no id of this computer', async () => {
  const { engine } = make();
  assert.deepStrictEqual([engine.autoDownload, engine.autoInstallOnAppQuit, engine.allowDowngrade, engine.allowPrerelease], [true, true, false, false]);
  assert.deepStrictEqual(engine.requestHeaders, { 'x-user-staging-id': NOBODY });
  assert.strictEqual(await engine.isUpdateSupported({ version: '1.5.0' }), true);
  assert.strictEqual(await engine.isUpdateSupported({ version: '1.5.0-alpha.1' }), false);
  assert.strictEqual(await engine.isUpdateSupported({ version: '1.5.0', tooNewForThisComputer: true }), false, 'its own rules still count');
  assert.strictEqual(make({ version: '1.5.0-alpha.1' }).engine.allowPrerelease, true);
});

test('downloading, then ready, and ready it stays', () => {
  const { updater, engine, seen } = make();
  engine.emit('update-available', { version: '1.5.0' });
  engine.emit('update-downloaded', { version: '1.5.0' });
  // The next look, six hours on, finds the same version; then one is made with no network.
  engine.emit('update-available', { version: '1.5.0' });
  engine.emit('error', new Error('offline'));
  assert.deepStrictEqual(updater.status(), { state: 'ready', version: '1.5.0' });
  assert.deepStrictEqual(seen.states, ['downloading 1.5.0', 'ready 1.5.0']);
});

test('a download that fails says so', () => {
  const { updater, engine } = make();
  engine.emit('update-available', { version: '1.5.0' });
  engine.emit('error', new Error('the checksum is wrong'));
  assert.deepStrictEqual(updater.status(), { state: 'download-failed', version: '1.5.0' });
});

test('it looks eight seconds after starting and every six hours, but not while recording', async () => {
  const { updater, engine, seen, doing } = make();
  updater.start();
  assert.deepStrictEqual(seen.timers.map((x) => x.ms), [FIRST_LOOK_MS, LOOK_EVERY_MS]);
  doing.now = 'recording';
  await seen.timers[0].run();
  assert.deepStrictEqual(engine.calls, []);
  doing.now = null;
  await seen.timers[1].run();
  assert.deepStrictEqual(engine.calls, ['check']);
});

test('a copy that doesn’t update itself looks only when asked', async () => {
  const { updater, seen } = make({ engine: null, ask: async () => ({ state: 'found', version: '1.5.0' }) });
  updater.start();
  assert.deepStrictEqual(seen.timers, []);
  assert.deepStrictEqual(await updater.check(), { state: 'found', version: '1.5.0', selfUpdates: false });
  assert.deepStrictEqual(updater.install(), { done: false, why: null });
});

test('Check for Updates answers, even when the release has no update files', async () => {
  assert.deepStrictEqual(await make().updater.check(), { state: 'current', version: '1.4.0', selfUpdates: true });
  const found = make({ engine: standIn(async (engine) => { engine.emit('update-available', { version: '1.5.0' }); return { isUpdateAvailable: true, downloadPromise: Promise.reject(new Error('cut off')) }; }) });
  assert.deepStrictEqual(await found.updater.check(), { state: 'downloading', version: '1.5.0', selfUpdates: true });
  const broken = make({ engine: standIn(async () => { throw new Error('Cannot find latest.yml'); }), ask: async () => ({ state: 'found', version: '1.5.0' }) });
  assert.deepStrictEqual(await broken.updater.check(), { state: 'found', version: '1.5.0', selfUpdates: true });
});

test('Restart to update waits for a recording, or a file being written', () => {
  const { updater, engine, seen, doing } = make();
  const around = [];
  const install = () => updater.install({ before: () => around.push('before'), failed: () => around.push('failed') });
  assert.deepStrictEqual(install(), { done: false, why: null }, 'nothing is ready');
  engine.emit('update-downloaded', { version: '1.5.0' });
  for (const why of ['recording', 'busy']) {
    doing.now = why;
    assert.deepStrictEqual(install(), { done: false, why });
  }
  assert.deepStrictEqual([around, seen.soon.length], [[], 0], 'nothing was touched');
  doing.now = null;
  assert.deepStrictEqual(install(), { done: true, why: null });
  assert.deepStrictEqual(install(), { done: false, why: null }, 'once only');
  seen.soon[0]();
  assert.deepStrictEqual(engine.calls, [['quitAndInstall', true, true]]);
  // The installer couldn't be started: the app is still here, and says so.
  engine.emit('error', new Error('no installer'));
  assert.deepStrictEqual([around, updater.status().state], [['before', 'failed'], 'download-failed']);
});

test('once an update is ready, the Help menu says Restart to Update in place of Check for Updates', () => {
  const help = (update) => menuTemplate({ t: (key, v) => `${key}${v?.version ? ` ${v.version}` : ''}`, run: () => {}, settings: {}, version: '1.4.0', update }).find((m) => m.id === 'help').submenu.map((i) => `${i.id}: ${i.label}`);
  assert.ok(help(null).includes('checkUpdates: menu.checkUpdates 1.4.0'));
  assert.ok(help({ state: 'downloading', version: '1.5.0' }).some((i) => i.startsWith('checkUpdates:')));
  const ready = help({ state: 'ready', version: '1.5.0' });
  assert.ok(ready.includes('restartUpdate: about.restartVersion 1.5.0'));
  assert.ok(!ready.some((i) => i.startsWith('checkUpdates:')));
});

test('the update library gets a logger that never throws, even when the output is gone', async () => {
  const { safeLogger } = require('../src/main/safe-logger');
  // A console whose pipe is closed: every write throws, as it does when whatever started the app has gone away.
  const closed = new Proxy({}, { get: () => () => { throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }); } });
  const logger = safeLogger(closed);
  for (const level of ['info', 'warn', 'error', 'debug']) assert.doesNotThrow(() => logger[level]('Checking for update', { a: 1 }), level);
  // And a console that works still gets the line.
  const lines = [];
  safeLogger({ info: (...a) => lines.push(['info', ...a]) }).info('Found version 1.5.2');
  assert.deepStrictEqual(lines, [['info', 'Found version 1.5.2']]);
  // The updater hands it to electron-updater, in place of the console that the library uses on its own.
  const { engine } = make();
  assert.ok(engine.logger, 'a logger is set');
  for (const level of ['info', 'warn', 'error', 'debug']) assert.strictEqual(typeof engine.logger[level], 'function', level);
  assert.notStrictEqual(engine.logger, console);
});

test('a failed update check on a closed output is only a failed check', async () => {
  const realError = console.error;
  console.error = () => { throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }); };
  try {
    const engine = standIn(async () => { throw new Error('offline'); });
    const { updater } = make({ engine, ask: async () => ({ state: 'current', version: '1.4.0' }) });
    const answer = await updater.check();
    assert.strictEqual(answer.state, 'current', 'it still answers');
    engine.emit('error', new Error('offline'));   // the library's own error event: logging it can't throw either
  } finally { console.error = realError; }
});
