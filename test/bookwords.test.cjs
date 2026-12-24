'use strict';
// The words of an encrypted book (v1.8), from a made-up book sealed the way RT Story Tracker will seal one.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bookwords = require('../src/core/bookwords');
const bookFile = require('../src/main/core/book-file/book-file');
const script = require('../src/core/script');
const { Disk } = require('../src/core/disk');
const { madeUpBook } = require('./make-book.cjs');

test('a sealed book gives its chapters and words with the right password, and nothing with a wrong one', async () => {
  const bytes = await madeUpBook('made-up password');
  assert.ok(bookwords.isSealed(bytes));
  const book = await bookwords.open(bytes, 'made-up password');
  assert.strictEqual(book.title, 'The Made-Up Lighthouse');
  assert.deepStrictEqual(book.chapters, ['The Lamp', 'The Tide']);
  assert.deepStrictEqual(book.blocks.slice(0, 5), [
    { type: 'h', text: 'Part One' },
    { type: 'h', text: 'The Lamp' },
    { type: 'p', text: 'The lamp was lit at seven.' },
    { type: 'p', text: '* * *' },
    { type: 'p', text: 'Nobody saw it. Not that night.' },
  ]);
  assert.ok(!JSON.stringify(book).includes('note to self'), 'comments are not read aloud');
  await assert.rejects(bookwords.open(bytes, 'not it'), /password is wrong/);
  await assert.rejects(bookwords.open(Buffer.from('PK not sealed at all, only pretending'), 'x'), { message: bookwords.NOT_A_BOOK });
});

test('only where the book is goes into the project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-bookwords-'));
  const disk = new Disk();
  script.save(disk, { dir }, { title: 'A Book', blocks: [], source: '/somewhere/story/book.rtbook' });
  assert.deepStrictEqual(script.load(disk, { dir }), { title: 'A Book', blocks: [], read: {}, source: '/somewhere/story/book.rtbook' });
  script.keepTrace(disk, { dir }, 'take-1', [[0, 0], [3, 1]]);
  assert.strictEqual(script.load(disk, { dir }).source, '/somewhere/story/book.rtbook');
});
