'use strict';
// The sound processing behind the effects (v1.2). Ordinary signal processing, written here: no AI and no libraries.
//
// A stage takes sound as one array per channel and gives back as much as it can: a stage that looks ahead holds some
// back until it has heard what follows, and gives the rest at flush(). Over a whole stream, as many samples come out
// as went in, in the same places, however the stream was cut into pieces.

const toDb = (x) => (x > 0 ? 20 * Math.log10(x) : -200);
const fromDb = (db) => 10 ** (db / 20);
const smoothing = (ms, rate) => Math.exp(-1 / ((ms / 1000) * rate));

// ---- Filters, from Robert Bristow-Johnson's Audio EQ Cookbook ----

function biquad(type, rate, hz, q, gainDb = 0) {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.49)) / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const A = 10 ** (gainDb / 40);
  const root = 2 * Math.sqrt(A) * alpha;
  let b;
  let a;
  if (type === 'lowpass') { b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]; a = [1 + alpha, -2 * cos, 1 - alpha]; }
  else if (type === 'highpass') { b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]; a = [1 + alpha, -2 * cos, 1 - alpha]; }
  else if (type === 'notch') { b = [1, -2 * cos, 1]; a = [1 + alpha, -2 * cos, 1 - alpha]; }
  else if (type === 'peak') { b = [1 + alpha * A, -2 * cos, 1 - alpha * A]; a = [1 + alpha / A, -2 * cos, 1 - alpha / A]; }
  else if (type === 'lowshelf') {
    b = [A * (A + 1 - (A - 1) * cos + root), 2 * A * (A - 1 - (A + 1) * cos), A * (A + 1 - (A - 1) * cos - root)];
    a = [A + 1 + (A - 1) * cos + root, -2 * (A - 1 + (A + 1) * cos), A + 1 + (A - 1) * cos - root];
  } else {
    b = [A * (A + 1 + (A - 1) * cos + root), -2 * A * (A - 1 + (A + 1) * cos), A * (A + 1 + (A - 1) * cos - root)];
    a = [A + 1 - (A - 1) * cos + root, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - root];
  }
  return { b: b.map((v) => v / a[0]), a: a.map((v) => v / a[0]) };
}

/** One filter's memory for one channel. */
function runner({ b, a }) {
  let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
  return (x) => {
    const y = b[0] * x + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = Math.abs(y) < 1e-20 ? 0 : y;
    return y;
  };
}

/** A stage that works a sample at a time and holds nothing back. `make(channels)` gives (frame) => void. */
function immediate(channels, process) {
  const frame = new Float64Array(channels);
  return {
    process(input) {
      const n = input[0].length;
      const out = input.map(() => new Float64Array(n));
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < channels; c++) frame[c] = input[c][i];
        process(frame);
        for (let c = 0; c < channels; c++) out[c][i] = frame[c];
      }
      return out;
    },
    flush: () => Array.from({ length: channels }, () => new Float64Array(0)),
  };
}

/** Filters one after another, with the same arithmetic as runner(), in one tight loop. */
function filters(channels, list) {
  const state = Array.from({ length: channels }, () => new Float64Array(list.length * 4));
  const run = (input, memory) => {
    const out = Float64Array.from(input);
    for (let f = 0; f < list.length; f++) {
      const { b: [b0, b1, b2], a: [, a1, a2] } = list[f];
      const m = f * 4;
      let x1 = memory[m]; let x2 = memory[m + 1]; let y1 = memory[m + 2]; let y2 = memory[m + 3];
      for (let i = 0; i < out.length; i++) {
        const x = out[i];
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y < 1e-20 && y > -1e-20 ? 0 : y;
        out[i] = y;
      }
      memory[m] = x1; memory[m + 1] = x2; memory[m + 2] = y1; memory[m + 3] = y2;
    }
    return out;
  };
  return {
    process: (input) => input.map((side, c) => run(side, state[c])),
    flush: () => Array.from({ length: channels }, () => new Float64Array(0)),
  };
}

