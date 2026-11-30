'use strict';
// Makes build/icon.png, which the window uses, from build/icon.svg, with Electron's own drawing, so it needs no
// extra tool. Run it after changing the SVG:  npm run icon
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const ROOT = path.join(__dirname, '..');
const SIZE = 512;

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(ROOT, 'build', 'icon.svg'));
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<!doctype html><title>icon</title>');
  const url = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: ${SIZE}, height: ${SIZE} });
      canvas.getContext('2d').drawImage(image, 0, 0, ${SIZE}, ${SIZE});
      resolve(canvas.toDataURL('image/png'));
    };
    image.onerror = () => reject(new Error('the SVG could not be drawn'));
    image.src = 'data:image/svg+xml;base64,${svg.toString('base64')}';
  })`);
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), Buffer.from(url.split(',')[1], 'base64'));
  console.log('wrote build/icon.png');
  app.quit();
});
