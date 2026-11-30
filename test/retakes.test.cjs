'use strict';
// Retakes, marks, room tone and pauses.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project } = require('../src/core/project');
const { RecordSession } = require('../src/core/record-session');
const { TakeReader } = require('../src/core/take-reader');
const { EditList, EditedReader, retakeRun, toTimeline, toSource, cuts } = require('../src/core/edits');
const { findPauses, sentenceStart, pauseOps } = require('../src/core/pauses');

const RATE = 8000;
const newProject = () => Project.create(new Disk(), path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'Book.rtaudio'));
/** Record stretches of [seconds, level]: each a steady level, with its sign flipping so it's sound and not a flat line. */
function record(project, stretches, options = {}) {
  const session = new RecordSession({ project, sampleRate: RATE, channels: 1, ...options });
  for (const [seconds, level] of stretches) {
    const n = Math.round(seconds * RATE);
    session.add(Float32Array.from({ length: n }, (_, i) => (i % 20 < 10 ? level : -level)));
  }
  const done = session.finish();
  done.cache?.close();
  return done.take;
}

function openEdited(project, take, others = []) {
  const sources = new Map([take, ...others].map((t) => [t.id, new TakeReader(project.disk, project.partPaths(t))]));
  const frames = new Map([...sources].map(([id, r]) => [id, r.frames]));
  const list = EditList.load(project.disk, project, take);
  const reader = new EditedReader({ state: list.state(frames), source: take.id, sources });
  const add = (op) => reader.use(list.add(op, frames));
  const all = () => reader.read(0, reader.frames);
  return { sources, frames, list, reader, add, all, undo: () => { list.undo(); reader.use(list.state(frames)); } };
}

test('a retake drops in, and the old one is one change away, after reopening too', () => {
  const project = newProject();
  const take = record(project, [[2, 0.2], [2, 0.3]]);
  const again = record(project, [[3, 0.5]], { source: 'retake', parent: take.id });
  let e = openEdited(project, take, [again]);
  const first = e.all();
  e.add({ type: 'replace', at: 2 * RATE, length: 2 * RATE, segments: [{ src: again.id, from: 0, to: 3 * RATE }], retake: again.id });
  const middle = (sound) => Math.abs(sound[3 * RATE]).toFixed(1);
  assert.deepStrictEqual([e.reader.frames, middle(e.all())], [5 * RATE, '0.5']);
  e.add({ type: 'swap', retake: again.id });
  assert.deepStrictEqual([e.reader.frames, middle(e.all()), e.list.state(e.frames).retakes[again.id].using], [4 * RATE, '0.3', 'old']);
  e.reader.close();
  e = openEdited(project, take, [again]);
  e.add({ type: 'swap', retake: again.id });
  assert.deepStrictEqual([e.reader.frames, middle(e.all())], [5 * RATE, '0.5']);
  // An edit inside the retake stays with it when the two change places.
  e.add({ type: 'delete', at: 2 * RATE + 100, length: 100 });
  e.add({ type: 'swap', retake: again.id });
  e.add({ type: 'swap', retake: again.id });
  assert.strictEqual(e.reader.frames, 5 * RATE - 100);
  while (e.list.undo()) { /* to the recording */ }
  e.reader.use(e.list.state(e.frames));
  assert.deepStrictEqual(e.all(), first);
  e.reader.close();
});

test('a retake of a retake, and one carried on past the end', () => {
  const project = newProject();
  const take = record(project, [[4, 0.2]]);
  const one = record(project, [[2, 0.4]], { source: 'retake', parent: take.id });
  const two = record(project, [[1, 0.6]], { source: 'retake', parent: take.id });
  const e = openEdited(project, take, [one, two]);
  e.add({ type: 'replace', at: 2 * RATE, length: 2 * RATE, segments: [{ src: one.id, from: 0, to: 2 * RATE }], retake: one.id });
  e.add({ type: 'replace', at: 3 * RATE, length: RATE, segments: [{ src: two.id, from: 0, to: RATE }], retake: two.id });
  e.add({ type: 'swap', retake: one.id });
  assert.strictEqual(e.reader.frames, 4 * RATE);
  assert.strictEqual(Math.abs(e.all()[3.5 * RATE]).toFixed(1), '0.2');
  e.add({ type: 'swap', retake: one.id });
  assert.strictEqual(Math.abs(e.all()[3.5 * RATE]).toFixed(1), '0.6', 'the later retake is still inside the earlier one');
  assert.ok(retakeRun(e.list.state(e.frames).segments, two.id));
  e.add({ type: 'replace', at: e.reader.frames, length: 0, segments: [{ src: two.id, from: 0, to: RATE }], retake: 'on-the-end' });
  assert.strictEqual(e.reader.frames, 5 * RATE);
  assert.throws(() => e.add({ type: 'swap', retake: 'on-the-end' }), /no longer/);
  e.reader.close();
});

