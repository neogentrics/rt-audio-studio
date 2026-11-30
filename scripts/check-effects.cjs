'use strict';
// v1.2: the effects against a second tool. FFmpeg is a test tool on the dev machine only, and no part of the app.
// Everything here is made-up sound, so it checks the arithmetic, not how a voice sounds.
//   node scripts/check-effects.cjs
const { spawnSync } = require('node:child_process');
const { chain, clean, defaults } = require('../src/core/effects');
const { biquad, runner } = require('../src/core/dsp');

const RATE = 48000;
const make = (seconds, f) => Float64Array.from({ length: seconds * RATE }, (_, i) => f(i / RATE, i));
let seed = 11;
const rand = () => { seed = (seed * 48271) % 2147483647; return (seed / 2147483647) * 2 - 1; };

function ours(sound, effects) {
  const c = chain(1, RATE, clean(effects));
  const a = c.process([sound])[0];
  const b = c.flush()[0];
  const out = new Float64Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

function ffmpeg(sound, filter, extra = []) {
  const r = spawnSync('ffmpeg', ['-v', extra.length ? 'info' : 'error', '-nostats', '-f', 'f64le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-af', filter, ...(extra.length ? extra : ['-f', 'f64le', '-'])],
    { input: Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength), maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return { out: new Float64Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length)), log: String(r.stderr) };
}

const db = (x) => 20 * Math.log10(x);
const rms = (s, a = 0, b = s.length) => { let t = 0; for (let i = a; i < b; i++) t += s[i] * s[i]; return Math.sqrt(t / (b - a)); };
/** How big the difference between two results is, against the size of the second. */
const apart = (x, y) => { const d = Float64Array.from(x, (v, i) => v - y[i]); return `${db(rms(d) / rms(y) + 1e-12).toFixed(1)} dB below the signal, largest difference ${d.reduce((m, v) => Math.max(m, Math.abs(v)), 0).toExponential(1)}`; };

const noise = make(5, () => rand() * 0.2);

console.log('== EQ: the rumble filter and middle band against FFmpeg’s highpass and equalizer');
const flat = { highpass: false, low: 0, mid: 0, high: 0 };
console.log(`rumble filter: ${apart(ours(noise, { eq: { ...flat, highpass: true } }), ffmpeg(noise, 'highpass=f=80:t=q:w=0.7071067811865476').out)}`);
console.log(`middle band:   ${apart(ours(noise, { eq: { ...flat, mid: -6, midHz: 2500 } }), ffmpeg(noise, 'equalizer=f=2500:t=q:w=1:g=-6').out)}`);
console.log('The shelves: FFmpeg reads their width differently. Its bass and treble at w=0.707 are our formulas at Q = 1:');
for (const [name, type, hz, g, filter] of [['low shelf ', 'lowshelf', 150, 5, 'bass=g=5:f=150:t=q:w=0.7071067811865476'], ['high shelf', 'highshelf', 6000, 4, 'treble=g=4:f=6000:t=q:w=0.7071067811865476']]) {
  const run = runner(biquad(type, RATE, hz, 1, g));
  console.log(`${name}:    ${apart(noise.map(run), ffmpeg(noise, filter).out)}`);
}
console.log('The app uses Q = 0.707, the widest a shelf goes without overshooting.');
console.log('\n== Hum against FFmpeg’s bandreject, 50 Hz and 7 harmonics, 3 Hz wide');
const notches = Array.from({ length: 8 }, (_, i) => `bandreject=f=${50 * (i + 1)}:t=q:w=${(50 * (i + 1)) / 3}`).join(',');
console.log(apart(ours(noise, { hum: { mains: 50, harmonics: 8 } }), ffmpeg(noise, notches).out));

