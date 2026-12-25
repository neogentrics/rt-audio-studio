'use strict';
// v1.9: placing a recording that was never followed on the page.
const test = require('node:test');
const assert = require('node:assert');
const { section, estimate, pinTime, settle } = require('../src/core/match');

const h = (text) => ({ type: 'h', text });
const p = (text) => ({ type: 'p', text });
/** Paragraphs of equal length, `each` seconds of sound apiece, with a pause after each. */
const spoken = (count, each, gap, lead = 0) => {
  const pauses = lead ? [{ from: 0, to: lead }] : [];
  const starts = [];
  let at = lead;
  for (let i = 0; i < count; i++) {
    starts.push(at);
    at += each;
    pauses.push({ from: at, to: at + gap });
    at += gap;
  }
  return { duration: at, pauses, starts, parts: starts.map((_, i) => ({ index: i, weight: 100 })) };
};

test('the chapter read is found by its heading, or by where a correction was made', () => {
  const book = [h('Chapter One'), p('a'), p('b'), h('The Tide'), p('c'), h('Three')];
  assert.deepStrictEqual(section(book, 'The Tide'), [3, 4]);
  assert.deepStrictEqual(section(book, 'tide'), [3, 4]);
  assert.strictEqual(section(book, 'Elsewhere'), null, 'many chapters and none named like this');
  assert.strictEqual(section(book, null), null);
  assert.deepStrictEqual(section(book, null, 2), [0, 2]);
  assert.deepStrictEqual(section(book, 'Elsewhere', 4), [3, 4]);
  assert.deepStrictEqual(section([p('a'), p('b')], null), [0, 1]);
  assert.deepStrictEqual(section([h('Only'), p('a')], 'Elsewhere'), [0, 1]);
  assert.strictEqual(section([], 'x'), null);
});

test('paragraphs are placed at the pauses between them', () => {
  const { duration, pauses, parts, starts } = spoken(6, 5, 1, 2);
  const got = estimate({ duration, pauses, parts });
  assert.deepStrictEqual(got.map(([, i]) => i), [0, 1, 2, 3, 4, 5]);
  got.forEach(([at], i) => assert.ok(Math.abs(at - starts[i]) < 0.02, `paragraph ${i} at ${at}, spoken at ${starts[i]}`));
});

test('longer paragraphs are given longer, and with no pauses the time is still shared', () => {
  const got = estimate({ duration: 40, pauses: [], parts: [{ index: 3, weight: 300 }, { index: 4, weight: 100 }] });
  assert.deepStrictEqual(got, [[0, 3], [30, 4]]);
});

test('a correction holds its paragraph, and those around it are placed from it', () => {
  // The first paragraph took far longer to read than its length says.
  const pauses = [{ from: 30, to: 31 }, { from: 36, to: 37 }, { from: 42, to: 43 }];
  const parts = [0, 1, 2, 3].map((index) => ({ index, weight: 100 }));
  const got = estimate({ duration: 48, pauses, parts, pins: [{ at: 31, index: 1 }] });
  assert.deepStrictEqual(got, [[0, 0], [31, 1], [37, 2], [43, 3]]);
  // Corrections for other paragraphs than these are passed over.
  assert.strictEqual(estimate({ duration: 48, pauses, parts, pins: [{ at: 5, index: 90 }] }).length, 4);
  assert.deepStrictEqual(estimate({ duration: 0, pauses, parts }), []);
  assert.deepStrictEqual(estimate({ duration: 48, pauses, parts: [] }), []);
});

test('the places only go forward, however the pauses and corrections fall', () => {
  const pauses = [{ from: 1, to: 1.5 }, { from: 1.9, to: 2.4 }, { from: 2.8, to: 9.5 }];
  const parts = Array.from({ length: 12 }, (_, index) => ({ index, weight: 1 + (index % 3) * 40 }));
  for (const pins of [[], [{ at: 9.7, index: 2 }], [{ at: 0.1, index: 8 }]]) {
    const got = estimate({ duration: 10, pauses, parts, pins });
    got.forEach(([at], i) => assert.ok(at >= 0 && at <= 10 && (i === 0 || at >= got[i - 1][0]), JSON.stringify(got)));
  }
});

test('a correction is taken back to the pause before it, and the newest is believed', () => {
  const pauses = [{ from: 4, to: 5 }, { from: 20, to: 21 }];
  assert.strictEqual(pinTime(6.2, pauses), 5);
  assert.strictEqual(pinTime(4.8, pauses), 5, 'pressed just before the sound came back');
  assert.strictEqual(pinTime(12, pauses), 12);
  const one = settle([], { at: 10, index: 4 });
  assert.deepStrictEqual(settle(one, { at: 20, index: 6 }).map((x) => x.index), [4, 6]);
  assert.deepStrictEqual(settle(one, { at: 8, index: 5 }), [{ at: 8, index: 5 }], 'a later paragraph can’t be earlier');
  assert.deepStrictEqual(settle(one, { at: 11, index: 4 }), [{ at: 11, index: 4 }]);
});
