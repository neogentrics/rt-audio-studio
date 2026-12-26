'use strict';
// The Transcript tab, with a stand-in for the speech model and the listening process: ask before the download, write a
// recording out, press a line to hear it, follow a cut, save a file, and let recording stop a transcript.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { toBytes } = require('../../src/core/export');
const { micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

/** Seventy seconds of a tone, 16 kHz mono: three parts for the listening. */
function longSound(file) {
  const sound = Float32Array.from({ length: 16000 * 70 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / 16000));
  const data = toBytes(sound, 16);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(16000, 24); head.writeUInt32LE(32000, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
}

test('a recording is written out, read along and saved', { timeout: 240000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-transcript-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath, RTAS_SPEECH: 'fake', RTAS_SPEECH_WAIT: '400' };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -12))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());

  const run = (code) => app.evaluate(code);
  const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
  const text = (id) => run(`document.getElementById('${id}').textContent`);
  const lines = () => run(`[...document.querySelectorAll('#transcriptLines button')].map((b) => b.textContent)`);

  await app.newProjectAs('audiobook');
  await app.until(`!document.getElementById('workspace').hidden`, 'the project');
  await click('#newChapter');
  await app.until(`!document.body.dataset.editing`, 'the chapter');
  longSound(path.join(dialogs, 'long.wav'));
  fs.writeFileSync(path.join(dialogs, 'pick.txt'), path.join(dialogs, 'long.wav'));
  await app.until(`!document.getElementById('importAudio').disabled`, 'ready');
  await click('#importAudio');
  await app.until(`document.querySelectorAll('#chapters button.clip').length === 1 && !document.getElementById('importAudio').disabled`, 'the recording', 60);

  await click('#tab-transcript');
  await app.until(`!document.getElementById('speechGet').hidden`, 'the offer of the download');
  assert.match(await text('speechAbout'), /Whisper \(base\): 78 MB, licence Apache-2\.0, downloaded once from huggingface\.co/);
  assert.strictEqual(await run(`document.getElementById('transcriptMake').disabled`), true, 'nothing to write with yet');
  // The larger model can be chosen, and says its size and pace before anything is fetched.
  const choose = async (id) => {
    await run(`(() => { const s = document.getElementById('transcriptModel'); s.value = '${id}'; s.dispatchEvent(new Event('change')); })()`);
    await app.until(`document.getElementById('speechSpeed').textContent.startsWith('${id === 'whisper-small' ? 'Larger' : 'The quicker'}')`, `the ${id} model`);
  };
  await choose('whisper-small');
  assert.match(await text('speechAbout'), /Whisper \(small\): 250 MB, licence Apache-2\.0/);
  await click('#speechGet');
  assert.strictEqual(await text('speechYes'), 'Download 250 MB');
  await choose('whisper-base');
  assert.strictEqual(await run(`document.getElementById('speechYes').hidden`), true, 'choosing again takes back the question');
  await click('#speechGet');
  assert.strictEqual(await text('speechYes'), 'Download 78 MB');
  await click('#speechYes');
  await app.until(`!document.getElementById('speechRemove').hidden && !document.getElementById('transcriptMake').disabled`, 'the model');

  // Stopped part way, then carried on to the end.
  await click('#transcriptMake');
  await app.until(`document.querySelectorAll('#transcriptLines button').length >= 2 && !document.getElementById('transcriptStop').hidden`, 'the first lines');
  await click('#transcriptStop');
  await app.until(`document.getElementById('transcriptStop').hidden && document.getElementById('transcriptMake').textContent === 'Carry on'`, 'stopped');
  assert.match(await text('transcriptState'), /^Written as far as 0:/);
  await click('#transcriptMake');
  await app.until(`document.getElementById('transcriptState').textContent === 'All of it is written out.'`, 'the whole of it', 60);
  const all = await lines();
  assert.strictEqual(all.length, 6, all.join(' | '));
  assert.match(all[0], /^0:00 Part 1 begins\./);
  assert.match(all[1], /It goes on <here> & ends\./);
  // The words are in the colour of the window's text: a button's own colour would leave them unseen.
  assert.strictEqual(await run(`getComputedStyle(document.querySelector('#line-0')).color`), await run(`getComputedStyle(document.body).color`));
  const starts = await run(`[...document.querySelectorAll('#transcriptLines .line-time')].map((e) => e.textContent)`);
  assert.deepStrictEqual(starts, [...starts].sort(), 'in the order heard');
  await app.namesAll('the transcript');
  if (process.env.RTAS_SHOTS) {
    for (const [width, height] of [[480, 700], [900, 700], [1920, 1080]]) {
      await app.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await run(`document.getElementById('transcriptPanel').scrollIntoView(); true`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      const { data } = await app.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(process.env.RTAS_SHOTS, `transcript-${width}.png`), Buffer.from(data, 'base64'));
    }
    await app.send('Emulation.clearDeviceMetricsOverride');
  }

  // Pressing a line plays from it.
  await click('#line-4');
  await app.until(`document.getElementById('play').dataset.playing === 'true'`, 'playing');
  assert.ok(await run(`Number(document.getElementById('wave').getAttribute('aria-valuenow'))`) >= 40);
  await click('#play');
  // Pressing one word plays from that word: the last of the second line is 11 seconds in.
  await click('#line-1 .line-words [data-at]:last-child');
  await app.until(`document.getElementById('play').dataset.playing === 'true'`, 'playing from the word');
  assert.ok(await run(`Number(document.getElementById('wave').getAttribute('aria-valuenow'))`) >= 11);
  await click('#play');

  // Press a word, type what it should have been, and Enter.
  await click('#line-1 .line-words [data-word="1"]');
  assert.strictEqual(await run(`document.getElementById('transcriptText').value`), 'goes');
  await app.namesAll('correcting');
  await run(`(() => { const e = document.getElementById('transcriptText'); e.value = 'went'; e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
  await app.until(`document.querySelector('#line-1').textContent.includes('It went on')`, 'the corrected word');
  assert.strictEqual(await run(`document.getElementById('transcriptFix').hidden`), true);
  await click('#play');
  // Writing it out again would lose that: the first press only says so.
  await click('#transcriptMake');
  assert.match(await run(`document.getElementById('transcriptState').textContent`), /replaces your corrections/);
  assert.match(await run(`document.querySelector('#line-1').textContent`), /It went on/);

  await run(`(() => { const e = document.getElementById('transcriptFormat'); e.value = 'srt'; return true; })()`);
  await click('#transcriptSave');
  await app.until(`/^Saved: /.test(document.getElementById('notice').textContent)`, 'the file');
  assert.match(fs.readFileSync(path.join(dialogs, 'export.srt'), 'utf8'), /^1\n00:00:00,000 --> 00:00:01,000\nPart 1 begins\.\n\n2\n/);

  // Cut the first ten seconds: the lines move up, and the app says they were made before the edit.
  await click('#tab-edit');
  await run(`(() => { const e = document.getElementById('jump'); e.value = '0:10'; document.getElementById('jumpForm').requestSubmit(); return true; })()`);
  await app.until(`Number(document.getElementById('wave').getAttribute('aria-valuenow')) === 10`, 'at ten seconds');
  await click('#setOut');
  await run(`(() => { const e = document.getElementById('jump'); e.value = '0:00'; document.getElementById('jumpForm').requestSubmit(); return true; })()`);
  await app.until(`Number(document.getElementById('wave').getAttribute('aria-valuenow')) === 0`, 'at the start');
  await click('#setIn');
  await app.until(`!document.getElementById('deleteSel').disabled`, 'a selection');
  await click('#deleteSel');
  await app.until(`!document.body.dataset.editing && document.getElementById('editCount').dataset.edits === '1'`, 'the cut');
  await click('#tab-transcript');
  await app.until(`/^Edited since/.test(document.getElementById('transcriptState').textContent.replace('All of it is written out. ', ''))`, 'the note that it was edited');
  assert.ok((await lines()).length < 6);
  assert.strictEqual(await text('transcriptMake'), 'Write it out again');

  // A guest's file on the recording: written out again, each line says who spoke.
  longSound(path.join(dialogs, 'other.wav'));
  fs.writeFileSync(path.join(dialogs, 'pick.txt'), path.join(dialogs, 'other.wav'));
  await click('#tab-edit');
  await app.until(`!document.getElementById('addGuest').disabled`, 'ready for a guest', 60);
  await click('#addGuest');
  await app.until(`!!document.getElementById('guest-name-0') && !document.body.dataset.editing`, 'the guest', 60);
  await click('#tab-transcript');
  await click('#transcriptMake');
  await app.until(`!document.getElementById('transcriptSpeakers').hidden && document.getElementById('transcriptState').textContent === 'All of it is written out.'`, 'names', 60);
  assert.match((await lines())[0], /^0:00 (Me|other): /);
  const set = (id, value) => run(`(() => { const e = document.getElementById('${id}'); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await set('transcriptMe', 'Ann');
  await app.until(`/Ann: /.test(document.getElementById('transcriptLines').textContent)`, 'the name given');
  await click('#line-0');
  await app.until(`document.getElementById('play').dataset.playing === 'true'`, 'playing');
  await click('#play');
  assert.deepStrictEqual(await run(`[...document.getElementById('transcriptWho').options].map((o) => o.textContent)`), ['Ann', 'other']);
  await app.namesAll('the names');
  if (process.env.RTAS_SHOTS) {
    await app.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 1, mobile: false });
    await run(`document.getElementById('transcriptPanel').scrollIntoView(); true`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    const { data } = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, 'transcript-names.png'), Buffer.from(data, 'base64'));
    await app.send('Emulation.clearDeviceMetricsOverride');
  }
  const other = await run(`document.getElementById('transcriptWho').options[1].value`);
  await set('transcriptWho', other);
  await app.until(`/^0:00 other: /.test(document.getElementById('line-0').textContent)`, 'the other name on the line');
  await set('transcriptFormat', 'txt');
  await click('#transcriptSave');
  await app.until(`/^Saved: .*txt/.test(document.getElementById('notice').textContent)`, 'the text file');
  assert.match(fs.readFileSync(path.join(dialogs, 'export.txt'), 'utf8'), /^other: /);

  // Recording needs the computer: it stops a transcript being made.
  await click('#transcriptMake');
  await click('#transcriptMake');      // again, past the warning about the name just changed
  await app.until(`!document.getElementById('transcriptStop').hidden`, 'writing again');
  await click('#tab-record');
  await app.listen();
  await app.until(`!document.getElementById('record').disabled && !['', 'unchecked'].includes(document.getElementById('advice').dataset.state ?? '')`, 'ready to record', 40);
  await app.press('r');
  await app.until(`document.getElementById('transcriptStop').hidden`, 'the transcript stopped', 20);
  await app.press('r');
  await app.until(`!document.getElementById('record').disabled && /Saved|is open/.test(document.getElementById('notice').textContent)`, 'the recording saved', 40);

  await click('#tab-transcript');
  // The other model is still to be downloaded; the one already here stays.
  await choose('whisper-small');
  await app.until(`!document.getElementById('speechGet').hidden && document.getElementById('transcriptMake').disabled`, 'the other model, not here');
  await choose('whisper-base');
  await app.until(`!document.getElementById('speechRemove').hidden`, 'the first one, still here');
  await click('#speechRemove');
  await app.until(`!document.getElementById('speechGet').hidden`, 'the model removed');
  assert.deepStrictEqual(app.problems, []);
});
