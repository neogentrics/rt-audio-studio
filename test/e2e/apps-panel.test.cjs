'use strict';
// The Recon Towers apps panel (v1.8), in the real app and from the keyboard.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { wait, micSound, pretendAudio, start, DEVTOOLS, connect, drive } = require('./driver.cjs');
const { call } = require('../../src/core/app-link');

const ROOT = path.join(__dirname, '..', '..');

test('the apps panel: what is installed, what App Link sees, and one button for each', { timeout: 200000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-apps-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ seenVersion: require('../../package.json').version, tutorial: { done: true, offered: true, step: 0 } }));
  // RT Markdown Reader, as it says it's installed.
  fs.mkdirSync(path.join(dialogs, 'app-link', 'installed'), { recursive: true });
  fs.writeFileSync(path.join(dialogs, 'app-link', 'installed', 'rt-markdown-reader.json'), JSON.stringify({ id: 'rt-markdown-reader', name: 'RT Markdown Reader', version: '3.16.0', launch: process.execPath, protocol: 1 }));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const press = async (id) => { await app.tabTo(id); await app.press('Enter'); };
  const label = () => app.evaluate(`document.getElementById('appsButton').getAttribute('aria-label')`);
  const rows = () => app.evaluate(`[...document.querySelectorAll('#appsList li')].map((li) => [li.dataset.app, li.querySelector('button')?.textContent ?? ''])`);

  await app.until(`document.documentElement.dataset.apps === 'ready'`, 'the first look');
  assert.strictEqual(await label(), 'Recon Towers apps: App Link is off');

  await press('appsButton');
  await app.until(`document.getElementById('appsDialog').open`, 'the panel');
  assert.deepStrictEqual(await rows(), [['rt-markdown-reader', 'Open'], ['rt-story-tracker', 'Get it'], ['rt-author-desk', 'Get it'], ['rt-press', 'Get it'], ['recon-browser', 'Get it']]);
  await app.namesAll('the apps panel');

  await app.evaluate(`document.querySelector('#appsList li[data-app="rt-markdown-reader"] button').click(); true`);
  for (let i = 0; i < 100 && !fs.existsSync(path.join(dialogs, 'launched.json')); i++) await wait(50);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dialogs, 'launched.json'), 'utf8')), [process.execPath, null]);

  await press('appsOn');
  await app.until(`document.getElementById('appsOn').hidden`, 'App Link on');
  assert.strictEqual(await label(), 'Recon Towers apps: Apps found, none linked');
  assert.strictEqual(await app.evaluate(`document.getElementById('appsDot').dataset.dot`), 'amber');
  if (process.env.RTAS_SHOTS) {
    const shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, 'apps-panel.png'), Buffer.from(shot.data, 'base64'));
  }
  await app.press('Escape');
  await app.until(`!document.getElementById('appsDialog').open`, 'closed');
  assert.deepStrictEqual(app.problems, []);
});

test('a chapter a linked app sends opens in the teleprompter, and can be put away', { timeout: 200000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-sent-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ appLink: true, seenVersion: require('../../package.json').version, tutorial: { done: true, offered: true, step: 0 } }));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_LINK_ANSWER: 'yes' };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());

  const file = path.join(dialogs, 'app-link', 'rt-audio-studio.json');
  for (let i = 0; i < 100 && !fs.existsSync(file); i++) await wait(100);
  const { endpoint } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const from = 'rt-story-tracker';
  const { key } = await call(endpoint, 'pair', { app: from, name: 'RT Story Tracker', protocol: 1, minProtocol: 1, accepts: ['markdown', 'text'] });
  const send = (params) => call(endpoint, 'open_document', { app: from, key, ...params });
  assert.deepStrictEqual(await send({ name: 'Chapter 2.md', text: '# The Harbour\n\nIt was late.', kind: 'chapter' }), { opened: true });

  let target;
  for (let i = 0; i < 100 && !target; i++) {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((one) => one.url === 'app://rtas/prompter.html');
    if (!target) await wait(100);
  }
  assert.ok(target, 'the teleprompter opened for it');
  const { send: devtools, close } = await connect(target.webSocketDebuggerUrl, () => {});
  t.after(close);
  const there = async (expression) => (await devtools('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  const until = async (expression, what) => {
    for (let i = 0; i < 200; i++) { if (await there(expression)) return; await wait(50); }
    assert.fail(`Waited for ${what}: ${await there('document.body.innerText.slice(0, 400)')}`);
  };
  await until(`document.querySelector('#page h2')?.textContent === 'The Harbour'`, 'the chapter');
  assert.strictEqual(await there(`document.getElementById('sent').textContent`), 'Sent from RT Story Tracker. Not saved here.');
  // A second one, with the window already open.
  await send({ name: 'Chapter 3.md', text: '# The Lighthouse\n\nMorning.' });
  await until(`document.querySelector('#page h2')?.textContent === 'The Lighthouse'`, 'the next chapter');
  await there(`document.getElementById('sentDone').click(); true`);
  await until(`/No words yet/.test(document.getElementById('page').textContent) && document.getElementById('sentDone').hidden`, 'put away');

  // The linked app changes its theme, and this one follows.
  assert.deepStrictEqual(await call(endpoint, 'appearance', { app: from, key, theme: 'dark', surface: 'solid', colorSafe: true }), { applied: true });
  await app.until(`document.documentElement.dataset.theme === 'dark' && document.documentElement.dataset.colors === 'safe'`, 'the look to follow');

  // A theme of their own, saved for every app.
  await app.evaluate(`const input = document.querySelector('[data-brand="accent"]'); input.value = '#2255aa'; input.dispatchEvent(new Event('change')); true`);
  await wait(500);
  await app.evaluate(`document.getElementById('themeName').value = 'Harbour'; document.getElementById('saveTheme').click(); true`);
  await app.until(`[...document.getElementById('sharedTheme').options].some((o) => o.textContent === 'Harbour')`, 'the saved theme');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dialogs, 'app-link', 'themes', 'harbour.json'), 'utf8')).accent, '#2255aa');
  // And a theme file from elsewhere is brought in.
  fs.writeFileSync(path.join(dialogs, 'given.json'), JSON.stringify({ kind: 'recon-towers-theme', format: 1, name: 'Given', accent: '#884400' }));
  fs.writeFileSync(path.join(dialogs, 'pick.txt'), path.join(dialogs, 'given.json'));
  await app.evaluate(`document.getElementById('loadTheme').click(); true`);
  await app.until(`document.querySelector('[data-brand="accent"]').value === '#884400' && [...document.getElementById('sharedTheme').options].some((o) => o.textContent === 'Given')`, 'the loaded theme');
  assert.deepStrictEqual(app.problems, []);
});
