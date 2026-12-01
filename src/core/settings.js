'use strict';
// The person's settings (v1.0): one small JSON file, replaced in one step. Anything that isn't a value the app knows
// is put back to its default, so a damaged or hand-edited file can't break the app.
const THEMES = ['system', 'light', 'sepia', 'dark', 'mist', 'forest', 'dusk', 'blue', 'red', 'yellow', 'contrast'];
const LOOKS = ['solid', 'metallic', 'glass'];
const FONTS = ['sans', 'serif', 'mono'];
const TOOLS = ['newProject', 'openProject', 'import', 'record', 'play', 'export', 'helpCenter'];
const HEX = /^#[0-9a-f]{6}$/i;

const DEFAULTS = {
  theme: 'system', surface: 'solid', font: 'sans', colorSafe: false, explain: true, brand: {}, language: 'system',
  tools: TOOLS, toolNames: false, toolSmall: false, tutorial: { done: false, step: 0, offered: false },
};

const one = (value, list, fallback) => (list.includes(value) ? value : fallback);

function clean(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const brand = {};
  for (const key of ['accent', 'panel', 'background']) if (HEX.test(s.brand?.[key] || '')) brand[key] = s.brand[key];
  if (typeof s.brand?.bodyFont === 'string') {
    const name = s.brand.bodyFont.replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60);
    if (name) brand.bodyFont = name;
  }
  return {
    theme: one(s.theme, THEMES, DEFAULTS.theme),
    surface: one(s.surface, LOOKS, DEFAULTS.surface),
    font: one(s.font, FONTS, DEFAULTS.font),
    colorSafe: s.colorSafe === true,
    explain: s.explain !== false,            // on unless it's been turned off
    brand,
    language: one(s.language, ['system', 'en', 'es', 'fr', 'de'], 'system'),
    tools: Array.isArray(s.tools) ? [...new Set(s.tools.filter((t) => TOOLS.includes(t)))] : [...TOOLS],
    toolNames: s.toolNames === true,
    toolSmall: s.toolSmall === true,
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
    this.value = clean(raw);
  }

  set(changes) {
    this.value = clean({ ...this.value, ...changes });
    try { this.disk.writeFileAtomic(this.file, `${JSON.stringify(this.value, null, 2)}\n`); } catch { /* kept until the app closes */ }
    return this.value;
  }
}

module.exports = { Settings, clean, THEMES, LOOKS, FONTS, TOOLS };
