'use strict';
// Finished files (v1.0): a take as a stream of pieces at the sample rate asked for, and WAV written from it.
// FLAC and MP3 are encoded in the window from the same stream. A finished file is first written beside its real
// name and only moved there when it's whole, and it can never land on a take or an imported original.
const path = require('node:path');
const { Resampler } = require('./resample');
const { LevelTotal } = require('./levels');

const PIECE = 1 << 16;           // frames read from the take at a time
const MAX_WAV = 0xffffffff - 36;

/** Pieces of a take, at `sampleRate`, each multiplied by `gain`. `level` measures what has gone out. */
function exportStream(reader, { sampleRate = reader.sampleRate, gain = 1 } = {}) {
  const resampler = sampleRate === reader.sampleRate ? null : new Resampler({ from: reader.sampleRate, to: sampleRate, channels: reader.channels });
  let at = 0;
  let flushed = !resampler;
  const level = new LevelTotal();
  return {
    sampleRate,
    channels: reader.channels,
    frames: resampler ? resampler.length(reader.frames) : reader.frames,
    level,
    /** The next piece, or null at the end. */
    next() {
      for (;;) {
        let piece;
        if (at < reader.frames) {
          piece = reader.read(at, PIECE);
          at += piece.length / reader.channels;
          if (resampler) piece = resampler.process(piece);
        } else if (!flushed) {
          flushed = true;
          piece = resampler.flush();
        } else {
          return null;
        }
        if (!piece.length) continue;
        if (gain !== 1) for (let i = 0; i < piece.length; i++) piece[i] *= gain;
        level.add(piece, reader.channels);
        return piece;
      }
    },
  };
}

/** Float samples as 16 or 24-bit whole numbers, cut off at full scale, or 32-bit float as it is. */
function toBytes(samples, bits) {
  if (bits === 32) return Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const size = bits / 8;
  const top = 2 ** (bits - 1);
  const out = Buffer.alloc(samples.length * size);
  for (let i = 0; i < samples.length; i++) {
    out.writeIntLE(Math.max(-top, Math.min(top - 1, Math.round(samples[i] * top))), i * size, size);
  }
  return out;
}

function pcmHeader({ sampleRate, channels, bits, frames }) {
  const block = (channels * bits) / 8;
  const data = frames * block;
  const b = Buffer.alloc(44);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(36 + data + (data % 2), 4);
  b.write('WAVEfmt ', 8, 'ascii');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(bits === 32 ? 3 : 1, 20);
  b.writeUInt16LE(channels, 22);
  b.writeUInt32LE(sampleRate, 24);
  b.writeUInt32LE(sampleRate * block, 28);
  b.writeUInt16LE(block, 32);
  b.writeUInt16LE(bits, 34);
  b.write('data', 36, 'ascii');
  b.writeUInt32LE(data, 40);
  return b;
}

/** Refuse to put a finished file on top of the project's own sound. */
function checkDestination(project, file) {
  const full = path.resolve(file);
  for (const folder of ['takes', 'imported']) {
    const inside = path.relative(path.resolve(project.dir, folder), full);
    if (!inside.startsWith('..') && !path.isAbsolute(inside)) throw new Error(`Finished files can’t go in the project’s ${folder} folder.`);
  }
}

/** Whether a finished file would be outside the book folder a project belongs to, where the other apps won't find it. */
const outsideBook = (project, file) => {
  if (!project.data.book) return false;
  const inside = path.relative(path.resolve(project.dir, '..'), path.resolve(file));
  return inside.startsWith('..') || path.isAbsolute(inside);
};

/** A finished file being written. `finish` puts it in place, and `abort` removes what there is of it. */
class OutputFile {
  constructor(disk, file) {
    this.disk = disk;
    this.file = file;
    this.temp = `${file}.part`;
    if (disk.exists(this.temp)) disk.remove(this.temp);
    this.handle = disk.open(this.temp, { create: true });
  }

  write(position, bytes) {
    if (position === this.handle.size) this.handle.append(bytes);
    else if (position + bytes.length <= this.handle.size) this.handle.writeAt(position, bytes);
    else throw new Error('A finished file was written out of order');
  }

  finish() {
    this.handle.sync();
    this.handle.close();
    this.handle = null;
    this.disk.rename(this.temp, this.file);
  }

  abort() {
    if (this.handle) { try { this.handle.close(); } catch { /* already closed */ } this.handle = null; }
    if (this.disk.exists(this.temp)) this.disk.remove(this.temp);
  }
}

/** Write a take as a WAV file of 16, 24 or 32 bits. */
async function exportWav(disk, reader, file, { sampleRate, bits = 24, onProgress = () => {} } = {}) {
  if (![16, 24, 32].includes(bits)) throw new Error('A WAV file can be 16, 24 or 32 bits');
  const stream = exportStream(reader, { sampleRate });
  const block = (reader.channels * bits) / 8;
  if (stream.frames * block > MAX_WAV) throw new Error('This take is too long for one WAV file, which stops at 4 GB. Export it as FLAC.');
  const out = new OutputFile(disk, file);
  try {
    const head = { sampleRate: stream.sampleRate, channels: reader.channels, bits };
    out.write(0, pcmHeader({ ...head, frames: stream.frames }));
    let frames = 0;
    for (let piece = stream.next(); piece; piece = stream.next()) {
      out.write(out.handle.size, toBytes(piece, bits));
      frames += piece.length / reader.channels;
      onProgress(frames / stream.frames);
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (frames !== stream.frames) throw new Error('The exported file came out the wrong length');
    if ((frames * block) % 2) out.write(out.handle.size, Buffer.alloc(1));
    out.finish();
    return { frames, sampleRate: stream.sampleRate, channels: reader.channels, bits, peakDb: stream.level.peakDb, rmsDb: stream.level.rmsDb };
  } catch (err) {
    out.abort();
    throw err;
  }
}

module.exports = { exportStream, exportWav, OutputFile, checkDestination, outsideBook, toBytes };
