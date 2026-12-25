'use strict';
// Finding where a guest's recording belongs in yours (v1.10.1), with no words and no AI.
//
// Two ways, in this order:
//   by sound  Each microphone heard some of the other person (a shared room, open speakers). The same sound is then in
//             both files, and it's matched sample for sample, in several places, which also shows a clock that ran a
//             little fast or slow.
//   by turns  Headphones on both sides, so the files share no sound. People mostly don't talk at once: the start is the
//             one where the two talk over each other least. Close, not exact.
// When neither is clear, nothing is found, and the guest stays where the person put them.
const STEP = 0.01;                 // seconds to one step of loudness
const APART = 300;                 // steps: two starts closer than this count as the same answer
const DRIFT = 500e-6;              // the most two recorders' clocks are taken to differ by

const pause = () => new Promise((resolve) => setImmediate(resolve));

/** Loudness in decibels, one value every STEP. */
async function loudness(reader) {
  const step = Math.round(reader.sampleRate * STEP);
  const out = new Float32Array(Math.floor(reader.frames / step));
  const ch = reader.channels;
  for (let i = 0; i < out.length; i += 1000) {
    const count = Math.min(1000, out.length - i);
    const x = reader.read(i * step, count * step);
    for (let j = 0; j < count; j++) {
      let sum = 0;
      for (let k = j * step * ch, end = k + step * ch; k < end; k++) sum += x[k] * x[k];
      out[i + j] = 10 * Math.log10(sum / (step * ch) + 1e-10);
    }
    await pause();
  }
  return out;
}

/** When someone is talking: 1 or 0 for each step. null when talk can't be told from quiet. */
function talking(db) {
  if (db.length < 200) return null;
  const sorted = Float32Array.from(db).sort();
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  const top = sorted[Math.floor(sorted.length * 0.95)];
  if (top - floor < 12) return null;
  const limit = floor + Math.max(8, (top - floor) * 0.4);
  const on = Float64Array.from(db, (v) => (v > limit ? 1 : 0));
  // A breath inside a sentence isn't a silence, and a click isn't talk.
  const tidy = (value, shorter) => {
    for (let i = 0; i < on.length;) {
      let j = i;
      while (j < on.length && on[j] === on[i]) j++;
      if (on[i] === value && j - i < shorter && i > 0 && j < on.length) on.fill(1 - value, i, j);
      i = j;
    }
  };
  tidy(0, 25);
  tidy(1, 8);
  return { on, floor };
}

/** The small rises and falls of loudness, syllable by syllable, with who is talking taken out. */
function detail(db, floor) {
  const clipped = Float64Array.from(db, (v) => Math.max(v, floor));
  const sums = running(clipped);
  return clipped.map((v, i) => {
    const a = Math.max(0, i - 15);
    const b = Math.min(clipped.length, i + 16);
    return v - (sums[b] - sums[a]) / (b - a);
  });
}

function running(values, square = false) {
  const out = new Float64Array(values.length + 1);
  for (let i = 0; i < values.length; i++) out[i + 1] = out[i] + (square ? values[i] * values[i] : values[i]);
  return out;
}

/** The fast Fourier transform, in place; `sign` -1 forward, 1 back (not scaled). The length is a power of two. */
function fft(re, im, sign) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (sign * 2 * Math.PI) / len;
    const half = len >> 1;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos(angle * k);
      const wi = Math.sin(angle * k);
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const r = re[j] * wr - im[j] * wi;
        const s = re[j] * wi + im[j] * wr;
        re[j] = re[i] - r;
        im[j] = im[i] - s;
        re[i] += r;
        im[i] += s;
      }
    }
  }
}

const room = (n) => 2 ** Math.ceil(Math.log2(n));

/** `out[lag]` = the sum of a[i + lag] × b[i], for lags that may be negative (at the end of the array). */
function correlate(a, b, size) {
  const [ar, ai, br, bi] = [0, 1, 2, 3].map(() => new Float64Array(size));
  ar.set(a);
  br.set(b);
  fft(ar, ai, -1);
  fft(br, bi, -1);
  for (let i = 0; i < size; i++) {
    const r = ar[i] * br[i] + ai[i] * bi[i];
    ai[i] = ai[i] * br[i] - ar[i] * bi[i];
    ar[i] = r;
  }
  fft(ar, ai, 1);
  for (let i = 0; i < size; i++) ar[i] /= size;
  return ar;
}

/**
 * How alike two lines of values are at every start of the second in the first: the correlation over the stretch they
 * share, weighted by how long that is. `from` is the start (in steps) of the first value.
 */
