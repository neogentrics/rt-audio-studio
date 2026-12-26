'use strict';
// The person's settings (v1.0): one small JSON file, replaced in one step. Anything that isn't a value the app knows
// is put back to its default, so a damaged or hand-edited file can't break the app.
const { list, resolveChoice, replaced } = require('./themes');

const THEMES = list.themes.map((theme) => theme.id);
const { LOOKS } = require('./looks');
const { FONTS, resolveFont } = require('./fonts');
const TOOLS = ['newProject', 'openProject', 'import', 'record', 'play', 'helpCenter'];
const HEX = /^#[0-9a-f]{6}$/i;

const DEFAULTS = {
  theme: 'light', mode: 'auto', surface: 'solid', crystal: false, font: 'sans', colorSafe: false, followThemes: true, explain: true, appLink: false, seenVersion: '', brand: {}, language: 'system',
  recent: [], channels: 2, exportPresets: [], tools: TOOLS, toolNames: false, toolSmall: false, tutorial: { done: false, step: 0, offered: false }, firstStartAsked: false,
  speechModel: 'whisper-base',
};

const RECENT = 8;
/** The projects last opened, newest first: a folder and a name, kept by the app only. */
const recentList = (raw) => {
  const out = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    if (typeof r?.dir !== 'string' || !r.dir || r.dir.length > 1000 || out.some((x) => x.dir === r.dir)) continue;
    out.push({ dir: r.dir, name: String(r.name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) });
    if (out.length === RECENT) break;
  }
  return out;
};
/** The list with this project first, and every other project once. */
const remembered = (list, entry) => recentList([entry, ...list]);

const one = (value, list, fallback) => (list.includes(value) ? value : fallback);

/** The person's own export presets: each name once, and only formats and qualities the app writes. */
const exportPresets = (raw) => {
  const out = [];
  for (const p of Array.isArray(raw) ? raw : []) {
    const name = String(p?.name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60);
    if (!name || out.some((x) => x.name === name) || !['wav', 'flac', 'mp3'].includes(p.format)) continue;
    out.push({
      name,
      format: p.format,
      kbps: one(p.kbps, [96, 128, 160, 192, 224, 256, 320], 192),
      sampleRate: one(p.sampleRate, p.format === 'mp3' ? [44100, 48000, 32000] : [0, 44100, 48000], p.format === 'mp3' ? 44100 : 0),
      bits: one(p.bits, p.format === 'wav' ? [24, 16, 32] : [24, 16], 24),
    });
    if (out.length === 20) break;
  }
  return out;
};

function clean(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const brand = {};
  for (const key of ['accent', 'panel', 'background']) if (HEX.test(s.brand?.[key] || '')) brand[key] = s.brand[key];
  if (typeof s.brand?.bodyFont === 'string') {
    const name = s.brand.bodyFont.replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60);
    if (name) brand.bodyFont = name;
  }
  return {
    ...resolveChoice(s.theme, s.mode),      // the theme showing, and light, dark or auto
    surface: one(s.surface, LOOKS, DEFAULTS.surface),
    crystal: s.crystal === true,             // Crystal's blue version; it only shows with Crystal
    font: resolveFont(s.font),
    colorSafe: s.colorSafe === true,
    followThemes: s.followThemes !== false,   // theme, look and colour-safe change together with linked apps
    seenVersion: /^\d+\.\d+\.\d+$/.test(s.seenVersion ?? '') ? s.seenVersion : '',   // the version last shown What's new, kept by the app only
    appLink: s.appLink === true,              // off until the person turns it on, and only ever by choosing to
    recent: recentList(s.recent),
    channels: s.channels === 1 ? 1 : 2,       // what a new project records in: stereo unless mono is chosen
    exportPresets: exportPresets(s.exportPresets),
    explain: s.explain !== false,            // on unless it's been turned off
    brand,
    language: one(s.language, ['system', 'en', 'es', 'fr', 'de'], 'system'),
    tools: Array.isArray(s.tools) ? [...new Set(s.tools.filter((t) => TOOLS.includes(t)))] : [...TOOLS],
    toolNames: s.toolNames === true,
    toolSmall: s.toolSmall === true,
    firstStartAsked: s.firstStartAsked === true,
    speechModel: /^whisper-[a-z0-9-]{1,30}$/.test(s.speechModel ?? '') ? s.speechModel : DEFAULTS.speechModel,   // one that isn't known means the default
    tutorial: {
      done: s.tutorial?.done === true,
      offered: s.tutorial?.offered === true,
      step: Number.isInteger(s.tutorial?.step) && s.tutorial.step >= 0 && s.tutorial.step < 20 ? s.tutorial.step : 0,
    },
  };
}

class Settings {
  constructor(disk, file) {
    this.disk = disk;
    this.file = file;
    let raw = null;
    try { raw = JSON.parse(disk.readFile(file).toString('utf8')); } catch { /* the first run, or unreadable */ }
    this.fresh = raw === null;                 // no settings yet: a first run, not an update
    this.value = clean(raw);
    // Colours a release took out are told of once: what is saved from here on is the name they have now.
    this.moved = replaced(raw?.theme);
    // A theme saved under an older name, or before there was a mode, is kept the way it is read now.
    if (raw?.theme !== undefined && (raw.theme !== this.value.theme || raw.mode !== this.value.mode)) this.save();
  }

  set(changes) {
    const next = { ...this.value, ...changes };
    // A theme chosen by name alone brings its own light or dark with it.
    if ('theme' in changes && !('mode' in changes)) delete next.mode;
    this.value = clean(next);
    this.save();
    return this.value;
  }

  save() {
    try { this.disk.writeFileAtomic(this.file, `${JSON.stringify(this.value, null, 2)}\n`); } catch { /* kept until the app closes */ }
  }
}

module.exports = { Settings, clean, recentList, remembered, THEMES, LOOKS, FONTS, TOOLS };
