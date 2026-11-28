'use strict';
// Step zero: which MP3 encoder? Both must make what ACX asks for: a true constant bit rate at 44.1 kHz, the length
// it should be, and nothing that FFmpeg refuses to read. FFmpeg and ffprobe are test tools on the dev machine only
// and are no part of the app.
//
// Compared: LAME 3.100 as WebAssembly (`@mediabunny/mp3-encoder`, written out by Mediabunny as the app would) and
// `lamejs` (the single file RT Markdown Reader ships). Both get the same 16-bit samples. This runs in Node, so it
// doesn't prove the WebAssembly one inside Electron's renderer.
//   node scripts/check-mp3.cjs [kbps] [channels] [speech.wav]
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const KBPS = Number(process.argv[2] || 192);
const CHANNELS = Number(process.argv[3] || 1);
const SPEECH = process.argv[4] || null;    // any file FFmpeg reads: used for the closeness figure when given
const RATE = 44100;
const SECONDS = 600;
const BLOCK = 1152 * 10;
const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];   // MPEG-1 Layer III
const RATES = [44100, 48000, 32000];

/** Every frame in an MP3: its bit rate, sample rate, and any Xing or Info tag. Tags at the start are skipped. */
function frames(buf) {
  let at = 0;
  if (buf.toString('latin1', 0, 3) === 'ID3') {
    at = 10 + ((buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9]);
  }
  const out = [];
  let skipped = 0;
  while (at + 4 <= buf.length) {
    const h = buf.readUInt32BE(at);
    const version = (h >>> 19) & 3;
    const layer = (h >>> 17) & 3;
    const bi = (h >>> 12) & 15;
    const si = (h >>> 10) & 3;
    const pad = (h >>> 9) & 1;
    if ((h >>> 21) !== 0x7ff || version !== 3 || layer !== 1 || bi === 0 || bi === 15 || si === 3) { at++; skipped++; continue; }
    const kbps = BITRATES[bi];
    const rate = RATES[si];
    const size = Math.floor((144000 * kbps) / rate) + pad;
    const tag = /Xing|Info/.exec(buf.toString('latin1', at + 4, at + 44))?.[0] ?? null;
    out.push({ kbps, rate, at, size, tag });
    at += size;
  }
  return { list: out, skipped };
}

function run(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { maxBuffer: 1 << 30, ...options });
  if (r.error) throw r.error;
  return r;
}

/** 16-bit interleaved sound to encode: the same buffer for every encoder. */
function testSound() {
  const pcm = new Int16Array(RATE * SECONDS * CHANNELS);
  for (let n = 0; n < RATE * SECONDS; n++) {
    const t = n / RATE;
    for (let c = 0; c < CHANNELS; c++) {
      pcm[n * CHANNELS + c] = Math.round(12000 * (0.6 * Math.sin(2 * Math.PI * 150 * (c + 1) * t) + 0.3 * Math.sin(2 * Math.PI * 2300 * t)) * ((t % 3) < 2.2 ? 1 : 0.01));
    }
  }
  return pcm;
}

/**
 * The same file Reader ships: lamejs's own CommonJS entry fails under Node ("MPEGMode is not defined"). It's run as a
 * plain script, as a browser would. A `node:vm` sandbox works too but makes it many times slower, which isn't lamejs.
 */
function loadLamejs() {
  return new Function(`${fs.readFileSync(require.resolve('lamejs/lame.min.js'), 'utf8')}\nreturn lamejs;`)();
}

function withLamejs(lamejs, pcm) {
  const enc = new lamejs.Mp3Encoder(CHANNELS, RATE, KBPS);
  const total = pcm.length / CHANNELS;
  const chunks = [];
  for (let at = 0; at < total; at += BLOCK) {
    const n = Math.min(BLOCK, total - at);
    const sides = [];
    for (let c = 0; c < CHANNELS; c++) {
      const side = new Int16Array(n);
      for (let i = 0; i < n; i++) side[i] = pcm[(at + i) * CHANNELS + c];
      sides.push(side);
    }
    chunks.push(Buffer.from(enc.encodeBuffer(...sides)));
  }
  chunks.push(Buffer.from(enc.flush()));
  return Buffer.concat(chunks);
}

async function withLame(pcm, xingHeader) {
  const mb = await import('mediabunny');
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: new mb.Mp3OutputFormat({ xingHeader }), target });
  const source = new mb.AudioSampleSource({ codec: 'mp3', bitrate: KBPS * 1000 });
  output.addAudioTrack(source);
  await output.start();
  const total = pcm.length / CHANNELS;
  for (let at = 0; at < total; at += BLOCK) {
    const n = Math.min(BLOCK, total - at);
    const sample = new mb.AudioSample({ data: pcm.slice(at * CHANNELS, (at + n) * CHANNELS), format: 's16', numberOfChannels: CHANNELS, sampleRate: RATE, timestamp: at / RATE });
    await source.add(sample);
    sample.close();
  }
  await output.finalize();
  return Buffer.from(target.buffer);
}

/** What FFmpeg gets back from an MP3, as 16-bit samples. */
function decode(file) {
  const r = run('ffmpeg', ['-v', 'error', '-i', file, '-f', 's16le', '-']);
  const bytes = r.stdout.subarray(0, r.stdout.length & ~1);
  return new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
}

/**
 * How close the decoded sound is to what went in: signal over error, in dB, after finding the encoder's delay.
 * It's a plain waveform measure and not a listening test: an encoder that hides its error well can score lower.
 */
