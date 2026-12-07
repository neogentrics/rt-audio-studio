'use strict';
// Tags (v1.3): the book's title, author, narrator, series and cover, and each file's own title and number, written into
// finished files. Written here from the published layouts, with no library: ID3v2.3 for MP3 (and inside WAV, in an
// "id3 " chunk, beside a LIST INFO chunk), and Vorbis comments with a PICTURE block for FLAC.
//
// Where audiobook programs differ about where the narrator goes, it's put in the composer's place, which several read
// as the narrator, and also under its own name.

const GENRE = 'Audiobook';
const MAX_CHAPTERS = 255;
const SOFTWARE = 'RT Audio Studio';

/** The fields a file gets, from the book's details and the file's own. Empty ones are left out. */
function fields({ title, album, author, narrator, series, track, tracks, genre, notes, chapters }) {
  const text = (v) => String(v ?? '').trim();
  return { title: text(title), album: text(album), author: text(author), narrator: text(narrator), series: text(series), track, tracks, genre: text(genre) || GENRE, notes: text(notes), chapters: chapters ?? [] };
}

// ---- ID3v2.3 ----

const utf16 = (s) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
function frame(id, body) {
  const head = Buffer.alloc(10);
  head.write(id, 0, 'ascii');
  head.writeUInt32BE(body.length, 4);
  return Buffer.concat([head, body]);
}
const textFrame = (id, value) => frame(id, Buffer.concat([Buffer.from([1]), utf16(value)]));
const userFrame = (name, value) => frame('TXXX', Buffer.concat([Buffer.from([1]), utf16(name), Buffer.from([0, 0]), utf16(value)]));
/** A comment: language, an empty short description, then the text. Players show it as the episode's notes. */
const commentFrame = (value) => frame('COMM', Buffer.concat([Buffer.from([1]), Buffer.from('eng', 'latin1'), utf16(''), Buffer.from([0, 0]), utf16(value)]));

/**
 * Chapters, as the ID3v2 chapter addendum lays them out: one CHAP frame for each, with its start and end in
 * milliseconds and its title, and a table of contents frame that lists them in order. The byte offsets are left at
 * "not used" (all ones), as the addendum says for a time-based file.
 */
function chapterFrames(chapters) {
  // The table of contents counts its entries in one byte.
  if (chapters.length > MAX_CHAPTERS) throw new Error('An MP3 file holds from 1 to 255 chapters');
  const ms = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(Math.max(0, Math.min(0xfffffffe, Math.round(n)))); return b; };
  const ids = chapters.map((_, i) => `chp${i}`);
  const toc = frame('CTOC', Buffer.concat([Buffer.from('toc\0', 'latin1'), Buffer.from([0x03, ids.length]), ...ids.map((id) => Buffer.from(`${id}\0`, 'latin1'))]));
  const each = chapters.map((c, i) => frame('CHAP', Buffer.concat([
    Buffer.from(`${ids[i]}\0`, 'latin1'), ms(c.start * 1000), ms(Math.max(c.end, c.start) * 1000), Buffer.alloc(8, 0xff),
    textFrame('TIT2', String(c.title ?? '').trim() || String(i + 1)),
  ])));
  return [toc, ...each];
}

function pictureFrame({ mime, data }) {
  // Text in Latin-1, then picture type 3, the front cover, with no description.
  return frame('APIC', Buffer.concat([Buffer.from([0]), Buffer.from(`${mime}\0`, 'latin1'), Buffer.from([3, 0]), data]));
}

function id3(input, cover = null) {
  const f = fields(input);
  const frames = [];
  const add = (id, value) => { if (value) frames.push(textFrame(id, value)); };
  add('TIT2', f.title);
  add('TALB', f.album);
  add('TPE1', f.author);
  add('TPE2', f.author);
  add('TCOM', f.narrator);
  if (f.track) add('TRCK', f.tracks ? `${f.track}/${f.tracks}` : String(f.track));
  add('TCON', f.genre);
  add('TSSE', SOFTWARE);
  if (f.notes) frames.push(commentFrame(f.notes));
  if (f.narrator) frames.push(userFrame('NARRATOR', f.narrator));
  if (f.series) frames.push(userFrame('SERIES', f.series));
  if (cover) frames.push(pictureFrame(cover));
  if (f.chapters.length) frames.push(...chapterFrames(f.chapters));
  const body = Buffer.concat(frames);
  const head = Buffer.alloc(10);
  head.write('ID3', 0, 'ascii');
  head[3] = 3;
  for (let i = 0; i < 4; i++) head[6 + i] = (body.length >> (7 * (3 - i))) & 0x7f;
  return Buffer.concat([head, body]);
}

// ---- FLAC ----

