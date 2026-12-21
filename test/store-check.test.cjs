'use strict';
// The store check: what's measured from a file's sound and bytes, and how ACX's rules are applied to it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const meters = require('../src/core/meters');
const { exportName } = require('../src/core/file-names');
const { ACX, FileMeasure, mp3Info, judgeFile, judgeBook } = require('../src/core/store-check');

const RATE = 44100;
/** Seconds of a 440 Hz tone at a peak in dBFS. */
const tone = (seconds, peakDb) => Float32Array.from({ length: Math.round(RATE * seconds) }, (_, i) => 10 ** (peakDb / 20) * Math.sin((2 * Math.PI * 440 * i) / RATE));
const join = (...parts) => { const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const measure = (samples, channels = 1, piece = 1000) => {
  const m = new FileMeasure(RATE, channels);
  for (let at = 0; at < samples.length; at += piece * channels) m.add(samples.subarray(at, at + piece * channels));
  return m.result();
};
const close = (a, b, tolerance = 0.05) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);

test('levels taken piece by piece agree with the meters over the whole file', () => {
  const sound = join(tone(1.5, -70), tone(3, -16), tone(2, -70));
  const got = measure(sound);
  close(got.rmsDb, meters.rms([sound]), 1e-6);
  close(got.peakDb, meters.peak([sound]), 1e-6);
  close(got.floorDb, meters.noiseFloor([sound], RATE), 0.01);
  close(got.seconds, 6.5, 1e-6);
  assert.ok(got.floorAt < 1.5 || got.floorAt >= 4.5, 'the quietest half second is in the room tone');
  assert.ok(got.peakAt >= 1.5 && got.peakAt < 4.5);
});

test('room tone at each end, and the longest quiet stretch between, with where it starts', () => {
  const got = measure(join(tone(1.5, -70), tone(2, -16), tone(6, -70), tone(2, -16), tone(0.5, -16), tone(2.55, -70)));
  close(got.head, 1.5, 0.101);
  close(got.tail, 2.55, 0.101);
  close(got.longest.seconds, 6, 0.101);
  close(got.longest.at, 3.5, 0.101);
  assert.strictEqual(got.silent, false);
  assert.strictEqual(measure(tone(2, -80)).silent, true);
});

test('stereo is measured across both channels', () => {
  const left = tone(1, -6);
  const both = Float32Array.from({ length: left.length * 2 }, (_, i) => (i % 2 ? 0 : left[i / 2]));
  close(measure(both, 2).rmsDb, meters.rms([left, new Float32Array(left.length)]), 1e-6);
});

/** MPEG-1 layer III frames by their headers alone: bit rate index 11 is 192 kbps, 9 is 128. */
const frames = (count, { index = 11, mono = true, marker = '' } = {}) => {
  const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][index];
  return Buffer.concat(Array.from({ length: count }, (_, i) => {
    const frame = Buffer.alloc(Math.floor((144000 * kbps) / 44100));
    frame.writeUInt32BE((0xfffb0000 | (index << 12) | (mono ? 0xc0 : 0)) >>> 0, 0);
    if (i === 0 && marker) frame.write(marker, 21, 'latin1');
    return frame;
  }));
};

test('an MP3’s bit rate, sample rate and channels come from its frames', () => {
  assert.deepStrictEqual(mp3Info(frames(50)), { rates: [192], sampleRate: 44100, channels: 1, constant: true });
  assert.strictEqual(mp3Info(frames(50, { mono: false })).channels, 2);
  assert.strictEqual(mp3Info(Buffer.concat([frames(20), frames(20, { index: 9 })])).constant, false);
  assert.strictEqual(mp3Info(Buffer.concat([frames(1, { marker: 'Xing' }), frames(20)])).constant, false, 'a varying file says so in its first frame');
  assert.strictEqual(mp3Info(Buffer.concat([frames(1, { marker: 'Info', index: 9 }), frames(20)])).constant, true, 'the note in front is not sound');
  const id3 = Buffer.concat([Buffer.from([73, 68, 51, 4, 0, 0, 0, 0, 1, 0]), Buffer.alloc(128)]);
  assert.deepStrictEqual(mp3Info(Buffer.concat([id3, frames(10), Buffer.from('TAG'.padEnd(128, ' '))])).rates, [192]);
  assert.strictEqual(mp3Info(Buffer.from('RIFF....WAVE and then nothing like a frame')), null);
  assert.strictEqual(mp3Info(Buffer.alloc(100000, 7)), null);
});

const info = { rates: [192], sampleRate: 44100, channels: 1, constant: true };
const sound = { seconds: 600, rmsDb: -20, peakDb: -4, peakAt: 1, floorDb: -65, floorAt: 2, head: 1, tail: 5, silent: false, longest: { at: 9, seconds: 5 } };
const failed = (file) => judgeFile(file).filter((f) => !f.ok).map((f) => f.rule);

