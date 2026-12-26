'use strict';
// Who said what (v1.11): with others on a recording as files of their own, each word goes to whoever's file is loudest
// then, measured against how loud that file is while its own person talks. So a quiet voice or a high level makes no
// difference, and sound that leaks into another's microphone counts for little.

const BLOCK_SECONDS = 0.05;
const QUIET = 0.01;               // 20 dB under someone's talking level: that isn't them
const SHORT_SECONDS = 0.5;        // a lone word this short between two of another's belongs to them

/** How loud one track is, block by block, over the recording it lies on. */
async function envelope({ reader, at }, frames, block) {
  const out = new Float32Array(Math.ceil(frames / block));
  const channels = reader.channels;
  const to = Math.min(frames, at + reader.frames);
  for (let start = Math.max(0, at); start < to; start += block * 200) {
    const sound = reader.read(start - at, Math.min(block * 200, to - start));
    for (let i = 0; i < sound.length; i++) out[Math.floor((start + Math.floor(i / channels)) / block)] += (sound[i] * sound[i]) / (block * channels);
    await new Promise((resolve) => setImmediate(resolve));
  }
  return out;
}

/** How loud a track is while its person talks: the level only a twentieth of its sounding blocks are over. */
function level(envelope) {
  const sounding = envelope.filter((v) => v > 0).sort();
  return sounding.length ? sounding[Math.floor(sounding.length * 0.95)] : 0;
}

/** The tracks of one recording measured: `tracks` are { id, at, reader }, `frames` and `rate` the recording's own. */
async function measure(tracks, frames, rate) {
  const block = Math.round(rate * BLOCK_SECONDS);
  const out = [];
  for (const track of tracks) {
    const loud = await envelope(track, frames, block);
    out.push({ id: track.id, envelope: loud, level: level(loud) });
  }
  return { block, rate, tracks: out };
}

/** Who is talking from frame `a` to frame `b`, or null when nobody clearly is. */
function whoSaid({ block, tracks }, a, b) {
  let best = null;
  let most = QUIET;
  for (const track of tracks) {
    if (!track.level) continue;
    const first = Math.floor(a / block);
    const last = Math.min(track.envelope.length, Math.max(first + 1, Math.ceil(b / block)));
    let sum = 0;
    for (let i = first; i < last; i++) sum += track.envelope[i];
    const share = sum / Math.max(1, last - first) / track.level;
    if (share > most) { most = share; best = track.id; }
  }
  return best;
}

/**
 * A line of a transcript with its speaker, split where the speaker changes. `measured` maps a recording with others on
 * it to its tracks; a line of any other recording comes back as it was.
 */
function split(line, measured) {
  const of = ([src, a, b]) => (measured.has(src) ? whoSaid(measured.get(src), a, b) : null);
  if (!line.words?.length) {
    const who = of(line.pieces[0]);
    return [who ? { ...line, who } : line];
  }
  const who = line.words.map(of);
  // A word nobody was clearly heard on goes with the one before it, or else the one after.
  for (let i = 1; i < who.length; i++) who[i] ??= who[i - 1];
  for (let i = who.length - 2; i >= 0; i--) who[i] ??= who[i + 1];
  // So an "mm" from someone else doesn't break a sentence in three.
  for (let i = 1; i < who.length - 1; i++) {
    const [src, a, b] = line.words[i];
    if (who[i - 1] === who[i + 1] && who[i] !== who[i - 1] && b - a < SHORT_SECONDS * (measured.get(src)?.rate ?? 0)) who[i] = who[i - 1];
  }
  if (!who[0]) return [line];
  const runs = [];
  line.words.forEach((word, i) => {
    if (runs.at(-1)?.who !== who[i]) runs.push({ who: who[i], words: [] });
    runs.at(-1).words.push(word);
  });
  if (runs.length === 1) return [{ ...line, who: who[0] }];
  return runs.map((r) => ({ who: r.who, words: r.words, pieces: r.words.map(([src, a, b]) => [src, a, b]), text: r.words.map((w) => w[3]).join('').trim() }));
}

module.exports = { measure, whoSaid, split };
