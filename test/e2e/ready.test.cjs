'use strict';
// The microphone is off until "I'm ready to record"; then the quiet room is heard for a few seconds, and the take starts.
// A pretend microphone, whose level the test sets.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { wait, micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

const DEVICE = `
  window.__opened = 0;
  window.__level = 0.0005;
  navigator.mediaDevices.getUserMedia = async () => {
    window.__opened++;
    const ctx = new AudioContext();
    await ctx.resume();
    const out = ctx.createMediaStreamDestination();
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = window.__level;
    tone.connect(gain).connect(out);
    tone.start();
    return out.stream;
  };
  true`;

test('a quiet microphone until ready, and the room first', { timeout: 180000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-ready-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-ready-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const project = () => JSON.parse(fs.readFileSync(path.join(dialogs, 'Test.rtaudio', 'project.json'), 'utf8'));
  const sources = () => project().takes.map((one) => one.source);
  const text = (id) => app.evaluate(`document.getElementById('${id}').textContent`);
  const recording = `document.body.classList.contains('recording')`;
  const taking = `${recording} && !document.getElementById('whileRecording').hidden`;
  const off = () => app.until(`document.getElementById('meterText').textContent === 'The microphone is off' && !${recording}`, 'the microphone off');

  await app.evaluate(DEVICE);
  await app.newProjectAs('audiobook');

  await t.test('with a project just opened, nothing is listening', async () => {
    await off();
    await app.until(`!document.getElementById('record').disabled`, 'the button');
    await wait(800);
    assert.strictEqual(await app.evaluate('window.__opened'), 0, 'the microphone was not opened');
    assert.strictEqual(await text('record'), 'I’m ready to record');
    assert.strictEqual(await app.evaluate(`document.getElementById('micOff').hidden`), true);
    await app.namesAll('the microphone off');
  });

  await t.test('R says ready: the quiet room is heard, kept, and the take starts by itself', async () => {
    await app.evaluate(`document.activeElement.blur(); true`);
    await app.press('r');
    await app.until(`${recording} && /Stay quiet while we listen to the room/.test(document.getElementById('notice').textContent)`, 'the countdown');
    await app.until(taking, 'the take to start', 30);
    assert.ok(project().roomTone, 'the room is kept as room tone');
    await wait(1500);
    await app.press('r');
    await app.until(`!${recording} && !document.getElementById('listen').hidden`, 'the take saved');
    assert.deepStrictEqual(sources(), ['roomtone', 'recorded']);
    assert.strictEqual(await text('record'), 'Record', 'still listening between takes');
    assert.strictEqual(await app.evaluate(`document.getElementById('micOff').hidden`), false);
  });

  await t.test('the microphone can be turned off again', async () => {
    await app.evaluate(`document.getElementById('micOff').click(); true`);
    await off();
    assert.strictEqual(await text('record'), 'I’m ready to record');
  });

  await t.test('stopping during the countdown starts no take', async () => {
    await app.evaluate(`document.getElementById('record').click(); true`);
    await app.until(recording, 'the room being heard');
    await wait(600);
    await app.evaluate(`document.getElementById('record').click(); true`);
    await app.until(`!${recording}`, 'stopped');
    await wait(1500);
    assert.strictEqual(await app.evaluate(recording), false);
    assert.strictEqual(sources().filter((one) => one === 'recorded').length, 1);
  });

  await t.test('a room that isn’t quiet is not kept, and no take starts', async () => {
    const before = project().roomTone;
    await app.evaluate(`document.getElementById('micOff').click(); true`);
    await off();
    await app.evaluate(`window.__level = 0.3; document.getElementById('record').click(); true`);
    await app.until(`/We heard something/.test(document.getElementById('notice').textContent) && !${recording}`, 'to be told', 30);
    await wait(800);
    assert.strictEqual(await app.evaluate(recording), false);
    assert.strictEqual(project().roomTone, before, 'the quiet room tone is still the one in use');
    assert.strictEqual(sources().filter((one) => one === 'recorded').length, 1);
    assert.deepStrictEqual(app.problems, []);
  });
});
