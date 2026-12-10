'use strict';

const path = require('node:path');
const { fileURLToPath } = require('node:url');

const renderer = path.join(__dirname, '..', 'renderer');
const islandPage = path.join(renderer, 'index.html');
const settingsPage = path.join(renderer, 'casa-clawd.html');

function matchesPage(value, expectedFile) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'file:' && !url.host && path.relative(expectedFile, fileURLToPath(url)) === '';
  } catch {
    return false;
  }
}

function protectNavigation(contents) {
  const block = event => event.preventDefault();
  for (const event of ['will-navigate', 'will-frame-navigate', 'will-redirect', 'will-attach-webview']) {
    contents.on(event, block);
  }
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

module.exports = { islandPage, settingsPage, matchesPage, protectNavigation };
