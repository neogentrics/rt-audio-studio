'use strict';
// The sounds a podcast can start from (#64): a few the app makes itself, and the ones the person has saved. The built-in
// ones are worked out here from plain tones, so they're the app's own and can be used anywhere. Saved ones are copies in
// the app's own folder; taking one out moves the copy aside, and nothing is deleted. A project keeps its own copy of
// whatever it uses, so it doesn't depend on this library.
const path = require('node:path');
const { header } = require('./wav');

const RATE = 44100;
const note = (semitonesFromA4) => 440 * 2 ** (semitonesFromA4 / 12);

/** Add one tone into `out`: partials as [multiple, loudness], swelling in over `attack` and dying away. */
function tone(out, { at, length, freq, loud, attack = 0.01, release = 0.1, decay = 0, partials = [[1, 1]] }) {
  const first = Math.round(at * RATE);
  const frames = Math.min(Math.round(length * RATE), out.length - first);
  for (let i = 0; i < frames; i++) {
    const t = i / RATE;
    const env = Math.min(1, t / attack) * Math.min(1, (length - t) / release) * (decay ? Math.exp(-t / decay) : 1);
    let v = 0;
    for (const [mult, amount] of partials) v += amount * Math.sin(2 * Math.PI * freq * mult * t);
    out[first + i] += v * env * loud;
  }
}

const PAD = [[1, 1], [2, 0.35], [3, 0.12], [1.003, 0.6]];
const BELL = [[1, 1], [2.76, 0.45], [5.4, 0.2], [8.9, 0.08]];
const CHORDS = { c: [-21, -9, -5, -2], am: [-24, -12, -9, -5], f: [-28, -16, -9, -4], g: [-26, -14, -10, -7] };

const chord = (out, name, at, length, loud) => {
  for (const n of CHORDS[name]) tone(out, { at, length, freq: note(n), loud, attack: 0.9, release: 1.2, partials: PAD });
};

const BUILT_IN = {
  'soft-chords': { seconds: 24, make: (out) => ['c', 'am', 'f', 'g', 'c', 'am', 'f', 'c'].forEach((c, i) => chord(out, c, i * 2.8, 4, 0.1)) },
  'warm-pad': { seconds: 32, make: (out) => ['c', 'f', 'c', 'g'].forEach((c, i) => chord(out, c, i * 7.5, 9.5, 0.08)) },
  'slow-pulse': {
    seconds: 32,
    make: (out) => ['c', 'am', 'f', 'g'].forEach((name, bar) => {
      chord(out, name, bar * 8, 8, 0.03);
      for (let i = 0; i < 12; i++) {
        const n = CHORDS[name][[0, 1, 2, 3, 2, 1][i % 6]] + 12;
        const at = bar * 8 + i * (2 / 3);
        tone(out, { at, length: Math.min(1.2, 32 - at), freq: note(n), loud: 0.16, release: 0.3, decay: 0.45, partials: [[1, 1], [2, 0.25]] });
      }
    }),
  },
  chimes: { seconds: 4, make: (out) => [3, 7, 10].forEach((n, i) => tone(out, { at: i * 0.35, length: 3.2, freq: note(n), loud: 0.2, release: 0.5, decay: 0.9, partials: BELL })) },
  bell: { seconds: 3, make: (out) => tone(out, { at: 0, length: 3, freq: note(-2), loud: 0.3, release: 0.5, decay: 0.8, partials: BELL }) },
};

/** A built-in sound's samples, mono, with its loudest point at half of full. */
function make(id) {
  const found = BUILT_IN[id];
  if (!found) throw new Error('That sound isn’t there any more');
  const out = new Float32Array(found.seconds * RATE);
  found.make(out);
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] *= 0.5 / peak;
  return out;
}

function wavOf(id) {
  const samples = make(id);
  return Buffer.concat([header({ sampleRate: RATE, channels: 1, frames: samples.length }), Buffer.from(samples.buffer)]);
}

function library(disk, folder, extensions) {
  const takes = (file) => extensions.includes(path.extname(file).slice(1).toLowerCase());
  const mine = () => (folder && disk.exists(folder) ? disk.list(folder).filter(takes).sort((a, b) => path.parse(a).name.localeCompare(path.parse(b).name)) : []);
  const where = (name) => {
    if (!mine().includes(name)) throw new Error('That sound isn’t there any more');
    return path.join(folder, name);
  };
  /** A name not yet used in `dir`. */
  const free = (dir, file) => {
    const ext = path.extname(file);
    const stem = path.basename(file, ext);
    let to = path.join(dir, `${stem}${ext}`);
    for (let n = 2; disk.exists(to); n++) to = path.join(dir, `${stem} (${n})${ext}`);
    return to;
  };
  return {
    /** Ids start with 'app:' for the built-in ones and 'mine:' for saved ones. */
    list: () => [
      ...Object.entries(BUILT_IN).map(([id, s]) => ({ id: `app:${id}`, name: id, seconds: s.seconds })),
      ...mine().map((file) => ({ id: `mine:${file}`, name: path.basename(file, path.extname(file)) })),
    ],
    async add(file) {
      if (!folder) throw new Error('That sound can’t be saved here');
      if (!takes(file)) throw new Error('Choose a WAV, FLAC, MP3 or M4A file');
      disk.mkdir(folder);
      const to = free(folder, path.basename(file));
      await disk.copyNew(file, to);
      return `mine:${path.basename(to)}`;
    },
    async remove(id) {
      const from = where(String(id).replace(/^mine:/, ''));
      const aside = path.join(folder, 'taken-out');
      disk.mkdir(aside);
      disk.rename(from, free(aside, path.basename(from)));
    },
    /** The sound's file name, and either its bytes (built-in) or where its file is (saved). */
    find(id) {
      const [kind, ...rest] = String(id).split(':');
      const name = rest.join(':');
      if (kind === 'app') return { file: `${name}.wav`, bytes: wavOf(name) };
      return { file: name, from: where(name) };
    },
  };
}

module.exports = { RATE, BUILT_IN, make, wavOf, library };
