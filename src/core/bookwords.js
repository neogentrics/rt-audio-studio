'use strict';
// A book's words from RT Story Tracker's encrypted book file, story/book.rtbook in the book folder (v1.8). The file is only
// read, and nothing from inside it is ever written out: the words and the password stay in memory.
const bookFile = require('../main/core/book-file/book-file');
const { unzip, plainBlocks } = require('./script');

const MOST_BYTES = 100 * 1024 * 1024;
const NOT_A_BOOK = 'That isn’t a book file this app can open';
const NEWER = 'Update RT Audio Studio to open this book';

/** Whether these bytes are a sealed book. */
const isSealed = (bytes) => bytes.length > bookFile.HEADER_BYTES && bytes.subarray(0, 4).toString('latin1') === 'RTBK';

/** The text inside one node of a chapter's document; a comment or a mention isn't read aloud. */
function textOf(node) {
  if (node?.type === 'text') return String(node.text ?? '');
  if (node?.type === 'hardBreak') return ' ';
  if (node?.type === 'comment' || node?.type === 'mention') return '';
  return (Array.isArray(node?.content) ? node.content : []).map(textOf).join('');
}

/** A chapter's document as paragraphs. */
function paragraphs(node, out = [], depth = 0) {
  if (depth > 20) return out;
  if (node?.type === 'paragraph' || node?.type === 'heading') out.push({ type: 'p', text: textOf(node) });
  else if (node?.type === 'horizontalRule') out.push({ type: 'p', text: '* * *' });
  else if (Array.isArray(node?.content)) for (const child of node.content) paragraphs(child, out, depth + 1);
  return out;
}

/** The title, the words as headings and paragraphs, and the chapters' names, from the zip inside the file. */
function fromZip(zip) {
  let book;
  try { book = JSON.parse(unzip(zip, 'book.json', NOT_A_BOOK, MOST_BYTES).toString('utf8')); } catch { throw new Error(NOT_A_BOOK); }
  if (Number(book?.format) > 1) throw new Error(NEWER);
  if (!Array.isArray(book?.sections)) throw new Error(NOT_A_BOOK);
  const blocks = [];
  const chapters = [];
  for (const section of book.sections) {
    const name = String(section?.title ?? '').trim();
    if (name) blocks.push({ type: 'h', text: name });
    if (section?.type !== 'chapter') continue;
    if (name) chapters.push(name.slice(0, 200));
    paragraphs(section.document, blocks);
  }
  return { title: String(book.title ?? '').trim().slice(0, 120), blocks: plainBlocks(blocks), chapters };
}

/** Open a sealed book with its password. */
async function open(bytes, password) {
  if (!isSealed(bytes)) throw new Error(NOT_A_BOOK);
  return fromZip(await bookFile.open(String(password ?? ''), bytes));
}

module.exports = { open, fromZip, isSealed, NOT_A_BOOK, MOST_BYTES };
