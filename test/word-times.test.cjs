'use strict';
// Times for single words (v1.11.2): read from where the speech model was looking, then pulled out of the pauses.
const test = require('node:test');
const assert = require('node:assert');
const { timeWords, starts, words, trimmed, quietSteps } = require('../src/core/word-times');
const { withAttention, fields } = require('../src/core/onnx-outputs');
const transcripts = require('../src/core/transcript');

const bytes = new TextEncoder();
const bytesOf = (tokens) => (i) => [...bytes.encode(tokens[i])];

test('the path through the table gives where each token begins', () => {
  const scores = [[9, 9, 0, 0, 0, 0], [0, 0, 9, 0, 0, 0], [0, 0, 0, 9, 9, 9]].map((r) => Float64Array.from(r));
  assert.deepStrictEqual(starts(scores), [0, 2, 3]);
});

test('tokens are put together into words: pieces, punctuation, split characters and languages without spaces', () => {
  const put = (tokens, lang = 'en') => words(tokens.map((_, i) => i), bytesOf(tokens), lang);
  assert.deepStrictEqual(put([' Hel', 'lo', ',', ' world', '!']).map((w) => [w.text, w.first, w.last]), [[' Hello,', 0, 2], [' world!', 3, 4]]);
  // One character in two tokens, as the model writes some of them.
  const two = [...bytes.encode('é')];
  assert.deepStrictEqual(words([0, 1], (i) => [two[i]], 'fr').map((w) => [w.text, w.first, w.last]), [['é', 0, 1]]);
  assert.deepStrictEqual(put(['你', '好', '。'], 'zh').map((w) => w.text), ['你', '好。']);
});

test('a word’s time is taken off the pauses around and inside it', () => {
  // Sound from 1 to 2 s and from 3 to 4 s, silence otherwise.
  const samples = new Float32Array(5 * 16000);
  for (let i = 0; i < samples.length; i++) if ((i >= 16000 && i < 32000) || (i >= 48000 && i < 64000)) samples[i] = 0.3 * Math.sin(i / 3);
  const quiet = quietSteps(samples);
  assert.deepStrictEqual(trimmed(0.6, 1.5, quiet), { from: 1, to: 1.5 });
  assert.deepStrictEqual(trimmed(1.5, 2.6, quiet), { from: 1.5, to: 2 });
  // Begun just before a pause: the word is what comes after it. And the other way round.
  assert.deepStrictEqual(trimmed(1.9, 3.6, quiet), { from: 3, to: 3.6 });
  assert.deepStrictEqual(trimmed(1.4, 3.1, quiet), { from: 1.4, to: 2 });
  assert.deepStrictEqual(trimmed(2.2, 2.6, quiet), { from: 2.2, to: 2.6 }, 'all quiet: left as it was');
});

test('each word gets its time from the attention', () => {
  const tokens = [' one', ' two'];
  const columns = 1500;
  const row = (from, to) => [Float32Array.from({ length: columns }, (_, t) => (t >= from && t < to ? 1 : 0.001))];
  const rows = [row(10, 40), row(60, 90), row(90, 100)];
  const samples = Float32Array.from({ length: 2 * 16000 }, (_, i) => 0.3 * Math.sin(i / 3));
  const found = timeWords({ tokens: [0, 1], rows, samples, lang: 'en', bytesOf: bytesOf(tokens) });
  assert.deepStrictEqual(found.map((w) => w.text), [' one', ' two']);
  assert.ok(Math.abs(found[1].from - 1.2) < 0.15 && found[0].to === found[1].from && found[1].to > 1.6, JSON.stringify(found));
});

test('words are kept against the recording’s own sound, so cutting one takes it out of its line', async () => {
  const rate = 16000;
  const sound = Float32Array.from({ length: 4 * rate }, (_, i) => 0.3 * Math.sin(i / 3));
  const reader = { sampleRate: rate, channels: 1, frames: sound.length, read: (at, n) => sound.subarray(at, at + n) };
  const whole = [{ src: 'one', from: 0, to: sound.length }];
  const lines = [];
  await transcripts.listen({
    reader, segments: whole,
    hear: async () => ({ lang: 'en', phrases: [{ from: 0.5, to: 3.5, text: 'take this out', words: [{ from: 0.5, to: 1, text: ' take' }, { from: 1.5, to: 2, text: ' this' }, { from: 3, to: 3.5, text: ' out' }] }] }),
    onPart: (more) => lines.push(...more),
  });
  assert.deepStrictEqual(lines[0].words.map((w) => w[3]), [' take', ' this', ' out']);
  const data = { lines };
  assert.deepStrictEqual(transcripts.view(data, whole, rate), [{ line: 0, at: 8000, from: 0.5, to: 3.5, text: 'take this out', words: [{ at: 8000, text: ' take' }, { at: 24000, text: ' this' }, { at: 48000, text: ' out' }], partly: false }]);
  // " this" is cut out, with the sound around it.
  const cut = [{ src: 'one', from: 0, to: 1.2 * rate }, { src: 'one', from: 2.5 * rate, to: sound.length }];
  const [line] = transcripts.view(data, cut, rate);
  assert.deepStrictEqual([line.text, line.partly, line.words.map((w) => w.at), line.to], ['take out', true, [8000, 27200], 2.2]);
  // With every word gone, so is the line.
  assert.deepStrictEqual(transcripts.view(data, [{ src: 'one', from: 0, to: 0.4 * rate }], rate), []);
});

// A model file in miniature: a graph with one If node, whose two branches make the attention.
const varint = (n) => { const out = []; do { out.push(n % 128 | (n >= 128 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return Buffer.from(out); };
const field = (no, body) => Buffer.concat([varint(no * 8 + 2), varint(body.length), Buffer.from(body)]);
const branch = (layer) => Buffer.concat([field(1, field(2, Buffer.from(`/model/decoder/layers.${layer}/encoder_attn/Softmax_output_0`))), field(2, Buffer.from('branch'))]);
const tiny = (layer) => field(7, field(1, Buffer.concat([field(4, Buffer.from('If')), field(5, field(6, branch(layer))), field(5, field(6, branch(layer)))])));

test('the model is told to give out its attention, and one without it is refused', () => {
  const changed = withAttention(tiny(3), [3]);
  const graph = fields(fields(changed)[0].body);
  const named = (list, no) => list.filter((f) => f.no === no).map((f) => String(fields(f.body).find((x) => x.no === 1)?.body ?? f.body));
  assert.deepStrictEqual(named(graph, 12), ['cross.3']);
  const node = fields(graph.find((f) => f.no === 1).body);
  assert.deepStrictEqual(node.filter((f) => f.no === 2).map((f) => String(f.body)), ['cross.3']);
  for (const attribute of node.filter((f) => f.no === 5)) {
    const inner = fields(fields(attribute.body)[0].body);
    assert.deepStrictEqual(named(inner, 12), ['/model/decoder/layers.3/encoder_attn/Softmax_output_0']);
  }
  assert.throws(() => withAttention(tiny(2), [3]), /no attention/);
});
