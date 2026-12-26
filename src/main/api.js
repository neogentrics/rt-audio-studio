'use strict';
// What the window can ask for. No Electron in here: the dialogs, the way to send to the window and the way to keep
// the computer awake are handed in. The window never names a file: every path comes from a dialog or the project.
const fs = require('node:fs');
const path = require('node:path');
const { Disk } = require('../core/disk');
const { Project, syncedFolder, fileLabel, recordStyle, purposeOf, RECORD_STYLES, PURPOSES } = require('../core/project');
const { RecordSession } = require('../core/record-session');
const { TakeWriter } = require('../core/take-writer');
const { TakeReader, buildPeaks } = require('../core/take-reader');
const { EditList, EditedReader, EditedPeaks, slice, cuts, retakeRun, toTimeline, toSource } = require('../core/edits');
const { findPauses, sentenceStart, pauseOps, QUIET_DB } = require('../core/pauses');
const { section, estimate, pinTime, settle } = require('../core/match');
const { ProcessedReader, solveGain, readings } = require('../core/effects');
const recipes = require('../core/recipes');
const presets = require('../core/presets');
const script = require('../core/script');
const bookwords = require('../core/bookwords');
const bookFolder = require('./core/book-folder/finder');
const { readSettled } = require('./core/book-folder/settled-read');
const { ensureFolder } = require('./core/book-folder/safe-write');
const { MARKER_NAME } = require('./core/book-folder/marker');
const { Book } = require('../core/book');
const takes = require('../core/takes');
const guests = require('../core/guests');
const speakers = require('../core/speakers');
const { lineUp, speechDb, quietest } = require('../core/lineup');
const { sectionReader, sampleReader, chapterFiles, sampleFile, safeName } = require('../core/assemble');
const { tagFile, MAX_CHAPTERS: MAX_MP3_CHAPTERS } = require('../core/tags');
const { readCover } = require('../core/cover');
const { FileMeasure, mp3Info, judgeBook } = require('../core/store-check');
const words = require('../core/words');
const { M4bWriter, MAX_CHAPTERS } = require('../core/m4b');
const M4B_KBPS = [96, 128, 160, 192];
const { exportStream, exportWav, OutputFile, checkDestination, outsideBook } = require('../core/export');
const { measure, InputCheck, LevelTotal, QUIET_DB: SPEECH_DB } = require('../core/levels');
const practiceBook = require('../core/practice');
const shows = require('../core/show');
const episodes = require('../core/episode');
const bumpers = require('../core/bumpers');
const bed = require('../core/bed');
const sounds = require('../core/sounds');
const music = require('../core/music');
const smart = require('../core/denoise');
const transcripts = require('../core/transcript');
const { createDrafts, asText } = require('../core/drafts');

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