function vorbisComment(input) {
  const f = fields(input);
  const list = [['TITLE', f.title], ['ALBUM', f.album], ['ARTIST', f.author], ['ALBUMARTIST', f.author], ['COMPOSER', f.narrator],
    ['NARRATOR', f.narrator], ['SERIES', f.series], ['TRACKNUMBER', f.track ? String(f.track) : ''], ['TRACKTOTAL', f.tracks ? String(f.tracks) : ''], ['GENRE', f.genre]]
    .filter(([, v]) => v).map(([k, v]) => Buffer.from(`${k}=${v}`, 'utf8'));
  const sized = (b) => { const n = Buffer.alloc(4); n.writeUInt32LE(b.length); return Buffer.concat([n, b]); };
  const count = Buffer.alloc(4);
  count.writeUInt32LE(list.length);
  return Buffer.concat([sized(Buffer.from(SOFTWARE)), count, ...list.map(sized)]);
}

function flacPicture({ mime, data, width = 0, height = 0 }) {
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; };
  return Buffer.concat([u32(3), u32(mime.length), Buffer.from(mime, 'ascii'), u32(0), u32(width), u32(height), u32(24), u32(0), u32(data.length), data]);
}

/** The new metadata of a FLAC file, and where its sound begins in the old one. */
function flacHeader(handle, input, cover) {
  if (handle.readAt(0, 4).toString('ascii') !== 'fLaC') throw new Error('The exported file isn’t the FLAC file it should be');
  let at = 4;
  const kept = [];
  for (let last = false; !last;) {
    const head = handle.readAt(at, 4);
    last = !!(head[0] & 0x80);
    const type = head[0] & 0x7f;
    const length = head.readUIntBE(1, 3);
    // Comments, pictures and padding are replaced. Everything else, the stream's own description first, is kept.
    if (type !== 4 && type !== 6 && type !== 1) kept.push([type, handle.readAt(at + 4, length)]);
    at += 4 + length;
  }
  const blocks = [...kept, [4, vorbisComment(input)], ...(cover ? [[6, flacPicture(cover)]] : [])];
  const out = [Buffer.from('fLaC')];
  blocks.forEach(([type, body], i) => {
    const head = Buffer.alloc(4);
    head[0] = type | (i === blocks.length - 1 ? 0x80 : 0);
    head.writeUIntBE(body.length, 1, 3);
    out.push(head, body);
  });
  return { header: Buffer.concat(out), soundAt: at };
}

// ---- WAV ----

function riffChunk(id, body) {
  const head = Buffer.alloc(8);
  head.write(id, 0, 'ascii');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]);
}

function wavTags(input, cover) {
  const f = fields(input);
  const info = [['INAM', f.title], ['IPRD', f.album], ['IART', f.author], ['ICMT', f.narrator ? `Narrator: ${f.narrator}` : ''], ['ITRK', f.track ? String(f.track) : ''], ['IGNR', f.genre], ['ISFT', SOFTWARE]]
    .filter(([, v]) => v).map(([id, v]) => riffChunk(id, Buffer.from(`${v}\0`, 'utf8')));
  return Buffer.concat([riffChunk('LIST', Buffer.concat([Buffer.from('INFO'), ...info])), riffChunk('id3 ', id3(input, cover))]);
}

const PIECE = 1 << 20;

/**
 * Write the tags into a finished file that's still beside its real name. The sound is copied a piece at a time, as it
 * is, into a new file, which then takes the old one's place.
 */
function tagFile(disk, file, format, input, cover = null) {
  const source = disk.open(file);
  const temp = `${file}.tagged`;
  if (disk.exists(temp)) disk.remove(temp);
  const out = disk.open(temp, { create: true });
  const copy = (from, to) => { for (let at = from; at < to; at += PIECE) out.append(source.readAt(at, Math.min(PIECE, to - at))); };
  try {
    if (format === 'mp3') {
      out.append(id3(input, cover));
      copy(0, source.size);
    } else if (format === 'flac') {
      const { header, soundAt } = flacHeader(source, input, cover);
      out.append(header);
      copy(soundAt, source.size);
    } else {
      const extra = wavTags(input, cover);
      if (source.size + extra.length > 0xffffffff) throw new Error('This take is too long for one WAV file, which stops at 4 GB. Export it as FLAC.');
      copy(0, source.size);
      out.append(extra);
      const size = Buffer.alloc(4);
      size.writeUInt32LE(out.size - 8);
      out.writeAt(4, size);
    }
    out.sync();
    out.close();
    source.close();
    disk.rename(temp, file);
  } catch (err) {
    try { out.close(); } catch { /* already closed */ }
    try { source.close(); } catch { /* already closed */ }
    disk.remove(temp);
    throw err;
  }
}

module.exports = { tagFile, id3, vorbisComment, wavTags, GENRE, MAX_CHAPTERS };
