'use strict';
// A project (v1.0): an ordinary folder of ordinary audio files. See docs/design/projects-and-recording.md.
//
//  - project.json lists the takes. It's replaced in one step, so a crash leaves the old one or the new one.
//  - A take's files are named by its date, time and number. They're never written over, and never renamed.
//  - A take is listed before its first sample arrives. If the app stops without finishing it, opening the project
//    finds its files, repairs their headers and offers the take back.
const path = require('node:path');
const wav = require('./wav');
const { LETTERS } = require('./file-names');   // the same fold as a book's exported file names

const FORMAT = 1;
const FOLDERS = ['takes', 'imported', 'exports', 'cache', 'edits'];
const PART = /^(.+)-(\d{3,})\.wav$/;
const SAFE_BASE = /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/;   // a base from project.json can't point outside takes/

const two = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;

/** How a project's recordings are filed (v1.6): each named for the chapter it's read into, or by date and time as a show is. */
const RECORD_STYLES = ['chapter', 'podcast'];

/**
 * What a project is worked on as (v1.6, and switched inside the project from v1.7): just a recording, an audiobook or a
 * podcast, kept in project.json as `purpose`. A show says it's a podcast by its show.json, and needs no purpose. A project
 * made before this has neither, and keeps everything it has always had.
 */
const PURPOSES = ['recording', 'audiobook', 'podcast'];
const purposeOf = (project) => (PURPOSES.includes(project.data.purpose) ? project.data.purpose : null);

/**
 * The project's own choice, or else what suits it: a book goes chapter by chapter, a show, an episode or a plain recording
 * doesn't.
 */
const recordStyle = (project, kind) => {
  if (RECORD_STYLES.includes(project.data.recordStyle)) return project.data.recordStyle;
  return kind || ['recording', 'podcast'].includes(purposeOf(project)) ? 'podcast' : 'chapter';
};


/**
 * A chapter's name as the start of a file name: plain letters, figures, spaces and hyphens, which every system, and every
 * version of this app, can hold (see SAFE_BASE). Accents are dropped. A name in letters that can't be written that way, or
 * with nothing left, gives `fallback`.
 */
