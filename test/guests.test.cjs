'use strict';
// Guests (v1.10): a guest's own file on a recording, heard and exported with it, and never mixed into either file.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project } = require('../src/core/project');
const { TakeWriter } = require('../src/core/take-writer');
const { TakeReader } = require('../src/core/take-reader');
const guests = require('../src/core/guests');

const RATE = 8000;
function fresh(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-guests-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const disk = new Disk();
  return { disk, project: Project.create(disk, path.join(dir, 'p.rtaudio')) };
}
/** A take holding one value throughout. */
function takeOf(disk, project, value, seconds, extra = {}) {
  const take = project.addTake({ sampleRate: RATE, channels: 1, ...extra });
  const writer = new TakeWriter({ disk, dir: project.takesDir, name: take.base, sampleRate: RATE, channels: 1 });
  writer.write(new Float32Array(seconds * RATE).fill(value));
  project.finishTake(take, writer.close());
  return take;
}
const heardAt = (disk, project, take, seconds) => {
  const reader = guests.sourceReader(disk, project, take);
  try { return Math.round(reader.read(Math.round(seconds * RATE), 1)[0] * 100) / 100; } finally { reader.close(); }
};

test('a guest is heard with the recording, where and as loud as set, and neither file changes', (t) => {
  const { disk, project } = fresh(t);
  const own = takeOf(disk, project, 0.25, 4);
  const theirs = takeOf(disk, project, 0.5, 2, { source: 'guest', parent: own.id });
  const before = project.partPaths(own).map((f) => fs.readFileSync(f));
  assert.ok(guests.sourceReader(disk, project, own) instanceof TakeReader, 'alone, it is read as ever');
  guests.add(project, own, theirs, 'Sam');
  assert.strictEqual(theirs.name, 'Sam');
  assert.strictEqual(heardAt(disk, project, own, 1), 0.75);
  assert.strictEqual(heardAt(disk, project, own, 3), 0.25, 'theirs has ended');
  guests.set(project, own, theirs.id, { at: 2 * RATE });
  assert.strictEqual(heardAt(disk, project, own, 1), 0.25);
  assert.strictEqual(heardAt(disk, project, own, 3), 0.75);
  guests.set(project, own, theirs.id, { at: -1 * RATE, gainDb: -6.0206 });
  assert.strictEqual(heardAt(disk, project, own, 0.5), 0.5, 'half as loud, and started a second early');
  assert.strictEqual(heardAt(disk, project, own, 1.5), 0.25);
  guests.set(project, own, theirs.id, { at: 1e12, gainDb: 99 });
  assert.deepStrictEqual([own.guests[0].at, own.guests[0].gainDb], [own.frames - 1, 24], 'kept within what can be heard');
  const loud = guests.stamp(project, own);
  guests.set(project, own, theirs.id, { mute: true });
  assert.notStrictEqual(guests.stamp(project, own), loud);
  assert.strictEqual(guests.stamp(project, own), '', 'muted is as if nobody were there');
  assert.deepStrictEqual(project.partPaths(own).map((f) => fs.readFileSync(f)), before);
  assert.strictEqual(Project.open(disk, project.dir).take(own.id).guests[0].mute, true, 'kept in project.json');
});

test('a guest taken off can be put back as they were, and a sum past full scale stops there', (t) => {
  const { disk, project } = fresh(t);
  const own = takeOf(disk, project, 0.8, 2);
  const theirs = takeOf(disk, project, 0.8, 2, { source: 'guest', parent: own.id });
  guests.add(project, own, theirs, 'Sam');
  assert.strictEqual(heardAt(disk, project, own, 1), 1);
  guests.set(project, own, theirs.id, { at: RATE, gainDb: -3 });
  guests.remove(project, own, theirs.id);
  assert.ok(theirs.removed && !own.guests);
  assert.strictEqual(heardAt(disk, project, own, 1.5), 0.8);
  guests.restore(project, theirs);
  assert.deepStrictEqual([theirs.removed, own.guests[0].at, own.guests[0].gainDb], [undefined, RATE, -3]);
  assert.throws(() => guests.set(project, own, 'nobody', { mute: true }), /No such guest/);
  assert.throws(() => guests.set(project, own, theirs.id, { at: NaN }), /number of seconds/);
});

