'use strict';
// A person's own themes, kept once in the folder the Recon Towers apps share, in `themes/`, one file each, so every app can
// offer them. The file is RT Press's: { "kind": "recon-towers-theme", "format": 1, "name": "…" } and any of "accent",
// "panel", "background" (#rrggbb), "bodyFont", "headingFont", "codeFont". Any program running as this person can write
// there, so every file is read as a stranger's: one that doesn't pass is passed over, and none is ever deleted.
const path = require('node:path');

const KIND = 'recon-towers-theme';
const FORMAT = 1;
const MAX_BYTES = 4096;
const MOST = 200;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const COLOURS = ['accent', 'panel', 'background'];
const FONTS = ['bodyFont', 'headingFont', 'codeFont'];
// How well white or black words have to read on a panel colour for it to work under every look (RT Press measured these).
const PANEL_NEEDS = { white: 6.5, black: 5.3 };
const NOT_A_THEME = 'That isn’t a theme file';

const themeName = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
const fontName = (value) => String(value ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80).trim();
const isColour = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

function panelReads(hex) {
  const channel = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const [white, black] = [1.05 / (light + 0.05), (light + 0.05) / 0.05];
  return white >= black ? white >= PANEL_NEEDS.white : black >= PANEL_NEEDS.black;
}

/** A theme file's text: { name, brand }. Throws when it isn't one, or holds anything but colours and font names. */
function readTheme(text) {
  const refuse = () => { throw new Error(NOT_A_THEME); };
  if (typeof text !== 'string' || text.length > MAX_BYTES) refuse();
  let data;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { refuse(); }
  if (!data || typeof data !== 'object' || data.kind !== KIND || data.format !== FORMAT) refuse();
  if (Object.keys(data).some((key) => !['kind', 'format', 'name', ...COLOURS, ...FONTS].includes(key))) refuse();
  const name = themeName(data.name);
  const brand = {};
  for (const key of COLOURS) {
    if (data[key] === undefined || data[key] === '') continue;
    if (!isColour(data[key])) refuse();
    brand[key] = data[key].toLowerCase();
  }
  for (const key of FONTS) {
    if (!data[key]) continue;
    if (data[key] !== fontName(data[key])) refuse();
    brand[key] = data[key];
  }
  if (!name || !Object.keys(brand).length || (brand.panel && !panelReads(brand.panel))) refuse();
  return { name, brand };
}

const folder = (shared) => path.join(shared, 'themes');

/** [{ id, name, brand }] by name. */
function listThemes(disk, shared) {
  let names = [];
  try { names = disk.list(folder(shared)).filter((n) => n.endsWith('.json') && ID.test(n.slice(0, -5))).sort(); } catch { return []; }
  const found = [];
  for (const file of names) {
    if (found.length >= MOST) break;
    try {
      const at = path.join(folder(shared), file);
      if (disk.size(at) > MAX_BYTES) continue;
      found.push({ id: file.slice(0, -5), ...readTheme(disk.readFile(at).toString('utf8')) });
    } catch { /* not a theme, or one that's refused */ }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Keep a theme for every app. The same name replaces it; another theme's file is never written over. Returns its id. */
function saveTheme(disk, shared, name, brand) {
  const called = themeName(name);
  if (!called) throw new Error('Give the theme a name');
  const data = { kind: KIND, format: FORMAT, name: called };
  for (const key of COLOURS) if (isColour(brand?.[key]) && (key !== 'panel' || panelReads(brand[key]))) data[key] = brand[key].toLowerCase();
  for (const key of FONTS) if (fontName(brand?.[key])) data[key] = fontName(brand[key]);
  if (Object.keys(data).length === 3) throw new Error('Choose a colour or a font before saving a theme');
  const stem = called.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'theme';
  const have = new Map(listThemes(disk, shared).map((t) => [t.id, t.name]));
  let id = stem;
  for (let n = 2; disk.exists(path.join(folder(shared), `${id}.json`)) && have.get(id) !== called; n++) id = `${stem}-${n}`;
  disk.mkdir(folder(shared));
  disk.writeFileAtomic(path.join(folder(shared), `${id}.json`), `${JSON.stringify(data, null, 2)}\n`);
  return id;
}

module.exports = { listThemes, saveTheme, readTheme };
