'use strict';
// A book: chapters in order, each with its own takes, edits and effects, and chapter starts inside a long recording.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project } = require('../src/core/project');
const { RecordSession } = require('../src/core/record-session');
const { TakeReader } = require('../src/core/take-reader');
const { EditedReader, total } = require('../src/core/edits');
const { Book } = require('../src/core/book');

const RATE = 8000;
function setup(seconds = [10]) {
  const project = Project.create(new Disk(), path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'Book.rtaudio'));
  let seed = 5;
  const takes = seconds.map((s) => {
    const session = new RecordSession({ project, sampleRate: RATE, channels: 1 });
    for (let i = 0; i < s * 10; i++) session.add(Float32Array.from({ length: RATE / 10 }, () => { seed = (seed * 48271) % 2147483647; return 0.2 + (seed / 2147483647) * 0.5; }));
    const done = session.finish();
    done.cache?.close();
    return done.take;
  });
  return { project, takes, book: Book.load(new Disk(), project) };
}

test('a cast list is kept with the book, without its empty rows', () => {
  const { project, book } = setup([1]);
  assert.deepStrictEqual(book.cast, []);
  book.setCast([{ part: ' The captain ', reader: 'Sam' }, { part: '', reader: '  ' }, { part: 'Narrator' }]);
  assert.deepStrictEqual(Book.load(new Disk(), project).cast, [{ part: 'The captain', reader: 'Sam' }, { part: 'Narrator', reader: '' }]);
  assert.throws(() => book.setCast(Array.from({ length: 41 }, (_, i) => ({ part: `Part ${i}` }))), /40 parts/);
  assert.strictEqual(book.cast.length, 2, 'a list too long changes nothing');
  book.setCast([]);
  assert.strictEqual(Book.load(new Disk(), project).data.cast, undefined);
});

/** A clip's sound, and a chapter's: its clips one after another. */
function sound(book, clipId) {
  const { take, list, state } = book.clip(clipId);
  const sources = new Map(list.sources().map((s) => [s, new TakeReader(book.disk, book.project.partPaths(book.project.take(s)))]));
  const reader = new EditedReader({ state, source: take.id, sources });
  const out = reader.read(0, reader.frames);
  reader.close();
  return out;
}
const chapterSound = (book, id) => Float32Array.from(book.chapter(id).clips.flatMap((k) => Array.from(sound(book, k.id))));
const names = (book) => book.chapters.map((c) => c.name);
const same = (a, b) => assert.ok(Buffer.from(a.buffer).equals(Buffer.from(b.buffer)), 'the sound differs');

test('chapters keep their order and names after closing, and refuse what would lose a recording', () => {
  const { project, takes, book } = setup([3, 2]);
  const one = book.addChapter('One');
  const two = book.addChapter('Two');
  const three = book.addChapter('Three');
  book.addTake(one, takes[0].id);
  book.addTake(two, takes[1].id);
  assert.throws(() => book.addTake(three, takes[0].id), /already in a chapter/);
  book.move(three, 0);
  book.move(one, 2);
  book.rename(two, '  The second  ');
  assert.throws(() => book.rename(two, ' '), /needs a name/);
  assert.throws(() => book.remove(two), /Take the recordings out/);
  let again = Book.load(new Disk(), project);
  assert.deepStrictEqual(names(again), ['Three', 'The second', 'One']);
  assert.strictEqual(again.seconds(takes[0].id), 3);
  again.remove(three);
  again.moveClip(takes[1].id, one);
  assert.deepStrictEqual(again.chapter(one).clips.map((k) => k.take), [takes[0].id, takes[1].id]);
  again.takeOut(takes[1].id);
  again = Book.load(new Disk(), project);
  assert.deepStrictEqual(again.chapters.map((c) => c.clips.length), [0, 1]);
  const data = JSON.parse(fs.readFileSync(path.join(project.dir, 'chapters.json'), 'utf8'));
  assert.strictEqual(data.format, 1);
  fs.writeFileSync(path.join(project.dir, 'chapters.json'), '{"format":1,"chapters":[{"id":"../x","clips":[]}],"starts":[]}');
  assert.throws(() => Book.load(new Disk(), project), /can’t be read/);
});

test('split and join: the parts add up, each has its own edits, and joining them gives back what was there', () => {
  const { takes, book } = setup([10]);
  const id = takes[0].id;
  const first = book.addChapter('One');
  book.addTake(first, id);
  // An edit made before the split stays undoable once the halves are one again.
  const { list, frames } = book.clip(id);
  list.add({ type: 'delete', at: RATE, length: RATE }, frames);
  const whole = sound(book, id);

  const second = book.split(id, 5 * RATE, 'Two');
  assert.deepStrictEqual(names(book), ['One', 'Two']);
  const a = chapterSound(book, first);
  const b = chapterSound(book, second);
  assert.deepStrictEqual([a.length, b.length], [5 * RATE, 4 * RATE]);
  // Apart from the 10 ms fade at the new ends, every sample is where it was.
  same(a.slice(0, 5 * RATE - 80), whole.slice(0, 5 * RATE - 80));
  same(b.slice(80), whole.slice(5 * RATE + 80));
  assert.strictEqual(a[a.length - 1], 0);
  assert.strictEqual(b[0], 0);
  assert.strictEqual(book.clip(id).list.undoable, 0, 'undo stops at the split');
  assert.throws(() => book.takeOut(id), /split between chapters/);

  book.join(first);
  assert.deepStrictEqual([names(book), book.chapter(first).clips.length], [['One'], 1]);
  same(sound(book, id), whole);
  const after = book.clip(id).list;
  assert.strictEqual(after.undoable, 1);
  after.undo();
  assert.strictEqual(total(after.state(book.clip(id).frames).segments), 10 * RATE, 'back to the recording');

  // Edit a half, then join: both stay, one after the other, and nothing of either is lost.
  const third = book.split(id, 4 * RATE, 'Three');
  const half = book.chapter(third).clips[0].id;
  const h = book.clip(half);
  h.list.add({ type: 'delete', at: 0, length: RATE }, h.frames);
  const parts = [chapterSound(book, first), chapterSound(book, third)];
  book.join(first);
  assert.strictEqual(book.chapter(first).clips.length, 2);
  same(chapterSound(book, first), Float32Array.from([...parts[0], ...parts[1]]));
  assert.throws(() => book.join(first), /no chapter after/);
  assert.throws(() => book.split(id, 0, 'x'), /inside the chapter/);
});