function fileLabel(name, fallback) {
  const plain = String(name ?? '').replace(/[ßæÆœŒøØđĐłŁþÞ]/g, (c) => LETTERS[c]).normalize('NFKD').replace(/\p{M}/gu, '');
  if (/(?![A-Za-z])\p{L}/u.test(plain)) return fallback;
  const safe = plain.replace(/['’]/g, '').replace(/[^A-Za-z0-9-]+/g, ' ').replace(/^[ -]+/, '').slice(0, 60).replace(/[ -]+$/, '');
  return safe || fallback;
}

class Project {
  constructor(disk, dir, data) {
    this.disk = disk;
    this.dir = dir;
    this.data = data;
  }

  /** Make a new project in `dir`, which must be new or empty. */
  static create(disk, dir, { name = path.basename(dir).replace(/\.rtaudio$/i, ''), now = new Date(), purpose = null } = {}) {
    if (disk.exists(dir) && disk.list(dir).length) throw new Error('That folder already has things in it. Choose a new name.');
    disk.mkdir(dir);
    for (const f of FOLDERS) disk.mkdir(path.join(dir, f));
    const data = { format: FORMAT, name, created: now.toISOString(), nextTake: 1, takes: [] };
    if (['recording', 'audiobook'].includes(purpose)) data.purpose = purpose;
    const project = new Project(disk, dir, data);
    project.save();
    return project;
  }

  /** Open a project and bring back anything a crash left unfinished. `recovered` lists those takes. */
  static open(disk, dir) {
    const file = path.join(dir, 'project.json');
    if (!disk.exists(file)) throw new Error('That folder isn’t an RT Audio Studio project: it has no project.json.');
    const data = JSON.parse(disk.readFile(file).toString('utf8'));
    if (data.format !== FORMAT || !Array.isArray(data.takes)) throw new Error('This project was made by a version of RT Audio Studio that this one can’t read.');
    for (const take of data.takes) if (!SAFE_BASE.test(take.base)) throw new Error('project.json names a take file that isn’t allowed.');
    const project = new Project(disk, dir, data);
    for (const f of FOLDERS) disk.mkdir(path.join(dir, f));
    project.recovered = project.recover();
    return project;
  }

  save() {
    this.disk.writeFileAtomic(path.join(this.dir, 'project.json'), `${JSON.stringify(this.data, null, 2)}\n`);
  }

  get takesDir() { return path.join(this.dir, 'takes'); }

  take(id) {
    const found = this.data.takes.find((t) => t.id === id);
    if (!found) throw new Error('No such take');
    return found;
  }

  /** The files of every take found in takes/, as base name → part files in order. */
  filesByBase() {
    const out = new Map();
    for (const name of this.disk.list(this.takesDir)) {
      const m = PART.exec(name);
      if (!m) continue;
      if (!out.has(m[1])) out.set(m[1], []);
      out.get(m[1]).push([Number(m[2]), name]);
    }
    for (const [base, list] of out) out.set(base, list.sort((a, b) => a[0] - b[0]).map((x) => x[1]));
    return out;
  }

  partPaths(take) {
    return take.parts.map((name) => path.join(this.takesDir, path.basename(name)));
  }

  /**
   * List a take that's about to be recorded or imported. Its name is free: no file in takes/ starts with it. `label` names
   * its files in place of the date and time.
   */
  addTake({ sampleRate, channels, source = 'recorded', device = null, original = null, parent = null, label = null, now = new Date() }) {
    // Compared without capitals, because Windows and Mac file names are.
    const used = new Set([...this.filesByBase().keys(), ...this.data.takes.map((t) => t.base)].map((b) => b.toLowerCase()));
    const start = label ?? stamp(now);
    let number = this.data.nextTake;
    let base = `${start}_Take-${number}`;
    while (used.has(base.toLowerCase())) base = `${start}_Take-${++number}`;
    const take = {
      id: base, base, name: `Take ${number}`, created: now.toISOString(), source, device, original,
      sampleRate, channels, frames: 0, parts: [], state: 'recording', ...(parent ? { parent } : {}),
    };
    this.data.nextTake = number + 1;
    this.data.takes.push(take);
    try {
      this.save();
    } catch (err) {
      this.data.takes.pop();
      throw err;
    }
    return take;
  }

  /**
   * Note how a take ended. Returns false if project.json couldn't be saved (a full disk): the sound is safe in
   * takes/, and the next opening lists it from the files.
   */
  finishTake(take, { parts, frames, stopped = null, late = 0 }) {
    Object.assign(take, { parts: parts.map((p) => path.basename(p)), frames, state: 'done', stopped, late });
    if (!frames) this.data.takes = this.data.takes.filter((t) => t !== take);
    try {
      this.save();
      return true;
    } catch {
      return false;
    }
  }

  /** Repair the files of one unfinished or unlisted take. Files that can't be read are left exactly as they are. */
  repairParts(names) {
    let frames = 0;
    let first = null;
    const parts = [];
    for (const name of names) {
      try {
        const info = wav.repair(this.disk, path.join(this.takesDir, name));
        if (!info.frames) continue;
        first ??= info;
        frames += info.frames;
        parts.push(name);
      } catch {
        // A file cut off before its header was whole holds no sound. It's kept and not listed.
      }
    }
    return { frames, parts, first };
  }

  recover() {
    const files = this.filesByBase();
    const recovered = [];
    const kept = [];
    for (const take of this.data.takes) {
      if (take.state !== 'recording') { kept.push(take); files.delete(take.base); continue; }
      const { frames, parts } = this.repairParts(files.get(take.base) || []);
      files.delete(take.base);
      if (!frames) continue;
      Object.assign(take, { frames, parts, state: 'done', interrupted: true });
      kept.push(take);
      recovered.push(take);
    }
    // Sound in takes/ that project.json doesn't mention is listed too, so it can't be lost from sight.
    for (const [base, names] of files) {
      if (!SAFE_BASE.test(base)) continue;
      const { frames, parts, first } = this.repairParts(names);
      if (!frames) continue;
      const take = {
        id: base, base, name: base, created: new Date().toISOString(), source: 'found', device: null, original: null,
        sampleRate: first.sampleRate, channels: first.channels, frames, parts, state: 'done', interrupted: true,
      };
      kept.push(take);
      recovered.push(take);
    }
    const changed = recovered.length || kept.length !== this.data.takes.length;
    this.data.takes = kept;
    if (changed) {
      try { this.save(); } catch { /* still listed in memory, and found again next time */ }
    }
    return recovered;
  }
}

/** The name of the syncing service a folder seems to be inside, or null. Syncing can lock files during a take. */
function syncedFolder(dir) {
  const m = /[\\/](Dropbox|OneDrive[^\\/]*|Google ?Drive|My Drive|iCloud ?Drive|Mobile Documents|Nextcloud)([\\/]|$)/i.exec(dir);
  return m ? m[1] : null;
}

module.exports = { Project, syncedFolder, stamp, fileLabel, recordStyle, RECORD_STYLES, PURPOSES, purposeOf };
