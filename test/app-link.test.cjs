'use strict';
// App Link (the suite's linking protocol): off means nothing listens, on means it listens and links, a link survives an update,
// and an app is only ever linked because the person said yes. The apps on the other end are made up here, and use the same code.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { AppLink, call, endpointFor } = require('../src/core/app-link');
const { LinkStore } = require('../src/core/links');
const { clean } = require('../src/core/settings');
const { createLinking, linkAllFrom } = require('../src/main/link');
const { linkability } = require('../src/core/suite-apps');

const disk = new Disk();
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtal-'));
// "Encryption" that is only a change, so a test can tell a key was never written as it is.
const crypt = (safe = true) => ({ safe: () => safe, encrypt: (text) => Buffer.from([...Buffer.from(text)].map((b) => b ^ 0x5a)), decrypt: (bytes) => Buffer.from([...bytes].map((b) => b ^ 0x5a)).toString('utf8') });

function appIn(root, { version = '1.5.0', ask = async () => true, safe = true } = {}) {
  const folder = path.join(root, 'shared');
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const store = new LinkStore({ disk, file: path.join(dataDir, 'keys.bin'), crypt: crypt(safe) });
  return { link: new AppLink({ folder, dataDir, version, store, ask, disk }), store, folder, dataDir, file: path.join(folder, 'rt-audio-studio.json') };
}
const reachable = (endpoint) => new Promise((resolve) => { const sock = net.connect(endpoint); sock.on('connect', () => { sock.destroy(); resolve(true); }); sock.on('error', () => resolve(false)); });
const refused = async (promise) => promise.then(() => null, (err) => err.code);
const PEER = { app: 'rt-story-tracker', name: 'RT Story Tracker', protocol: 1, minProtocol: 1, accepts: ['markdown', 'text'] };

test('App Link off: nothing listens, no file says where to reach the app, and a copy never started has nothing to stop', async () => {
  const a = appIn(fresh());
  assert.strictEqual(a.link.running, false);
  assert.strictEqual(fs.existsSync(a.file), false);
  assert.strictEqual(fs.existsSync(a.folder), false, 'not even the folder');
  assert.strictEqual(await reachable(endpointFor(a.dataDir)), false);
  await a.link.stop();                     // stopping what never started is harmless
  assert.strictEqual(fs.existsSync(a.folder), false);
});

test('App Link on: it listens and says how to reach it, and off closes the socket and takes the file away', async () => {
  const a = appIn(fresh());
  await a.link.start();
  const info = JSON.parse(fs.readFileSync(a.file, 'utf8'));
  assert.deepStrictEqual(Object.keys(info).sort(), ['endpoint', 'id', 'name', 'protocol', 'version']);
  assert.deepStrictEqual([info.protocol, info.id, info.name, info.version], [1, 'rt-audio-studio', 'RT Audio Studio', '1.5.0']);
  assert.strictEqual(info.endpoint, endpointFor(a.dataDir));
  assert.ok(await reachable(info.endpoint));
  const hello = await call(info.endpoint, 'hello', {});
  assert.deepStrictEqual(hello, { protocol: 1, minProtocol: 1, app: 'rt-audio-studio', name: 'RT Audio Studio', version: '1.5.0', accepts: ['markdown', 'text'], kinds: ['chapter'] });
  // A connection that's open when the switch goes off doesn't carry on.
  const open = net.connect(info.endpoint);
  await new Promise((resolve) => open.on('connect', resolve));
  const closed = new Promise((resolve) => open.on('close', resolve));
  await a.link.stop();
  await closed;
  assert.strictEqual(fs.existsSync(a.file), false);
  assert.strictEqual(await reachable(info.endpoint), false);
  await a.link.start();                    // and on again
  assert.ok(await reachable(info.endpoint));
  await a.link.stop();
});

