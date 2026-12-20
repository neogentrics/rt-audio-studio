'use strict';
// Export, sample-rate change and the level checks.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project } = require('../src/core/project');
const { RecordSession } = require('../src/core/record-session');
const { TakeReader } = require('../src/core/take-reader');
const { exportWav, checkDestination } = require('../src/core/export');
const { Resampler } = require('../src/core/resample');
const { InputCheck, LevelTotal, measure } = require('../src/core/levels');
const meters = require('../src/core/meters');

const sine = (frames, hz, rate, amp = 0.5) => Float32Array.from({ length: frames }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));

function resample(input, from, to, piece = 4801) {
  const r = new Resampler({ from, to, channels: 1 });
  const out = [];
  for (let at = 0; at < input.length; at += piece) out.push(...r.process(input.subarray(at, at + piece)));
  out.push(...r.flush());
  return Float32Array.from(out);
}

test('48 kHz to 44.1 kHz and back keeps tones where they were, whatever the piece size', () => {
  for (const [from, to] of [[48000, 44100], [44100, 48000], [96000, 44100]]) {
    for (const hz of [100, 1000, 10000, 18000]) {
      const out = resample(sine(from, hz, from), from, to);
      assert.strictEqual(out.length, to);
      const want = sine(to, hz, to);
      let worst = 0;
      for (let i = 500; i < out.length - 500; i++) worst = Math.max(worst, Math.abs(out[i] - want[i]));
      assert.ok(worst < 0.001, `${from} to ${to}, ${hz} Hz: off by ${worst}`);
    }
  }
  const input = sine(20000, 1234, 48000);
  assert.deepStrictEqual(resample(input, 48000, 44100, 37), resample(input, 48000, 44100, 20000));
});

test('a tone too high for the new rate is removed, not folded back into the sound', () => {
  const out = resample(sine(96000, 30000, 96000), 96000, 44100);
  assert.ok(meters.peak([out.subarray(500, out.length - 500)]) < -70);
});

test('the check before a take: clipping, too quiet, fine, and not yet heard', () => {
  const heard = (amp, seconds) => {
    const check = new InputCheck(8000);
    let verdict = 'unchecked';
    for (let i = 0; i < seconds * 10; i++) verdict = check.add(measure(sine(800, 200, 8000, amp), 1));
    return verdict;
  };
  assert.strictEqual(heard(0.3, 0.5), 'unchecked');
  assert.strictEqual(heard(0.005, 3), 'quiet');
  assert.strictEqual(heard(0.0135, 3), 'ok', 'a laptop’s own microphone, peaking at -37.4 dB');
  assert.strictEqual(heard(0.0017, 3), 'quiet', 'an interface arriving at -55.4 dB');
  assert.strictEqual(heard(0.3, 3), 'ok');
  assert.strictEqual(heard(1, 3), 'clipping');
});

test('a running level matches the meters on the whole', () => {
  const sound = sine(50000, 300, 8000, 0.4);
  const total = new LevelTotal();
  for (let at = 0; at < sound.length; at += 777) total.add(sound.subarray(at, at + 777), 1);
  assert.ok(Math.abs(total.rmsDb - meters.rms([sound])) < 1e-6);
  assert.ok(Math.abs(total.peakDb - meters.peak([sound])) < 1e-6);
});

test('WAV export: right length and samples, never over a take, nothing left behind on a full disk', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-'));
  const disk = new Disk();
  const project = Project.create(disk, path.join(root, 'Show.rtaudio'));
  const session = new RecordSession({ project, sampleRate: 48000, channels: 2, partSeconds: 1 });
  const sound = sine(48000 * 3 * 2, 441, 96000);
  for (let at = 0; at < sound.length; at += 9600) session.add(sound.subarray(at, at + 9600));
  const take = session.finish().take;
  const reader = new TakeReader(disk, project.partPaths(take));

  const same = path.join(root, 'same.wav');
  await exportWav(disk, reader, same, { bits: 24 });
  const bytes = fs.readFileSync(same);
  assert.strictEqual(bytes.length, 44 + reader.frames * 6);
  assert.strictEqual(bytes.readUInt32LE(40), reader.frames * 6);
  for (const i of [0, 1, 12345, sound.length - 1]) assert.ok(Math.abs(bytes.readIntLE(44 + i * 3, 3) / 8388608 - sound[i]) < 2e-7);

  const lower = await exportWav(disk, reader, path.join(root, 'cd.wav'), { bits: 16, sampleRate: 44100 });
  assert.strictEqual(lower.frames, 44100 * 3);
  assert.strictEqual(fs.statSync(path.join(root, 'cd.wav')).size, 44 + 44100 * 3 * 4);

  assert.throws(() => checkDestination(project, project.partPaths(take)[0]), /can’t go/);
  assert.throws(() => checkDestination(project, path.join(project.dir, 'imported', 'a.wav')), /can’t go/);
  checkDestination(project, path.join(project.dir, 'exports', 'a.wav'));

  const failing = new Disk({ fs: { ...fs, writeSync: () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); } } });
  const target = path.join(root, 'keep.wav');
  fs.writeFileSync(target, 'the earlier export');
  await assert.rejects(exportWav(failing, reader, target));
  assert.strictEqual(fs.readFileSync(target, 'utf8'), 'the earlier export');
  assert.ok(!fs.existsSync(`${target}.part`));
  reader.close();
});
