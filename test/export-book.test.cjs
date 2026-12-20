'use strict';
// A ten-chapter book as chapter files: numbered, with room tone at each end, edits and effects applied, and tagged.
// The tags and lengths are read back by music-metadata (MIT), a reader we didn't write.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { tagFile } = require('../src/core/tags');
const { safeName } = require('../src/core/assemble');
const api = require('../src/main/api');
const meters = require('../src/core/meters');

const RATE = 8000;
const readTags = async (file) => (await import('music-metadata')).parseFile(file, { duration: true });
const NAMES = { opening: 'Opening credits', closing: 'Closing credits', sample: 'Retail sample', folder: 'Chapter files' };

/** A book of ten chapters, chapter n being n/2 + 1 seconds of a loud tone, with both credits and a quiet room. */
async function makeBook(platform = process.platform) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-book-'));
  const dir = path.join(root, 'The Long Road.rtaudio');
  const out = path.join(root, 'out');
  fs.mkdirSync(out);
  const choose = async (kind) => {
    if (kind === 'folder') return out;
    if (kind === 'cover') return path.join(__dirname, '..', 'build', 'icon.png');
    if (kind === 'export') return path.join(out, 'book.m4b');
    return dir;
  };
  const service = api.create({ choose, send: () => {}, keepAwake: () => () => {}, practiceDir: `${dir}-p`, platform });
  const { calls } = service;
  await calls.newProject();
  let seed = 9;
  const speak = (seconds, options = {}) => {
    calls.recStart({ sampleRate: RATE, channels: 1, ...options });
    let n = 0;
    for (let i = 0; i < seconds * 10; i++) {
      service.recChunk(Float32Array.from({ length: RATE / 10 }, () => { seed = (seed * 48271) % 2147483647; return options.room ? (seed / 2147483647 - 0.5) * 0.004 : 0.3 * Math.sin(n++ / 3); }));
    }
    return calls.recStop().takeId;
  };
  speak(6, { room: true });
  const lengths = [];
  for (let i = 1; i <= 10; i++) {
    const id = calls.chapters('add', { name: i === 7 ? 'Seven: the “odd” one?' : `Part ${i}` }).made;
    speak(i / 2 + 1, { chapter: id });
    lengths.push(i / 2 + 1);
  }
  speak(1.5, { chapter: 'opening' });
  speak(2, { chapter: 'closing' });
  calls.chapters('details', { details: { title: 'The Long Road', author: 'A. Writer', narrator: 'N. Reader', series: 'Roads, book 1' } });
  return { service, calls, dir, out, lengths };
}

