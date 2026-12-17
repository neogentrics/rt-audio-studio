'use strict';
// The microphone's two halves outside the window: the request made of the system (audio.js, with a pretend
// getUserMedia) and what's made of the device's inputs (mic-worklet.js, fed pretend sound).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', name), 'utf8');

function collector(channels, input) {
  let Made;
  const sent = [];
  vm.runInNewContext(read('mic-worklet.js'), {
    sampleRate: 1280,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (m) => sent.push(m) }; } },
    registerProcessor: (_name, C) => { Made = C; },
    Float32Array, Math, Number,
  });
  const c = new Made({ processorOptions: { channels, input } });
  return {
    say: (data) => c.port.onmessage({ data }),
    /** Feed `pieces` tenths of a second, each input held at the given level, and give back the last piece's first frame. */
    hear(levels, pieces = 3) {
      sent.length = 0;
      for (let p = 0; p < pieces; p++) c.process([levels.map((v) => new Float32Array(128).fill(v))]);
      const piece = sent.filter((m) => m && m.length).at(-1);
      return Array.from(piece.slice(0, channels), (v) => Math.round(v * 1000) / 1000);
    },
  };
}

test('automatic takes a microphone on input 2 alone, at its full level', () => {
  assert.deepStrictEqual(collector(1, 'auto').hear([0, 0.5]), [0.5]);
  assert.deepStrictEqual(collector(1, 'auto').hear([0.5, 0]), [0.5]);
  assert.deepStrictEqual(collector(1, 'auto').hear([0.0001, 0.0001, 0.5, 0]), [0.5]);
});

test('automatic mixes inputs that are alike, as a laptop’s own microphone is', () => {
  assert.deepStrictEqual(collector(1, 'auto').hear([0.5, 0.4]), [0.45]);
  assert.deepStrictEqual(collector(1, 'auto').hear([0.5]), [0.5]);
});

test('the person’s choice of input is the one recorded', () => {
  assert.deepStrictEqual(collector(1, '1').hear([0.2, 0.6]), [0.2]);
  assert.deepStrictEqual(collector(1, '2').hear([0.2, 0.6]), [0.6]);
  assert.deepStrictEqual(collector(1, 'mix').hear([0.2, 0.6]), [0.4]);
  const c = collector(1, '1');
  c.say({ input: '2' });
  assert.deepStrictEqual(c.hear([0.2, 0.6]), [0.6]);
  assert.deepStrictEqual(collector(1, '2').hear([0.3]), [0.3], 'a device with one input has no input 2, so its one is used');
});

test('automatic does not change input in the middle of a take', () => {
  const c = collector(1, 'auto');
  assert.deepStrictEqual(c.hear([0.5, 0]), [0.5]);
  c.say({ frozen: true });
  assert.deepStrictEqual(c.hear([0, 0.5], 40), [0]);
  c.say({ frozen: false });
  assert.deepStrictEqual(c.hear([0, 0.5], 400), [0.5]);
});

test('stereo keeps left and right, and a one-input device fills both', () => {
  assert.deepStrictEqual(collector(2, 'auto').hear([0.2, 0.6]), [0.2, 0.6]);
  assert.deepStrictEqual(collector(2, 'auto').hear([0.3]), [0.3, 0.3]);
});

function system(answers) {
  const asked = [];
  const track = { label: 'Pretend Scarlett', getSettings: () => ({ sampleRate: 44100, channelCount: 2 }), addEventListener() {}, removeEventListener() {}, stop() {} };
  const node = { port: { postMessage() {} }, connect: () => ({ connect() {} }) };
  const window = {};
  vm.runInNewContext(read('audio.js'), {
    window, Float32Array, Object, Promise, setTimeout,
    navigator: { mediaDevices: { getUserMedia: async ({ audio }) => {
      asked.push(JSON.parse(JSON.stringify(audio)));
      const answer = answers.shift();
      if (answer) throw Object.assign(new Error(''), answer);
      return { getAudioTracks: () => [track], getTracks: () => [track] };
    } } },
    AudioContext: class {
      constructor(o) { this.sampleRate = o.sampleRate; this.audioWorklet = { addModule: async () => {} }; }
      createMediaStreamSource() { return { connect: (n) => n }; }
      createGain() { return { gain: {} }; }
      resume() {}
      close() {}
    },
    AudioWorkletNode: function AudioWorkletNode() { return node; },
  });
  return { asked, open: (deviceId) => window.openMic({ deviceId, channels: 1, onPiece() {}, onEnded() {} }) };
}

const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

test('the chosen device is asked for by its id, with call processing off and both inputs', async () => {
  const s = system([]);
  const mic = await s.open('scarlett');
  assert.deepStrictEqual(s.asked, [{ deviceId: { exact: 'scarlett' }, channelCount: { ideal: 2 }, ...raw }]);
  assert.deepStrictEqual([mic.label, mic.sampleRate, mic.refused], ['Pretend Scarlett', 44100, null]);
});

for (const name of ['OverconstrainedError', 'NotReadableError', 'AbortError']) {
  test(`after ${name}, the same device is asked again with its own settings, and the app is told`, async () => {
    const s = system([{ name }]);
    const mic = await s.open('scarlett');
    assert.deepStrictEqual(s.asked[1], { deviceId: { exact: 'scarlett' }, ...raw });
    assert.strictEqual(mic.refused, name);
  });
}

test('a device that isn’t there is an error, never another microphone', async () => {
  for (const answer of [{ name: 'NotFoundError' }, { name: 'OverconstrainedError', constraint: 'deviceId' }]) {
    const s = system([answer]);
    await assert.rejects(s.open('scarlett'), { name: answer.name });
    assert.strictEqual(s.asked.length, 1);
  }
  const s = system([{ name: 'NotReadableError' }, { name: 'NotReadableError' }]);
  await assert.rejects(s.open('scarlett'), { name: 'NotReadableError' });
  assert.ok(s.asked.every((a) => a.deviceId.exact === 'scarlett'));
});
