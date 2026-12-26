'use strict';
// Transcripts (v1.11): the time marks the model writes, the parts a recording is heard in, the lines following the
// edits, the files for other programs, and the model's download. No model is needed.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const transcripts = require('../src/core/transcript');
const { choose, phrases, looping } = require('../src/core/whisper');
const { speechModel, speechModels, MODEL, MODELS } = require('../src/core/speech-model');
const { clean } = require('../src/core/settings');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-'));

// A tiny vocabulary: 0..9 words, 10 the end, 11 "no time marks", 12.. the marks, 0.02 s each.
const RULES = { first: 12, end: 10, suppress: new Set([9]), beginSuppress: new Set([8]) };
const scoresFor = (high) => { const s = new Float32Array(12 + 1501).fill(-20); for (const [id, v] of Object.entries(high)) s[id] = v; return s; };

test('the model begins with a time within the first second, then writes words', () => {
  assert.strictEqual(choose(scoresFor({ 1: 9, [12 + 100]: 8, [12 + 5]: 3 }), [], RULES), 17);
  assert.strictEqual(choose(scoresFor({ [12 + 30]: 9, 2: 4 }), [12], RULES), 2);
  // Never the two it is told to leave out.
  assert.strictEqual(choose(scoresFor({ 8: 9, 9: 8, 2: 4 }), [12], RULES), 2);
});

test('a phrase ends with a later time, and after it comes a time or the end, never a time gone back', () => {
  const written = [12, 1, 2];
  assert.strictEqual(choose(scoresFor({ 12: 9, [12 + 40]: 8 }), written, RULES), 52);
  assert.strictEqual(choose(scoresFor({ 10: 9 }), written, RULES), 10);
  // After the closing mark: the next phrase may open at that same moment, and words may not come first.
  assert.strictEqual(choose(scoresFor({ 3: 9, [12 + 40]: 5 }), [...written, 52], RULES), 52);
  assert.strictEqual(choose(scoresFor({ [12 + 10]: 9, 10: 5 }), [...written, 52], RULES), 10);
});

test('many times that are each unlikely still beat one word when together they are more likely', () => {
  const s = scoresFor({ 3: 1 });
  for (let i = 40; i < 60; i++) s[12 + i] = 0;
  assert.strictEqual(choose(s, [12, 1], RULES), 12 + 40);
});

test('what was written is cut into phrases at its times', () => {
  assert.deepStrictEqual(phrases([12, 1, 2, 62, 62, 3, 112, 112, 4], 12, 3), [
    { from: 0, to: 1, ids: [1, 2] },
    { from: 1, to: 2, ids: [3] },
    { from: 2, to: 3, ids: [4] },
  ]);
  assert.deepStrictEqual(phrases([], 12, 3), []);
});

test('a model stuck saying the same thing is noticed, and ordinary repeats are not', () => {
  assert.ok(looping([5, 1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3]));
  assert.ok(looping([7, 7, 7, 7, 7, 7, 7, 7]));
  assert.ok(!looping([7, 7, 7, 1, 2, 3, 1, 2, 3]));
});

test('a long stretch is cut in its quietest place, and silence is left out', () => {
  const rate = transcripts.RATE;
  const sound = Float32Array.from({ length: 31 * rate }, (_, i) => (i > 24 * rate && i < 24.5 * rate ? 0 : 0.3 * Math.sin(i / 7)));
  const cut = transcripts.cutPoint(sound);
  assert.ok(cut > 24 * rate && cut < 24.5 * rate, String(cut / rate));
  assert.ok(transcripts.silent(new Float32Array(rate)));
  assert.ok(!transcripts.silent(sound));
});

/** A reader over made-up sound: loud everywhere but where `quiet` says. */
const reader = (seconds, rate, channels = 1, quiet = () => false) => ({
  sampleRate: rate, channels, frames: seconds * rate,
  read(start, count) {
    return Float32Array.from({ length: count * channels }, (_, i) => (quiet((start + Math.floor(i / channels)) / rate) ? 0 : 0.2 * Math.sin((start + i / channels) / 9)));
  },
});

