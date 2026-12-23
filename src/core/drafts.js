'use strict';
// What has been typed and isn't in its project yet, copied to the app's own folder at every key (v1.6.3). Signing out of
// Linux ends the app with no close event to save on, so this copy is what there is next time. One file for each project,
// gone as soon as the project has the words.
const path = require('node:path');
const crypto = require('node:crypto');

/** The files typing goes into. A draft remembers each as it was, so it never goes over a change made since. */
const TARGETS = ['chapters.json', 'show.json', 'episode.json'];
const digest = (algorithm, bytes) => crypto.createHash(algorithm).update(bytes).digest('hex');

function createDrafts({ disk, folder }) {
  const fileFor = (dir) => path.join(folder, `${digest('sha1', path.resolve(dir))}.json`);
  // Read past the disk's own memory of project files: looking at one here mustn't count as the app having read it.
  const state = (dir) => TARGETS.map((name) => {
    try { return digest('sha256', disk.fs.readFileSync(path.join(dir, name))); } catch { return ''; }
  }).join();
  const read = (file) => {
    try { return JSON.parse(disk.fs.readFileSync(file, 'utf8')); } catch { return null; }
  };
  return {
    /** Keep `changes` for the project in `dir`; null forgets them. */
    keep(dir, changes) {
      const file = fileFor(dir);
      if (!changes) return disk.fs.rmSync(file, { force: true });
      disk.fs.mkdirSync(folder, { recursive: true });
      // No fsync at every key: what has been written outlives the app being ended, which is what this is for.
      disk.fs.writeFileSync(`${file}.tmp`, JSON.stringify({ dir, at: Date.now(), files: state(dir), changes }));
      disk.fs.renameSync(`${file}.tmp`, file);
    },
    /** What was left for `dir`: { changes, same } (same: its files are as they were), or null. */
    left(dir) {
      const draft = read(fileFor(dir));
      return draft?.changes ? { changes: draft.changes, same: draft.files === state(dir) } : null;
    },
    /** The project folder most recently left with words, among those that are there now; else null. */
    newest() {
      let names = [];
      try { names = disk.fs.readdirSync(folder); } catch { return null; }
      return names.filter((n) => n.endsWith('.json')).map((n) => read(path.join(folder, n)))
        .filter((d) => d?.dir && disk.exists(path.join(d.dir, 'project.json')))
        .sort((a, b) => b.at - a.at)[0]?.dir ?? null;
    },
  };
}

/** The words as plain text, for when they can't go back where they were typed. */
function asText({ details = {}, chapter, notes }) {
  const lines = Object.entries(details).map(([k, v]) => `${k}: ${v}`);
  if (chapter) lines.push(`chapter name: ${chapter.name}`);
  if (typeof notes === 'string') lines.push('notes:', notes);
  return `${lines.join('\n')}\n`;
}

module.exports = { createDrafts, asText };
