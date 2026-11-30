'use strict';
// The suite's installed file (v1.0): installed/rt-audio-studio.json in the App Link folder, which is how the other
// Recon Towers apps find this one. The same format and rules as RT Story Tracker's src/main/installed.js. It holds no
// secrets. Only an installed copy writes it.
const os = require('node:os');
const path = require('node:path');

const PROTOCOL = 1;
const ID = 'rt-audio-studio';
const MAX_PATH = 1024;
const MAX_FILE = 16 * 1024;

/** The per-user folder the suite's apps share, as in RT Markdown Reader's App Link. */
function sharedFolder({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  const base = platform === 'win32' ? env.APPDATA || path.join(home, 'AppData', 'Roaming')
    : platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
      : env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(base, 'Recon Towers', 'app-link');
}

/**
 * What starts the app, which is what the person runs: on a Mac the .app that holds the program, for an AppImage or a
 * Windows portable file that file (not what it unpacked into a temporary folder), else the program.
 */
function launchPathFor({ execPath, appImage, portable, platform = process.platform }) {
  if (platform === 'linux' && appImage) return appImage;
  if (platform === 'win32' && portable) return portable;
  const at = platform === 'darwin' ? execPath.search(/\.app(\/|$)/i) : -1;
  return at >= 0 ? execPath.slice(0, at + 4) : execPath;
}

/**
 * A Mac runs a downloaded app that hasn't been moved from where it landed out of a temporary copy ("App Translocation"),
 * which is gone once it quits. Saying the app is there would be wrong, and would write over a good entry.
 */
const passing = (launch) => /\/AppTranslocation\//.test(launch);

/** Write the file on the first run, and again whenever something in it has changed, such as after an update. */
function writeInstalled(disk, shared, { version, launch }) {
  if (typeof launch !== 'string' || !path.isAbsolute(launch) || launch.length > MAX_PATH || passing(launch)) return false;
  const dir = path.join(shared, 'installed');
  const file = path.join(dir, `${ID}.json`);
  const text = `${JSON.stringify({ id: ID, name: 'RT Audio Studio', version, launch, protocol: PROTOCOL }, null, 2)}\n`;
  try {
    if (disk.readFile(file).toString('utf8') === text) return true;
  } catch { /* not there yet */ }
  disk.mkdir(dir);
  disk.writeFileAtomic(file, text);
  return true;
}

/** A full path on this computer: never one that reaches another computer, such as \\server\share. */
function localPath(file, platform = process.platform) {
  if (typeof file !== 'string' || !file || file.length > MAX_PATH || file.includes('\0')) return false;
  if (platform === 'win32') return /^[a-z]:[\\/]/i.test(file);
  return path.posix.isAbsolute(file) && !file.startsWith('//');
}

/**
 * The suite's rule for the installed list, as RT Markdown Reader reads it: an app counts as installed only while its
 * launch path still exists. A file left behind, by deleting a Mac app or an AppImage or removing a .deb, is ignored, and
 * left alone. Nothing in this app shows the list yet; the tests and the package checks use this to prove the rule.
 */
function readInstalled(disk, shared, { platform = process.platform, exists = (file) => disk.exists(file) } = {}) {
  const dir = path.join(shared, 'installed');
  if (!disk.exists(dir)) return [];
  const found = [];
  for (const name of disk.list(dir).filter((n) => n.endsWith('.json')).slice(0, 100)) {
    let info;
    try {
      if (disk.size(path.join(dir, name)) > MAX_FILE) continue;
      info = JSON.parse(disk.readFile(path.join(dir, name)).toString('utf8'));
    } catch { continue; }
    if (!Number.isInteger(info?.protocol) || info.protocol < 1 || `${info.id}.json` !== name) continue;
    if (!localPath(info.launch, platform) || !exists(info.launch)) continue;
    found.push({ id: info.id, name: String(info.name || info.id), version: String(info.version || ''), launch: info.launch, protocol: info.protocol });
  }
  return found;
}

module.exports = { sharedFolder, launchPathFor, writeInstalled, readInstalled, ID, PROTOCOL };
