'use strict';
// Transcripts (v1.11): a recording into lines of text with their times, a part at a time, kept in the project.
//
// The sound is heard as it now stands, with its edits, in parts of up to 30 seconds cut where it is quietest. Each line
// is kept against the recording's own sound (which take, from which sample to which), not against the place it had on
// the timeline, so a line still points at its words after something before it is cut out.
const crypto = require('node:crypto');
const path = require('node:path');
const { Resampler } = require('./resample');
const { slice } = require('./edits');

const FORMAT = 1;
const RATE = 16000;
const LONGEST = 30 * RATE;
const EARLIEST = 20 * RATE;       // a part is cut somewhere between here and LONGEST
const QUIET_WINDOW = RATE / 5;    // the 0.2 s that is looked for
const SILENT_DB = -55;            // a part with nothing louder than this has nothing said in it
const PIECE_SECONDS = 5;          // read this much of the recording at a time
const LEFT_UNSAID = 2 * RATE;     // this much sound after the model's last phrase is heard again
const ROOM = 'room';

/** Where to end a part that is too long: the middle of the quietest stretch near its end. */
function cutPoint(samples, from = EARLIEST, to = LONGEST, width = QUIET_WINDOW) {
  const end = Math.min(to, samples.length);
  const step = Math.floor(width / 4);
  let best = end;
  let quietest = Infinity;
  for (let at = from; at + width <= end; at += step) {
    let sum = 0;
    for (let i = at; i < at + width; i++) sum += samples[i] * samples[i];
    if (sum < quietest) { quietest = sum; best = at + Math.floor(width / 2); }
  }
  return best;
}

/** Whether there is nothing in it: a model given silence tends to make words up. */
function silent(samples, belowDb = SILENT_DB) {
  const width = RATE / 10;
  const limit = 10 ** (belowDb / 10);
  for (let at = 0; at < samples.length; at += width) {
    const end = Math.min(samples.length, at + width);
    let sum = 0;
    for (let i = at; i < end; i++) sum += samples[i] * samples[i];
    if (sum / (end - at) >= limit) return false;
  }
  return true;
}

/** A short name for how the recording is cut together, to tell when it has been edited since. */
const signature = (segments) => crypto.createHash('sha256').update(JSON.stringify(segments.map((s) => [s.src, s.from, s.to]))).digest('hex').slice(0, 16);

/** The recording's own sound under a stretch of the timeline, as [take, from, to] pieces. Room tone isn't anyone's words. */
const under = (segments, from, to) => slice(segments, from, to).filter((s) => s.src !== ROOM).map((s) => [s.src, s.from, s.to]);

/** Where kept pieces are on the timeline now: { from, to, kept } in frames, or null once all of it has been cut. */
function onTimeline(segments, pieces) {
  let at = 0;
  let from = null;
  let to = null;
  let kept = 0;
  for (const s of segments) {
    for (const [src, a, b] of pieces) {
      if (src !== s.src) continue;
      const lo = Math.max(a, s.from);
      const hi = Math.min(b, s.to);
      if (hi <= lo) continue;
      const start = at + lo - s.from;
      from = from === null ? start : Math.min(from, start);
      to = to === null ? start + hi - lo : Math.max(to, start + hi - lo);
      kept += hi - lo;
    }
    at += s.to - s.from;
  }
  return from === null ? null : { from, to, kept };
}

/**
 * Listen to a recording from `from` (a place on its timeline) to its end. `hear(samples, lang)` turns up to 30 seconds
 * of 16 kHz sound into { lang, phrases: [{ from, to, text }] } in seconds. After each part, `onPart(lines, upTo, lang)`
 * gets the lines of that part and how far it has got; `stopped()` says whether to go no further.
 */
