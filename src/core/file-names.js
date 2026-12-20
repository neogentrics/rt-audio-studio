'use strict';
// Names for the files of a book that goes to a store. ACX asks for "standard US alphabetical/numeric characters" in file
// names (its page of audio requirements), so whatever language the app is in, an exported name is plain ASCII: accents
// are folded away (é to e, ö to o, ß to ss) and apostrophes dropped, whether straight or curly. Spaces, hyphens and
// underscores stay: ACX's own example names have them (its blog post "File Management with Alex the Audio Scientist").
// The check for ACX (store-check.js) folds the names it looks for the same way, so a file is still found by name.

const LETTERS = { ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ø: 'o', Ø: 'O', đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', þ: 'th', Þ: 'Th' };

/** Accents folded away and apostrophes dropped. Letters that have no plain form are left as they are. */
function foldName(name) {
  return String(name ?? '').replace(/[ßæÆœŒøØđĐłŁþÞ]/g, (c) => LETTERS[c]).normalize('NFKD').replace(/\p{M}/gu, '').replace(/['’‘`´]/g, '');
}

/**
 * A name as a file's, in plain ASCII: letters, figures, spaces, hyphens and underscores. A name that still has letters
 * which can't be written that way (Greek, Cyrillic, Chinese...), or has nothing left, gives `fallback`.
 */
function exportName(name, fallback) {
  const plain = foldName(name);
  if (/(?![A-Za-z])\p{L}/u.test(plain)) return fallback;
  const clean = plain.replace(/[^A-Za-z0-9 _-]+/g, ' ').replace(/\s+/g, ' ').replace(/^[ _-]+/, '').slice(0, 80).replace(/[ _-]+$/, '');
  return !clean || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) ? fallback : clean;
}

module.exports = { LETTERS, foldName, exportName };
