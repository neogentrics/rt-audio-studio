// The suite's side of the window: themes and looks, the theme button, Preferences, the command palette and the toolbar.
import { appCss, FONT_CHOICES } from './shared/theme/brand.js';
import { mountPicker, applyChoice, followSystem, systemTone } from './shared/theme/picker.js';
import { mountThemeButton } from './shared/theme/theme-button.js';
import { createUserFonts } from './shared/theme/fonts-user.js';

const $ = (id) => document.getElementById(id);
const rt = window.rt;
const t = window.t;
// Customize Theme's colours go in as a constructed stylesheet: the security policy allows no inline styles.
const custom = new CSSStyleSheet();
document.adoptedStyleSheets = [custom];

let ui = null;

/**
 * The shared lists with this app's words on the names we have them for (the picker draws from these). Colours, looks and
 * typefaces come from the lists the theme ships, and a name with no words of ours here keeps the list's own.
 */
function listsOf() {
  const labelled = (setting) => new Map(valuesFor(setting));
  const themeNames = labelled('theme');
  const lookNames = labelled('surface');
  const fontNames = labelled('font');
  const { themes, looks, fonts } = ui.shared;
  return {
    themes: { ...themes, groups: ui.themes.groups, families: themes.families.map((x) => ({ ...x, label: themeNames.get(x.id) ?? x.label })) },
    looks: { ...looks, looks: looks.looks.map((x) => ({ ...x, label: lookNames.get(x.id) ?? x.label })) },
    fonts: { ...fonts, defaults: fonts.defaults.map((x) => ({ ...x, label: fontNames.get(x.id) ?? x.label })) },
  };
}

// Added fonts are kept by the main process, in this app's own data folder, and put back before the first screen.
const userFonts = createUserFonts({ storage: window.reconFonts });
await userFonts.loadAll();

function applyTheme() {
  const s = ui.settings;
  const { themes, looks } = listsOf();
  // In Auto this shows the light or the dark version, as the computer is set.
  applyChoice(document.documentElement, pickerChoice(), { themes, looks }, userFonts);
  document.documentElement.dataset.colors = s.colorSafe ? 'safe' : 'normal';
  const font = s.brand.bodyFont ? `:root body { font-family: "${s.brand.bodyFont}", var(--font-sans); }` : '';
  custom.replaceSync(`${appCss(s.brand)}\n${font}`);
  // Frosted glass takes on the desk behind it: with a colour of your own for the panels or the desk, the body's cards stay solid.
  document.documentElement.toggleAttribute('data-own-colours', !!(s.brand.panel || s.brand.background));
}

const option = (value, label) => new Option(label, value);
const valuesFor = (setting) => ui.commands.filter((c) => c.id.startsWith(`${setting}:`)).map((c) => [c.id.slice(setting.length + 1), c.label]);

// ---- The picker: colours, look and typeface, each chosen on its own (recon-theme's picker.js) ----

const pickers = [];        // the Theme button's pop-up, and one in Preferences
let fontsSeen = '';
const pickerChoice = () => ({ theme: ui.settings.theme, mode: ui.settings.mode, look: ui.settings.surface, crystal: ui.settings.crystal, font: ui.settings.font });

/** The picker's own words, in the person's language. How an added font is licensed, and which formats it takes, are the theme's own words. */
const pickerWords = () => ({
  mode: t('prefs.pickerMode'), modeHint: t('prefs.pickerModeHint'), light: t('prefs.mode.light'), dark: t('prefs.mode.dark'), auto: t('prefs.mode.auto'),
  colours: t('prefs.pickerColours'), coloursHint: t('prefs.pickerColoursHint'), looks: t('prefs.pickerLooks'), looksHint: t('prefs.pickerLooksHint'),
  flatHint: t('prefs.pickerFlatHint'), fonts: t('prefs.pickerFonts'), fontsHint: t('prefs.pickerFontsHint'), themeOwn: t('prefs.themeOwn'), themeOwnNote: t('prefs.pickerThemeOwnNote'),
  easier: t('prefs.pickerEasier'), yourFonts: t('prefs.pickerYourFonts'), addFont: t('prefs.pickerAddFont'), remove: t('prefs.pickerRemove'), selected: t('prefs.pickerSelected'),
});

const pickerOptions = () => ({
  ...listsOf(), userFonts, choice: pickerChoice(),
  onChange: (c) => change({ theme: c.theme, mode: c.mode, surface: c.look, crystal: c.crystal, font: c.font }),
});