function closeness(input, back) {
  const probe = Math.min(RATE * 2, Math.floor(input.length / CHANNELS) - 4000);
  const from = Math.min(RATE * 5, Math.floor(input.length / CHANNELS) - probe - 4000);
  let delay = 0;
  let best = Infinity;
  for (let d = 0; d < 3000; d++) {
    let e = 0;
    for (let i = from; i < from + probe && e < best; i += 3) e += (input[i * CHANNELS] - (back[(i + d) * CHANNELS] ?? 0)) ** 2;
    if (e < best) { best = e; delay = d; }
  }
  let signal = 0;
  let output = 0;
  let both = 0;
  for (let i = 0; i < input.length; i++) {
    const v = back[i + delay * CHANNELS] ?? 0;
    signal += input[i] ** 2;
    output += v ** 2;
    both += input[i] * v;
  }
  // A plain change of volume is reported apart, so it doesn't hide how close the rest is.
  const gain = both / signal;
  const error = output - gain * both;
  return { delay, level: 20 * Math.log10(gain), db: 10 * Math.log10((gain * both) / error) };
}

async function check(name, encode, pcm, dir) {
  const t = process.hrtime.bigint();
  const mp3 = await encode(pcm);
  const took = Number(process.hrtime.bigint() - t) / 1e9;
  const file = path.join(dir, 'check.mp3');
  fs.writeFileSync(file, mp3);

  const { list, skipped } = frames(mp3);
  const tagged = list.filter((f) => f.tag);
  const rates = new Set(list.map((f) => f.kbps));
  const sampleRates = new Set(list.map((f) => f.rate));
  const probe = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,bit_rate:stream=sample_rate,channels', '-of', 'default=nw=1', file], { encoding: 'utf8' });
  // A second opinion on the bit rate, from ffprobe's own reading: at a constant rate every packet is one of two sizes.
  const sizes = run('ffprobe', ['-v', 'error', '-show_entries', 'packet=size', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim().split('\n')
    .filter(Boolean).map((line) => parseInt(line, 10));   // ffprobe adds a comma to a packet that carries extra data
  const whole = Math.floor((144000 * KBPS) / RATE);
  const odd = sizes.filter((s) => s !== whole && s !== whole + 1).length;
  const errors = run('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' });
  const lines = errors.stderr.trim() ? errors.stderr.trim().split('\n') : [];
  const back = decode(file);
  const near = closeness(pcm, back);
  const constant = rates.size === 1 && rates.has(KBPS) && odd === 0 && skipped === 0;

  console.log(`\n== ${name}`);
  console.log(`Encoded in ${took.toFixed(1)} s (${(pcm.length / CHANNELS / RATE / took).toFixed(0)}x real time), ${mp3.length} bytes, SHA-256 ${crypto.createHash('sha256').update(mp3).digest('hex').slice(0, 16)}`);
  console.log(`Frames: ${list.length}, bit rates in headers: ${[...rates].join(', ')} kbps, sample rates: ${[...sampleRates].join(', ')}, bytes outside any frame: ${skipped}`);
  console.log(`Xing or Info tag frame: ${tagged.length ? `${tagged[0].tag}, ${tagged[0].kbps} kbps` : 'none'}`);
  console.log(`ffprobe packets: ${sizes.length}, sizes ${Math.min(...sizes)} to ${Math.max(...sizes)} bytes, ${odd} not ${whole} or ${whole + 1}`);
  console.log(`Constant bit rate: ${constant ? 'yes' : 'NO'}`);
  console.log(`ffprobe: ${probe.stdout.trim().replace(/\n/g, ', ')}`);
  console.log(`Length from frames: ${((list.length * 1152) / RATE).toFixed(3)} s, decoded: ${(back.length / CHANNELS / RATE).toFixed(3)} s (put in ${(pcm.length / CHANNELS / RATE).toFixed(3)} s)`);
  console.log(`FFmpeg decode errors: ${lines.length}${errors.status ? ` (exit ${errors.status})` : ''}${lines.length ? `\n  ${lines.slice(0, 5).join('\n  ')}` : ''}`);
  console.log(`Level change: ${near.level.toFixed(3)} dB. Closeness to the input once that's allowed for: ${near.db.toFixed(1)} dB, after a delay of ${near.delay} samples`);
  return constant && sampleRates.size === 1 && sampleRates.has(RATE) && lines.length === 0 && errors.status === 0;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-mp3-'));
  const lamejs = loadLamejs();
  const { registerMp3Encoder } = await import('@mediabunny/mp3-encoder');
  registerMp3Encoder();
  const sets = [['tones', testSound()]];
  if (SPEECH) {
    const r = run('ffmpeg', ['-v', 'error', '-i', SPEECH, '-t', String(SECONDS), '-ac', String(CHANNELS), '-ar', String(RATE), '-f', 's16le', '-']);
    sets.push(['speech', new Int16Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length))]);
  }
  console.log(`Asked for ${KBPS} kbps, ${CHANNELS} channel(s), ${RATE} Hz`);
  let failed = 0;
  for (const [what, pcm] of sets) {
    console.log(`\n#### Input: ${what}, ${(pcm.length / CHANNELS / RATE).toFixed(0)} s`);
    const encoders = [
      ['lamejs 1.2.1', (p) => withLamejs(lamejs, p)],
      ['LAME 3.100 WebAssembly, no Xing header', (p) => withLame(p, false)],
      ['LAME 3.100 WebAssembly, Mediabunny\'s default (Xing header on)', (p) => withLame(p, true)],
    ];
    for (const [name, encode] of encoders) {
      const passed = await check(name, encode, pcm, dir);
      console.log(passed ? 'PASS' : 'FAIL');
      if (!passed) failed++;
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  process.exitCode = failed ? 1 : 0;
})().catch((err) => { console.error(err); process.exit(1); });