test('chapter starts marked inside a long recording follow its edits, and split it all at once', () => {
  const { project, takes, book } = setup([30]);
  const id = takes[0].id;
  assert.throws(() => book.split(id, RATE, 'x'), /in a chapter first/);
  book.addChapter('Chapter 1');
  book.addTake(book.chapters[0].id, id);
  for (const s of [20, 10]) book.markStart(id, s * RATE);
  book.markStart(id, 10 * RATE);
  // Cut two seconds before the marks: they move with the words.
  const { list, frames } = book.clip(id);
  list.add({ type: 'delete', at: 2 * RATE, length: 2 * RATE }, frames);
  assert.deepStrictEqual(book.startsIn(book.clip(id).state).map((s) => s.at / RATE), [8, 18]);
  const whole = sound(book, id);
  assert.strictEqual(Book.load(new Disk(), project).data.starts.length, 2, 'the marks were saved');
  assert.strictEqual(book.splitAtStarts(id, (i) => `Chapter ${i + 2}`), 2);
  assert.deepStrictEqual(names(book), ['Chapter 1', 'Chapter 2', 'Chapter 3']);
  assert.deepStrictEqual(book.chapters.map((c) => book.seconds(c.clips[0].id)), [8, 10, 10]);
  assert.strictEqual(book.data.starts.length, 0);
  assert.strictEqual(book.chapters.reduce((n, c) => n + chapterSound(book, c.id).length, 0), whole.length);
  // Joining in the reverse order of the splitting brings it all back exactly.
  book.join(book.chapters[0].id);
  book.join(book.chapters[0].id);
  assert.strictEqual(book.chapter(book.chapters[0].id).clips.length, 1);
  same(sound(book, id), whole);
});

test('a chapter list that can’t be saved leaves things as they were', () => {
  const { project, takes, book } = setup([4]);
  const one = book.addChapter('One');
  book.addTake(one, takes[0].id);
  const before = sound(book, takes[0].id);
  book.disk = new Disk({ fs: { ...fs, writeFileSync: () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); } } });
  assert.throws(() => book.split(takes[0].id, 2 * RATE, 'Two'), /full/);
  assert.deepStrictEqual(names(book), ['One']);
  book.disk = new Disk();
  same(sound(book, takes[0].id), before);
  assert.deepStrictEqual(names(Book.load(new Disk(), project)), ['One']);
});

test('through the app’s own calls: record into a chapter, running times, and a recipe on every chapter', async () => {
  const api = require('../src/main/api');
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'Book.rtaudio');
  const service = api.create({ choose: async () => dir, send: () => {}, keepAwake: () => () => {}, practiceDir: `${dir}-practice` });
  const { calls } = service;
  await calls.newProject();
  const one = calls.chapters('add', { name: 'One' }).made;
  const two = calls.chapters('add', { name: 'Two' }).made;
  const speak = (chapter, seconds, options = {}) => {
    calls.recStart({ sampleRate: RATE, channels: 1, chapter, ...options });
    for (let i = 0; i < seconds * 10; i++) service.recChunk(Float32Array.from({ length: RATE / 10 }, (_, k) => 0.3 * Math.sin(k / 3)));
    return calls.recStop().takeId;
  };
  const a = speak(one, 3);
  const b = speak(two, 2);
  const loose = speak(null, 1);
  const retake = speak(one, 1, { retakeOf: a });
  let { project } = calls.state();
  assert.deepStrictEqual(project.chapters.map((c) => [c.name, c.seconds, c.clips.length]), [['One', 3, 1], ['Two', 2, 1]]);
  assert.deepStrictEqual(project.takes.map((t) => t.filed), [true, true, false, false], 'the retake isn’t filed by itself');

  // A split clip can be opened, edited and retaken like any take.
  await calls.takeOpen(a);
  await calls.takeRetake(a, retake, 2 * RATE, RATE);
  const made = calls.chapters('split', { clip: a, at: RATE, names: ['One b'] }).made;
  project = calls.state().project;
  const half = project.chapters.find((c) => c.id === made).clips[0];
  assert.deepStrictEqual([half.part, half.seconds, project.takes.length], [2, 2, 3], 'the retake is still reached through the new part');
  const opened = await calls.takeOpen(half.id);
  assert.deepStrictEqual([opened.takeId, opened.frames, opened.undo, opened.retakes.length], [a, 2 * RATE, 0, 1]);

  await calls.takeEdit(half.id, { type: 'effects', effects: { eq: { low: 4 } } });
  calls.recipeSave('Book');
  const result = await calls.recipeApply('Book', { all: true });
  assert.deepStrictEqual(result.applied, ['One: Take 1 (1)', 'Two: Take 2']);
  assert.deepStrictEqual(result.unchanged, ['One b: Take 1 (2)']);
  // A take that's in no chapter isn't a chapter, so it's left alone.
  assert.deepStrictEqual((await calls.takeOpen(loose)).effects, {});
  assert.deepStrictEqual(Object.keys((await calls.takeOpen(b)).effects), ['eq']);
  service.shutDown();
});