test('a whole recording is heard in parts of 30 seconds or less, and each phrase keeps its place in the sound', async () => {
  const sound = reader(70, 48000, 2, (at) => (at > 25 && at < 25.6) || (at > 50 && at < 50.6));
  const segments = [{ src: 'one', from: 0, to: sound.frames }];
  const lengths = [];
  const lines = [];
  const reached = [];
  await transcripts.listen({
    reader: sound, segments,
    hear: async (samples, lang) => {
      lengths.push(samples.length / 16000);
      assert.strictEqual(lang, lengths.length === 1 ? '' : 'en');
      return { lang: 'en', phrases: [{ from: 1, to: samples.length / 16000, text: `part ${lengths.length}` }] };
    },
    onPart: (more, upTo) => { lines.push(...more); reached.push(upTo); },
  });
  assert.ok(lengths.every((s) => s <= 30), lengths.join());
  assert.ok(Math.abs(lengths.reduce((a, b) => a + b) - 70) < 0.01, lengths.join());
  assert.ok(lengths[0] > 25 && lengths[0] < 25.6, String(lengths[0]));
  assert.strictEqual(reached.at(-1), sound.frames);
  assert.deepStrictEqual(lines[0], { pieces: [['one', 48000, Math.round(lengths[0] * 48000)]], text: 'part 1' });
  assert.ok(Math.abs(lines[1].pieces[0][1] / 48000 - (lengths[0] + 1)) < 0.001);
});

test('where the model stops before the sound does, the rest is heard again from there', async () => {
  const sound = reader(28, 16000);
  const heard = [];
  const lines = [];
  await transcripts.listen({
    reader: sound, segments: [{ src: 'one', from: 0, to: sound.frames }],
    hear: async (samples) => {
      heard.push(samples.length / 16000);
      return { lang: 'en', phrases: [{ from: 0, to: Math.min(10, samples.length / 16000), text: `part ${heard.length}` }] };
    },
    onPart: (more) => lines.push(...more),
  });
  assert.deepStrictEqual(heard, [28, 18, 8]);
  assert.deepStrictEqual(lines.map((l) => l.pieces[0][1] / 16000), [0, 10, 20]);
  // A last phrase that ends at once, or one with only silence after it, is left as it is.
  let asked = 0;
  await transcripts.listen({ reader: reader(28, 16000, 1, (at) => at > 9), segments: [{ src: 'one', from: 0, to: 28 * 16000 }], hear: async () => { asked++; return { lang: 'en', phrases: [{ from: 0, to: 10, text: 'all' }] }; }, onPart: () => {} });
  assert.strictEqual(asked, 1);
});

test('each word goes to whoever is louder against their own talking level, and a line splits where that changes', async () => {
  const rate = 1000;
  // Each talks for two seconds out of four; the second is recorded 20 dB quieter, and leaks of each reach the other.
  const track = (loud, leak, first) => {
    const data = Float32Array.from({ length: 4 * rate }, (_, i) => (i % 2 ? -1 : 1) * ((i < 2 * rate) === first ? loud : leak));
    return { channels: 1, frames: data.length, read: (start, count) => data.subarray(start, start + count) };
  };
  const speakers = require('../src/core/speakers');
  const measured = await speakers.measure([{ id: 'me', at: 0, reader: track(0.5, 0.02, true) }, { id: 'them', at: 0, reader: track(0.05, 0.002, false) }], 4 * rate, rate);
  assert.strictEqual(speakers.whoSaid(measured, 500, 900), 'me');
  assert.strictEqual(speakers.whoSaid(measured, 2500, 2900), 'them');
  const word = (a, b, t) => ['me', a, b, t];
  const line = { pieces: [['me', 0, 4000]], text: 'How are you? Very well.', words: [word(0, 500, ' How'), word(600, 1100, ' are'), word(1200, 1900, ' you?'), word(2100, 2800, ' Very'), word(2900, 3600, ' well.')] };
  const parts = speakers.split(line, new Map([['me', measured]]));
  assert.deepStrictEqual(parts.map((p) => [p.who, p.text, p.words.length]), [['me', 'How are you?', 3], ['them', 'Very well.', 2]]);
  assert.deepStrictEqual(speakers.split(line, new Map()), [line]);

  const data = { lines: parts };
  const shown = transcripts.view(data, [{ src: 'me', from: 0, to: 4000 }], rate).map((l) => ({ ...l, name: l.who === 'me' ? 'Ann' : 'Bo <b>' }));
  assert.strictEqual(transcripts.FORMATS.txt(shown), 'Ann: How are you?\n\nBo <b>: Very well.\n');
  assert.match(transcripts.FORMATS.srt(shown), /\nBo <b>: Very well\./);
  assert.match(transcripts.FORMATS.vtt(shown), /\n<v Bo &lt;b&gt;>Very well\./);
});

