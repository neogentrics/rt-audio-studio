'use strict';
// The speech models (v1.11): OpenAI's Whisper, as ONNX copies whose publishers mark them Apache-2.0. The "base" size is
// the one used unless another is chosen; it is the same pinned copy RT Markdown Reader uses for dictation. A model is an optional download: the app says what it is, how big,
// its licence and where it comes from before it fetches anything, keeps a file only if its size and SHA-256 are the
// ones written here, and checks them again before the model is first used. The sound never leaves this computer.
const crypto = require('node:crypto');
const path = require('node:path');
const { Disk } = require('./disk');

const REVISION = '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c';
const MODEL = {
  id: 'whisper-base',
  name: 'Whisper (base)',
  licence: 'Apache-2.0',
  host: 'huggingface.co',
  base: `https://huggingface.co/onnx-community/whisper-base/resolve/${REVISION}`,
  files: [
    { path: 'onnx/encoder_model_int8.onnx', size: 23201297, sha256: 'ca6177401f86a2c6b4dc5f7fc02fbca680678906bd0c22f6d89f0b80f124253f' },
    { path: 'onnx/decoder_model_merged_int8.onnx', size: 53693315, sha256: 'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b' },
    { path: 'config.json', size: 2243, sha256: 'f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b' },
    { path: 'generation_config.json', size: 3832, sha256: '61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0' },
    { path: 'vocab.json', size: 1036584, sha256: '50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a' },
  ],
};
/** Every model there is to choose from, the default first. A file's `from` is its name where it comes from. */
const MODELS = [MODEL];
const BYTES = MODEL.files.reduce((n, f) => n + f.size, 0);

const disk = new Disk();
const sum = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const genuine = (file, bytes) => bytes.length === file.size && sum(bytes) === file.sha256;

/** The model in a folder of its own under `engines`. */
function speechModel(engines, model = MODEL) {
  const dir = path.join(engines, model.id);
  const total = model.files.reduce((n, f) => n + f.size, 0);
  const at = (file) => path.join(dir, ...file.path.split('/'));
  let checked = false;
  let busy = null;

  const sizeRight = (file) => { try { return disk.size(at(file)) === file.size; } catch { return false; } };
  const whole = () => model.files.every(sizeRight);
  const status = () => ({ id: model.id, name: model.name, licence: model.licence, host: model.host, bytes: total, installed: whole() });

  async function download(fetchFile, onBytes) {
    let done = 0;
    for (const file of model.files) {
      let have = null;
      try { have = disk.readFile(at(file)); } catch { /* to be fetched */ }
      if (!have || !genuine(file, have)) {
        let bytes;
        try { bytes = Buffer.from(await fetchFile(`${model.base}/${file.from ?? file.path}`, { timeout: 3600000, onBytes: (n) => onBytes(done + n, total) })); }
        catch { throw new Error('The download didn’t finish. Check the internet connection and try again.'); }
        if (!genuine(file, bytes)) throw new Error('The download wasn’t the file it should be, so it was not kept.');
        disk.mkdir(path.dirname(at(file)));
        disk.writeFileAtomic(at(file), bytes);
      }
      done += file.size;
      onBytes(done, total);
    }
    checked = true;
    return status();
  }

  /** One download at a time: asking again while it runs waits for the same one. */
  function install(fetchFile, onBytes = () => {}) {
    busy ??= download(fetchFile, onBytes).finally(() => { busy = null; });
    return busy;
  }

  function uninstall() {
    for (const file of model.files) disk.remove(at(file));
    checked = false;
    return status();
  }

  /** Where the model is, once its files have been read and found to be the right ones. */
  function ready() {
    if (!checked) {
      for (const file of model.files) {
        let bytes = null;
        try { bytes = disk.readFile(at(file)); } catch { /* not there */ }
        if (!bytes || !genuine(file, bytes)) {
          if (bytes) disk.remove(at(file));        // damaged: fetched afresh next time
          throw new Error('The speech model needs its download first');
        }
      }
      checked = true;
    }
    return dir;
  }

  return { status, install, uninstall, ready };
}

/** All the models, each in its own folder. An id that isn't known means the default. */
function speechModels(engines, models = MODELS) {
  const stores = new Map(models.map((m) => [m.id, speechModel(engines, m)]));
  const get = (id) => stores.get(id) ?? stores.get(models[0].id);
  return {
    status: () => models.map((m) => stores.get(m.id).status()),
    install: (id, fetchFile, onBytes) => get(id).install(fetchFile, onBytes),
    uninstall: (id) => get(id).uninstall(),
    ready: (id) => get(id).ready(),
  };
}

module.exports = { MODEL, MODELS, BYTES, speechModel, speechModels };
