'use strict';
// The .m4b writer, on every system: ten chapters, their names and times, the tags and the cover, read back by
// music-metadata, a reader we didn't write. The AAC frames are a short test tone made once by FFmpeg and repeated:
// on a Windows or Mac computer the app's frames come from the system's own encoder.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { OutputFile } = require('../src/core/export');
const { M4bWriter, readAdts, FRAME } = require('../src/core/m4b');
const { readCover } = require('../src/core/cover');

const RATE = 44100;
const tone = readAdts(fs.readFileSync(path.join(__dirname, 'fixtures', 'audio', 'tone.aac')));
const PNG = fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.png'));
const TAGS = { title: 'The Long Road — ü', author: 'Á. Writer', narrator: 'N. Reader', series: 'Roads, book 1' };

/** An .m4b of `frames` frames with these chapters. */
function make(chapters, count, delay = 1024) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-m4b-')), 'book.m4b');
  const out = new OutputFile(new Disk(), file);
  const writer = new M4bWriter(out, { sampleRate: RATE, channels: 1, config: tone.config, bitrate: 96000 });
  for (let i = 0; i < count; i++) writer.frame(tone.frames[i % tone.frames.length]);
  writer.finish({ frames: count * FRAME - delay, delay, chapters, tags: TAGS, cover: readCover(PNG) });
  out.finish();
  return file;
}
const TEN = Array.from({ length: 10 }, (_, i) => ({ title: i === 6 ? 'Seven: the “odd” one?' : `Part ${i + 1}`, start: i * 90000 + (i ? i * 777 : 0) }));

test('ten chapters: names and start times, tags and cover, read back', async () => {
  const file = make(TEN, 1100);
  const { common, format } = await (await import('music-metadata')).parseFile(file, { duration: true, includeChapters: true });
  assert.deepStrictEqual([common.title, common.album, common.artist, common.albumartist ?? common.albumArtist, common.composers?.[0]],
    [TAGS.title, TAGS.title, TAGS.author, TAGS.author, TAGS.narrator]);
  assert.ok(common.picture?.[0] && Buffer.from(common.picture[0].data).equals(PNG), 'the cover, byte for byte');
  assert.ok(Math.abs(format.duration - (1100 * FRAME - 1024) / RATE) < 0.05, `${format.duration} s`);
  assert.deepStrictEqual(format.chapters.map((c) => c.title), TEN.map((c) => c.title));
  for (const [i, c] of format.chapters.entries()) {
    const seconds = c.start / (c.timeScale ?? 1000);
    assert.ok(Math.abs(seconds - TEN[i].start / RATE) < 0.002, `chapter ${i + 1} starts at ${seconds}`);
  }
});

test('the same sound gives the same file, and what can’t be right is refused', () => {
  assert.ok(fs.readFileSync(make(TEN, 1000)).equals(fs.readFileSync(make(TEN, 1000))));
  assert.throws(() => make([], 100), /1 to 255 chapters/);
  assert.throws(() => make([{ title: 'a', start: 0 }, { title: 'b', start: 0 }], 100), /out of order/);
  assert.throws(() => make(TEN, 10), /less sound|out of order/);
});

test('a cover is a JPEG or a PNG by what’s inside it', () => {
  const png = readCover(PNG);
  assert.deepStrictEqual([png.mime, png.width, png.height], ['image/png', 512, 512]);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 2, 0x58, 1, 0x90, 3, 0, 0, 0, 0]);
  assert.deepStrictEqual([readCover(jpeg).mime, readCover(jpeg).width, readCover(jpeg).height], ['image/jpeg', 400, 600]);
  for (const bad of [Buffer.from('<svg/>'), Buffer.alloc(100), Buffer.from('GIF89a'.padEnd(40, 'x'))]) assert.throws(() => readCover(bad), /JPEG or PNG/);
});
