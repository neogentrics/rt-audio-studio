'use strict';
// Placing a recording on the page (v1.9): for a take whose reading was never followed, such as one brought in from
// elsewhere, where each paragraph begins is estimated from its length and the pauses in the sound. Nothing is listened to
// for words. The person's own corrections are fixed points the estimate is made between.

const PIN_BACK_S = 4;      // a correction is made a moment after the paragraph began: a pause this far back was its start
const PIN_AHEAD_S = 0.5;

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
 * Where each paragraph begins, as [seconds, paragraph]. `parts`: the paragraphs read, in order, as { index, weight };
 * `pauses`: { from, to } in seconds, in order; `pins`: { at, index } corrections. Time is shared between paragraphs by
 * their length, counting only the time with sound in it, and each start is moved to a nearby pause.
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
    const all = span.reduce((n, p) => n + p.weight, 0) || 1;
    const start = sounded(from.at);
    const length = sounded(to.at) - start;
    let before = 0;
    let previous = from.at;
    out.push([from.at, span[0].index]);
    for (let i = 1; i < span.length; i++) {
      before += span[i - 1].weight;
      const guess = moment(start + (length * before) / all);
      const reach = Math.min(8, Math.max(1.5, (length * Math.min(span[i - 1].weight, span[i].weight)) / all / 2));
      let best = null;
      for (const p of quiet) {
        const away = Math.abs(p.to - guess);
        if (away > reach || p.to <= previous + 0.3 || p.to >= to.at) continue;
        const score = p.to - p.from - 0.15 * away;       // a longer pause is likelier to end a paragraph
        if (!best || score > best.score) best = { at: p.to, score };
      }
      previous = Math.max(previous, best ? best.at : Math.min(guess, to.at));
      out.push([previous, span[i].index]);
    }
  }
  return out.map(([at, index]) => [Math.round(at * 100) / 100, index]);
}

module.exports = { section, estimate, pinTime, settle };