test('a line can be put right: unchanged words keep their times, and changed ones take over theirs', () => {
  const word = (a, b, t) => ['one', a, b, t];
  const old = [word(0, 10, ' The'), word(10, 20, ' cat'), word(20, 30, ' sat'), word(30, 40, ' down.')];
  const times = (text) => transcripts.retimed(old, text).map((w) => [w[3].trim(), w[1], w[2]]);
  assert.deepStrictEqual(times('The hat sat down.'), [['The', 0, 10], ['hat', 10, 20], ['sat', 20, 30], ['down.', 30, 40]]);
  assert.deepStrictEqual(times('The sat down.'), [['The', 0, 10], ['sat', 20, 30], ['down.', 30, 40]]);
  assert.deepStrictEqual(times('The big cat sat down.').map((w) => w[0]), ['The', 'big', 'cat', 'sat', 'down.']);
  assert.ok(times('Oh, The cat sat down.').every(([, a, b]) => b > a));

  const rate = 1;
  const whole = [{ src: 'one', from: 0, to: 40 }];
  const cut = [{ src: 'one', from: 0, to: 20 }, { src: 'one', from: 30, to: 40 }];      // " sat" is cut out
  const data = { lines: [{ pieces: [['one', 0, 40]], text: 'The cat sat down.', words: old.map((w) => [...w]) }] };
  assert.throws(() => transcripts.correct(data, cut, 0, 'The cat sat down.', 'x'), /has changed/);
  transcripts.correct(data, cut, 0, 'The cat down.', 'A dog  down.');
  assert.strictEqual(data.fixed, true);
  assert.strictEqual(transcripts.view(data, cut, rate)[0].text, 'A dog down.');
  // Taking the cut back brings the word that was cut.
  assert.match(transcripts.view(data, whole, rate)[0].text, /sat/);
  transcripts.correct(data, whole, 0, transcripts.view(data, whole, rate)[0].text, '');
  assert.deepStrictEqual(data.lines, []);
  // A line from before words had times, and writing without spaces.
  const plain = { lines: [{ pieces: [['one', 0, 40]], text: 'old words' }] };
  transcripts.correct(plain, whole, 0, 'old words', 'new words');
  assert.strictEqual(plain.lines[0].text, 'new words');
  assert.deepStrictEqual(transcripts.retimed([word(0, 10, '你好')], '你们好').map((w) => w[3].trim()), ['你', '们', '好']);
});

test('silence is never given to the model, and stopping leaves what was heard', async () => {
  const sound = reader(90, 16000, 1, (at) => at >= 30 && at < 90);
  let asked = 0;
  await transcripts.listen({ reader: sound, segments: [{ src: 'one', from: 0, to: sound.frames }], hear: async () => { asked++; return { lang: 'en', phrases: [] }; }, onPart: () => {} });
  assert.ok(asked <= 2, String(asked));
  let parts = 0;
  asked = 0;
  await transcripts.listen({
    reader: reader(120, 16000), segments: [{ src: 'one', from: 0, to: 120 * 16000 }],
    hear: async () => { asked++; return { lang: 'en', phrases: [] }; },
    onPart: () => { parts++; }, stopped: () => parts >= 1,
  });
  assert.deepStrictEqual([asked, parts], [1, 1]);
});

test('lines follow a cut: moved up, marked when part of them went, and gone when all of them did', () => {
  const data = { lines: [{ pieces: [['one', 0, 100]], text: 'a' }, { pieces: [['one', 200, 300]], text: 'b' }, { pieces: [['one', 400, 500]], text: 'c' }] };
  const segments = [{ src: 'one', from: 0, to: 50 }, { src: 'one', from: 300, to: 600 }];
  assert.deepStrictEqual(transcripts.view(data, segments, 100), [
    { line: 0, at: 0, from: 0, to: 0.5, text: 'a', partly: true },
    { line: 2, at: 150, from: 1.5, to: 2.5, text: 'c', partly: false },
  ]);
  // Room tone is nobody's words.
  assert.deepStrictEqual(transcripts.under([{ src: 'room', from: 0, to: 50 }, { src: 'one', from: 0, to: 50 }], 0, 100), [['one', 0, 50]]);
  assert.notStrictEqual(transcripts.signature(segments), transcripts.signature([{ src: 'one', from: 0, to: 600 }]));
});

