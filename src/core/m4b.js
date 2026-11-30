'use strict';
// The audiobook file (v1.3): one .m4b, which is an MP4 holding AAC sound, with chapters, a cover and tags. Written
// here from the published layouts (ISO 14496-12 and -14, QuickTime's chapter track, Nero's chapter list and the
// iTunes tags), with no library. It encodes nothing: the AAC frames come from the system's own encoder.
//
// Chapters are written both ways players look for them: a text track the sound points to, and a "chpl" list. The sound
// goes to disk as it arrives, and the tables that describe it are written after it.
const { GENRE } = require('./tags');

const FRAME = 1024;                       // samples in an AAC frame
const MOVIE = 1000;                       // the movie's and the chapter track's clock: thousandths of a second
const PER_CHUNK = 43;                     // about a second of frames in each chunk
const MAX = 0xffffffff;
const MAX_CHAPTERS = 255;

const u8 = (...v) => Buffer.from(v);
const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16BE(v); return b; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0); return b; };
const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(v)); return b; };
const zero = (n) => Buffer.alloc(n);
const text = (s) => Buffer.from(s, 'latin1');
const box = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), text(type), body]); };
const full = (type, version, flags, ...parts) => box(type, u32((version << 24) | flags), ...parts);
const table = (type, rows, ...before) => full(type, 0, 0, ...before, u32(rows.length), ...rows);
const MATRIX = Buffer.concat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);

// ---- The sound's description ----

const descriptor = (tag, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u8(tag, 0x80, 0x80, 0x80, body.length), body]); };
function esds(config, bitrate) {
  const decoder = descriptor(4, u8(0x40, 0x15, 0, 0, 0), u32(bitrate), u32(bitrate), descriptor(5, Buffer.from(config)));
  return full('esds', 0, 0, descriptor(3, u16(0), u8(0), decoder, descriptor(6, u8(2))));
}
const mp4a = ({ sampleRate, channels, config, bitrate }) =>
  box('mp4a', zero(6), u16(1), zero(8), u16(channels), u16(16), u32(0), u16(sampleRate), u16(0), esds(config, bitrate));
// QuickTime's plain text description, as chapter tracks use it.
const textEntry = () => box('text', zero(6), u16(1), u32(0), u32(1), zero(6), zero(8), zero(8), u16(0), u16(0), u8(0), u16(0), zero(6), u8(0));

const dataInfo = () => box('dinf', table('dref', [full('url ', 0, 1)]));
const handler = (type, name) => full('hdlr', 0, 0, u32(0), text(type), zero(12), text(`${name}\0`));
const header = (id, duration, flags, volume) => full('tkhd', 0, flags, u32(0), u32(0), u32(id), u32(0), u32(duration), zero(8), u16(0), u16(0), u16(volume), u16(0), MATRIX, u32(0), u32(0));
const mediaHeader = (clock, duration) => full('mdhd', 0, 0, u32(0), u32(0), u32(clock), u32(duration), u16(0x55c4), u16(0));   // language "und"

/** The tables for samples laid out in chunks: each run is { offset, sizes }. */
function sampleTables(entry, timing, chunks) {
  const stsc = [];
  chunks.forEach((c, i) => { if (!i || c.sizes.length !== chunks[i - 1].sizes.length) stsc.push(Buffer.concat([u32(i + 1), u32(c.sizes.length), u32(1)])); });
  const sizes = chunks.flatMap((c) => c.sizes);
  return box('stbl', table('stsd', [entry]), table('stts', timing.map(([count, delta]) => Buffer.concat([u32(count), u32(delta)]))),
    table('stsc', stsc), full('stsz', 0, 0, u32(0), u32(sizes.length), ...sizes.map(u32)), table('stco', chunks.map((c) => u32(c.offset))));
}

// ---- Tags ----

const item = (name, type, payload) => box(name, box('data', u32(type), u32(0), payload));
const words = (name, value) => (value ? [item(name, 1, Buffer.from(value, 'utf8'))] : []);
const own = (name, value) => (value ? [box('----', full('mean', 0, 0, text('com.apple.iTunes')), full('name', 0, 0, text(name)), box('data', u32(1), u32(0), Buffer.from(value, 'utf8')))] : []);

function metadata({ title, author, narrator, series }, cover) {
  const list = [
    ...words('©nam', title), ...words('©alb', title), ...words('©ART', author), ...words('aART', author),
    ...words('©wrt', narrator), ...words('©gen', GENRE), ...words('©too', 'RT Audio Studio'),
    ...own('NARRATOR', narrator), ...own('SERIES', series),
    item('stik', 21, u8(2)),                 // an audiobook
    ...(cover ? [item('covr', cover.mime === 'image/png' ? 14 : 13, cover.data)] : []),
  ];
  return full('meta', 0, 0, handler('mdir', ''), box('ilst', ...list));
}

/** Nero's chapter list: each chapter's start, in ten-millionths of a second, and its name. */
function chapterList(chapters, rate) {
  return full('chpl', 1, 0, u32(0), u8(chapters.length), ...chapters.map((c) => {
    let name = Buffer.from(c.title, 'utf8');
    // At most 255 bytes, cut between characters.
    if (name.length > 255) { let n = 255; while ((name[n] & 0xc0) === 0x80) n--; name = name.subarray(0, n); }
    return Buffer.concat([u64(Math.round((c.start * 1e7) / rate)), u8(name.length), name]);
  }));
}

