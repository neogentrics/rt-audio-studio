'use strict';
// The typefaces. Which there are comes from the list copied in with the stylesheet (fonts.json, recon-theme v0.7.0 on): this
// app's own three (sans, serif, mono), "the theme's own", and the families the theme brings. A font a person added is named
// `user:<file name>`, and only a file name the theme's own folder code would have made is taken.
const list = require('../renderer/shared/theme/fonts.json');

/** The theme's own: whatever the theme sets. Saved as this, and set on the page by taking `data-font` away. */
const THEME_OWN = 'theme';
const DEFAULTS = list.defaults.map((font) => font.id);
const FONTS = [...DEFAULTS, THEME_OWN, ...list.families.map((font) => font.id)];
const USER_FONT = /^user:[\p{L}\p{N}][\p{L}\p{N} .]{0,70}\.(woff2|woff|ttf|otf)$/u;

/** A saved typeface as it is now: one the list has, or one the person added, or else this app's own sans serif. */
const resolveFont = (saved) => (FONTS.includes(saved) || (typeof saved === 'string' && USER_FONT.test(saved)) ? saved : DEFAULTS[0]);

module.exports = { list, FONTS, DEFAULTS, THEME_OWN, resolveFont };