console.log('\n== Limiter: true peak as FFmpeg’s ebur128 reads it');
const loud = make(10, (t) => (Math.floor(t * 7) % 2 ? 1 : 0.15) * (rand() * 0.5 + 0.6 * Math.sin(2 * Math.PI * 11025 * t) + 0.4 * Math.sin(2 * Math.PI * 200 * t)));
for (const ceilingDb of [-1, -3, -6]) {
  const log = ffmpeg(ours(loud, { limiter: { ceilingDb } }), 'ebur128=peak=true:framelog=quiet', ['-f', 'null', '-']).log;
  const peak = Number(/True peak:\s*\n\s*Peak:\s*(-?[\d.]+) dBFS/.exec(log)[1]);
  console.log(`ceiling ${ceilingDb} dB: FFmpeg reads ${peak} dBTP — ${peak <= ceilingDb + 0.05 ? 'under' : `OVER by ${(peak - ceilingDb).toFixed(2)}`}`);
}

console.log('\n== Compressor beside FFmpeg’s acompressor: the settled level of a steady tone (they are different designs)');
for (const input of [-36, -18, -12, -6]) {
  const tone = make(4, (t) => 10 ** (input / 20) * Math.sin(2 * Math.PI * 1000 * t));
  const a = ours(tone, { compressor: { thresholdDb: -24, ratio: 4, attackMs: 5, releaseMs: 200, makeupDb: 0 } });
  const b = ffmpeg(tone, `acompressor=threshold=${10 ** (-24 / 20)}:ratio=4:attack=5:release=200:knee=2:detection=rms`).out;
  const settled = (s) => (db(rms(s, 2 * RATE, 3 * RATE) * Math.SQRT2)).toFixed(2);
  console.log(`${input} dB in: ours ${settled(a)}, FFmpeg ${settled(b)}`);
}

console.log('\n== Clicks beside FFmpeg’s adeclick: how much smaller the fault is, on 40 made-up clicks over tones and a little noise');
const base = make(8, (t) => 0.2 * Math.sin(2 * Math.PI * 220 * t) + 0.1 * Math.sin(2 * Math.PI * 440 * t) + 0.05 * Math.sin(2 * Math.PI * 1330 * t) + rand() * 0.003);
const clicked = base.slice();
const places = Array.from({ length: 40 }, (_, i) => 20000 + i * 9007);
for (const [i, at] of places.entries()) for (let k = 0; k < 4 + (i % 20); k++) clicked[at + k] += (k % 2 ? -0.4 : 0.5) * (1 - k / 30);
const fault = (s) => Math.sqrt(places.reduce((t, at) => { let e = 0; for (let k = -20; k < 60; k++) e += (s[at + k] - base[at + k]) ** 2; return t + e; }, 0));
const bySelf = ours(clicked, { clicks: defaults('clicks') });
console.log(`ours: ${db(fault(clicked) / fault(bySelf)).toFixed(1)} dB; FFmpeg adeclick: ${db(fault(clicked) / fault(ffmpeg(clicked, 'adeclick').out)).toFixed(1)} dB`);

console.log('\nPlosives and the de-esser have no like filter to compare with: they are only tested on made-up sound (test/effects.test.cjs).');

console.log('\n== Speed, all seven effects, mono');
const long = make(60, (t) => 0.2 * Math.sin(2 * Math.PI * 220 * t) + rand() * 0.05);
const started = process.hrtime.bigint();
// In pieces of the size the app feeds it.
const all = chain(1, RATE, clean(Object.fromEntries(['hum', 'clicks', 'plosives', 'eq', 'compressor', 'deesser', 'limiter'].map((n) => [n, defaults(n)]))));
for (let at = 0; at < long.length; at += 1 << 15) all.process([long.subarray(at, at + (1 << 15))]);
all.flush();
console.log(`${(60 / (Number(process.hrtime.bigint() - started) / 1e9)).toFixed(0)} times real time`);

