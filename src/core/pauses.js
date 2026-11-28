'use strict';
// Pauses (v1.1): the quiet stretches of a take, going back a sentence, and setting pauses to a chosen length.
const WINDOW_SECONDS = 0.01;
const QUIET_DB = -40;
const SENTENCE_PAUSE = 0.35;      // a quiet this long is taken for the gap between sentences

/**
 * The stretches at least `minSeconds` long that stay below `belowDb`, as { at, length } in frames, between `from` and
 * `to`. It reads a piece at a time and pauses between pieces, so a long take doesn't freeze the app.
 */
async function findPauses(reader, { minSeconds, belowDb = QUIET_DB, from = 0, to = reader.frames }) {
  const ch = reader.channels;
  const size = Math.max(1, Math.round(reader.sampleRate * WINDOW_SECONDS));
  const least = Math.round(minSeconds * reader.sampleRate);
  const limit = 10 ** (belowDb / 10);
  const out = [];
  let start = null;
  const end = (at) => { if (start !== null && at - start >= least) out.push({ at: start, length: at - start }); start = null; };
  const step = size * 1000;
  for (let at = from; at < to; at += step) {
    const sound = reader.read(at, Math.min(step, to - at));
    for (let w = 0; w * ch < sound.length; w += size) {
      const stop = Math.min(sound.length, (w + size) * ch);
      let sum = 0;
      for (let i = w * ch; i < stop; i++) sum += sound[i] * sound[i];
      if (sum / (stop - w * ch) < limit) start ??= at + w;
      else end(at + w);
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  end(to);
  return out;
}

/**
 * Where the sentence that was being read at `position` began: just before the sound comes back after the last pause,
 * or the start of the take. A pause still going at `position` doesn't count.
 */
async function sentenceStart(reader, position, { belowDb = QUIET_DB } = {}) {
  const rate = reader.sampleRate;
  const reach = 60 * rate;
  for (let to = position; to > 0; to -= reach) {
    const from = Math.max(0, to - reach);
    const found = (await findPauses(reader, { minSeconds: SENTENCE_PAUSE, belowDb, from, to }))
      .filter((p) => p.at + p.length < position - 0.3 * rate);
    const last = found[found.length - 1];
    if (last) return last.at + last.length - Math.min(Math.floor(last.length / 2), Math.round(0.25 * rate));
  }
  return 0;
}

/**
 * The changes that make each pause `length` frames long, last one first so the places of the others hold. A long pause
 * loses its middle. A short one gets room tone in its middle, which needs room tone.
 */
function pauseOps(pauses, length) {
  const ops = [];
  for (const p of [...pauses].sort((a, b) => b.at - a.at)) {
    if (p.length > length) ops.push({ type: 'delete', at: p.at + Math.floor(length / 2), length: p.length - length });
    else if (p.length < length) ops.push({ type: 'gap', at: p.at + Math.floor(p.length / 2), length: length - p.length });
  }
  return ops;
}

module.exports = { findPauses, sentenceStart, pauseOps, QUIET_DB };