function create({ choose, send, keepAwake, practiceDir, fetchFile, recent = { list: () => [], add() {}, remove() {} }, draftsDir = null, scratchDir = null, installedApps = () => [], launchApp = async () => {}, platform = process.platform, soundsDir = null, speech = null, speechChoice = { get: () => '', set() {} } }) {
  Project.scratchRoot = scratchDir;
  const drafts = draftsDir ? createDrafts({ disk, folder: draftsDir }) : null;
  const library = sounds.library(disk, soundsDir, AUDIO);
  // Decision 7: the audiobook file on Windows and Mac only, where the system's own AAC encoder is used.
  const audiobooks = platform === 'win32' || platform === 'darwin';
  let project = null;
  let recording = null;          // { session, release, chunks }
  let check = null;              // { key, input }
  let playing = null;            // the take open for listening and editing: { id, list, frames, sources, peaks, reader, view }
  let held = null;               // audio cut and not yet pasted: { take, segments }
  let exporting = null;
  let importing = null;
  let quiet = null;             // the pauses of the last take placed on the page, so a correction doesn't read it all again
  let audiobook = null;          // an .m4b being made
  let listening = null;         // the transcript being made: { id, stopped, reached, frames, finished }
  let lastEpisode = null;        // the episode file just chosen, for a copyright-free one to go beside it
  let batch = null;              // a book's files being exported: { folder, options, items, details }
  let checking = null;           // a folder being checked against a store: { folder, files, results, file }
  const outside = [];            // project files changed outside the app, and kept, that the window hasn't said yet
  disk.onOutside = ({ file, copy }) => {
    const one = { file: path.basename(file), copy: path.basename(copy) };
    outside.push(one);
    send('rt:outside', one);
  };
  const finishedPeaks = new Map();
  const gains = new Map();       // the loudness step's gain for a take as it stands, so it's worked out once

  const needProject = () => { if (!project) throw new Error('Open a project first'); return project; };
  const idle = () => {
    if (recording) throw new Error('Stop recording first');
    if (exporting || importing || audiobook) throw new Error('Wait for the export or import to finish');
  };

  function state() {
    if (!project) return { project: null };
    let book = null;
    let bookProblem = null;
    try { book = Book.load(disk, project); } catch (err) { bookProblem = err.message; }
    const used = new Map();       // a clip → the sources the edits of any clip of its take can still reach
    const reachable = (retake) => {
      if (!used.has(retake.parent)) {
        const sources = new Set();
        try {
          const take = book ? book.takeOf(retake.parent) : project.take(retake.parent);
          const clips = new Set([take.id, ...(book?.sections.flatMap((c) => c.clips.filter((k) => k.take === take.id).map((k) => k.id)) ?? [])]);
          for (const clip of clips) for (const s of EditList.load(disk, project, take, clip).sources()) sources.add(s);
        } catch { /* then its retakes are listed */ }
        used.set(retake.parent, sources);
      }
      return used.get(retake.parent).has(retake.id);
    };
    const sections = book?.sections ?? [];
    const filed = new Set(sections.flatMap((c) => c.clips.map((k) => k.take)));
    const parts = new Map();      // take → how many clips of it have been listed
    const clipCount = (take) => sections.reduce((n, c) => n + c.clips.filter((k) => k.take === take).length, 0);
    const shown = new Map(sections.map((chapter) => [chapter.id, (() => {
      const clips = chapter.clips.map((k) => {
        const part = (parts.get(k.take) ?? 0) + 1;
        parts.set(k.take, part);
        let seconds = 0;
        let name = k.take;
        let kept = false;
        let group = k.take;
        try {
          ({ name, kept = false } = project.take(k.take));
          group = takes.groupOf(project.take(k.take));
          seconds = book.seconds(k.id);
        } catch { /* a list that can't be read: the clip is still shown, and says so when opened */ }
        return { id: k.id, take: k.take, name, part: clipCount(k.take) > 1 ? part : 0, seconds, kept, group };
      });
      return { id: chapter.id, name: chapter.name, clips, seconds: clips.reduce((n, c) => n + c.seconds, 0) };
    })()]));
    const chapters = (book?.chapters ?? []).map((c, i) => ({ ...shown.get(c.id), breakBefore: book.breakBefore(i)?.id ?? null }));
    let marker = { kind: null, data: null };
    try { marker = shows.markOf(disk, project); } catch (err) { bookProblem ??= err.message; }
    const firstClip = sections.flatMap((c) => c.clips)[0];
    let channels = null;
    try { channels = firstClip ? book.takeOf(firstClip.id).channels : null; } catch { /* then no level is suggested */ }
    const nameOf = (id) => project.data.takes.find((t) => t.id === id)?.name ?? null;
    /** The chapter another reading of this take is in, so this one can be offered in its place. */
    const swapFor = (take) => {
      if (!book) return null;
      try { return takes.standingIn(project, book, take)?.section.id ?? null; } catch { return null; }
    };
    return {
      project: {
        name: project.data.name,
        kind: marker.kind,
        purpose: marker.kind ? 'podcast' : purposeOf(project),   // null for a project made before purposes: it keeps everything
        recordStyle: recordStyle(project, marker.kind),
        recipe: marker.data?.recipe ?? null,
        music: marker.data?.music ?? null,
        lengths: marker.data?.lengths ?? null,
        bed: marker.data?.bed ?? null,
        showName: marker.kind === 'episode' ? marker.data.show : null,
        notes: marker.kind === 'episode' ? marker.data.notes : '',
        changedSinceExport: changedSinceExport(project, book, marker),
        channels,
        dir: project.dir,
        // A book folder is recorded on this computer first, so a syncing drive can't get in a take's way.
        synced: project.data.book ? null : syncedFolder(project.dir),
        roomTone: !!project.data.roomTone,
        chapters,
        credits: { opening: shown.get('opening') ?? null, closing: shown.get('closing') ?? null },
        breaks: shown.get('break') ?? null,
        backing: shown.get('bed') ?? null,
        // The copyright-free pick for each music spot (#65).
        safe: Object.fromEntries(Object.entries(episodes.SAFE).map(([spot, id]) => [spot, shown.get(id) ?? null])),
        details: book?.details ?? null,
        cast: book?.cast ?? [],
        cover: book?.data.cover ?? null,
        audiobooks,
        sample: book?.sample ?? null,
        bookProblem,
        // Room tone, and a retake its take can still reach (in place, or by undo and redo), aren't listed by themselves.
        // A retake that nothing can reach any more is listed again, so no recording is ever out of sight.
        takes: project.data.takes.filter((t) => !t.removed && t.state === 'done' && t.source !== 'roomtone' && t.source !== 'guest' && !(t.source === 'retake' && reachable(t))).map((t) => ({
          filed: filed.has(t.id),
          kept: !!t.kept, againOf: t.again ? nameOf(t.again) : null, swapFor: swapFor(t), group: takes.groupOf(t),
          id: t.id, name: t.name, created: t.created, source: t.source, sampleRate: t.sampleRate, channels: t.channels,
          seconds: t.frames / t.sampleRate, interrupted: !!t.interrupted, stopped: t.stopped?.message ?? null, late: t.late || 0,
        })),
        // Deleted ones, the last deleted first. Their files are still in the project.
        removed: project.data.takes.filter((t) => t.removed).sort((a, b) => b.removed.at.localeCompare(a.removed.at))
          .map((t) => ({ id: t.id, name: t.name, created: t.created, seconds: t.frames / t.sampleRate, ...(t.removed.guest ? { guestOf: t.parent } : {}) })),
      },
    };
  }

  function closePlaying() {
    if (!playing) return;
    playing.reader.close();
    playing = null;
  }

  // The two sides of the Compare tab: what each is reading. Only ever read.
  const compared = {};
  const asked = { a: 0, b: 0 };
  function compareShut(slot) {
    asked[slot]++;
    for (const r of compared[slot]?.sources.values() ?? []) r.close();
    delete compared[slot];
  }

  function closeProject() {
    stopListening();
    closePlaying();
    compareShut('a');
    compareShut('b');
    held = null;
    gains.clear();
    for (const done of finishedPeaks.values()) done.cache.close();
    finishedPeaks.clear();
    if (project) sent = null;
    project = null;
    unlocked = null;
  }

  // A document a linked app sent for the teleprompter. It is held here and never written down: the sender has it.
  let sent = null;
  const NOT_LOCAL = 'Send a text or Markdown file that’s on this computer';

  // ---- A book file, unlocked (v1.8): the password and the words are held here, in memory, and nowhere else ----

  const NO_READER = 'RT Markdown Reader can’t open these words';
  const reader = () => installedApps().find((a) => a.id === 'rt-markdown-reader');
  const readable = (kept) => (kept?.from && /\.(md|txt)$/i.test(kept.from) && disk.exists(kept.from) ? kept.from : null);

  let unlocked = null;          // { dir, source, password, until, stamp, words }

  /** A file from the book folder, whole: never one still changing, and never a cloud placeholder. */
  async function settled(file) {
    const got = await readSettled(file);
    if (got.state === 'ready') return got.data;
    throw new Error(got.state === 'missing' ? 'The book file isn’t there any more' : 'The book file is still syncing. Try again in a moment.');
  }

  const stampOf = (file) => { try { const s = fs.statSync(file); return `${s.size}:${s.mtimeMs}`; } catch { return null; } };

  /** The book's words if it's unlocked for this project and still in time, read again when the file has changed. */
  async function unlockedWords(source) {
    if (!unlocked || unlocked.dir !== project?.dir || unlocked.source !== source) return null;
    if (unlocked.until !== null && Date.now() >= unlocked.until) { unlocked = null; return null; }
    const stamp = stampOf(source);
    if (stamp && stamp !== unlocked.stamp) {
      const held = unlocked;
      try {
        const words = await bookwords.open(await settled(source), held.password);
        Object.assign(held, { words, stamp });
      } catch (err) { console.error(err.message); }     // the words in hand are kept until the new file can be read
    }
    return unlocked?.words ?? null;
  }

  const sameName = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  /** The book's chapters that the project doesn't have yet. */
  function newChapters(words) {
    let have;
    try { have = new Set(Book.load(disk, project).chapters.map((c) => sameName(c.name))); } catch { return []; }
    return words.chapters.filter((name) => !have.has(sameName(name)));
  }

  /** Make the project in hand the open one, and put it first among the recent ones. */
  function adopt(next) {
    closeProject();
    project = next;
    // From here, what's in its files is remembered, so that a change made outside the app isn't written over unseen.
    disk.guard(next.dir);
    // Anything recorded here that didn't reach the book folder last time goes in now.
    if (next.scratch) next.bringIn().catch((err) => console.error(err.message));
    try { disk.readFile(path.join(next.dir, 'project.json')); } catch (err) { console.error(err.message); }
    try { recent.add({ dir: next.dir, name: next.data.name }); } catch (err) { console.error(err.message); }
    let typed = {};
    try { typed = putBack(next.dir); } catch (err) { console.error(err.message); }
    return { ...state(), ...typed, recovered: (next.recovered || []).map((t) => ({ name: t.name, seconds: t.frames / t.sampleRate })) };
  }

  /**
   * Words typed and never saved because the app was ended (signing out of Linux): back where they were typed, or, when the
   * project's files have changed since, into a text file beside them, so that nothing is written over.
   */
  function putBack(dir) {
    const left = drafts?.left(dir);
    if (!left) return {};
    if (left.same) {
      calls.fields({ dir, ...left.changes });
      return { typedBack: true };
    }
    const name = `typed before closing ${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-')}.txt`;
    disk.writeFileAtomic(path.join(dir, name), asText(left.changes));
    drafts.keep(dir, null);
    return { typedAside: name };
  }

  /** A new project is for a recording, an audiobook or a podcast (a show). Nothing is asked for a purpose a person can't choose. */
  async function switchProject(kind, purpose = null) {
    idle();
    if (kind === 'new' && purpose !== null && !PURPOSES.includes(purpose)) throw new Error('No such kind of project');
    if (kind === 'new' && purpose === 'podcast') return showNew();
    const dir = await choose(kind);
    if (!dir) return null;
    if (kind === 'open' && disk.exists(path.join(dir, MARKER_NAME))) return openBook(dir);
    return adopt(kind === 'new' ? Project.create(disk, dir, { purpose }) : Project.open(disk, dir));
  }

  /** A book folder (v1.8): this app's project is its audio/ folder, made the first time, and nothing is written outside it. */
  async function openBook(dir) {
    const found = await bookFolder.findBookFolder(dir);
    if (!found.ok) {
      if (found.reason === 'too_new') throw new Error('Update this app to open this book folder');
      throw new Error(['syncing', 'changing'].includes(found.reason) ? 'The book folder is still syncing. Try again in a moment.' : 'That book folder can’t be read');
    }
    const audio = found.folders.audio.name;
    await ensureFolder(found.dir, audio);          // refuses a link that leads out of the book folder
    const home = path.join(found.dir, audio);
    const file = path.join(home, 'project.json');
    let next;
    if (disk.exists(file)) {
      await settled(file);
      next = Project.open(disk, home);
      if (!next.data.book) { next.data.book = { id: found.marker.bookId }; next.save(); disk.mkdir(next.exportsDir); }
    } else {
      next = Project.createInBook(disk, home, { name: found.marker.title, bookId: found.marker.bookId });
    }
    idle();
    const result = adopt(next);
    // The words come from the book file, when there is one and the project has none yet.
    const sealed = path.join(found.dir, found.folders.story.name, 'book.rtbook');
    if (!script.load(disk, next) && disk.exists(sealed)) script.save(disk, next, { title: found.marker.title, blocks: [], source: sealed });
    return result;
  }

  /** A new show: a project that new episodes are made from. */
  async function showNew() {
    idle();
    const dir = await choose('newShow');
    if (!dir) return null;
    idle();
    const next = Project.create(disk, dir, { name: path.basename(dir).replace(/\.rtshow$/i, '') });
    try { shows.makeShow(disk, next); } catch (err) { disk.removeFolder(dir); throw err; }
    return adopt(next);
  }

  // ---- Transcripts (v1.11) ----

  const needSpeech = () => { if (!speech) throw new Error('Transcripts aren’t available here'); return speech; };

  /** The models there are, and the one chosen: the first is used when the choice isn't among them. */
  function speechState() {
    const models = needSpeech().model.status();
    return { models, chosen: (models.find((m) => m.id === speechChoice.get()) ?? models[0]).id };
  }

  /** Stop the transcript being made. What has been written so far stays. */
  function stopListening() {
    if (!listening) return;
    listening.stopped = true;
    speech.stop();
  }

  const listeningNow = () => (listening ? { id: listening.id, fraction: listening.frames ? listening.reached / listening.frames : 0 } : null);
  const sayListening = (more) => send('rt:transcript', more);

  // ---- Who said what ----

  /** The recordings these segments use that are a take of this project's. */
  const sourcesOf = (p, segments) => [...new Set(segments.map((s) => s.src))].sort().map((src) => p.data.takes.find((t) => t.id === src)).filter(Boolean);

  /** Who is on them and where, as text: a change means the names in a transcript may no longer be right. */
  const onThem = (p, segments) => JSON.stringify(sourcesOf(p, segments).flatMap((take) => guests.heard(p, take).map((g) => [take.id, g.take, g.at, g.rate ?? 1])));

  async function measureSpeakers(p, segments) {
    const measured = new Map();
    for (const take of sourcesOf(p, segments)) {
      const tracks = guests.tracks(disk, p, take);
      if (!tracks.length) continue;
      try {
        measured.set(take.id, await speakers.measure(tracks, tracks[0].reader.frames, tracks[0].reader.sampleRate));
      } finally {
        for (const track of tracks) track.reader.close();
      }
    }
    return measured;
  }

  /** A speaker's name: a guest's own, or the one given for yourself ('' until there is one). */
  function speakerName(p, id) {
    const guest = p.data.takes.flatMap((t) => t.guests ?? []).find((g) => g.take === id);
    if (guest) return guest.name;
    const take = p.data.takes.find((t) => t.id === id);
    return (take?.source === 'guest' ? take.name : p.data.speaker) || '';
  }

  /** The open recording's transcript as it now stands, and what is being listened to. */
  function transcriptInfo(id) {
    const p = current(id);
    const data = transcripts.load(disk, needProject().dir, id);
    const rate = p.reader.sampleRate;
    const project = needProject();
    const lines = data && transcripts.view(data, p.reader.state.segments, rate).map((l) => (l.who ? { ...l, name: speakerName(project, l.who) } : l));
    // Who can have said a line: those in the transcript, and anyone else on the open recording.
    const named = lines?.some((l) => l.who) ? new Set([...lines.map((l) => l.who), id, ...guests.heard(project, takeOf(id)).map((g) => g.take)].filter(Boolean)) : [];
    return {
      job: listeningNow(),
      transcript: data && {
        lines,
        speakers: [...named].map((who) => ({ id: who, name: speakerName(project, who) })),
        myName: project.data.speaker ?? '',
        done: data.done, upTo: data.upTo / rate, lang: data.lang, model: data.model, fixed: !!data.fixed,
        changed: data.sig !== transcripts.signature(p.reader.state.segments) || (data.guests !== undefined && data.guests !== onThem(project, p.reader.state.segments)),
      },
    };
  }

  /**
   * Write out what is said in a recording, as it now stands with its edits. A stopped one carries on where it was,
   * unless the recording has been edited since or `again` asks to start over. A finished transcript is only replaced
   * once the new one is finished.
   */
  function startListening(id, { lang = '', again = false } = {}) {
    idle();
    const p = needProject();
    const { model, hear } = needSpeech();
    if (listening) throw new Error('A transcript is already being made');
    if (!/^[a-z]{0,3}$/.test(lang)) throw new Error('Not a language');
    const chosen = speechState().chosen;
    const folder = model.ready(chosen);
    const opened = editedFor(id);
    let data;
    let replacing;
    try {
      const old = transcripts.load(disk, p.dir, id);
      const sig = transcripts.signature(opened.reader.state.segments);
      const on = onThem(p, opened.reader.state.segments);
      const carryOn = !again && old && !old.done && old.sig === sig && (old.guests ?? on) === on && (!lang || lang === old.lang) && old.model === chosen;
      data = carryOn ? old : { model: chosen, sig, guests: on, lang, upTo: 0, done: false, lines: [] };
      replacing = !carryOn && !!old?.done;
    } catch (err) {
      opened.reader.close();
      throw err;
    }
    const job = { id, model: chosen, stopped: false, reached: data.upTo, frames: opened.reader.frames };
    listening = job;
    const release = keepAwake();
    let measured = new Map();
    job.finished = measureSpeakers(p, opened.reader.state.segments).then((found) => { measured = found; }).then(() => transcripts.listen({
      reader: opened.reader,
      segments: opened.reader.state.segments,
      from: data.upTo,
      lang: data.lang,
      hear: (samples, language) => hear(folder, samples, language),
      stopped: () => job.stopped || project !== p,
      onPart: (lines, upTo, language) => {
        data.lines.push(...lines.flatMap((l) => speakers.split(l, measured)));
        Object.assign(data, { upTo, lang: language, done: upTo >= opened.reader.frames });
        job.reached = upTo;
        if (!replacing || data.done) transcripts.save(disk, p.dir, id, data);
        sayListening({ id, state: 'working' });
      },
    }))
      .then(() => ({ state: job.stopped ? 'stopped' : 'done' }), (err) => (job.stopped ? { state: 'stopped' } : { state: 'failed', error: err.message }))
      .then((ended) => {
        opened.reader.close();
        release();
        speech.stop();
        if (listening === job) listening = null;
        sayListening({ id, ...ended });
      });
    return transcriptInfo(id);
  }

  /** Put a new recording in a chapter. If that can't be saved, it stays in the list of takes. */
  function intoChapter(chapter, take) {
    try { Book.load(disk, project).addTake(chapter, take); } catch (err) { console.error(err.message); }
  }

  /**
   * What names the files of a recording made chapter by chapter: the chapter it's read into, or the one holding the take
   * it's a retake of. null when the project records as a show does, or there's no chapter, so the date and time name it.
   */
  function chapterLabel(chapter, retakeOf) {
    try {
      let kind = null;
      try { kind = shows.markOf(disk, project).kind; } catch { /* a marker that can't be read doesn't stop a take */ }
      if (recordStyle(project, kind) !== 'chapter') return null;
      const book = Book.load(disk, project);
      const section = retakeOf ? book.find(retakeOf)?.chapter : chapter ? book.section(chapter) : null;
      if (!section) return null;
      if (section.credits) return section.id === 'opening' ? 'Opening credits' : 'Closing credits';
      return fileLabel(section.name, `Chapter ${book.chapters.findIndex((c) => c.id === section.id) + 1}`);
    } catch { return null; }              // a chapter list that can't be read never stops a recording
  }

  /** The take a clip is made from. A take in no chapter is its own clip. */
  const takeOf = (id) => Book.load(disk, needProject()).takeOf(id);

  function finishRecording(why = null) {
    if (!recording) return null;
    const { session, release, chapter, hush } = recording;
    recording = null;
    check = null;
    try {
      const done = session.finish(why);
      if (done.peaks) finishedPeaks.set(done.take.id, { peaks: done.peaks, cache: done.cache });
      const seconds = done.frames / done.take.sampleRate;
      if (chapter && done.frames && done.take.source === 'recorded') intoChapter(chapter, done.take.id);
      if (done.frames && done.take.source === 'recorded') applyShowRecipe(done.take);
      const roomHeard = !!hush && hush.peakDb >= SPEECH_DB;
      if (done.take.source === 'roomtone' && seconds >= 1 && !roomHeard) {
        project.data.roomTone = done.take.id;
        try { project.save(); } catch { /* chosen until the project is closed */ }
      }
      return { takeId: done.frames ? done.take.id : null, frames: done.frames, seconds, stopped: done.stopped, saved: done.saved, roomHeard, ...state() };
    } finally {
      release();
    }
  }

  /** A take with its edits, ready to read. The take's own files are only ever read. */
  /** Has this episode changed since it was last exported? */
  function changedSinceExport(p, book, { kind, data }) {
    if (kind !== 'episode' || !data.exported || !book) return false;
    try { return episodes.signature(disk, p, book, data) !== data.exported; } catch { return true; }
  }

  function editedFor(id) {
    const p = needProject();
    const take = takeOf(id);
    const list = EditList.load(disk, p, take, id);
    const sources = new Map();
    try {
      for (const source of list.sources()) sources.set(source, guests.sourceReader(disk, p, p.take(source)));
      const frames = new Map([...sources].map(([source, r]) => [source, r.frames]));
      return { list, sources, frames, takeId: take.id, reader: new EditedReader({ state: list.state(frames), source: take.id, sources }) };
    } catch (err) {
      for (const r of sources.values()) r.close();
      throw err;
    }
  }

  async function peaksFor(source, reader) {
    const take = project.take(source);
    const stamp = guests.stamp(project, take);
    let built = finishedPeaks.get(source);
    // With a guest on it the waveform is of the two together, and is drawn again when they change.
    if (built && (built.stamp ?? '') !== stamp) { built.cache.close(); finishedPeaks.delete(source); built = null; }
    if (!built) {
      built = await buildPeaks(disk, reader, path.join(project.cacheDir, `${take.base}${stamp ? '-together' : ''}.peaks`));
      built.stamp = stamp;
      finishedPeaks.set(source, built);
    }
    return built.peaks;
  }

  /** Bring another take in as a source of the open one's edits: a retake, or the room tone. */
  async function addSource(source, mismatch) {
    if (playing.sources.has(source)) return;
    const take = project.take(source);
    if (take.sampleRate !== playing.reader.sampleRate || take.channels !== playing.reader.channels) throw new Error(mismatch);
    const reader = guests.sourceReader(disk, project, take);
    try {
      playing.peaks.set(source, await peaksFor(source, reader));
    } catch (err) {
      reader.close();
      throw err;
    }
    playing.sources.set(source, reader);
    playing.frames.set(source, reader.frames);
  }

  /** The step that makes the take use the project's room tone, if there is some and it isn't already. */
  async function roomOps() {
    const room = project.data.roomTone;
    if (!room || playing.reader.state.room === room) return [];
    await addSource(room, 'The room tone was recorded with a different sample rate or channels from this take');
    return [{ type: 'room', src: room }];
  }

  /** The mistakes marked in any recording the take uses, at their places in the take as it now stands. */
  function marksNow() {
    const out = [];
    for (const source of playing.sources.keys()) {
      (project.take(source).marks ?? []).forEach((m, index) => out.push({ src: source, index, done: !!m.done, at: toTimeline(playing.reader.state.segments, source, m.frame) }));
    }
    return out.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
  }

  /** The change of level that brings this edited take to the loudness its effects ask for. */
  async function loudnessGain(reader) {
    const effects = reader.state.effects;
    if (!effects?.loudness) return { gainDb: 0 };
    const together = project.data.takes.map((take) => guests.stamp(project, take)).join('');
    const key = JSON.stringify([reader.state.segments, reader.state.fadeMs, reader.state.room, effects, together]);
    if (!gains.has(key)) gains.set(key, await solveGain(reader, effects, { onProgress: (f) => send('rt:progress', f) }));
    return gains.get(key);
  }

  /** Who is on the recording that's open, for the window. */
  function guestList() {
    const take = project.take(playing.takeId);
    return (take.guests ?? []).map((g) => ({
      id: g.take, name: g.name, seconds: g.at / take.sampleRate, gainDb: g.gainDb, mute: g.mute,
      noise: g.clean?.noise !== undefined, hum: g.clean?.hum ?? 0, even: !!g.clean?.even,
    }));
  }

  /** Listen to your recording and a guest's, each by itself, as they were recorded. */
  async function withGuest(p, take, guestId, work) {
    const open = project;
    if (!take.guests?.some((g) => g.take === guestId)) throw new Error('No such guest');
    const mine = new TakeReader(disk, project.partPaths(take));
    let theirs = null;
    let result;
    try {
      theirs = new TakeReader(disk, project.partPaths(project.take(guestId)));
      result = await work(mine, theirs);
    } finally {
      mine.close();
      theirs?.close();
    }
    // It takes a while, and the recording may have been closed or changed for another meanwhile.
    if (playing !== p || project !== open) throw new Error('No such take');
    return result;
  }

  /** A guest changed: what's open is read again, with the waveform drawn again. */
  async function reopen(id) {
    closePlaying();
    return calls.takeOpen(id);
  }

  /** What the window needs to know about the open take as it now stands. */
  function takeInfo() {
    const { id, reader, list, frames } = playing;
    return {
      effects: reader.state.effects ?? {}, loudnessMissed: !!playing.missed,
      guests: guestList(), id, takeId: playing.takeId, frames: reader.frames, sampleRate: reader.sampleRate, channels: reader.channels, recordedFrames: frames.get(playing.takeId),
      starts: Book.load(disk, project).startsIn(reader.state),
      undo: list.undoable, redo: list.history.length - list.applied, fadeMs: reader.state.fadeMs,
      cuts: cuts(reader.state.segments).map((c) => c.at), held: held?.take === id, marks: marksNow(), room: !!reader.state.room,
      retakes: Object.entries(reader.state.retakes ?? {}).map(([retake, r]) => ({ id: retake, using: r.using, at: retakeRun(reader.state.segments, retake)?.at }))
        .filter((r) => r.at !== undefined).sort((a, b) => a.at - b.at),
    };
  }

  const current = (id) => {
    if (playing?.id !== id) throw new Error('No such take');
    return playing;
  };

  /** Read the new state of the edit list, after a change to it. */
  async function changed() {
    const p = playing;
    p.reader.use(p.list.state(p.frames));
    const { gainDb, missed } = await loudnessGain(p.reader);
    if (playing !== p) throw new Error('No such take');
    p.missed = missed;
    p.processed.use(p.reader.state.effects, gainDb);
    return takeInfo();
  }

  function newExport() {
    const e = exporting;
    e.out?.abort();
    e.out = new OutputFile(disk, e.file);
    e.stream = exportStream(e.reader, { sampleRate: e.sampleRate, gain: e.gain });
    e.measured = new LevelTotal();
  }

  /** The book's cover, or null. A cover that's gone or damaged is left out, and says so when it's chosen again. */
  function coverOf(book) {
    const file = book.data.cover?.file;
    if (!file || !['cover.png', 'cover.jpg'].includes(file)) return null;
    try { return readCover(disk.readFile(path.join(project.dir, file))); } catch { return null; }
  }

  function endAudiobook() {
    if (!audiobook) return;
    audiobook.reader?.close();
    audiobook.out?.abort();
    audiobook = null;
  }

  /** Check what a finished file is asked to be. Returns its sample rate. */
  function checkFormat({ format, bits, kbps }, rate) {
    if (!['wav', 'flac', 'mp3'].includes(format)) throw new Error('Unknown format');
    if (format === 'mp3' && (!MP3_RATES.includes(rate) || !MP3_KBPS.includes(kbps))) throw new Error('MP3 needs 32, 44.1 or 48 kHz. Choose one of those sample rates.');
    if (format === 'flac' && ![16, 24].includes(bits)) throw new Error('A FLAC file here is 16 or 24 bits');
    return rate;
  }

  /** Begin one finished file from a reader. A WAV is written here; the others are encoded in the window. */
  async function startFile(reader, file, { format, rate, bits }, tags, after = null) {
    if (format === 'wav') {
      exporting = { reader };
      try {
        const cover = coverOf(Book.load(disk, project));
        const report = await exportWav(disk, reader, file, { sampleRate: rate, bits, onProgress: (f) => send('rt:progress', f) });
        tagFile(disk, file, 'wav', tags, cover);
        after?.();
        return { done: true, file, ...report };
      } finally {
        endExport();
      }
    }
    exporting = { reader, file, format, tags, after, sampleRate: rate, gain: 1, original: null, out: null };
    try { newExport(); } catch (err) { endExport(); throw err; }
    return { done: false, file, sampleRate: rate, channels: reader.channels, frames: exporting.stream.frames };
  }

  function endExport() {
    if (!exporting) return;
    exporting.out?.abort();
    exporting.reader.close();
    exporting = null;
  }

  /** An episode's recipe goes on each recording of its own. What can't take it, such as noise reduction without room tone, is left as it was. */
  function applyShowRecipe(take) {
    try {
      const { kind, data } = shows.markOf(disk, project);
      if (kind === 'episode' && data.recipe) recipes.applyToTake(disk, project, take, recipes.find(disk, project, data.recipe));
    } catch (err) { console.error(err.message); }
  }

  function nameCredit(take, which) {
    const usual = { opening: 'Intro', closing: 'Outro', break: 'Break', bed: 'Background' };
    const spot = Object.keys(episodes.SAFE).find((id) => episodes.SAFE[id] === which);
    const label = spot ? `${usual[spot]} copyright-free` : usual[which];
    let name = label;
    for (let n = 2; project.data.takes.some((t) => t !== take && t.name === name); n++) name = `${label} (${n})`;
    take.name = name;
    try { project.save(); } catch { /* the name is only for the list */ }
  }

  /** The show notes and chapter times for the open episode, as they will be in the finished file. */
  function notesFor(words, heard = null) {
    const p = needProject();
    const { kind, data } = shows.kindOf(disk, p.dir);
    if (kind !== 'episode') throw new Error('Only an episode has show notes');
    const book = heard ?? Book.load(disk, p);
    const { times, total } = episodes.timeline(book, { opening: String(words.intro), closing: String(words.outro) }, data.music, data.lengths, data.bed);
    return { text: episodes.showNotes({ title: book.details.title, show: data.show, notes: data.notes, times, total, heading: String(words.chapters) }), times: episodes.chapterTimes(times, total), total };
  }

  /** Keep, delete, put back or use a recording, and give back the project as it then is. */
  function onTakes(work) {
    idle();
    const p = needProject();
    work(p, Book.load(disk, p));
    return state();
  }

  /** A take as it came from the microphone: none of its edits or effects. */
  function recordedFor(id) {
    const p = needProject();
    const take = takeOf(id);
    const reader = guests.sourceReader(disk, p, take);
    const sources = new Map([[take.id, reader]]);
    const list = new EditList({ disk, file: EditList.fileFor(p, take), source: take.id, history: [], applied: 0 });
    return { sources, reader: new EditedReader({ state: list.state(new Map([[take.id, reader.frames]])), source: take.id, sources }) };
  }

  const calls = {
    state,
    transcriptStatus: () => ({ ...speechState(), job: listeningNow() }),
    /** Use this model from now on. Nothing is downloaded by choosing it. */
    transcriptModelChoose(id) {
      if (speechState().models.some((m) => m.id === id)) speechChoice.set(id);
      return speechState();
    },
    async transcriptModelGet() {
      const { chosen } = speechState();
      await speech.model.install(chosen, fetchFile, (done, total) => sayListening({ download: done, total }));
      return speechState();
    },
    transcriptModelRemove() {
      const { chosen } = speechState();
      if (listening?.model === chosen) stopListening();
      speech.model.uninstall(chosen);
      return speechState();
    },
    transcriptGet: (id) => transcriptInfo(id),
    transcriptStart: (id, options) => startListening(id, options),
    transcriptStop: () => stopListening(),
    /** Say that somebody else said a line. */
    transcriptWho(id, line, who) {
      idle();
      if (listening?.id === id) throw new Error('Stop the transcript, or let it finish, before correcting it');
      current(id);
      const dir = needProject().dir;
      const data = transcripts.load(disk, dir, id);
      const known = transcriptInfo(id).transcript?.speakers.some((s) => s.id === who);
      if (!known || !data.lines[line]) throw new Error('That line has changed. Press it again.');
      data.lines[line].who = who;
      data.fixed = true;
      transcripts.save(disk, dir, id, data);
      return transcriptInfo(id);
    },
    /** The name you go by in the project's transcripts. */
    transcriptName(id, name) {
      idle();
      const p = needProject();
      const clean = String(name).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60);
      if (clean) p.data.speaker = clean;
      else delete p.data.speaker;
      p.save();
      return transcriptInfo(id);
    },
    /** Put right one line of a transcript. */
    transcriptFix(id, line, was, text) {
      idle();
      // What is being written out is saved over the file part by part.
      if (listening?.id === id) throw new Error('Stop the transcript, or let it finish, before correcting it');
      const p = current(id);
      const dir = needProject().dir;
      const data = transcripts.load(disk, dir, id);
      if (!data || !Number.isInteger(line)) throw new Error('That line has changed. Press it again.');
      transcripts.correct(data, p.reader.state.segments, line, was, text);
      transcripts.save(disk, dir, id, data);
      return transcriptInfo(id);
    },
    /** Whether the engine that runs the model starts on this computer. It needs no model. */
    transcriptEngine: () => needSpeech().check(),
    /** The transcript as a file another program can read: plain text, SRT or WebVTT. */
    async transcriptSave(id, format, me = '') {
      const p = needProject();
      if (!Object.hasOwn(transcripts.FORMATS, format)) throw new Error('Not a kind of transcript file');
      const { transcript } = transcriptInfo(id);
      if (!transcript?.lines.length) throw new Error('There is no transcript to save yet');
      const take = takeOf(id);
      const file = await choose('export', { name: `${p.data.name} - ${take.name}`, extensions: [format], folder: p.exportsDir });
      if (!file) return null;
      // You go by the screen's own word for it until you give a name.
      disk.writeFileAtomic(file, transcripts.FORMATS[format](transcript.lines.map((l) => (l.who ? { ...l, name: l.name || String(me).slice(0, 60) } : l))));
      return { file };
    },
    takeKeep: ({ id, kept }) => onTakes((p, book) => takes.keep(p, book, id, !!kept)),
    takeRemove: ({ id }) => onTakes((p, book) => {
      const take = takes.remove(p, book, id);
      compareShut('a');
      compareShut('b');
      if (playing?.takeId === take.id) closePlaying();
    }),
    takeRestore: ({ id }) => onTakes((p, book) => takes.restore(p, book, id)),
    takeUse: ({ id }) => onTakes((p, book) => {
      takes.use(p, book, id);
      closePlaying();
    }),
    /** Keep this reading and delete the other readings of the same words. */
    takePick: ({ id }) => onTakes((p, book) => {
      closePlaying();
      compareShut('a');
      compareShut('b');
      takes.pick(p, book, id);
    }),
    /** Each of these takes as a WAV file of its own, with its edits and effects, in a folder the person chooses. */
    async takesExport({ ids }) {
      idle();
      const p = needProject();
      const folder = await choose('folder', { folder: p.exportsDir, title: 'Where to save the takes' });
      if (!folder) return null;
      idle();
      let count = 0;
      for (const id of ids) {
        const { name } = takeOf(id);
        let file = path.join(folder, `${safeName(name)}.wav`);
        for (let n = 2; disk.exists(file); n++) file = path.join(folder, `${safeName(name)} (${n}).wav`);
        checkDestination(p, file);
        const opened = editedFor(id);
        const { gainDb } = await loudnessGain(opened.reader);
        const reader = new ProcessedReader(opened.reader, opened.reader.state.effects, gainDb);
        exporting = { reader };
        try { await exportWav(disk, reader, file, { sampleRate: reader.sampleRate, bits: 24, onProgress: (f) => send('rt:progress', f) }); } finally { endExport(); }
        count++;
      }
      return { folder, count };
    },
    newProject: ({ purpose } = {}) => switchProject('new', purpose ?? null),
    /** The projects opened last, newest first, and whether each is still there. */
    recentList: () => recent.list().map((r) => ({ ...r, exists: disk.exists(path.join(r.dir, 'project.json')) })),
    /** Take one off the list. Nothing on disk is touched: it only stops being offered. */
    forgetRecent({ dir }) {
      recent.remove(dir);
      return calls.recentList();
    },
    /** One of those, and only one of those. */
    async openRecent({ dir }) {
      idle();
      if (!recent.list().some((r) => r.dir === dir)) throw new Error('That project isn’t one of the recent ones');
      return adopt(Project.open(disk, dir));
    },
    /** The tutorial's practice book. `keep` carries on with the one that's there, as when the tutorial is resumed. */
    practice({ keep = false } = {}) {
      idle();
      const open = project?.dir === practiceDir;
      if (open) closeProject();                // its folder is about to be made new
      const next = (keep && practiceBook.open(disk, practiceDir)) || practiceBook.build(disk, practiceDir);
      if (!open) closeProject();
      project = next;
      return state();
    },
    openProject: () => switchProject('open'),
    closeProject: () => {
      idle();
      closeProject();
      return state();
    },
    /** Smart noise removal: whether it's here, fetched from its one address after the window has said what it is, and taken off again. */
    smartStatus: () => smart.status(),
    async smartGet() {
      idle();
      return smart.install(fetchFile);
    },
    smartRemove() {
      idle();
      gains.clear();
      return smart.uninstall();
    },
    /** A new show: a project that new episodes are made from. */
    showNew,
    /** A new episode: choose a show, then a name for the episode, which is a new project with the show's things in it. */
    async episodeNew() {
      idle();
      const from = await choose('show');
      if (!from) return null;
      idle();
      const dir = await choose('newEpisode');
      if (!dir) return null;
      idle();
      return adopt(await shows.newEpisode(disk, from, dir));
    },
    /** How recordings are filed from now on. Files already made keep their names. */
    recordStyleSet({ style }) {
      const p = needProject();
      if (!RECORD_STYLES.includes(style)) throw new Error('No such way of recording');
      p.data.recordStyle = style;
      p.save();
      return state();
    },
    /** The recipe a show gives its episodes: one of its own, or none. */
    showSet({ recipe }) {
      idle();
      const p = needProject();
      if (recipe) recipes.find(disk, p, recipe);
      shows.setRecipe(disk, p, recipe || null);
      return state();
    },
    /** The intro and outro music under the voice: for a show, which its new episodes start with, or for one episode. */
    musicSet(raw) {
      idle();
      shows.setMusic(disk, needProject(), music.checked(raw));
      return state();
    },
    /** How the background music plays: how far under the voice, and whether it fills the places segments meet. */
    bedSet(raw) {
      idle();
      shows.setBed(disk, needProject(), bed.checked(raw));
      return state();
    },
    /** The sounds to choose from: the app's own, and those saved (#64). */
    soundsList: () => library.list(),
    async soundAdd() {
      const file = await choose('import', { extensions: AUDIO });
      if (!file) return null;
      const id = await library.add(file);
      return { id, sounds: library.list() };
    },
    async soundRemove(id) {
      await library.remove(id);
      return library.list();
    },
    /** A sound's file, to listen to before choosing it. */
    soundRead(id) {
      const found = library.find(id);
      return new Uint8Array(found.bytes ?? disk.readFile(found.from));
    },
    /** How much of the intro, outro and breaks plays. Only those named are changed. */
    lengthsSet(raw) {
      idle();
      shows.setLengths(disk, needProject(), raw);
      return state();
    },
    /**
     * What was typed and not yet saved (v1.6.2): only what changed. Unlike the other changes it may come while recording
     * or exporting, since it touches no sound and nothing those are reading.
     */
    fields({ dir, details, chapter, notes } = {}) {
      const p = needProject();
      if (dir !== p.dir) throw new Error('That project isn’t open any more');
      if (details) Book.load(disk, p).setDetails(details);
      if (chapter) Book.load(disk, p).rename(chapter.id, chapter.name);
      if (typeof notes === 'string') shows.setNotes(disk, p, notes);
      drafts?.keep(p.dir, null);
      return state();
    },
    /** Work on the open project as a plain recording, an audiobook or a podcast (v1.7). Nothing in it is removed. */
    workAs({ purpose } = {}) {
      idle();
      if (!PURPOSES.includes(purpose)) throw new Error('No such kind of project');
      const p = needProject();
      if (purpose === 'podcast') shows.makeEpisode(disk, p);
      p.data.purpose = purpose;
      p.save();
      return state();
    },
    /** The window's copy of what's typed and not yet saved, at every key. */
    draft({ dir, ...changes } = {}) {
      if (project && dir === project.dir) drafts?.keep(dir, Object.keys(changes).length ? changes : null);
    },
    /** At start: the project that was left with words typed and unsaved, opened with them. Null when there's none. */
    recovery() {
      const dir = !project && drafts?.newest();
      if (!dir) return null;
      try { return adopt(Project.open(disk, dir)); } catch (err) { console.error(err.message); return null; }
    },
    /** The window has said these. */
    outsideSeen(copies) {
      for (let i = outside.length - 1; i >= 0; i--) if (copies.includes(outside[i].copy)) outside.splice(i, 1);
    },
    episodeNotes(text) {
      idle();
      shows.setNotes(disk, needProject(), String(text));
      return state();
    },
    /** The show notes as they'd be saved, and the chapter times alone. `words` are the app's own words in the person's language. */
    episodeNotesText: (words) => notesFor(words),

    /** A piece of sound heard while not recording: for the meter and the check before a take. */
    monitor(samples, sound) {
      checkSound(sound);
      const key = `${sound.sampleRate}/${sound.channels}/${sound.device}`;
      if (check?.key !== key) check = { key, input: new InputCheck(sound.sampleRate) };
      const piece = measure(floats(samples, sound.channels), sound.channels);
      return { ...piece, verdict: check.input.add(piece) };
    },

    recStart({ sampleRate, channels, device, retakeOf = null, room = false, quietRoom = false, chapter = null, again = null }) {
      idle();
      checkSound({ sampleRate, channels });
      const p = needProject();
      stopListening();
      if (retakeOf) {
        const parent = takeOf(retakeOf);
        if (parent.sampleRate !== sampleRate || parent.channels !== channels) throw new Error('Record a retake with the same sample rate and channels as the take');
      }
      // Recorded again: a second take beside the first, named for its chapter and not put in it.
      const first = again ? takeOf(again) : null;
      const section = first ? Book.load(disk, p).find(again)?.chapter.id ?? null : null;
      const source = room ? 'roomtone' : retakeOf ? 'retake' : 'recorded';
      const label = room ? null : chapterLabel(first ? section : chapter, retakeOf);
      const s = new RecordSession({ project: p, sampleRate, channels, device: String(device || '').slice(0, 200), source, parent: retakeOf, label });
      if (first) {
        s.take.again = takes.groupOf(first);
        try { p.save(); } catch { /* saved again when the take ends */ }
      }
      // Room tone heard on the way into a take is only kept if the room really was quiet.
      recording = { session: s, release: keepAwake(), chunks: 0, chapter: retakeOf || room || first ? null : chapter, hush: room && quietRoom ? { peakDb: -Infinity } : null };
      return { name: s.take.name, id: s.take.id };
    },
    recMark: () => (recording ? recording.session.mark() : 0),
    recStop(why) {
      const p = project;
      const done = finishRecording(why ? { reason: String(why.reason), message: String(why.message) } : null);
      return p?.scratch ? p.bringIn().then(() => done) : done;
    },

    async takeOpen(id) {
      closePlaying();
      const opened = editedFor(id);
      const peaks = new Map();
      for (const [source, reader] of opened.sources) peaks.set(source, await peaksFor(source, reader));
      const { gainDb, missed } = await loudnessGain(opened.reader);
      closePlaying();
      playing = { id, ...opened, peaks, missed, processed: new ProcessedReader(opened.reader, opened.reader.state.effects, gainDb) };
      playing.view = new EditedPeaks(playing.reader, peaks);
      return takeInfo();
    },

    /** Where a guest starts, their level or mute. `here` is a place on the timeline for them to start at. */
    async guestSet(id, guestId, { seconds, here, gainDb, mute, name, noise, hum, even } = {}) {
      idle();
      const p = current(id);
      const take = project.take(p.takeId);
      let at = seconds === undefined ? undefined : seconds * take.sampleRate;
      if (here !== undefined) {
        const place = toSource(p.reader.state.segments, Math.max(0, Math.min(p.reader.frames - 1, Math.round(here))));
        if (place.src !== take.id) throw new Error('Choose a place in this recording, not in a retake or added room tone');
        at = place.frame;
      }
      let quiet = noise === undefined ? undefined : null;
      if (noise) quiet = await withGuest(p, take, guestId, (mine, theirs) => quietest(theirs, guests.ROOM_SECONDS));
      guests.set(project, take, guestId, { at, gainDb, mute, name, noise: quiet, hum, even });
      return reopen(id);
    },

    /** Set a guest's level so they're as loud as you are while each of you talks. */
    async guestMatch(id, guestId) {
      idle();
      const p = current(id);
      const take = project.take(p.takeId);
      const levels = await withGuest(p, take, guestId, async (mine, theirs) => [await speechDb(mine), await speechDb(theirs)]);
      if (levels.some((v) => v === null)) return { matched: false, ...takeInfo() };
      guests.set(project, take, guestId, { gainDb: Math.round((levels[0] - levels[1]) * 2) / 2 });
      return { matched: true, ...(await reopen(id)) };
    },

    /** Find where a guest belongs and put them there. When that isn't clear they stay where they are. */
    async guestLineUp(id, guestId) {
      idle();
      const p = current(id);
      const take = project.take(p.takeId);
      const found = await withGuest(p, take, guestId, lineUp);
      if (!found.how) return { lined: null, ...takeInfo() };
      guests.set(project, take, guestId, { rate: found.rate, at: found.at });
      return { lined: found.how, drifted: found.rate !== 1, ...(await reopen(id)) };
    },

    async guestRemove(id, guestId) {
      idle();
      const p = current(id);
      guests.remove(project, project.take(p.takeId), guestId);
      return reopen(id);
    },

    /** One change to the open take. Cut keeps what it takes out, and paste puts it back somewhere else. */
    async takeEdit(id, request) {
      idle();
      const p = current(id);
      const { type, at, length, ms, retake } = request;
      const add = (op) => { p.list.add(op, p.frames); return changed(); };
      const batch = (ops) => (ops.length ? add({ type: 'batch', ops }) : takeInfo());
      if (type === 'swap') return add({ type, retake });
      if (type === 'effects') {
        const effects = { ...request.effects };
        if (effects.noise) {
          // Noise reduction learns from the project's room tone, unless it already learned from one.
          const src = effects.noise.src ?? project.data.roomTone;
          if (!src) throw new Error('Record room tone first');
          await addSource(src, 'The room tone was recorded with a different sample rate or channels from this take');
          effects.noise = { ...effects.noise, src };
        }
        return add({ type, effects });
      }
      if (type === 'useRoom') {
        if (!project.data.roomTone) throw new Error('Record room tone first');
        return batch(await roomOps());
      }
      if (type === 'fill') {
        if (!project.data.roomTone && !p.reader.state.room) throw new Error('Record room tone first');
        return batch([...(await roomOps()), { type: 'delete', at, length }, { type: 'gap', at, length }]);
      }
      if (type === 'pauses') {
        const changes = pauseOps(request.pauses, Math.max(1, Math.round((request.seconds * p.reader.sampleRate))));
        if (!(request.seconds >= 0.05 && request.seconds <= 60)) throw new Error('That edit doesn’t fit this take');
        return batch(changes.length ? [...(await roomOps()), ...changes] : []);
      }
      if (type === 'delete' || type === 'trim') return add({ type, at, length });
      if (type === 'cut') {
        const segments = slice(p.reader.state.segments, at, at + length);
        await add({ type: 'delete', at, length });
        held = { take: id, segments };
        return takeInfo();
      }
      if (type === 'paste') {
        if (held?.take !== id) throw new Error('Cut some audio first');
        const info = await add({ type: 'insert', at, segments: held.segments });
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
    /** Put a recorded retake in place of a stretch of the open take. */
    async takeRetake(id, retake, at, length) {
      idle();
      const p = current(id);
      const take = project.take(retake);
      if (take.parent !== id) throw new Error('That edit doesn’t fit this take');
      await addSource(retake, 'Record a retake with the same sample rate and channels as the take');
      p.list.add({ type: 'replace', at, length, segments: [{ src: retake, from: 0, to: p.frames.get(retake) }], retake }, p.frames);
      return { ...(await changed()), end: at + p.frames.get(retake), ...state() };
    },
    takeSentence: (id, position) => sentenceStart(current(id).reader, position),
    takePauses(id, { seconds, belowDb = QUIET_DB }) {
      if (!(seconds >= 0.1 && seconds <= 60 && belowDb >= -90 && belowDb <= -10)) throw new Error('That edit doesn’t fit this take');
      return findPauses(current(id).reader, { minSeconds: seconds, belowDb });
    },
    /** Mark a mistake at a place in the open take, or say whether one is done. Marks belong to the recording. */
    takeMark(id, { position, src, index, done }) {
      const p = current(id);
      if (position !== undefined) {
        const at = toSource(p.reader.state.segments, position);
        if (at.src !== 'room') (project.take(at.src).marks ??= []).push({ frame: at.frame, done: false });
      } else {
        const found = project.take(src).marks?.[index];
        if (found) found.done = !!done;
      }
      project.save();
      return takeInfo();
    },
    /** RMS, loudness, peak and noise floor of the open take, without its effects and with them. */
    async takeReadings(id) {
      idle();
      const p = current(id);
      const { gainDb } = await loudnessGain(p.reader);
      const processed = new ProcessedReader(p.reader, p.reader.state.effects, gainDb);
      const onProgress = (f) => send('rt:progress', f);
      return { without: await readings(p.reader, { onProgress }), with: await readings(processed, { onProgress }) };
    },
    recipes: () => ({ recipes: recipes.list(disk, needProject()).map((r) => r.name), suggested: presets.suggest(playing ? takeOf(playing.id).device : null) }),
    /** Save the open take's effects under a name. */
    recipeSave(name) {
      idle();
      if (!playing) throw new Error('No such take');
      const saved = recipes.save(disk, needProject(), name, playing.reader.state.effects);
      return { ...saved, recipes: calls.recipes().recipes };
    },
    recipeDelete(name) {
      idle();
      recipes.remove(disk, needProject(), name);
      return { recipes: calls.recipes().recipes };
    },
    /** Use a recipe, or a preset, on the open take or on every take in the list. What can't take it is left as it was, and named. */
    async recipeApply(name, { all = false, preset = false } = {}) {
      idle();
      const p = needProject();
      // A preset reduces noise only on a take the room tone fits.
      const room = p.data.roomTone ? p.take(p.data.roomTone) : null;
      const kind = state().project.purpose;
      const recipeFor = (t) => (preset ? { effects: presets.cleanup(name, kind, !!room && room.sampleRate === t.sampleRate && room.channels === t.channels) } : saved);
      const saved = preset ? null : recipes.find(disk, p, name);
      if (saved?.effects.noise && !p.data.roomTone) throw new Error('Record room tone first');
      // On everything means every chapter, once there are chapters, and every take before that.
      const now = state().project;
      const label = (clip) => (clip.part ? `${clip.name} (${clip.part})` : clip.name);
      const parts = now.chapters.length ? [now.credits.opening, ...now.chapters, now.credits.closing] : [];
      const everything = now.chapters.length
        ? parts.flatMap((c) => c.clips.map((k) => ({ clip: k.id, name: c.id === c.name ? label(k) : `${c.name}: ${label(k)}` })))
        : now.takes.map((t) => ({ clip: t.id, name: t.name }));
      if (!all && !playing) throw new Error('No such take');
      const targets = all ? everything : [{ clip: playing.id, name: takeOf(playing.id).name }];
      const result = { applied: [], unchanged: [], skipped: [] };
      for (const { clip, name: shown } of targets) {
        try {
          result[recipes.applyToTake(disk, p, takeOf(clip), recipeFor(takeOf(clip)), clip) ? 'applied' : 'unchanged'].push(shown);
        } catch (err) {
          if (!all) throw err;
          result.skipped.push({ name: shown, why: err.message });
        }
      }
      // The open take is read again from its list, which may have changed.
      if (playing && targets.some((t) => t.clip === playing.id)) {
        const open = playing;
        const list = EditList.load(disk, p, takeOf(open.id), open.id);
        for (const source of list.sources()) await addSource(source, 'The room tone was recorded with a different sample rate or channels from this take');
        open.list = list;
        result.take = await changed();
      }
      return result;
    },
    /**
     * One change to the chapter list. The window opens the take again afterwards, since a split or a join changes what
     * a clip holds. `names` are what to call new chapters.
     */
    chapters(action, { id, name, to, take, clip, at, names = [], src, frame } = {}) {
      idle();
      const book = Book.load(disk, needProject());
      /** A recording that isn't in a chapter yet gets one before it's split. */
      const filed = () => { if (!book.find(clip)) book.addTake(book.addChapter(names.shift()), clip); };
      let made = null;
      if (action === 'add') made = book.addChapter(name);
      else if (action === 'rename') book.rename(id, name);
      else if (action === 'move') book.move(id, to);
      else if (action === 'remove') book.remove(id);
      else if (action === 'addTake') book.addTake(id, take);
      else if (action === 'moveClip') book.moveClip(clip, id);
      else if (action === 'redo') book.redo(id, take);
      else if (action === 'takeOut') book.takeOut(clip);
      else if (action === 'join') book.join(id);
      else if (action === 'breakBefore') book.setBreakBefore(id, clip);
      else if (action === 'split') { filed(); made = book.split(clip, at, names.shift()); }
      else if (action === 'splitAtStarts') {
        if (!book.startsIn(book.clip(clip).state).some((s) => s.at > 0)) throw new Error('Mark where a chapter starts first');
        filed();
        book.splitAtStarts(clip, (i) => names[i]);
      } else if (action === 'markStart') book.markStart(clip, at);
      else if (action === 'unmark') book.unmark(src, frame);
      else if (action === 'details') book.setDetails(arguments[1].details);
      else if (action === 'cast') book.setCast(arguments[1].cast);
      else if (action === 'sample') book.setSample(arguments[1].sample);
      else throw new Error('No such chapter');
      return { made, info: playing && (action === 'markStart' || action === 'unmark') ? takeInfo() : null, ...state() };
    },
    takeStep(id, by) {
      idle();
      const p = current(id);
      if (by < 0) p.list.undo();
      else p.list.redo();
      return changed();
    },
    /** One side of the Compare tab, ready to play, with the picture of its sound. Null if something else was chosen since. */
    async compareOpen({ slot, id, original = false, columns = 500 }) {
      if (slot !== 'a' && slot !== 'b') throw new Error('No such take');
      compareShut(slot);
      const run = asked[slot];
      const opened = original ? recordedFor(id) : editedFor(id);
      let kept = false;
      try {
        const peaks = new Map();
        for (const [source, reader] of opened.sources) peaks.set(source, await peaksFor(source, reader));
        const { reader } = opened;
        const effects = original ? {} : reader.state.effects;
        const { gainDb } = original ? { gainDb: 0 } : await loudnessGain(reader);
        if (run !== asked[slot]) return null;
        compared[slot] = { sources: opened.sources, reader: new ProcessedReader(reader, effects, gainDb) };
        kept = true;
        return {
          frames: reader.frames, sampleRate: reader.sampleRate, channels: reader.channels,
          columns: new EditedPeaks(reader, peaks).view(0, reader.frames, Math.max(1, Math.min(4000, columns | 0))),
        };
      } finally {
        if (!kept) for (const r of opened.sources.values()) r.close();
      }
    },
    compareRead: (slot, start, count) => compared[slot]?.reader.read(start, Math.min(count, 1 << 20)) ?? null,
    compareClose() {
      compareShut('a');
      compareShut('b');
    },
    takeView(start, end, columns) {
      if (!playing) return null;
      return playing.view.view(Math.max(0, start), Math.min(playing.reader.frames, end), Math.max(1, Math.min(4000, columns | 0)));
    },
    /** Sound to play: with the take's effects, or as it is before them. */
    takeRead(id, start, count, before = false) {
      if (playing?.id !== id) return null;
      return (before ? playing.reader : playing.processed).read(start, Math.min(count, 1 << 20));
    },

    async exportStart(id, { format, sampleRate, bits, kbps }) {
      idle();
      const p = needProject();
      const take = takeOf(id);
      const rate = checkFormat({ format, bits, kbps }, sampleRate || take.sampleRate);
      const file = await choose('export', { name: `${p.data.name} - ${take.name}`, extensions: [format], folder: p.exportsDir });
      if (!file) return null;
      idle();
      checkDestination(p, file);
      if (outsideBook(p, file) && !(await choose('outside'))) return null;
      const edited = editedFor(id);
      let reader;
      try {
        reader = new ProcessedReader(edited.reader, edited.reader.state.effects, (await loudnessGain(edited.reader)).gainDb);
      } catch (err) {
        edited.reader.close();
        throw err;
      }
      const details = Book.load(disk, p).details;
      return startFile(reader, file, { format, rate, bits }, { ...details, album: details.title, title: take.name });
    },

    /**
     * The whole episode as one file: intro, chapters and outro, brought to a level as a whole. The show notes are saved
     * beside it, named for it. Returns the same as exportStart, and the window carries on the same way.
     * `version` 'safe' is the copyright-free one (#65); with `beside`, it goes next to the usual file just exported.
     */
    async episodeExportStart({ format, sampleRate, bits, kbps, level, words, version, beside }) {
      idle();
      const p = needProject();
      if (shows.kindOf(disk, p.dir).kind !== 'episode') throw new Error('Only an episode is exported as one file');
      const book = Book.load(disk, p);
      const safe = version === 'safe';
      const heard = safe ? episodes.safeBook(book) : book;
      episodes.loudnessFor(level);
      const first = [...book.chapters, book.credits('opening'), book.credits('closing')].flatMap((c) => c.clips)[0];
      if (!first) throw new Error('The episode has no chapters yet');
      const rate = checkFormat({ format, bits, kbps }, sampleRate || book.takeOf(first.id).sampleRate);
      const details = book.details;
      if (format === 'mp3' && episodes.sectionsOf(heard).filter((s) => s.kind !== 'break' && s.kind !== 'gap').length > MAX_MP3_CHAPTERS) throw new Error('An MP3 file holds from 1 to 255 chapters');
      const title = safeName(details.title);
      const mine = safe ? safeName(String(words.safeName)) : '';
      let file;
      if (safe && beside) {
        // The second file of "both": next to the first, under a name that takes nothing's place.
        if (lastEpisode?.dir !== p.dir) throw new Error('Export your own version first');
        const ext = path.extname(lastEpisode.file);
        const stem = `${lastEpisode.file.slice(0, lastEpisode.file.length - ext.length)} - ${mine}`;
        file = `${stem}${ext}`;
        for (let n = 2; disk.exists(file); n++) file = `${stem} (${n})${ext}`;
        checkDestination(p, file);
      } else {
        file = await choose('export', { name: safe ? `${title} - ${mine}` : title, extensions: [format], folder: p.exportsDir });
        if (!file) return null;
        idle();
        checkDestination(p, file);
        if (outsideBook(p, file) && !(await choose('outside'))) return null;
      }
      lastEpisode = safe ? null : { dir: p.dir, file };
      const show = shows.kindOf(disk, p.dir).data;
      const { reader } = await episodes.leveledEpisode(disk, p, heard, level, { gainFor: loudnessGain, onProgress: (f) => send('rt:progress', f), under: show.music, cuts: show.lengths, bed: show.bed });
      const mark = episodes.signature(disk, p, book, show);
      const after = () => {
        shows.setExported(disk, p, mark);
        const notes = notesFor(words, heard);
        const stem = path.join(path.dirname(file), path.basename(file, path.extname(file)));
        disk.writeFileAtomic(`${stem} - ${safeName(String(words.notesFile))}.txt`, notes.text);
        const { times } = episodes.timeline(heard, { opening: String(words.intro), closing: String(words.outro) }, show.music, show.lengths, show.bed);
        disk.writeFileAtomic(`${stem}.chapters.json`, episodes.chaptersJson({ title: details.title, show: show.show, author: details.author, times }));
      };
      // MP3 carries the chapters, the cover and the notes inside it. A chapter ends where the next one starts, and the last at the end.
      const { times, total } = episodes.timeline(heard, { opening: String(words.intro), closing: String(words.outro) }, show.music, show.lengths, show.bed);
      const chapters = times.map((c, i) => ({ title: c.name, start: c.start, end: times[i + 1]?.start ?? total }));
            return startFile(reader, file, { format, rate, bits }, { ...details, album: show.show || details.title, title: details.title, genre: 'Podcast', notes: show.notes, chapters }, after);
    },

    /**
     * A folder of numbered files, one for each section of the book, with room tone at each end, and the retail sample if
     * asked for. Returns the plan: the window then asks for one file at a time.
     */
    async bookExportStart(options) {
      idle();
      const p = needProject();
      const book = Book.load(disk, p);
      const { format, bits, kbps, head, tail, sample, names } = options;
      const rate = options.sampleRate || 0;
      checkFormat({ format, bits, kbps }, rate || 44100);
      if (![head, tail].every((s) => Number.isFinite(s) && s >= 0 && s <= 5)) throw new Error('Room tone at the ends of a file is from 0 to 5 seconds');
      const files = chapterFiles(book, { names, extension: format });
      if ((head || tail) && !p.data.roomTone) throw new Error('Record room tone first');
      const chosen = await choose('folder', { folder: p.exportsDir });
      if (!chosen) return null;
      idle();
      const stem = `${safeName(book.details.title)} - ${safeName(names.folder)}`;
      let folder = path.join(chosen, stem);
      // Never into a folder that already has things in it.
      for (let n = 2; disk.exists(folder) && disk.list(folder).length; n++) folder = path.join(chosen, `${stem} (${n})`);
      checkDestination(p, path.join(folder, 'x'));
      if (outsideBook(p, folder) && !(await choose('outside'))) return null;
      disk.mkdir(folder);
      const items = files.map((f) => ({ ...f }));
      if (sample) items.push({ id: 'sample', name: names.sample, file: sampleFile(names.sample, format) });
      batch = { folder, options: { format, bits, kbps, rate, head, tail }, items, details: book.details };
      return { folder, items: items.map((i) => ({ name: i.name, file: i.file })), opening: files[0].id === 'opening', closing: files.at(-1).id === 'closing' };
    },
    async bookExportItem(index) {
      if (!batch) throw new Error('That edit doesn’t fit this take');
      idle();
      const p = needProject();
      const book = Book.load(disk, p);
      const item = batch.items[index];
      const { format, bits, kbps, head, tail } = batch.options;
      const options = { gainFor: loudnessGain };
      const reader = item.id === 'sample'
        ? await sampleReader(disk, p, book, book.sample, options)
        : await sectionReader(disk, p, book, item.id, { ...options, head, tail });
      let rate;
      try { rate = checkFormat({ format, bits, kbps }, batch.options.rate || reader.sampleRate); } catch (err) { reader.close(); throw err; }
      const tags = { ...batch.details, album: batch.details.title, title: item.name, track: item.track, tracks: item.tracks };
      return startFile(reader, path.join(batch.folder, item.file), { format, rate, bits }, tags);
    },
    bookExportEnd() { batch = null; },

    /**
     * Check a folder of finished files against ACX (v1.6). Only reads: the window decodes each file, asking for its bytes a
     * piece at a time, and hands the sound back to be measured here.
     */
    async checkStart() {
      idle();
      const p = needProject();
      const folder = await choose('check', { folder: p.exportsDir });
      if (!folder) return null;
      idle();
      const files = disk.list(folder).filter((n) => /\.(mp3|wav|flac|m4a|m4b|aac|ogg)$/i.test(n) && !n.startsWith('.'))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      if (!files.length) throw new Error('That folder has no sound files');
      checking = { folder, files, results: [], file: null };
      return { folder, files };
    },
    /** Open one of them: its size, or null when it isn't an MP3 that can be read, which is noted. */
    checkFile(index) {
      if (!checking || !checking.files[index]) throw new Error('That edit doesn’t fit this take');
      const name = checking.files[index];
      checking.file = null;
      let bytes = null;
      let info = null;
      if (/\.mp3$/i.test(name)) {
        try { bytes = disk.readFile(path.join(checking.folder, name)); info = mp3Info(bytes); } catch (err) { console.error(err.message); }
      }
      if (!info) { checking.results.push({ name, info: null, sound: null }); return null; }
      checking.file = { name, bytes, info, measure: null };
      return { size: bytes.length };
    },
    checkRead: (start, end) => new Uint8Array(checking.file.bytes.subarray(start, end)),
    checkPiece(samples, sampleRate, channels) {
      checkSound({ sampleRate, channels });
      const file = checking.file;
      file.measure ??= new FileMeasure(sampleRate, channels);
      file.measure.add(floats(samples, file.measure.channels));
    },
    /** The file has been heard through, or (`readable` false) couldn't be decoded. */
    checkFileEnd(readable) {
      const { name, info, measure } = checking.file;
      checking.results.push({ name, info, sound: readable && measure ? measure.result() : null });
      checking.file = null;
    },
    checkReport() {
      const { opening, closing, sample } = words.load(disk).book;
      return { folder: checking.folder, ...judgeBook(checking.results, { opening, closing, sample }) };
    },
    checkEnd() { checking = null; },

    /** Choose the book's cover. A copy is kept in the project. */
    async coverPick() {
      idle();
      const p = needProject();
      const file = await choose('cover', { extensions: ['jpg', 'jpeg', 'png'] });
      if (!file) return null;
      idle();
      const cover = readCover(disk.readFile(file));
      const name = `cover.${cover.extension}`;
      disk.writeFileAtomic(path.join(p.dir, name), cover.data);
      const book = Book.load(disk, p);
      book.change((data) => { data.cover = { file: name, width: cover.width, height: cover.height }; });
      for (const other of ['cover.png', 'cover.jpg']) if (other !== name) disk.remove(path.join(p.dir, other));
      return state();
    },
    coverRemove() {
      idle();
      const book = Book.load(disk, needProject());
      book.change((data) => { delete data.cover; });
      for (const name of ['cover.png', 'cover.jpg']) disk.remove(path.join(project.dir, name));
      return state();
    },

    /**
     * The audiobook file. The window encodes the sound with the system's AAC encoder, asking for it a piece at a time,
     * section by section, and hands each frame back to be written. Chapters start where the sections do.
     */
    async m4bStart({ kbps, sampleRate, head, tail, names }) {
      idle();
      if (!audiobooks) throw new Error('The audiobook file is made on Windows and Mac only');
      const p = needProject();
      const book = Book.load(disk, p);
      if (![44100, 48000].includes(sampleRate) || !M4B_KBPS.includes(kbps)) throw new Error('An audiobook file is mono or stereo at 44.1 or 48 kHz');
      if (![head, tail].every((s) => Number.isFinite(s) && s >= 0 && s <= 5)) throw new Error('Room tone at the ends of a file is from 0 to 5 seconds');
      const sections = chapterFiles(book, { names, extension: 'm4b' });
      if (sections.length > MAX_CHAPTERS) throw new Error('An audiobook file holds from 1 to 255 chapters');
      if ((head || tail) && !p.data.roomTone) throw new Error('Record room tone first');
      const channels = new Set(sections.flatMap((s) => book.section(s.id).clips.map((k) => book.takeOf(k.id).channels)));
      if (channels.size !== 1) throw new Error('The audiobook file needs every recording in mono, or every one in stereo');
      const seconds = sections.reduce((n, s) => n + head + tail + book.section(s.id).clips.reduce((m, k) => m + book.seconds(k.id), 0), 0);
      const details = book.details;
      const file = await choose('export', { name: safeName(details.title), extensions: ['m4b'], folder: p.exportsDir });
      if (!file) return null;
      idle();
      checkDestination(p, file);
      if (outsideBook(p, file) && !(await choose('outside'))) return null;
      audiobook = {
        file, sections, head, tail, sampleRate, kbps, channels: [...channels][0], details, cover: coverOf(book),
        expected: seconds * sampleRate, index: 0, reader: null, stream: null, starts: [], frames: 0, out: null, writer: null,
      };
      return { file, sampleRate, channels: audiobook.channels, bitrate: kbps * 1000 };
    },
    async m4bNext() {
      const a = audiobook;
      for (;;) {
        if (!a.stream) {
          if (a.index >= a.sections.length) return null;
          a.reader = await sectionReader(disk, project, Book.load(disk, project), a.sections[a.index].id, { head: a.head, tail: a.tail, gainFor: loudnessGain });
          if (a.reader.channels !== a.channels) throw new Error('The audiobook file needs every recording in mono, or every one in stereo');
          a.stream = exportStream(a.reader, { sampleRate: a.sampleRate });
          a.starts.push(a.frames);
        }
        const piece = a.stream.next();
        if (piece) {
          a.frames += piece.length / a.channels;
          send('rt:progress', Math.min(1, a.frames / a.expected));
          return piece;
        }
        a.reader.close();
        a.reader = null;
        a.stream = null;
        a.index++;
      }
    },
    m4bFrame(bytes, config) {
      const a = audiobook;
      if (!a.writer) {
        a.out = new OutputFile(disk, a.file);
        a.writer = new M4bWriter(a.out, { sampleRate: a.sampleRate, channels: a.channels, config: config && Buffer.from(config), bitrate: a.kbps * 1000 });
      }
      a.writer.frame(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    },
    /** `delay` is how many samples the encoder put before the sound, which the file tells players to skip. */
    m4bFinish(delay) {
      const a = audiobook;
      if (!a.writer) throw new Error('The encoder gave back less sound than it was given');
      const chapters = a.sections.map((s, i) => ({ title: s.name, start: a.starts[i] }));
      a.writer.finish({ frames: a.frames, delay: Math.max(0, Math.min(8192, delay | 0)), chapters, tags: a.details, cover: a.cover });
      a.out.finish();
      a.out = null;
      const result = { file: a.file, seconds: a.frames / a.sampleRate, chapters: chapters.map((c) => ({ title: c.title, seconds: c.start / a.sampleRate })) };
      endAudiobook();
      return result;
    },
    m4bAbort: () => endAudiobook(),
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
      const { file, format, tags, after } = exporting;
      exporting.out.finish();
      exporting.out = null;
      endExport();
      tagFile(disk, file, format, tags, coverOf(Book.load(disk, project)));
      after?.();
    },
    exportAbort: endExport,

    /** Choose a file, and copy it untouched into imported/. */
    /** The teleprompter's words: the project's own copy, or null, and which project they're of. */
    async scriptGet() {
      const dir = project?.dir ?? null;
      if (sent) return { dir, script: { title: sent.title, blocks: sent.blocks, read: {} }, sent: sent.from };
      const kept = project ? script.load(disk, project) : null;
      if (!kept?.source) return { dir, script: kept, reader: !!(readable(kept) && reader()) };
      const words = await unlockedWords(kept.source);
      if (!words) return { dir, script: { title: kept.title, blocks: [], read: kept.read, locked: true } };
      return { dir, script: { title: words.title || kept.title, blocks: words.blocks, read: kept.read, book: true, until: unlocked.until, toAdd: newChapters(words).length } };
    },
    /** Open the project's book file with its password. `keep`: until the project is closed, an hour, or the rest of the day. */
    async scriptUnlock({ password, keep } = {}) {
      const p = needProject();
      const kept = script.load(disk, p);
      if (!kept?.source) throw new Error(bookwords.NOT_A_BOOK);
      const stamp = stampOf(kept.source);
      const words = await bookwords.open(await settled(kept.source), password);
      if (needProject() !== p) return false;
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      const until = keep === 'hour' ? Date.now() + 3600000 : keep === 'day' ? midnight.getTime() : null;
      unlocked = { dir: p.dir, source: kept.source, password: String(password), until, stamp, words };
      return true;
    },
    /** Add the book's chapters that aren't in the project yet, in the book's order. */
    async scriptChapters() {
      idle();
      const p = needProject();
      const kept = script.load(disk, p);
      const words = kept?.source ? await unlockedWords(kept.source) : null;
      if (words) {
        const book = Book.load(disk, p);
        for (const name of newChapters(words)) book.addChapter(name);
      }
      return state();
    },
    /** Where the teleprompter was through a take. Nothing of the take is changed. */
    scriptTrace({ take, samples } = {}) {
      if (!sent && project && project.data.takes.some((one) => one.id === take)) script.keepTrace(disk, project, take, samples);
    },
    /**
     * Where a take that was never followed most likely is on the page (v1.9). `blocks`: the words on the teleprompter,
     * { type, text }; `pin`: [seconds, paragraph], a correction; `forget`: the corrections are dropped. Returns the
     * estimate as [seconds, paragraph], and how many corrections it was made with. The sound is only read.
     */
    async scriptGuess({ take, chapter = null, blocks, pin, forget } = {}) {
      const p = needProject();
      if (!p.data.takes.some((one) => one.id === take) || !Array.isArray(blocks) || blocks.length > 20000) throw new Error('That edit doesn’t fit this take');
      const words = blocks.map((b) => ({ type: b?.type === 'h' ? 'h' : 'p', text: String(b?.text ?? '') }));
      // Read through handles of its own: the take open for listening can be shut while this is still reading.
      const open = editedFor(take);
      try {
        const { reader } = open;
        const rate = reader.sampleRate;
        const { segments } = reader.state;
        const key = JSON.stringify([p.dir, take, segments]);
        if (quiet?.key !== key) {
          let found = await findPauses(reader, { minSeconds: 0.35 });
          // Hardly any in a whole take means a noisy room, where quiet is louder than usual: listen again for that.
          if (found.length < reader.frames / rate / 30) found = await findPauses(reader, { minSeconds: 0.35, belowDb: QUIET_DB + 10 });
          quiet = { key, duration: reader.frames / rate, pauses: found.map((one) => ({ from: one.at / rate, to: (one.at + one.length) / rate })) };
        }
        const { duration, pauses } = quiet;
        // Words a linked app sent are never written down, so neither are corrections made against them.
        const all = sent ? null : script.load(disk, p);
        const stored = sent ? sent.pins?.[take] ?? [] : all?.pins?.[take] ?? [];
        // A correction is kept as a place in the recording, so it stays with its words when the take is cut.
        let pins = stored.map((one) => ({ one, frame: toTimeline(segments, one.src, one.frame), index: one.block }))
          .filter((x) => x.frame !== null && x.index < words.length).map((x) => ({ at: x.frame / rate, index: x.index }));
        let changedPins = false;
        if (forget) { pins = []; changedPins = true; }
        if (Array.isArray(pin) && Number.isFinite(pin[0]) && Number.isInteger(pin[1]) && words[pin[1]]) {
          const at = Math.min(Math.max(0, pin[0]), duration);
          pins = settle(pins, { at: pinTime(at, pauses), index: pin[1] });
          changedPins = true;
        }
        if (changedPins) {
          const list = pins.map((one) => ({ ...toSource(segments, Math.round(one.at * rate)), block: one.index })).filter((one) => one.src !== 'room');
          if (sent) (sent.pins ??= {})[take] = list;
          else if (all) script.keepPins(disk, p, take, list);
        }
        const range = section(words, chapter, pins[0]?.index ?? null);
        if (!range) return { samples: [], pinned: pins.length };
        const parts = words.slice(range[0], range[1] + 1).map((b, i) => ({ index: range[0] + i, weight: b.text.length + 1 }));
        return { samples: estimate({ duration, pauses, parts, pins }), pinned: pins.length };
      } finally {
        for (const r of open.sources.values()) r.close();
      }
    },
    /** What a linked app sent: { from, name, text } or { from, path }. Refused while recording or exporting. */
    scriptReceive({ from, name = '', text, path: file } = {}) {
      try { idle(); } catch (err) { throw Object.assign(err, { code: 'busy' }); }
      let words;
      if (typeof file === 'string') {
        // Never a file on another computer, and only the two formats this app says it takes.
        if (!path.isAbsolute(file) || /^[\\/]{2}/.test(file) || !/\.(md|txt)$/i.test(file) || !disk.exists(file)) throw new Error(NOT_LOCAL);
        words = script.read(path.basename(file), disk.readFile(file));
      } else {
        const given = String(name).replace(/[\u0000-\u001f\u007f\\/]+/g, ' ').trim();
        const stem = given.replace(/\.(md|txt)$/i, '') || String(from);
        words = script.read(`${stem}.${/\.txt$/i.test(given) ? 'txt' : 'md'}`, Buffer.from(String(text ?? ''), 'utf8'));
      }
      sent = { ...words, from: String(from) };
    },
    /** Put the sent words away, and show the project's own again. */
    scriptSentDone() {
      sent = null;
    },

    /** Choose a text, Markdown or Word file, and keep its words in the project. The file itself is only read. */
    async scriptPick() {
      idle();
      const p = needProject();
      let picked = await choose('script', { extensions: [...script.EXTENSIONS, 'rtbook', 'json'] });
      if (!picked) return null;
      idle();
      if (needProject() !== p) return null;
      // A book folder's marker leads to the book inside it.
      if (path.basename(picked).toLowerCase() === 'recon-book.json') {
        const found = await bookFolder.findBookFolder(path.dirname(picked));
        if (!found.ok) throw new Error('That book folder can’t be read');
        picked = path.join(found.dir, found.folders.story.name, 'book.rtbook');
        if (!disk.exists(picked)) throw new Error('That book folder has no book file in it yet');
      }
      if (path.extname(picked).toLowerCase() === '.rtbook') {
        if (disk.size(picked) > bookwords.MOST_BYTES || !bookwords.isSealed(await settled(picked))) throw new Error(bookwords.NOT_A_BOOK);
        unlocked = null;
        // Only where the book is goes into the project: nothing from inside it.
        const kept = { title: path.basename(path.dirname(path.dirname(picked))), blocks: [], source: picked };
        script.save(disk, p, kept);
        sent = null;
        return kept;
      }
      const words = script.read(path.basename(picked), disk.readFile(picked));
      script.save(disk, p, { ...words, from: picked });
      sent = null;
      return words;
    },

    /** Show the text file in RT Markdown Reader. Never a book file: its words aren't written anywhere. */
    async scriptInReader() {
      const p = needProject();
      const app = reader();
      const from = readable(script.load(disk, p));
      if (!app || !from) throw new Error(NO_READER);
      await launchApp(app.launch, from);
    },

    /** A file the person chooses, or with `sound` one from the library, copied into the project to be brought in. */
    async importPick({ sound, guestOf } = {}) {
      idle();
      const p = needProject();
      // Said before the file is chosen, not after.
      const host = guestOf ? p.take(takeOf(guestOf).id) : null;
      if (host) guests.room(host);
      const held = sound ? library.find(sound) : null;
      const file = held ? held.from ?? held.file : await choose('import', { extensions: AUDIO });
      if (!file) return null;
      idle();
      const ext = path.extname(file);
      if (!AUDIO.includes(ext.slice(1).toLowerCase())) throw new Error('Choose a WAV, FLAC, MP3 or M4A file');
      const stem = path.basename(file, ext);
      let copy = path.join(p.dir, 'imported', `${stem}${ext}`);
      for (let n = 2; disk.exists(copy); n++) copy = path.join(p.dir, 'imported', `${stem} (${n})${ext}`);
      if (held?.bytes) { disk.mkdir(path.dirname(copy)); disk.writeFileAtomic(copy, held.bytes); }
      else await disk.copyNew(file, copy);
      importing = { copy, handle: disk.open(copy), take: null, writer: null, host, converter: null };
      return { name: path.basename(file), size: importing.handle.size };
    },
    importRead: (start, end) => new Uint8Array(importing.handle.readAt(start, end - start)),
    importBegin({ sampleRate, channels }) {
      checkSound({ sampleRate, channels });
      const { host } = importing;
      // A guest's file is written in your recording's sample rate and channels.
      const form = host ? { sampleRate: host.sampleRate, channels: host.channels } : { sampleRate, channels };
      if (host) importing.converter = new guests.Converter({ from: { sampleRate, channels }, to: form });
      importing.from = { sampleRate, channels };
      const take = project.addTake({ ...form, source: host ? 'guest' : 'imported', original: path.basename(importing.copy), parent: host?.id });
      importing.take = take;
      importing.writer = new TakeWriter({ disk, dir: project.takesDir, name: take.base, ...form });
    },
    importChunk(samples) {
      const piece = floats(samples, importing.from.channels);
      const made = importing.converter ? importing.converter.process(piece) : piece;
      if (made.length && !importing.writer.write(made)) throw new Error(importing.writer.stopped.message);
    },
    importEnd(ok, chapter = null) {
      const job = importing;
      if (!job) return state();
      importing = null;
      job.handle.close();
      let takeId = null;
      if (job.writer) {
        const last = ok ? job.converter?.flush() : null;
        if (last?.length) job.writer.write(last);
        const result = job.writer.close();
        const whole = ok && !result.stopped && result.frames > 0;
        if (whole) takeId = job.take.id;
        // A part-made copy of a file that's still in imported/ is cleared away. It isn't a recording.
        else for (const part of result.parts) disk.remove(part);
        project.finishTake(job.take, whole ? result : { parts: [], frames: 0 });
        // The first piece of music put in an empty place plays for a set length, which can be changed.
        const behind = whole && (chapter === 'bed' || chapter === episodes.SAFE.bed);
        const bumper = whole && chapter ? bumpers.KEY[chapter] : null;
        // A length belongs to the spot, so a copyright-free pick going into a spot that has music leaves it alone.
        const spot = bumper ? Object.entries(episodes.SAFE).find((pair) => pair.includes(chapter)) : null;
        const fresh = spot && spot.every((id) => !Book.load(disk, project).section(id).clips.length);
        if (whole && chapter) intoChapter(chapter, job.take.id);
        if (fresh) {
          const { kind, data } = shows.markOf(disk, project);
          if (kind && !data.lengths[bumper]) shows.setLengths(disk, project, { [bumper]: bumpers.FIRST[bumper] });
        }
        if (whole && job.host) guests.add(project, job.host, job.take, path.basename(job.take.original, path.extname(job.take.original)));
        // The intro and outro of a show are named so, and the show's recipe isn't put on them.
        if (bumper || behind) nameCredit(job.take, chapter);
        else if (whole && !job.host) applyShowRecipe(job.take);
        if (result.stopped) throw new Error(result.stopped.message);
      }
      return { takeId, ...state() };
    },
  };

  return {
    calls,
    /** Whether a project is open, and what it's for: the menus and the words follow it. */
    openKind() {
      if (!project) return { open: false, purpose: null };
      let marker = null;
      try { marker = shows.markOf(disk, project).kind; } catch { /* a marker that can't be read: its own purpose */ }
      return { open: true, purpose: marker ? 'podcast' : purposeOf(project) };
    },
    /**
     * The window is about to go, and hands over what was typed and not yet saved (v1.6.2). It may go only if that is
     * saved and nothing is left to tell; otherwise it stays, and says why.
     */
    closing(changes) {
      try {
        if (changes) calls.fields(changes);
      } catch (err) {
        return { close: false, why: err.message, outside: [...outside] };
      }
      if (outside.length) return { close: false, outside: [...outside] };
      const stopped = !!recording;
      this.shutDown();
      return outside.length ? { close: false, outside: [...outside], stopped } : { close: true };
    },
    /** What mustn't be cut off by a restart: 'recording', 'busy' with a file, or null. */
    busy: () => (recording ? 'recording' : exporting || importing || audiobook || batch || listening ? 'busy' : null),
    /** Whether ending the app now would lose or cut short something: a take being recorded, or words typed and not saved. */
    unsaved: () => !!recording || !!(project && drafts?.left(project.dir)),
    recChunk(samples) {
      if (!recording) return;
      const { session: s } = recording;
      const sound = floats(samples, s.take.channels);
      const status = s.add(sound);
      // The first half second is left out: some microphones click as they're opened.
      if (recording.hush && status.seconds > 0.5) recording.hush.peakDb = Math.max(recording.hush.peakDb, measure(sound, s.take.channels).peakDb);
      if (++recording.chunks % 3 === 0 || status.stopped) status.columns = s.columns(800);
      send('rt:recStatus', status);
    },
    shutDown() {
      stopListening();
      try { finishRecording({ reason: 'app-closed', message: 'The app was closed' }); } catch (err) { console.error(err); }
      try { if (importing) calls.importEnd(false); } catch (err) { console.error(err); }
      try { endExport(); } catch (err) { console.error(err); }
      batch = null;
      try { endAudiobook(); } catch (err) { console.error(err); }
    },
  };
}

module.exports = { create, disk };
