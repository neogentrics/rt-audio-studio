'use strict';
// What the window can ask for. No Electron in here: the dialogs, the way to send to the window and the way to keep
// the computer awake are handed in. The window never names a file: every path comes from a dialog or the project.
const path = require('node:path');
const { Disk } = require('../core/disk');
const { Project, syncedFolder } = require('../core/project');
const { RecordSession } = require('../core/record-session');
const { TakeWriter } = require('../core/take-writer');
const { TakeReader, buildPeaks } = require('../core/take-reader');
const { EditList, EditedReader, EditedPeaks, slice, cuts } = require('../core/edits');
const { exportStream, exportWav, OutputFile, checkDestination } = require('../core/export');
const { measure, InputCheck, LevelTotal } = require('../core/levels');

const disk = new Disk();
const AUDIO = ['wav', 'flac', 'mp3', 'm4a'];
const MP3_RATES = [32000, 44100, 48000];
const MP3_KBPS = [96, 128, 160, 192, 224, 256, 320];

function checkSound({ sampleRate, channels }) {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 384000) throw new Error(`A sample rate of ${sampleRate} Hz can’t be used`);
  if (channels !== 1 && channels !== 2) throw new Error('This version records and brings in mono or stereo only');
}

function floats(samples, channels) {
  if (!(samples instanceof Float32Array) || samples.length % channels) throw new Error('Not whole frames of sound');
  return samples;
}

/** The tutorial's practice project: one take of made-up tones, kept in the app's own folder. */
function practiceProject(dir) {
  if (disk.exists(path.join(dir, 'project.json'))) {
    const found = Project.open(disk, dir);
    if (found.data.takes.length) return found;
  }
  const project = disk.exists(dir) && disk.list(dir).length ? Project.open(disk, dir) : Project.create(disk, dir, { name: 'Practice' });
  const rate = 48000;
  const take = project.addTake({ sampleRate: rate, channels: 1, source: 'recorded' });
  const writer = new TakeWriter({ disk, dir: project.takesDir, name: take.base, sampleRate: rate, channels: 1 });
  // Twenty seconds: a new note every two, each fading in and out.
  const sound = Float32Array.from({ length: rate * 20 }, (_, i) => {
    const t = i / rate;
    const hz = 220 * 2 ** ([0, 4, 7, 12, 7][Math.floor(t / 2) % 5] / 12);
    return 0.3 * Math.sin(2 * Math.PI * hz * t) * Math.sin((Math.PI * (t % 2)) / 2) ** 0.5;
  });
  writer.write(sound);
  project.finishTake(take, writer.close());
  return project;
}

