'use strict';
// Edits sit on top of a recording: the take's files never change, and undo goes back to the very first sample, after
// the project has been closed and reopened.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project } = require('../src/core/project');
const { RecordSession } = require('../src/core/record-session');
const { TakeReader, buildPeaks } = require('../src/core/take-reader');
const { EditList, EditedReader, EditedPeaks, total, cuts } = require('../src/core/edits');
const { exportWav } = require('../src/core/export');

const RATE = 8000;
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'Book.rtaudio');

/** A take of `seconds`: noise, so anything moved or lost shows, or one steady level, where only an edit makes a step. */
function record(seconds, { partSeconds = 60, level = null } = {}) {
  const project = Project.create(new Disk(), tmp());
  const session = new RecordSession({ project, sampleRate: RATE, channels: 1, partSeconds });
  let seed = 7;
  for (let at = 0; at < seconds * 10; at++) {
    session.add(Float32Array.from({ length: RATE / 10 }, () => { seed = (seed * 48271) % 2147483647; return level ?? 0.2 + (seed / 2147483647) * 0.5; }));
  }
  const done = session.finish();
  done.cache?.close();
  return { project, take: done.take };
}

function openEdited(dir) {
  const project = Project.open(new Disk(), dir);
  const take = project.data.takes[0];
  const sources = new Map([[take.id, new TakeReader(project.disk, project.partPaths(take))]]);
  const frames = new Map([[take.id, sources.get(take.id).frames]]);
  const list = EditList.load(project.disk, project, take);
  const reader = new EditedReader({ state: list.state(frames), source: take.id, sources });
  return { project, take, sources, frames, list, reader };
}

const fingerprint = (dir) => fs.readdirSync(path.join(dir, 'takes')).sort().map((n) => `${n} ${crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'takes', n))).digest('hex')}`);
const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

test('200 edits on a long take: close, reopen, undo them all, and it matches the recording bit for bit', async () => {
  const { project, take } = record(12 * 60, { partSeconds: 30 });
  const dir = project.dir;
  const before = fingerprint(dir);
  assert.ok(before.length >= 20, 'a take of many parts');
  let edited = openEdited(dir);
  const original = edited.sources.get(take.id).read(0, edited.reader.frames);

  let seed = 99;
  const random = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  let made = 0;
  while (made < 200) {
    const length = total(edited.list.state(edited.frames).segments);
    const size = 1 + random(RATE * 3);
    const at = random(Math.max(1, length - size));
    const kind = ['delete', 'delete', 'move', 'trim', 'fade', 'joinFade'][random(6)];
    if (kind === 'delete') edited.list.add({ type: 'delete', at, length: size }, edited.frames);
    else if (kind === 'trim') edited.list.add({ type: 'trim', at: random(50), length: length - 60 }, edited.frames);
    else if (kind === 'fade') edited.list.add({ type: 'fade', ms: 1 + random(40) }, edited.frames);
    else if (kind === 'joinFade') {
      const all = cuts(edited.list.state(edited.frames).segments);
      if (!all.length) continue;
      edited.list.add({ type: 'joinFade', at: all[random(all.length)].at, ms: 1 + random(40) }, edited.frames);
    } else {
      if (made > 198) continue;
      const { slice } = require('../src/core/edits');
      const held = slice(edited.list.state(edited.frames).segments, at, at + size);
      edited.list.add({ type: 'delete', at, length: size }, edited.frames);
      edited.list.add({ type: 'insert', at: random(length - size), segments: held }, edited.frames);
      made++;
    }
    made++;
  }
  assert.strictEqual(edited.list.applied, 200);
  edited.reader.use(edited.list.state(edited.frames));
  const final = edited.reader.read(0, edited.reader.frames);
  assert.ok(edited.reader.frames < original.length);
  edited.reader.close();

  edited = openEdited(dir);
  assert.strictEqual(edited.list.applied, 200, 'the edits were kept');
  assert.ok(bytes(edited.reader.read(0, edited.reader.frames)).equals(bytes(final)), 'and give the same sound');
  edited.reader.close();

  edited = openEdited(dir);
  let undone = 0;
  while (edited.list.undo()) undone++;
  assert.strictEqual(undone, 200);
  edited.reader.use(edited.list.state(edited.frames));
  assert.ok(bytes(edited.reader.read(0, edited.reader.frames)).equals(bytes(original)), 'bit for bit');
  const out = path.join(dir, 'exports', 'undone.wav');
  await exportWav(new Disk(), edited.reader, out, { bits: 32 });
  assert.ok(fs.readFileSync(out).subarray(44).equals(bytes(original)), 'and so does the finished file');
  assert.deepStrictEqual(fingerprint(dir), before, 'the take’s files never changed');
  // Redo brings the edits back.
  while (edited.list.redo()) { /* all of them */ }
  edited.reader.use(edited.list.state(edited.frames));
  assert.ok(bytes(edited.reader.read(0, edited.reader.frames)).equals(bytes(final)));
  edited.reader.close();
});