/** Writes one .m4b to `out`, an OutputFile. `config` is the AAC AudioSpecificConfig that came with the first frame. */
class M4bWriter {
  constructor(out, { sampleRate, channels, config, bitrate }) {
    if (![44100, 48000].includes(sampleRate) || ![1, 2].includes(channels)) throw new Error('An audiobook file is mono or stereo at 44.1 or 48 kHz');
    if (!config?.length || config.length > 100) throw new Error('The encoder didn’t describe the sound it made');
    this.out = out;
    this.audio = { sampleRate, channels, config, bitrate };
    this.sizes = [];
    this.chunks = [];
    const ftyp = box('ftyp', text('M4B '), u32(0), text('M4B M4A mp42isom'));
    out.write(0, ftyp);
    this.dataAt = ftyp.length;
    out.write(this.dataAt, Buffer.concat([u32(0), text('mdat')]));
  }

  frame(bytes) {
    if (this.sizes.length % PER_CHUNK === 0) this.chunks.push({ offset: this.out.handle.size, sizes: [] });
    if (this.out.handle.size + bytes.length > MAX - (1 << 24)) throw new Error('This book is too long for one audiobook file, which stops at 4 GB');
    this.out.write(this.out.handle.size, bytes);
    this.sizes.push(bytes.length);
    this.chunks[this.chunks.length - 1].sizes.push(bytes.length);
  }

  /**
   * `frames` is how many samples of sound went into the encoder, and `delay` how many it put before them, which players
   * are told to skip. `chapters` are { title, start }, the start counted in those samples.
   */
  finish({ frames, delay = 0, chapters, tags, cover = null }) {
    const { sampleRate } = this.audio;
    if (!chapters.length || chapters.length > MAX_CHAPTERS) throw new Error('An audiobook file holds from 1 to 255 chapters');
    if (this.sizes.length * FRAME < frames + delay) throw new Error('The encoder gave back less sound than it was given');
    const ms = (samples) => Math.round((samples * MOVIE) / sampleRate);
    const length = ms(frames);
    // The chapter names, as the text track's samples.
    const named = chapters.map((c) => {
      const name = Buffer.from(c.title, 'utf8').subarray(0, 1000);
      return Buffer.concat([u16(name.length), name, box('encd', u32(0x100))]);
    });
    const textChunks = named.map((sample) => {
      const offset = this.out.handle.size;
      this.out.write(offset, sample);
      return { offset, sizes: [sample.length] };
    });
    this.out.write(this.dataAt, u32(this.out.handle.size - this.dataAt));

    const durations = chapters.map((c, i) => [1, ms(i + 1 < chapters.length ? chapters[i + 1].start : frames) - ms(c.start)]);
    if (chapters[0].start !== 0 || durations.some(([, d]) => d <= 0)) throw new Error('The chapters are out of order');

    const sound = box('trak',
      header(1, length, 3, 0x100),
      box('tref', box('chap', u32(2))),
      box('edts', table('elst', [Buffer.concat([u32(length), u32(delay), u32(0x10000)])])),
      box('mdia', mediaHeader(sampleRate, this.sizes.length * FRAME), handler('soun', 'Sound'),
        box('minf', full('smhd', 0, 0, u32(0)), dataInfo(), sampleTables(mp4a(this.audio), [[this.sizes.length, FRAME]], this.chunks))));
    const gmhd = box('gmhd', full('gmin', 0, 0, u16(0x40), u16(0x8000), u16(0x8000), u16(0x8000), u16(0), u16(0)), box('text', MATRIX));
    const names = box('trak',
      header(2, length, 2, 0),
      box('mdia', mediaHeader(MOVIE, length), handler('text', 'Chapters'),
        box('minf', gmhd, dataInfo(), sampleTables(textEntry(), durations, textChunks))));
    const moov = box('moov',
      full('mvhd', 0, 0, u32(0), u32(0), u32(MOVIE), u32(length), u32(0x10000), u16(0x100), zero(10), MATRIX, zero(24), u32(3)),
      sound, names,
      box('udta', metadata(tags, cover), chapterList(chapters, sampleRate)));
    this.out.write(this.out.handle.size, moov);
  }
}

/** The AAC frames of an ADTS stream and the configuration its headers describe. For tests and the dev machine's checks. */
function readAdts(bytes) {
  const frames = [];
  let config = null;
  for (let at = 0; at + 7 <= bytes.length;) {
    if (bytes[at] !== 0xff || (bytes[at + 1] & 0xf6) !== 0xf0) throw new Error('Not an ADTS stream');
    const head = bytes[at + 1] & 1 ? 7 : 9;
    const length = ((bytes[at + 3] & 3) << 11) | (bytes[at + 4] << 3) | (bytes[at + 5] >> 5);
    const type = (bytes[at + 2] >> 6) + 1;
    const rate = (bytes[at + 2] >> 2) & 15;
    const channels = ((bytes[at + 2] & 1) << 2) | (bytes[at + 3] >> 6);
    config ??= u8((type << 3) | (rate >> 1), ((rate & 1) << 7) | (channels << 3));
    frames.push(bytes.subarray(at + head, at + length));
    at += length;
  }
  return { frames, config };
}

module.exports = { M4bWriter, readAdts, FRAME, MAX_CHAPTERS };
