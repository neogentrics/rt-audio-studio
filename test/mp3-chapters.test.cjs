'use strict';
// MP3 chapters and tags (v1.4): the chapters, cover and notes written into an MP3 so podcast players show them.
// They are written here from the ID3v2 chapter addendum, with no library, so they are read back by two readers we
// didn't write: music-metadata (MIT) everywhere, and FFmpeg's ffprobe where it is installed (it must be on Linux).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Disk } = require('../src/core/disk');
const { tagFile } = require('../src/core/tags');

const disk = new Disk();
const TONE = fs.readFileSync(path.join(__dirname, 'fixtures', 'audio', 'tone.mp3'));
const readTags = async (file) => (await import('music-metadata')).parseFile(file, { duration: true });
const CHAPTERS = [
  { title: 'Intro', start: 0, end: 2 },
  { title: 'Why we started — ü 日本語', start: 2, end: 7.5 },
  { title: 'The numbers', start: 7.5, end: 3725.25 },
  { title: 'Outro', start: 3725.25, end: 3740 },
];

const probe = spawnSync('ffprobe', ['-version'], { encoding: 'utf8' });
const HAVE_FFPROBE = probe.status === 0;
const ffprobe = (file) => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_chapters', '-show_format', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout);

function tagged(input, cover = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-chap-'));
  const file = path.join(dir, 'episode.mp3');
  fs.writeFileSync(file, TONE);
  tagFile(disk, file, 'mp3', input, cover);
  return file;
}

test('chapters, notes, genre and cover are in the MP3, as music-metadata reads them', async () => {
  const png = fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.png'));
  const file = tagged({ title: 'Episode 9', album: 'Our Show', author: 'Sam Host', genre: 'Podcast', notes: 'In this one:\n- a thing — ü', chapters: CHAPTERS }, { mime: 'image/png', data: png });
  const { common, native } = await readTags(file);
  assert.deepStrictEqual([common.title, common.album, common.artist, common.genres?.[0]], ['Episode 9', 'Our Show', 'Sam Host', 'Podcast']);
  assert.strictEqual(native['ID3v2.3'].find((f) => f.id === 'COMM').value.text, 'In this one:\n- a thing — ü');
  assert.ok(Buffer.from(common.picture[0].data).equals(png), 'the cover');
  const frames = native['ID3v2.3'];
  const toc = frames.find((f) => f.id === 'CTOC').value;
  assert.deepStrictEqual([toc.flags, toc.childElementIds], [{ topLevel: true, ordered: true }, ['chp0', 'chp1', 'chp2', 'chp3']]);
  const chap = frames.filter((f) => f.id === 'CHAP').map((f) => [f.value.label, f.value.info.startTime, f.value.info.endTime]);
  assert.deepStrictEqual(chap, [['chp0', 0, 2000], ['chp1', 2000, 7500], ['chp2', 7500, 3725250], ['chp3', 3725250, 3740000]]);
});

test('ffprobe, a different tool, reads the same chapters, with their titles', { skip: !HAVE_FFPROBE && !process.env.RTAS_REQUIRE_FFPROBE && 'ffprobe is not installed here' }, () => {
  assert.ok(HAVE_FFPROBE, 'ffprobe is required here (RTAS_REQUIRE_FFPROBE is set) and is not installed');
  const file = tagged({ title: 'Episode 9', album: 'Our Show', author: 'Sam Host', genre: 'Podcast', notes: 'Notes — ü', chapters: CHAPTERS });
  const out = ffprobe(file);
  assert.deepStrictEqual(out.chapters.map((c) => [c.tags.title, Number(c.start_time), Number(c.end_time)]),
    CHAPTERS.map((c) => [c.title, c.start, c.end]));
  assert.deepStrictEqual([out.format.tags.title, out.format.tags.album, out.format.tags.artist, out.format.tags.genre], ['Episode 9', 'Our Show', 'Sam Host', 'Podcast']);
  // Newer FFmpeg versions name a comment by its language too (`comment-eng`), so any tag that starts with "comment" will do.
  const comments = Object.entries(out.format.tags).filter(([key]) => key.startsWith('comment')).map(([, value]) => value);
  assert.deepStrictEqual(comments, ['Notes — ü'], JSON.stringify(out.format.tags));
  // The tone still decodes cleanly end to end: the tag didn't touch the sound.
  const decode = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' });
  assert.strictEqual(decode.stderr.trim(), '');
});

test('the sound is as it was, nothing is added for a file with no chapters, and a book’s tags are as they were', async () => {
  const file = tagged({ title: 'Episode 9', chapters: CHAPTERS });
  assert.ok(fs.readFileSync(file).subarray(-TONE.length).equals(TONE), 'the MP3 is the end of the file, byte for byte');
  const plain = tagged({ title: 'Chapter 1', album: 'Book', author: 'A', narrator: 'N', track: 1, tracks: 3 });
  const { common, native } = await readTags(plain);
  assert.strictEqual(common.genres?.[0], 'Audiobook');
  assert.ok(!native['ID3v2.3'].some((f) => ['CHAP', 'CTOC', 'COMM'].includes(f.id)));
  assert.strictEqual(common.composers?.[0], 'N');
});

test('chapters with no title still get one, and the longest list the format holds stays in order', async () => {
  const many = Array.from({ length: 255 }, (_, i) => ({ title: i % 7 ? `Part ${i + 1}` : '', start: i * 10, end: (i + 1) * 10 }));
  const file = tagged({ title: 'Long', chapters: many });
  const { native } = await readTags(file);
  const chap = native['ID3v2.3'].filter((f) => f.id === 'CHAP').map((f) => f.value.info.startTime);
  assert.strictEqual(chap.length, 255);
  assert.deepStrictEqual(chap, many.map((c) => c.start * 1000));
  assert.strictEqual(native['ID3v2.3'].find((f) => f.id === 'CTOC').value.childElementIds.length, 255);
  // The table of contents counts in one byte, so a 256th chapter is refused, not written wrongly.
  assert.throws(() => tagged({ title: 'Too long', chapters: [...many, { title: 'x', start: 2550, end: 2560 }] }), /1 to 255 chapters/);
  // A chapter that ends before it starts is held to a length of nothing, not written backwards.
  const backwards = tagged({ title: 'B', chapters: [{ title: 'x', start: 5, end: 2 }] });
  const b = (await readTags(backwards)).native['ID3v2.3'].find((f) => f.id === 'CHAP').value.info;
  assert.deepStrictEqual([b.startTime, b.endTime], [5000, 5000]);
});
