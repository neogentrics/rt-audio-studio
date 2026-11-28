'use strict';
// Step zero: how long does an hour of speech take to turn into text? ONNX Runtime as WebAssembly (what RT Markdown
// Reader uses) against ONNX Runtime's native build, with the same model files, sound, decoding and thread count.
//
// A speed test and no more: greedy decoding as in Reader's whisper.js, no word times, and the sound cut into pieces
// of up to 30 seconds where one recorded sentence ends and the next begins, which a real app has to find for itself.
//
// Nothing here is part of the app, and nothing is uploaded. Set up on the dev machine, outside the repo:
//   ONNXRUNTIME_NODE_INSTALL=skip npm install onnxruntime-node@1.31.1 onnxruntime-web@1.31.1   (in $DATA/modules)
//   models from huggingface.co/onnx-community, in $DATA/models/<name>/
//   LibriSpeech test-clean (CC BY 4.0, openslr.org/12), unpacked in $DATA/speech/
// FFmpeg reads the speech, as a test tool only. $DATA is RTAS_DATA, or ~/rtas-speed-data.
//   node scripts/check-transcripts.cjs <base|small|turbo> <wasm|native> [minutes] [threads]
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const DATA = process.env.RTAS_DATA || path.join(os.homedir(), 'rtas-speed-data');
const MODELS = {
  base: { dir: 'whisper-base', kind: 'int8' },
  small: { dir: 'whisper-small', kind: 'int8' },
  turbo: { dir: 'whisper-large-v3-turbo', kind: 'q4' },
};
const [which, engine, minutesArg, threadsArg] = process.argv.slice(2);
if (!MODELS[which] || !['wasm', 'native'].includes(engine)) {
  console.error('node scripts/check-transcripts.cjs <base|small|turbo> <wasm|native> [minutes] [threads]');
  process.exit(2);
}
const MINUTES = Number(minutesArg || 60);
const THREADS = Number(threadsArg || 4);
const RATE = 16000;
const N_FFT = 400;
const HOP = 160;
const FRAMES = 3000;
const BINS = N_FFT / 2 + 1;
const WINDOW = 30 * RATE;

/** The same pieces of sound every time: whole sentences, in order of file name, up to 30 seconds a piece. */
function speech() {
  const cache = path.join(DATA, `windows-${MINUTES}min`);
  if (!fs.existsSync(`${cache}.json`)) {
    const root = path.join(DATA, 'speech', 'LibriSpeech', 'test-clean');
    const files = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.trans.txt')).sort();
    const windows = [];
    const sound = [];
    let current = { samples: 0, words: [] };
    let total = 0;
    const close = () => { if (current.samples) windows.push(current); current = { samples: 0, words: [] }; };
    outer: for (const trans of files) {
      for (const line of fs.readFileSync(path.join(root, trans), 'utf8').trim().split('\n')) {
        const [id, ...words] = line.split(' ');
        const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path.join(root, path.dirname(trans), `${id}.flac`), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 26 });
        if (r.status) throw new Error(`FFmpeg could not read ${id}`);
        const n = r.stdout.length / 4;
        if (n > WINDOW) continue;
        if (current.samples + n > WINDOW) close();
        current.samples += n;
        current.words.push(...words);
        sound.push(Buffer.from(r.stdout));
        total += n;
        if (total >= MINUTES * 60 * RATE) break outer;
      }
    }
    close();
    fs.writeFileSync(`${cache}.f32`, Buffer.concat(sound));
    fs.writeFileSync(`${cache}.json`, JSON.stringify(windows));
  }
  const bytes = fs.readFileSync(`${cache}.f32`);
  const all = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  let at = 0;
  return JSON.parse(fs.readFileSync(`${cache}.json`, 'utf8')).map((w) => {
    const piece = { samples: all.subarray(at, at + w.samples), words: w.words };
    at += w.samples;
    return piece;
  });
}

/** Whisper's frequency bands (Slaney's mel scale, area-normalised), as in Reader. 80 bands, or 128 for turbo. */
function melFilters(bands) {
  const logStep = Math.log(6.4) / 27;
  const toMel = (f) => (f < 1000 ? (3 * f) / 200 : 15 + Math.log(f / 1000) / logStep);
  const toHz = (m) => (m < 15 ? (200 * m) / 3 : 1000 * Math.exp(logStep * (m - 15)));
  const top = toMel(RATE / 2);
  const hz = Array.from({ length: bands + 2 }, (_, i) => toHz((top * i) / (bands + 1)));
  const out = new Float32Array(bands * BINS);
  for (let m = 0; m < bands; m++) {
    const norm = 2 / (hz[m + 2] - hz[m]);
    for (let k = 0; k < BINS; k++) {
      const f = (k * RATE) / N_FFT;
      out[m * BINS + k] = Math.max(0, Math.min((f - hz[m]) / (hz[m + 1] - hz[m]), (hz[m + 2] - f) / (hz[m + 2] - hz[m + 1]))) * norm;
    }
  }
  return out;
}

