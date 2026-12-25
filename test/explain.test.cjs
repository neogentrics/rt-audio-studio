'use strict';
// Explain it (v1.4): every labelled control has an explanation, in all four languages. This reads the page as written
// and the list of effects, so it needs no window. The controls the app makes while it runs are checked again in the
// live window, by the app's own tests (e2e/explained.cjs, in every state namesAll is called in).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const words = require('../src/core/words');
const effects = require('../src/core/effects');
const { clean } = require('../src/core/settings');
const { menuTemplate } = require('../src/core/commands');

const ROOT = path.join(__dirname, '..');
const PAGE = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
const TABLE = words.load(new Disk()).explain;
const VOID = new Set(['meta', 'link', 'input', 'img', 'br', 'hr']);
// An explanation has eight seconds on screen, so it has to be short. Other languages run longer than English.
const LONGEST = { en: 140, other: 175 };

/** Every element of a page, each with its attributes and the elements around it. */
function elements(html) {
  const out = [];
  const open = [];
  for (const m of html.replace(/<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/gi, '').matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s"'=<>/]+(?:="[^"]*")?)*)\s*(\/?)>/g)) {
    const [, closing, tag, rest, selfClosed] = m;
    if (closing) { assert.strictEqual(open.pop()?.tag, tag, `</${tag}> closes what's open`); continue; }
    const attrs = Object.fromEntries([...rest.matchAll(/([^\s"'=<>/]+)(?:="([^"]*)")?/g)].map((a) => [a[1], a[2] ?? '']));
    const el = { tag, attrs, around: [...open] };
    out.push(el);
    if (!selfClosed && !VOID.has(tag)) open.push(el);
  }
  assert.deepStrictEqual(open.map((e) => e.tag), [], 'every element is closed');
  return out;
}

const isControl = ({ tag, attrs }) => ['button', 'select', 'input', 'textarea', 'canvas', 'progress'].includes(tag) || ['meter', 'slider', 'toolbar'].includes(attrs.role) || 'tabindex' in attrs;

/** The controls in a page with nothing to explain them. A button that only closes its dialog needs nothing. */
function unexplained(html) {
  return elements(html).filter((el) => isControl(el)
    && !el.around.some((a) => a.tag === 'form' && a.attrs.method === 'dialog')
    && !el.attrs['data-explain']
    && ![el, ...el.around].some((a) => a.attrs['data-explained-by']))
    .map((el) => el.attrs.id || el.attrs['data-t'] || el.tag);
}

/** The picker's sections (light or dark, colours, look, typeface) are built by the theme's picker.js; the app gives each one an eye, in ui.js. */
const pickerKeys = ['lightDark', 'theme', 'look', 'typeface'];

/** The explanations the shared What's new window (from recon-core) asks for: it builds itself, so the page doesn't show them. */
function partKeys() {
  const dir = path.join(ROOT, 'src', 'renderer', 'core', 'whats-new');
  const source = fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  const asked = (name) => [...source.matchAll(new RegExp(`dataset\\.${name}\\s*=\\s*'([\\w-]+)'`, 'g'))].map((m) => m[1]);
  return { eyes: asked('explain'), covered: asked('explainedBy') };
}

/** The explanations the effects' controls ask for, which the app builds while it runs. */
const effectKeys = () => effects.ORDER.flatMap((name) => [`fx-${name}`, ...Object.keys(effects.EFFECTS[name]).map((key) => `fx-${name}-${key}`)]);

test('every control in the page has an explanation', () => {
  // The reading of the page misses nothing: it finds as many form controls as a plain count of their tags does.
  const plain = PAGE.replace(/<!--[\s\S]*?-->/g, '').match(/<(button|select|input|textarea|canvas|progress)\b/g).length;
  const found = elements(PAGE).filter(isControl);
  assert.ok(plain > 100);
  assert.strictEqual(found.filter((el) => ['button', 'select', 'input', 'textarea', 'canvas', 'progress'].includes(el.tag)).length, plain);
  assert.deepStrictEqual(unexplained(PAGE), []);
});

test('the check can fail: a control with no explanation is named', () => {
  assert.deepStrictEqual(unexplained('<div><label><span>Speed</span> <input id="speed"></label><button id="go">Go</button></div>'), ['speed', 'go']);
  assert.deepStrictEqual(unexplained('<div data-explained-by="x"><button id="a">A</button></div><form method="dialog"><button>Close</button></form><button id="b" data-explain="y">B</button>'), []);
  assert.deepStrictEqual(unexplained(PAGE.replace('id="record" data-explain="record"', 'id="record"')), ['record']);
});

test('every explanation asked for is written, in all four languages, and none is left over', () => {
  const page = elements(PAGE);
  const eyes = new Set([...page.map((el) => el.attrs['data-explain']).filter(Boolean), ...effectKeys(), ...pickerKeys, ...partKeys().eyes]);
  // A group is covered only if its eye is somewhere on the page.
  for (const el of page) {
    const by = el.attrs['data-explained-by'];
    if (by) assert.ok(eyes.has(by), `nothing gives an eye for "${by}"`);
  }
  for (const by of partKeys().covered) assert.ok(eyes.has(by), `nothing gives an eye for "${by}"`);
  assert.ok(partKeys().eyes.length >= 3, 'the parts’ eyes are found');
  assert.deepStrictEqual([...eyes].filter((key) => !TABLE[key]), [], 'asked for and not written');
  assert.deepStrictEqual(Object.keys(TABLE).filter((key) => key !== 'eye' && !eyes.has(key)), [], 'written and never used');
  for (const [key, row] of Object.entries(TABLE)) {
    assert.strictEqual(row.length, words.LANGUAGES.length, key);
    row.forEach((text, i) => assert.ok(text.trim(), `${key}: ${words.LANGUAGES[i].code} is empty`));
  }
});

test('the app builds its effect controls with their explanations asked for', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.js'), 'utf8');
  assert.match(source, /on\.dataset\.explain = on\.id;/);
  assert.match(source, /input\.dataset\.explain = input\.id;/);
  assert.match(source, /window\.explain\.attach\(\$\('fxList'\)\);/);
});

test('the app gives each section of the theme picker its eye, and the eye covers what is in it', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'ui.js'), 'utf8');
  assert.match(source, /\[\['mode', 'lightDark'\], \['colours', 'theme'\], \['looks', 'look'\], \['fonts', 'typeface'\]\]/);
  assert.match(source, /box\.dataset\.explainedBy = key;/);
  assert.match(source, /box\.querySelector\('h3'\)\.dataset\.explain = key;/);
  assert.match(source, /window\.explain\.attach\(host\);/);
});

test('each explanation is short enough to read before it goes', () => {
  const long = [];
  for (const [key, row] of Object.entries(TABLE)) {
    row.forEach((text, i) => {
      const lang = words.LANGUAGES[i].code;
      const most = LONGEST[lang] ?? LONGEST.other;
      if (text.length > most) long.push(`${key} (${lang}): ${text.length} of ${most}`);
    });
  }
  assert.deepStrictEqual(long, []);
});

test('Explain it is on until it’s turned off, and View has the switch', () => {
  assert.strictEqual(clean(null).explain, true);
  assert.strictEqual(clean({ theme: 'dark' }).explain, true, 'settings saved before there was a switch');
  assert.strictEqual(clean({ explain: false }).explain, false);
  for (const explain of [true, false]) {
    const view = menuTemplate({ t: (k) => k, run: () => {}, settings: clean({ explain }), version: '1' }).find((m) => m.id === 'view');
    const item = view.submenu.find((i) => i.id === 'explain');
    assert.deepStrictEqual([item.label, item.type, item.checked], ['menu.explain', 'checkbox', explain]);
  }
});
