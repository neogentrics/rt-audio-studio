'use strict';
// Checks what the updater reads against what was built, before anyone gets it. Part of scripts/check-package.cjs, so it
// runs on every build, the release's included. Windows and Linux only: a Mac copy doesn't update itself.
//
//  - latest.yml (latest-linux.yml) says package.json's version, and names an installer that's there, with its size and
//    checksum. A copy that downloads anything else refuses it, so a wrong file would leave everyone on the old version;
//  - on Windows, the installer's .blockmap is there;
//  - the built app looks for updates in this repository's releases, on no channel of its own.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const FEEDS = { win32: 'latest.yml', linux: 'latest-linux.yml' };

function checkUpdateFiles(release, resources, { platform = process.platform, version = require('../package.json').version, publish = require('../package.json').build.publish[0] } = {}) {
  const yaml = require('js-yaml');
  const feed = FEEDS[platform];
  if (!feed) return [];
  const problems = [];
  const read = (file) => (fs.existsSync(file) ? yaml.load(fs.readFileSync(file, 'utf8')) : null);
  const latest = read(path.join(release, feed));
  if (!latest) return [`${feed} wasn't written`];
  if (latest.version !== version) problems.push(`${feed} says ${latest.version}, not ${version}`);
  const installer = path.join(release, String(latest.path));
  if (!fs.existsSync(installer)) problems.push(`${feed} names ${latest.path}, which isn't there`);
  else {
    const bytes = fs.readFileSync(installer);
    const file = latest.files?.find((f) => f.url === latest.path);
    if (file?.size !== bytes.length) problems.push(`${feed} has the wrong size for ${latest.path}`);
    if (file?.sha512 !== crypto.createHash('sha512').update(bytes).digest('base64')) problems.push(`${feed} has the wrong checksum for ${latest.path}`);
    const wanted = platform === 'win32' ? /-Setup\.exe$/ : /\.AppImage$/;
    if (!wanted.test(latest.path)) problems.push(`${feed} would update with ${latest.path}`);
    if (platform === 'win32' && !fs.existsSync(`${installer}.blockmap`)) problems.push(`${latest.path}.blockmap wasn't written`);
  }
  for (const dir of resources) {
    const app = read(path.join(dir, 'app-update.yml'));
    if (!app) { problems.push('the app has no app-update.yml'); continue; }
    for (const key of ['provider', 'owner', 'repo']) if (app[key] !== publish[key]) problems.push(`the app looks for updates with ${key} ${app[key]}, not ${publish[key]}`);
    if (app.channel) problems.push(`the app looks for updates on the channel ${app.channel}`);
  }
  return problems;
}

module.exports = { checkUpdateFiles };