/** Mains hum: a narrow notch at the mains frequency and at each of its harmonics, 3 Hz wide. */
function hum(channels, rate, { mains, harmonics }) {
  const list = [];
  for (let k = 1; k <= harmonics && mains * k < rate * 0.45; k++) list.push(biquad('notch', rate, mains * k, (mains * k) / 3));
  return filters(channels, list);
}

function eq(channels, rate, { highpass, low, mid, midHz, high }) {
  const list = [];
  if (highpass) list.push(biquad('highpass', rate, 80, Math.SQRT1_2));
  if (low) list.push(biquad('lowshelf', rate, 150, Math.SQRT1_2, low));
  if (mid) list.push(biquad('peak', rate, midHz, 1, mid));
  if (high) list.push(biquad('highshelf', rate, 6000, Math.SQRT1_2, high));
  return filters(channels, list);
}

// ---- Taking one band out of the sound ----
//
// To turn down one part of the sound and leave the rest, the part has to line up with the whole exactly, or taking it
// away doesn't remove it. These filters delay every frequency by the same time, so the rest is simply the sound, that
// much later, less the part.

/** A low-pass made of three running averages `width` samples wide (odd). Delays by 1.5 × (width − 1) samples. */
function averageLow(width) {
  const stage = () => {
    const ring = new Float64Array(width);
    let at = 0;
    let sum = 0;
    return (x) => {
      sum += x - ring[at];
      ring[at] = x;
      at = (at + 1) % width;
      return sum / width;
    };
  };
  const [a, b, c] = [stage(), stage(), stage()];
  const f = (x) => c(b(a(x)));
  f.delay = (3 * (width - 1)) / 2;
  return f;
}

/** A windowed-sinc low-pass of `taps` taps (odd), cutting off at `hz`. Delays by (taps − 1) / 2 samples. */
function sincLow(rate, hz, taps) {
  const mid = (taps - 1) / 2;
  const h = Float64Array.from({ length: taps }, (_, n) => {
    const x = (2 * Math.PI * hz * (n - mid)) / rate;
    return (x === 0 ? 1 : Math.sin(x) / x) * (0.54 - 0.46 * Math.cos((2 * Math.PI * n) / (taps - 1)));
  });
  const sum = h.reduce((a, b) => a + b, 0);
  for (let i = 0; i < taps; i++) h[i] /= sum;
  const ring = new Float64Array(taps);
  let at = 0;
  const f = (x) => {
    ring[at] = x;
    at = (at + 1) % taps;
    let y = 0;
    for (let k = 0, i = at; k < taps; k++, i = i + 1 === taps ? 0 : i + 1) y += h[k] * ring[i];
    return y;
  };
  f.delay = mid;
  return f;
}

/**
 * A stage that turns down one band. `gainFor(late, band)` is given each frame, as the sound and the band for every
 * channel, and gives the band's gain `ahead` frames before that frame comes out, so it can act in time. A gain of
 * exactly 1 gives the sound back exactly.
 */
