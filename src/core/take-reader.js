'use strict';
// Reading a take back (v1.0): any stretch of it, across its parts, without holding the whole of it in memory.
const path = require('node:path');
const wav = require('./wav');
const { PeakBuilder } = require('./peaks');

class TakeReader {
  constructor(disk, files) {
    this.parts = [];
    this.frames = 0;
    for (const file of files) {
      const handle = disk.open(file);
      const info = wav.parse(handle.readAt(0, wav.HEADER));
      this.channels ??= info.channels;
      this.sampleRate ??= info.sampleRate;
      if (info.channels !== this.channels || info.sampleRate !== this.sampleRate) throw new Error('The parts of this take don’t match each other');
      const frames = Math.min(info.frames, Math.floor((handle.size - wav.HEADER) / info.block));
      this.parts.push({ handle, from: this.frames, frames, block: info.block });
      this.frames += frames;
    }
    if (!this.parts.length) throw new Error('This take has no sound');
  }

  /** Up to `count` frames from `start`, interleaved. */
  read(start, count) {
    const from = Math.max(0, Math.min(start, this.frames));
    const to = Math.max(from, Math.min(from + count, this.frames));
    const out = new Float32Array((to - from) * this.channels);
    const bytes = Buffer.from(out.buffer);
    for (const p of this.parts) {
      const a = Math.max(from, p.from);
      const b = Math.min(to, p.from + p.frames);
      if (b > a) p.handle.readAt(wav.HEADER + (a - p.from) * p.block, (b - a) * p.block).copy(bytes, (a - from) * p.block);
    }
    return out;
  }

  close() {
    for (const p of this.parts) p.handle.close();
    this.parts = [];
  }
}

/** Build a take's waveform from its files, pausing between pieces so the app stays responsive. */
async function buildPeaks(disk, reader, cacheFile) {
  disk.mkdir(path.dirname(cacheFile));
  if (disk.exists(cacheFile)) disk.remove(cacheFile);
  const cache = disk.open(cacheFile, { create: true });
  const builder = new PeakBuilder({ channels: reader.channels, out: cache });
  const step = 1 << 18;
  for (let at = 0; at < reader.frames; at += step) {
    builder.add(reader.read(at, step));
    await new Promise((resolve) => setImmediate(resolve));
  }
  return { peaks: builder.finish(cache), cache };
}

module.exports = { TakeReader, buildPeaks };
