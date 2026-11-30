'use strict';
// The effects, each on made-up sound with a known fault in it: what it takes out, and what it must leave alone. And the
// promises about the chain: removing every effect gives back the original, and the same take exports the same twice.
// None of this says how an effect sounds on a real voice.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project } = require('../src/core/project');
const { RecordSession } = require('../src/core/record-session');
const { TakeReader } = require('../src/core/take-reader');
const { EditList, EditedReader } = require('../src/core/edits');
const { ORDER, defaults, clean, chain, ProcessedReader } = require('../src/core/effects');
const { exportWav } = require('../src/core/export');
const meters = require('../src/core/meters');

const RATE = 48000;
const tone = (seconds, hz, amp, rate = RATE) => Float64Array.from({ length: Math.round(seconds * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));
const add = (...parts) => Float64Array.from(parts[0], (_, i) => parts.reduce((s, p) => s + (p[i] ?? 0), 0));
function noise(n, amp, seed = 5) {
  return Float64Array.from({ length: n }, () => { seed = (seed * 48271) % 2147483647; return amp * ((seed / 2147483647) * 2 - 1); });
}

/** One channel through some effects, fed in pieces of `piece` samples. */
function run(sound, effects, piece = sound.length, rate = RATE) {
  const c = chain(1, rate, clean(effects));
  const parts = [];
  for (let at = 0; at < sound.length; at += piece) parts.push(c.process([sound.slice(at, at + piece)])[0]);
  parts.push(c.flush()[0]);
  const out = new Float64Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const only = (name, settings = {}) => ({ [name]: { ...defaults(name), ...settings } });

/** The strength of one frequency in a stretch of sound, in dB, where a full-scale sine reads 0. */
function strength(sound, hz, start = RATE, end = sound.length - RATE / 2, rate = RATE) {
  const from = Math.round(start);
  const to = Math.round(end);
  let re = 0;
  let im = 0;
  let w = 0;
  for (let i = from; i < to; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - from)) / (to - from));
    re += sound[i] * hann * Math.cos((2 * Math.PI * hz * i) / rate);
    im += sound[i] * hann * Math.sin((2 * Math.PI * hz * i) / rate);
    w += hann;
  }
  return 20 * Math.log10((2 * Math.hypot(re, im)) / w + 1e-12);
}
const level = (sound, from, to) => meters.rms([sound.subarray(from, to)]);

test('whatever size the pieces, every effect and all of them give the same samples, as many as went in', () => {
  const sound = add(tone(1.5, 220, 0.3), noise(72000, 0.02), tone(1.5, 6500, 0.1));
  sound[30000] += 0.8;
  for (const effects of [...ORDER.map((n) => only(n)), Object.assign({}, ...ORDER.map((n) => only(n)))]) {
    const whole = run(sound, effects);
    assert.strictEqual(whole.length, sound.length, Object.keys(effects).join());
    for (const piece of [997, 4096]) assert.ok(Buffer.from(run(sound, effects, piece).buffer).equals(Buffer.from(whole.buffer)), `${Object.keys(effects).join()} in ${piece}s`);
    assert.strictEqual(run(sound.subarray(0, 7), effects).length, 7, 'and a stream shorter than the look-ahead');
  }
});

test('hum: 50 and 60 Hz and their harmonics go, and a voice’s tones stay', () => {
  for (const mains of [50, 60]) {
    const sound = add(tone(5, 1000, 0.2), tone(5, mains, 0.05), tone(5, mains * 2, 0.03), tone(5, mains * 5, 0.02), tone(5, 333, 0.1));
    const out = run(sound, only('hum', { mains }));
    for (const k of [1, 2, 5]) assert.ok(strength(sound, mains * k) - strength(out, mains * k) > 40, `${mains * k} Hz: down ${strength(sound, mains * k) - strength(out, mains * k)}`);
    for (const hz of [333, 1000]) assert.ok(Math.abs(strength(sound, hz) - strength(out, hz)) < 0.2, `${hz} Hz changed by ${strength(out, hz) - strength(sound, hz)}`);
  }
});