function bandStage(channels, makeBand, ahead, gainFor) {
  const bands = Array.from({ length: channels }, makeBand);
  const delay = bands[0].split.delay;
  const rings = (n) => Array.from({ length: channels }, () => new Float64Array(n));
  const lines = rings(delay + 1);       // the sound, held back as long as the filter holds the band
  const waitingSound = rings(ahead + 1);
  const waitingBand = rings(ahead + 1);
  const late = new Float64Array(channels);
  const band = new Float64Array(channels);
  const frame = new Float64Array(channels);
  let at = 0;                           // in `lines`
  let first = 0;                        // the oldest frame waiting
  let waiting = 0;
  let early = delay;                    // the filter's first outputs belong to before the start
  let gain = 1;
  let fed = 0;
  let given = 0;
  let out = null;
  let made = 0;

  const emit = () => {
    for (let c = 0; c < channels; c++) out[c][made] = waitingSound[c][first] - waitingBand[c][first] * (1 - gain);
    made++;
    given++;
    waiting--;
    first = (first + 1) % (ahead + 1);
  };
  const step = () => {
    for (let c = 0; c < channels; c++) {
      const b = bands[c].split(frame[c]);
      lines[c][at] = frame[c];
      late[c] = lines[c][(at + 1) % (delay + 1)];
      band[c] = bands[c].keep(late[c], b);
    }
    at = (at + 1) % (delay + 1);
    if (early > 0) { early--; return; }
    gain = gainFor(late, band);
    const free = (first + waiting) % (ahead + 1);
    for (let c = 0; c < channels; c++) { waitingSound[c][free] = late[c]; waitingBand[c][free] = band[c]; }
    waiting++;
    if (waiting > ahead) emit();
  };
  const room = (n) => { out = rings(n); made = 0; };
  const done = () => out.map((o) => o.subarray(0, made));
  return {
    process(input) {
      room(input[0].length + ahead);
      for (let i = 0; i < input[0].length; i++) {
        for (let c = 0; c < channels; c++) frame[c] = input[c][i];
        fed++;
        step();
      }
      return done();
    },
    flush() {
      room(delay + ahead + 1);
      frame.fill(0);
      for (let i = 0; i < delay; i++) step();
      while (given < fed && waiting) emit();
      return done();
    },
  };
}

// ---- Noise reduction ----

/** A radix-2 Fourier transform of a fixed size, in place. `back` gives the inverse. */
function fourier(size) {
  const cos = new Float64Array(size / 2);
  const sin = new Float64Array(size / 2);
  for (let i = 0; i < size / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / size); sin[i] = Math.sin((2 * Math.PI * i) / size); }
  const swap = new Uint32Array(size);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    swap[i] = j;
  }
  return (re, im, back = false) => {
    for (let i = 1; i < size; i++) {
      const j = swap[i];
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= size; len <<= 1) {
      const half = len >> 1;
      const stride = size / len;
      for (let from = 0; from < size; from += len) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * stride];
          const wi = back ? sin[k * stride] : -sin[k * stride];
          const a = from + k;
          const b = a + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
    if (back) for (let i = 0; i < size; i++) { re[i] /= size; im[i] /= size; }
  };
}

/** The length of the pieces noise reduction works in: about 40 ms, a power of two. */
const frameSize = (rate) => 2 ** Math.round(Math.log2(rate * 0.043));
const rootHann = (size) => Float64Array.from({ length: size }, (_, i) => Math.sin((Math.PI * i) / size));

/** What the room sounds like: the average power at each frequency over a stretch of it, one array per channel. */
function learnNoise(sides, rate) {
  const size = frameSize(rate);
  const run = fourier(size);
  const window = rootHann(size);
  const power = new Float64Array(size / 2 + 1);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let count = 0;
  for (let at = 0; at + size <= sides[0].length; at += size / 4) {
    for (const side of sides) {
      for (let i = 0; i < size; i++) { re[i] = side[at + i] * window[i]; im[i] = 0; }
      run(re, im);
      for (let k = 0; k < power.length; k++) power[k] += re[k] * re[k] + im[k] * im[k];
      count++;
    }
  }
  if (!count) throw new Error('The room tone is too short to learn the room from');
  return power.map((p) => p / count);
}

/**
 * Noise reduction by what the room tone taught: at each frequency, sound near the room's own level is turned down by up
 * to `amountDb`, and sound well above it is let through. How much is worked out smoothly from one moment to the next
 * (Ephraim and Malah's "decision-directed" estimate with a Wiener gain), which keeps what's left from warbling.
 */
