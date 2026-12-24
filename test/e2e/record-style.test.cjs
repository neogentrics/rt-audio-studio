'use strict';
// Recording chapter by chapter or podcast style, in the real app and from the keyboard, with Chromium's pretend microphone.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { unreadable } = require('./looks.cjs');
const { wait, micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('a book is recorded chapter by chapter, each file named for its chapter, and podcast style by date and time', { timeout: 180000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-style-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const dir = path.join(dialogs, 'Test.rtaudio');
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());

  const takes = () => JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8')).takes;
  const record = async () => {
    const before = takes().length;
    await app.listen();
    await app.until(`!document.getElementById('record').disabled && !['', 'unchecked'].includes(document.getElementById('advice').dataset.state ?? '')`, 'the check before a take');
    await app.press('r');
    await app.until(`document.body.classList.contains('recording')`, 'recording');
    await wait(1200);
    // The app is ready for the next key once it has opened the take and put the focus on Play: before that, R is not heard.
    await app.evaluate(`document.activeElement.blur(); true`);
    await app.press('r');
    await app.until(`!document.body.classList.contains('recording') && !document.getElementById('listen').hidden && document.activeElement.id === 'play'`, 'the take to open');
    assert.strictEqual(takes().length, before + 1);
    const take = takes().at(-1);
    assert.deepStrictEqual(take.parts, [`${take.base}-001.wav`]);
    assert.ok(fs.statSync(path.join(dir, 'takes', take.parts[0])).size > 44, 'sound in the file');
    return take.base;
  };
  const hint = () => app.evaluate(`!document.getElementById('recordStyleHint').hidden`);

  await t.test('a new book starts chapter by chapter', async () => {
    await app.newProjectAs('audiobook');
    await app.until(`!document.getElementById('workspace').hidden`, 'the project');
    assert.strictEqual(await app.evaluate(`document.getElementById('recordStyle').value`), 'chapter');
    assert.strictEqual(await hint(), false, 'no chapters yet, so nothing to choose');
    await app.namesAll('a new book');
  });

  await t.test('a take recorded into a chapter is named for it', async () => {
    await app.tabTo('newChapter');
    await app.press('Enter');
    await app.until(`!document.getElementById('chapterTools').hidden`, 'the chapter, selected');
    await app.evaluate(`document.getElementById('chapterName').value = ''; true`);
    await app.tabTo('chapterName');
    await app.type('El rio');
    await app.tabTo('renameChapter');
    await app.press('Enter');
    await app.until(`/El rio/.test(document.querySelector('#chapters button.chapter').textContent)`, 'the new name');
    assert.strictEqual(await hint(), false);
    assert.strictEqual(await record(), 'El rio_Take-1');
    assert.strictEqual(await record(), 'El rio_Take-2', 'a second take of the chapter has a file of its own');
  });

  // The list on the left is a card like the panels, in every theme: its plain labels have to be read on it.
  await t.test('the list’s labels can be read with a chapter chosen, in themes whose toolbar is dark and whose page is light', async () => {
    for (const theme of ['sepia', 'blue', 'red', 'light']) {
      await app.evaluate(`import('./ui.js').then((m) => m.change({ theme: ${JSON.stringify(theme)} })).then(() => true)`);
      assert.deepStrictEqual((await unreadable(app, 'nav.side')).failed, [], theme);
    }
  });

  await t.test('with no chapter chosen it says so, and the date and time name the file', async () => {
    await app.evaluate(`document.querySelector('#chapters button.chapter').click(); true`);
    await app.until(`document.getElementById('chapterTools').hidden`, 'no chapter chosen');
    assert.strictEqual(await hint(), true);
    await app.namesAll('no chapter chosen');
    assert.match(await record(), /^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_Take-3$/);
  });

  await t.test('podcast style is chosen from the keyboard, is kept with the project, and names by date and time', async () => {
    await app.evaluate(`document.querySelector('#chapters button.chapter').click(); true`);
    await app.tabTo('recordStyle');
    await app.type('p');
    await app.until(`document.getElementById('recordStyle').value === 'podcast'`, 'podcast style');
    for (let i = 0; i < 100 && JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8')).recordStyle !== 'podcast'; i++) await wait(100);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8')).recordStyle, 'podcast');
    assert.strictEqual(await hint(), false);
    await app.evaluate(`document.activeElement.blur(); true`);
    assert.match(await record(), /^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_Take-4$/);
    // Files made before the change keep their names.
    assert.deepStrictEqual(takes().slice(0, 2).map((x) => x.base), ['El rio_Take-1', 'El rio_Take-2']);
    assert.deepStrictEqual(app.problems, []);
  });
});