test('clicks: short spikes are rebuilt, and clean sound is left as it was', () => {
  const clean_ = add(tone(3, 220, 0.2), tone(3, 440, 0.1), tone(3, 1330, 0.05), noise(3 * RATE, 0.003));
  const clicked = clean_.slice();
  const places = [20000, 45321, 70000, 100007, 120500];
  for (const [i, at] of places.entries()) for (let k = 0; k < 6 + i * 6; k++) clicked[at + k] += (k % 2 ? -0.5 : 0.6) * (1 - k / 40);
  const out = run(clicked, only('clicks'));
  const error = (sound) => Math.sqrt(places.reduce((s, at) => s + Array.from({ length: 60 }, (_, k) => (sound[at - 10 + k] - clean_[at - 10 + k]) ** 2).reduce((a, b) => a + b, 0), 0));
  assert.ok(error(out) < error(clicked) / 15, `the fault is ${(20 * Math.log10(error(clicked) / error(out))).toFixed(1)} dB smaller`);
  const untouched = run(clean_, only('clicks'));
  assert.ok(untouched.every((v, i) => v === clean_[i]), 'nothing to repair, nothing changed');
});

test('plosives: a sudden low thump is turned down, and the voice and a steady low note aren’t', () => {
  const voice = add(tone(4, 400, 0.15), tone(4, 900, 0.08));
  const thumped = voice.slice();
  const at = 2 * RATE;
  for (let k = 0; k < RATE * 0.06; k++) thumped[at + k] += 0.7 * Math.sin((2 * Math.PI * 70 * k) / RATE) * Math.sin((Math.PI * k) / (RATE * 0.06));
  const out = run(thumped, only('plosives', { amountDb: 18 }));
  const low = (sound) => strength(sound, 70, at, at + RATE * 0.06);
  assert.ok(low(thumped) - low(out) > 8, `the thump is down ${(low(thumped) - low(out)).toFixed(1)} dB`);
  assert.ok(Math.abs(level(out, RATE / 2, at - 1000) - level(thumped, RATE / 2, at - 1000)) < 0.01, 'before it, untouched');
  assert.ok(Math.abs(level(out, 3 * RATE, 4 * RATE) - level(thumped, 3 * RATE, 4 * RATE)) < 0.01, 'after it, untouched');
  const bass = add(tone(4, 90, 0.2), tone(4, 400, 0.2));
  assert.ok(Math.abs(strength(run(bass, only('plosives')), 90, 2 * RATE, 4 * RATE) - strength(bass, 90, 2 * RATE, 4 * RATE)) < 0.5, 'a steady low note stays');
});

test('EQ: each band lifts or lowers its own part by what was asked', () => {
  const gain = (settings, hz) => strength(run(tone(3, hz, 0.1), only('eq', { highpass: false, ...settings })), hz) - strength(tone(3, hz, 0.1), hz);
  assert.ok(Math.abs(gain({ low: 6 }, 40) - 6) < 0.5 && Math.abs(gain({ low: 6 }, 3000)) < 0.1);
  assert.ok(Math.abs(gain({ mid: -8, midHz: 2500 }, 2500) + 8) < 0.1 && Math.abs(gain({ mid: -8, midHz: 2500 }, 100)) < 0.2);
  assert.ok(Math.abs(gain({ high: 4 }, 16000) - 4) < 0.5 && Math.abs(gain({ high: 4 }, 300)) < 0.1);
  assert.ok(gain({ highpass: true }, 30) < -14 && Math.abs(gain({ highpass: true }, 1000)) < 0.1);
});

test('compressor: above the threshold, four decibels in come out as one', () => {
  const settings = { thresholdDb: -24, ratio: 4, attackMs: 5, releaseMs: 200, makeupDb: 0 };
  const out = (db) => meters.peak([run(tone(3, 1000, 10 ** (db / 20)), only('compressor', settings)).subarray(RATE, 2 * RATE)]);
  assert.ok(Math.abs(out(-36) + 36) < 0.1, `quiet is left alone: ${out(-36)}`);
  assert.ok(Math.abs(out(-12) - (-24 + 12 / 4)) < 0.7, `-12 in gives ${out(-12)}`);
  assert.ok(Math.abs((out(-4) - out(-12)) - 2) < 0.3, 'eight more in is two more out');
});

test('de-esser: a sharp S is turned down, and the rest isn’t', () => {
  const voice = tone(3, 500, 0.15);
  const s = tone(3, 7500, 0.2).map((v, i) => (i > RATE && i < 2 * RATE ? v : 0));
  const out = run(add(voice, s), only('deesser', { thresholdDb: -30, amountDb: 9 }));
  const cut = strength(s, 7500, RATE + 4000, 2 * RATE - 4000) - strength(out, 7500, RATE + 4000, 2 * RATE - 4000);
  assert.ok(cut > 6, `the S is down ${cut.toFixed(1)} dB`);
  assert.ok(Math.abs(strength(out, 500, 2.2 * RATE, 3 * RATE) - strength(voice, 500, 2.2 * RATE, 3 * RATE)) < 0.05);
  assert.ok(Math.abs(strength(out, 500, RATE + 4000, 2 * RATE - 4000) - strength(voice, 500, RATE + 4000, 2 * RATE - 4000)) < 1);
});

