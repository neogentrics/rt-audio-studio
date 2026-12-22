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
 *
 * What is measured is what is on show. A scope taller than the window (a panel, in a longer language) is read a window at a
 * time: the page is scrolled down it and each window is photographed as it lies, so every picture is of the page as a person
 * sees it. (A picture of the whole page at once is laid out for a taller window than there is, and its lines are not where the
 * lines measured are.)
 */
async function unreadable({ send, evaluate }, scope, margin = 0) {
  const here = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(scope)}).getBoundingClientRect(); return [r.top + scrollY, r.bottom + scrollY, scrollY, innerHeight, document.documentElement.scrollHeight, innerWidth]; })()`);
  const [top, bottom, was, height, total, width] = here;
  const positions = [];
  if (scope === 'body' || (top >= was && bottom <= was + height)) positions.push(null);        // all of it is on show where the page is
  else for (let y = Math.max(0, top - 8); ; y += height - 60) { positions.push(Math.min(y, Math.max(0, total - height))); if (y + height >= bottom) break; }

  const failed = [];
  const thin = [];
  let measured = 0;
  // The pointer is taken off the page, so that nothing is measured under it: a button the pointer was left over by an earlier test is
  // drawn in its hovered state (Crystal shades the lit one), which is not how the page is at rest.
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -1, y: -1 });
  // The letters are hidden, and any box opened by the pointer (the page moves under it as it scrolls) is put away unless it is the
  // box being measured, before the page is scrolled, so that what is drawn as it scrolls into view is drawn without them.
  await evaluate(`(() => { window.explain?.hide(); const s = new CSSStyleSheet();
    s.replaceSync('*, *::before, *::after, *::placeholder { -webkit-text-fill-color: transparent !important; text-shadow: none !important; transition: none !important; } ${scope === '#explainBox' ? '' : '#explainBox { display: none !important; }'}');
    window.__hide = s; document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))); })()`);
  try {
    for (const to of positions) {
      if (to !== null) {
        await evaluate(`window.scrollTo({ top: ${to}, behavior: 'instant' }); new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`);
        await wait(150);
      }
      // Each line's worst ratio over what is behind it, from a picture taken once the letters are hidden.
      const measure = (lines, shot, width) => {
        const scale = shot.width / width;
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
      // The lines are listed, photographed, and listed again: a picture is trusted only if the lines were still where they were
      // listed when it was taken (a typeface arriving late, or the page settling after a language or colour change, moves them).
      // A picture that was not steady is taken again, with the lines listed again, a few times. A line that is really that
      // unreadable is still reported.
      let lines;
      let worsts;
      for (let attempt = 0; attempt < 5; attempt++) {
        if (attempt) await wait(300 * attempt);
        lines = await evaluate(`${LINES}(${JSON.stringify(scope)})`);
        const shot = png(Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
        const after = await evaluate(`${LINES}(${JSON.stringify(scope)})`);
        const steady = after.length === lines.length && after.every((l, i) => l.text === lines[i].text && l.box.every((v, k) => Math.abs(v - lines[i].box[k]) < 0.5) && l.color.every((v, k) => v === lines[i].color[k]));
        worsts = measure(lines, shot, width);
        if (steady && !worsts.some((w) => w < 1.3)) break;
      }
      lines.forEach((line, n) => {
        const worst = worsts[n];
        if (worst < line.least + margin) (worst < line.least ? failed : thin).push(`“${line.text}” ${worst.toFixed(2)}`);
      });
      measured += lines.length;
    }
  } finally {
    await evaluate(`document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== window.__hide); true`);
  }
  if (positions[0] !== null) await evaluate(`window.scrollTo({ top: ${was}, behavior: 'instant' }); true`);
  return { failed, thin, measured };
}

module.exports = { unreadable, png };