const cos = Float64Array.from({ length: N_FFT }, (_, i) => Math.cos((2 * Math.PI * i) / N_FFT));
const sin = Float64Array.from({ length: N_FFT }, (_, i) => Math.sin((2 * Math.PI * i) / N_FFT));
const hann = Float64Array.from(cos, (c) => 0.5 - 0.5 * c);

/** Reader's plain-JavaScript picture of the frequencies. It's timed apart from the engines: both use it. */
function logMel(samples, bands, filters) {
  const n = Math.min(samples.length, WINDOW);
  const at = (i) => { const j = i < 0 ? -i : i; return j < n ? samples[j] : 0; };
  const used = Math.min(FRAMES, Math.ceil((n + N_FFT / 2) / HOP) + 1);
  const out = new Float32Array(bands * FRAMES);
  const frame = new Float64Array(N_FFT);
  const power = new Float64Array(BINS);
  let peak = -Infinity;
  for (let t = 0; t < FRAMES; t++) {
    if (t < used) {
      for (let i = 0; i < N_FFT; i++) frame[i] = at(t * HOP + i - N_FFT / 2) * hann[i];
      for (let k = 0; k < BINS; k++) {
        let re = 0;
        let im = 0;
        for (let i = 0, p = 0; i < N_FFT; i++, p += k) {
          if (p >= N_FFT) p -= N_FFT;
          re += frame[i] * cos[p];
          im -= frame[i] * sin[p];
        }
        power[k] = re * re + im * im;
      }
    }
    for (let m = 0; m < bands; m++) {
      let v = 0;
      if (t < used) for (let k = 0; k < BINS; k++) v += filters[m * BINS + k] * power[k];
      const log = Math.log10(Math.max(v, 1e-10));
      out[m * FRAMES + t] = log;
      if (log > peak) peak = log;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], peak - 8) + 4) / 4;
  return out;
}

/** GPT-2's table from the characters in the vocabulary back to the bytes they stand for. */
function byteTable() {
  const keep = [];
  for (let b = 33; b <= 126; b++) keep.push(b);
  for (let b = 161; b <= 172; b++) keep.push(b);
  for (let b = 174; b <= 255; b++) keep.push(b);
  const table = new Map(keep.map((b) => [String.fromCodePoint(b), b]));
  let extra = 0;
  for (let b = 0; b < 256; b++) if (!keep.includes(b)) table.set(String.fromCodePoint(256 + extra++), b);
  return table;
}

const plain = (s) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

/** Words wrong, missed or added, against the checked text. */
function wordErrors(want, got) {
  let row = Array.from({ length: got.length + 1 }, (_, j) => j);
  for (let i = 1; i <= want.length; i++) {
    const next = [i];
    for (let j = 1; j <= got.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (want[i - 1] === got[j - 1] ? 0 : 1));
    row = next;
  }
  return row[got.length];
}

