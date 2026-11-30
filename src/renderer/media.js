'use strict';
// Encoding finished files and decoding audio brought in, with Mediabunny. FLAC is libFLAC and MP3 is LAME 3.100,
// both as WebAssembly in their own files (see docs/design/audio-libraries.md).
(() => {
  const mb = window.Mediabunny;
  window.MediabunnyMp3Encoder.registerMp3Encoder();
  window.MediabunnyFlacEncoder.registerFlacEncoder();

  const BATCH = 1 << 16;

  async function encode(job, { format, bits, kbps }) {
    const target = new mb.StreamTarget(new WritableStream({ write: (chunk) => window.rt.exportWrite(chunk.position, chunk.data) }));
    const output = new mb.Output({
      // No Xing or Info frame in an MP3: every frame in the file is sound at the one bit rate.
      format: format === 'mp3' ? new mb.Mp3OutputFormat({ xingHeader: false }) : new mb.FlacOutputFormat(),
      target,
    });
    const source = new mb.AudioSampleSource(format === 'mp3' ? { codec: 'mp3', bitrate: kbps * 1000 } : { codec: 'flac' });
    output.addAudioTrack(source);
    await output.start();
    let frames = 0;
    for (let piece = await window.rt.exportNext(); piece; piece = await window.rt.exportNext()) {
      // The FLAC encoder writes 16 bits from 16-bit samples, and 24 from float.
      const whole = format === 'flac' && bits === 16;
      const data = whole ? Int16Array.from(piece, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768)))) : piece;
      const sample = new mb.AudioSample({ data, format: whole ? 's16' : 'f32', numberOfChannels: job.channels, sampleRate: job.sampleRate, timestamp: frames / job.sampleRate });
      await source.add(sample);
      sample.close();
      frames += piece.length / job.channels;
    }
    await output.finalize();
  }

  /** Decode a file read through `size` and `read`, handing on interleaved float sound in large pieces. */
  async function decode({ size, read }, onFormat, onPiece) {
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.CustomSource({ getSize: () => size, read }) });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) throw new Error('There’s no sound in that file');
      if (!(await track.canDecode())) throw new Error('This computer can’t decode that file’s sound');
      let batch = null;
      let used = 0;
      let format = null;
      const send = async () => { if (used) await onPiece(batch.slice(0, used)); used = 0; };
      for await (const sample of new mb.AudioSampleSink(track).samples()) {
        try {
          const channels = sample.numberOfChannels;
          if (!format) {
            format = { sampleRate: sample.sampleRate, channels };
            await onFormat(format);
            batch = new Float32Array(BATCH * channels);
          }
          if (sample.sampleRate !== format.sampleRate || channels !== format.channels) throw new Error('The sound changes its format part-way through');
          const piece = new Float32Array(sample.numberOfFrames * channels);
          sample.copyTo(piece, { planeIndex: 0, format: 'f32' });
          if (used + piece.length > batch.length) await send();
          if (piece.length > batch.length) await onPiece(piece);
          else { batch.set(piece, used); used += piece.length; }
        } finally {
          sample.close();
        }
      }
      await send();
      if (!format) throw new Error('There’s no sound in that file');
    } finally {
      input.dispose();
    }
  }

  const MATCH_DB = 0.05;          // an MP3 within this of the take's level is left as it is

  /**
   * Export a take. An MP3 is decoded again and measured. Some bit rates change the level (LAME takes 0.265 dB off at
   * 192 kbps), so if the finished file is off, and there's room below full scale, it's encoded once more to match.
   */
  async function exportTake(id, options, onStage) {
    return finishFile(await window.rt.exportStart(id, options), options, onStage);
  }

  /** A book's files, one after another. Returns the plan, with what each MP3 measured. */
  async function exportBook(options, onFile, onStage) {
    const plan = await window.rt.bookExportStart(options);
    if (!plan) return null;
    try {
      const results = [];
      for (let i = 0; i < plan.items.length; i++) {
        onFile(i + 1, plan.items.length, plan.items[i].name);
        results.push(await finishFile(await window.rt.bookExportItem(i), options, onStage));
      }
      return { ...plan, results };
    } finally {
      await window.rt.bookExportEnd();
    }
  }

  async function finishFile(job, options, onStage) {
    if (!job || job.done) return job;
    try {
      onStage('encoding');
      await encode(job, options);
      let levels = null;
      if (options.format === 'mp3') {
        const measure = async () => {
          onStage('measuring');
          const size = await window.rt.exportSize();
          await decode({ size, read: (a, b) => window.rt.exportRead(a, b) }, () => {}, (piece) => window.rt.exportMeasure(piece));
          return window.rt.exportLevels();
        };
        levels = await measure();
        const first = levels.changeDb;
        const gainDb = -first;
        levels.corrected = false;
        if (Math.abs(first) > MATCH_DB && levels.takePeakDb + gainDb < -0.01) {
          onStage('again');
          await window.rt.exportAgain(gainDb);
          await encode(job, options);
          levels = { ...(await measure()), corrected: true };
        }
        levels.firstChangeDb = first;
      }
      await window.rt.exportFinish();
      return { done: true, file: job.file, sampleRate: job.sampleRate, channels: job.channels, levels };
    } catch (err) {
      await window.rt.exportAbort();
      throw err;
    }
  }

  async function importAudio(onStage, chapter) {
    const picked = await window.rt.importPick();
    if (!picked) return null;
    onStage(picked.name);
    try {
      await decode({ size: picked.size, read: (a, b) => window.rt.importRead(a, b) }, (f) => window.rt.importBegin(f), (piece) => window.rt.importChunk(piece));
    } catch (err) {
      await window.rt.importEnd(false).catch(() => {});
      throw err;
    }
    return { name: picked.name, ...(await window.rt.importEnd(true, chapter)) };
  }

  window.media = { exportTake, exportBook, importAudio };
})();