test('a guest whose clock ran differently is read at their speed', (t) => {
  const { disk, project } = fresh(t);
  const own = takeOf(disk, project, 0, 20);
  const theirs = project.addTake({ sampleRate: RATE, channels: 1, source: 'guest', parent: own.id });
  const writer = new TakeWriter({ disk, dir: project.takesDir, name: theirs.base, sampleRate: RATE, channels: 1 });
  writer.write(Float32Array.from({ length: 10 * RATE }, (_, i) => i / (20 * RATE)));     // a slow ramp: the value says which frame
  project.finishTake(theirs, writer.close());
  guests.add(project, own, theirs, 'Sam');
  guests.set(project, own, theirs.id, { rate: 1.0005, at: RATE });
  const reader = guests.sourceReader(disk, project, own);
  const x = reader.read(9 * RATE, 4);
  reader.close();
  assert.ok(Math.abs(x[0] * 20 * RATE - 8 * RATE * 1.0005) < 0.5, `frame ${x[0] * 20 * RATE}`);
  assert.ok(guests.stamp(project, own).includes('1.0005'));
  guests.set(project, own, theirs.id, { rate: 1 });
  assert.strictEqual(own.guests[0].rate, undefined);
});

test('a guest can be cleaned up and renamed without touching your sound', async (t) => {
  const { disk, project } = fresh(t);
  const own = takeOf(disk, project, 0, 8);
  const theirs = project.addTake({ sampleRate: RATE, channels: 1, source: 'guest', parent: own.id });
  const writer = new TakeWriter({ disk, dir: project.takesDir, name: theirs.base, sampleRate: RATE, channels: 1 });
  // Two seconds of their room alone (a 50 Hz hum and hiss), then a tone over it.
  let seed = 1;
  const hiss = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed / 2 ** 32 - 0.5) * 0.02; };
  writer.write(Float32Array.from({ length: 8 * RATE }, (_, i) => 0.05 * Math.sin((2 * Math.PI * 50 * i) / RATE) + hiss() + (i >= 2 * RATE ? 0.3 * Math.sin((2 * Math.PI * 440 * i) / RATE) : 0)));
  project.finishTake(theirs, writer.close());
  guests.add(project, own, theirs, 'Sam');
  const level = (from, seconds) => {
    const reader = guests.sourceReader(disk, project, own);
    const x = reader.read(Math.round(from * RATE), Math.round(seconds * RATE));
    reader.close();
    return Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
  };
  const [hissing, speaking] = [level(0.5, 1), level(4, 2)];
  const quiet = await require('../src/core/lineup').quietest(new TakeReader(disk, project.partPaths(theirs)), guests.ROOM_SECONDS);
  assert.ok(quiet <= 0.5 * RATE, `their room is where nothing is said: ${quiet}`);
  guests.set(project, own, theirs.id, { noise: quiet, hum: 50, name: '  The captain ' });
  assert.deepStrictEqual([own.guests[0].name, theirs.name, own.guests[0].clean], ['The captain', 'The captain', { noise: quiet, hum: 50 }]);
  assert.ok(level(0.5, 1) < hissing / 3, `the room is quieter: ${level(0.5, 1)} from ${hissing}`);
  assert.ok(level(4, 2) > speaking * 0.8, 'and the voice is still there');
  assert.ok(guests.stamp(project, own).includes('"hum":50'));
  guests.set(project, own, theirs.id, { noise: null, hum: 0, even: false, name: ' ' });
  assert.deepStrictEqual([own.guests[0].clean, own.guests[0].name], [undefined, 'The captain']);
  assert.ok(Math.abs(level(0.5, 1) - hissing) < 1e-6, 'off again, their sound is as it was');
});

test('a guest’s file is turned into the recording’s channels and sample rate', () => {
  const down = new guests.Converter({ from: { sampleRate: RATE, channels: 2 }, to: { sampleRate: RATE, channels: 1 } });
  assert.deepStrictEqual([...down.process(Float32Array.from([0.2, 0.6, -0.5, 0.5]))].map((v) => Math.round(v * 100) / 100), [0.4, 0]);
  assert.strictEqual(down.flush().length, 0);
  const up = new guests.Converter({ from: { sampleRate: 44100, channels: 1 }, to: { sampleRate: 48000, channels: 2 } });
  let made = 0;
  for (let i = 0; i < 10; i++) made += up.process(new Float32Array(4410).fill(0.5)).length;
  made += up.flush().length;
  assert.strictEqual(made, 48000 * 2, 'a second stays a second');
});
