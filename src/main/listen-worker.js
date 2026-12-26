'use strict';
// The process that listens (v1.11). Started by listener.js with Electron's utilityProcess, so working out what was
// said never holds up the window or the recording. It runs ONNX Runtime as WebAssembly, which is one build for every
// computer the app runs on. Nothing here touches the network.
//
// In:  { type: 'load', id, dir } | { type: 'hear', id, samples, lang } | { type: 'check', id }
// Out: { id, ok: value } | { id, error }
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const port = process.parentPort;
let ort = null;
let whisper = null;
let queue = Promise.resolve();

function engine() {
  if (ort) return ort;
  ort = require('onnxruntime-web');
  // The engine's two files are kept outside the app's archive, where they can be opened like any other file.
  const dist = path.dirname(require.resolve('onnxruntime-web')).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
  ort.env.wasm.wasmPaths = `${pathToFileURL(dist).href}/`;
  // Leave a processor for the rest of the computer.
  ort.env.wasm.numThreads = Math.max(1, Math.min(4, (os.availableParallelism?.() || os.cpus().length) - 1));
  return ort;
}

/** The smallest model there is, one that gives back the number it is given: it shows the engine runs on this computer. */
function smallest() {
  // An ONNX model is a protocol buffer. Every number and length here is small enough for one byte.
  const field = (n, value) => (typeof value === 'number' ? [n << 3, value] : [(n << 3) | 2, value.length, ...value]);
  const text = (t) => [...Buffer.from(t)];
  const floats = (name) => [...field(1, text(name)), ...field(2, field(1, [...field(1, 1), ...field(2, field(1, field(1, 1)))]))];
  const node = [...field(1, text('x')), ...field(2, text('y')), ...field(4, text('Identity'))];
  const graph = [...field(1, node), ...field(2, text('g')), ...field(11, floats('x')), ...field(12, floats('y'))];
  return Uint8Array.from([...field(1, 8), ...field(7, graph), ...field(8, field(2, 13))]);
}

const work = {
  async load({ dir }) {
    const { Whisper } = require('../core/whisper');
    whisper = await Whisper.load(engine(), dir, (f) => fs.promises.readFile(f));
    return true;
  },
  hear: ({ samples, lang }) => whisper.transcribe(samples, lang),
  async check() {
    const session = await engine().InferenceSession.create(smallest());
    const out = await session.run({ x: new ort.Tensor('float32', Float32Array.of(1.5), [1]) });
    await session.release();
    return out.y.data[0];
  },
};

port.on('message', ({ data: msg }) => {
  queue = queue.then(async () => {
    try { port.postMessage({ id: msg.id, ok: await work[msg.type](msg) }); } catch (err) { port.postMessage({ id: msg.id, error: err?.message || String(err) }); }
  });
});
