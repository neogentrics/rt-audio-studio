'use strict';
// The suite's themes. Which there are comes from the list copied in with the stylesheet (themes.json, recon-theme): from
// v0.12.0 the colours are families, each with a light and a dark theme, and Light, Dark or Auto is a choice of its own.
const list = require('../renderer/shared/theme/themes.json');

/** Light, dark, or whatever the computer is set to. */
const MODES = ['auto', 'light', 'dark'];
/** What this app saved for Auto before there was a mode, and what linked apps still send. */
const isAuto = (name) => name === 'system' || name === 'auto';
/** The theme shown when nothing usable is saved: the house colours. */
const FIRST = 'light';

/** A theme by its id, or by a name it was saved under before. */
const byName = (name, from = list) => from.themes.find((theme) => theme.id === name)
  ?? from.themes.find((theme) => theme.aliases.includes(name));

const familyOf = (id, from = list) => from.families.find((family) => family.id === byName(id, from)?.family) ?? from.families[0];

/**
 * A saved theme and mode, made safe: { theme, mode }. A choice saved before there were modes keeps the version it had, the
 * old Auto stays Auto, and a name nobody knows becomes Auto. In Light or Dark the theme is that version of its family; in
 * Auto the window picks the version as the computer is set.
 */
function resolveChoice(theme, mode, from = list) {
  const found = isAuto(theme) ? null : byName(theme, from);
  if (!found) return { theme: FIRST, mode: isAuto(theme) || theme === undefined || !MODES.includes(mode) ? 'auto' : mode };
  const kept = MODES.includes(mode) ? mode : found.tone;
  return { theme: kept === 'auto' || kept === found.tone ? found.id : familyOf(found.id, from)[kept], mode: kept };
}

/** For a saved theme a release took out: { from, family }, the colours that stand in for it. Otherwise null. */
function replaced(saved, from = list) {
  const now = from.themes.find((theme) => theme.replaces?.includes(saved));
  return now ? { from: saved, family: now.family } : null;
}

/**
 * What a linked app's `appearance` may change here: theme, mode, look and colour-safe, and only values this app knows, so a
 * theme it doesn't have leaves its own as it is.
 */
function followed({ theme, mode, surface, crystal, colorSafe } = {}, looks = []) {
  const changes = {};
  if (isAuto(theme)) changes.mode = 'auto';
  else if (byName(theme)) {
    changes.theme = byName(theme).id;
    if (MODES.includes(mode)) changes.mode = mode;
  }
  if (looks.includes(surface)) changes.surface = surface;
  if (typeof crystal === 'boolean') changes.crystal = crystal;
  if (typeof colorSafe === 'boolean') changes.colorSafe = colorSafe;
  return changes;
}

module.exports = { list, MODES, resolveChoice, replaced, followed, byName, familyOf };
