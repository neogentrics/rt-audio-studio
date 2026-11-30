'use strict';
// Runs after electron-builder has laid out each app, before it's signed or put in an installer.
//
// The MP3 encoder holds LAME, which is LGPL, so it ships as its own folder outside the app's archive, exactly as it's
// published. electron-builder leaves it outside (asarUnpack), but it also drops the package's README, which says how to
// rebuild LAME, and rewrites its package.json. So the folder is copied again, whole and untouched.
const fs = require('node:fs');
const path = require('node:path');

const ENCODER = path.join('node_modules', '@mediabunny', 'mp3-encoder');

function resourcesDir(appOutDir, platform, name) {
  return platform === 'darwin' ? path.join(appOutDir, `${name}.app`, 'Contents', 'Resources') : path.join(appOutDir, 'resources');
}

exports.default = async function afterPack(context) {
  const resources = resourcesDir(context.appOutDir, context.electronPlatformName, context.packager.appInfo.productFilename);
  const target = path.join(resources, 'app.asar.unpacked', ENCODER);
  if (!fs.existsSync(target)) throw new Error(`The MP3 encoder wasn't left outside the app's archive: ${target}`);
  fs.rmSync(target, { recursive: true });
  fs.cpSync(path.join(context.packager.projectDir, ENCODER), target, { recursive: true });
};

exports.ENCODER = ENCODER;
