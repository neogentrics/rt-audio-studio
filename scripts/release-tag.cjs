'use strict';
// The release workflow's guard. Prints name=<tag> for the version in package.json, or fails:
//
//  - only an early version (0.1.0-alpha.1) can be published, because the workflow marks everything a pre-release;
//  - when a pushed tag started the workflow, it has to be v<that version>.
//
// So running it by hand while the version is still 0.0.0 publishes nothing.
const EARLY = /^\d+\.\d+\.\d+-(alpha|beta|rc)\.\d+$/;

function releaseTag(version, { type, name } = {}) {
  if (!EARLY.test(version)) throw new Error(`package.json says ${version}. Only a version like 0.1.0-alpha.1 can be published as a pre-release.`);
  const tag = `v${version}`;
  if (type === 'tag' && name !== tag) throw new Error(`The tag is ${name}, but package.json says ${version}.`);
  return tag;
}

if (require.main === module) {
  try {
    console.log(`name=${releaseTag(require('../package.json').version, { type: process.env.GITHUB_REF_TYPE, name: process.env.GITHUB_REF_NAME })}`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

module.exports = { releaseTag };
