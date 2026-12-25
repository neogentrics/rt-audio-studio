'use strict';
// The words for the teleprompter (v1.8): a text, Markdown or Word file opened by hand, as headings and paragraphs. A copy
// of the words is kept in the project, in script.json, so they're there next time; the file they came from is only read.
const path = require('node:path');
const zlib = require('node:zlib');

const FORMAT = 1;
const EXTENSIONS = ['txt', 'md', 'docx'];
const MOST_BYTES = 10 * 1024 * 1024;
const MOST_BLOCKS = 20000;

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
const unescape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name) => {
  if (name[0] !== '#') return entities[name.toLowerCase()] ?? all;
  const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

/** One file out of a zip, which is what a .docx is, and what's inside a book file. */
function unzip(bytes, wanted, refusal = 'That Word file can’t be read', most = 4 * MOST_BYTES) {
  const bad = () => new Error(refusal);
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw bad();
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left--) {
    if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== 0x02014b50) throw bad();
    const [method, size, nameLength, extra, comment, local] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    if (bytes.toString('utf8', at + 46, at + 46 + nameLength) === wanted) {
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const data = bytes.subarray(start, start + size);
      if (method === 0) return data;
      if (method !== 8) throw bad();
      try { return zlib.inflateRawSync(data, { maxOutputLength: most }); } catch { throw bad(); }
    }
    at += 46 + nameLength + extra + comment;
  }
  throw bad();
}

function fromWord(bytes) {
  const xml = unzip(bytes, 'word/document.xml').toString('utf8');
  return [...xml.matchAll(/<w:p(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/w:p>/g)].map(([, inside]) => {
    const text = [...inside.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br)\b[^>]*\/>/g)].map(([, t, mark]) => (mark ? ' ' : unescape(t))).join('');
    return { type: /<w:pStyle w:val="(Heading\d|Title)"/.test(inside) ? 'h' : 'p', text };
  });
}

function fromText(text, markdown) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  // With no blank lines, each line is a paragraph of its own; otherwise a paragraph runs until the next blank line.
  const spaced = lines.some((line, i) => !line.trim() && i > 0 && i < lines.length - 1);
  const out = [];
  let running = [];
  const flush = () => { if (running.length) out.push({ type: 'p', text: running.join(' ') }); running = []; };
  for (const line of lines) {
    const heading = markdown && /^#{1,6}\s+(.*)$/.exec(line.trim());
    if (heading) { flush(); out.push({ type: 'h', text: heading[1] }); continue; }
    if (!line.trim()) { flush(); continue; }
    running.push(line.trim());
    if (!spaced || (markdown && /^\s*([-*+]|\d+\.)\s/.test(line))) flush();
  }
  flush();
  return out;
}

/** Markdown's marks, taken off: the words are read aloud. */
const plain = (s) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|`|~~)/g, '').replace(/(^|\W)[*_](?=\S)([^*_]*\S)[*_](?=\W|$)/g, '$1$2').replace(/^\s*(>|[-*+]\s)\s*/, '');

function tidy(blocks, markdown) {
  return blocks
    .map((b) => ({ type: b.type === 'h' ? 'h' : 'p', text: (markdown ? plain(String(b.text ?? '')) : String(b.text ?? '')).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 4000) }))
    .filter((b) => b.text)
    .slice(0, MOST_BLOCKS);
}

/** Headings and paragraphs, cleaned: no control characters, nothing empty. */
const plainBlocks = (blocks) => tidy(blocks, false);

/** The words of a file, from its name and bytes. */
function read(name, bytes) {
  const ext = path.extname(name).slice(1).toLowerCase();
  if (!EXTENSIONS.includes(ext)) throw new Error('The teleprompter opens text, Markdown and Word files');
  if (bytes.length > MOST_BYTES) throw new Error('That file is too big for the teleprompter');
  const blocks = ext === 'docx' ? tidy(fromWord(bytes), false) : tidy(fromText(bytes.toString('utf8'), ext === 'md'), ext === 'md');
  if (!blocks.length) throw new Error('There are no words in that file');
  return { title: path.basename(name, path.extname(name)).slice(0, 120), blocks };
}

const file = (project) => path.join(project.dir, 'script.json');

/** Which paragraph was being read when, in one take: [seconds, paragraph] each time it changed. */
const trace = (samples) => (Array.isArray(samples) ? samples : [])
  .filter((s) => Array.isArray(s) && Number.isFinite(s[0]) && s[0] >= 0 && Number.isInteger(s[1]) && s[1] >= 0 && s[1] < MOST_BLOCKS)
  .slice(0, 5000)
  .map((s) => [Math.round(s[0] * 10) / 10, s[1]]);

/** The person's corrections to where an estimated reading is: each a place in a recording, and the paragraph read there. */
const pinned = (list) => (Array.isArray(list) ? list : [])
  .filter((p) => typeof p?.src === 'string' && Number.isInteger(p.frame) && p.frame >= 0 && Number.isInteger(p.block) && p.block >= 0 && p.block < MOST_BLOCKS)
  .slice(0, 500)
  .map(({ src, frame, block }) => ({ src, frame, block }));

/** The project's words, or null when it has none or they can't be read. From a book file, only where it is (`source`). */
function load(disk, project) {
  if (!disk.exists(file(project))) return null;
  try {
    const data = JSON.parse(disk.readFile(file(project)).toString('utf8'));
    if (data.format !== FORMAT || !Array.isArray(data.blocks)) return null;
    const read = Object.fromEntries(Object.entries(data.read ?? {}).slice(-500).map(([take, samples]) => [take, trace(samples)]));
    const source = typeof data.source === 'string' && data.source ? { source: data.source } : {};
    // `from`: the text file the words were read out of, so it can be opened in RT Markdown Reader.
    const from = typeof data.from === 'string' && data.from ? { from: data.from } : {};
    const pins = Object.fromEntries(Object.entries(data.pins ?? {}).slice(-500).map(([take, list]) => [take, pinned(list)]));
    return { title: String(data.title ?? '').slice(0, 120), blocks: tidy(data.blocks, false), read, ...(Object.keys(pins).length ? { pins } : {}), ...source, ...from };
  } catch { return null; }
}

/** Keep where the reading was, through one take, so its marks can be shown beside the words. */
function keepTrace(disk, project, take, samples) {
  const script = load(disk, project);
  if (!script) return;
  save(disk, project, { ...script, read: { ...script.read, [take]: trace(samples) } });
}

/** Keep the corrections made to one take; an empty list forgets them. */
function keepPins(disk, project, take, list) {
  const script = load(disk, project);
  if (!script) return;
  const pins = { ...script.pins };
  if (list.length) pins[take] = pinned(list);
  else delete pins[take];
  save(disk, project, { ...script, pins });
}

function save(disk, project, script) {
  disk.writeFileAtomic(file(project), `${JSON.stringify({ format: FORMAT, ...script }, null, 2)}\n`);
}

module.exports = { read, load, save, keepTrace, keepPins, unzip, plainBlocks, EXTENSIONS };