test('ten chapters as files: numbered and named, room tone at both ends, edits and effects applied, tags read back', async () => {
  const { service, calls, dir, out, lengths } = await makeBook();
  let { project } = calls.state();
  assert.deepStrictEqual([project.chapters.length, project.credits.opening.seconds, project.credits.closing.seconds], [10, 1.5, 2]);
  // An edit in chapter 3 and an effect on chapter 5 must both show in their files.
  const third = project.chapters[2].clips[0].id;
  await calls.takeOpen(third);
  await calls.takeEdit(third, { type: 'delete', at: 0, length: RATE });
  const fifth = project.chapters[4].clips[0].id;
  await calls.takeOpen(fifth);
  await calls.takeEdit(fifth, { type: 'effects', effects: { eq: { highpass: false, mid: -12, midHz: 430 } } });
  lengths[2] -= 1;
  calls.chapters('sample', { sample: { chapter: project.chapters[1].id, start: 0.5, seconds: 300 } });
  assert.throws(() => calls.chapters('sample', { sample: { chapter: project.chapters[1].id, start: 0, seconds: 301 } }), /five minutes at most/);

  const options = { format: 'wav', bits: 24, sampleRate: 0, head: 1, tail: 3, sample: true, names: NAMES };
  const plan = await calls.bookExportStart(options);
  assert.strictEqual(path.basename(plan.folder), 'The Long Road - Chapter files');
  for (let i = 0; i < plan.items.length; i++) assert.strictEqual((await calls.bookExportItem(i)).done, true);
  calls.bookExportEnd();

  const expected = ['01 Opening credits.wav', '02 Part 1.wav', '03 Part 2.wav', '04 Part 3.wav', '05 Part 4.wav', '06 Part 5.wav', '07 Part 6.wav',
    '08 Seven the odd one.wav', '09 Part 8.wav', '10 Part 9.wav', '11 Part 10.wav', '12 Closing credits.wav'];
  assert.deepStrictEqual(fs.readdirSync(plan.folder).sort(), [...expected, 'Retail sample.wav']);
  const titles = ['Opening credits', ...lengths.map((_, i) => (i === 6 ? 'Seven: the “odd” one?' : `Part ${i + 1}`)), 'Closing credits'];
  const seconds = [1.5, ...lengths, 2].map((s) => s + 4);
  for (let i = 0; i < expected.length; i++) {
    const file = path.join(plan.folder, expected[i]);
    const { common, format } = await readTags(file);
    assert.deepStrictEqual([common.title, common.album, common.artist, common.composers?.[0], common.trackNumber, common.trackTotal],
      [titles[i], 'The Long Road', 'A. Writer', 'N. Reader', i + 1, 12], expected[i]);
    assert.ok(Math.abs(format.duration - seconds[i]) < 0.001, `${expected[i]}: ${format.duration} s, expected ${seconds[i]}`);
    // The first second and last three are the quiet room; the middle is the tone.
    const bytes = fs.readFileSync(file);
    const frames = bytes.readUInt32LE(40) / 3;
    const sound = Float32Array.from({ length: frames }, (_, k) => bytes.readIntLE(44 + k * 3, 3) / 8388608);
    const level = (a, b) => meters.rms([sound.subarray(a * RATE, b * RATE)]);
    assert.ok(level(0.05, 0.95) < -50 && level(0.05, 0.95) > -80, `${expected[i]} starts with room tone: ${level(0.05, 0.95)}`);
    assert.ok(meters.rms([sound.subarray(frames - 2.9 * RATE, frames - 100)]) < -50, `${expected[i]} ends with room tone`);
    if (i !== 5) assert.ok(level(1.1, 1.4) > -20, `${expected[i]} has the voice`);
    else assert.ok(level(1.1, 1.4) < -18, 'the effect on chapter 5 is in its file');
  }
  const sample = await readTags(path.join(plan.folder, 'Retail sample.wav'));
  // From half a second into chapter 2 to the end of the chapters, which is under five minutes here.
  assert.ok(Math.abs(sample.format.duration - (lengths.slice(1).reduce((a, b) => a + b, 0) - 0.5)) < 0.001);

  // A second export never writes into the first.
  const again = await calls.bookExportStart(options);
  assert.strictEqual(path.basename(again.folder), 'The Long Road - Chapter files (2)');
  calls.bookExportEnd();

  // What stops an export is said before anything is written.
  calls.chapters('add', { name: 'Empty' });
  await assert.rejects(calls.bookExportStart(options), /no recording/);
  assert.deepStrictEqual(fs.readdirSync(out).sort(), ['The Long Road - Chapter files', 'The Long Road - Chapter files (2)']);
  assert.ok(fs.readdirSync(path.join(dir, 'takes')).length >= 13);
  service.shutDown();
});

test('tags in MP3 and FLAC are read back, and the sound’s bytes aren’t touched', async () => {
  const disk = new Disk();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-tags-'));
  const tags = { title: 'Chapitre première — ü', album: 'Das Buch', author: 'Á. Ûthor', narrator: 'Ñ. Reader', series: 'Series 2', track: 3, tracks: 12 };
  for (const format of ['mp3', 'flac']) {
    const original = fs.readFileSync(path.join(__dirname, 'fixtures', 'audio', `tone.${format}`));
    const file = path.join(dir, `a.${format}`);
    fs.writeFileSync(file, original);
    const before = await readTags(file);
    tagFile(disk, file, format, tags);
    const { common, format: info } = await readTags(file);
    assert.deepStrictEqual([common.title, common.album, common.artist, common.albumArtist, common.composers?.[0], common.trackNumber, common.trackTotal, common.genres?.[0]],
      [tags.title, tags.album, tags.author, tags.author, tags.narrator, 3, 12, 'Audiobook'], format);
    assert.ok(Math.abs(info.duration - before.format.duration) < 0.03, `${format}: the same length`);
    const tagged = fs.readFileSync(file);
    // The audio is the end of both files, byte for byte: all of the MP3, and everything after a FLAC's descriptions.
    let from = 0;
    if (format === 'flac') {
      from = 4;
      for (let last = false; !last; from += 4 + original.readUIntBE(from + 1, 3)) last = !!(original[from] & 0x80);
    }
    const sound = original.subarray(from);
    assert.ok(tagged.subarray(tagged.length - sound.length).equals(sound), `${format}: the sound is as it was`);
    assert.ok(!fs.existsSync(`${file}.tagged`));
  }
});

test('names are made safe for every system’s files', () => {
  assert.strictEqual(safeName('Seven: the "odd" one?  <x> | y*'), 'Seven the odd one x y');
  assert.strictEqual(safeName('../../etc/passwd'), '.. .. etc passwd');
  assert.strictEqual(safeName('CON'), 'Chapter');
  assert.strictEqual(safeName('ends with dots...'), 'ends with dots');
  assert.strictEqual(safeName('   '), 'Chapter');
});