function noise(channels, rate, { amountDb }, { profile }) {
  const size = frameSize(rate);
  const hop = size / 4;
  const bins = size / 2 + 1;
  const run = fourier(size);
  const window = rootHann(size);
  const floor = fromDb(-amountDb);
  const re = Array.from({ length: channels }, () => new Float64Array(size));
  const im = Array.from({ length: channels }, () => new Float64Array(size));
  const overlap = Array.from({ length: channels }, () => new Float64Array(size));
  const clean_ = new Float64Array(bins);        // how far above the room the last piece came out, at each frequency
  const gain = new Float64Array(bins);
  let waiting = Array.from({ length: channels }, () => new Float64Array(size - hop));
  let skip = size - hop;                        // output that belongs to before the start
  let fed = 0;
  let given = 0;

  const work = (final) => {
    const out = Array.from({ length: channels }, () => []);
    let at = 0;
    while (waiting[0].length - at >= size) {
      for (let c = 0; c < channels; c++) {
        for (let i = 0; i < size; i++) { re[c][i] = waiting[c][at + i] * window[i]; im[c][i] = 0; }
        run(re[c], im[c]);
      }
      for (let k = 0; k < bins; k++) {
        let p = 0;
        for (let c = 0; c < channels; c++) p += re[c][k] * re[c][k] + im[c][k] * im[c][k];
        const above = p / channels / (profile[k] * 1.5 + 1e-20);
        const expected = 0.98 * clean_[k] + 0.02 * Math.max(above - 1, 0);
        const g = Math.max(floor, expected / (1 + expected));
        gain[k] = g;
        clean_[k] = g * g * above;
      }
      // Smoothed a little across neighbouring frequencies, and put back.
      for (let k = 0; k < bins; k++) {
        const g = 0.25 * gain[Math.max(0, k - 1)] + 0.5 * gain[k] + 0.25 * gain[Math.min(bins - 1, k + 1)];
        for (let c = 0; c < channels; c++) {
          re[c][k] *= g; im[c][k] *= g;
          if (k && k < size / 2) { re[c][size - k] *= g; im[c][size - k] *= g; }
        }
      }
      for (let c = 0; c < channels; c++) {
        run(re[c], im[c], true);
        // Windows of this shape, a quarter apart, add up to two.
        for (let i = 0; i < size; i++) overlap[c][i] += (re[c][i] * window[i]) / 2;
      }
      const drop = Math.min(skip, hop);
      skip -= drop;
      const n = final ? Math.min(hop - drop, fed - given) : hop - drop;
      for (let c = 0; c < channels; c++) {
        if (n > 0) out[c].push(overlap[c].slice(drop, drop + n));
        overlap[c].copyWithin(0, hop);
        overlap[c].fill(0, size - hop);
      }
      given += Math.max(0, n);
      at += hop;
    }
    if (at) waiting = waiting.map((w) => w.slice(at));
    return out.map((list) => {
      const joined = new Float64Array(list.reduce((s, p) => s + p.length, 0));
      let to = 0;
      for (const p of list) { joined.set(p, to); to += p.length; }
      return joined;
    });
  };
  const append = (input) => {
    waiting = waiting.map((w, c) => {
      const next = new Float64Array(w.length + input[c].length);
      next.set(w);
      next.set(input[c], w.length);
      return next;
    });
  };
  return {
    process(input) {
      append(input);
      fed += input[0].length;
      return work(false);
    },
    flush() {
      append(Array.from({ length: channels }, () => new Float64Array(size * 2)));
      return work(true);
    },
  };
}

/** A plain change of level. */
function gain(channels, gainDb) {
  const g = fromDb(gainDb);
  return immediate(channels, (frame) => { for (let c = 0; c < channels; c++) frame[c] *= g; });
}

// ---- Stages that look ahead ----

/**
 * Work through the stream in blocks of `hop` samples. `work(buffers, from, to)` may change samples [from, to) of the
 * buffers in place, looking as far as `before` samples back and `after` ahead. The blocks fall at the same places
 * whatever size the pieces fed in are.
 */
