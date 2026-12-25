'use strict';
// v1.10.1: a guest's file is put where it belongs. The "talk" here is noise shaped into syllables, turns and pauses,
// with a different pattern for each person, so nothing but the timing and the shared sound can give it away.
const test = require('node:test');
const assert = require('node:assert');
const { lineUp } = require('../src/core/lineup');

const RATE = 8000;
function dice(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}

/** A conversation of `seconds`: each person's own voice on one time line, taking turns. */
function talk(seconds, seed) {
  const random = dice(seed);
  const voices = [new Float32Array(seconds * RATE), new Float32Array(seconds * RATE)];
  let at = 0.5;
  for (let turn = 0; at < seconds - 1; turn++) {
    const voice = voices[turn % 2];
    const end = Math.min(seconds - 0.5, at + 1.5 + random() * 7);
    while (at < end) {
      const length = Math.round((0.08 + random() * 0.2) * RATE);
      const loud = 0.15 + random() * 0.25;
      const start = Math.round(at * RATE);
      for (let i = 0; i < length && start + i < voice.length; i++) voice[start + i] = loud * Math.sin((Math.PI * i) / length) * (random() * 2 - 1);
      at += length / RATE + (random() < 0.12 ? 0.3 + random() * 0.4 : random() * 0.08);
    }
    at = end + 0.25 + random() * 0.6;
  }
  return voices;
}

/** A recording: a stretch of the time line from `start` seconds, on a clock that runs `ppm` fast, with a little hiss. */
function recording(parts, { start = 0, seconds, ppm = 0, seed = 9 }) {
  const random = dice(seed);
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i++) {
    let v = 0.0015 * (random() * 2 - 1);
    for (const { voice, gain = 1, late = 0 } of parts) {
      const x = (i / (RATE * (1 + ppm / 1e6)) + start - late) * RATE;
      const k = Math.floor(x);
      if (k >= 0 && k + 1 < voice.length) v += gain * (voice[k] + (x - k) * (voice[k + 1] - voice[k]));
    }
    out[i] = v;
  }
  return { sampleRate: RATE, channels: 1, frames: out.length, read: (from, count) => out.slice(Math.max(0, from), Math.max(0, from + count)) };
}

test('two microphones that heard each other are matched to a few milliseconds, whoever started first', async () => {
  const [me, them] = talk(150, 1);
  for (const start of [7.313, -4.2]) {
    // Mine begins at 5 seconds of the talk, theirs `start` seconds after mine.
    const mine = recording([{ voice: me }, { voice: them, gain: 0.08, late: 0.004 }], { start: 5, seconds: 130 });
    const theirs = recording([{ voice: them }, { voice: me, gain: 0.08, late: 0.004 }], { start: 5 + start, seconds: 130, seed: 4 });
    const found = await lineUp(mine, theirs);
    assert.strictEqual(found.how, 'sound', `by sound (${start})`);
    assert.ok(Math.abs(found.at / RATE - start) < 0.008, `${found.at / RATE} for ${start}`);
    assert.strictEqual(found.rate, 1);
  }
});

test('a clock that ran fast is measured, so the files still match at the end', async () => {
  const [me, them] = talk(620, 2);
  const mine = recording([{ voice: me }, { voice: them, gain: 0.08 }], { seconds: 600 });
  const theirs = recording([{ voice: them }, { voice: me, gain: 0.08 }], { start: 3, seconds: 600, ppm: 90, seed: 4 });
  const found = await lineUp(mine, theirs);
  assert.strictEqual(found.how, 'sound');
  assert.ok(Math.abs((found.rate - 1) * 1e6 - 90) < 8, `${(found.rate - 1) * 1e6} parts in a million`);
  // Where my samples at the start and near the end fall in theirs, against where they should.
  for (const seconds of [10, 590]) {
    const theirSample = (seconds * RATE - found.at) * found.rate;
    const right = (seconds - 3) * RATE * (1 + 90e-6);
    assert.ok(Math.abs(theirSample - right) / RATE < 0.01, `${(theirSample - right) / RATE} s out at ${seconds}`);
  }
});

test('with headphones on both sides, the start is found from who talks when', async () => {
  for (const seed of [3, 11, 27]) {
    const [me, them] = talk(200, seed);
    // Each hears the other a little late over the call, and records only their own voice.
    const mine = recording([{ voice: me }], { seconds: 180 });
    const theirs = recording([{ voice: them }], { start: 12.4, seconds: 170, seed: 4 });
    const found = await lineUp(mine, theirs);
    assert.strictEqual(found.how, 'turns', `seed ${seed}`);
    assert.ok(Math.abs(found.at / RATE - 12.4) < 0.5, `${found.at / RATE} for 12.4 (seed ${seed})`);
  }
});

test('when it can’t tell, nothing is found: another conversation, silence, or a file of one steady sound', async () => {
  for (const seed of [5, 8, 13, 21]) {
    const [me] = talk(150, seed);
    const [, stranger] = talk(150, seed + 100);
    const found = await lineUp(recording([{ voice: me }], { seconds: 140 }), recording([{ voice: stranger }], { seconds: 130, seed: 4 }));
    assert.strictEqual(found.how, null, `seed ${seed}: ${JSON.stringify(found)}`);
  }
  const [me] = talk(100, 1);
  const mine = recording([{ voice: me }], { seconds: 90 });
  assert.strictEqual((await lineUp(mine, recording([], { seconds: 80 }))).how, null, 'silence');
  const hum = Float32Array.from({ length: 80 * RATE }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 220 * i) / RATE));
  assert.strictEqual((await lineUp(mine, recording([{ voice: hum }], { seconds: 80 }))).how, null, 'a hum');
});
