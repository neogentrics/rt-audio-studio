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

  /** An episode as one file, brought to a level as a whole, with its show notes saved beside it. */
  async function exportEpisode(options, onStage) {
    return finishFile(await window.rt.episodeExportStart(options), options, onStage);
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

  /** A folder of finished files, decoded one after another for the store check. Nothing is written. */
  async function checkFolder(onFile) {
    const plan = await window.rt.checkStart();
    if (!plan) return null;
    try {
      for (let i = 0; i < plan.files.length; i++) {
        onFile(i + 1, plan.files.length, plan.files[i]);
        const job = await window.rt.checkFile(i);
        if (!job) continue;
        let format = null;
        let readable = true;
        try {
          await decode({ size: job.size, read: (a, b) => window.rt.checkRead(a, b) }, (f) => { format = f; },
            (piece) => window.rt.checkPiece(piece, format.sampleRate, format.channels));
        } catch (err) {
          console.warn(err.message);
          readable = false;
        }
        await window.rt.checkFileEnd(readable);
      }
      return await window.rt.checkReport();
    } finally {
      await window.rt.checkEnd();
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

  async function importAudio(onStage, chapter, sound, guestOf) {
    const picked = await window.rt.importPick({ ...(sound ? { sound } : {}), ...(guestOf ? { guestOf } : {}) });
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

  // ---- The audiobook file: AAC from the system's own encoder, through WebCodecs (never one of ours). ----

  const aac = (sampleRate, channels, bitrate) => ({ codec: 'mp4a.40.2', sampleRate, numberOfChannels: channels, bitrate, aac: { format: 'aac' } });

  async function aacOffered() {
    if (typeof window.AudioEncoder !== 'function') return false;
    try { return (await window.AudioEncoder.isConfigSupported(aac(44100, 1, 128000))).supported; } catch { return false; }
  }

  /** An encoder whose frames are gathered, with the description that comes with the first. */
  function encoder(config) {
    const made = { frames: [], description: null, error: null };
    const e = new window.AudioEncoder({
      output(chunk, meta) {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        made.frames.push(bytes);
        if (meta?.decoderConfig?.description) made.description = new Uint8Array(meta.decoderConfig.description.slice(0));
      },
      error(err) { made.error = err; },
    });
    e.configure(config);
    let at = 0;
    return {
      made,
      async add(samples) {
        const frames = samples.length / config.numberOfChannels;
        const data = new window.AudioData({ format: 'f32', sampleRate: config.sampleRate, numberOfFrames: frames, numberOfChannels: config.numberOfChannels, timestamp: Math.round((at * 1e6) / config.sampleRate), data: samples });
        at += frames;
        e.encode(data);
        data.close();
        while (e.encodeQueueSize > 4 && !made.error) await new Promise((resolve) => setTimeout(resolve, 2));
        if (made.error) throw made.error;
      },
      async end() {
        await e.flush();
        if (made.error) throw made.error;
        e.close();
      },
    };
  }

  /**
   * How many samples this system's encoder puts in front of the sound. A burst of noise is encoded and decoded again,
   * and looked for. Each system's encoder has its own figure, so it's measured and not assumed.
   */
  async function encoderDelay(config) {
    const channels = config.numberOfChannels;
    const lead = 8192;
    let seed = 1;
    const burst = Float32Array.from({ length: 4096 }, () => { seed = (seed * 48271) % 2147483647; return (seed / 2147483647) - 0.5; });
    const sound = new Float32Array((lead * 3) * channels);
    for (let i = 0; i < burst.length; i++) for (let c = 0; c < channels; c++) sound[(lead + i) * channels + c] = burst[i];
    const enc = encoder(config);
    await enc.add(sound);
    await enc.end();
    const heard = [];
    const decoder = new window.AudioDecoder({
      output(data) {
        const side = new Float32Array(data.numberOfFrames);
        data.copyTo(side, { planeIndex: 0, format: 'f32-planar' });
        heard.push(...side);
        data.close();
      },
      error() {},
    });
    decoder.configure({ codec: config.codec, sampleRate: config.sampleRate, numberOfChannels: channels, description: enc.made.description });
    enc.made.frames.forEach((bytes, i) => decoder.decode(new window.EncodedAudioChunk({ type: 'key', timestamp: i, data: bytes })));
    await decoder.flush();
    decoder.close();
    let delay = 0;
    let best = 0;
    for (let d = 0; d <= 6000; d++) {
      let sum = 0;
      for (let i = 0; i < burst.length; i++) sum += burst[i] * (heard[lead + d + i] ?? 0);
      if (sum > best) { best = sum; delay = d; }
    }
    return delay;
  }

  async function exportAudiobook(options) {
    const job = await window.rt.m4bStart(options);
    if (!job) return null;
    try {
      const config = aac(job.sampleRate, job.channels, job.bitrate);
      if (!(await window.AudioEncoder.isConfigSupported(config)).supported) throw new Error('This computer’s AAC encoder isn’t available');
      const delay = await encoderDelay(config);
      const enc = encoder(config);
      const hand = async () => { for (const bytes of enc.made.frames.splice(0)) await window.rt.m4bFrame(bytes, enc.made.description); };
      for (let piece = await window.rt.m4bNext(); piece; piece = await window.rt.m4bNext()) {
        await enc.add(piece);
        await hand();
      }
      await enc.end();
      await hand();
      return { ...(await window.rt.m4bFinish(delay)), delay };
    } catch (err) {
      await window.rt.m4bAbort();
      throw err;
    }
  }

  window.media = { exportTake, exportEpisode, exportBook, checkFolder, exportAudiobook, aacOffered, importAudio };
})();
