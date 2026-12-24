'use strict';
// Record a chapter or segment again, or try a few takes and keep one (#62, #63).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Project } = require('../src/core/project');
const { Book } = require('../src/core/book');
const takes = require('../src/core/takes');
const { Disk } = require('../src/core/disk');

const disk = new Disk();

/** A project with one chapter holding a first reading, and two more readings of the same words. */
function made(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-takes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = Project.create(disk, path.join(dir, 'P.rtaudio'));
  const ids = [1, 2, 3].map((n) => {
    const take = project.addTake({ sampleRate: 48000, channels: 1, device: 'test', source: 'recorded' });
    project.finishTake(take, { parts: [], frames: 48000 });
    return take.id;
  });
  for (const id of ids.slice(1)) project.take(id).again = ids[0];
  const book = Book.load(disk, project);
  const chapter = book.addChapter('One');
  book.addTake(chapter, ids[0]);
  return { project, book, chapter, ids };
}
const inChapter = (book, chapter) => book.chapter(chapter).clips.map((k) => k.take);

test('recording again puts the new reading in the chapter’s place, and the old one stays on the list', (t) => {
  const { project, book, chapter, ids } = made(t);
  book.redo(chapter, ids[1]);
  assert.deepStrictEqual(inChapter(book, chapter), [ids[1]]);
  assert.ok(!project.take(ids[0]).removed, 'the old one was not deleted');
});

test('keeping one take puts it in and deletes the others, which can be put back', (t) => {
  const { project, book, chapter, ids } = made(t);
  takes.pick(project, book, ids[2]);
  assert.deepStrictEqual(inChapter(book, chapter), [ids[2]]);
  assert.ok(project.take(ids[0]).removed && project.take(ids[1]).removed);
  takes.restore(project, book, ids[0]);
  assert.ok(!project.take(ids[0]).removed);
  assert.deepStrictEqual(inChapter(book, chapter), [ids[2]], 'putting one back does not change the chapter');
});

test('a kept take is not deleted by keeping another', (t) => {
  const { project, book, chapter, ids } = made(t);
  takes.keep(project, book, ids[1], true);
  takes.pick(project, book, ids[0]);
  assert.deepStrictEqual(inChapter(book, chapter), [ids[0]]);
  assert.ok(!project.take(ids[1]).removed);
  assert.ok(project.take(ids[2]).removed);
});

test('a chapter split from one recording is joined before it’s recorded again', (t) => {
  const { book, chapter, ids } = made(t);
  book.addTake(book.addChapter('Two'), ids[1]);
  assert.throws(() => book.redo(chapter, ids[1]), /already in a chapter/);
});
