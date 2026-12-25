'use strict';
// A full-cast book in the app: a part and who reads it, kept with the book, shown with the credits, and used to name a
// guest's track.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { toBytes } = require('../../src/core/export');
const { micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

/** A guest's file: two seconds of a tone, 32 kHz stereo. */
function guestSound(file) {
  const sound = Float32Array.from({ length: 32000 * 2 * 2 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 660 * Math.floor(i / 2)) / 32000));
  const data = toBytes(sound, 16);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(32000, 24); head.writeUInt32LE(128000, 28);
  head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
}

test('a cast list names the parts of a full-cast book', { timeout: 240000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-cast-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -12))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());

  const run = (code) => app.evaluate(code);
  const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
  const enter = (id, value) => run(`(() => { const e = document.getElementById('${id}'); e.value = '${value}'; e.dispatchEvent(new Event('change')); return true; })()`);
  const idle = () => app.until(`!document.body.dataset.editing`, 'the change made');
  const book = () => JSON.parse(fs.readFileSync(path.join(dialogs, 'Test.rtaudio', 'chapters.json'), 'utf8'));

  await app.newProjectAs('audiobook');
  await app.until(`!document.getElementById('workspace').hidden`, 'the project');
  await click('#tab-details');
  await click('#addPart');
  await app.until(`document.activeElement?.id === 'cast-part-0'`, 'a row to type in');
  await enter('cast-part-0', 'The captain');
  await idle();
  await enter('cast-reader-0', 'Sam');
  await idle();
  assert.deepStrictEqual(book().cast, [{ part: 'The captain', reader: 'Sam' }]);
  assert.match(await run(`document.getElementById('yourDetails').textContent`), /The captain, read by Sam/);
  await app.namesAll('the cast list');

  await click('#tab-record');
  await click('#newChapter');
  await idle();
  guestSound(path.join(dialogs, 'other.wav'));
  fs.writeFileSync(path.join(dialogs, 'pick.txt'), path.join(dialogs, 'other.wav'));
  await app.until(`!document.getElementById('importAudio').disabled`, 'ready');
  await click('#importAudio');
  await app.until(`document.querySelectorAll('#chapters button.clip').length === 1 && !document.getElementById('importAudio').disabled`, 'the recording', 60);
  await click('#tab-edit');
  await app.until(`!document.getElementById('addGuest').disabled`, 'ready for a guest', 60);
  await click('#addGuest');
  await app.until(`!!document.getElementById('guest-part-0') && !document.body.dataset.editing && document.getElementById('guestState').textContent !== ''`, 'the guest', 60);
  await enter('guest-part-0', 'The captain (Sam)');
  await idle();
  assert.strictEqual(await run(`document.getElementById('guest-name-0').value`), 'The captain (Sam)');

  await click('#tab-details');
  await click('#cast-remove-0');
  await idle();
  assert.strictEqual(book().cast, undefined);
  assert.strictEqual(await run(`document.querySelectorAll('#castList li').length`), 0);
});
