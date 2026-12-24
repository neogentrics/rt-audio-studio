'use strict';
// One take being recorded (v1.0). Sound goes to disk through TakeWriter first. The meter, the waveform and the
// check of free space come after, and nothing that goes wrong with them can stop the sound being kept.
const path = require('node:path');
const wav = require('./wav');
const { TakeWriter } = require('./take-writer');
const { PeakBuilder } = require('./peaks');
const { measure, liveColumns } = require('./levels');

const FLUSH_SECONDS = 0.5;       // with pieces of 0.1 s, a killed app loses well under the last second
const RESERVE = 200e6;           // the take is stopped while this much is still free
const WARN_SECONDS = 15 * 60;
const LATE_MS = 400;

class RecordSession {
  constructor({ project, sampleRate, channels, device = null, source = 'recorded', parent = null, label = null, now = () => Date.now(), partSeconds, reserve = RESERVE }) {
    this.project = project;
    this.disk = project.disk;
    this.now = now;
    this.reserve = reserve;
    if (this.lowOnSpace()) throw new Error('There isn’t enough free space on this disk to start a take.');
    this.take = project.addTake({ sampleRate, channels, device, source, parent, label, now: new Date(now()) });
    this.writer = new TakeWriter({ disk: this.disk, dir: project.recordDir, name: this.take.base, sampleRate, channels, flushSeconds: FLUSH_SECONDS, partSeconds });
    this.cacheFile = path.join(project.cacheDir, `${this.take.base}.peaks`);
    this.cache = null;
    this.cacheLost = false;
    try { this.cache = this.disk.open(this.cacheFile, { create: true }); } catch { this.cacheLost = true; }
    this.builder = new PeakBuilder({
      channels,
      out: { append: (buf) => { if (this.cacheLost) return; try { this.cache.append(buf); } catch { this.cacheLost = true; } } },
    });
    this.frames = 0;             // received
    this.late = 0;
    this.lastAt = null;
    this.checkedAt = 0;
    this.secondsLeft = null;
    this.stopped = null;
    this.done = null;
  }

  free() { return this.disk.freeBytes(this.project.recordDir); }

  lowOnSpace() {
    const free = this.free();
    return free !== null && free < this.reserve;
  }

  /** Add interleaved sound. Returns what the window shows. Once `stopped` is set, the caller finishes the take. */
  add(samples) {
    const channels = this.take.channels;
    if (!this.stopped && !this.done) {
      const t = this.now();
      if (this.lastAt !== null && t - this.lastAt > LATE_MS) this.late++;
      this.lastAt = t;
      if (!this.writer.write(samples)) this.stopped = this.writer.stopped;
      this.frames += samples.length / channels;
      this.builder.add(samples);
      if (t - this.checkedAt >= 2000) {
        this.checkedAt = t;
        const free = this.free();
        if (free !== null) {
          this.secondsLeft = Math.max(0, (free - this.reserve) / (this.take.sampleRate * channels * 4));
          if (free < this.reserve && !this.stopped) {
            this.stopped = { reason: 'disk-low', message: 'The disk is nearly full' };
          }
        }
      }
    }
    return {
      ...measure(samples, channels),
      seconds: this.frames / this.take.sampleRate,
      secondsLeft: this.secondsLeft,
      spaceWarning: this.secondsLeft !== null && this.secondsLeft < WARN_SECONDS,
      late: this.late,
      stopped: this.stopped,
    };
  }

  columns(n) { return liveColumns(this.builder, n); }

  /** Mark a mistake where the recording has reached. The mark is saved at once, so a crash keeps it. */
  mark() {
    const marks = (this.take.marks ??= []);
    marks.push({ frame: this.frames, done: false });
    try { this.project.save(); } catch { /* saved with the take */ }
    return marks.length;
  }

  /** Finish the take, keeping everything that reached the disk. `why` is a reason it ended early, if it did. */
  finish(why = null) {
    if (this.done) return this.done;
    const result = this.writer.close();
    const stopped = this.stopped || result.stopped || why;
    let frames = result.frames;
    // After a failed write, count what's in the files themselves.
    if (result.stopped) frames = result.parts.reduce((n, p) => { try { return n + wav.repair(this.disk, p).frames; } catch { return n; } }, 0);
    let peaks = null;
    if (this.cache) {
      try {
        const built = this.builder.finish(this.cache);
        // The waveform is only kept if it covers exactly what the take holds.
        if (!this.cacheLost && built.frames === frames) peaks = built;
      } catch { /* built again from the take's files when it's opened */ }
      if (!peaks) { this.cache.close(); this.cache = null; }
    }
    const saved = this.project.finishTake(this.take, { parts: result.parts, frames, stopped, late: this.late });
    this.done = { take: this.take, frames, saved, stopped, peaks, cache: this.cache };
    return this.done;
  }
}

module.exports = { RecordSession, FLUSH_SECONDS, RESERVE };
