'use strict';
// Makes build/icon.png, which the window and the Mac and Linux builds use, and build/icon.ico (16 to 256 pixels, each
// drawn at its own size) for Windows, from build/icon.svg, with Electron's own drawing, so it needs no extra tool. The
// .ico is laid out as RT Markdown Reader's scripts/make-icons.mjs does it. Run it after changing the SVG:  npm run icon
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const ROOT = path.join(__dirname, '..');
const SIZE = 512;
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

/** An .ico holding PNG pictures, which Windows has read since Vista. */
function ico(sizes, images) {
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, i) => {
    const at = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(images[i].length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += images[i].length;
  });
  return Buffer.concat([header, ...images]);
}

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(ROOT, 'build', 'icon.svg'));
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<!doctype html><title>icon</title>');
  const draw = async (size) => {
    // The SVG is given its size before it's drawn, so each size is drawn sharp and not shrunk from a big one.
    const sized = Buffer.from(svg.toString('utf8').replace('<svg ', `<svg width="${size}" height="${size}" `)).toString('base64');
    const url = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        const canvas = Object.assign(document.createElement('canvas'), { width: ${size}, height: ${size} });
        canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size});
        resolve(canvas.toDataURL('image/png'));
      };
      image.onerror = () => reject(new Error('the SVG could not be drawn'));
      image.src = 'data:image/svg+xml;base64,${sized}';
    })`);
    return Buffer.from(url.split(',')[1], 'base64');
  };
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), await draw(SIZE));
  const images = [];
  for (const size of ICO_SIZES) images.push(await draw(size));
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.ico'), ico(ICO_SIZES, images));
  console.log('wrote build/icon.png and build/icon.ico');
  app.quit();
});
