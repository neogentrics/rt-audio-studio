'use strict';
// Placing a recording on the page (v1.9): for a take whose reading was never followed, such as one brought in from
// elsewhere, where each paragraph begins is estimated from its length and the pauses in the sound. Nothing is listened to
// for words. The person's own corrections are fixed points the estimate is made between.

const PIN_BACK_S = 4;      // a correction is made a moment after the paragraph began: a pause this far back was its start
const PIN_AHEAD_S = 0.5;
const PAUSE_WORTH = 1.5;   // what a second more of pause is worth against a paragraph missing its share of the sound

const plainName = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The paragraphs one take reads, as [first, last] of `blocks` ({ type, text }): the chapter named like the app's, else the
 * one a correction was made in, else all of it when the words have one chapter or none. Null when it can't be told.
 */
function section(blocks, chapter, pinned = null) {
  if (!blocks.length) return null;
  const heads = blocks.flatMap((b, i) => (b.type === 'h' ? [i] : []));
  const wanted = plainName(chapter);
  let head = wanted
    ? heads.find((i) => plainName(blocks[i].text) === wanted) ?? heads.find((i) => ` ${plainName(blocks[i].text)} `.includes(` ${wanted} `))
    : undefined;
  if (head === undefined && heads.length > 1) {
    if (pinned === null) return null;
    head = heads.findLast((i) => i <= pinned) ?? 0;
  }
  if (head === undefined) return [0, blocks.length - 1];
  const next = heads.find((i) => i > head);
  return [head, (next ?? blocks.length) - 1];
}

/** Where a correction made at `at` seconds most likely belongs: where the sound came back after a pause just before. */
function pinTime(at, pauses) {
  const found = pauses.findLast((p) => p.to >= at - PIN_BACK_S && p.to <= at + PIN_AHEAD_S);
  return found ? found.to : at;
}

/** The corrections with a new one among them. Any that can't be true beside it are let go: the newest is believed. */
function settle(pins, pin) {
  const agrees = (p) => (p.index < pin.index && p.at < pin.at) || (p.index > pin.index && p.at > pin.at);
  return [...pins.filter(agrees), pin].sort((a, b) => a.index - b.index);
}

/**
 * Where each of `span` begins between two fixed points. Every start is tried at the pauses near where its length would put
 * it, and the set is chosen together: each paragraph as close to its share of the sound as can be, its start at as long a
 * pause as can be. Choosing them one at a time takes a pause between two sentences for the end of a paragraph, and the
 * error runs on into the ones after.
 */
function between({ span, from, to, quiet, sounded, moment }) {
  if (span.length < 2) return [from];
  const all = span.reduce((n, p) => n + p.weight, 0) || 1;
  const first = sounded(from);
  const length = sounded(to) - first;
  const share = span.map((p) => (length * p.weight) / all);       // the sound each paragraph should hold
  const guess = [];                                              // and, by that alone, where each begins
  for (let i = 0, t = first; i < span.length; t += share[i], i++) guess.push(t);
  const reach = 30 + length / 20;                                // how far from there a start is looked for
  // The places a paragraph can begin: where sound comes back after a pause, and where the shares alone would put it.
  const places = [
    ...quiet.filter((p) => p.to > from + 0.3 && p.to < to).map((p) => ({ at: p.to, heard: sounded(p.to), pause: Math.min(3, p.to - p.from) })),
    ...guess.slice(1).map((heard) => ({ at: Math.min(to, Math.max(from, moment(heard))), heard, pause: 0 })),
  ].sort((a, b) => a.at - b.at);
  const miss = (i, held) => (held - share[i]) ** 2 / (share[i] + 1);

  let row = [{ place: { at: from, heard: first }, cost: 0, back: null }];
  for (let i = 1; i < span.length; i++) {
    const next = [];
    for (const place of places) {
      if (Math.abs(place.heard - guess[i]) > reach) continue;
      let best = null;
      for (const one of row) {
        if (one.place.at >= place.at) continue;
        const cost = one.cost + miss(i - 1, place.heard - one.place.heard);
        if (!best || cost < best.cost) best = { cost, back: one };
      }
      if (best) next.push({ place, cost: best.cost - PAUSE_WORTH * place.pause, back: best.back });
    }
    if (!next.length) return guess.map(moment);                  // too little time between the fixed points to choose
    row = next;
  }
  const end = first + length;
  const last = row.reduce((a, b) => (b.cost + miss(span.length - 1, end - b.place.heard) < a.cost + miss(span.length - 1, end - a.place.heard) ? b : a));
  const out = [];
  for (let one = last; one; one = one.back) out.unshift(one.place.at);
  return out;
}

/**
 * Where each paragraph begins, as [seconds, paragraph]. `parts`: the paragraphs read, in order, as { index, weight };
 * `pauses`: { from, to } in seconds, in order; `pins`: { at, index } corrections. Time is shared between paragraphs by
 * their length, counting only the time with sound in it, and their starts are chosen among the pauses.
 */
function estimate({ duration, pauses, parts, pins = [] }) {
  if (!parts.length || !(duration > 0)) return [];
  const lead = pauses[0] && pauses[0].from <= 0.05 ? pauses[0].to : 0;
  const trail = pauses.at(-1) && pauses.at(-1).to >= duration - 0.05 ? pauses.at(-1).from : duration;
  const quiet = pauses.filter((p) => p.to > lead && p.from < trail);
  /** Seconds of sound before a moment, and the moment a number of seconds of sound has passed. */
  const sounded = (t) => quiet.reduce((left, p) => left - Math.max(0, Math.min(t, p.to) - p.from), t);
  const moment = (spoken) => {
    let t = spoken;
    for (const p of quiet) {
      if (p.from > t) break;
      t += p.to - p.from;
    }
    return t;
  };

  const anchors = [];
  for (const pin of [...pins].sort((a, b) => a.index - b.index)) {
    const k = parts.findIndex((p) => p.index === pin.index);
    if (k >= 0 && pin.at >= 0 && pin.at < duration && pin.at > (anchors.at(-1)?.at ?? -1)) anchors.push({ k, at: pin.at });
  }
  if (!anchors.length || (anchors[0].k > 0 && anchors[0].at > lead)) anchors.unshift({ k: 0, at: Math.min(lead, anchors[0]?.at ?? lead) });
  anchors.push({ k: parts.length, at: Math.max(trail, anchors.at(-1).at) });

  const out = [];
  for (let a = 0; a + 1 < anchors.length; a++) {
    const [from, to] = [anchors[a], anchors[a + 1]];
    const span = parts.slice(from.k, to.k);
    const starts = between({ span, from: from.at, to: to.at, quiet, sounded, moment });
    out.push(...span.map((p, i) => [starts[i], p.index]));
  }
  return out.map(([at, index]) => [Math.round(at * 100) / 100, index]);
}

module.exports = { section, estimate, pinTime, settle };
