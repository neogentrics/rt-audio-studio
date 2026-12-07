'use strict';
// Smart noise removal (v1.4): RNNoise, a small neural noise remover from Xiph.Org (BSD-3-Clause), built to WebAssembly.
// It is an optional download. The app ships without it, says what it is, how big it is and what licence it has before it
// fetches anything, checks the file against a fixed size and SHA-256 before it keeps it, and runs it on this computer.
// Nothing of the person's, no sound and no name, is ever sent: the download is one plain request for one fixed address.
//
// RNNoise works on 48 kHz sound, 480 samples (10 ms) at a time, one voice at a time. Sound at another rate is changed to
// 48 kHz and back with the app's own resampler, and each channel has its own RNNoise. Its output runs LATENCY samples
// behind its input, so the stage drops them from the start and finishes the end with silence: what comes out is exactly
// as long as what went in, and lines up with it.
const crypto = require('node:crypto');
const path = require('node:path');
const { Disk } = require('./disk');
const { Resampler } = require('./resample');

const ENGINE = {
  id: 'rnnoise',
  name: 'RNNoise',
  licence: 'BSD-3-Clause',
  // The WebAssembly build of RNNoise in the npm package @sapphi-red/web-noise-suppressor 0.4.2 (MIT), made from
  // shiguredo/rnnoise-wasm (Apache-2.0), which is xiph/rnnoise (BSD-3-Clause). The address is fixed to that one version.
  url: 'https://cdn.jsdelivr.net/npm/@sapphi-red/web-noise-suppressor@0.4.2/dist/rnnoise.wasm',
  host: 'cdn.jsdelivr.net',
  bytes: 152656,
  sha256: '8b60a2ab88fdae2d1a9f940249d0eb072f28ba8e796f7304347b4e07839c8853',
  file: 'rnnoise-0.4.2.wasm',
};
const RATE = 48000;
const FRAME = 480;
/** How far RNNoise's output runs behind its input, in samples at 48 kHz (the test checks it against the sound). */
const LATENCY = 480;
const SCALE = 32768;          // RNNoise takes and gives floats on a 16-bit scale

const disk = new Disk();
let folder = null;            // where downloaded engines are kept
let compiled = null;          // { key, module }

class NotInstalled extends Error {
  constructor() { super('Smart noise removal needs its download first'); }
}

/** Where downloaded engines are kept. Called once, when the app starts, and by tests. */
function setFolder(dir) {
  folder = dir;
  compiled = null;
}

const location = () => {
  if (!folder) throw new NotInstalled();
  return path.join(folder, ENGINE.file);
};

const sum = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const genuine = (bytes) => bytes.length === ENGINE.bytes && sum(bytes) === ENGINE.sha256;

/** What the person is told before anything is downloaded, and whether it's already here. */
function status() {
  let installed = false;
  try { installed = !!folder && genuine(disk.readFile(location())); } catch { /* not there */ }
  return { id: ENGINE.id, name: ENGINE.name, licence: ENGINE.licence, bytes: ENGINE.bytes, host: ENGINE.host, installed };
}

/**
 * Download the engine, check it, and keep it. `fetchFile(url)` gives the bytes (the real one is a plain GET); tests give
 * their own. A file of the wrong size or sum is thrown away, whatever served it.
 */
async function install(fetchFile, url = ENGINE.url) {
  if (!folder) throw new NotInstalled();
  let bytes;
  try { bytes = await fetchFile(url); } catch { throw new Error('The download didn’t finish. Check the internet connection and try again.'); }
  bytes = Buffer.from(bytes);
  if (!genuine(bytes)) throw new Error('The download wasn’t the file it should be, so it was not kept.');
  disk.mkdir(folder);
  disk.writeFileAtomic(location(), bytes);
  compiled = null;
  return status();
}

/** Take it off this computer again. */
function uninstall() {
  if (folder) disk.remove(location());
  compiled = null;
  return status();
}

/** The compiled engine. It is read and checked again each time it is first used, so a damaged file is never run. */
function engine() {
  const file = location();
  let bytes;
  try { bytes = disk.readFile(file); } catch { throw new NotInstalled(); }
  if (!genuine(bytes)) throw new NotInstalled();
  if (!compiled) compiled = new WebAssembly.Module(bytes);
  return compiled;
}

/** One running RNNoise, with its own memory, holding a voice for each channel. */
function instance(voices) {
  let memory;
  const imports = {
    env: {
      // Returns nothing: the engine reads this import's result as a number, and a typed array would be turned into text.
      emscripten_memcpy_big: (to, from, n) => { new Uint8Array(memory.buffer).copyWithin(to, from, from + n); },
      emscripten_resize_heap: () => 0,
      __assert_fail: () => { throw new Error('Smart noise removal could not start'); },
    },
  };
  const x = new WebAssembly.Instance(engine(), imports).exports;
  memory = x.memory;
  x.emscripten_stack_init?.();       // as the build's own loader does first
  x.__wasm_call_ctors?.();
  if (x.rnnoise_get_frame_size() !== FRAME) throw new Error('Smart noise removal could not start');
  let heap = new Float32Array(memory.buffer);
  const input = x.malloc(FRAME * 4);
  const output = x.malloc(FRAME * 4);
  const states = Array.from({ length: voices }, () => x.rnnoise_create(0));
  if (!input || !output || states.some((s) => !s)) throw new Error('Smart noise removal could not start');
  return {
    /** One frame of 480 samples through voice `v`, in place. */
    frame(v, samples) {
      if (heap.buffer !== memory.buffer) heap = new Float32Array(memory.buffer);
      const at = input / 4;
      for (let i = 0; i < FRAME; i++) heap[at + i] = samples[i] * SCALE;
      x.rnnoise_process_frame(states[v], output, input);
      const out = output / 4;
      for (let i = 0; i < FRAME; i++) samples[i] = heap[out + i] / SCALE;
    },
    close() {
      for (const s of states) x.rnnoise_destroy(s);
      x.free(input);
      x.free(output);
    },
  };
}

