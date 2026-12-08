'use strict';
// The release workflow's opening words for a finished version: what the changelog says that version is, in the version's
// own words, so every release is described as itself and none is called "the first". Prints them, or fails.
//
//   node scripts/release-notes.cjs                 the version in package.json
//   node scripts/release-notes.cjs 1.0.0           a named one
//
// A version's section in CHANGELOG.md starts with a heading like `## [1.4.0] - 2026-12-20`. Its opening paragraph (what
// comes before the first `###` heading) is used. A version with no section, or no opening paragraph, is named and sent
// to the changelog; it is never given someone else's words.
const fs = require('node:fs');
const path = require('node:path');

const REPOSITORY = 'neogentrics/rt-audio-studio';

/** The opening paragraph of a version's section in the changelog, or '' if it has none. */
function opening(changelog, version) {
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => new RegExp(`^## \\[${version.replace(/\./g, '\\.')}\\]`).test(l));
  if (start < 0) return '';
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{2,3} /.test(line)) break;
    body.push(line);
  }
  return body.join('\n').trim().replace(/\n(?!\n)/g, ' ');
}

/** The release notes' first lines for a finished version. */
function releaseHead(version, changelog) {
  const words = opening(changelog, version);
  const link = `[changelog](https://github.com/${REPOSITORY}/blob/v${version}/CHANGELOG.md)`;
  return `RT Audio Studio ${version}${words ? `. ${words}` : '.'}\n\nEverything in this version is in the ${link}, and in the [README](https://github.com/${REPOSITORY}#readme).\n`;
}

if (require.main === module) {
  try {
    const version = process.argv[2] || require('../package.json').version;
    process.stdout.write(releaseHead(version, fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8')));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

module.exports = { releaseHead, opening };
