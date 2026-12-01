// The suite's side of the window: themes and looks, the theme button, Preferences, the command palette and the toolbar.
import { appCss, FONT_CHOICES } from './shared/theme/brand.js';

const $ = (id) => document.getElementById(id);
const rt = window.rt;
const t = window.t;
const DARK = new Set(['dark', 'forest', 'dusk', 'contrast']);
const systemDark = matchMedia('(prefers-color-scheme: dark)');
// Customize Theme's colours go in as a constructed stylesheet: the security policy allows no inline styles.
const custom = new CSSStyleSheet();
document.adoptedStyleSheets = [custom];

let ui = null;

function applyTheme() {
  const s = ui.settings;
  const theme = s.theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : s.theme;
  Object.assign(document.documentElement.dataset, { theme, tone: DARK.has(theme) ? 'dark' : 'light', surface: s.surface, colors: s.colorSafe ? 'safe' : 'normal', font: s.font });
  const font = s.brand.bodyFont ? `:root body { font-family: "${s.brand.bodyFont}", var(--font-sans); }` : '';
  custom.replaceSync(`${appCss(s.brand)}\n${font}`);
}

const option = (value, label) => new Option(label, value);
const valuesFor = (setting) => ui.commands.filter((c) => c.id.startsWith(`${setting}:`)).map((c) => [c.id.slice(setting.length + 1), c.label]);

function fillChoices() {
  for (const box of document.querySelectorAll('#themePop .seg')) {
    const setting = box.dataset.choice;
    box.replaceChildren(...valuesFor(setting).map(([value, label]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.value = value;
      b.classList.toggle('active', ui.settings[setting] === value);
      b.setAttribute('aria-pressed', String(ui.settings[setting] === value));
      b.addEventListener('click', async () => { await change({ [setting]: value }); box.querySelector(`[data-value="${value}"]`).focus(); });
      return b;
    }));
  }
  for (const select of document.querySelectorAll('#prefs select[data-setting]')) {
    select.replaceChildren(...valuesFor(select.dataset.setting).map(([v, label]) => option(v, label)));
    select.value = ui.settings[select.dataset.setting];
  }
  $('colorSafe').checked = ui.settings.colorSafe;
  $('explainOn').checked = ui.settings.explain;
  for (const input of document.querySelectorAll('[data-brand]')) input.value = ui.settings.brand[input.dataset.brand] || '#3b5bdb';
  $('bodyFont').replaceChildren(option('', t('prefs.themeOwn')), ...FONT_CHOICES.body.map((f) => option(f, f)));
  $('bodyFont').value = ui.settings.brand.bodyFont || '';
  $('language').replaceChildren(option('system', t('prefs.systemLanguage')), ...ui.languages.map((l) => { const o = option(l.code, l.name); o.lang = l.code; o.translate = false; return o; }));
  $('language').value = ui.settings.language;
  $('toolNames').checked = ui.settings.toolNames;
  $('toolSmall').checked = ui.settings.toolSmall;
}

function toolbar() {
  const bar = $('tools');
  const all = new Map([...bar.children].map((b) => [b.dataset.tool, b]));
  for (const b of all.values()) b.hidden = true;
  for (const id of ui.settings.tools) { const b = all.get(id); b.hidden = false; bar.append(b); }
  bar.classList.toggle('names', ui.settings.toolNames);
  bar.classList.toggle('small', ui.settings.toolSmall);
  const order = [...ui.settings.tools, ...[...all.keys()].filter((id) => !ui.settings.tools.includes(id))];
  $('toolList').replaceChildren(...order.map((id) => {
    const name = all.get(id).getAttribute('aria-label');
    const shown = ui.settings.tools.includes(id);
    const li = document.createElement('li');
    const label = document.createElement('label');
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: shown, id: `tool-${id}` });
    box.addEventListener('change', async () => {
      await change({ tools: box.checked ? [...ui.settings.tools, id] : ui.settings.tools.filter((x) => x !== id) });
      $(`tool-${id}`).focus();
    });
    label.append(box, ` ${name}`);
    li.append(label);
    for (const [by, key, sign] of [[-1, 'prefs.moveUp', '↑'], [1, 'prefs.moveDown', '↓']]) {
      const b = document.createElement('button');
      b.textContent = sign;
      b.setAttribute('aria-label', t(key, { name }));
      const at = ui.settings.tools.indexOf(id);
      b.disabled = !shown || at + by < 0 || at + by >= ui.settings.tools.length;
      b.addEventListener('click', () => {
        const next = [...ui.settings.tools];
        [next[at], next[at + by]] = [next[at + by], next[at]];
        change({ tools: next });
      });
      li.append(b);
    }
    return li;
  }));
}

function render(next, first = false) {
  const languageChanged = ui && ui.pack.lang !== next.pack.lang;
  ui = next;
  if (first || languageChanged) t.use(ui.pack);
  applyTheme();
  fillChoices();
  toolbar();
  window.studio.setEffectList(ui.effects);
  window.studio.redraw();
  window.explain.turn(ui.settings.explain);
  window.explain.refresh();
  document.dispatchEvent(new Event('rt:words'));
}

async function change(changes) { render(await rt.setSettings(changes)); }

// ---- The theme button ----

function showThemePop(show) {
  $('themePop').hidden = !show;
  $('themeButton').setAttribute('aria-expanded', String(show));
  if (show) ($('themePop').querySelector('.active') || $('themePop').querySelector('.seg button')).focus();
}

// ---- The command palette ----

let matches = [];
let chosen = 0;