/** A growing line of samples, taken from the front. */
class Line {
  constructor() { this.parts = []; this.length = 0; }

  push(samples) {
    if (!samples.length) return;
    this.parts.push(samples);
    this.length += samples.length;
  }

  take(n) {
    const out = new Float32Array(n);
    let used = 0;
    while (used < n) {
      const part = this.parts[0];
      const k = Math.min(part.length, n - used);
      out.set(part.subarray(0, k), used);
      used += k;
      if (k === part.length) this.parts.shift();
      else this.parts[0] = part.subarray(k);
    }
    this.length -= n;
    return out;
  }
}

/**
 * The stage for the effect chain: `{ process(sides), flush() }`, as the other stages are. `strength` is how much of the
 * cleaned sound is in the result, in percent; the rest is the sound as it was, so the room isn't taken out all at once.
 */
function denoise(channels, rate, { strength = 100 } = {}) {
  const wet = Math.min(1, Math.max(0, strength / 100));
  const run = instance(channels);
  const lanes = Array.from({ length: channels }, () => ({
    up: rate === RATE ? null : new Resampler({ from: rate, to: RATE, channels: 1 }),
    down: rate === RATE ? null : new Resampler({ from: RATE, to: rate, channels: 1 }),
    waiting: new Line(),       // sound at 48 kHz not yet made up into a whole frame
    cleaned: new Line(),       // cleaned sound at 48 kHz, after the first LATENCY samples have been dropped
    ready: new Line(),         // cleaned sound at the app's rate
    dry: new Line(),           // the sound as it came in, waiting for its cleaned self
    skip: LATENCY,
    fed: 0,                    // samples at 48 kHz given to RNNoise, with the padding
    heard: 0,                  // samples at 48 kHz that were real sound
    taken: 0,                  // cleaned samples at 48 kHz passed on
    last: 0,                   // the last cleaned sample, to fill in with if the rates leave one short
  }));
  let closed = false;

  const frames = (c, lane) => {
    while (lane.waiting.length >= FRAME) {
      const frame = lane.waiting.take(FRAME);
      run.frame(c, frame);
      lane.fed += FRAME;
      const drop = Math.min(lane.skip, FRAME);
      lane.skip -= drop;
      lane.cleaned.push(frame.subarray(drop));
    }
  };

  /** Everything cleaned so far, at the app's rate, matched with its sound as it was. */
  const mixed = () => {
    const n = Math.min(...lanes.map((l) => Math.min(l.ready.length, l.dry.length)));
    return lanes.map((l) => {
      const clean = l.ready.take(n);
      const dry = l.dry.take(n);
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) out[i] = dry[i] + wet * (clean[i] - dry[i]);
      return out;
    });
  };

  const joined = (a, b) => { const out = new Float32Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };

  const through = (lane, c, sound48, last) => {
    lane.heard += sound48.length;
    lane.waiting.push(sound48);
    // At the end, fill the last frame with silence and add one more frame's worth, so every real sample comes out.
    if (last) lane.waiting.push(new Float32Array(((FRAME - (lane.waiting.length % FRAME)) % FRAME) + LATENCY));
    frames(c, lane);
    const count = last ? Math.min(lane.cleaned.length, lane.heard - lane.taken) : lane.cleaned.length;
    const cleaned = lane.cleaned.take(count);
    lane.taken += count;
    let back = lane.down ? lane.down.process(cleaned) : cleaned;
    if (last && lane.down) back = joined(back, lane.down.flush());
    if (back.length) lane.last = back[back.length - 1];
    lane.ready.push(back);
  };

  return {
    process(input) {
      lanes.forEach((lane, c) => {
        const piece = Float32Array.from(input[c]);
        lane.dry.push(piece);
        through(lane, c, lane.up ? lane.up.process(piece) : piece, false);
      });
      return mixed();
    },
    flush() {
      lanes.forEach((lane, c) => {
        const tail = lane.up ? lane.up.flush() : new Float32Array(0);
        through(lane, c, tail, true);
        // A rate that doesn't divide evenly can leave a sample or two short: the last cleaned sample fills in.
        const short = lane.dry.length - lane.ready.length;
        if (short > 0) lane.ready.push(new Float32Array(short).fill(lane.last));
      });
      const out = mixed();
      if (!closed) { run.close(); closed = true; }
      return out;
    },
  };
}

module.exports = { ENGINE, RATE, FRAME, LATENCY, NotInstalled, setFolder, status, install, uninstall, denoise };
