'use strict';
// Real text over each look, measured from a picture of the window, as RT Markdown Reader's metallic.e2e.cjs does:
// hide the letters, photograph what's behind them, and compare each line's own colour with the worst pixel under it.
const zlib = require('node:zlib');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** The pixels of a PNG, as Chrome writes them: 8 bits a channel, not interlaced. */
function png(buf) {
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 4;
  const data = [];
  while (at < buf.length) {
    const length = buf.readUInt32BE(at);
    const type = buf.toString('ascii', at + 4, at + 8);
    const body = buf.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = body[9] === 6 ? 4 : 3; }
    if (type === 'IDAT') data.push(body);
    at += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y ? out[(y - 1) * stride + x] : 0;
      const c = y && x >= channels ? out[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      out[y * stride + x] = raw[y * (stride + 1) + 1 + x] + [0, a, b, (a + b) >> 1, paeth][filter];
    }
  }
  return { width, height, pixel: (x, y) => [0, 1, 2].map((i) => out[y * stride + x * channels + i]) };
}

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => v / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

// Runs in the page: every line of text on show, inside `scope`, with its own colour and box.
const LINES = `((scope) => {
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (css) => { probe.clearRect(0, 0, 1, 1); probe.fillStyle = css; probe.fillRect(0, 0, 1, 1); return [...probe.getImageData(0, 0, 1, 1).data]; };
  const out = [];
  const walk = document.createTreeWalker(document.querySelector(scope), NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const el = node.parentElement;
    if (!node.textContent.trim() || el.closest('select, [hidden], button:disabled, dialog:not([open]), script')) continue;
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const style = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(node);
    // Nor is any line a box has scrolled out of sight, or part of the way out. What's at its middle can then be the box's
    // own parent, which the check below would take for the line itself.
    const boxes = [];
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      const flow = getComputedStyle(up);
      if (flow.overflowX !== 'visible' || flow.overflowY !== 'visible') boxes.push(up.getBoundingClientRect());
    }
    for (const r of range.getClientRects()) {
      if (r.width < 3 || r.top < 0 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) continue;
      if (boxes.some((b) => r.top < b.top - 1 || r.bottom > b.bottom + 1)) continue;
      // Text scrolled out of a box, or lying under a pop-up or dialog, isn't on show.
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!top || !(el.contains(top) || top.contains(el))) continue;
      const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700);
      out.push({ text: node.textContent.trim().slice(0, 30), color: rgba(style.color), least: large ? 3 : 4.5, box: [r.left, r.top, r.right, r.bottom] });
    }
  }
  return out;
})`;

/**
 * The lines inside `scope` that don't reach WCAG AA over what's really behind them (`failed`), and how many were
 * measured. With a `margin`, also the lines that reach AA by less than that (`thin`).
 */
async function unreadable({ send, evaluate }, scope, margin = 0) {
  const lines = await evaluate(`${LINES}(${JSON.stringify(scope)})`);
  await evaluate(`(() => { const s = new CSSStyleSheet(); s.replaceSync('*, *::before, *::after, *::placeholder { -webkit-text-fill-color: transparent !important; text-shadow: none !important; transition: none !important; }');
    window.__hide = s; document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))); })()`);
  // A line below the bottom of the window is read from a picture of the whole page, as the page lies at this scroll position,
  // so a panel taller than the screen (German is longer than English) is measured where it is, not where the picture ends.
  const view = await evaluate('[innerHeight, scrollY, document.documentElement.scrollHeight]');
  const below = lines.some((line) => line.box[3] > view[0]);
  if (below) for (const line of lines) { line.box[1] += view[1]; line.box[3] += view[1]; }
  const picture = async () => png(Buffer.from((await send('Page.captureScreenshot', below ? { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: await evaluate('innerWidth'), height: view[2], scale: 1 } } : { format: 'png' })).data, 'base64'));
  const scale0 = await evaluate('innerWidth');
  // Each line's worst ratio over what is behind it, from a picture taken once the letters are hidden.
  const measure = (shot) => {
    const scale = shot.width / scale0;
    return lines.map((line) => {
      const [l, t, r, b] = line.box;
      let worst = Infinity;
      for (let i = 0; i <= 12; i++) {
        for (let j = 0; j <= 4; j++) {
          const under = shot.pixel(Math.min(shot.width - 1, Math.floor((l + 1 + ((r - l - 2) * i) / 12) * scale)), Math.min(shot.height - 1, Math.floor((t + 2 + ((b - t - 4) * j) / 4) * scale)));
          const alpha = line.color[3] / 255;
          const ink = under.map((v, c) => line.color[c] * alpha + v * (1 - alpha));
          worst = Math.min(worst, ratio(ink, under));
        }
      }
      return worst;
    });
  };
  let worsts = measure(await picture());
  // A line as dark as its own letters (1:1) is a picture taken before the letters were hidden (a Mac's did, once, below the window):
  // the page is given a moment and photographed again, once. A line that is really that unreadable is still reported.
  if (worsts.some((w) => w < 1.3)) { await wait(700); worsts = measure(await picture()); }
  await evaluate(`document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== window.__hide); true`);
  const failed = [];
  const thin = [];
  lines.forEach((line, n) => {
    const worst = worsts[n];
    if (worst < line.least + margin) (worst < line.least ? failed : thin).push(`“${line.text}” ${worst.toFixed(2)}`);
  });
  return { failed, thin, measured: lines.length };
}

module.exports = { unreadable, png };