function blocks(channels, { hop, before, after }, work) {
  let buffers = Array.from({ length: channels }, () => new Float64Array(before));
  let ready = before;                        // where the next block starts in the buffers
  let silent = before;                       // padding still at the front, from before the stream began
  const run = (final) => {
    const out = Array.from({ length: channels }, () => []);
    for (;;) {
      const waiting = buffers[0].length - ready;
      if (waiting <= 0 || (!final && waiting < hop + after)) break;
      const to = ready + Math.min(hop, waiting);
      work(buffers, ready, to, silent);
      for (let c = 0; c < channels; c++) out[c].push(buffers[c].slice(ready, to));
      ready = to;
    }
    // What's been done with is let go, once.
    const drop = ready - before;
    if (drop > 0) {
      buffers = buffers.map((b) => b.slice(drop));
      ready = before;
      silent = Math.max(0, silent - drop);
    }
    return out.map((list) => {
      const joined = new Float64Array(list.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of list) { joined.set(p, at); at += p.length; }
      return joined;
    });
  };
  return {
    process(input) {
      buffers = buffers.map((b, c) => {
        const next = new Float64Array(b.length + input[c].length);
        next.set(b);
        next.set(input[c], b.length);
        return next;
      });
      return run(false);
    },
    flush: () => run(true),
  };
}

const windows = new Map();

/** Linear prediction by Levinson-Durbin: the weights that best foretell each sample from the `order` before it. */
function predictor(x, order) {
  const r = new Float64Array(order + 1);
  let shape = windows.get(x.length);
  if (!shape) {
    shape = new Float64Array(x.length);
    for (let i = 0; i < x.length; i++) shape[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / x.length);
    if (windows.size < 8) windows.set(x.length, shape);
  }
  const windowed = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) windowed[i] = x[i] * shape[i];
  for (let lag = 0; lag <= order; lag++) for (let i = lag; i < windowed.length; i++) r[lag] += windowed[i] * windowed[i - lag];
  if (r[0] < 1e-12) return null;
  r[0] *= 1 + 1e-9;
  const a = new Float64Array(order + 1);
  a[0] = 1;
  let error = r[0];
  for (let i = 1; i <= order; i++) {
    let sum = r[i];
    for (let k = 1; k < i; k++) sum += a[k] * r[i - k];
    const k = -sum / error;
    const prev = a.slice(0, i);
    for (let j = 1; j < i; j++) a[j] = prev[j] + k * prev[i - j];
    a[i] = k;
    error *= 1 - k * k;
    if (error <= 0) break;
  }
  return a;
}

/** Fill x[start..end) with the samples the predictor finds most likely, given what's on both sides. */
function rebuild(x, start, end, a) {
  const p = a.length - 1;
  const b = new Float64Array(p + 1);
  for (let lag = 0; lag <= p; lag++) for (let k = 0; k + lag <= p; k++) b[lag] += a[k] * a[k + lag];
  const n = end - start;
  const m = Array.from({ length: n }, (_, i) => Float64Array.from({ length: n }, (_, j) => (Math.abs(i - j) <= p ? b[Math.abs(i - j)] : 0)));
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    for (let j = Math.max(0, start + i - p); j <= Math.min(x.length - 1, start + i + p); j++) {
      if (j < start || j >= end) v[i] -= b[Math.abs(start + i - j)] * x[j];
    }
  }
  // The matrix is symmetric, positive and banded, so plain elimination without swapping rows is safe.
  for (let k = 0; k < n; k++) {
    for (let i = k + 1; i < Math.min(n, k + p + 1); i++) {
      const f = m[i][k] / m[k][k];
      for (let j = k; j < Math.min(n, k + p + 1); j++) m[i][j] -= f * m[k][j];
      v[i] -= f * v[k];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = v[i];
    for (let j = i + 1; j < Math.min(n, i + p + 1); j++) sum -= m[i][j] * x[start + j];
    x[start + i] = sum / m[i][i];
  }
}

/**
 * Clicks and mouth noises: very short spikes that the sound around them gives no reason to expect. They're found in
 * what linear prediction can't foretell, and the samples are built again from both sides. Anything longer than 4 ms is
 * left alone. `sensitivity` runs from 1 (only the plainest) to 10.
 */
