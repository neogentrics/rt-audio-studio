'use strict';
// The app's icon: drawn by hand as SVG, on the suite's rounded tile in its own colours, and used wherever the app shows itself.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { png } = require('./e2e/looks.cjs');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
const svg = read('build/icon.svg');

test('the icon is plain hand-drawn SVG on a 512 grid, and the brand copy is the same', () => {
  assert.match(svg, /viewBox="0 0 512 512"/);
  assert.strictEqual(read('docs/brand/icon.svg'), svg);
  // No text (so no fonts), no pictures and nothing fetched from anywhere.
  assert.doesNotMatch(svg, /<(text|image|use|foreignObject|script|style)\b|font-family|xlink:href|href=|@import|url\((?!#)/i);
  // The suite's rounded tile: one big square with round corners (RT Markdown Reader's is 480 wide with a radius of 108).
  assert.match(svg, /<rect x="16" y="16" width="480" height="480" rx="108"/);
});

test('the window’s PNG is made from it: 512 square, clear at the corners, with the tile and the drawing on it', () => {
  const bytes = fs.readFileSync(path.join(ROOT, 'build', 'icon.png'));
  assert.deepStrictEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[25]], [512, 512, 6], '512 square, with transparency');
  // The alpha of a pixel, from the PNG's own rows.
  const image = png(bytes);
  assert.strictEqual(image.width, 512);
  const alpha = alphaAt(bytes);
  for (const [x, y] of [[4, 4], [507, 4], [4, 507], [507, 507], [24, 24], [488, 24]]) assert.strictEqual(alpha(x, y), 0, `clear at ${x}, ${y}`);
  // The tile is there and amber to orange at its top left; the microphone is white; the sound bars are mint.
  const tile = image.pixel(60, 60);
  assert.strictEqual(alpha(60, 60), 255, 'tile drawn');
  assert.ok(tile[0] > 230 && tile[1] > 120 && tile[1] < 200 && tile[2] < 90, `amber tile: ${tile}`);
  const mic = image.pixel(256, 250);
  assert.ok(mic[0] > 240 && mic[1] > 225 && mic[2] > 200, `white microphone: ${mic}`);
  for (const [x, y] of [[84, 260], [428, 260]]) {
    const [r, g, b] = image.pixel(x, y);
    assert.ok(g > 200 && r < 160 && b > 150, `mint bar at ${x}, ${y}: ${r} ${g} ${b}`);
  }
});

/** Read a pixel's alpha from an 8-bit RGBA PNG. */
function alphaAt(buf) {
  const data = [];
  for (let at = 8; at < buf.length; at += 12 + buf.readUInt32BE(at)) {
    if (buf.toString('ascii', at + 4, at + 8) === 'IDAT') data.push(buf.subarray(at + 8, at + 8 + buf.readUInt32BE(at)));
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  const width = buf.readUInt32BE(16);
  const stride = width * 4;
  const out = Buffer.alloc(stride * buf.readUInt32BE(20));
  for (let y = 0; y < out.length / stride; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? out[y * stride + x - 4] : 0;
      const b = y ? out[(y - 1) * stride + x] : 0;
      const c = y && x >= 4 ? out[(y - 1) * stride + x - 4] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      out[y * stride + x] = raw[y * (stride + 1) + 1 + x] + [0, a, b, (a + b) >> 1, paeth][filter];
    }
  }
  return (x, y) => out[y * stride + x * 4 + 3];
}

test('the Windows .ico holds it at every size Windows asks for, up to 256', () => {
  const ico = fs.readFileSync(path.join(ROOT, 'build', 'icon.ico'));
  assert.deepStrictEqual([ico.readUInt16LE(0), ico.readUInt16LE(2)], [0, 1]);
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
    const at = 6 + i * 16;
    const picture = ico.subarray(ico.readUInt32LE(at + 12), ico.readUInt32LE(at + 12) + ico.readUInt32LE(at + 8));
    // Each is a PNG of the size its entry says (0 means 256), with transparency.
    assert.deepStrictEqual([picture.readUInt32BE(16), picture.readUInt32BE(20), picture[25]], [ico[at] || 256, ico[at + 1] || 256, 6]);
    return ico[at] || 256;
  });
  assert.deepStrictEqual(sizes, [16, 24, 32, 48, 64, 128, 256]);
});

test('the window, About, Help and the README’s banner all show it', () => {
  const main = read('src/main/main.js');
  assert.match(main, /icon: ICON/);
  assert.match(main, /app\.dock\??\.setIcon\(ICON\)/);
  assert.match(main, /\['\/icon\.svg', path\.join\(ROOT, 'build', 'icon\.svg'\)\]/);
  const html = read('src/renderer/index.html');
  for (const dialog of ['about', 'help']) {
    const part = html.slice(html.indexOf(`<dialog id="${dialog}"`));
    assert.match(part.slice(0, part.indexOf('</dialog>')), /<img src="icon\.svg" alt=""/, dialog);
  }
  // The README's banner carries it: the banner page draws the same icon file.
  assert.match(read('README.md'), /docs\/brand\/banner\.png/);
  assert.match(read('docs/brand/banner.html'), /<img class="icon" src="icon\.svg"/);
});
