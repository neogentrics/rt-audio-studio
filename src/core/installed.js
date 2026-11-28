'use strict';
// The suite's installed file (v1.0): installed/rt-audio-studio.json in the App Link folder, which is how the other
// Recon Towers apps find this one. The same format and rules as RT Story Tracker's src/main/installed.js. It holds no
// secrets. Only an installed copy writes it.
const os = require('node:os');
const path = require('node:path');

const PROTOCOL = 1;
const ID = 'rt-audio-studio';

/** The per-user folder the suite's apps share, as in RT Markdown Reader's App Link. */
function sharedFolder({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  const base = platform === 'win32' ? env.APPDATA || path.join(home, 'AppData', 'Roaming')
    : platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
      : env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(base, 'Recon Towers', 'app-link');
}

/** What starts the app: on a Mac the .app that holds the program, for an AppImage the AppImage, else the program. */
function launchPathFor({ execPath, appImage, platform = process.platform }) {
  if (appImage) return appImage;
  const at = platform === 'darwin' ? execPath.search(/\.app(\/|$)/i) : -1;
  return at >= 0 ? execPath.slice(0, at + 4) : execPath;
}

/** Write the file on the first run, and again whenever something in it has changed, such as after an update. */
function writeInstalled(disk, shared, { version, launch }) {
  if (typeof launch !== 'string' || !path.isAbsolute(launch) || launch.length > 1024) return false;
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

module.exports = { sharedFolder, launchPathFor, writeInstalled, ID, PROTOCOL };
