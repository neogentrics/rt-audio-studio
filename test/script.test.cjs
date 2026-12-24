'use strict';
// The teleprompter's words, and how the page follows a recording (v1.8).
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const script = require('../src/core/script');
const { createFollower, traced, blockAt } = require('../src/renderer/follow.js');

/** A .docx with one file in it, deflated, as Word writes them. */
function docx(xml) {
  const name = Buffer.from('word/document.xml');
  const data = zlib.deflateRawSync(Buffer.from(xml));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}

test('Markdown is read as headings and paragraphs, without its marks', () => {
  const got = script.read('My notes.md', Buffer.from('# One\r\n\r\nShe said **no**, *twice*,\r\nand [left](http://x).\r\n\r\n- tea\r\n- snake_case_name\r\n'));
  assert.strictEqual(got.title, 'My notes');
  assert.deepStrictEqual(got.blocks, [
    { type: 'h', text: 'One' }, { type: 'p', text: 'She said no, twice, and left.' },
    { type: 'p', text: 'tea' }, { type: 'p', text: 'snake_case_name' },
  ]);
});

test('plain text with no blank lines keeps its lines; a file with no words is refused', () => {
  assert.deepStrictEqual(script.read('a.txt', Buffer.from('one\ntwo\n')).blocks.map((b) => b.text), ['one', 'two']);
  assert.throws(() => script.read('a.txt', Buffer.from(' \n\n')), /no words/);
  assert.throws(() => script.read('a.pdf', Buffer.from('x')), /text, Markdown and Word/);
});

test('a Word file gives its paragraphs and headings', () => {
  const xml = '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chapter One</w:t></w:r></w:p>'
    + '<w:p/><w:p w14:a="1"><w:r><w:t xml:space="preserve">Fish &amp; </w:t></w:r><w:r><w:tab/><w:t>chips &#8217;</w:t></w:r></w:p></w:body></w:document>';
  assert.deepStrictEqual(script.read('book.docx', docx(xml)).blocks, [{ type: 'h', text: 'Chapter One' }, { type: 'p', text: 'Fish &  chips ’' }]);
  assert.throws(() => script.read('book.docx', Buffer.from('not a zip at all, just text')), /Word file/);
});

test('the page moves with the voice, waits for it, and goes back when the take does', () => {
  const follower = createFollower();
  let place = 0;
  const hear = (at, moving, mode = 'record') => { place = follower.follow({ mode, take: 1, at, moving }, place, 10); return place; };
  assert.strictEqual(hear(1, true), 10);
  assert.strictEqual(hear(2, true), 20);
  assert.strictEqual(hear(3, false), 20, 'waits while there is no voice');
  assert.strictEqual(hear(4, true), 30);
  assert.strictEqual(hear(1.5, true), 15, 'a retake from 1.5 s puts the page where it was then');
  assert.strictEqual(hear(2.5, true), 25);
  assert.strictEqual(hear(1, false, 'play'), 10, 'listening back moves it too');
  assert.strictEqual(follower.follow({ mode: 'record', take: 2, at: 0, moving: false }, 7, 10), 7, 'a new take starts where the page is');
});

test('which paragraph was read when is noted, and a retake replaces what came after it', () => {
  let read = [];
  for (const [at, block] of [[0, 0], [1, 0], [2, 1], [3, 1], [4, 2]]) read = traced(read, at, block);
  assert.deepStrictEqual(read, [[0, 0], [2, 1], [4, 2]]);
  assert.deepStrictEqual([blockAt(read, 1), blockAt(read, 3.9), blockAt(read, 9), blockAt([], 1)], [0, 1, 2, null]);
  read = traced(read, 2.5, 1);
  assert.deepStrictEqual(read, [[0, 0], [2, 1]], 'what was read after 2.5 s is to be read again');
  assert.deepStrictEqual(traced(read, 3, 3), [[0, 0], [2, 1], [3, 3]]);
});
