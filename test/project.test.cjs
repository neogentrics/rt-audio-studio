'use strict';
// Projects and takes: ordinary folders, nothing written over, and nothing lost to a kill or a full disk.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Disk } = require('../src/core/disk');
const { Project, syncedFolder, recordStyle, purposeOf, PURPOSES } = require('../src/core/project');
const { RecordSession } = require('../src/core/record-session');
const { TakeReader, buildPeaks } = require('../src/core/take-reader');

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'Book.rtaudio');
const RATE = 8000;
/** Sound where every sample says where it is, so anything lost, doubled or moved shows. */
const ramp = (from, count) => Float32Array.from({ length: count }, (_, i) => ((from + i) % 30000) / 40000);
function record(session, seconds) {
  for (let at = 0; at < seconds * RATE; at += RATE / 10) session.add(ramp(session.frames, RATE / 10));
}
function readAll(project, take) {
  const r = new TakeReader(project.disk, project.partPaths(take));
  const all = r.read(0, r.frames);
  r.close();
  return all;
}
const same = (a, b) => assert.ok(Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength)), 'the sound differs');

test('a project is a folder, and every take is named, dated and kept apart', () => {
  const dir = tmp();
  const project = Project.create(new Disk(), dir);
  const at = new Date(2026, 10, 27, 14, 5, 12);
  const ids = [];
  for (let n = 0; n < 2; n++) {
    const s = new RecordSession({ project, sampleRate: RATE, channels: 1, now: () => at.getTime() });
    record(s, 1);
    ids.push(s.finish().take.id);
  }
  assert.deepStrictEqual(ids, ['2026-11-27_14-05-12_Take-1', '2026-11-27_14-05-12_Take-2']);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'takes')).sort(), ids.map((i) => `${i}-001.wav`));
  const again = Project.open(new Disk(), dir);
  assert.deepStrictEqual(again.data.takes.map((t) => [t.name, t.frames, t.state]), [['Take 1', RATE, 'done'], ['Take 2', RATE, 'done']]);
  assert.strictEqual(again.recovered.length, 0);
  assert.throws(() => Project.create(new Disk(), dir), /already has things/);
});

test('a take name that’s already on disk is passed over, never written over', () => {
  const dir = tmp();
  const project = Project.create(new Disk(), dir);
  const at = new Date(2026, 0, 2, 3, 4, 5);
  const taken = path.join(dir, 'takes', '2026-01-02_03-04-05_Take-1-001.wav');
  fs.writeFileSync(taken, 'someone else’s file');
  const s = new RecordSession({ project, sampleRate: RATE, channels: 1, now: () => at.getTime() });
  record(s, 1);
  assert.strictEqual(s.finish().take.name, 'Take 2');
  assert.strictEqual(fs.readFileSync(taken, 'utf8'), 'someone else’s file');
});

test('the app force-closed during a long recording reopens with everything but the last second', async () => {
  const dir = tmp();
  const child = spawn(process.execPath, [path.join(__dirname, 'fixtures', 'session-forever.cjs'), dir]);
  let given = 0;
  await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.stdout.on('data', (d) => {
      given = Number(String(d).trim().split('\n').pop());
      if (given >= 48000 * 7) child.kill('SIGKILL');
    });
    child.on('close', resolve);
  });
  const project = Project.open(new Disk(), dir);
  assert.strictEqual(project.recovered.length, 1);
  const take = project.recovered[0];
  assert.ok(take.interrupted);
  assert.ok(take.parts.length >= 3, 'the kill came after several joins');
  assert.ok(take.frames >= given - 48000, `kept ${take.frames} of ${given}`);
  const sound = readAll(project, take);
  same(sound, Float32Array.from({ length: take.frames }, (_, i) => (i % 1000) / 2000));
  assert.strictEqual(Project.open(new Disk(), dir).recovered.length, 0, 'recovered once, and listed from then on');
});

/** A disk with `budget` bytes left: new bytes fail with ENOSPC, and rewriting bytes already there still works. */
function smallDisk(budget) {
  const lengths = new Map();
  const state = { left: budget };
  const full = () => Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
  const fake = { ...fs, promises: fs.promises };
  fake.writeSync = (fd, buf, offset, length, position) => {
    const had = lengths.get(fd) ?? fs.fstatSync(fd).size;
    const grows = Math.max(0, position + length - had);
    if (grows > state.left) throw full();
    state.left -= grows;
    lengths.set(fd, had + grows);
    return fs.writeSync(fd, buf, offset, length, position);
  };
  fake.writeFileSync = (target, data, ...rest) => {
    if (data.length > state.left) throw full();
    state.left -= data.length;
    return fs.writeFileSync(target, data, ...rest);
  };
  fake.openSync = (...args) => { const fd = fs.openSync(...args); lengths.delete(fd); return fd; };
  fake.statfsSync = () => ({ bavail: 1e12, bsize: 1 });   // the system doesn't see it coming
  return new Disk({ fs: fake });
}

