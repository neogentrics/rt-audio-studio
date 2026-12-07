'use strict';
// Every command, once. The menus, the command palette (Ctrl+K) and the toolbar are all made from this list, so a
// command added here can be run by name.
const { THEMES, LOOKS, FONTS } = require('./settings');
const { ORDER } = require('./effects');

// [id, menu, words key, keys shown beside it]. null ends a group.
const COMMANDS = [
  ['newProject', 'file', 'menu.newProject', 'CmdOrCtrl+N'],
  ['openProject', 'file', 'menu.openProject', 'CmdOrCtrl+O'],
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
  ['checkUpdates', 'help', 'menu.checkUpdates'],
  ['about', 'help', 'menu.about'],
];

/** The settings that can also be chosen from View and by name: { id, group, words key, change }. */
const CHOICES = [
  ...THEMES.map((v) => ({ id: `theme:${v}`, group: 'theme', key: `prefs.${v === 'system' ? 'auto' : v}`, change: { theme: v } })),
  ...LOOKS.map((v) => ({ id: `surface:${v}`, group: 'look', key: `prefs.${v}`, change: { surface: v } })),
  ...FONTS.map((v) => ({ id: `font:${v}`, group: 'typeface', key: `prefs.${v}`, change: { font: v } })),
];

/** Once an update is waiting, Check for Updates becomes Restart to update, as in RT Markdown Reader. */
function withUpdate(command, update, t) {
  if (command[0] !== 'checkUpdates' || update?.state !== 'ready') return command;
  return ['restartUpdate', command[1], 'about.restartVersion', undefined, t('about.restartVersion', { version: update.version })];
}

/**
 * The menu bar, as a template for Electron's Menu. `t` gives the words, `run(id)` runs a command, and `mac` adds the
 * menus a Mac expects.
 */
function menuTemplate({ t, run, settings, version, update = null, mac = false }) {
  const items = (menu) => {
    const out = [];
    let gap = false;
    for (const c of COMMANDS) {
      if (!c) { gap = out.length > 0; continue; }
      const [id, where, key, accelerator, label] = withUpdate(c, update, t);
      if (where !== menu) continue;
      if (gap) out.push({ type: 'separator' });
      gap = false;
      // The window acts on the keys itself. Here they're only shown.
      out.push({ id, label: label ?? t(key, { version }), ...(accelerator ? { accelerator, registerAccelerator: false } : {}), click: () => run(id) });
    }
    return out;
  };
  const choices = (group) => ({
    label: t(`menu.${group}`),
    submenu: CHOICES.filter((c) => c.group === group).map((c) => {
      const [name, value] = Object.entries(c.change)[0];
      return { id: c.id, label: t(c.key), type: 'radio', checked: settings[name] === value, click: () => run(c.id) };
    }),
  });
  const role = (name) => ({ role: name, label: t(`menu.${name}`) });
  return [
    ...(mac ? [{ role: 'appMenu' }] : []),
    { id: 'file', label: t('menu.file'), submenu: [...items('file'), ...(mac ? [] : [{ type: 'separator' }, role('quit')])] },
    { id: 'edit', label: t('menu.edit'), submenu: [...items('edit'), { type: 'separator' }, role('cut'), role('copy'), role('paste'), role('selectAll')] },
    { id: 'view', label: t('menu.view'), submenu: [...items('view'), { type: 'separator' }, choices('theme'), choices('look'), choices('typeface'),
      { id: 'colorSafe', label: t('menu.colorSafe'), type: 'checkbox', checked: settings.colorSafe, click: () => run('colorSafe') },
      { id: 'explain', label: t('menu.explain'), type: 'checkbox', checked: settings.explain, click: () => run('explain') }] },
    { id: 'take', label: t('menu.take'), submenu: items('take') },
    { id: 'effects', label: t('menu.effects'), submenu: items('effects') },
    { id: 'book', label: t('menu.book'), submenu: items('book') },
    { id: 'show', label: t('menu.show'), submenu: items('show') },
    ...(mac ? [{ role: 'windowMenu' }] : []),
    { id: 'help', label: t('menu.help'), submenu: items('help') },
  ];
}

module.exports = { COMMANDS, CHOICES, menuTemplate, withUpdate };