async function listen({ reader, segments, from = 0, lang = '', hear, onPart, stopped = () => false }) {
  const rate = reader.sampleRate;
  const channels = reader.channels;
  const resampler = rate === RATE ? null : new Resampler({ from: rate, to: RATE, channels: 1 });
  let waiting = new Float32Array(0);
  let done = 0;                       // 16 kHz samples already heard
  let language = lang;
  const joined = (first, then) => {
    const out = new Float32Array(first.length + then.length);
    out.set(first);
    out.set(then, first.length);
    return out;
  };
  const add = (more) => { waiting = joined(waiting, more); };
  const place = (samples16) => Math.min(reader.frames, from + Math.round((samples16 * rate) / RATE));

  async function part(length) {
    const samples = waiting.slice(0, length);
    waiting = waiting.slice(length);
    const at = done;
    done += length;
    let lines = [];
    if (length >= RATE / 5 && !silent(samples)) {
      const heard = await hear(samples, language);
      if (stopped()) return;
      language ||= heard.lang;
      const kept = ({ from: a, to: b }) => under(segments, place(at + a * RATE), Math.max(place(at + a * RATE) + 1, place(at + b * RATE)));
      lines = heard.phrases.map((p) => {
        const line = { pieces: kept(p), text: p.text };
        // Each word against the recording's own sound too, so cutting a word takes it out of the line.
        if (p.words) line.words = p.words.flatMap((w) => kept(w).slice(0, 1).map(([src, a, b]) => [src, a, b, w.text]));
        return line;
      }).filter((line) => line.pieces.length);
      // The model sometimes stops before the sound does. What it left is heard again, from where it stopped, which is
      // always at least a second further on, so this ends.
      const end = Math.round((heard.phrases.at(-1)?.to ?? 0) * RATE);
      if (end >= RATE && length - end > LEFT_UNSAID && !silent(samples.subarray(end))) {
        waiting = joined(samples.subarray(end), waiting);
        done = at + end;
      }
    }
    onPart(lines, place(done), language);
  }

  for (let at = from; at < reader.frames && !stopped(); at += rate * PIECE_SECONDS) {
    const sound = reader.read(at, Math.min(rate * PIECE_SECONDS, reader.frames - at));
    const mono = new Float32Array(sound.length / channels);
    for (let i = 0; i < mono.length; i++) {
      let sum = 0;
      for (let c = 0; c < channels; c++) sum += sound[i * channels + c];
      mono[i] = sum / channels;
    }
    add(resampler ? resampler.process(mono) : mono);
    while (waiting.length >= LONGEST && !stopped()) await part(cutPoint(waiting));
    await new Promise((resolve) => setImmediate(resolve));
  }
  if (resampler && !stopped()) add(resampler.flush());
  while (waiting.length && !stopped()) await part(waiting.length > LONGEST ? cutPoint(waiting) : waiting.length);
  if (!stopped()) onPart([], reader.frames, language);
}

// ---- Kept in the project ----

const fileFor = (projectDir, id) => path.join(projectDir, 'transcripts', `${id}.json`);

function load(disk, projectDir, id) {
  const file = fileFor(projectDir, id);
  if (!disk.exists(file)) return null;
  const data = JSON.parse(disk.readFile(file).toString('utf8'));
  if (data.format > FORMAT) throw new Error('This transcript was made by a newer version of the app');
  return data;
}

function save(disk, projectDir, id, data) {
  disk.mkdir(path.dirname(fileFor(projectDir, id)));
  disk.writeFileAtomic(fileFor(projectDir, id), `${JSON.stringify({ format: FORMAT, ...data })}\n`);
}

const remove = (disk, projectDir, id) => disk.remove(fileFor(projectDir, id));

// ---- Corrected by hand ----

// Writing without spaces between words: there each character is taken as a word.
const UNSPACED = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Myanmar}';
const WORD = new RegExp(`\\s*(?:[${UNSPACED}]|[^\\s${UNSPACED}]+)`, 'gu');

const stillThere = (segments, [src, a, b]) => !!onTimeline(segments, [[src, Math.floor((a + b) / 2), Math.floor((a + b) / 2) + 1]]);