test('ten chapters as one .m4b: offered on Windows and Mac only, chapter names and times right, cover and tags in', async () => {
  const { readAdts, FRAME } = require('../src/core/m4b');
  const tone = readAdts(fs.readFileSync(path.join(__dirname, 'fixtures', 'audio', 'tone.aac')));
  const { service: linux, calls: onLinux } = await makeBook('linux');
  assert.strictEqual(onLinux.state().project.audiobooks, false);
  await assert.rejects(onLinux.m4bStart({ kbps: 128, sampleRate: 44100, head: 1, tail: 3, names: NAMES }), /Windows and Mac only/);
  linux.shutDown();

  const { service, calls, out, lengths } = await makeBook('win32');
  const picture = fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.png'));
  const { project } = await calls.coverPick();
  assert.deepStrictEqual([project.audiobooks, project.cover], [true, { file: 'cover.png', width: 512, height: 512 }]);
  const job = await calls.m4bStart({ kbps: 128, sampleRate: 44100, head: 1, tail: 3, names: NAMES });
  assert.deepStrictEqual([job.sampleRate, job.channels], [44100, 1]);
  // The window's part, with the test frames standing in for the system's encoder.
  let samples = 0;
  for (let piece = await calls.m4bNext(); piece; piece = await calls.m4bNext()) samples += piece.length;
  for (let i = 0; i < Math.ceil((samples + 1024) / FRAME) + 1; i++) calls.m4bFrame(tone.frames[i % tone.frames.length], tone.config);
  const made = calls.m4bFinish(1024);

  const seconds = [1.5, ...lengths, 2].map((s) => s + 4);
  const starts = seconds.map((_, i) => seconds.slice(0, i).reduce((a, b) => a + b, 0));
  const { common, format } = await (await import('music-metadata')).parseFile(made.file, { duration: true, includeChapters: true });
  const titles = ['Opening credits', ...lengths.map((_, i) => (i === 6 ? 'Seven: the “odd” one?' : `Part ${i + 1}`)), 'Closing credits'];
  assert.deepStrictEqual(format.chapters.map((c) => c.title), titles);
  format.chapters.forEach((c, i) => assert.ok(Math.abs(c.start / (c.timeScale ?? 1000) - starts[i]) < 0.005, `${titles[i]} at ${c.start / (c.timeScale ?? 1000)}, expected ${starts[i]}`));
  assert.ok(Math.abs(format.duration - (starts.at(-1) + seconds.at(-1))) < 0.05);
  assert.deepStrictEqual([common.album, common.artist, common.composers?.[0]], ['The Long Road', 'A. Writer', 'N. Reader']);
  assert.ok(Buffer.from(common.picture[0].data).equals(picture), 'the cover, byte for byte');
  service.shutDown();
});

test('a book’s file names are plain ASCII in every language: accents folded, apostrophes dropped (ACX takes only standard US letters)', () => {
  const { chapterFiles, sampleFile } = require('../src/core/assemble');
  const { exportName } = require('../src/core/file-names');
  const book = { chapters: [{ id: 'a', name: 'Capítulo uno' }, { id: 'b', name: 'Über Straße: l’été?' }, { id: 'c', name: 'Глава 3' }], section: () => ({ clips: [1] }) };
  const words = require('../src/core/words').load(new (require('../src/core/disk').Disk)()).book;
  const plain = /^[A-Za-z0-9 _-]+\.[A-Za-z0-9]+$/;
  ['en', 'es', 'fr', 'de'].forEach((lang, i) => {
    const names = { opening: words.opening[i], closing: words.closing[i], sample: words.sample[i], folder: 'x' };
    const files = chapterFiles(book, { names, extension: 'mp3' });
    for (const f of files) assert.match(f.file, plain, `${lang}: ${f.file}`);
    assert.match(sampleFile(names.sample, 'mp3'), plain, `${lang}: the sample`);
  });
  const es = chapterFiles(book, { names: { opening: words.opening[1], closing: words.closing[1] }, extension: 'mp3' }).map((f) => f.file);
  assert.deepStrictEqual(es, ['01 Creditos iniciales.mp3', '02 Capitulo uno.mp3', '03 Uber Strasse lete.mp3', '04 Chapter 4.mp3', '05 Creditos finales.mp3']);
  assert.strictEqual(exportName('Générique d’ouverture', 'x'), 'Generique douverture');
  assert.strictEqual(exportName('Générique d\'ouverture', 'x'), 'Generique douverture');
  assert.strictEqual(sampleFile('Hörprobe', 'mp3'), 'Horprobe.mp3');
  assert.strictEqual(exportName('Muestra para la tienda', 'x'), 'Muestra para la tienda');
  assert.strictEqual(exportName('00_Opening Credits', 'x'), '00_Opening Credits', 'ACX’s own example names stay as they are');
  assert.strictEqual(exportName('CON', 'Chapter 2'), 'Chapter 2');
  assert.strictEqual(exportName('???', 'Chapter 2'), 'Chapter 2');
});
