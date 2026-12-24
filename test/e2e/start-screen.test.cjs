'use strict';
// The start screen and the question of what a project is for (v1.6), in the real app and from the keyboard.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { wait, micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('the start screen: a card with Open, New and Import and the recent projects; a new project asks what it is for, and that decides the tools', { timeout: 300000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-start-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const sound = path.join(dialogs, 'mic.wav');
  const dir = path.join(dialogs, 'Test.rtaudio');
  const show = path.join(dialogs, 'Show.rtshow');
  let app = null;
  const launch = async () => {
    if (app) await app.kill();
    const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(sound, -9))], env, [DEVTOOLS]);
    app = await drive(child, port);
    fs.writeFileSync(path.join(dialogs, 'pick.txt'), sound);
  };
  t.after(() => app?.kill());
  const seen = (id) => app.evaluate(`(() => { const e = document.getElementById(${JSON.stringify(id)}); window.Tabs?.reveal(e); return !!e && e.getClientRects().length > 0 && !e.closest('[hidden]'); })()`);
  const json = (d) => JSON.parse(fs.readFileSync(path.join(d, 'project.json'), 'utf8'));
  const opened = () => app.until(`!document.getElementById('workspace').hidden`, 'the project');
  const recent = () => app.evaluate(`[...document.querySelectorAll('#recentList li')].map((li) => ({ text: li.textContent.trim(), button: !!li.querySelector('button[data-dir]') }))`);

  await launch();

  await t.test('with no project open: a centred card with Open, New and Import, no recent projects yet, and everything named and explained', async () => {
    await app.until(`document.getElementById('projectName').textContent === 'No project open'`, 'the start');
    assert.strictEqual(await seen('startCard'), true);
    assert.deepStrictEqual(await app.evaluate(`[...document.querySelectorAll('#startCard .start-buttons button:not(.eye)')].map((b) => b.id)`), ['openProject', 'newProject', 'importStart']);
    const off = await app.evaluate(`(() => { const r = document.getElementById('startCard').getBoundingClientRect(); return Math.abs((r.left + r.right) / 2 - document.documentElement.clientWidth / 2); })()`);
    assert.ok(off < 4, `the card is in the middle of the window (${off}px off)`);
    assert.strictEqual(await seen('noRecent'), true);
    assert.strictEqual(await seen('workspace'), false);
    await app.namesAll('the start card');
    await app.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 800, deviceScaleFactor: 1, mobile: false });
    assert.ok(await app.evaluate(`document.documentElement.scrollWidth <= innerWidth`), 'nothing off the side at 640px');
    await app.send('Emulation.clearDeviceMetricsOverride');
  });

  await t.test('New project asks what it is for, names and explains every answer, and Esc starts nothing', async () => {
    await app.tabTo('newProject');
    await app.press('Enter');
    await app.until(`document.getElementById('kindDialog').open`, 'the question');
    assert.strictEqual(await app.evaluate(`document.activeElement.id`), 'kind-recording');
    await app.namesAll('the question of what the project is for');
    assert.deepStrictEqual(await app.evaluate(`[...document.querySelectorAll('#kindDialog .kind')].map((b) => b.querySelector('strong').textContent)`), ['Just a recording', 'An audiobook', 'A podcast']);
    await app.press('Escape');
    await app.until(`!document.getElementById('kindDialog').open`, 'the question to close');
    assert.strictEqual(await seen('workspace'), false);
    assert.strictEqual(fs.existsSync(dir), false, 'no project was made');
  });

  await t.test('just a recording: record, edit and export, with no chapters and no book tools', async () => {
    await app.newProjectAs('recording');
    await opened();
    assert.strictEqual(json(dir).purpose, 'recording');
    assert.strictEqual(await seen('chaptersGroup'), false);
    assert.strictEqual(await seen('bookPanel'), false);
    assert.strictEqual(await seen('record'), true);
    assert.strictEqual(await seen('importAudio'), true);
    assert.strictEqual(await app.evaluate(`document.getElementById('recordStyle').value`), 'podcast', 'files are named by date and time');
    await app.namesAll('a plain recording project');
    assert.deepStrictEqual(app.problems, []);
  });

  await t.test('the project is among the recent ones after a restart, and opens from there with its purpose kept', async () => {
    await launch();
    await app.until(`document.querySelectorAll('#recentList li').length === 1`, 'the recent list');
    assert.deepStrictEqual(await recent(), [{ text: `Test${dir}`, button: true }]);
    assert.strictEqual(await seen('noRecent'), false);
    await app.namesAll('the start card with a recent project');
    await app.tabTo(await app.evaluate(`document.querySelector('#recentList button').id = 'recentFirst'`) && 'recentFirst');
    await app.press('Enter');
    await opened();
    assert.strictEqual(await app.evaluate(`document.getElementById('projectName').textContent`), 'Test');
    assert.strictEqual(await seen('chaptersGroup'), false);
  });

  await t.test('an audiobook: chapters and the book tools at once, chapter by chapter', async () => {
    await launch();
    fs.rmSync(dir, { recursive: true });
    await app.newProjectAs('audiobook');
    await opened();
    assert.strictEqual(json(dir).purpose, 'audiobook');
    assert.strictEqual(await seen('chaptersGroup'), true);
    assert.strictEqual(await seen('bookPanel'), true, 'the book’s details, cover and files are there before the first chapter');
    assert.strictEqual(await app.evaluate(`document.getElementById('recordStyle').value`), 'chapter');
    await app.namesAll('an audiobook project');
    assert.deepStrictEqual(app.problems, []);
  });

  await t.test('a podcast: a show, with its show tools and no book panel of its own', async () => {
    await launch();
    await app.newProjectAs('podcast');
    await opened();
    assert.ok(fs.existsSync(path.join(show, 'show.json')));
    assert.strictEqual(await seen('showPanel'), true);
    assert.strictEqual(await app.evaluate(`document.getElementById('recordStyle').value`), 'podcast');
    await app.namesAll('a podcast project');
    assert.strictEqual(await seen('bookPanel'), false, 'nothing of the audiobook’s');
    // File → Close project: back to the start screen, with what was typed saved first.
    await app.evaluate(`const d = document.getElementById('detail-author'); d.focus(); d.value = 'Host'; d.dispatchEvent(new Event('input', { bubbles: true })); true`);
    await app.press('k', { ctrl: true });
    await app.until(`document.getElementById('palette').open`, 'the palette');
    await app.type('close project');
    await app.press('Enter');
    await app.until(`document.getElementById('projectName').textContent === 'No project open' && document.getElementById('workspace').hidden`, 'the start screen');
    assert.match(fs.readFileSync(path.join(show, 'chapters.json'), 'utf8'), /"Host"/, 'what was typed is kept');
    assert.deepStrictEqual(app.problems, []);
  });

  await t.test('the recent list is newest first, and a folder that has gone is said to be gone and can’t be opened', async () => {
    await launch();
    await app.until(`document.querySelectorAll('#recentList li').length === 2`, 'the recent list');
    assert.deepStrictEqual((await recent()).map((r) => r.text), [`Show${show}`, `Test${dir}`]);
    fs.rmSync(dir, { recursive: true });
    await launch();
    await app.until(`document.querySelectorAll('#recentList li').length === 2`, 'the recent list');
    const list = await recent();
    assert.deepStrictEqual(list.map((r) => r.button), [true, false]);
    assert.match(list[1].text, /Test \(the folder isn’t there any more\)/);
  });

  await t.test('Import from the start: a new recording project, then the file is brought in', async () => {
    await launch();
    await app.until(`document.getElementById('projectName').textContent === 'No project open'`, 'the start');
    await app.tabTo('importStart');
    await app.press('Enter');
    await opened();
    assert.strictEqual(json(dir).purpose, 'recording');
    await app.until(`document.querySelectorAll('#takes button.tab').length === 1`, 'the imported take', 60);
    assert.strictEqual(json(dir).takes[0].source, 'imported');
  });

  await t.test('a project made before purposes keeps everything it had: chapters, and the book tools once there are chapters', async () => {
    await launch();
    const data = json(dir);
    delete data.purpose;
    fs.writeFileSync(path.join(dir, 'project.json'), `${JSON.stringify(data, null, 2)}\n`);
    await app.tabTo('openProject');
    await app.press('Enter');
    await opened();
    assert.strictEqual(await seen('chaptersGroup'), true);
    assert.strictEqual(await seen('recordStyle'), true);
    assert.strictEqual(await app.evaluate(`document.getElementById('recordStyle').value`), 'chapter');
    assert.strictEqual(json(dir).purpose, undefined, 'opening it changes nothing about it');
    assert.deepStrictEqual(app.problems, []);
  });
});

test('a recent project whose folder is gone can be removed from the list, from the keyboard', { timeout: 120000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-gone-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const recent = ['UI test recording', 'UI test podcast'].map((name) => ({ dir: path.join(dialogs, `${name}.rtaudio`), name }));
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ recent, seenVersion: require('../../package.json').version, tutorial: { done: true, offered: true, step: 0 } }));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link') };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const count = () => app.evaluate(`document.querySelectorAll('#recentList li').length`);
  await app.until(`document.querySelectorAll('#recentList .forget').length === 2`, 'both, with a way off the list');
  await app.namesAll('the start card with projects that are gone');
  await app.evaluate(`document.querySelector('#recentList .forget').focus(); true`);
  await app.press('Enter');
  await app.until(`document.querySelectorAll('#recentList li').length === 1 && document.activeElement.classList.contains('forget')`, 'one left, and the keyboard on it');
  await app.press('Enter');
  await app.until(`!document.getElementById('noRecent').hidden && document.activeElement.id === 'openProject'`, 'an empty list');
  assert.strictEqual(await count(), 0);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')).recent, []);
  assert.deepStrictEqual(app.problems, []);
});