(async () => {
  const load = createRequire(path.join(DATA, 'modules', 'package.json'));
  const ort = load(engine === 'wasm' ? 'onnxruntime-web' : 'onnxruntime-node');
  if (engine === 'wasm') ort.env.wasm.numThreads = THREADS;
  const model = MODELS[which];
  const dir = path.join(DATA, 'models', model.dir);
  const json = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const g = json('generation_config.json');
  const config = json('config.json');
  const vocab = [];
  for (const [text, id] of Object.entries(json('vocab.json'))) vocab[id] = text;
  const bytes = byteTable();
  const heads = config.decoder_attention_heads;
  const headDim = config.d_model / heads;
  const bands = config.num_mel_bins;
  const filters = melFilters(bands);
  const pieces = speech();
  const seconds = pieces.reduce((s, p) => s + p.samples.length, 0) / RATE;

  const t0 = Date.now();
  const open = async (name) => {
    const file = path.join(dir, 'onnx', `${name}_${model.kind}.onnx`);
    const options = { graphOptimizationLevel: 'all' };
    if (engine === 'native') Object.assign(options, { intraOpNumThreads: THREADS, interOpNumThreads: 1 });
    return ort.InferenceSession.create(engine === 'wasm' ? fs.readFileSync(file) : file, options);
  };
  const encoder = await open('encoder_model');
  const decoder = await open('decoder_model_merged');
  const loadSeconds = (Date.now() - t0) / 1000;

  const past = decoder.inputNames.filter((n) => n.startsWith('past_key_values'));
  const suppress = new Set(g.suppress_tokens);
  const ids = (list) => new ort.Tensor('int64', BigInt64Array.from(list.map(BigInt)), [1, list.length]);
  const times = { mel: 0, encoder: 0, decoder: 0 };
  const timed = async (key, work) => {
    const t = process.hrtime.bigint();
    const result = await work();
    times[key] += Number(process.hrtime.bigint() - t) / 1e9;
    return result;
  };

  async function transcribe(samples) {
    const features = await timed('mel', () => new ort.Tensor('float32', logMel(samples, bands, filters), [1, bands, FRAMES]));
    const { last_hidden_state: hidden } = await timed('encoder', () => encoder.run({ input_features: features }));
    let input = [g.decoder_start_token_id, g.lang_to_id['<|en|>'], g.task_to_id.transcribe, g.no_timestamps_token_id];
    const limit = Math.min(224, Math.ceil(samples.length / RATE) * 8 + 16);
    const words = [];
    let memory = null;
    while (words.length < limit) {
      const feeds = { input_ids: ids(input), encoder_hidden_states: hidden, use_cache_branch: new ort.Tensor('bool', [!!memory], [1]) };
      for (const name of past) feeds[name] = memory ? memory[name] : new ort.Tensor('float32', new Float32Array(0), [1, heads, 0, headDim]);
      const res = await timed('decoder', () => decoder.run(feeds));
      const next = {};
      for (const name of past) next[name] = memory && name.includes('.encoder.') ? memory[name] : res[name.replace('past_key_values', 'present')];
      memory = next;
      const { dims, data } = res.logits;
      const scores = data.subarray((dims[1] - 1) * dims[2], dims[1] * dims[2]);
      let best = g.eos_token_id;
      let score = -Infinity;
      for (let id = 0; id <= g.eos_token_id; id++) {
        if (suppress.has(id) || scores[id] <= score) continue;
        if (!words.length && g.begin_suppress_tokens?.includes(id)) continue;
        score = scores[id];
        best = id;
      }
      if (best === g.eos_token_id) break;
      words.push(best);
      input = [best];
    }
    const out = [];
    for (const id of words) for (const ch of vocab[id] ?? '') if (bytes.has(ch)) out.push(bytes.get(ch));
    return { text: new TextDecoder().decode(Uint8Array.from(out)).trim(), tokens: words.length, cut: words.length >= limit };
  }

  console.log(`whisper ${which} (${model.kind}), ${engine}, ONNX Runtime ${ort.env.versions?.common ?? '?'}, ${THREADS} threads`);
  console.log(`${(seconds / 60).toFixed(1)} min of speech in ${pieces.length} pieces. Model loaded in ${loadSeconds.toFixed(1)} s. Load average at start: ${os.loadavg().map((l) => l.toFixed(1)).join(', ')}`);
  const started = Date.now();
  let wrong = 0;
  let total = 0;
  let tokens = 0;
  let cut = 0;
  let sample = '';
  for (let i = 0; i < pieces.length; i++) {
    const result = await transcribe(pieces[i].samples);
    const want = plain(pieces[i].words.join(' '));
    wrong += wordErrors(want, plain(result.text));
    total += want.length;
    tokens += result.tokens;
    if (result.cut) cut++;
    if (!i) sample = result.text;
    if ((i + 1) % 10 === 0) console.log(`  ${i + 1}/${pieces.length} at ${((Date.now() - started) / 1000).toFixed(0)} s, load average ${os.loadavg()[0].toFixed(1)}`);
  }
  const wall = (Date.now() - started) / 1000;
  const peak = /VmHWM:\s+(\d+)/.exec(fs.readFileSync('/proc/self/status', 'utf8'))?.[1];
  console.log(`First piece: ${sample}`);
  console.log(`RESULT ${JSON.stringify({
    model: which, kind: model.kind, engine, threads: THREADS, minutes: +(seconds / 60).toFixed(2), wallSeconds: +wall.toFixed(0),
    timesRealTime: +(seconds / wall).toFixed(2), melSeconds: +times.mel.toFixed(0), encoderSeconds: +times.encoder.toFixed(0),
    decoderSeconds: +times.decoder.toFixed(0), loadSeconds: +loadSeconds.toFixed(1), tokens, piecesCutAtLimit: cut,
    wordErrorPercent: +((100 * wrong) / total).toFixed(2), words: total, peakMemoryMB: peak ? Math.round(peak / 1024) : null,
  })}`);
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