test('every cut fades to nothing and back, so it can’t click', () => {
  const { project } = record(4, { level: 0.5 });
  const e = openEdited(project.dir);
  e.list.add({ type: 'delete', at: RATE, length: RATE }, e.frames);
  e.reader.use(e.list.state(e.frames));
  const sound = e.reader.read(0, e.reader.frames);
  assert.strictEqual(sound[RATE - 1], 0);
  assert.strictEqual(sound[RATE], 0);
  for (let i = RATE - 79; i < RATE + 79; i++) assert.ok(Math.abs(sound[i] - sound[i - 1]) < 0.03, `a step of ${Math.abs(sound[i] - sound[i - 1])} at ${i}`);
  assert.ok(sound[RATE - 81] === 0.5 && sound[RATE + 81] === 0.5, 'and nothing beyond the 10 ms is touched');
  // Reading in small pieces gives the same sound.
  const pieced = [];
  for (let at = 0; at < e.reader.frames; at += 37) pieced.push(...e.reader.read(at, 37));
  assert.deepStrictEqual(Float32Array.from(pieced), sound);
  // The length of one cut's fade, then of all of them.
  e.list.add({ type: 'joinFade', at: RATE, ms: 100 }, e.frames);
  e.reader.use(e.list.state(e.frames));
  assert.ok(e.reader.read(RATE - 400, 1)[0] < 0.49);
  e.list.add({ type: 'fade', ms: 1 }, e.frames);
  e.reader.use(e.list.state(e.frames));
  assert.strictEqual(e.reader.read(RATE - 400, 1)[0], 0.5);
  assert.throws(() => e.list.add({ type: 'fade', ms: 0 }, e.frames), /1 to 500/);
  assert.throws(() => e.list.add({ type: 'delete', at: 0, length: e.reader.frames }, e.frames), /whole take/);
  e.reader.close();
});

test('the edited waveform matches the edited take', async () => {
  const { project, take } = record(30);
  const e = openEdited(project.dir);
  const built = await buildPeaks(project.disk, e.sources.get(take.id), path.join(project.dir, 'cache', 'x.peaks'));
  const quiet = new EditedPeaks(e.reader, new Map([[take.id, built.peaks]]));
  assert.deepStrictEqual(quiet.view(0, e.reader.frames, 100), built.peaks.view(0, e.reader.frames, 100));
  e.list.add({ type: 'delete', at: 5 * RATE, length: 20 * RATE }, e.frames);
  e.reader.use(e.list.state(e.frames));
  const view = quiet.view(0, e.reader.frames, 100);
  const sound = e.reader.read(0, e.reader.frames);
  for (let c = 0; c < 100; c++) {
    const part = sound.subarray(Math.floor((c * sound.length) / 100), Math.floor(((c + 1) * sound.length) / 100));
    assert.ok(view[c * 2 + 1] >= Math.max(...part) - 1e-6, `column ${c} is never lower than the sound`);
  }
  built.cache.close();
  e.reader.close();
});

test('a change that can’t be saved doesn’t happen, and a damaged edit list is left alone', () => {
  const { project, take } = record(2);
  const e = openEdited(project.dir);
  e.list.add({ type: 'delete', at: 0, length: 100 }, e.frames);
  const full = new Disk({ fs: { ...fs, writeFileSync: () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); } } });
  e.list.disk = full;
  assert.throws(() => e.list.add({ type: 'delete', at: 0, length: 100 }, e.frames), /full/);
  assert.strictEqual(e.list.applied, 1);
  const file = EditList.fileFor(project, take);
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).applied, 1);
  fs.writeFileSync(file, 'not json');
  assert.throws(() => EditList.load(new Disk(), project, take), /can’t be read/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'not json');
  e.reader.close();
});
