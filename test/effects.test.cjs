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
const { ORDER, defaults, clean, chain, solveGain, readings, sidesOf, ProcessedReader } = require('../src/core/effects');
const dsp = require('../src/core/dsp');
const { exportWav } = require('../src/core/export');
const meters = require('../src/core/meters');
const denoise = require('../src/core/denoise');

// Smart noise removal is a download, so for the tests the file is put where the download would put it.
const engineFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-engine-'));
denoise.setFolder(engineFolder);
fs.copyFileSync(path.join(__dirname, 'fixtures', 'rnnoise-0.4.2.wasm'), path.join(engineFolder, denoise.ENGINE.file));
process.on('exit', () => fs.rmSync(engineFolder, { recursive: true, force: true }));

const RATE = 48000;
const tone = (seconds, hz, amp, rate = RATE) => Float64Array.from({ length: Math.round(seconds * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));
const add = (...parts) => Float64Array.from(parts[0], (_, i) => parts.reduce((s, p) => s + (p[i] ?? 0), 0));
function noise(n, amp, seed = 5) {
  return Float64Array.from({ length: n }, () => { seed = (seed * 48271) % 2147483647; return amp * ((seed / 2147483647) * 2 - 1); });
}

/** A quiet room: even noise. */
const roomNoise = (seconds, seed = 77) => noise(Math.round(seconds * RATE), 0.01, seed);
const ROOM_PROFILE = dsp.learnNoise([roomNoise(5)], RATE);

/** One channel through some effects, fed in pieces of `piece` samples. */
function run(sound, effects, piece = sound.length, rate = RATE, context = { profile: ROOM_PROFILE, gainDb: 3 }) {
  const c = chain(1, rate, clean(effects), context);
  const parts = [];
  for (let at = 0; at < sound.length; at += piece) parts.push(c.process([sound.slice(at, at + piece)])[0]);
  parts.push(c.flush()[0]);
  const out = new Float64Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const only = (name, settings = {}) => ({ [name]: { ...defaults(name), ...(name === 'noise' ? { src: 'room' } : {}), ...settings } });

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
  const quiet = new RecordSession({ project, sampleRate: RATE, channels: 2, source: 'roomtone' });
  quiet.add(Float32Array.from(roomNoise(4)));
  const room = quiet.finish().take;
  const all = () => ({ ...Object.assign({}, ...ORDER.map((n) => only(n))), noise: { amountDb: 12, src: room.id } });
  const open = () => {
    const sources = new Map([take, room].map((one) => [one.id, new TakeReader(project.disk, project.partPaths(one))]));
    const frames = new Map([...sources].map(([id, r]) => [id, r.frames]));
    const list = EditList.load(project.disk, project, take);
    const edited = new EditedReader({ state: list.state(frames), source: take.id, sources });
    const processed = new ProcessedReader(edited, list.state(frames).effects, -2);
    const apply = (op) => { edited.use(list.add(op, frames)); processed.use(list.state(frames).effects, -2); };
    return { list, frames, edited, processed, apply };
  };
  const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  let e = open();
  const original = e.processed.read(0, e.processed.frames);
  assert.ok(bytes(original).equals(bytes(e.edited.read(0, e.edited.frames))));
  e.apply({ type: 'effects', effects: all() });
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
  e.processed.use(e.list.state(e.frames).effects, -2);
  assert.ok(bytes(e.processed.read(0, e.processed.frames)).equals(bytes(cleaned)), 'and undo brings them back');
  e.processed.close();
});

test('effect settings are kept in range, in the order they run', () => {
  const c = clean({ limiter: { ceilingDb: 5 }, hum: { mains: 55, harmonics: 99 }, made_up: {}, eq: false });
  assert.deepStrictEqual(c, { hum: { mains: 50, harmonics: 16 }, limiter: { ceilingDb: 0 } });
  assert.deepStrictEqual(clean({ noise: { amountDb: 9 } }), {}, 'noise reduction without a room it learned from is dropped');
  assert.deepStrictEqual(ORDER, ['hum', 'clicks', 'plosives', 'noise', 'denoise', 'eq', 'compressor', 'deesser', 'loudness', 'limiter']);
});

test('the meters that read a piece at a time match the ones that read the whole', () => {
  for (const rate of [48000, 44100]) {
    const left = Float32Array.from(add(tone(6, 997, 0.2, rate), noise(6 * rate, 0.05))).map((v, i) => (i > 2 * rate && i < 3 * rate ? v * 0.02 : v));
    const right = Float32Array.from(tone(6, 150, 0.1, rate));
    const running = new meters.Running(2, rate);
    for (let at = 0; at < left.length; at += 1013) running.add([left.subarray(at, at + 1013), right.subarray(at, at + 1013)]);
    const sides = [left, right];
    for (const [name, a, b] of [['peak', running.peak, meters.peak(sides)], ['RMS', running.rms, meters.rms(sides)], ['loudness', running.loudness, meters.loudness(sides, rate)], ['noise floor', running.noiseFloor, meters.noiseFloor(sides, rate)]]) {
      assert.ok(Math.abs(a - b) < 0.001, `${name} at ${rate}: ${a} and ${b}`);
    }
  }
});