test('linking: the person’s yes makes a key, every later request needs it, and an unlinked app is told to link', async () => {
  const asked = [];
  const a = appIn(fresh(), { ask: async (who) => { asked.push(who); return true; } });
  await a.link.start();
  const { endpoint } = JSON.parse(fs.readFileSync(a.file, 'utf8'));
  const { key, app, name } = await call(endpoint, 'pair', PEER);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.deepStrictEqual([app, name, asked], ['rt-audio-studio', 'RT Audio Studio', [{ id: 'rt-story-tracker', name: 'RT Story Tracker' }]]);
  // An app that has nowhere to show a document takes none, and says so only to an app that's linked.
  assert.strictEqual(await refused(call(endpoint, 'open_document', { app: PEER.app, key: 'f'.repeat(64), text: 'hi' })), 'not_linked');
  assert.strictEqual(await refused(call(endpoint, 'open_document', { app: PEER.app, key, text: 'hi' })), 'not_allowed');
  assert.strictEqual(await refused(call(endpoint, 'open_document', { app: PEER.app, key, path: '/etc/passwd' })), 'not_allowed');
  assert.strictEqual(await refused(call(endpoint, 'nonsense', {})), 'unknown_method');
  // The key is kept encrypted, never as it is.
  assert.ok(!fs.readFileSync(path.join(a.dataDir, 'keys.bin')).includes(key));
  assert.deepStrictEqual(await call(endpoint, 'unlink', { app: PEER.app, key }), { unlinked: true });
  assert.strictEqual(await refused(call(endpoint, 'unlink', { app: PEER.app, key })), 'not_linked', 'the key stops working');
  await a.link.stop();
});

test('a no, a silence, a second question, no safe place for the key and an app that needs an update each link nothing', async () => {
  const no = appIn(fresh(), { ask: async () => false });
  await no.link.start();
  const where = JSON.parse(fs.readFileSync(no.file, 'utf8')).endpoint;
  assert.strictEqual(await refused(call(where, 'pair', PEER)), 'declined');
  assert.strictEqual(await refused(call(where, 'pair', PEER)), 'declined', 'and it can’t keep asking');
  assert.deepStrictEqual(no.store.names(), []);
  await no.link.stop();

  const unsafe = appIn(fresh(), { safe: false });
  await unsafe.link.start();
  assert.strictEqual(await refused(call(JSON.parse(fs.readFileSync(unsafe.file, 'utf8')).endpoint, 'pair', PEER)), 'no_safe_store');
  await unsafe.link.stop();

  let release;
  const slow = appIn(fresh(), { ask: () => new Promise((resolve) => { release = resolve; }) });
  await slow.link.start();
  const slowAt = JSON.parse(fs.readFileSync(slow.file, 'utf8')).endpoint;
  const first = call(slowAt, 'pair', PEER, 5000);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.strictEqual(await refused(call(slowAt, 'pair', { ...PEER, app: 'recon-browser', name: 'Recon Browser' })), 'busy');
  release(true);
  assert.match((await first).key, /^[0-9a-f]{64}$/);
  // An app that speaks a protocol this one doesn't, and a name that is only control characters, are turned away without asking.
  assert.strictEqual(await refused(call(slowAt, 'pair', { ...PEER, app: 'future-app', protocol: 2, minProtocol: 2 })), 'needs_update');
  assert.strictEqual(await refused(call(slowAt, 'pair', { ...PEER, app: 'odd-app', name: '\u0000‮' })), 'bad_request');
  assert.strictEqual(await refused(call(slowAt, 'pair', { ...PEER, app: 'rt-audio-studio' })), 'bad_request', 'not with itself');
  assert.strictEqual(await refused(call(slowAt, 'pair', { ...PEER, app: '../x' })), 'bad_request');
  await slow.link.stop();
});

test('a link survives an update: the key is kept by the app’s id, and the apps link by App Link version, not app version', async () => {
  const root = fresh();
  const before = appIn(root, { version: '1.4.0' });
  await before.link.start();
  const { endpoint } = JSON.parse(fs.readFileSync(before.file, 'utf8'));
  const { key } = await call(endpoint, 'pair', PEER);
  await before.link.stop();
  // The next release: a new version, a new run of the app, the same folders.
  const after = appIn(root, { version: '9.9.9', ask: async () => { throw new Error('asked again'); } });
  await after.link.start();
  assert.strictEqual(JSON.parse(fs.readFileSync(after.file, 'utf8')).version, '9.9.9');
  assert.strictEqual(await refused(call(endpoint, 'open_document', { app: PEER.app, key, text: 'x' })), 'not_allowed', 'the old key still opens the door');
  assert.deepStrictEqual((await call(endpoint, 'hello', {})).version, '9.9.9');
  assert.deepStrictEqual(after.store.names(), [{ id: 'rt-story-tracker', name: 'RT Story Tracker' }]);
  await after.link.stop();
  // Whether two apps link is decided by protocol, whatever either one's version.
  assert.ok(linkability({ mine: { protocol: 1, minProtocol: 1, accepts: [] }, theirs: { protocol: 1, minProtocol: 1, accepts: ['markdown'] } }).ok);
  assert.deepStrictEqual(linkability({ mine: { protocol: 1, minProtocol: 1, accepts: [] }, theirs: { protocol: 2, minProtocol: 2, accepts: [] } }), { ok: false, who: 'us' });
});