function clicks(channels, rate, { sensitivity }) {
  const order = 32;
  const longest = Math.round(rate * 0.004);
  const threshold = 15 - sensitivity;
  return blocks(channels, { hop: 2048, before: 2048, after: 2048 }, (buffers, from, to, silent) => {
    for (const x of buffers) {
      const lo = from - 1024;
      const hi = Math.min(x.length, to + 1024);
      const a = predictor(x.subarray(lo, hi), order);
      if (!a) continue;
      const residual = new Float64Array(hi - lo);
      const sizes = new Float64Array(hi - lo);
      for (let n = lo; n < hi; n++) {
        let e = x[n];                       // `lo` is at least `order` into the buffer, which starts with `before` samples
        for (let k = 1; k <= order; k++) e += a[k] * x[n - k];
        residual[n - lo] = e;
        sizes[n - lo] = e < 0 ? -e : e;
      }
      // The middle value of the sizes: a click hardly moves it, so it says what's usual here.
      sizes.sort();
      const usual = Math.max(1e-5, sizes[sizes.length >> 1] * 1.4826);
      let n = from;
      // Where the stream itself starts and stops looks like a jump from silence, which isn't a click.
      const first = Math.max(from, silent + order + 8);
      while (n < to) {
        if (n < first || n >= x.length - order - 8) { n++; continue; }
        if (Math.abs(residual[n - lo]) <= threshold * usual) { n++; continue; }
        let end = n + 1;
        // Spikes close together are one click. The predictor smears each over the samples after it.
        for (let m = n + 1; m < Math.min(hi, end + 24); m++) if (Math.abs(residual[m - lo]) > threshold * usual * 0.6) end = m + 1;
        const start = Math.max(order, n - 3);
        const stop = Math.min(x.length - order, end + 3);
        if (stop - start <= longest && stop > start) rebuild(x, start, stop, a);
        n = Math.max(end, n + 1);
      }
    }
  });
}

/**
 * The thump of a P or a B: a sudden rush of low sound. When the part below about 160 Hz jumps well above both what it
 * has been and the rest of the voice, that part alone is turned down by up to `amountDb`.
 */
function plosives(channels, rate, { amountDb }) {
  const width = Math.round((0.25 * rate) / 160) | 1;
  const ahead = Math.round(rate * 0.008);
  const fast = smoothing(6, rate);
  const slow = smoothing(400, rate);
  const open = smoothing(2, rate);
  const close = smoothing(60, rate);
  const floor = fromDb(-amountDb);
  let lowNow = 0; let restNow = 0; let lowUsual = 0; let gain = 1; let holding = 0;
  return bandStage(channels, () => ({ split: averageLow(width), keep: (late, low) => low }), ahead, (sound, band) => {
    let low = 0;
    let rest = 0;
    for (let c = 0; c < channels; c++) { low += band[c] * band[c]; rest += (sound[c] - band[c]) ** 2; }
    lowNow = fast * lowNow + (1 - fast) * (low / channels);
    restNow = fast * restNow + (1 - fast) * (rest / channels);
    if (lowNow > 1e-4 && lowNow > 6 * lowUsual && lowNow > 1.5 * restNow) holding = ahead + Math.round(rate * 0.03);
    // What's usual follows slowly, and a thump barely moves it.
    lowUsual = slow * lowUsual + (1 - slow) * Math.min(lowNow, 4 * lowUsual + 1e-6);
    const want = holding > 0 ? floor : 1;
    holding--;
    const k = want < gain ? open : close;
    gain = k * gain + (1 - k) * want;
    if (gain > 0.9999) gain = 1;
    return gain;
  });
}

