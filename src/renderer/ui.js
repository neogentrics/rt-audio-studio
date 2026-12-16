// The suite's side of the window: themes and looks, the theme button, Preferences, the command palette and the toolbar.
import { appCss, FONT_CHOICES } from './shared/theme/brand.js';

const $ = (id) => document.getElementById(id);
const rt = window.rt;
const t = window.t;
const systemDark = matchMedia('(prefers-color-scheme: dark)');
// Customize Theme's colours go in as a constructed stylesheet: the security policy allows no inline styles.
const custom = new CSSStyleSheet();
document.adoptedStyleSheets = [custom];

let ui = null;

function applyTheme() {
  const s = ui.settings;
  // Auto is the suite's Night or Paper, as the computer is set. Every other theme, and each one's tone, is the list's.
  const theme = s.theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : s.theme;
  const tone = ui.themes.themes.find((x) => x.id === theme)?.tone ?? 'light';
  Object.assign(document.documentElement.dataset, { theme, tone, surface: s.surface, colors: s.colorSafe ? 'safe' : 'normal', font: s.font });
  const font = s.brand.bodyFont ? `:root body { font-family: "${s.brand.bodyFont}", var(--font-sans); }` : '';
  custom.replaceSync(`${appCss(s.brand)}\n${font}`);
  // Frosted glass takes on the desk behind it: with a colour of your own for the panels or the desk, the body's cards stay solid.
  document.documentElement.toggleAttribute('data-own-colours', !!(s.brand.panel || s.brand.background));
}

const option = (value, label) => new Option(label, value);
const valuesFor = (setting) => ui.commands.filter((c) => c.id.startsWith(`${setting}:`)).map((c) => [c.id.slice(setting.length + 1), c.label]);

/** One button of the theme pop-up. `home` stays in the page when the buttons are made again, so the focus can go back. */
function choiceButton(home, setting, value, label) {
  const b = document.createElement('button');
  b.textContent = label;
  b.dataset.value = value;
  b.classList.toggle('active', ui.settings[setting] === value);
  b.setAttribute('aria-pressed', String(ui.settings[setting] === value));
  b.addEventListener('click', async () => { await change({ [setting]: value }); home.querySelector(`[data-value="${value}"]`).focus(); });
  return b;
}

/** Three of a theme's colours, as a small picture beside its name (RT Markdown Reader's `.theme-sw`). */
function swatch(colours) {
  const out = document.createElement('span');
  out.className = 'theme-sw';
  out.setAttribute('aria-hidden', 'true');
  // Set through the style object, which the page's content policy allows; an inline style attribute it doesn't.
  for (const [name, value] of [['--sw-desk', colours.desk], ['--sw-page', colours.page], ['--sw-accent', colours.accent]]) out.style.setProperty(name, value);
  return out;
}

/** A theme list, in the list's groups: Auto first, then each group under its name. */
function themeGroupsOf(make) {
  const labels = new Map(valuesFor('theme'));
  return [
    { auto: make('system', labels.get('system')) },
    ...ui.themes.groups.map((g) => ({ group: g, items: ui.themes.themes.filter((x) => x.group === g.id).map((x) => make(x.id, labels.get(x.id), x)) })).filter((g) => g.items.length),
  ];
}

/**
 * The pop-up's themes, laid out as RT Markdown Reader's are: under each group's name, one plain grid of buttons (two to a
 * row, one if a name is long), a small swatch beside each name. Nothing in it scrolls: the pop-up does, as a whole, when the
 * window is too small for it.
 */
function fillThemes() {
  const home = $('themeChoices');
  const grid = (buttons) => {
    const div = document.createElement('div');
    div.className = `seg seg-themes${buttons.some((b) => b.title.length > 14) ? ' one' : ''}`;
    div.append(...buttons);
    return div;
  };
  home.replaceChildren(...themeGroupsOf((value, label, theme) => {
    const b = choiceButton(home, 'theme', value, label);
    b.title = label;
    const name = Object.assign(document.createElement('span'), { className: 'theme-name', textContent: label });
    b.replaceChildren(...(theme ? [swatch(theme.swatch), name] : [name]));
    return b;
  }).flatMap((part) => {
    if (part.auto) return [grid([part.auto])];
    const heading = Object.assign(document.createElement('div'), { className: 'pop-label', id: `themes-${part.group.id}`, textContent: part.group.label });
    const buttons = grid(part.items);
    buttons.setAttribute('role', 'group');
    buttons.setAttribute('aria-labelledby', heading.id);
    return [heading, buttons];
  }));
}

