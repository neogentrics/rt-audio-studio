'use strict';
// Clean-up presets (v1.7).
const test = require('node:test');
const assert = require('node:assert');
const presets = require('../src/core/presets');
const { clean, ORDER } = require('../src/core/effects');

test('every preset is settings the effects take as they are, at its kind’s level', () => {
  for (const id of presets.CLEANUP) {
    for (const purpose of ['audiobook', 'podcast', 'recording', null]) {
      const asked = presets.cleanup(id, purpose, true);
      const got = clean(asked);
      assert.deepStrictEqual(Object.keys(got), ORDER.filter((name) => asked[name]), id);
      for (const [name, settings] of Object.entries(asked)) {
        for (const [key, value] of Object.entries(settings)) assert.strictEqual(got[name][key], value, `${id} ${name} ${key}`);
      }
    }
    assert.strictEqual(presets.cleanup(id, 'audiobook', false).noise, undefined);
  }
  assert.strictEqual(presets.cleanup('voice', 'audiobook', false).loudness.measure, 'rms');
  assert.strictEqual(presets.cleanup('voice', 'podcast', false).loudness.target, -16);
  assert.throws(() => presets.cleanup('nothing', null, false), /no preset/);
});

test('the microphone’s name suggests a preset, and never the call one', () => {
  assert.strictEqual(presets.suggest('Microphone (Yeti Stereo Microphone)'), 'usb');
  assert.strictEqual(presets.suggest('MacBook Air Microphone (Built-in)'), 'laptop');
  assert.strictEqual(presets.suggest('Microphone Array (Realtek(R) Audio)'), 'laptop');
  assert.strictEqual(presets.suggest('Line In (Scarlett 2i2)'), 'voice');
  assert.strictEqual(presets.suggest(null), 'voice');
});