/** Evens out loud and soft: above the threshold, `ratio` dB in becomes 1 dB out, with a soft 6 dB knee. */
function compressor(channels, rate, { thresholdDb, ratio, attackMs, releaseMs, makeupDb }) {
  const level = smoothing(10, rate);
  const attack = smoothing(attackMs, rate);
  const release = smoothing(releaseMs, rate);
  const knee = 6;
  let power = 0;
  let reduction = 0;
  return immediate(channels, (frame) => {
    let sum = 0;
    for (const v of frame) sum += v * v;
    power = level * power + (1 - level) * (sum / channels);
    // As peak level of a sine of that power, so the threshold reads like the meter's peak for a plain tone.
    const over = 10 * Math.log10(power * 2 + 1e-20) - thresholdDb;
    const slope = 1 - 1 / ratio;
    const want = over <= -knee / 2 ? 0 : over >= knee / 2 ? slope * over : (slope * (over + knee / 2) ** 2) / (2 * knee);
    const k = want > reduction ? attack : release;
    reduction = k * reduction + (1 - k) * want;
    const g = fromDb(makeupDb - reduction);
    for (let c = 0; c < channels; c++) frame[c] *= g;
  });
}

/** Softer S sounds: when the part above `hz` is louder than the threshold, that part alone is turned down. */
function deesser(channels, rate, { thresholdDb, amountDb, hz }) {
  const attack = smoothing(1, rate);
  const release = smoothing(60, rate);
  const ahead = Math.round(rate * 0.001);
  let power = 0;
  return bandStage(channels, () => ({ split: sincLow(rate, Math.min(hz, rate * 0.45), 95), keep: (late, low) => late - low }), ahead, (sound, high) => {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += high[c] * high[c];
    const now = sum / channels;
    const k = now > power ? attack : release;
    power = k * power + (1 - k) * now;
    const over = 10 * Math.log10(power * 2 + 1e-20) - thresholdDb;
    return over <= 0 ? 1 : fromDb(-Math.min(amountDb, over));
  });
}

/** The filter for hearing the peaks between samples: four times oversampling, 48 taps a phase, as the meter does. */
const TAPS = 48;
const HALF = TAPS / 2;
const BETWEEN = (() => {
  const phases = [];
  for (let p = 1; p < 4; p++) {
    const taps = new Float64Array(TAPS);
    let sum = 0;
    for (let k = 0; k < TAPS; k++) {
      const t = k - (HALF - 1) - p / 4;
      const sinc = Math.sin(Math.PI * t) / (Math.PI * t);
      const w = (Math.PI * (t + HALF)) / HALF;
      taps[k] = sinc * (0.42 - 0.5 * Math.cos(w) + 0.08 * Math.cos(2 * w));
      sum += taps[k];
    }
    phases.push(taps.map((v) => v / sum));
  }
  return phases;
})();

/**
 * Keeps peaks under the ceiling, the ones between samples too. It looks 5 ms ahead, so the level is already down when
 * a peak arrives, and comes back over about a tenth of a second.
 */