test('limiter: peaks stay under the ceiling, between the samples too, and quiet sound is untouched', () => {
  for (const ceilingDb of [-1, -3, -6]) {
    // Loud, sharp-edged and bright: the hardest kind for peaks between samples.
    const loud = add(noise(3 * RATE, 0.5), tone(3, 11025, 0.6), tone(3, 200, 0.4)).map((v, i) => (Math.floor(i / 7000) % 2 ? v : v * 0.15));
    const out = run(loud, only('limiter', { ceilingDb }));
    const floats = Float32Array.from(out);
    assert.ok(meters.peak([floats]) <= ceilingDb, `sample peak ${meters.peak([floats])} for ${ceilingDb}`);
    assert.ok(meters.truePeak([floats]) <= ceilingDb + 0.1, `true peak ${meters.truePeak([floats])} for ${ceilingDb}`);
  }
  const quiet = tone(2, 997, 0.1);
  assert.ok(run(quiet, only('limiter')).every((v, i) => v === quiet[i]));
});

test('on a take: every effect removed gives the original bit for bit, and two exports are byte for byte the same', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-'));
  const project = Project.create(new Disk(), path.join(root, 'Book.rtaudio'));
  const session = new RecordSession({ project, sampleRate: RATE, channels: 2, partSeconds: 4 });
  const sound = Float32Array.from(add(tone(24, 150, 0.25), noise(24 * RATE, 0.1), tone(12, 8000, 0.2)));
  for (let at = 0; at < sound.length; at += 9600) session.add(sound.subarray(at, at + 9600));
  const take = session.finish().take;
  const open = () => {
    const sources = new Map([[take.id, new TakeReader(project.disk, project.partPaths(take))]]);
    const frames = new Map([[take.id, sources.get(take.id).frames]]);
    const list = EditList.load(project.disk, project, take);
    const edited = new EditedReader({ state: list.state(frames), source: take.id, sources });
    const processed = new ProcessedReader(edited, list.state(frames).effects);
    const apply = (op) => { edited.use(list.add(op, frames)); processed.use(list.state(frames).effects); };
    return { list, frames, edited, processed, apply };
  };
  const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  let e = open();
  const original = e.processed.read(0, e.processed.frames);
  assert.ok(bytes(original).equals(bytes(e.edited.read(0, e.edited.frames))));
  e.apply({ type: 'effects', effects: Object.assign({}, ...ORDER.map((n) => only(n))) });
  const cleaned = e.processed.read(0, e.processed.frames);
  assert.ok(!bytes(cleaned).equals(bytes(original)));
  e.processed.close();

  const exported = async (name) => {
    e = open();
    const file = path.join(root, name);
    await exportWav(new Disk(), e.processed, file, { bits: 24, sampleRate: 44100 });
    e.processed.close();
    return fs.readFileSync(file);
  };
  assert.ok((await exported('one.wav')).equals(await exported('two.wav')), 'byte for byte');

  e = open();
  assert.deepStrictEqual(Object.keys(e.list.state(e.frames).effects), ORDER, 'the settings were kept');
  // Played from the middle, after settling, it's all but the same as played through.
  const middle = e.processed.read(15 * RATE, RATE);
  let worst = 0;
  for (let i = 0; i < middle.length; i++) worst = Math.max(worst, Math.abs(middle[i] - cleaned[15 * RATE * 2 + i]));
  assert.ok(worst < 0.02, `from the middle it differs by ${worst} at most`);
  e.apply({ type: 'effects', effects: {} });
  assert.ok(bytes(e.processed.read(0, e.processed.frames)).equals(bytes(original)), 'every effect removed');
  e.list.undo();
  e.edited.use(e.list.state(e.frames));
  e.processed.use(e.list.state(e.frames).effects);
  assert.ok(bytes(e.processed.read(0, e.processed.frames)).equals(bytes(cleaned)), 'and undo brings them back');
  e.processed.close();
});

test('effect settings are kept in range, in the order they run', () => {
  const c = clean({ limiter: { ceilingDb: 5 }, hum: { mains: 55, harmonics: 99 }, made_up: {}, eq: false });
  assert.deepStrictEqual(c, { hum: { mains: 50, harmonics: 16 }, limiter: { ceilingDb: 0 } });
  assert.deepStrictEqual(ORDER, ['hum', 'clicks', 'plosives', 'eq', 'compressor', 'deesser', 'limiter']);
});