/** What this app adds to a picker once it is drawn: its eyes, and a name for the hidden file chooser. */
function dressPicker(host) {
  // Each of its sections has one eye, and covers the controls in it.
  for (const [section, key] of [['mode', 'lightDark'], ['colours', 'theme'], ['looks', 'look'], ['fonts', 'typeface']]) {
    const box = host.querySelector(`[data-sec="${section}"]`);
    box.dataset.explainedBy = key;
    box.querySelector('h3').dataset.explain = key;
  }
  // The picker's file chooser is hidden, and "Add a font…" is the button that opens it; the chooser is named all the same.
  host.querySelector('.rt-file')?.setAttribute('aria-label', t('prefs.pickerAddFont'));
  window.explain.attach(host);
  // The pop-up is drawn when first opened, after every other eye has its name: these get theirs now.
  window.explain.refresh();
}

// The Theme button, the same in every app (the theme's theme-button.js). It draws its picker when first opened.
let themeButton = null;
function mountTheme() {
  if (themeButton) {
    $('themeExtraHome').append($('themeExtra'));
    themeButton.destroy();
  }
  const button = $('themeButton');
  delete button.dataset.tip;
  themeButton = mountThemeButton(button, { ...pickerOptions(), text: { ...pickerWords(), button: t('prefs.themeWord'), tip: t('prefs.themeButton'), close: t('prefs.close') } });
  const { popup } = themeButton;
  popup.id = 'themePop';
  popup.setAttribute('aria-label', t('prefs.themeButton'));
  // Runs after the theme's own listener, which draws the picker the first time.
  let dressed = false;
  popup.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open' || dressed) return;
    dressed = true;
    popup.querySelector('.rt-themepop-body').append($('themeExtra'));
    dressPicker(popup);
  });
  // Single keys belong to the pop-up while it's open, as to a dialog. Esc among them: the take behind it would take Esc for
  // "clear the selection", and the pop-up would stay open.
  popup.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && e.key !== 'F1') e.stopPropagation(); });
  // The button's own name on hovering, unless the tips are turned off.
  if (ui.settings.explain) button.title = t('prefs.themeButton');
}

function mountPickers() {
  mountTheme();
  const host = $('prefsPicker');
  pickers.length = 0;
  pickers.push(themeButton, mountPicker(host, { ...pickerOptions(), text: pickerWords() }));
  dressPicker(host);
}

/** A font added in one picker shows in the other. The list is redrawn only when it has changed, so the keyboard keeps its place. */
async function syncFonts() {
  const now = JSON.stringify((await userFonts.list()).map((f) => f.id));
  if (now === fontsSeen) return;
  fontsSeen = now;
  await Promise.all(pickers.map((p) => p.refreshFonts()));
}

