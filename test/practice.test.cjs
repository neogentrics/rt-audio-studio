'use strict';
// The tutorial's practice book: made-up sound with a burst to cut out and a hum to remove, made the same every time,
// and made new each time the tutorial starts, but only ever from its own folder.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project } = require('../src/core/project');
const { TakeReader } = require('../src/core/take-reader');
const practice = require('../src/core/practice');
const { chain, clean } = require('../src/core/effects');

const disk = new Disk();
const fresh = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-practice-')), practice.FOLDER);
function read(project, take) {
  const r = new TakeReader(disk, project.partPaths(take));
  const all = r.read(0, r.frames);
  r.close();
  return all;
}
const rms = (sound, from, to) => Math.sqrt(sound.slice(Math.round(from * practice.RATE), Math.round(to * practice.RATE)).reduce((s, v) => s + v * v, 0) / ((to - from) * practice.RATE));
/** How much of one pure frequency a stretch holds, as the size of that sine wave. */
function strength(sound, hz, from, to) {
  let c = 0;
  let s = 0;
  const a = Math.round(from * practice.RATE);
  const b = Math.round(to * practice.RATE);
  for (let i = a; i < b; i++) { c += sound[i] * Math.cos((2 * Math.PI * hz * i) / practice.RATE); s += sound[i] * Math.sin((2 * Math.PI * hz * i) / practice.RATE); }
  return (2 * Math.hypot(c, s)) / (b - a);
}

test('three takes of made-up sound, with a burst in the first and a hum in all of them', () => {
  const dir = fresh();
  const project = practice.build(disk, dir);
  assert.strictEqual(project.data.name, 'Practice');
  assert.deepStrictEqual(project.data.takes.map((t) => t.frames / practice.RATE), [20, 8, 8, 6]);
  assert.ok(practice.isCurrent(project));
  assert.strictEqual(project.data.takes[3].source, 'roomtone');
  assert.strictEqual(project.data.roomTone, project.data.takes[3].id, 'a room tone, so finished files can be padded');
  const one = read(project, project.data.takes[0]);
  const burst = rms(one, practice.BURST.at, practice.BURST.at + practice.BURST.seconds);
  assert.ok(burst > 1.5 * rms(one, 14, 19), `the burst is loud: ${burst.toFixed(3)} against ${rms(one, 14, 19).toFixed(3)}`);
  for (const take of project.data.takes.slice(0, 3)) assert.ok(Math.abs(strength(read(project, take), practice.HUM_HZ, 0, 6) - 0.02) < 0.002, 'the hum is there');
  // The same for everyone, every time.
  const again = practice.build(disk, fresh());
  assert.ok(Buffer.from(read(again, again.data.takes[0]).buffer).equals(Buffer.from(one.buffer)));
});

test('the hum remover takes the practice hum away, so the tutorial’s clean-up step does something', () => {
  const project = practice.build(disk, fresh());
  const sound = read(project, project.data.takes[1]);
  const c = chain(1, practice.RATE, clean({ hum: { mains: 50, harmonics: 8 } }), { profile: null, gainDb: 0 });
  const out = Float64Array.from([...c.process([Float64Array.from(sound)])[0], ...c.flush()[0]]);
  assert.ok(strength(out, 50, 2, 6) < strength(sound, 50, 2, 6) / 30, `${strength(sound, 50, 2, 6)} down to ${strength(out, 50, 2, 6)}`);
});

test('a practice book that is there is carried on with, or made new, and nothing else is ever removed', () => {
  const dir = fresh();
  const first = practice.build(disk, dir);
  first.data.name = 'Practice';
  assert.strictEqual(practice.open(disk, dir).data.takes.length, 4);
  const before = fs.readdirSync(path.join(dir, 'takes')).sort();
  practice.build(disk, dir);
  assert.strictEqual(fs.readdirSync(path.join(dir, 'takes')).length, before.length, 'new, not added to');
  // One from an older version, with a single take, is not the current one.
  const old = fresh();
  const p = Project.create(disk, old, { name: 'Practice' });
  p.addTake({ sampleRate: 48000, channels: 1, source: 'recorded' });
  assert.strictEqual(practice.open(disk, old), null);
  practice.build(disk, old);
  assert.ok(practice.open(disk, old));
  // A folder that is something else is left as it is.
  const mine = fresh();
  Project.create(disk, mine, { name: 'My book' });
  fs.writeFileSync(path.join(mine, 'notes.txt'), 'keep me');
  assert.throws(() => practice.build(disk, mine), /left alone/);
  assert.ok(fs.existsSync(path.join(mine, 'notes.txt')));
  const elsewhere = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-practice-')), 'Other.rtaudio');
  Project.create(disk, elsewhere, { name: 'Practice' });
  assert.throws(() => practice.build(disk, elsewhere), /left alone/);
  assert.ok(fs.existsSync(path.join(elsewhere, 'project.json')));
});
