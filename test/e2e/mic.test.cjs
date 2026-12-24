'use strict';
// The real app with pretend devices in place of getUserMedia and enumerateDevices: a laptop's microphone and a
// two-input interface whose microphone is on input 2. What's chosen is what's metered and what's in the take.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { wait, micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

const DEVICES = `
  window.__asked = [];
  window.__list = [
    { kind: 'audioinput', deviceId: 'laptop', label: 'Pretend laptop microphone' },
    { kind: 'audioinput', deviceId: 'interface', label: 'Pretend interface' },
  ];
  navigator.mediaDevices.enumerateDevices = async () => window.__list.map((d) => ({ ...d }));
  navigator.mediaDevices.getUserMedia = async ({ audio }) => {
    const id = audio.deviceId?.exact ?? audio.deviceId?.ideal ?? 'laptop';
    window.__asked.push(id);
    if (!window.__list.some((d) => d.deviceId === id)) throw new DOMException('', 'NotFoundError');
    const ctx = new AudioContext();
    await ctx.resume();
    const out = ctx.createMediaStreamDestination();
    out.channelCount = 2;
    const merge = ctx.createChannelMerger(2);
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = id === 'interface' ? 0.355 : 0.1;
    tone.connect(gain);
    if (id === 'interface') gain.connect(merge, 0, 1);
    else { gain.connect(merge, 0, 0); gain.connect(merge, 0, 1); }
    merge.connect(out);
    tone.start();
    return out.stream;
  };
  true`;

test('the chosen microphone, its input, and unplugging it in the middle of a take', { timeout: 180000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-mic-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-mic-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const peak = (lo, hi, what) => app.until(`(() => { const m = /Peak (-?[\\d.]+)/.exec(document.getElementById('meterText').textContent); return m && Number(m[1]) > ${lo} && Number(m[1]) < ${hi}; })()`, what);
  const choose = (id, value) => app.evaluate(`(() => { const s = document.getElementById('${id}'); s.value = '${value}'; return s.dispatchEvent(new Event('change')); })()`);

  await app.evaluate(DEVICES);
  await app.newProjectAs('audiobook');
  await app.listen();
  // Stereo is how a new project starts; an interface's inputs are chosen between for a mono take.
  assert.strictEqual(await app.evaluate(`document.getElementById('channels').value`), '2');
  await choose('channels', '1');
  await app.evaluate(`document.getElementById('levelFigures').click(); true`);
  await app.until(`document.querySelectorAll('#mic option').length === 3 && !document.getElementById('record').disabled`, 'the pretend devices');
  await app.namesAll('the input picker and details');

  await choose('mic', 'interface');
  await peak(-10.5, -8, 'input 2 at its full level, chosen automatically');
  await app.until(`/Input 2/.test(document.getElementById('micInfo').textContent)`, 'the input in use, shown');
  assert.strictEqual(await app.evaluate('window.__asked.at(-1)'), 'interface');

  await choose('input', '1');
  await app.until(`/Input 1/.test(document.getElementById('micInfo').textContent)`, 'input 1, chosen by hand');
  await app.until(`/Peak (silence|-[6-9]\\d|-\\d{3})/.test(document.getElementById('meterText').textContent)`, 'nothing on input 1');
  await choose('input', 'mix');
  await peak(-16.5, -13.5, 'both mixed: the same voice 6 dB down');
  await choose('input', 'auto');
  await peak(-10.5, -8, 'automatic again');

  await choose('channels', '2');
  await app.until(`/Only one side/.test(document.getElementById('micNote').textContent)`, 'told that stereo hears one side');
  await choose('channels', '1');
  await app.until(`document.getElementById('micNote').textContent === '' && /Input 2/.test(document.getElementById('micInfo').textContent)`, 'mono again');
  await peak(-10.5, -8, 'and at its full level');

  await app.evaluate(`document.getElementById('testMic').click(); true`);
  await app.until(`/Test 1 of 7/.test(document.getElementById('micTestState').textContent) && document.getElementById('record').disabled`, 'the microphone test, with Record off');
  await app.until(`!document.getElementById('copyTest').disabled`, 'the microphone test’s results', 90);
  const report = await app.evaluate(`document.getElementById('micTestOut').textContent`);
  assert.strictEqual(report.match(/loudest: input 1: silent, input 2: -[89]\.\d dB/g)?.length, 7, report);
  await peak(-10.5, -8, 'the microphone again after the test');

  await wait(1500);
  await app.until(`document.getElementById('advice').dataset.state === 'ok' && !document.getElementById('record').disabled`, 'the check before a take');
  await app.press('r');
  await app.until(`document.body.classList.contains('recording')`, 'recording');
  await wait(3500);
  await app.evaluate(`window.__list = window.__list.filter((d) => d.deviceId !== 'interface'); window.__asked = []; navigator.mediaDevices.dispatchEvent(new Event('devicechange')); true`);
  await app.until(`!document.body.classList.contains('recording')`, 'the take to stop');
  await app.until(`/isn’t connected/.test(document.getElementById('advice').textContent) && document.getElementById('record').disabled`, 'to be told, with Record off');
  assert.ok(!(await app.evaluate('window.__asked')).includes('laptop'), 'the laptop’s microphone was not used instead');
  assert.match(await app.evaluate(`document.getElementById('mic').selectedOptions[0].text`), /Pretend interface \(not connected\)/);

  const project = JSON.parse(fs.readFileSync(path.join(dialogs, 'Test.rtaudio', 'project.json')));
  const take = project.takes.at(-1);
  assert.strictEqual(take.channels, 1);
  assert.ok(take.frames > take.sampleRate, 'what was recorded before the unplug is kept');

  await app.evaluate(`window.__list.push({ kind: 'audioinput', deviceId: 'interface', label: 'Pretend interface' }); navigator.mediaDevices.dispatchEvent(new Event('devicechange')); true`);
  await app.until(`!document.getElementById('record').disabled && document.getElementById('mic').value === 'interface'`, 'the interface again, by itself');
  await peak(-10.5, -8, 'and its sound');
});
