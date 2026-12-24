'use strict';
// Music behind the talking (#61) and the sounds to start from (#64). The talking is a tone with quiet stretches in it and
// the music another tone, so this proves where the music is low, where it comes up and where it gets out of the way.
// Whether it sounds pleasant is for a person to say.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project } = require('../src/core/project');
const { RecordSession } = require('../src/core/record-session');
const { Book } = require('../src/core/book');
const show = require('../src/core/show');
const episode = require('../src/core/episode');
const bed = require('../src/core/bed');
const sounds = require('../src/core/sounds');
const { MemoryReader } = require('../src/core/bumpers');

const disk = new Disk();
const RATE = 48000;
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-bed-'));

/** A take of `parts`: [seconds, loudness, hz] one after another. */
function record(project, parts) {
  const session = new RecordSession({ project, sampleRate: RATE, channels: 1, source: 'recorded' });
  for (const [seconds, loud, hz] of parts) {
    const piece = new Float32Array(Math.round(seconds * RATE));
    for (let i = 0; i < piece.length; i++) piece[i] = loud * Math.sin((2 * Math.PI * hz * i) / RATE);
    session.add(piece);
  }
  const done = session.finish();
  done.cache?.close();
  return done.take;
}

/** How loud `hz` is in the 0.1 s from `at` seconds. */
function heard(samples, at, hz) {
  const from = Math.round(at * RATE);
  const n = RATE / 10;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    re += samples[from + i] * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += samples[from + i] * Math.sin((2 * Math.PI * hz * i) / RATE);
  }
  return (2 * Math.hypot(re, im)) / n;
}

/** An episode of two segments, each 6 s of talking, 4 s of quiet, 4 s of talking. */
async function makeEpisode({ music = true } = {}) {
  const dir = path.join(folder(), 'Show.rtshow');
  const project = Project.create(disk, dir, { name: 'Show' });
  show.makeShow(disk, project);
  const book = Book.load(disk, project);
  if (music) book.addTake('bed', record(project, [[3, 0.6, 500]]).id);
  const ep = await show.newEpisode(disk, dir, path.join(folder(), 'Episode.rtaudio'));
  const eb = Book.load(disk, ep);
  for (const name of ['One', 'Two']) eb.addTake(eb.addChapter(name), record(ep, [[6, 0.1, 220], [4, 0, 220], [4, 0.1, 220]]).id);
  return { ep, book: Book.load(disk, ep) };
}

test('the music is low while someone talks, comes up in a pause, and right up between segments', async () => {
  const { ep, book } = await makeEpisode();
  assert.strictEqual(book.section('bed').clips.length, 1, 'a new episode starts with the show’s music');
  assert.deepStrictEqual(episode.sectionsOf(book).map((s) => s.kind), ['chapter', 'gap', 'chapter']);
  const reader = await episode.episodeReader(disk, ep, book, { bed: { level: 20 } });
  assert.ok(Math.abs(reader.frames / RATE - (14 + 10 + 14)) < 0.01, `${reader.frames / RATE} s`);
  const sound = reader.read(0, reader.frames);
  const talking = heard(sound, 4, 500);
  const pause = heard(sound, 8, 500);
  const between = heard(sound, 19, 500);
  assert.ok(Math.abs(talking - 0.01) < 0.002, `20 dB under a voice of 0.1: ${talking}`);
  assert.ok(Math.abs(pause / talking - 10 ** (8 / 20)) < 0.2, `up 8 dB in the pause: ${pause / talking}`);
  assert.ok(between > 0.06 && between < 0.08, `3 dB under the voice between segments: ${between}`);
  assert.ok(Math.abs(heard(sound, 4, 220) - 0.1) < 0.005, 'the voice is as it was');
  assert.ok(heard(sound, 0, 500) < talking / 2, 'it fades in');
  reader.close();
  const { times, total } = episode.timeline(book, {}, undefined, undefined, { level: 20 });
  assert.deepStrictEqual(times.map((c) => c.start), [0, 24]);
  assert.strictEqual(total, 38);
});