function paletteShow() {
  const words = $('paletteInput').value.replace(/^>/, '').toLowerCase().split(/\s+/).filter(Boolean);
  matches = ui.commands.filter((c) => c.id !== 'palette' && words.every((w) => `${c.group} ${c.label}`.toLowerCase().includes(w)));
  chosen = Math.max(0, Math.min(chosen, matches.length - 1));
  $('paletteList').replaceChildren(...matches.map((c, i) => {
    const b = document.createElement('button');
    b.id = `cmd-${i}`;
    b.dataset.command = c.id;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(i === chosen));
    b.tabIndex = -1;
    const name = document.createElement('span');
    name.textContent = `${c.group}: ${c.label}`;
    const keys = document.createElement('small');
    keys.textContent = c.keys;
    b.append(name, keys);
    b.addEventListener('click', () => { $('palette').close(); run(c.id); });
    return b;
  }));
  $('paletteNone').hidden = matches.length > 0;
  if (matches.length) $('paletteInput').setAttribute('aria-activedescendant', `cmd-${chosen}`);
  else $('paletteInput').removeAttribute('aria-activedescendant');
  $('paletteList').children[chosen]?.scrollIntoView({ block: 'nearest' });
}

$('paletteInput').addEventListener('input', () => { chosen = 0; paletteShow(); });
$('paletteInput').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); chosen = (chosen + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % (matches.length || 1); paletteShow(); }
  if (e.key === 'Enter') { e.preventDefault(); const c = matches[chosen]; if (c) { $('palette').close(); run(c.id); } }
});

// ---- Every command, from wherever it was asked for ----

function openPrefs(focus) {
  showThemePop(false);
  if (!$('prefs').open) $('prefs').showModal();
  (focus ? $(focus) || $('prefs').querySelector(focus) : $('prefs').querySelector('select'))?.focus();
}

const own = {
  palette() { $('paletteInput').value = ''; chosen = 0; paletteShow(); $('palette').showModal(); $('paletteInput').focus(); },
  preferences: () => openPrefs(),
  colorSafe: () => change({ colorSafe: !ui.settings.colorSafe }),
  explain: () => change({ explain: !ui.settings.explain }),
};

const TEXT_BOX = 'input:not([type=checkbox]):not([type=color]), textarea';

export function run(id) {
  if (id === 'tutorial' && document.querySelector('dialog[open]')) return;
  const choice = /^(theme|surface|font):(.+)$/.exec(id);
  // In a text box, undo and redo are for what's typed. (A Mac's menu sends them here.)
  if ((id === 'undoEdit' || id === 'redoEdit') && document.activeElement?.matches(TEXT_BOX)) document.execCommand(id === 'undoEdit' ? 'undo' : 'redo');
  else if (choice) change({ [choice[1]]: choice[2] });
  else if (own[id]) own[id]();
  else if (!document.querySelector('dialog[open]')) window.studio.commands[id]?.();
}
/** Parts added later, such as the Help Center, add their commands here. */
export const addCommands = (more) => Object.assign(own, more);

const SHORTCUTS = { n: 'newProject', o: 'openProject', i: 'import', e: 'export', ',': 'preferences', k: 'palette' };

document.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  const inText = e.target.matches(TEXT_BOX);
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'z' || key === 'y') && !inText) {
    e.preventDefault();
    run(key === 'y' || e.shiftKey ? 'redoEdit' : 'undoEdit');
  } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && SHORTCUTS[e.key.toLowerCase()]) {
    e.preventDefault();
    run(SHORTCUTS[e.key.toLowerCase()]);
  } else if (e.key === 'F1') {
    e.preventDefault();
    run('helpCenter');
  } else if (e.key === 'Escape' && !$('themePop').hidden) {
    showThemePop(false);
    $('themeButton').focus();
  }
});
document.addEventListener('pointerdown', (e) => { if (!$('themePop').hidden && !e.target.closest('#themePop, #themeButton')) showThemePop(false); });
// While a dialog is open, single keys such as R and Space belong to it, not to the take behind it.
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && e.key !== 'F1') e.stopPropagation(); });
$('themePop').addEventListener('keydown', (e) => { if (e.key !== 'Escape' && e.key !== 'F1') e.stopPropagation(); });

$('themeButton').addEventListener('click', () => showThemePop($('themePop').hidden));
$('customize').addEventListener('click', () => openPrefs('[data-brand="accent"]'));
for (const b of $('tools').children) b.addEventListener('click', () => run(b.dataset.tool));
for (const select of document.querySelectorAll('#prefs select[data-setting]')) select.addEventListener('change', () => change({ [select.dataset.setting]: select.value }));
$('colorSafe').addEventListener('change', () => change({ colorSafe: $('colorSafe').checked }));
$('explainOn').addEventListener('change', () => change({ explain: $('explainOn').checked }));
for (const input of document.querySelectorAll('[data-brand]')) input.addEventListener('change', () => change({ brand: { ...ui.settings.brand, [input.dataset.brand]: input.value } }));
$('bodyFont').addEventListener('change', () => change({ brand: { ...ui.settings.brand, bodyFont: $('bodyFont').value } }));
$('brandReset').addEventListener('click', () => change({ brand: {} }));
$('language').addEventListener('change', () => change({ language: $('language').value }));
$('toolNames').addEventListener('change', () => change({ toolNames: $('toolNames').checked }));
$('toolSmall').addEventListener('change', () => change({ toolSmall: $('toolSmall').checked }));
systemDark.addEventListener('change', () => { applyTheme(); window.studio.redraw(); });
rt.onCommand(run);

render(await rt.ui(), true);
await window.studio.start();
document.documentElement.dataset.ready = 'true';

export const settings = () => ui.settings;
export const version = () => ui.version;
export { change };
