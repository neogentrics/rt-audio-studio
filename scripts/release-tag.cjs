'use strict';
// The release workflow's guard. Prints name=<tag> and prerelease=<true|false> for the version in package.json, or fails:
//
//  - only a real version can be published: 0.1.0-alpha.1 (a pre-release) or 1.0.0 (a release), never 0.0.0;
//  - a version with an early part (alpha, beta, rc) is marked a pre-release, so it never becomes GitHub's "latest";
//  - when a pushed tag started the workflow, it has to be v<that version>.
const VERSION = /^(\d+)\.(\d+)\.(\d+)(-(alpha|beta|rc)\.\d+)?$/;

function releaseTag(version, { type, name } = {}) {
  const m = VERSION.exec(version);
  if (!m || (m[1] === '0' && m[2] === '0' && m[3] === '0')) throw new Error(`package.json says ${version}. Only a version like 0.1.0-alpha.1 or 1.0.0 can be published.`);
  const tag = `v${version}`;
  if (type === 'tag' && name !== tag) throw new Error(`The tag is ${name}, but package.json says ${version}.`);
  return tag;
}

if (require.main === module) {
  try {
    const version = require('../package.json').version;
    console.log(`name=${releaseTag(version, { type: process.env.GITHUB_REF_TYPE, name: process.env.GITHUB_REF_NAME })}`);
    console.log(`prerelease=${version.includes('-')}`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

module.exports = { releaseTag };