test('a file on every limit meets ACX, and one past each does not', () => {
  assert.deepStrictEqual(failed({ name: '01 Chapter 1.mp3', info, sound }), []);
  for (const [change, rule] of [
    [{ rmsDb: -23.01 }, 'rms'], [{ rmsDb: -17.99 }, 'rms'], [{ peakDb: -2.99 }, 'peak'], [{ floorDb: -59.9 }, 'floor'],
    [{ seconds: 7201 }, 'length'], [{ head: 0.9 }, 'head'], [{ tail: 5.1 }, 'tail'], [{ longest: { at: 9, seconds: 5.1 } }, 'quiet'],
  ]) assert.deepStrictEqual(failed({ name: 'a.mp3', info, sound: { ...sound, ...change } }), [rule], rule);
  assert.deepStrictEqual(failed({ name: 'a.mp3', info: { ...info, rates: [128] }, sound }), ['bitRate']);
  assert.deepStrictEqual(failed({ name: 'a.mp3', info: { ...info, constant: false }, sound }), ['bitRate']);
  assert.deepStrictEqual(failed({ name: 'a.mp3', info: { ...info, sampleRate: 48000 }, sound }), ['sampleRate']);
  assert.deepStrictEqual(failed({ name: '01 El río.mp3', info, sound }), ['name']);
  assert.deepStrictEqual(failed({ name: 'a.wav', info: null, sound: null }), ['notMp3']);
  assert.deepStrictEqual(failed({ name: 'a.mp3', info: null, sound: null }), ['unreadable']);
  assert.deepStrictEqual(failed({ name: 'a.mp3', info, sound: { ...sound, silent: true } }), ['silent']);
});

test('the retail sample is five minutes or less, and its ends are not judged', () => {
  assert.deepStrictEqual(failed({ name: 'Retail sample.mp3', sample: true, info, sound: { ...sound, seconds: 300, head: 0, tail: 0 } }), []);
  assert.deepStrictEqual(failed({ name: 'Retail sample.mp3', sample: true, info, sound: { ...sound, seconds: 301 } }), ['length']);
});

test('across a folder: channels that differ, and credits or a sample not found by name', () => {
  const names = { opening: ['Opening credits', 'Vorspann'], closing: ['Closing credits'], sample: ['Retail sample'] };
  const file = (name, channels = 1) => ({ name, info: { ...info, channels }, sound });
  const report = judgeBook([file('01 Vorspann.mp3'), file('02 One.mp3'), file('03 Two.mp3', 2)], names);
  assert.deepStrictEqual(report.missing, ['closing', 'sample']);
  assert.deepStrictEqual(report.files.map((f) => f.ok), [true, true, false]);
  assert.deepStrictEqual(report.files[2].findings.at(-1), { rule: 'channels', ok: false, value: 2 });
  assert.deepStrictEqual(judgeBook([file('01 Opening credits.mp3'), file('02 Closing credits.mp3'), file('Retail sample.mp3')], names).missing, []);
});

test('the credits and the sample are still found by name once the export has folded the accents', () => {
  const words = require('../src/core/words').load(new (require('../src/core/disk').Disk)()).book;
  const info = { constant: true, rates: [192], sampleRate: 44100, channels: 1 };
  const file = (name) => ({ name, info, sound });
  [1, 2, 3].forEach((i) => {
    const names = { opening: [words.opening[i]], closing: [words.closing[i]], sample: [words.sample[i]] };
    const report = judgeBook([file(`01 ${exportName(words.opening[i], 'x')}.mp3`), file(`09 ${exportName(words.closing[i], 'x')}.mp3`), file(`${exportName(words.sample[i], 'x')}.mp3`)], names);
    assert.deepStrictEqual(report.missing, [], `language ${i}`);
    assert.ok(report.files.every((f) => f.findings.find((x) => x.rule === 'name').ok), 'and their names pass');
  });
  // Files made by an earlier version, with the accents, are still found.
  const old = { opening: ['Créditos iniciales'], closing: ['Créditos finales'], sample: ['Muestra'] };
  assert.deepStrictEqual(judgeBook([file('01 Créditos iniciales.mp3'), file('02 Creditos finales.mp3')], old).missing, ['sample']);
  assert.strictEqual(judgeBook([file('01 Créditos iniciales.mp3')], old).files[0].findings.find((x) => x.rule === 'name').ok, false, 'an accent in a name is still flagged');
  assert.strictEqual(judgeBook([file('00_Opening Credits.mp3'), file('02_Chapter-01.mp3')], old).files.every((f) => f.findings.find((x) => x.rule === 'name').ok), true, 'ACX’s own example names pass');
});

test('the figures are the ones written down, with the page and the day they were read', () => {
  const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'design', 'store-rules-read-2026-12-09.md'), 'utf8');
  assert.ok(doc.includes(ACX.url));
  assert.match(doc, /9 December 2026/);
  assert.match(doc, /20 December 2026/);
  assert.ok(doc.includes(ACX.blog));
  assert.strictEqual(ACX.read, '2026-12-20');
  assert.deepStrictEqual([ACX.rmsDb, ACX.peakDb, ACX.floorDb, ACX.roomSeconds, ACX.kbps, ACX.sampleRate, ACX.minutes, ACX.sampleMinutes], [[-23, -18], -3, -60, [1, 5], 192, 44100, 120, 5]);
});
