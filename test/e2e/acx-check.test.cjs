'use strict';
// The store check in the real app and from the keyboard: the app's own chapter files, then a folder with faults in it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { toBytes } = require('../../src/core/export');
const { unreadable } = require('./looks.cjs');
const { wait, micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');
const RATE = 44100;

/** A recording made to order, as 16-bit WAV: room tone, then a tone at `peakDb`, then room tone. */
function recording(file, peakDb) {
  const part = (seconds, db) => Float32Array.from({ length: RATE * seconds }, (_, i) => 10 ** (db / 20) * Math.sin((2 * Math.PI * 440 * i) / RATE));
  const sound = Float32Array.from([...part(2, -70), ...part(6, peakDb), ...part(3, -70)]);
  const data = toBytes(sound, 16);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
  return file;
}

test('Check for ACX: the app’s chapter files, and a folder with faults, say what meets the rules and where it doesn’t', { timeout: 300000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-acx-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  // The tutorial's offer is a card over the page; here it would sit over the report's words and be measured with them.
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ seenVersion: require('../../package.json').version, tutorial: { done: true, offered: true, step: 0 } }));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const pick = (file) => fs.writeFileSync(path.join(dialogs, 'pick.txt'), file);
  const set = (id, value) => app.evaluate(`(() => { const e = document.getElementById(${JSON.stringify(id)}); if (e.type === 'checkbox') e.checked = ${JSON.stringify(value)}; else e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const files = () => app.evaluate(`[...document.querySelectorAll('#acxFiles > li')].map((li) => ({ file: li.dataset.file, ok: li.dataset.ok === 'true', rules: [...li.querySelectorAll('[data-rule]')].map((r) => r.dataset.rule), text: li.textContent }))`);
  const check = async () => {
    await app.tabTo('acxChoose');
    await app.press('Enter');
    await app.until(`!document.getElementById('acxReport').hidden && !document.getElementById('acxChoose').disabled && document.activeElement.id === 'acxChoose'`, 'the report', 90);
  };
  let folder = null;

  await t.test('two chapters brought in, and exported as the book’s files', async () => {
    await app.newProjectAs('audiobook');
    await app.until(`!document.getElementById('workspace').hidden`, 'the project');
    for (const [n, db] of [[1, -15], [2, -2]]) {
      await app.tabTo('newChapter');
      await app.press('Enter');
      await app.until(`document.querySelectorAll('#chapters button.chapter').length === ${n} && !document.getElementById('chapterTools').hidden`, 'the chapter');
      pick(recording(path.join(dialogs, `part${n}.wav`), db));
      await app.tabTo('importAudio');
      await app.press('Enter');
      await app.until(`document.querySelectorAll('#chapters button.clip').length === ${n} && !document.getElementById('importAudio').disabled`, 'the audio', 60);
    }
    await set('bookRate', '44100');
    await set('roomHead', '0');
    await set('roomTail', '0');
    await set('withSample', false);
    await app.tabTo('exportChapters');
    await app.press('Enter');
    await app.until(`document.getElementById('bookResult').dataset.state === 'done'`, 'the files', 120);
    folder = path.join(dialogs, fs.readdirSync(dialogs).find((n) => n.endsWith('Chapter files')));
    assert.strictEqual(fs.readdirSync(folder).length, 2);
  });

  await t.test('the one made within the limits meets them, and the loud one is told where', async () => {
    pick(folder);
    await check();
    const [quiet, loud] = await files();
    assert.deepStrictEqual([quiet.file, quiet.ok, quiet.rules], ['01 Chapter 1.mp3', true, []], quiet.text);
    assert.deepStrictEqual([loud.file, loud.ok], ['02 Chapter 2.mp3', false]);
    assert.deepStrictEqual(loud.rules.sort(), ['peak', 'rms'], loud.text);
    assert.match(loud.text, /Peak -?−?\d+\.\d+ dB, at 0:0\d\.\d/);
    assert.match(quiet.text, /Volume -20\.\d dB RMS/);
    assert.deepStrictEqual(await app.evaluate(`[...document.querySelectorAll('#acxMissing li')].map((li) => li.dataset.missing)`), ['opening', 'closing', 'sample']);
    assert.match(await app.evaluate(`document.getElementById('acxSource').textContent`), /December 20, 2026/);
    // The two readings that are ours say so, with their date, and no more than those two.
    const ours = await app.evaluate(`document.getElementById('acxOurs').textContent`);
    assert.match(ours, /our reading, as of December 20, 2026/);
    assert.match(ours, /below -45 dB/);
    assert.match(ours, /highest sample/);
    assert.doesNotMatch(ours, /hyphen|underscore/);
    await app.namesAll('the report');
  });

  await t.test('files that aren’t MP3, or can’t be read, are said to be, and only read', async () => {
    fs.writeFileSync(path.join(folder, '03 Broken.mp3'), Buffer.alloc(60000, 7));
    fs.copyFileSync(path.join(dialogs, 'part1.wav'), path.join(folder, '04 Loose.wav'));
    const before = fs.readdirSync(folder).map((n) => [n, fs.statSync(path.join(folder, n)).mtimeMs, fs.statSync(path.join(folder, n)).size]);
    await check();
    const got = await files();
    assert.deepStrictEqual(got.slice(2).map((f) => [f.file, f.rules]), [['03 Broken.mp3', ['unreadable']], ['04 Loose.wav', ['notMp3']]]);
    assert.deepStrictEqual(fs.readdirSync(folder).map((n) => [n, fs.statSync(path.join(folder, n)).mtimeMs, fs.statSync(path.join(folder, n)).size]), before, 'nothing changed');
  });

  await t.test('the report follows the language, and can be read in light and dark themes', async () => {
    for (const [language, theme, word] of [['es', 'dark', 'por corregir'], ['de', 'sepia', 'zu beheben'], ['fr', 'light', 'à corriger'], ['en', 'dusk', 'to fix']]) {
      await app.evaluate(`import('./ui.js').then((m) => m.change({ language: ${JSON.stringify(language)}, theme: ${JSON.stringify(theme)} })).then(() => true)`);
      await app.until(`document.getElementById('acxFiles').textContent.includes(${JSON.stringify(word)})`, language);
      await app.namesAll(`the report, ${language}`);
      const where = await app.evaluate(`JSON.stringify({ w: innerWidth, h: innerHeight, y: scrollY, page: document.documentElement.scrollHeight, panel: document.getElementById('bookPanel').getBoundingClientRect().toJSON(), over: [...document.querySelectorAll('dialog[open], #tutorial:not([hidden]), #explainBox:popover-open')].map((e) => e.id) })`);
      assert.deepStrictEqual((await unreadable(app, '#bookPanel')).failed, [], `${language} ${theme} ${where}`);
    }
    assert.deepStrictEqual(app.problems.filter((p) => !/sound|decode|input/i.test(p)), []);
    if (process.env.RTAS_SHOT) {
      await app.evaluate(`document.getElementById('acxChoose').scrollIntoView(); true`);
      await wait(400);
      fs.writeFileSync(process.env.RTAS_SHOT, Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    }
  });
});