function limiter(channels, rate, { ceilingDb }) {
  // A hair under, for what the filter can't hear between samples.
  const ceiling = fromDb(ceilingDb - 0.15);
  const look = Math.max(2, Math.round(rate * 0.005));
  const release = smoothing(80, rate);
  // The filter can't raise a peak by more than this, so quieter stretches needn't be looked at between samples.
  const reach = Math.max(...BETWEEN.map((taps) => taps.reduce((n, v) => n + Math.abs(v), 0)));
  // The peaks after a sample are known once the filter has heard what follows it.
  const delay = HALF;
  const size = look + delay + 4;
  const history = Array.from({ length: channels }, () => new Float64Array(TAPS * 2));
  const held = Array.from({ length: channels }, () => new Float64Array(size));
  const need = new Float64Array(size);     // the gain each waiting frame needs
  const lowAt = new Float64Array(size);    // a queue of [frame, gain], gains rising: the lowest of the next `look`
  const lowGain = new Float64Array(size);
  let lowFirst = 0;
  let lowCount = 0;
  const recent = new Float64Array(look).fill(1);
  let recentSum = look;
  let write = 0;                           // in `history`
  let loudAt = -TAPS;                      // the last sample loud enough to matter
  let measured = 0;
  let fed = 0;
  let seen = 0;                            // frames whose need is known
  let planned = 0;                         // frames given out
  let envelope = 1;
  let before = 1;                          // what the peak just before needed
  let out = null;
  let made = 0;

  /** Take in a frame, and give the highest level at and just after the sample the filter has reached. */
  const hear = (values, i) => {
    let loud = false;
    for (let c = 0; c < channels; c++) {
      const v = values ? values[c][i] : 0;
      history[c][write] = v;
      history[c][write + TAPS] = v;        // twice, so a run of TAPS is always in one piece
      if (v * reach > ceiling || -v * reach > ceiling) loud = true;
    }
    write = (write + 1) % TAPS;
    if (loud) loudAt = measured;
    measured++;
    if (measured - loudAt > TAPS) return 0;
    let peak = 0;
    for (let c = 0; c < channels; c++) {
      const h = history[c];
      const own = Math.abs(h[write + HALF - 1]);
      if (own > peak) peak = own;
      for (let p = 0; p < 3; p++) {
        const taps = BETWEEN[p];
        let sum = 0;
        for (let k = 0; k < TAPS; k++) sum += taps[k] * h[write + k];
        if (sum > peak) peak = sum;
        else if (-sum > peak) peak = -sum;
      }
    }
    return peak;
  };

  const learn = (peak) => {
    const own = peak > ceiling ? ceiling / peak : 1;
    // A peak between two samples needs both of them down.
    const gain = own < before ? own : before;
    before = own;
    while (lowCount && lowGain[(lowFirst + lowCount - 1) % size] >= gain) lowCount--;
    lowAt[(lowFirst + lowCount) % size] = seen;
    lowGain[(lowFirst + lowCount) % size] = gain;
    lowCount++;
    need[seen % size] = gain;
    seen++;
  };

  const advance = (final) => {
    while (planned < seen && (final || planned + look <= seen)) {
      while (lowCount && lowAt[lowFirst] < planned) { lowFirst = (lowFirst + 1) % size; lowCount--; }
      // The lowest gain needed over the next `look` samples, then a slow way back up.
      const lowest = lowCount ? lowGain[lowFirst] : 1;
      envelope = lowest < envelope ? lowest : release * envelope + (1 - release) * lowest;
      if (envelope > 0.999999) envelope = 1;
      // Averaged over `look`, so the gain slides down. Every value in the average is already low enough.
      const slot = planned % look;
      recentSum += envelope - recent[slot];
      recent[slot] = envelope;
      // Added up afresh now and then, so rounding can't creep in.
      if (slot === 0) { recentSum = 0; for (let k = 0; k < look; k++) recentSum += recent[k]; }
      let g = recentSum / look;
      if (g > 0.999999999) g = 1;
      if (need[planned % size] < g) g = need[planned % size];
      for (let c = 0; c < channels; c++) out[c][made] = held[c][planned % size] * g;
      made++;
      planned++;
    }
  };
  const room = (n) => { out = Array.from({ length: channels }, () => new Float64Array(n)); made = 0; };
  const done = () => out.map((o) => o.subarray(0, made));
  return {
    process(input) {
      room(input[0].length + size);
      for (let i = 0; i < input[0].length; i++) {
        for (let c = 0; c < channels; c++) held[c][fed % size] = input[c][i];
        const peak = hear(input, i);
        fed++;
        if (fed > delay) learn(peak);
        advance(false);
      }
      return done();
    },
    flush() {
      room(size);
      const missing = Math.min(delay, fed);
      for (let i = 0; i < delay; i++) {
        const peak = hear(null, 0);
        if (i >= delay - missing) learn(peak);
      }
      advance(true);
      return done();
    },
  };
}

/** Smart noise removal: RNNoise, if it has been downloaded (see denoise.js). */
const denoise = (channels, rate, settings) => require('./denoise').denoise(channels, rate, settings);

module.exports = { biquad, runner, blocks, immediate, averageLow, sincLow, fourier, learnNoise, noise, denoise, gain, hum, clicks, plosives, eq, compressor, deesser, limiter, toDb, fromDb };
