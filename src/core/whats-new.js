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

const SHORT = /^### In short\s*$/;

/**
 * One version as the window shows it (v1.6): { version, lead, points, blocks }.
 *  - `points` are the few plain points a person can take in at a glance, from the version's `### In short` list, each
 *    `- **A short headline.** One plain sentence.` as { title, text };
 *  - `lead` is the version's opening paragraph, as words;
 *  - `blocks` are all the notes (the opening paragraph and every list but In short), for the one click that shows them.
 * A version with no In short list has no points, and the window shows its notes as they are.
 */
function entryFor(changelog, version) {
  const one = sections(changelog).find((s) => s.version === version);
  if (!one) return null;
  const lines = flatten(one.lines).split('\n');
  const at = lines.findIndex((l) => SHORT.test(l));
  let points = [];
  let rest = lines;
  if (at >= 0) {
    let end = lines.findIndex((l, i) => i > at && /^#{2,3} /.test(l));
    if (end < 0) end = lines.length;
    points = parse(lines.slice(at + 1, end).join('\n')).flatMap((b) => b.items ?? []).map((parts) => {
      const [first, ...others] = parts;
      const strong = first?.[0] === 'strong';
      return { title: strong ? first[1] : '', text: (strong ? others : parts).map(([, words]) => words).join('').trim() };
    });
    rest = [...lines.slice(0, at), ...lines.slice(end)];
  }
  const blocks = parse(rest.join('\n'));
  const opening = blocks.find((b) => b.type === 'p');
  return { version, lead: opening ? opening.parts.map(([, words]) => words).join('') : '', points, blocks };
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
  return { versions, entries: versions.map((v) => entryFor(changelog, v)) };
}

module.exports = { older, sections, notesFor, entryFor, notesSince, VERSION };