/** Which words of `old` and `now` are the same, in order: pairs of places, the longest such run there is. */
function same(old, now) {
  const table = Array.from({ length: old.length + 1 }, () => new Int32Array(now.length + 1));
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = now.length - 1; j >= 0; j--) table[i][j] = old[i] === now[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  }
  const pairs = [];
  for (let i = 0, j = 0; i < old.length && j < now.length;) {
    if (old[i] === now[j]) pairs.push([i++, j++]);
    else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** The sound of some old words, shared out among new ones by their length. */
function share(words, texts) {
  const [src, from] = words[0];
  const to = Math.max(...words.filter((w) => w[0] === src).map((w) => w[2]));
  const total = texts.reduce((n, t) => n + t.trim().length, 0);
  let had = 0;
  return texts.map((text) => {
    const a = from + Math.round(((to - from) * had) / total);
    had += text.trim().length;
    return [src, a, Math.max(a + 1, from + Math.round(((to - from) * had) / total)), text];
  });
}

/**
 * The times for a corrected line: a word left as it was keeps its own, and words changed or added take the time of the
 * ones they replace (or share that of a neighbour).
 */
function retimed(words, text) {
  const now = ` ${text}`.match(WORD) ?? [];
  const pairs = [...same(words.map((w) => w[3].trim()), now.map((t) => t.trim())), [words.length, now.length]];
  const out = [];
  let i = 0;
  let j = 0;
  for (const [oi, nj] of pairs) {
    let gone = words.slice(i, oi);
    let added = now.slice(j, nj);
    if (added.length && !gone.length) {
      // Words put in: they share the sound of the word before, or of the one after at the start of a line.
      if (out.length) {
        const before = out.pop();
        gone = [before];
        added = [before[3], ...added];
      } else if (oi < words.length) {
        out.push(...share([words[oi]], [...added, now[nj]]));
        i = oi + 1;
        j = nj + 1;
        continue;
      }
    }
    if (added.length && gone.length) out.push(...share(gone, added));
    if (oi < words.length) out.push([words[oi][0], words[oi][1], words[oi][2], now[nj]]);
    i = oi + 1;
    j = nj + 1;
  }
  return out;
}

/** A line's words that are still in the recording, in the order they are now heard. */
const heard = (segments, words) => words.filter((w) => stillThere(segments, w)).map((w) => ({ w, at: onTimeline(segments, [[w[0], w[1], w[2]]]).from })).sort((x, y) => x.at - y.at).map((x) => x.w);

/** What a line says now, as view() shows it. */
const saysNow = (segments, line) => (line.words?.length ? heard(segments, line.words).map((w) => w[3]).join('').trim() : line.text);

/**
 * Put right what line `index` says. `was` is what it said on screen, so a line that has changed since isn't written
 * over. Words cut out of the recording are kept as they were, for the day the cut is taken back. Emptied, a line goes.
 */
function correct(data, segments, index, was, text) {
  const line = data.lines[index];
  if (!line || saysNow(segments, line) !== was) throw new Error('That line has changed. Press it again.');
  const clean = String(text).replace(/\s+/g, ' ').trim().slice(0, 2000);
  data.fixed = true;
  if (!line.words?.length) {
    if (clean) line.text = clean;
    else data.lines.splice(index, 1);
    return;
  }
  const shown = heard(segments, line.words);
  const hidden = line.words.filter((w) => !stillThere(segments, w));
  // Kept in the order of the recording's own sound, so a cut taken back puts its words where they were said.
  line.words = [...hidden, ...(clean ? retimed(shown, clean) : [])].sort((x, y) => (x[0] === y[0] ? x[1] - y[1] : 0));
  line.text = line.words.map((w) => w[3]).join('').trim();
  if (!line.words.length) data.lines.splice(index, 1);
}

/** The words of a line that are still in the recording, where they are now: { at, end, text } in frames. */
function wordsNow(segments, words) {
  return words.flatMap(([src, a, b, text]) => {
    const middle = Math.floor((a + b) / 2);
    const now = onTimeline(segments, [[src, middle, middle + 1]]);
    if (!now) return [];
    const whole = onTimeline(segments, [[src, a, b]]);
    return [{ at: whole.from, end: whole.to, text }];
  }).sort((x, y) => x.at - y.at);
}

/**
 * The lines as the recording now stands, in the order they are heard. A line with word times holds the words that are
 * left, each with its place; one made before there were any (1.11.1 and earlier) is as it was written.
 */
function view(data, segments, rate) {
  const lines = [];
  for (const [index, line] of data.lines.entries()) {
    const now = onTimeline(segments, line.pieces);
    if (!now) continue;
    if (line.words?.length) {
      const words = wordsNow(segments, line.words);
      if (!words.length) continue;
      lines.push({
        line: index,
        ...(line.who ? { who: line.who } : {}),
        at: words[0].at,
        from: words[0].at / rate,
        to: Math.max(...words.map((w) => w.end)) / rate,
        text: words.map((w) => w.text).join('').trim(),
        words: words.map((w) => ({ at: w.at, text: w.text })),
        partly: words.length < line.words.length,
      });
      continue;
    }
    const whole = line.pieces.reduce((n, [, a, b]) => n + b - a, 0);
    lines.push({ line: index, ...(line.who ? { who: line.who } : {}), at: now.from, from: now.from / rate, to: now.to / rate, text: line.text, partly: now.kept < whole });
  }
  return lines.sort((a, b) => a.at - b.at);
}

// ---- Files for other programs ----

function stamp(seconds, mark) {
  const ms = Math.round(seconds * 1000);
  const two = (n) => String(n).padStart(2, '0');
  return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)}${mark}${String(ms % 1000).padStart(3, '0')}`;
}

/** Lines with times that don't run into the next one, and last at least a tenth of a second. */
const timed = (lines) => lines.map((l, i) => {
  const next = lines[i + 1]?.from ?? Infinity;
  return { ...l, to: Math.max(l.from + 0.1, Math.min(l.to, next)) };
});

const marked = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const FORMATS = {
  /** The words alone, with a new paragraph where nothing was said for two seconds. */
  // With names, a new speaker starts a new paragraph too.
  txt: (lines) => lines.map((l, i) => {
    const changed = !!l.name && l.name !== lines[i - 1]?.name;
    return `${i ? (changed || l.from - lines[i - 1].to >= 2 ? '\n\n' : ' ') : ''}${changed ? `${l.name}: ` : ''}${l.text}`;
  }).join('') + '\n',
  srt: (lines) => timed(lines).map((l, i) => `${i + 1}\n${stamp(l.from, ',')} --> ${stamp(l.to, ',')}\n${l.name ? `${l.name}: ` : ''}${l.text}\n`).join('\n'),
  vtt: (lines) => `WEBVTT\n\n${timed(lines).map((l) => `${stamp(l.from, '.')} --> ${stamp(l.to, '.')}\n${l.name ? `<v ${marked(l.name)}>` : ''}${marked(l.text)}\n`).join('\n')}`,
};

module.exports = { RATE, LONGEST, cutPoint, silent, signature, under, onTimeline, listen, fileFor, load, save, remove, view, correct, retimed, FORMATS };