function alike(a, b) {
  const least = Math.max(300, Math.floor(Math.min(a.length, b.length) / 2));
  if (Math.min(a.length, b.length) < least) return null;
  const size = room(a.length + b.length);
  const cross = correlate(a, b, size);
  const [sa, saa, sb, sbb] = [running(a), running(a, true), running(b), running(b, true)];
  const from = least - b.length;
  const values = new Float64Array(a.length - least - from + 1);
  for (let i = 0; i < values.length; i++) {
    const lag = from + i;
    const a0 = Math.max(0, lag);
    const a1 = Math.min(a.length, lag + b.length);
    const n = a1 - a0;
    const x = sa[a1] - sa[a0];
    const y = sb[a1 - lag] - sb[a0 - lag];
    const vx = saa[a1] - saa[a0] - (x * x) / n;
    const vy = sbb[a1 - lag] - sbb[a0 - lag] - (y * y) / n;
    if (vx < 1e-6 || vy < 1e-6) continue;
    values[i] = ((cross[(lag + size) % size] - (x * y) / n) / Math.sqrt(vx * vy)) * Math.sqrt(n / 100);
  }
  return { from, values };
}

/** The best starts, none within APART of a better one: [{ lag, score }]. */
function peaks({ from, values }, count) {
  const order = [...values.keys()].sort((i, j) => values[j] - values[i]);
  const out = [];
  for (const i of order) {
    if (out.length >= count) break;
    if (out.every((p) => Math.abs(p.lag - from - i) >= APART)) out.push({ lag: from + i, score: values[i] });
  }
  return out;
}

/** The start where the two talk over each other least, if one stands out. In steps, or null. */
function byTurns(mine, theirs) {
  const found = alike(mine.on, theirs.on);
  if (!found) return null;
  const against = { from: found.from, values: found.values.map((v) => -v) };
  const [best, next] = peaks(against, 2);
  if (!best || best.score < 3.5 || (next && next.score > best.score * 0.75)) return null;
  // However it scores, people who are talking over each other aren't lined up.
  let both = 0;
  let n = 0;
  let a = 0;
  let b = 0;
  for (let i = Math.max(0, best.lag); i < Math.min(mine.on.length, best.lag + theirs.on.length); i++) {
    n++;
    a += mine.on[i];
    b += theirs.on[i - best.lag];
    both += mine.on[i] * theirs.on[i - best.lag];
  }
  if (!n || both > 0.4 * ((a * b) / n)) return null;
  // The answer is often a short flat stretch, the length of the gaps between turns: its middle.
  const at = best.lag - against.from;
  let low = at;
  let high = at;
  while (low > 0 && against.values[low - 1] >= best.score * 0.98) low--;
  while (high < against.values.length - 1 && against.values[high + 1] >= best.score * 0.98) high++;
  return against.from + (low + high) / 2;
}

/** A stretch of a take as one channel, silence where there's no take. */
function mono(reader, start, count) {
  const out = new Float64Array(count);
  const from = Math.max(0, start);
  const to = Math.min(reader.frames, start + count);
  if (to <= from) return out;
  const x = reader.read(from, to - from);
  for (let i = 0; i < to - from; i++) {
    let sum = 0;
    for (let c = 0; c < reader.channels; c++) sum += x[i * reader.channels + c];
    out[from - start + i] = sum / reader.channels;
  }
  return out;
}

/** The same, at `every`th the rate: all that the match looks at is speech, and it is several times quicker. */
function lower(reader, start, count, every) {
  const x = mono(reader, start, count * every);
  if (every === 1) return x;
  const out = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (let k = 0; k < every; k++) sum += x[i * every + k];
    out[i] = sum / every;
  }
  return out;
}

/**
 * Where `x` is found in `y`, which is longer by twice `search`: the place, 0 to 2 × search samples, or null when no one
 * place stands out. Only the shape in the speech band counts, not how loud each frequency is, so that a voice heard
 * faintly across a room still matches.
 */
function match(x, y, search, rate) {
  const size = room(y.length);
  const [xr, xi, yr, yi] = [0, 1, 2, 3].map(() => new Float64Array(size));
  xr.set(x);
  yr.set(y);
  fft(xr, xi, -1);
  fft(yr, yi, -1);
  const low = Math.floor((200 * size) / rate);
  const high = Math.ceil((Math.min(3500, rate * 0.45) * size) / rate);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let k = low; k <= high; k++) {
    const r = xr[k] * yr[k] + xi[k] * yi[k];
    const s = xr[k] * yi[k] - xi[k] * yr[k];
    const m = Math.hypot(r, s);
    if (m < 1e-12) continue;
    re[k] = r / m;
    im[k] = s / m;
    re[size - k] = re[k];
    im[size - k] = -im[k];
  }
  fft(re, im, 1);
  let best = 0;
  let power = 0;
  for (let i = 0; i <= 2 * search; i++) {
    power += re[i] * re[i];
    if (re[i] > re[best]) best = i;
  }
  const near = Math.round(rate * 0.003);
  let next = 0;
  for (let i = 0; i <= 2 * search; i++) if (Math.abs(i - best) > near && re[i] > next) next = re[i];
  const rms = Math.sqrt(power / (2 * search + 1));
  return re[best] > 6 * rms && re[best] > 1.5 * next ? best : null;
}