// A colour box left to the theme shows the colour in use, not a stand-in (#71). The themes write their colours in several
// ways (hex, oklch, see-through) and a box takes only #rrggbb, so a probe takes the colour and a one-pixel canvas reads it.
// (--accent-fill is set only once a button colour has been chosen: until then the main buttons wear --accent.)
const THEME_TOKEN = { accent: '--accent', panel: '--chrome', background: '--desk' };
function inUse(token) {
  const probe = document.body.appendChild(document.createElement('span'));
  probe.style.color = `var(${token})`;
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = getComputedStyle(probe).color;
  probe.remove();
  ctx.fillRect(0, 0, 1, 1);
  return `#${[...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

function fillChoices(rebuild) {
  if (rebuild) mountPickers();
  else { for (const p of pickers) p.update(pickerChoice()); syncFonts(); }
  $('colorSafe').checked = ui.settings.colorSafe;
  $('followThemes').checked = ui.settings.followThemes;
  showThemes().catch((err) => console.error(err.message));
  $('explainOn').checked = ui.settings.explain;
  $('prefChannels').value = String(ui.settings.channels);
  showMics();
  for (const input of document.querySelectorAll('[data-brand]')) input.value = ui.settings.brand[input.dataset.brand] || inUse(THEME_TOKEN[input.dataset.brand]);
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

let moved = null;
function showMoved() {
  $('themeMoved').hidden = !moved;
  if (!moved) return;
  const now = valuesFor('theme').find(([id]) => id === moved.family)?.[1] ?? moved.family;
  $('themeMoved').querySelector('span').textContent = t('prefs.themeMoved', { old: t(`prefs.was.${moved.from}`), new: now });
}
$('themeMovedClose').addEventListener('click', () => { moved = null; showMoved(); $('themeButton').focus(); });

function render(next, first = false) {
  // A podcast has words of its own, so moving to or from one redraws them as a change of language does.
  const languageChanged = ui && (ui.pack.lang !== next.pack.lang || ui.pack.podcast !== next.pack.podcast);
  // Colours a release took out are told of once, at the first screen.
  if (first && next.moved) moved = next.moved;
  ui = next;
  if (first || languageChanged) t.use(ui.pack);
  // The one switch turns off every tip: the i buttons, and the names shown on hovering.
  for (const el of document.querySelectorAll('[data-t-title]')) {
    if (ui.settings.explain) el.title = t(el.dataset.tTitle); else el.removeAttribute('title');
  }
  applyTheme();
  fillChoices(first || languageChanged);
  showMoved();
  toolbar();
  window.studio.setEffectList(ui.effects);
  window.studio.prefer(ui.settings.channels);
  window.studio.ownExportPresets(ui.settings.exportPresets);
  window.studio.redraw();
  window.explain.turn(ui.settings.explain);
  window.explain.refresh();
  document.dispatchEvent(new Event('rt:words'));
}

async function change(changes) { render(await rt.setSettings(changes)); }

// The person's own themes, which every Recon Towers app offers. `themes` is the list when the caller already has it.
async function showThemes(themes) {
  const list = themes ?? await rt.themesList();
  $('sharedTheme').replaceChildren(option('', t(list.length ? 'prefs.themesChoose' : 'prefs.themesNone')), ...list.map((one) => { const o = option(one.id, one.name); o.translate = false; return o; }));
  $('sharedTheme').value = '';
}
const themeFailed = (err) => { $('themeNote').textContent = t.message(String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); };
$('sharedTheme').addEventListener('change', async () => { $('themeNote').textContent = ''; if ($('sharedTheme').value) render(await rt.themeUse($('sharedTheme').value)); });
$('saveTheme').addEventListener('click', async () => {
  $('themeNote').textContent = '';
  try {
    await showThemes(await rt.themeSave($('themeName').value));
    $('themeName').value = '';
    $('themeNote').textContent = t('prefs.themeKept');
  } catch (err) { themeFailed(err); }
});
$('loadTheme').addEventListener('click', async () => {
  $('themeNote').textContent = '';
  try { const next = await rt.themeLoad(); if (next) render(next); } catch (err) { themeFailed(err); }
});
$('followThemes').addEventListener('change', () => change({ followThemes: $('followThemes').checked }));
// A linked app changed the look.
rt.onAsk(async (what) => { if (what === 'appearance') render(await rt.ui()); });
$('prefChannels').addEventListener('change', () => change({ channels: Number($('prefChannels').value) }));
$('prefMic').addEventListener('change', () => window.studio.chooseMic($('prefMic').value));
document.addEventListener('rt:prefer', (e) => change(e.detail));
async function showMics() {
  const { options, value } = await window.studio.microphones();
  $('prefMic').replaceChildren(...options.map(([v, text]) => option(v, text)));
  $('prefMic').value = value;
}
// Another project, or another kind of one: the menus, the palette and the words follow it.
document.addEventListener('rt:kind', async () => render(await rt.ui()));

// ---- The theme button ----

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
  // The picker is not a control: the keyboard goes to what is chosen in it.
  (control?.matches('#prefsPicker') ? control.querySelector('.rt-opt[aria-checked="true"]') : control)?.focus();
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
  themeButton.close();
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

/** A colour family keeps light, dark or auto, and light, dark or auto keeps the family. */
function chooseColours(what, value) {
  const { themes } = listsOf();
  const now = themes.themes.find((x) => x.id === ui.settings.theme);
  const family = themes.families.find((f) => f.id === (what === 'theme' ? value : now.family));
  const mode = what === 'mode' ? value : ui.settings.mode;
  if (family) change({ theme: family[mode === 'auto' ? systemTone() : mode], mode });
}

export function run(id) {
  if (id === 'tutorial' && document.querySelector('dialog[open]')) return;
  const choice = /^(theme|mode|surface|font):(.+)$/.exec(id);
  // In a text box, undo and redo are for what's typed. (A Mac's menu sends them here.)
  if ((id === 'undoEdit' || id === 'redoEdit') && document.activeElement?.matches(TEXT_BOX)) document.execCommand(id === 'undoEdit' ? 'undo' : 'redo');
  else if (choice?.[1] === 'theme' || choice?.[1] === 'mode') chooseColours(choice[1], choice[2]);
  else if (choice) change({ [choice[1]]: choice[2] });
  else if (own[id]) own[id]();
  else if (!document.querySelector('dialog[open]')) {
    window.Tabs?.show(id);
    window.studio.commands[id]?.();
  }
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
  }
});
// While a dialog is open, single keys such as R and Space belong to it, not to the take behind it.
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && e.key !== 'F1') e.stopPropagation(); });

$('customize').addEventListener('click', () => openPrefs('[data-brand="accent"]'));
for (const b of [...$('tools').children, $('exportTool')]) b.addEventListener('click', () => run(b.dataset.tool));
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
followSystem(() => { applyTheme(); fillChoices(false); window.studio.redraw(); });
rt.onCommand(run);

render(await rt.ui(), true);
await showLink();
await window.studio.start();
document.documentElement.dataset.ready = 'true';

export const settings = () => ui.settings;
export const version = () => ui.version;
export { change };
