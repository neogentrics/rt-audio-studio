'use strict';
// Draws docs/brand/banner.png (1920 x 630), the picture at the top of the README, from docs/brand/banner.html, with
// Electron's own drawing, so it needs no extra tool. Run it after changing the page or the screenshot:  npm run banner
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const BRAND = path.join(__dirname, '..', 'docs', 'brand');
app.commandLine.appendSwitch('force-device-scale-factor', '1');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1920, height: 630, useContentSize: true, frame: false, webPreferences: { offscreen: true } });
  await win.loadFile(path.join(BRAND, 'banner.html'));
  await new Promise((resolve) => setTimeout(resolve, 800));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: 1920, height: 630 });
  fs.writeFileSync(path.join(BRAND, 'banner.png'), image.toPNG());
  console.log('wrote docs/brand/banner.png');
  app.quit();
});