test('the gap can be turned off, and without music an episode is as it was', async () => {
  const { book } = await makeEpisode();
  assert.deepStrictEqual(episode.sectionsOf(book, { between: false }).map((s) => s.kind), ['chapter', 'chapter']);
  const plain = await makeEpisode({ music: false });
  assert.deepStrictEqual(episode.sectionsOf(plain.book).map((s) => s.kind), ['chapter', 'chapter']);
  const before = episode.signature(disk, plain.ep, plain.book, {});
  assert.strictEqual(episode.signature(disk, plain.ep, plain.book, { bed: { level: 30 } }), before, 'no music, so its settings change nothing');
  const { ep } = await makeEpisode();
  const marked = Book.load(disk, ep);
  assert.notStrictEqual(episode.signature(disk, ep, marked, { bed: { level: 30 } }), episode.signature(disk, ep, marked, { bed: { level: 20 } }));
});

test('the music’s settings are kept in range, and a number that can’t be is refused', () => {
  assert.deepStrictEqual(bed.settings(undefined), { level: 20, between: true });
  assert.deepStrictEqual(bed.settings({ level: 99, between: false }), { level: 35, between: false });
  assert.throws(() => bed.checked({ level: 3 }), /outside/);
});

test('a short breath doesn’t lift the music, a real pause does, and it is down again before the talking', () => {
  const talk = Array.from({ length: 200 }, (_, i) => !(i >= 40 && i < 60) && !(i >= 100 && i < 180));
  const shape = bed.levels(talk, { level: 20 });
  assert.strictEqual(shape[50], -20, 'a one-second breath');
  assert.strictEqual(shape[140], -12, 'a four-second pause');
  assert.strictEqual(shape[180], -20, 'down again as the talking starts');
});

test('looped music runs for as long as it’s wanted, with no hole where it starts again', () => {
  const loop = new bed.LoopReader(new MemoryReader(new Float32Array(RATE * 4).fill(0.5), RATE, 1), RATE * 11);
  const out = loop.read(0, loop.frames);
  assert.strictEqual(out.length, RATE * 11);
  assert.ok(out.every((v) => Math.abs(v - 0.5) < 1e-6));
  assert.deepStrictEqual(loop.read(RATE * 3, 100), out.slice(RATE * 3, RATE * 3 + 100), 'any piece reads the same as the whole');
});

test('each of the app’s own sounds is heard and never too loud', () => {
  for (const id of Object.keys(sounds.BUILT_IN)) {
    const samples = sounds.make(id);
    assert.strictEqual(samples.length, sounds.BUILT_IN[id].seconds * sounds.RATE, id);
    const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(Math.abs(peak - 0.5) < 0.001, `${id} ${peak}`);
    assert.ok(Math.abs(samples[0]) < 0.01 && Math.abs(samples.at(-1)) < 0.01, `${id} starts and ends quietly`);
  }
});

test('a saved sound is a copy, and taking it out moves it aside without deleting it', async () => {
  const from = path.join(folder(), 'My tune.mp3');
  fs.writeFileSync(from, 'sound');
  const dir = path.join(folder(), 'sounds');
  const library = sounds.library(disk, dir, ['wav', 'mp3']);
  assert.strictEqual(await library.add(from), 'mine:My tune.mp3');
  assert.strictEqual(await library.add(from), 'mine:My tune (2).mp3');
  assert.deepStrictEqual(library.list().filter((s) => s.id.startsWith('mine:')).map((s) => s.name), ['My tune', 'My tune (2)']);
  assert.strictEqual(library.find('mine:My tune.mp3').from, path.join(dir, 'My tune.mp3'));
  assert.ok(library.find('app:bell').bytes.length > 100_000);
  await library.remove('mine:My tune.mp3');
  assert.deepStrictEqual(library.list().filter((s) => s.id.startsWith('mine:')).map((s) => s.name), ['My tune (2)']);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'taken-out', 'My tune.mp3'), 'utf8'), 'sound');
  assert.ok(fs.existsSync(from), 'the person’s own file is untouched');
  assert.throws(() => library.find('mine:../My tune (2).mp3'), /isn’t there/);
  await assert.rejects(() => library.add(path.join(path.dirname(from), 'notes.txt')), /Choose a WAV/);
});
