'use strict';
// The app's words (v1.0): one table per feature in src/words/, each line holding English, Spanish, French and German
// side by side. Product names are written as {app}, {lame} and so on, and filled in here, so no translation can change
// them. The window and the main process both get their words from here.
const path = require('node:path');

const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
];
const RIGHT_TO_LEFT = new Set(['ar', 'he', 'fa', 'ur']);     // none shipped yet; the layout is ready for one
const FEATURES = ['app', 'menu', 'project', 'record', 'listen', 'edit', 'retake', 'guests', 'transcript', 'compare', 'prompter', 'effects', 'chapters', 'book', 'export', 'prefs', 'help', 'tutorial', 'about', 'show', 'episode', 'check', 'start', 'tabs', 'workas', 'explain', 'errors'];
const PRODUCTS = {
  app: 'RT Audio Studio', company: 'Recon Towers', applink: 'App Link', lame: 'LAME (lame.sourceforge.io)',
  github: 'GitHub', site: 'recontowers.com', acx: 'ACX',
};

function load(disk, dir = path.join(__dirname, '..', 'words')) {
  return Object.fromEntries(FEATURES.map((f) => [f, JSON.parse(disk.readFile(path.join(dir, `${f}.json`)).toString('utf8'))]));
}

/** The language to use: the one chosen, or the system's if it's one of ours, else English. */
function pickLanguage(setting, systemLocale = '') {
  const has = (code) => LANGUAGES.some((l) => l.code === code);
  if (has(setting)) return setting;
  const base = String(systemLocale).toLowerCase().split(/[-_]/)[0];
  return has(base) ? base : 'en';
}

/** The words a podcast uses in place of a book's: segments for chapters, intro and outro for the credits. */
const loadPodcast = (disk, dir = path.join(__dirname, '..', 'words')) => JSON.parse(disk.readFile(path.join(dir, 'segment.json')).toString('utf8'));

/** One language as { 'feature.key': text }, with product names filled in. `over` replaces lines by their full key. */
function flatten(tables, lang, over = {}) {
  const at = Math.max(0, LANGUAGES.findIndex((l) => l.code === lang));
  const out = {};
  for (const [feature, table] of Object.entries(tables)) {
    for (const [key, row] of Object.entries(table)) {
      out[`${feature}.${key}`] = row[at].replace(/\{(\w+)\}/g, (whole, name) => PRODUCTS[name] ?? whole);
    }
  }
  for (const [key, row] of Object.entries(over)) out[key] = row[at].replace(/\{(\w+)\}/g, (whole, name) => PRODUCTS[name] ?? whole);
  return out;
}

const direction = (lang) => (RIGHT_TO_LEFT.has(lang) ? 'rtl' : 'ltr');

module.exports = { LANGUAGES, FEATURES, PRODUCTS, load, loadPodcast, pickLanguage, flatten, direction };