const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/**
 * Match the two sample for sample around a rough start (in samples), in up to twelve places. Each place that matches
 * says how far apart the files are there; a line through them gives the start and how fast their clock ran.
 */
async function bySound(mine, theirs, talk, start) {
  const rate = mine.sampleRate;
  const step = Math.round(rate * STEP);
  const from = Math.max(0, start);
  const to = Math.min(mine.frames, start + theirs.frames);
  const width = Math.min(rate * 5, Math.floor((to - from) / 3));
  if (width < rate) return null;
  const every = Math.max(1, Math.floor(rate / 16000));
  const search = Math.round((rate * 0.3) / every) * every;
  const lag = Math.round(start / step);
  const busy = (t) => {
    let n = 0;
    for (let i = Math.floor(t / step); i < (t + width) / step; i++) n += (talk.mine.on[i] || 0) + (talk.theirs.on[i - lag] || 0);
    return n;
  };
  const places = [];
  const parts = Math.min(12, Math.floor((to - from) / width));
  for (let p = 0; p < parts; p++) {
    const a = from + Math.floor(((to - from) * p) / parts);
    const b = from + Math.floor(((to - from) * (p + 1)) / parts) - width;
    let t = a;
    let most = -1;
    for (let c = a; c <= b; c += rate) {
      const n = busy(c);
      if (n > most) { most = n; t = c; }
    }
    if (most <= 0) continue;
    // Nothing in the first four places: this isn't where they belong.
    if (p >= 4 && !places.length) break;
    const short = Math.floor(width / every);
    const found = match(lower(mine, t, short, every), lower(theirs, t - start - search, short + (2 * search) / every, every), search / every, rate / every);
    if (found !== null) places.push({ t, apart: start + search - found * every });
    await pause();
  }
  if (places.length < 2) return null;
  const slopes = [];
  for (const a of places) for (const b of places) if (b.t - a.t >= rate * 30) slopes.push((b.apart - a.apart) / (b.t - a.t));
  let k = slopes.length ? median(slopes) : 0;
  if (Math.abs(k) > DRIFT) return null;
  // Sound takes a few thousandths of a second to cross a room, one way for each voice, so a difference that small
  // over the whole file says nothing about their clock.
  if (!slopes.length || Math.abs(k) * (places.at(-1).t - places[0].t) < rate * 0.012) k = 0;
  const c = median(places.map((p) => p.apart - k * p.t));
  const good = places.filter((p) => Math.abs(p.apart - k * p.t - c) <= rate * 0.012);
  if (good.length < 2 || good.length * 2 < places.length) return null;
  return { how: 'sound', at: Math.round(c / (1 - k)), rate: 1 - k, places: good.length };
}

/**
 * Where their recording starts in yours. `mine` and `theirs` are read like takes, with the same sample rate.
 * { how: 'sound' | 'turns', at (in your samples), rate (their samples to one of yours) }, or { how: null }.
 */
async function lineUp(mine, theirs) {
  const step = Math.round(mine.sampleRate * STEP);
  const dbMine = await loudness(mine);
  const dbTheirs = await loudness(theirs);
  const talk = { mine: talking(dbMine), theirs: talking(dbTheirs) };
  if (!talk.mine || !talk.theirs) return { how: null };
  const fine = alike(detail(dbMine, talk.mine.floor), detail(dbTheirs, talk.theirs.floor));
  await pause();
  const turns = byTurns(talk.mine, talk.theirs);
  // Every likely start is tried by sound: a match sample for sample can't come about by chance.
  const tries = [...(fine ? peaks(fine, 4).map((p) => p.lag) : []), ...(turns === null ? [] : [turns])];
  for (const lag of tries) {
    const found = await bySound(mine, theirs, talk, Math.round(lag * step));
    if (found) return found;
  }
  return turns === null ? { how: null } : { how: 'turns', at: Math.round(turns * step), rate: 1 };
}

/** How loud someone is while they talk, in decibels. null when talk can't be told from quiet. */
async function speechDb(reader) {
  const db = await loudness(reader);
  const talk = talking(db);
  if (!talk) return null;
  let power = 0;
  let n = 0;
  for (let i = 0; i < db.length; i++) if (talk.on[i]) { power += 10 ** (db[i] / 10); n++; }
  return n ? 10 * Math.log10(power / n) : null;
}

/** Where the quietest `seconds` of a recording begin, in frames: what its room sounds like with nobody talking. */
async function quietest(reader, seconds) {
  const db = await loudness(reader);
  const width = Math.min(db.length, Math.round(seconds / STEP));
  const sums = running(Float64Array.from(db, (v) => 10 ** (v / 10)));
  let best = 0;
  let least = Infinity;
  for (let i = 0; i + width <= db.length; i++) {
    const power = sums[i + width] - sums[i];
    // Digital silence is a gap in the file, not the room: it teaches nothing.
    if (power < least && power > width * 1e-9) { least = power; best = i; }
  }
  return best * Math.round(reader.sampleRate * STEP);
}

module.exports = { lineUp, loudness, talking, speechDb, quietest, fft };