test('the keys: kept encrypted, bad entries dropped, and with no safe place nothing is written', () => {
  const root = fresh();
  const file = path.join(root, 'keys.bin');
  const good = 'a'.repeat(64);
  const store = new LinkStore({ disk, file, crypt: crypt() });
  store.save({ 'rt-story-tracker': { name: 'RT Story Tracker', key: good } });
  assert.ok(!fs.readFileSync(file, 'utf8').includes('rt-story-tracker'), 'not even the name is plain');
  fs.writeFileSync(file, crypt().encrypt(JSON.stringify({ ok: { name: 'x', key: good }, 'Bad_Id': { name: 'x', key: good }, 'short-key': { name: 'x', key: 'abc' }, __proto__: { name: 'x', key: good } })));
  assert.deepStrictEqual(Object.keys(new LinkStore({ disk, file, crypt: crypt() }).load()), ['ok']);
  const other = path.join(root, 'none.bin');
  new LinkStore({ disk, file: other, crypt: crypt(false) }).save({ ok: { name: 'x', key: good } });
  assert.strictEqual(fs.existsSync(other), false);
  fs.writeFileSync(file, 'not encrypted at all');
  assert.deepStrictEqual(new LinkStore({ disk, file, crypt: crypt() }).load(), {}, 'a damaged file is no links, not a crash');
});

test('the setting is off unless it is exactly true, and the only argument read from another app is --link-all', () => {
  assert.strictEqual(clean({}).appLink, false);
  for (const value of ['true', 1, 'yes', {}, null]) assert.strictEqual(clean({ appLink: value }).appLink, false, String(value));
  assert.strictEqual(clean({ appLink: true }).appLink, true);
  assert.deepStrictEqual(linkAllFrom(['app', '--link-all']), { asked: true, id: '' });
  assert.deepStrictEqual(linkAllFrom(['--link-all=rt-story-tracker']), { asked: true, id: 'rt-story-tracker' });
  assert.deepStrictEqual(linkAllFrom(['--link-all=not-a-suite-app']), { asked: true, id: '' }, 'an app nobody knows is not named');
  for (const odd of [['--link-all=../../x'], ['--link-allx'], ['link-all'], ['--link-all=A'], [], null, undefined]) assert.strictEqual(linkAllFrom(odd).asked, false, JSON.stringify(odd));
});

/** The app as main.js makes it: with a made-up Electron, so what the person is asked and answers is counted. */
function running(root, answers) {
  const questions = [];
  const touched = [];
  const electron = {
    app: { getPath: () => path.join(root, 'data'), getVersion: () => '1.5.0' },
    dialog: { showMessageBox: async (_win, options) => { questions.push(options); return { response: answers.shift() ?? 1 }; } },
    safeStorage: { isEncryptionAvailable: () => { touched.push('safe'); return true; }, encryptString: (text) => { touched.push('encrypt'); return crypt().encrypt(text); }, decryptString: (bytes) => { touched.push('decrypt'); return crypt().decrypt(bytes); } },
  };
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  const saved = { value: clean({}) };
  const settings = { get value() { return saved.value; }, set(changes) { saved.value = clean({ ...saved.value, ...changes }); return saved.value; } };
  const linking = createLinking({ electron, disk, settings, say: (key, values = {}) => `${key} ${Object.values(values).join(' ')}`.trim(), window: () => null, folder: path.join(root, 'shared') });
  return { linking, questions, settings, touched };
}

test('App Link off never touches the system’s key storage, which on a Mac is the Keychain and can ask the person a question', async () => {
  const off = running(fresh(), []);
  assert.deepStrictEqual(await off.linking.state(), { on: false, safe: true, apps: [] });
  await off.linking.start();
  await off.linking.stop();
  assert.deepStrictEqual(off.touched, [], 'asked nothing of it while off');
  await off.linking.set(true);
  assert.deepStrictEqual((await off.linking.state()).safe, true);
  assert.ok(off.touched.includes('safe'), 'it is asked once the person has turned App Link on');
  await off.linking.stop();
});

