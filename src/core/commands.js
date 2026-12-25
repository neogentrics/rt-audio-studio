'use strict';
// Every command, once. The menus, the command palette (Ctrl+K) and the toolbar are all made from this list, so a
// command added here can be run by name.
const { list: looks } = require('./looks');
const { list: fonts, THEME_OWN } = require('./fonts');
const { list, MODES, familyOf } = require('./themes');
const { ORDER } = require('./effects');

// [id, menu, words key, keys shown beside it]. null ends a group.
const COMMANDS = [
  ['newProject', 'file', 'menu.newProject', 'CmdOrCtrl+N'],
  ['openProject', 'file', 'menu.openProject', 'CmdOrCtrl+O'],
  ['closeProject', 'file', 'menu.closeProject'],
  null,
  ['import', 'file', 'menu.import', 'CmdOrCtrl+I'],
  ['export', 'file', 'menu.export', 'CmdOrCtrl+E'],
  null,
  ['preferences', 'file', 'menu.preferences', 'CmdOrCtrl+,'],
  ['undoEdit', 'edit', 'edit.undo', 'CmdOrCtrl+Z'],
  ['redoEdit', 'edit', 'edit.redo', 'CmdOrCtrl+Shift+Z'],
  null,
  ['setIn', 'edit', 'edit.setIn', 'I'],
  ['setOut', 'edit', 'edit.setOut', 'O'],
  ['clearSel', 'edit', 'edit.clearSel', 'Esc'],
  null,
  ['cutAudio', 'edit', 'edit.cut', 'X'],
  ['pasteAudio', 'edit', 'edit.paste', 'V'],
  ['deleteSel', 'edit', 'edit.delete', 'Delete'],
  ['trimSel', 'edit', 'edit.trim', 'T'],
  ['fadeAll', 'edit', 'edit.fadeAll'],
  ['fadeOne', 'edit', 'edit.fadeOne'],
  ['record', 'take', 'menu.record', 'R'],
  null,
  ['play', 'take', 'menu.play', 'Space'],
  ['back', 'take', 'menu.back', 'Left'],
  ['forward', 'take', 'menu.forward', 'Right'],
  ['toStart', 'take', 'menu.toStart', 'Home'],
  ['toEnd', 'take', 'menu.toEnd', 'End'],
  ['jumpTo', 'take', 'menu.jumpTo', 'J'],
  null,
  ['mark', 'take', 'retake.mark', 'M'],
  ['backSentence', 'take', 'retake.backSentence', 'B'],
  ['retake', 'take', 'retake.retake', 'Shift+R'],
  ['goBack', 'take', 'retake.goBack'],
  null,
  ['roomRecord', 'take', 'retake.roomRecord'],
  ['fillRoom', 'take', 'retake.fill'],
  ['useRoom', 'take', 'retake.useRoom'],
  ['findPauses', 'take', 'retake.find'],
  ['setAllPauses', 'take', 'retake.setAll'],
  ['palette', 'view', 'menu.palette', 'CmdOrCtrl+K'],
  ['prompter', 'view', 'menu.prompter'],
  null,
  ['zoomIn', 'view', 'menu.zoomIn', '+'],
  ['zoomOut', 'view', 'menu.zoomOut', '-'],
  ['zoomAll', 'view', 'menu.zoomAll', '0'],
  ['hearBefore', 'effects', 'effects.hearBefore', 'A'],
  null,
  ...ORDER.map((name) => [`fx_${name}`, 'effects', `effects.${name}`]),
  null,
  ['fxClear', 'effects', 'effects.clear'],
  ['levels', 'effects', 'effects.levels'],
  null,
  ['recipeSave', 'effects', 'effects.recipeSave'],
  ['recipeApply', 'effects', 'effects.recipeApply'],
  ['recipeApplyAll', 'effects', 'effects.recipeApplyChapters'],
  ['recipeDelete', 'effects', 'effects.recipeDelete'],
  ['newChapter', 'book', 'chapters.new'],
  ['renameChapter', 'book', 'chapters.rename'],
  ['chapterUp', 'book', 'chapters.up'],
  ['chapterDown', 'book', 'chapters.down'],
  ['addToChapter', 'book', 'chapters.add'],
  ['takeOutOfChapter', 'book', 'chapters.takeOut'],
  ['joinChapter', 'book', 'chapters.join'],
  ['deleteChapter', 'book', 'chapters.delete'],
  null,
  ['markChapter', 'book', 'chapters.mark', 'C'],
  ['splitHere', 'book', 'chapters.splitHere'],
  ['splitAtMarks', 'book', 'chapters.splitMarks'],
  null,
  ['bookDetails', 'book', 'book.title'],
  ['exportChapters', 'book', 'book.export'],
  ['checkAcx', 'book', 'check.title'],
  ['chooseCover', 'book', 'book.coverChoose'],
  ['exportAudiobook', 'book', 'book.audiobookExport'],
  ['newShow', 'show', 'menu.newShow'],
  ['newEpisode', 'show', 'menu.newEpisode'],
  null,
  ['introChoose', 'show', 'show.introChoose'],
  ['outroChoose', 'show', 'show.outroChoose'],
  null,
  ['exportEpisode', 'show', 'episode.export'],
  ['copyTimes', 'show', 'episode.copyTimes'],
  ['copyNotes', 'show', 'episode.copyNotes'],
  // The suite's order for Help.
  ['helpCenter', 'help', 'menu.helpCenter', 'F1'],
  ['tutorial', 'help', 'menu.tutorial'],
  ['copyInput', 'help', 'record.copyInput'],
  ['checkUpdates', 'help', 'menu.checkUpdates'],
  ['about', 'help', 'menu.about'],
];

