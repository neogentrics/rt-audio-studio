'use strict';
// Updates itself (v1.4), with electron-updater, as RT Markdown Reader does:
//
//  - the installed Windows app (the Setup file) and the Linux AppImage look for a newer release shortly after they start
//    and every six hours, download it in the background, and offer Restart to update. If the person quits instead, it's
//    installed then.
//  - the Windows portable file, the .deb, a Mac and a copy run from source don't. They look only when the person chooses
//    Check for Updates (src/core/update.js), and give the download page.
//
// Two things are this app's own. It never restarts while it's recording or writing a file. And electron-updater sends
// with each look a random id that it keeps on the computer: here every copy sends the same blank one instead.
const { offered, early } = require('../core/update');
const { safeLogger } = require('./safe-logger');

const FIRST_LOOK_MS = 8000;
const LOOK_EVERY_MS = 6 * 60 * 60 * 1000;
const NOBODY = '00000000-0000-0000-0000-000000000000';
// Writes to the console, and never throws if that output has gone away (see safe-logger.js).
const log = safeLogger();

/** Whether this copy of the app can replace itself. */
function canSelfUpdate({ platform, env, packaged, supported = true }) {
  // RTAS_NO_UPDATES can only turn updating off. The tests of a built app use it, so that they don't ask GitHub.
  if (!packaged || env.RTAS_NO_UPDATES) return false;
  // An installer that would turn this computer away (system check) is never fetched or run by itself.
  if (platform === 'win32') return supported && !env.PORTABLE_EXECUTABLE_DIR;
  if (platform === 'linux') return !!env.APPIMAGE;
  return false;
}

/**
 * `engine` is electron-updater's autoUpdater, or null for a copy that can't replace itself. `ask` is the look that only
 * finds out and gives a link. `busy` says 'recording', 'busy' (writing or reading a file) or null.
 */
function createUpdater({ version, engine, ask, busy, quit = (then) => then(), onStatus = () => {}, timers = { setTimeout, setInterval, setImmediate } }) {
  // 'idle' | 'downloading' | 'ready' | 'download-failed', and the version that's about.
  let status = { state: 'idle', version: '' };
  let installing = false;
  let onInstallFailed = () => {};
  const say = (state, about = status.version) => { status = { state, version: about }; onStatus(status); };

  if (engine) {
    engine.logger = safeLogger();   // the library's own logger is the console, which can throw on a closed pipe
    engine.autoDownload = true;
    engine.autoInstallOnAppQuit = true;
    engine.allowDowngrade = false;
    engine.allowPrerelease = early(version);
    engine.requestHeaders = { 'x-user-staging-id': NOBODY };
    // Checked here too, whatever the feed says: a finished version is never offered an early one.
    const supported = engine.isUpdateSupported;
    engine.isUpdateSupported = async (info) => offered(version, info.version) && (!supported || supported(info));
    // A later look finds the version that's already waiting: it stays ready.
    engine.on('update-available', (info) => { if (!(status.state === 'ready' && status.version === info.version)) say('downloading', info.version); });
    engine.on('update-downloaded', (info) => say('ready', info.version));
    engine.on('error', (err) => {
      log.error(`Updating: ${err?.message ?? err}`);
      if (installing) { installing = false; onInstallFailed(); say('download-failed'); } else if (status.state === 'downloading') say('download-failed');
    });
  }

  async function look() {
    const found = await engine.checkForUpdates();
    // The download's own failure arrives as an 'error' event above.
    found?.downloadPromise?.catch(() => {});
    return found;
  }

  return {
    selfUpdates: !!engine,
    status: () => status,

    start() {
      if (!engine) return;
      // Not while recording: nothing else should be asking for the disk or the network then. It looks again later.
      const quietly = async () => {
        if (busy() === 'recording') return;
        try { await look(); } catch (err) { log.error(`Updating: ${err?.message ?? err}`); }
      };
      timers.setTimeout(quietly, FIRST_LOOK_MS);
      timers.setInterval(quietly, LOOK_EVERY_MS)?.unref?.();
    },

    /** Check for Updates, as the person chose it: always an answer, with whether this copy replaces itself. */
    async check() {
      if (engine) {
        try {
          const found = await look();
          return found?.isUpdateAvailable ? { ...status, selfUpdates: true } : { state: 'current', version, selfUpdates: true };
        } catch (err) {
          log.error(`Updating: ${err?.message ?? err}`);
          // The release's update files couldn't be read. Asking the other way can still give an answer and a link.
        }
      }
      return { ...(await ask()), selfUpdates: !!engine };
    },

    /** Restart to update. `before` and `failed` run around handing over to the installer. */
    install({ before = () => {}, failed = () => {} } = {}) {
      if (!engine || installing || status.state !== 'ready') return { done: false, why: null };
      const why = busy();
      if (why) return { done: false, why };
      installing = true;
      onInstallFailed = failed;
      // No installer screens on Windows, and the app opens again.
      // The app quits first and the installer starts after it: `quit` takes what to do once it has.
      timers.setImmediate(() => quit(() => { before(); engine.quitAndInstall(true, true); }));
      return { done: true, why: null };
    },
  };
}

module.exports = { createUpdater, canSelfUpdate, NOBODY, FIRST_LOOK_MS, LOOK_EVERY_MS };