test('plain text, SRT and WebVTT', () => {
  const lines = [{ from: 0, to: 2.5, text: 'One <two> & three.' }, { from: 2.4, to: 3, text: 'Four.' }, { from: 3600.25, to: 3601, text: 'An hour on.' }];
  assert.strictEqual(transcripts.FORMATS.txt(lines), 'One <two> & three. Four.\n\nAn hour on.\n');
  assert.strictEqual(transcripts.FORMATS.srt(lines), '1\n00:00:00,000 --> 00:00:02,400\nOne <two> & three.\n\n2\n00:00:02,400 --> 00:00:03,000\nFour.\n\n3\n01:00:00,250 --> 01:00:01,000\nAn hour on.\n');
  assert.match(transcripts.FORMATS.vtt(lines), /^WEBVTT\n\n00:00:00\.000 --> 00:00:02\.400\nOne &lt;two&gt; &amp; three\.\n/);
});

test('a transcript is kept in the project, and one from a newer app is left alone', () => {
  const disk = new Disk();
  const dir = tmp();
  assert.strictEqual(transcripts.load(disk, dir, 't1'), null);
  transcripts.save(disk, dir, 't1', { lines: [], done: true });
  assert.deepStrictEqual(transcripts.load(disk, dir, 't1'), { format: 1, lines: [], done: true });
  fs.writeFileSync(transcripts.fileFor(dir, 't2'), '{"format":99}');
  assert.throws(() => transcripts.load(disk, dir, 't2'), /newer version/);
});

test('the speech model is only kept when each file is the right one', async () => {
  const bytes = { 'a.bin': Buffer.from('first file'), 'b/c.bin': Buffer.from('second') };
  const model = { id: 'm', name: 'M', licence: 'MIT', host: 'h', base: 'https://h/m', files: Object.entries(bytes).map(([p, b]) => ({ path: p, size: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') })) };
  const store = speechModel(tmp(), model);
  assert.strictEqual(store.status().installed, false);
  assert.throws(() => store.ready(), /needs its download/);
  await assert.rejects(store.install(async () => Buffer.from('something else')), /wasn’t the file/);
  await assert.rejects(store.install(async () => { throw new Error('offline'); }), /didn’t finish/);
  const asked = [];
  await store.install(async (url) => { asked.push(url); return bytes[url.slice(model.base.length + 1)]; });
  assert.deepStrictEqual(asked, ['https://h/m/a.bin', 'https://h/m/b/c.bin']);
  assert.strictEqual(store.status().installed, true);
  assert.ok(store.ready().endsWith('m'));
  store.uninstall();
  assert.strictEqual(store.status().installed, false);
});

test('each model offered is a pinned copy whose licence is stated, and the first is the default', () => {
  assert.strictEqual(MODELS[0], MODEL);
  assert.strictEqual(clean({}).speechModel, MODEL.id);
  for (const model of MODELS) {
    assert.strictEqual(model.licence, 'Apache-2.0');
    assert.match(model.base, /\/resolve\/[0-9a-f]{40}$/);
    for (const file of model.files) assert.match(file.sha256, /^[0-9a-f]{64}$/);
  }
});

test('each model is downloaded, kept and removed on its own', async () => {
  const bytes = Buffer.from('a model');
  const file = (more) => ({ path: 'a.bin', size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), ...more });
  const one = (id, more) => ({ id, name: id, licence: 'MIT', host: 'h', base: `https://h/${id}`, files: [file(more)] });
  const set = speechModels(tmp(), [one('whisper-one'), one('whisper-two', { from: 'other.bin' })]);
  const asked = [];
  await set.install('whisper-two', async (url) => { asked.push(url); return bytes; });
  assert.deepStrictEqual(asked, ['https://h/whisper-two/other.bin']);        // its name there; kept here as a.bin
  assert.deepStrictEqual(set.status().map((m) => m.installed), [false, true]);
  assert.ok(fs.existsSync(path.join(set.ready('whisper-two'), 'a.bin')));
  assert.throws(() => set.ready('whisper-one'), /needs its download/);
  assert.throws(() => set.ready('never-heard-of'), /needs its download/);   // the default
  set.uninstall('whisper-two');
  assert.deepStrictEqual(set.status().map((m) => m.installed), [false, false]);
});