/**
 * The settings that can also be chosen from View and by name: { id, group, words key, change }. A colour family also carries
 * the name the shared list gives it, for one the word tables don't have yet, and the group it's listed in.
 */
const CHOICES = [
  // Light, dark or auto, and then the colours: one entry for each family, which has a light and a dark theme.
  ...MODES.map((mode) => ({ id: `mode:${mode}`, group: 'theme', key: `prefs.mode.${mode}`, change: { mode } })),
  ...list.families.map((family) => ({ id: `theme:${family.id}`, group: 'theme', key: `prefs.family.${family.id}`, name: family.label, themeGroup: family.group, change: { family: family.id } })),
  ...looks.looks.map((look) => ({ id: `surface:${look.id}`, group: 'look', key: `prefs.${look.id}`, name: look.label, change: { surface: look.id } })),
  ...fonts.defaults.map((font) => ({ id: `font:${font.id}`, group: 'typeface', key: `prefs.${font.id}`, name: font.label, change: { font: font.id } })),
  { id: `font:${THEME_OWN}`, group: 'typeface', key: 'prefs.themeOwn', name: 'The theme’s own', change: { font: THEME_OWN } },
  ...fonts.families.map((font) => ({ id: `font:${font.id}`, group: 'typeface', key: `prefs.font.${font.id}`, name: font.label, change: { font: font.id } })),
];

/** Words for something from the shared list: the app's own, in the person's language, or else the list's name. */
function named(t, key, name) {
  const said = t(key);
  return name !== undefined && said === key ? name : said;
}

/** The themes' groups, in the list's order, with their names. */
const themeGroups = (t) => list.groups.map((g) => ({ id: g.id, label: named(t, `prefs.group.${g.id}`, g.label) }));

/** Once an update is waiting, Check for Updates becomes Restart to update, as in RT Markdown Reader. */
function withUpdate(command, update, t) {
  if (command[0] !== 'checkUpdates' || update?.state !== 'ready') return command;
  return ['restartUpdate', command[1], 'about.restartVersion', undefined, t('about.restartVersion', { version: update.version })];
}

// What only an audiobook has. A podcast keeps the rest of that menu, as segments.
const BOOK_ONLY = new Set(['bookDetails', 'exportChapters', 'checkAcx', 'exportAudiobook']);

/**
 * A command as the open project offers it, or null when it doesn't. An audiobook has no podcast menu, a podcast none of
 * the audiobook's own tools, a plain recording neither. With nothing open, or a project from before there were kinds,
 * everything is offered.
 */
