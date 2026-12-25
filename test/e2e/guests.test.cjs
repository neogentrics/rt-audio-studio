'use strict';
// v1.10's first test line, in the app: record a take, add a guest's file in another sample rate and in stereo, hear the
// two together, move and quieten and mute the guest, cut, export, take the guest off and put them back.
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

test('a guest’s file plays with the recording, is moved, muted, cut with it, taken off and put back', { timeout: 240000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-guest-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -12))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());

  const run = (code) => app.evaluate(code);
  const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
  const enter = (id, value) => run(`(() => { const e = document.getElementById('${id}'); e.value = '${value}'; e.dispatchEvent(new Event('change')); return true; })()`);
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const idle = () => app.until(`!document.body.dataset.editing`, 'the change made');
  const takeId = () => run(`window.rt.state().then((s) => s.project.takes[0].id)`);
  // The loudest sample around a place, in seconds, as the open take is played.
  const loudest = async (seconds) => run(`(async () => { const s = await window.rt.state(); const id = s.project.takes[0].id; const info = await window.rt.takeOpen(id);
    const x = await window.rt.takeRead(id, Math.round(${seconds} * info.sampleRate), Math.round(0.05 * info.sampleRate)); return Math.max(...[...x].map(Math.abs)); })()`);
  const project = () => path.join(dialogs, 'Test.rtaudio');
  const saved = () => JSON.parse(fs.readFileSync(path.join(project(), 'project.json'), 'utf8')).takes;

  await app.newProjectAs('recording');
  await app.until(`!document.getElementById('workspace').hidden && !document.getElementById('record').disabled`, 'the project');
  await click('#tab-record');
  await app.listen();
  await click('#record');
  await app.until(`!document.getElementById('whileRecording').hidden`, 'recording', 60);
  await wait(3200);
  await run(`document.activeElement?.blur(); document.getElementById('record').click(); true`);
  await app.until(`document.getElementById('whileRecording').hidden && document.activeElement?.id === 'play'`, 'stopped', 60);
  const alone = await loudest(1);

  guestSound(path.join(dialogs, 'sam.wav'));
  fs.writeFileSync(path.join(dialogs, 'pick.txt'), path.join(dialogs, 'sam.wav'));
  await click('#tab-edit');
  await app.until(`!document.getElementById('guestsPanel').hidden`, 'the guests panel');
  await click('#addGuest');
  await app.until(`document.querySelectorAll('#guestList li').length === 1 && !document.getElementById('addGuest').disabled`, 'the guest');
  assert.strictEqual(await run(`document.getElementById('guest-name-0').value`), 'sam');
  // A steady tone says nothing about where it belongs: it is looked for, not found, and left at the start.
  await app.until(`document.getElementById('guestState').textContent.includes('couldn’t tell') && !document.body.dataset.editing`, 'the search');
  assert.strictEqual(saved()[0].guests[0].at, 0);
  const guest = saved().find((x) => x.source === 'guest');
  assert.deepStrictEqual([guest.sampleRate, guest.channels, guest.parent], [saved()[0].sampleRate, saved()[0].channels, saved()[0].id], 'written like the recording');
  assert.ok(Math.abs(guest.frames - 2 * guest.sampleRate) < 100, `two seconds still: ${guest.frames}`);
  assert.strictEqual((await run(`window.rt.state().then((s) => s.project.takes.length)`)), 1, 'not listed as a recording of its own');
  await app.namesAll('a recording with a guest');
  if (process.env.RTAS_SHOTS) {
    for (const [width, height] of [[480, 320], [900, 600], [1920, 1080]]) {
      await app.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await run(`document.getElementById('guestsPanel').scrollIntoView(); true`);
      await wait(400);
      const { data } = await app.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(process.env.RTAS_SHOTS, `guests-${width}.png`), Buffer.from(data, 'base64'));
    }
    await app.send('Emulation.clearDeviceMetricsOverride');
  }
  assert.ok(await loudest(1) > alone + 0.1, 'both are heard');
  await click('#tab-edit');

  await enter('guest-start-0', '2.5');
  await idle();
  assert.strictEqual(saved()[0].guests[0].at, 2.5 * saved()[0].sampleRate);
  assert.ok(Math.abs(await loudest(1) - alone) < 0.01, 'they no longer start at the beginning');
  await click('#tab-edit');
  await enter('guest-level-0', '-6');
  await idle();
  assert.strictEqual(saved()[0].guests[0].gainDb, -6);
  await click('#guest-mute-0');
  await idle();
  assert.strictEqual(saved()[0].guests[0].mute, true);
  assert.ok(Math.abs(await loudest(2.7) - alone) < 0.01, 'muted');
  await click('#tab-edit');
  await click('#guest-mute-0');
  await idle();
  assert.ok(await loudest(2.7) > alone + 0.05, 'heard again');

  await click('#tab-edit');
  await enter('guest-name-0', 'The captain');
  await idle();
  await click('#guest-noise-0');
  await idle();
  await click('#guest-even-0');
  await idle();
  await enter('guest-hum-0', '60');
  await idle();
  const own = saved()[0].guests[0];
  assert.deepStrictEqual([own.name, typeof own.clean.noise, own.clean.even, own.clean.hum], ['The captain', 'number', true, 60]);
  await app.namesAll('a guest with their own clean-up');
  await click('#guest-match-0');
  await idle();
  await app.until(`document.getElementById('guestState').textContent.includes('The captain') || document.getElementById('guestState').textContent.includes('couldn’t pick')`, 'what matching found');
  await enter('guest-level-0', '-6');
  await idle();
  await enter('guest-hum-0', '0');
  await idle();
  await click('#guest-noise-0');
  await idle();
  await click('#guest-even-0');
  await idle();
  assert.strictEqual(saved()[0].guests[0].clean, undefined);

  // A cut takes the same moment out of both, and what is exported holds the two together.
  const cut = await run(`(async () => { const s = await window.rt.state(); const id = s.project.takes[0].id; const info = await window.rt.takeOpen(id);
    const after = await window.rt.takeEdit(id, { type: 'delete', at: 0, length: Math.round(info.sampleRate / 2) });
    await window.media.exportTake(id, { format: 'wav', bits: 16, sampleRate: info.sampleRate, kbps: 128 }, () => {});
    return { before: info.frames, after: after.frames, rate: info.sampleRate, channels: info.channels, guests: after.guests.length }; })()`);
  assert.deepStrictEqual([cut.before - cut.after, cut.guests], [Math.round(cut.rate / 2), 1]);
  const out = fs.readFileSync(path.join(dialogs, 'export.wav'));
  // The sound is its own chunk: the title and the rest of the tags are in others.
  const data = out.indexOf('data', 12, 'latin1') + 8;
  const size = out.readUInt32LE(data - 4);
  const peakAt = (seconds) => { let peak = 0; const from = data + Math.round(seconds * cut.rate) * cut.channels * 2; for (let i = from; i < from + 4000; i += 2) peak = Math.max(peak, Math.abs(out.readInt16LE(i)) / 32768); return peak; };
  assert.strictEqual(size / (cut.channels * 2), cut.after, 'the cut is in the file');
  assert.ok(peakAt(2.2) > alone + 0.05, `the guest is in the file, a half second earlier: ${peakAt(2.2)} over ${alone}`);
  assert.ok(Math.abs(peakAt(1) - alone) < 0.02, 'and only where they are');

  await click('#tab-edit');
  await click('#guest-remove-0');
  await app.until(`document.querySelectorAll('#guestList li').length === 0 && document.getElementById('guestState').textContent.includes('The captain')`, 'taken off');
  assert.ok(Math.abs(await loudest(2.7) - alone) < 0.01);
  await click('#tab-recordings');
  await app.until(`document.getElementById('removedList')?.textContent.includes('sam') || document.body.textContent.includes('The captain')`, 'among the deleted');
  await run(`window.rt.takeRestore({ id: ${JSON.stringify(guest.id)} }).then(() => true)`);
  assert.strictEqual(saved()[0].guests[0].gainDb, -6, 'back as they were');
  assert.ok(await takeId());
  assert.deepStrictEqual(app.problems, []);
});