test('a full disk stops the take, and loses nothing that was written', () => {
  const dir = tmp();
  const good = Project.create(new Disk(), dir);
  const first = new RecordSession({ project: good, sampleRate: RATE, channels: 1 });
  record(first, 2);
  const earlier = first.finish().take;

  // Room for about five seconds, and none left for project.json afterwards.
  const project = Project.open(smallDisk(5 * RATE * 4 + 3000), dir);
  const session = new RecordSession({ project, sampleRate: RATE, channels: 1, partSeconds: 2 });
  let status;
  for (let i = 0; i < 200 && !status?.stopped; i++) status = session.add(ramp(session.frames, RATE / 10));
  assert.strictEqual(status.stopped.reason, 'disk-full');
  const done = session.finish();
  assert.ok(done.frames >= 4 * RATE, `kept ${done.frames}`);
  same(readAll(project, done.take), ramp(0, done.frames));

  const reopened = Project.open(new Disk(), dir);
  assert.strictEqual(reopened.take(done.take.id).frames, done.frames);
  same(readAll(reopened, reopened.take(done.take.id)), ramp(0, done.frames));
  same(readAll(reopened, reopened.take(earlier.id)), ramp(0, 2 * RATE));
});

test('a nearly full disk stops the take early, and refuses to start one', () => {
  const dir = tmp();
  let free = 1e9;
  const fake = { ...fs, statfsSync: () => ({ bavail: free, bsize: 1 }) };
  const project = Project.create(new Disk({ fs: fake }), dir);
  let t = 0;
  const session = new RecordSession({ project, sampleRate: RATE, channels: 1, now: () => (t += 300) });
  assert.ok(session.add(ramp(0, 800)).spaceWarning === false);
  free = 1e8;
  let status;
  for (let i = 0; i < 20; i++) status = session.add(ramp(session.frames, 800));
  assert.strictEqual(status.stopped.reason, 'disk-low');
  const done = session.finish();
  same(readAll(project, done.take), ramp(0, done.frames));
  assert.throws(() => new RecordSession({ project, sampleRate: RATE, channels: 1 }), /enough free space/);
});

test('sound that project.json doesn’t mention is found and listed', () => {
  const dir = tmp();
  const project = Project.create(new Disk(), dir);
  const s = new RecordSession({ project, sampleRate: RATE, channels: 1 });
  record(s, 1);
  s.finish();
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ format: 1, name: 'Book', nextTake: 1, takes: [] }));
  const found = Project.open(new Disk(), dir);
  assert.strictEqual(found.recovered.length, 1);
  assert.strictEqual(found.data.takes[0].frames, RATE);
});

test('project.json can’t point outside the takes folder', () => {
  const dir = tmp();
  Project.create(new Disk(), dir);
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ format: 1, takes: [{ base: '../../x', parts: [] }] }));
  assert.throws(() => Project.open(new Disk(), dir), /isn’t allowed/);
});

test('the waveform kept while recording is the same as one built from the files', async () => {
  const dir = tmp();
  const project = Project.create(new Disk(), dir);
  const session = new RecordSession({ project, sampleRate: RATE, channels: 1, partSeconds: 7 });
  record(session, 60);
  const live = session.columns(300);
  assert.ok(live.length > 20 && live.length <= 600);
  assert.ok(Math.abs(Math.max(...live) - 29999 / 40000) < 1e-6);
  const done = session.finish();
  const reader = new TakeReader(project.disk, project.partPaths(done.take));
  const built = await buildPeaks(project.disk, reader, path.join(dir, 'cache', 'again.peaks'));
  assert.deepStrictEqual(done.peaks.view(0, reader.frames, 200), built.peaks.view(0, reader.frames, 200));
  reader.close();
  done.cache.close();
  built.cache.close();
});

test('a synced folder is noticed', () => {
  assert.strictEqual(syncedFolder('/home/a/Dropbox/Book.rtaudio'), 'Dropbox');
  assert.strictEqual(syncedFolder('C:\\Users\\a\\OneDrive - Home\\Book.rtaudio'), 'OneDrive - Home');
  assert.strictEqual(syncedFolder('/home/a/Documents/Book.rtaudio'), null);
});

test('a project is made for a recording or an audiobook, a podcast is a show, and one made before purposes has none and keeps everything', () => {
  assert.deepStrictEqual(PURPOSES, ['recording', 'audiobook', 'podcast']);
  const make = (purpose) => Project.create(new Disk(), tmp(), purpose === undefined ? {} : { purpose });
  const recording = make('recording');
  const book = make('audiobook');
  const old = make();
  assert.deepStrictEqual([purposeOf(recording), purposeOf(book), purposeOf(old)], ['recording', 'audiobook', null]);
  // A podcast is written as a show (show.json), not as a purpose of its own; and a name that isn't one is not kept.
  assert.strictEqual(purposeOf(make('podcast')), null);
  assert.strictEqual(purposeOf(make('nonsense')), null);
  assert.strictEqual('purpose' in old.data, false, 'nothing is written for a project with no purpose');
  // It is kept in project.json, and reopening reads it back.
  assert.strictEqual(purposeOf(Project.open(new Disk(), recording.dir)), 'recording');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(book.dir, 'project.json'), 'utf8')).purpose, 'audiobook');
  // What suits each: a recording, a show or an episode is filed by date and time; a book and an older project chapter by chapter.
  assert.deepStrictEqual([recordStyle(recording, null), recordStyle(book, null), recordStyle(old, null), recordStyle(old, 'show')], ['podcast', 'chapter', 'chapter', 'podcast']);
  // The project's own choice still wins.
  recording.data.recordStyle = 'chapter';
  assert.strictEqual(recordStyle(recording, null), 'chapter');
});