function forProject(command, { open = true, purpose = null } = {}) {
  const [id, menu] = command;
  if (id === 'closeProject') return open ? command : null;
  if (purpose === 'recording' && (menu === 'book' || menu === 'show')) return null;
  if (purpose === 'audiobook' && menu === 'show') return null;
  if (purpose === 'podcast' && BOOK_ONLY.has(id)) return null;
  if (purpose === 'podcast' && id === 'chooseCover') return [id, 'show', ...command.slice(2)];
  return command;
}

/**
 * The menu bar, as a template for Electron's Menu. `t` gives the words, `run(id)` runs a command, and `mac` adds the
 * menus a Mac expects.
 */
function menuTemplate({ t, run, settings, version, update = null, mac = false, open = true, purpose = null }) {
  const items = (menu) => {
    const out = [];
    let gap = false;
    for (const c of COMMANDS) {
      if (!c) { gap = out.length > 0; continue; }
      const fitted = forProject(c, { open, purpose });
      if (!fitted) continue;
      const [id, where, key, accelerator, label] = withUpdate(fitted, update, t);
      if (where !== menu) continue;
      if (gap) out.push({ type: 'separator' });
      gap = false;
      // The window acts on the keys itself. Here they're only shown.
      out.push({ id, label: label ?? t(key, { version }), ...(accelerator ? { accelerator, registerAccelerator: false } : {}), click: () => run(id) });
    }
    return out;
  };
  const choice = (c, type = 'radio') => {
    const [name, value] = Object.entries(c.change)[0];
    const now = name === 'family' ? familyOf(settings.theme).id : settings[name];
    return { id: c.id, label: named(t, c.key, c.name), type, checked: now === value, click: () => run(c.id) };
  };
  const choices = (group) => ({ label: t(`menu.${group}`), submenu: CHOICES.filter((c) => c.group === group).map((c) => choice(c)) });
  // Light, dark and auto, then a menu for each group of colours. Ticks, not radio buttons: Electron ticks the first of any run of radio buttons that
  // has none, which would show a theme chosen in every group.
  const themes = () => ({
    label: t('menu.theme'),
    submenu: [
      ...CHOICES.filter((c) => c.group === 'theme' && !c.themeGroup).map((c) => choice(c, 'checkbox')),
      { type: 'separator' },
      ...themeGroups(t).map((g) => ({ label: g.label, submenu: CHOICES.filter((c) => c.themeGroup === g.id).map((c) => choice(c, 'checkbox')) })).filter((g) => g.submenu.length),
    ],
  });
  const role = (name) => ({ role: name, label: t(`menu.${name}`) });
  const template = [
    ...(mac ? [{ role: 'appMenu' }] : []),
    { id: 'file', label: t('menu.file'), submenu: [...items('file'), ...(mac ? [] : [{ type: 'separator' }, role('quit')])] },
    { id: 'edit', label: t('menu.edit'), submenu: [...items('edit'), { type: 'separator' }, role('cut'), role('copy'), role('paste'), role('selectAll')] },
    { id: 'view', label: t('menu.view'), submenu: [...items('view'), { type: 'separator' }, themes(), choices('look'), choices('typeface'),
      { id: 'colorSafe', label: t('menu.colorSafe'), type: 'checkbox', checked: settings.colorSafe, click: () => run('colorSafe') },
      { id: 'explain', label: t('menu.explain'), type: 'checkbox', checked: settings.explain, click: () => run('explain') }] },
    { id: 'take', label: t('menu.take'), submenu: items('take') },
    { id: 'effects', label: t('menu.effects'), submenu: items('effects') },
    { id: 'book', label: t('menu.book'), submenu: items('book') },
    { id: 'show', label: t('menu.show'), submenu: items('show') },
    ...(mac ? [{ role: 'windowMenu' }] : []),
    { id: 'help', label: t('menu.help'), submenu: items('help') },
  ];
  // A project's kind can leave a whole menu with nothing in it.
  return template.filter((menu) => !menu.submenu || menu.submenu.length);
}

module.exports = { COMMANDS, CHOICES, menuTemplate, forProject, withUpdate, named, themeGroups };