test('room tone fills gaps and cuts, so the sound never drops to nothing', () => {
  const project = newProject();
  const take = record(project, [[4, 0.4]]);
  // A quiet room: noise a hundredth of full scale, never exactly zero.
  const session = new RecordSession({ project, sampleRate: RATE, channels: 1, source: 'roomtone' });
  let seed = 3;
  session.add(Float32Array.from({ length: RATE }, () => { seed = (seed * 48271) % 2147483647; return (seed % 2 ? 1 : -1) * (0.006 + (seed / 2147483647) * 0.008); }));
  const done = session.finish();
  done.cache.close();
  const e = openEdited(project, take, [done.take]);
  e.add({ type: 'delete', at: RATE, length: RATE });
  const quietest = () => {
    const s = e.all();
    let least = Infinity;
    for (let at = 0; at + 40 <= s.length; at += 8) least = Math.min(least, Math.max(...s.subarray(at, at + 40).map(Math.abs)));
    return least;
  };
  const atCut = () => [Math.abs(e.all()[RATE - 1]), Math.abs(e.all()[RATE])];
  assert.deepStrictEqual(atCut(), [0, 0], 'without room tone, a cut fades to nothing');
  assert.throws(() => e.add({ type: 'gap', at: 100, length: 100 }), /room tone first/);
  e.add({ type: 'room', src: done.take.id });
  assert.ok(atCut().every((v) => v >= 0.005), `with it, the cut fades to the room: ${atCut()}`);
  assert.ok(quietest() >= 0.005, `and nowhere drops below it: ${quietest()}`);
  // A gap several times the room tone's length loops it, with no hole at the joins.
  e.add({ type: 'gap', at: 2 * RATE, length: 5 * RATE });
  const gap = e.reader.read(2 * RATE + 100, 5 * RATE - 200);
  assert.ok(gap.every((v) => Math.abs(v) < 0.025));
  assert.ok(quietest() >= 0.002, `across the loop's joins too: ${quietest()}`);
  const pieced = [];
  for (let at = 0; at < e.reader.frames; at += 997) pieced.push(...e.reader.read(at, 997));
  assert.deepStrictEqual(Float32Array.from(pieced), e.all());
  assert.strictEqual(cuts(e.list.state(e.frames).segments).length, 3);
  e.reader.close();
});

test('long pauses are found, and set to a length one at a time or all together', async () => {
  const project = newProject();
  // Speech, a long pause, speech, a longer one, speech, a short one, speech.
  const take = record(project, [[2, 0.3], [2, 0.001], [2, 0.3], [3, 0.001], [2, 0.3], [0.5, 0.001], [2, 0.3]]);
  const e = openEdited(project, take);
  const found = await findPauses(e.reader, { minSeconds: 1.5 });
  assert.deepStrictEqual(found.map((p) => [p.at / RATE, p.length / RATE]), [[2, 2], [6, 3]]);
  e.add({ type: 'batch', ops: pauseOps([found[1]], RATE) });
  assert.strictEqual(e.reader.frames / RATE, 11.5);
  e.undo();
  e.add({ type: 'batch', ops: pauseOps(found, RATE) });
  assert.deepStrictEqual((await findPauses(e.reader, { minSeconds: 0.9 })).map((p) => Math.round((p.length / RATE) * 10) / 10), [1, 1]);
  e.undo();
  assert.strictEqual(e.reader.frames / RATE, 13.5, 'all together is one undo');

  // Going back a sentence: from inside the third, to just before it starts.
  assert.strictEqual((await sentenceStart(e.reader, 10.5 * RATE)) / RATE, 8.75);
  // Stopped in the silence after a mistake, the sentence is the one read before that silence.
  assert.strictEqual((await sentenceStart(e.reader, 8.9 * RATE)) / RATE, 3.75);
  assert.strictEqual(await sentenceStart(e.reader, RATE), 0);
  e.reader.close();
});

test('marks made while recording are kept, even through a crash, and follow the edits', () => {
  const project = newProject();
  const session = new RecordSession({ project, sampleRate: RATE, channels: 1 });
  const second = () => session.add(new Float32Array(RATE).fill(0.1));
  second();
  session.mark();
  second();
  second();
  session.mark();
  second();
  // Not finished: as if the app stopped here.
  const again = Project.open(new Disk(), project.dir);
  assert.deepStrictEqual(again.recovered[0].marks, [{ frame: RATE, done: false }, { frame: 3 * RATE, done: false }]);
  const e = openEdited(again, again.recovered[0]);
  e.add({ type: 'delete', at: 0.5 * RATE, length: RATE });
  const { segments } = e.list.state(e.frames);
  const id = again.recovered[0].id;
  assert.deepStrictEqual([toTimeline(segments, id, RATE), toTimeline(segments, id, 3 * RATE)], [null, 2 * RATE]);
  assert.deepStrictEqual(toSource(segments, 2 * RATE), { src: id, frame: 3 * RATE });
  e.reader.close();
});

test('through the app’s own calls: a retake is out of the list only while its take can still reach it', async () => {
  const api = require('../src/main/api');
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'Book.rtaudio');
  const service = api.create({ choose: async () => dir, send: () => {}, keepAwake: () => () => {}, practiceDir: `${dir}-practice` });
  const { calls } = service;
  await calls.newProject();
  const speak = (options, seconds) => {
    calls.recStart({ sampleRate: RATE, channels: 1, ...options });
    for (let i = 0; i < seconds * 10; i++) service.recChunk(new Float32Array(RATE / 10).fill(0.2));
    return calls.recStop().takeId;
  };
  const take = speak({}, 3);
  assert.throws(() => calls.recStart({ sampleRate: 44100, channels: 1, retakeOf: take }), /same sample rate/);
  const retake = speak({ retakeOf: take }, 1);
  await calls.takeOpen(take);
  const listed = () => calls.state().project.takes.map((t) => t.id);
  assert.deepStrictEqual(listed(), [take, retake], 'listed until it’s in place');
  const info = await calls.takeRetake(take, retake, 2 * RATE, RATE);
  assert.deepStrictEqual([info.frames, listed()], [3 * RATE, [take]]);
  await calls.takeStep(take, -1);
  assert.deepStrictEqual(listed(), [take], 'redo can still bring it back');
  await calls.takeEdit(take, { type: 'delete', at: 0, length: 100 });
  assert.deepStrictEqual(listed(), [take, retake], 'nothing can now, so it’s listed again');
  await assert.rejects(calls.takeEdit(take, { type: 'fill', at: 0, length: 100 }), /room tone first/);
  service.shutDown();
});