test('Link all starts the app with App Link off: one question, and the person’s yes both turns it on and answers for that app', async () => {
  const root = fresh();
  const { linking, questions, settings } = running(root, [0]);
  assert.strictEqual(await linking.state().then((s) => s.on), false);
  assert.strictEqual(await linking.linkAllAsked({ id: 'rt-story-tracker' }), true);
  assert.strictEqual(questions.length, 1);
  assert.deepStrictEqual(questions[0].buttons, ['prefs.linkAllYes', 'prefs.linkNo']);
  assert.strictEqual(questions[0].defaultId, 1, 'Enter chooses Not now');
  assert.match(questions[0].message, /RT Story Tracker/);
  assert.strictEqual(settings.value.appLink, true);
  const { endpoint } = JSON.parse(fs.readFileSync(path.join(root, 'shared', 'rt-audio-studio.json'), 'utf8'));
  // That app's own request is then answered by the click already made, once and for that app only.
  assert.match((await call(endpoint, 'pair', PEER)).key, /^[0-9a-f]{64}$/);
  assert.strictEqual(questions.length, 1, 'not asked a second time');
  assert.strictEqual(await refused(call(endpoint, 'pair', { ...PEER, app: 'recon-browser', name: 'Recon Browser' })), 'declined', 'another app is asked itself, and Not now is the default');
  assert.strictEqual(questions.length, 2);
  await linking.stop();
});

test('Not now, or a start that names no app: App Link stays off and nothing listens; a start while it is on asks nothing extra', async () => {
  const root = fresh();
  const no = running(root, [1]);
  assert.strictEqual(await no.linking.linkAllAsked({ id: 'rt-story-tracker' }), false);
  assert.strictEqual(no.settings.value.appLink, false);
  assert.strictEqual(fs.existsSync(path.join(root, 'shared')), false);
  // With no app named, the yes turns it on but doesn't answer for anyone: the app that asks is asked.
  const anon = running(fresh(), [0, 0]);
  assert.strictEqual(await anon.linking.linkAllAsked({ id: '' }), true);
  const at = JSON.parse(fs.readFileSync(path.join(anon.linking.link.folder, 'rt-audio-studio.json'), 'utf8')).endpoint;
  await call(at, 'pair', PEER);
  assert.strictEqual(anon.questions.length, 2);
  assert.strictEqual(await anon.linking.linkAllAsked({ id: 'rt-story-tracker' }), false, 'already on: the pair request will ask');
  assert.strictEqual(anon.questions.length, 2);
  // Turning it off from the window stops it, and starting the app again leaves it off.
  assert.strictEqual((await anon.linking.set(false)).on, false);
  assert.strictEqual(await reachable(at), false);
  assert.strictEqual(anon.settings.value.appLink, false);
});

test('the switch survives a restart: it starts again only because the person turned it on', async () => {
  const root = fresh();
  const { linking, settings } = running(root, [0]);
  await linking.set(true);
  assert.strictEqual(settings.value.appLink, true);
  await linking.start();                    // the next start, with the switch on
  assert.ok(linking.link.running);
  await linking.stop();
  const again = running(fresh(), []);
  await again.linking.start();
  assert.strictEqual(again.linking.link.running, false, 'a copy that was never switched on stays off');
});

test('a linked app’s document is handed on, with its kind only where the app does something with it', async () => {
  const root = fresh();
  const a = appIn(root);
  const got = [];
  a.link.open = async (document) => {
    if (document.text === '') throw new Error('There are no words in that file');
    if (document.text === 'later') throw Object.assign(new Error('Stop recording first'), { code: 'busy' });
    got.push(document);
  };
  await a.link.start();
  const { endpoint } = JSON.parse(fs.readFileSync(a.file, 'utf8'));
  const { key } = await call(endpoint, 'pair', PEER);
  const send = (params) => call(endpoint, 'open_document', { app: PEER.app, key, ...params });
  assert.strictEqual(await refused(call(endpoint, 'open_document', { app: PEER.app, key: 'f'.repeat(64), text: 'hi' })), 'not_linked');
  assert.deepStrictEqual(await send({ name: 'Chapter 2.md', text: 'Words', kind: 'chapter' }), { opened: true });
  assert.deepStrictEqual(await send({ path: '/books/one.md', kind: 'research' }), { opened: true });
  assert.deepStrictEqual(got, [{ from: 'RT Story Tracker', text: 'Words', name: 'Chapter 2.md', kind: 'chapter' }, { from: 'RT Story Tracker', path: '/books/one.md' }]);
  assert.strictEqual(await refused(send({})), 'bad_request');
  assert.strictEqual(await refused(send({ text: '' })), 'bad_request');
  assert.strictEqual(await refused(send({ text: 'later' })), 'busy');
  await a.link.stop();
});

test('README lists the kinds hello announces', async () => {
  const a = appIn(fresh());
  const { kinds, accepts } = a.link.handle('hello');
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  const said = /hello` says it takes (.+) documents, with the kinds? (.+)\./.exec(readme);
  const named = (text) => [...text.matchAll(/`([a-z]+)`/g)].map((m) => m[1]);
  assert.deepStrictEqual([named(said[1]), named(said[2])], [accepts, kinds]);
});
