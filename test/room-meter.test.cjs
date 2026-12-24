'use strict';
// The meter with the room's noise cancelled (v1.7).
const test = require('node:test');
const assert = require('node:assert');
const { createRoom } = require('../src/renderer/room-meter.js');

/** Levels, one every 100 ms, and what the meter makes of each. */
const hear = (levels) => {
  const room = createRoom();
  return levels.map((db, i) => room.add(db, i * 100));
};

test('a steady hum rests, a voice moves it, and something in between is asked about', () => {
  const hum = Array(20).fill(-52);
  const said = hear([...hum, -20, -18, ...Array(10).fill(-52), -43]);
  assert.deepStrictEqual(said.slice(0, 20), Array(20).fill('rest'));
  assert.deepStrictEqual(said.slice(20, 22), ['voice', 'voice']);
  assert.strictEqual(said[25], 'voice', 'a short gap in a sentence is still the voice');
  assert.strictEqual(said[31], 'rest');
  assert.strictEqual(said.at(-1), 'unsure');
});

test('silence rests, and a loud steady sound is never taken for the room', () => {
  assert.deepStrictEqual(hear([-Infinity, -Infinity]), ['rest', 'rest']);
  assert.deepStrictEqual(hear(Array(10).fill(-12)), Array(10).fill('voice'));
});