function fillChoices() {
  fillThemes();
  for (const box of document.querySelectorAll('#themePop .seg[data-choice]')) {
    const setting = box.dataset.choice;
    // The pop-up has room for the first four looks. All of them are in Preferences and the command palette.
    const values = setting === 'surface' ? valuesFor(setting).slice(0, 4) : valuesFor(setting);
    box.replaceChildren(...values.map(([value, label]) => choiceButton(box, setting, value, label)));
  }
  for (const select of document.querySelectorAll('#prefs select[data-setting]')) {
    if (select.dataset.setting === 'theme') {
      select.replaceChildren(...themeGroupsOf((value, label) => option(value, label)).map((part) => {
        if (part.auto) return part.auto;
        const group = Object.assign(document.createElement('optgroup'), { label: part.group.label });
        group.append(...part.items);
        return group;
      }));
    } else select.replaceChildren(...valuesFor(select.dataset.setting).map(([v, label]) => option(v, label)));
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

// App Link, in Preferences. The window never turns it on by itself: this is the one switch, and the main process starts and stops it.
let link = null;
function drawLink(state) {
  if (state) link = state;
  if (!link) return;
  $('appLinkOn').checked = link.on;
  $('appLinkState').textContent = `${t(link.on ? 'prefs.appLinkOn' : 'prefs.appLinkOff')}${link.safe ? '' : ` ${t('prefs.appLinkNoStore')}`}`;
  const rows = link.apps.map((app) => {
    const li = document.createElement('li');
    li.dataset.app = app.id;
    const words = app.linked ? t('prefs.appLinkLinked') : app.fits === false ? t('prefs.appLinkNeeds') : t('prefs.appLinkFound');
    li.append(`${app.name}: ${words} `);
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.act = app.linked ? 'unlink' : 'link';
    button.textContent = app.linked ? t('prefs.appLinkUnlink') : t('prefs.appLinkLink');
    button.setAttribute('aria-label', `${button.textContent} ${app.name}`);
    button.disabled = !app.linked && (!app.running || app.fits === false);
    button.addEventListener('click', () => linkAct(app, button.dataset.act));
    li.append(button);
    return li;
  });
  if (link.on && !rows.length) {
    const none = document.createElement('li');
    none.textContent = t('prefs.appLinkNone');
    rows.push(none);
  }
  $('appLinkApps').replaceChildren(...rows);
}
async function linkAct(app, act) {
  $('appLinkNote').textContent = act === 'link' ? t('prefs.appLinkAsking', { name: app.name }) : '';
  const answer = await (act === 'link' ? rt.linkPair(app.id) : rt.linkUnlink(app.id));
  drawLink(answer);
  $('appLinkNote').textContent = answer.error ? t(`prefs.appLinkError.${answer.error}`, { name: app.name }) : act === 'link' ? t('prefs.appLinkDone', { name: app.name }) : '';
}
async function showLink() { drawLink(await rt.linkState()); }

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

// ---- Preferences, in sections ----
// One section shows at a time. Its tab is the one stop in the list of tabs (up and down move between them), and Tab goes on
// into the section. A click outside the window closes it, but only one that began outside too, so a drag that starts on a
// text box and ends past the edge doesn't.

const prefsTabs = () => [...document.querySelectorAll('#prefs [role=tab]')];

export function showPane(name) {
  const tabs = prefsTabs();
  const wanted = tabs.find((tab) => tab.dataset.pane === name) ?? tabs[0];
  for (const tab of tabs) {
    const on = tab === wanted;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $(tab.getAttribute('aria-controls')).hidden = !on;
  }
  $('prefsPanes').scrollTop = 0;
  return wanted;
}

/** Shows the section a control is in, and puts the keyboard on it. A control in a hidden section can't be focused. */
export function focusPref(control) {
  const pane = control?.closest('.prefs-pane');
  if (pane) showPane($(`prefsTab-${pane.id.replace('prefsPane-', '')}`).dataset.pane);
  control?.focus();
}

$('prefs').querySelector('[role=tablist]').addEventListener('keydown', (e) => {
  const tabs = prefsTabs();
  const at = tabs.indexOf(document.activeElement);
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, Home: -at, End: tabs.length - 1 - at }[e.key];
  if (at < 0 || step === undefined) return;
  e.preventDefault();
  const next = tabs[(at + step + tabs.length) % tabs.length];
  showPane(next.dataset.pane);
  next.focus();
});
for (const tab of prefsTabs()) tab.addEventListener('click', () => showPane(tab.dataset.pane));

let pressedOutside = false;
const outside = (e) => { const box = $('prefs').getBoundingClientRect(); return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom; };
$('prefs').addEventListener('pointerdown', (e) => { pressedOutside = e.target === $('prefs') && outside(e); });
$('prefs').addEventListener('click', (e) => { if (e.target === $('prefs') && pressedOutside && outside(e)) $('prefs').close(); pressedOutside = false; });

function openPrefs(focus) {
  showThemePop(false);
  const was = $('prefs').open;
  if (!was) { showPane('appearance'); $('prefs').showModal(); }
  showLink();
  const target = focus ? $(focus) || $('prefs').querySelector(focus) : null;
  if (target) focusPref(target);
  else if (!was) prefsTabs()[0].focus();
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
$('appLinkOn').addEventListener('change', async () => {
  $('appLinkNote').textContent = '';
  drawLink(await rt.linkSet($('appLinkOn').checked));
});
document.addEventListener('rt:words', () => drawLink());
systemDark.addEventListener('change', () => { applyTheme(); window.studio.redraw(); });
rt.onCommand(run);

render(await rt.ui(), true);
await showLink();
await window.studio.start();
document.documentElement.dataset.ready = 'true';

export const settings = () => ui.settings;
export const version = () => ui.version;
export { change };
