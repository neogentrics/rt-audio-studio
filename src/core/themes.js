'use strict';
// The suite's themes. Which there are comes from the list copied in with the stylesheet (themes.json, recon-theme
// v0.4.0 on): a later release adds a theme to that list and to theme.css, and nothing here changes.
const list = require('../renderer/shared/theme/themes.json');

/** Follow the system: this app's own first choice, above the list. */
const AUTO = 'system';

/**
 * Names this app once saved that now mean a different theme. There are none: it has only ever saved Auto and the shared
 * ten, whose names haven't changed (recon-theme's docs/adopting.md).
 */
const RENAMED = {};

/** A saved theme name as it's known now: older names are carried over, and one nobody knows becomes Auto. */
function resolveTheme(saved, from = list, renamed = RENAMED) {
  if (saved === 'auto' || saved === AUTO) return AUTO;
  const name = Object.hasOwn(renamed, saved) ? renamed[saved] : saved;
  const found = from.themes.find((theme) => theme.id === name || theme.aliases.includes(name));
  return found ? found.id : AUTO;
}

module.exports = { list, resolveTheme, AUTO };
