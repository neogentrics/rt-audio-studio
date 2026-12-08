'use strict';
// Music under speech (v1.4): the intro's music can carry on under the first words, and the outro's music can start
// under the last, fading by itself, with how long, how low and how quickly the person's to change. The voice is never
// changed: only the music is turned down, and the two are added together where they overlap. Chapter times and the
// show notes follow the same layout, so a time in the notes is where that chapter's voice starts in the file.

const LIMITS = { overlap: [0, 30], levelDb: [-40, -6], fade: [0.5, 10] };
const DEFAULTS = { on: false, overlap: 5, levelDb: -18, fade: 2 };

const clamp = (v, [lo, hi], fallback) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : fallback);

/** The settings as they're kept: anything missing or out of range is brought back to something that works. */
function settings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    on: r.on === true,
    overlap: Math.round(clamp(r.overlap, LIMITS.overlap, DEFAULTS.overlap) * 10) / 10,
    levelDb: Math.round(clamp(r.levelDb, LIMITS.levelDb, DEFAULTS.levelDb)),
    fade: Math.round(clamp(r.fade, LIMITS.fade, DEFAULTS.fade) * 10) / 10,
  };
}

/** Like `settings`, but a number that isn't one is refused, so a typing slip isn't turned into something else. */
function checked(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Those music settings can’t be used');
  for (const key of Object.keys(LIMITS)) {
    const v = Number(raw[key]);
    if (!Number.isFinite(v) || v < LIMITS[key][0] || v > LIMITS[key][1]) throw new Error('That music setting is outside what it can be');
  }
  return settings(raw);
}

/**
 * Where everything goes, in seconds, for an intro of `intro` seconds, spoken chapters of `voice` seconds and an outro of
 * `outro` seconds. An overlap is never longer than the music it's made from, and the two together never use up more
 * than the voice. Off, or with nothing to overlap, it is the plain sequence.
 */
function layout({ intro, voice, outro }, music) {
  const m = settings(music);
  const room = m.on ? voice / 2 : 0;
  const under = { start: m.on ? Math.min(m.overlap, intro, room) : 0, end: m.on ? Math.min(m.overlap, outro, room) : 0 };
  const voiceStart = intro - under.start;
  const voiceEnd = voiceStart + voice;
  const outroStart = voiceEnd - under.end;
  return { voiceStart, voiceEnd, outroStart, total: outroStart + outro, under };
}

const lerp = (a, b, x) => a + (b - a) * Math.min(1, Math.max(0, x));

/**
 * The gain of the intro's music at `t` seconds into it. Full until the voice starts at `from`, then down to the level
 * under it over `fade` seconds, and out over the last `fade` seconds of the music.
 */
function introGain(t, { from, length, levelDb, fade }) {
  const under = 10 ** (levelDb / 20);
  const down = t < from ? 1 : lerp(1, under, (t - from) / fade);
  const out = Math.min(1, Math.max(0, (length - t) / fade));
  return down * out;
}

/** The outro's music at `t` seconds into it: in over `fade` seconds, under the last words, then up to full once they end. */
function outroGain(t, { under: overlap, levelDb, fade }) {
  const level = 10 ** (levelDb / 20);
  const rise = Math.min(1, Math.max(0, t / fade));
  const up = t >= overlap ? 1 : lerp(1, level, (overlap - t) / fade);
  return rise * up;
}

/** Several readers laid one over another, each starting at its own frame and each with its own gain at every frame. */
class LayeredReader {
  /** `layers`: [{ reader, at, gain(frameInLayer) | null }]. Every reader has the same rate and channels. */
  constructor(layers) {
    this.layers = layers;
    this.channels = layers[0].reader.channels;
    this.sampleRate = layers[0].reader.sampleRate;
    this.frames = Math.max(...layers.map((l) => l.at + l.reader.frames));
  }

  read(start, count) {
    const from = Math.max(0, Math.min(start, this.frames));
    const to = Math.max(from, Math.min(from + count, this.frames));
    const out = new Float32Array((to - from) * this.channels);
    for (const layer of this.layers) {
      const a = Math.max(from, layer.at);
      const b = Math.min(to, layer.at + layer.reader.frames);
      if (b <= a) continue;
      const piece = layer.reader.read(a - layer.at, b - a);
      for (let i = 0; i < b - a; i++) {
        const g = layer.gain ? layer.gain(a - layer.at + i) : 1;
        for (let c = 0; c < this.channels; c++) out[(a - from + i) * this.channels + c] += piece[i * this.channels + c] * g;
      }
    }
    return out;
  }

  close() { for (const l of this.layers) l.reader.close(); }
}

/**
 * The episode's sound with its music laid under the voice. `opening` and `closing` are readers or null, `voice` the
 * chapters joined. Returns a reader of the whole episode.
 */
function underVoice({ opening, voice, closing }, music) {
  const rate = voice.sampleRate;
  const seconds = (r) => (r ? r.frames / rate : 0);
  const m = settings(music);
  const place = layout({ intro: seconds(opening), voice: seconds(voice), outro: seconds(closing) }, m);
  const layers = [];
  if (opening) {
    const length = opening.frames / rate;
    const from = length - place.under.start;
    layers.push({ reader: opening, at: 0, gain: place.under.start ? (i) => introGain(i / rate, { from, length, levelDb: m.levelDb, fade: m.fade }) : null });
  }
  const voiceAt = opening ? opening.frames - Math.round(place.under.start * rate) : 0;
  layers.push({ reader: voice, at: voiceAt, gain: null });
  if (closing) {
    const at = voiceAt + voice.frames - Math.round(place.under.end * rate);
    layers.push({ reader: closing, at, gain: place.under.end ? (i) => outroGain(i / rate, { under: place.under.end, levelDb: m.levelDb, fade: m.fade }) : null });
  }
  return new LayeredReader(layers);
}

module.exports = { LIMITS, DEFAULTS, settings, checked, layout, introGain, outroGain, LayeredReader, underVoice };