// ---- v1.2b: noise reduction and loudness ----
(async () => {
  const { solveGain, readings, ProcessedReader } = require('../src/core/effects');
  const { learnNoise } = require('../src/core/dsp');

  console.log('\n== Loudness: bring made-up speech-like sound to a target, then read the result with FFmpeg');
  const bursts = Float32Array.from(make(40, (t) => (0.12 * Math.sin(2 * Math.PI * 180 * t) + 0.07 * Math.sin(2 * Math.PI * 740 * t) + 0.03 * rand()) * [1, 0.35, 0.02, 1.6, 0.6][Math.floor(t / 1.3) % 5] * ((t * RATE) % 9601 < 40 ? 3 : 1)));
  const reader = { frames: bursts.length, channels: 1, sampleRate: RATE, sources: new Map(), read: (at, n) => bursts.slice(at, at + n) };
  for (const [measure, target, ceilingDb] of [['lufs', -16, -1], ['lufs', -19, -3], ['rms', -20, -3]]) {
    const effects = clean({ loudness: { measure, target, ceilingDb } });
    const out = new ProcessedReader(reader, effects, (await solveGain(reader, effects)).gainDb);
    const mine = await readings(out);
    const sound = Float64Array.from(out.read(0, out.frames));
    const r128 = ffmpeg(sound, 'ebur128=peak=true:framelog=quiet', ['-f', 'null', '-']).log;
    const stats = ffmpeg(sound, 'astats=measure_perchannel=none', ['-f', 'null', '-']).log;
    const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(r128.slice(r128.lastIndexOf('Integrated loudness')))[1]);
    const peak = Number(/True peak:\s*\n\s*Peak:\s*(-?[\d.]+) dBFS/.exec(r128)[1]);
    const rmsDb = Number(/RMS level dB:\s*(-?[\d.]+)/.exec(stats)[1]);
    console.log(`${measure} ${target}, ceiling ${ceilingDb}: ours ${mine.lufs.toFixed(2)} LUFS, ${mine.rmsDb.toFixed(2)} dB RMS · FFmpeg ${lufs} LUFS, ${rmsDb.toFixed(2)} dB RMS, true peak ${peak} dBTP`);
  }

  console.log('\n== Noise reduction beside FFmpeg’s afftdn (different methods), 12 dB asked, tones over even noise');
  const hiss = () => rand() * 0.01;
  const room = make(5, hiss);
  const speech = make(8, (t) => (t < 2 ? 0 : (0.2 * Math.sin(2 * Math.PI * 440 * t) + 0.08 * Math.sin(2 * Math.PI * 1200 * t) + 0.03 * Math.sin(2 * Math.PI * 3100 * t)) * (Math.floor(t * 3) % 3 ? 1 : 0.02)));
  const noisy = Float64Array.from(speech, (v) => v + hiss());
  const c = chain(1, RATE, clean({ noise: { amountDb: 12, src: 'room' } }), { profile: learnNoise([room], RATE) });
  const a = c.process([noisy])[0];
  const mineOut = new Float64Array(noisy.length);
  mineOut.set(a);
  mineOut.set(c.flush()[0], a.length);
  const floor = 20 * Math.log10(rms(room));
  const theirs = ffmpeg(noisy, `afftdn=nr=12:nf=${Math.round(floor)}`).out;
  // afftdn's output comes late: line each result up with what went in before comparing sample by sample.
  const aligned = (out) => {
    let best = 0;
    let least = Infinity;
    for (let d = 0; d <= 4096; d++) {
      let e = 0;
      // Around the moment the tones get loud, which happens only once there: the tones alone repeat too often to line up by.
      for (let i = Math.round(2.28 * RATE); i < Math.round(2.4 * RATE); i++) e += (out[i + d] - speech[i]) ** 2;
      if (e < least) { least = e; best = d; }
    }
    const shifted = new Float64Array(out.length);
    shifted.set(out.subarray(best));
    return { shifted, best };
  };
  for (const [name, raw] of [['ours', mineOut], ['afftdn', theirs]]) {
    const { shifted: out, best } = aligned(raw);
    const down = db(rms(noisy, RATE, 2 * RATE - 4000) / rms(out, RATE, 2 * RATE - 4000));
    // What's left over once the clean tones are taken away, while they sound: noise and any damage to them together.
    const left = (s) => rms(Float64Array.from(s.subarray(3 * RATE, 7 * RATE), (v, i) => v - speech[3 * RATE + i]));
    console.log(`${name} (delay ${best} samples): room alone down ${down.toFixed(1)} dB; under the tones, noise and damage together down ${db(left(noisy) / left(out)).toFixed(1)} dB`);
  }
})();
