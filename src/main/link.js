'use strict';
// App Link in the running app: the switch, the keys, and the questions to the person. The protocol itself is
// src/core/app-link.js and has no Electron in it. Everything here follows one rule: nothing listens, and no endpoint is
// published, until the person turns App Link on, and turning it off stops it again.
const path = require('node:path');
const { appById } = require('../core/suite-apps');
const { AppLink, LinkError } = require('../core/app-link');
const { LinkStore } = require('../core/links');

const PRE_ANSWER_MS = 3 * 60 * 1000;

/** The only argument this app takes from another: `--link-all`, or `--link-all=<the asking app's id>`. Nothing else is read. */
function linkAllFrom(argv) {
  for (const arg of Array.isArray(argv) ? argv : []) {
    const match = /^--link-all(?:=([a-z0-9][a-z0-9-]{0,63}))?$/.exec(String(arg));
    if (match) return { asked: true, id: match[1] && appById(match[1]) ? match[1] : '' };
  }
  return { asked: false, id: '' };
}

/**
 * `electron` is { app, dialog, safeStorage }. `say(key, values)` gives words in the person's language. `answer` is only for
 * the tests of the app run from its source: it answers the questions in place of a person, so they can run unattended.
 */
function createLinking({ electron, disk, settings, say, window, folder, answer = null, open = null, appearance = null }) {
  const { app, dialog, safeStorage } = electron;
  // Under test, and never in a built app, keys are kept as they are: CI's computers have no keychain to ask.
  const crypt = answer?.plainKeys
    ? { safe: () => true, encrypt: (text) => Buffer.from(text), decrypt: (bytes) => bytes.toString('utf8') }
    : {
      safe: () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text'),
      encrypt: (text) => safeStorage.encryptString(text),
      decrypt: (bytes) => safeStorage.decryptString(bytes),
    };
  const store = new LinkStore({ disk, file: path.join(app.getPath('userData'), 'app-link-keys.bin'), crypt });
  let preAnswered = null;     // { id, until }: the person said yes to Link all's question for this app just now

  const parent = () => { const win = window(); return win && !win.isDestroyed() ? win : undefined; };
  const question = async ({ message, detail, yes, no }) => {
    if (answer) return answer.answer === 'yes';
    const win = parent();
    win?.show();
    // "Not now" is the one Enter chooses, so a key press can't link an app.
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: [yes, no], defaultId: 1, cancelId: 1, message, detail, noLink: true });
    return r.response === 0;
  };

  const link = new AppLink({
    folder, dataDir: app.getPath('userData'), version: app.getVersion(), store, disk, open, appearance,
    ask: async ({ id, name }) => {
      if (preAnswered && preAnswered.id === id && Date.now() < preAnswered.until) { preAnswered = null; return true; }
      return question({ message: say('prefs.linkAskTitle', { name }), detail: say('prefs.linkAskDetail', { name }), yes: say('prefs.linkYes'), no: say('prefs.linkNo') });
    },
  });

  /** The switch. On starts listening and publishes the endpoint; off stops and takes it away. Returns the state. */
  async function set(on) {
    if (on === true) {
      if (!link.running) await link.start();
    } else if (link.running) {
      await link.stop();
    }
    settings.set({ appLink: on === true });
    return state();
  }

  /**
   * What the window shows. With App Link off, nothing is asked of any other app, and nothing is asked of the system's key storage
   * either: on a Mac that is the Keychain, which can put a question to the person, so it waits for the switch.
   */
  async function state() {
    const on = settings.value.appLink && link.running;
    if (!on) return { on: false, safe: true, apps: [] };
    return { on, safe: store.safe(), apps: await link.list() };
  }

  /**
   * Link all started this app (`--link-all`). With App Link off, nothing can link until the person turns it on, so ask once.
   * Their yes both turns it on and answers the asking app's own question for it, so one click links it, and never silently.
   */
  async function linkAllAsked({ id }) {
    if (link.running) return false;
    const name = id ? appById(id).name : say('prefs.linkAnotherApp');
    const yes = await question({ message: say('prefs.linkAllTitle', { name }), detail: say('prefs.linkAllDetail', { name }), yes: say('prefs.linkAllYes'), no: say('prefs.linkNo') });
    if (!yes) return false;
    if (id) preAnswered = { id, until: Date.now() + PRE_ANSWER_MS };
    await set(true);
    return true;
  }

  return {
    link,
    set,
    state,
    linkAllAsked,
    tell: async (method, params) => { if (settings.value.appLink && link.running) await link.tellLinked(method, params); },
    start: async () => { if (settings.value.appLink) await link.start(); },
    stop: () => link.stop(),
    pair: async (id) => { await link.pairWith(String(id)); return state(); },
    unlink: async (id) => { await link.unlink(String(id)); return state(); },
  };
}

module.exports = { createLinking, linkAllFrom, LinkError };