function create({ choose, send, keepAwake, practiceDir }) {
  let project = null;
  let recording = null;          // { session, release, chunks }
  let check = null;              // { key, input }
  let playing = null;            // the take open for listening and editing: { id, list, frames, sources, peaks, reader, view }
  let held = null;               // audio cut and not yet pasted: { take, segments }
  let exporting = null;
  let importing = null;
  const finishedPeaks = new Map();

  const needProject = () => { if (!project) throw new Error('Open a project first'); return project; };
  const idle = () => {
    if (recording) throw new Error('Stop recording first');
    if (exporting || importing) throw new Error('Wait for the export or import to finish');
  };

  function state() {
    if (!project) return { project: null };
    return {
      project: {
        name: project.data.name,
        dir: project.dir,
        synced: syncedFolder(project.dir),
        takes: project.data.takes.filter((t) => t.state === 'done').map((t) => ({
          id: t.id, name: t.name, created: t.created, source: t.source, sampleRate: t.sampleRate, channels: t.channels,
          seconds: t.frames / t.sampleRate, interrupted: !!t.interrupted, stopped: t.stopped?.message ?? null, late: t.late || 0,
        })),
      },
    };
  }

  function closePlaying() {
    if (!playing) return;
    playing.reader.close();
    playing = null;
  }

  function closeProject() {
    closePlaying();
    held = null;
    for (const done of finishedPeaks.values()) done.cache.close();
    finishedPeaks.clear();
    project = null;
  }

  async function switchProject(kind) {
    idle();
    const dir = await choose(kind);
    if (!dir) return null;
    const next = kind === 'new' ? Project.create(disk, dir) : Project.open(disk, dir);
    closeProject();
    project = next;
    return { ...state(), recovered: (next.recovered || []).map((t) => ({ name: t.name, seconds: t.frames / t.sampleRate })) };
  }

  function finishRecording(why = null) {
    if (!recording) return null;
    const { session, release } = recording;
    recording = null;
    check = null;
    try {
      const done = session.finish(why);
      if (done.peaks) finishedPeaks.set(done.take.id, { peaks: done.peaks, cache: done.cache });
      return { takeId: done.frames ? done.take.id : null, seconds: done.frames / done.take.sampleRate, stopped: done.stopped, saved: done.saved, ...state() };
    } finally {
      release();
    }
  }

  /** A take with its edits, ready to read. The take's own files are only ever read. */
  function editedFor(id) {
    const p = needProject();
    const list = EditList.load(disk, p, p.take(id));
    const sources = new Map();
    try {
      for (const source of list.sources()) sources.set(source, new TakeReader(disk, p.partPaths(p.take(source))));
      const frames = new Map([...sources].map(([source, r]) => [source, r.frames]));
      return { list, sources, frames, reader: new EditedReader({ state: list.state(frames), source: id, sources }) };
    } catch (err) {
      for (const r of sources.values()) r.close();
      throw err;
    }
  }

  async function peaksFor(source, reader) {
    let built = finishedPeaks.get(source);
    if (!built) {
      built = await buildPeaks(disk, reader, path.join(project.dir, 'cache', `${project.take(source).base}.peaks`));
      finishedPeaks.set(source, built);
    }
    return built.peaks;
  }

  /** What the window needs to know about the open take as it now stands. */
  function takeInfo() {
    const { id, reader, list, frames } = playing;
    return {
      id, frames: reader.frames, sampleRate: reader.sampleRate, channels: reader.channels, recordedFrames: frames.get(id),
      undo: list.applied, redo: list.history.length - list.applied, fadeMs: reader.state.fadeMs,
      cuts: cuts(reader.state.segments).map((c) => c.at), held: held?.take === id,
    };
  }

  const current = (id) => {
    if (playing?.id !== id) throw new Error('No such take');
    return playing;
  };

  /** Read the new state of the edit list, after a change to it. */
  function changed() {
    playing.reader.use(playing.list.state(playing.frames));
    return takeInfo();
  }

  function newExport() {
    const e = exporting;
    e.out?.abort();
    e.out = new OutputFile(disk, e.file);
    e.stream = exportStream(e.reader, { sampleRate: e.sampleRate, gain: e.gain });
    e.measured = new LevelTotal();
  }

  function endExport() {
    if (!exporting) return;
    exporting.out?.abort();
    exporting.reader.close();
    exporting = null;
  }

  const calls = {
    state,
    newProject: () => switchProject('new'),
    practice() {
      idle();
      const next = practiceProject(practiceDir);
      closeProject();
      project = next;
      return state();
    },
    openProject: () => switchProject('open'),

    /** A piece of sound heard while not recording: for the meter and the check before a take. */
    monitor(samples, sound) {
      checkSound(sound);
      const key = `${sound.sampleRate}/${sound.channels}/${sound.device}`;
      if (check?.key !== key) check = { key, input: new InputCheck(sound.sampleRate) };
      const piece = measure(floats(samples, sound.channels), sound.channels);
      return { ...piece, verdict: check.input.add(piece) };
    },

    recStart({ sampleRate, channels, device }) {
      idle();
      checkSound({ sampleRate, channels });
      const s = new RecordSession({ project: needProject(), sampleRate, channels, device: String(device || '').slice(0, 200) });
      recording = { session: s, release: keepAwake(), chunks: 0 };
      return { name: s.take.name };
    },
    recStop: (why) => finishRecording(why ? { reason: String(why.reason), message: String(why.message) } : null),

    async takeOpen(id) {
      closePlaying();
      const opened = editedFor(id);
      const peaks = new Map();
      for (const [source, reader] of opened.sources) peaks.set(source, await peaksFor(source, reader));
      closePlaying();
      playing = { id, ...opened, peaks };
      playing.view = new EditedPeaks(playing.reader, peaks);
      return takeInfo();
    },

    /** One change to the open take. Cut keeps what it takes out, and paste puts it back somewhere else. */
    takeEdit(id, request) {
      idle();
      const p = current(id);
      const { type, at, length, ms } = request;
      const add = (op) => { p.list.add(op, p.frames); return changed(); };
      if (type === 'delete' || type === 'trim') return add({ type, at, length });
      if (type === 'cut') {
        const segments = slice(p.reader.state.segments, at, at + length);
        add({ type: 'delete', at, length });
        held = { take: id, segments };
        return takeInfo();
      }
      if (type === 'paste') {
        if (held?.take !== id) throw new Error('Cut some audio first');
        const info = add({ type: 'insert', at, segments: held.segments });
        return { ...info, pasted: held.segments.reduce((n, s) => n + s.to - s.from, 0) };
      }
      if (type === 'fade') return add({ type: 'fade', ms });
      if (type === 'joinFade') {
        const near = cuts(p.reader.state.segments).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
        if (!near) throw new Error('That edit doesn’t fit this take');
        return add({ type: 'joinFade', at: near.at, ms });
      }
      throw new Error('That edit doesn’t fit this take');
    },
    takeStep(id, by) {
      idle();
      const p = current(id);
      if (by < 0) p.list.undo();
      else p.list.redo();
      return changed();
    },
    takeView(start, end, columns) {
      if (!playing) return null;
      return playing.view.view(Math.max(0, start), Math.min(playing.reader.frames, end), Math.max(1, Math.min(4000, columns | 0)));
    },
    takeRead(id, start, count) {
      if (playing?.id !== id) return null;
      return playing.reader.read(start, Math.min(count, 1 << 20));
    },

    async exportStart(id, { format, sampleRate, bits, kbps }) {
      idle();
      const p = needProject();
      const take = p.take(id);
      if (!['wav', 'flac', 'mp3'].includes(format)) throw new Error('Unknown format');
      const rate = sampleRate || take.sampleRate;
      if (format === 'mp3' && (!MP3_RATES.includes(rate) || !MP3_KBPS.includes(kbps))) throw new Error('MP3 needs 32, 44.1 or 48 kHz. Choose one of those sample rates.');
      if (format === 'flac' && ![16, 24].includes(bits)) throw new Error('A FLAC file here is 16 or 24 bits');
      const file = await choose('export', { name: `${p.data.name} - ${take.name}`, extensions: [format], folder: path.join(p.dir, 'exports') });
      if (!file) return null;
      idle();
      checkDestination(p, file);
      const { reader } = editedFor(id);
      if (format === 'wav') {
        exporting = { reader };
        try {
          const report = await exportWav(disk, reader, file, { sampleRate: rate, bits, onProgress: (f) => send('rt:progress', f) });
          return { done: true, file, ...report };
        } finally {
          endExport();
        }
      }
      exporting = { reader, file, sampleRate: rate, gain: 1, original: null, out: null };
      try { newExport(); } catch (err) { endExport(); throw err; }
      return { done: false, file, sampleRate: rate, channels: reader.channels, frames: exporting.stream.frames };
    },
    exportNext() {
      const piece = exporting.stream.next();
      send('rt:progress', Math.min(1, exporting.stream.level.frames / exporting.stream.frames));
      return piece;
    },
    exportWrite: (position, bytes) => exporting.out.write(position, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)),
    exportSize: () => exporting.out.handle.size,
    exportRead: (start, end) => new Uint8Array(exporting.out.handle.readAt(start, end - start)),
    exportMeasure: (samples) => exporting.measured.add(floats(samples, exporting.reader.channels), exporting.reader.channels),
    /**
     * Compare the finished file, as decoded, with the take. The two totals are of energy, so the silence an encoder
     * adds at each end doesn't count.
     */
    exportLevels() {
      const e = exporting;
      e.original ??= e.stream.level;
      const changeDb = e.original.energy && e.measured.energy ? 10 * Math.log10(e.measured.energy / e.original.energy) : 0;
      return { changeDb, rmsDb: e.measured.rmsDb, peakDb: e.measured.peakDb, takePeakDb: e.original.peakDb, gainDb: 20 * Math.log10(e.gain) };
    },
    /** Encode once more, with the level raised or lowered before it goes in. */
    exportAgain(gainDb) {
      if (!(Math.abs(gainDb) <= 3)) throw new Error('That’s too large a correction to be right');
      exporting.gain = 10 ** (gainDb / 20);
      newExport();
    },
    exportFinish() {
      exporting.out.finish();
      exporting.out = null;
      endExport();
    },
    exportAbort: endExport,

    /** Choose a file, and copy it untouched into imported/. */
    async importPick() {
      idle();
      const p = needProject();
      const file = await choose('import', { extensions: AUDIO });
      if (!file) return null;
      idle();
      const ext = path.extname(file);
      if (!AUDIO.includes(ext.slice(1).toLowerCase())) throw new Error('Choose a WAV, FLAC, MP3 or M4A file');
      const stem = path.basename(file, ext);
      let copy = path.join(p.dir, 'imported', `${stem}${ext}`);
      for (let n = 2; disk.exists(copy); n++) copy = path.join(p.dir, 'imported', `${stem} (${n})${ext}`);
      await disk.copyNew(file, copy);
      importing = { copy, handle: disk.open(copy), take: null, writer: null };
      return { name: path.basename(file), size: importing.handle.size };
    },
    importRead: (start, end) => new Uint8Array(importing.handle.readAt(start, end - start)),
    importBegin({ sampleRate, channels }) {
      checkSound({ sampleRate, channels });
      const take = project.addTake({ sampleRate, channels, source: 'imported', original: path.basename(importing.copy) });
      importing.take = take;
      importing.writer = new TakeWriter({ disk, dir: project.takesDir, name: take.base, sampleRate, channels });
    },
    importChunk(samples) {
      if (!importing.writer.write(floats(samples, importing.take.channels))) throw new Error(importing.writer.stopped.message);
    },
    importEnd(ok) {
      const job = importing;
      if (!job) return state();
      importing = null;
      job.handle.close();
      let takeId = null;
      if (job.writer) {
        const result = job.writer.close();
        const whole = ok && !result.stopped && result.frames > 0;
        if (whole) takeId = job.take.id;
        // A part-made copy of a file that's still in imported/ is cleared away. It isn't a recording.
        else for (const part of result.parts) disk.remove(part);
        project.finishTake(job.take, whole ? result : { parts: [], frames: 0 });
        if (result.stopped) throw new Error(result.stopped.message);
      }
      return { takeId, ...state() };
    },
  };

  return {
    calls,
    recChunk(samples) {
      if (!recording) return;
      const { session: s } = recording;
      const status = s.add(floats(samples, s.take.channels));
      if (++recording.chunks % 3 === 0 || status.stopped) status.columns = s.columns(800);
      send('rt:recStatus', status);
    },
    shutDown() {
      try { finishRecording({ reason: 'app-closed', message: 'The app was closed' }); } catch (err) { console.error(err); }
      try { if (importing) calls.importEnd(false); } catch (err) { console.error(err); }
      try { endExport(); } catch (err) { console.error(err); }
    },
  };
}

module.exports = { create, disk };