test('the Fourier transform comes back to where it started', () => {
  const run_ = dsp.fourier(1024);
  const re = noise(1024, 1);
  const im = new Float64Array(1024);
  const was = re.slice();
  run_(re, im);
  run_(re, im, true);
  assert.ok(re.every((v, i) => Math.abs(v - was[i]) < 1e-12));
});

test('noise reduction: the room is turned down by about what was asked, and what’s well above it stays', () => {
  // Two seconds of room alone, then "speech": tones that come and go, over the same room.
  const speech = add(tone(6, 440, 0.2), tone(6, 1200, 0.08), tone(6, 3100, 0.03)).map((v, i) => (i < 2 * RATE ? 0 : v * (Math.floor(i / (RATE / 3)) % 3 ? 1 : 0.02)));
  const sound = add(speech, roomNoise(6, 1234));
  for (const amountDb of [6, 12, 18]) {
    const out = run(sound, only('noise', { amountDb }));
    const down = level(sound, RATE / 2, 2 * RATE - 4000) - level(out, RATE / 2, 2 * RATE - 4000);
    assert.ok(down > amountDb - 2 && down <= amountDb + 0.5, `${amountDb} asked, the room went down ${down.toFixed(1)} dB`);
    for (const hz of [440, 1200, 3100]) {
      const change = strength(out, hz, 3 * RATE, 5 * RATE) - strength(speech, hz, 3 * RATE, 5 * RATE);
      assert.ok(Math.abs(change) < 0.7, `${hz} Hz changed by ${change.toFixed(2)} dB`);
    }
  }
  assert.throws(() => dsp.learnNoise([new Float64Array(100)], RATE), /too short/);
});

test('loudness: the take is brought to the level asked for, with its peaks under the limit', async () => {
  // Like speech: bursts that differ a lot in level, with pauses, and sharp peaks for the limiter to hold.
  const sound = Float32Array.from(add(tone(40, 180, 0.12), tone(40, 740, 0.07), noise(40 * RATE, 0.03)),
    (v, i) => v * [1, 0.35, 0.02, 1.6, 0.6][Math.floor(i / (RATE * 1.3)) % 5] * (i % 9601 < 40 ? 3 : 1));
  const reader = { frames: sound.length, channels: 1, sampleRate: RATE, sources: new Map(), read: (at, n) => sound.slice(at, at + n), close() {} };
  for (const [measure, target, ceilingDb] of [['lufs', -19, -3], ['lufs', -16, -1], ['rms', -20, -3], ['lufs', -30, -3]]) {
    const effects = clean({ loudness: { measure, target, ceilingDb } });
    const { gainDb } = await solveGain(reader, effects);
    const out = new ProcessedReader(reader, effects, gainDb);
    const r = await readings(out);
    const got = measure === 'rms' ? r.rmsDb : r.lufs;
    assert.ok(Math.abs(got - target) < 0.2, `${measure} ${target}: got ${got.toFixed(2)} with ${gainDb.toFixed(2)} dB of gain`);
    assert.ok(r.peakDb <= ceilingDb, `peak ${r.peakDb} over ${ceilingDb}`);
    const whole = out.read(0, out.frames);
    assert.ok(meters.truePeak([whole]) <= ceilingDb + 0.1);
    assert.strictEqual((await solveGain(reader, effects)).gainDb, gainDb, 'the same every time');
  }
  // A target the peaks leave no room for is said to be out of reach, and the take still stays under the limit.
  const spiky = Float32Array.from({ length: 10 * RATE }, (_, i) => (i % 4800 < 48 ? 0.9 : 0.002) * Math.sin(i / 3));
  const hard = clean({ loudness: { measure: 'lufs', target: -9, ceilingDb: -12 } });
  const source = { ...reader, frames: spiky.length, read: (at, n) => spiky.slice(at, at + n) };
  const result = await solveGain(source, hard);
  assert.strictEqual(result.missed, true);
  assert.ok((await readings(new ProcessedReader(source, hard, result.gainDb))).peakDb <= -12);
  assert.strictEqual((await solveGain(reader, clean({ loudness: {} }))).missed, false);
  assert.strictEqual((await solveGain({ ...reader, read: (at, n) => new Float32Array(Math.min(n, sound.length - at)) }, clean({ loudness: {} }))).gainDb, 0, 'silence is left alone');
});
