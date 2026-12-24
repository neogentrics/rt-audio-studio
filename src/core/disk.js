'use strict';
// The one way to the disk (step zero). Every read and write in the app goes through here, so the safety rules live in
// one place, tests can make the disk fail on purpose, and the project lock in v1.15 can be added without a rewrite.
//
// Pass a different `fs` to test failures: a full disk, a file that won't open, a write that stops part-way.
const nodeFs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const digest = (data) => crypto.createHash('sha256').update(data).digest('hex');
const two = (n) => String(n).padStart(2, '0');

class Disk {
  constructor({ fs = nodeFs } = {}) {
    this.fs = fs;
    this.guarded = null;          // the open project's folder, whose .json files are watched for changes made outside
    this.seen = new Map();        // file → what it held when the app first read it, or last wrote it
    this.onOutside = null;        // told { file, copy } when such a change is found and kept
  }

  /**
   * Watch the project files in `dir` (v1.6.2), so that a change made outside the app is never written over without being
   * kept. Watching a folder again starts afresh.
   */
  guard(dir) {
    this.guarded = dir ? path.resolve(dir) + path.sep : null;
    this.seen.clear();
  }

  watched(file) {
    return !!this.guarded && file.endsWith('.json') && path.resolve(file).startsWith(this.guarded);
  }

  readFile(file) {
    const data = this.fs.readFileSync(file);
    if (this.watched(file) && !this.seen.has(path.resolve(file))) this.seen.set(path.resolve(file), digest(data));
    return data;
  }

  /**
   * Before a watched file is replaced: if it has changed since the app saw it, put what it holds now beside it, under a
   * name of its own. If that copy can't be made, nothing is replaced.
   */
  keepOutsideChange(file, next) {
    if (!this.seen.has(file)) return null;
    let now;
    try { now = this.fs.readFileSync(file); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
    if (digest(now) === this.seen.get(file) || now.equals(Buffer.from(next))) return null;
    const { dir, name, ext } = path.parse(file);
    const d = new Date();
    const when = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
    for (let n = 1; ; n++) {
      const copy = path.join(dir, `${name} (changed outside ${when}${n > 1 ? ` ${n}` : ''})${ext}`);
      let fd;
      try { fd = this.fs.openSync(copy, 'wx'); } catch (err) { if (err.code === 'EEXIST' && n < 100) continue; throw err; }
      try {
        this.fs.writeFileSync(fd, now);
        this.fs.fsyncSync(fd);
      } finally {
        this.fs.closeSync(fd);
      }
      return { file, copy };
    }
  }

  exists(file) {
    return this.fs.existsSync(file);
  }

  mkdir(dir) {
    this.fs.mkdirSync(dir, { recursive: true });
  }

  list(dir) {
    return this.fs.readdirSync(dir);
  }

  size(file) {
    return this.fs.statSync(file).size;
  }

  rename(from, to) {
    this.fs.renameSync(from, to);
    this.syncDir(path.dirname(to));
  }

  /** Remove one file. Never used on a take. */
  remove(file) {
    this.fs.rmSync(file, { force: true });
  }

  /** Remove a folder and everything in it. Only for a folder the app has just made itself: the tutorial's practice book (which checks what it is first), or an episode that couldn't be finished. */
  removeFolder(dir) {
    this.fs.rmSync(dir, { recursive: true, force: true });
  }

  /** Copy a file to a new place, refusing to replace one. */
  async copyNew(from, to) {
    await this.fs.promises.copyFile(from, to, nodeFs.constants.COPYFILE_EXCL);
  }

  /**
   * Move a file to a new place, never over one that's there. On another drive it is copied under a .part name first, so
   * the new name only ever holds the whole file, and the old file goes only after that.
   */
  async moveInto(from, to) {
    if (this.fs.existsSync(to)) throw new Error('A file of that name is there already');
    try {
      this.fs.renameSync(from, to);
    } catch (err) {
      if (err.code !== 'EXDEV') throw err;
      const part = `${to}.part`;
      await this.fs.promises.copyFile(from, part);
      const fd = this.fs.openSync(part, 'r+');
      try { this.fs.fsyncSync(fd); } finally { this.fs.closeSync(fd); }
      this.fs.renameSync(part, to);
      this.fs.rmSync(from, { force: true });
    }
    this.syncDir(path.dirname(to));
  }

  /** Bytes free where `dir` is, or null when the system can't say. */
  freeBytes(dir) {
    try {
      const s = this.fs.statfsSync(dir);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      return null;
    }
  }

  /**
   * Replace a small file in one step: write a copy, flush it, then rename it over the old one.
   * A crash leaves either the old file or the new one, never half of each.
   */
  writeFileAtomic(file, data) {
    const key = this.watched(file) ? path.resolve(file) : null;
    const kept = key ? this.keepOutsideChange(key, data) : null;
    const tmp = `${file}.${process.pid}.tmp`;
    const fd = this.fs.openSync(tmp, 'w');
    try {
      this.fs.writeFileSync(fd, data);
      this.fs.fsyncSync(fd);
    } finally {
      this.fs.closeSync(fd);
    }
    this.fs.renameSync(tmp, file);
    this.syncDir(path.dirname(file));
    if (key) this.seen.set(key, digest(data));
    if (kept) this.onOutside?.(kept);
  }

  /** Flush a folder's list of files, where the system allows it (not on Windows). */
  syncDir(dir) {
    if (process.platform === 'win32') return;
    let fd = null;
    try {
      fd = this.fs.openSync(dir, 'r');
      this.fs.fsyncSync(fd);
    } catch {
      // Some file systems refuse; the rename is still in place.
    } finally {
      if (fd !== null) this.fs.closeSync(fd);
    }
  }

  /**
   * Open a file for recording into. `create` starts a new file and refuses to replace one: a take is never
   * overwritten. Without it, an existing file is opened to be repaired.
   */
  open(file, { create = false } = {}) {
    const fs = this.fs;
    const fd = fs.openSync(file, create ? 'wx+' : 'r+');
    let end = create ? 0 : fs.fstatSync(fd).size;
    return {
      file,
      get size() { return end; },
      append(buf) {
        let done = 0;
        while (done < buf.length) {
          const n = fs.writeSync(fd, buf, done, buf.length - done, end);
          done += n;
          end += n;
        }
      },
      writeAt(position, buf) {
        let done = 0;
        while (done < buf.length) done += fs.writeSync(fd, buf, done, buf.length - done, position + done);
      },
      readAt(position, length) {
        const buf = Buffer.alloc(length);
        const n = fs.readSync(fd, buf, 0, length, position);
        return buf.subarray(0, n);
      },
      truncate(length) {
        fs.ftruncateSync(fd, length);
        end = length;
      },
      sync() { fs.fsyncSync(fd); },
      close() { fs.closeSync(fd); },
    };
  }
}

module.exports = { Disk };
