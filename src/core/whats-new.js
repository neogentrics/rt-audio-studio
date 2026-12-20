'use strict';
// What's new (v1.6): the release notes the app already carries, CHANGELOG.md, read for the versions the person has not yet
// seen. A version's section starts `## [1.5.0] - date`; its opening paragraph, then `### Added`, `### Changed` and so on with
// their lists. The result is the same kind of data the Help Center's guides are (see guides.js), which the window turns into
// elements itself, so nothing in the notes can run.
const { parse } = require('./guides');

const VERSION = /^\d+\.\d+\.\d+$/;

/** Is `a` before `b`? Only whole releases are compared: a made-up or pre-release version sorts by its numbers. */
function older(a, b) {
  const x = String(a).split(/[-+]/)[0].split('.').map(Number);
  const y = String(b).split(/[-+]/)[0].split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
}

/** The changelog as sections: [{ version, lines }], newest first as written. `Unreleased` is not a version. */
function sections(changelog) {
  const found = [];
  let now = null;
  for (const line of changelog.replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^## \[([^\]]+)\]/.exec(line);
    if (heading) { now = VERSION.test(heading[1]) ? { version: heading[1], lines: [] } : null; if (now) found.push(now); continue; }
    if (now) now.lines.push(line);
  }
  return found;
}

/** A section's Markdown in the shape `parse` reads: a list item's wrapped lines joined to it, `###` headings kept. */
function flatten(lines) {
  const out = [];
  for (const line of lines) {
    if (/^\s+\S/.test(line) && out.length && /^(- |\d+\. )/.test(out[out.length - 1])) out[out.length - 1] += ` ${line.trim()}`;
    else if (/^\S/.test(line) && out.length && out[out.length - 1] && !/^(#|- |\d+\. )/.test(out[out.length - 1]) && !/^(#|- |\d+\. )/.test(line) && line.trim()) out[out.length - 1] += ` ${line.trim()}`;
    else out.push(line);
  }
  // A link is shown as its words: the window has one button for the web page, and nothing in the notes opens anything.
  return out.join('\n').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
}

/** The notes of one version as blocks: a heading, its opening words, then its lists. '' when the changelog has none. */
function notesFor(changelog, version) {
  const one = sections(changelog).find((s) => s.version === version);
  return one ? parse(`## Version ${version}\n${flatten(one.lines)}`) : [];
}

/**
 * The notes to show after an update, as { versions, blocks }: every released version after `seen` up to `current`, newest
 * first, and at most `most` of them. When `seen` isn't known (an older version didn't keep it) only `current` is shown.
 */
function notesSince(changelog, seen, current, most = 4) {
  const known = sections(changelog).map((s) => s.version);
  const wanted = VERSION.test(seen || '')
    ? known.filter((v) => older(seen, v) && !older(current, v))
    : known.filter((v) => v === current);
  const versions = wanted.sort((a, b) => (older(a, b) ? 1 : -1)).slice(0, most);
  return { versions, blocks: versions.flatMap((v) => notesFor(changelog, v)) };
}

module.exports = { older, sections, notesFor, notesSince, VERSION };
