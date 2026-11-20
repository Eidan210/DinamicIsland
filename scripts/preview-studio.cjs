'use strict';

// A separate profile keeps experimental notes, layouts, settings and sessions
// away from the daily app. No commit, installation or data migration required.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

function resolvePrimaryUserData({ rootDir = root, appData = '', defaultUserData = '', fsLib = fs } = {}) {
  let pkgName = 'notch';
  let productName = '';
  try {
    const pkg = JSON.parse(fsLib.readFileSync(path.join(rootDir, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (typeof pkg.name === 'string' && pkg.name.trim()) pkgName = pkg.name.trim();
    if (typeof pkg.productName === 'string' && pkg.productName.trim()) productName = pkg.productName.trim();
  } catch {
    // fallback to 'notch'
  }
  const candidates = [];
  if (appData) {
    candidates.push(path.join(appData, pkgName));
    if (productName && productName !== pkgName) candidates.push(path.join(appData, productName));
  }
  if (defaultUserData) candidates.push(defaultUserData);
  for (const dir of candidates) {
    if (fsLib.existsSync(path.join(dir, 'ai-token.txt'))) return dir;
  }
  return candidates[0] || '';
}

function prepareStudioProfile({
  rootDir = root,
  profile = path.join(rootDir, 'out', 'studio-preview-profile'),
  appData = '',
  defaultUserData = '',
  fsLib = fs,
} = {}) {
  const configDir = path.join(profile, 'config');
  fsLib.mkdirSync(configDir, { recursive: true });

  const primaryUserData = resolvePrimaryUserData({ rootDir, appData, defaultUserData, fsLib });
  let syncedToken = false;
  if (primaryUserData) {
    const srcTokenPath = path.join(primaryUserData, 'ai-token.txt');
    const dstTokenPath = path.join(profile, 'ai-token.txt');
    try {
      const token = fsLib.readFileSync(srcTokenPath, 'utf8').trim();
      if (/^[a-f0-9]{48}$/i.test(token)) {
        const current = fsLib.existsSync(dstTokenPath) ? fsLib.readFileSync(dstTokenPath, 'utf8').trim() : '';
        if (current !== token) {
          fsLib.writeFileSync(dstTokenPath, token, { encoding: 'utf8', mode: 0o600 });
        }
        syncedToken = true;
      }
    } catch {
      // No primary token yet; ai-server will generate one if missing.
    }
  }

  const settingsPath = path.join(configDir, 'settings.json');
  let migratedPort = false;
  if (!fsLib.existsSync(settingsPath)) {
    const settings = JSON.parse(fsLib.readFileSync(path.join(rootDir, 'config', 'settings.json'), 'utf8').replace(/^\uFEFF/, ''));
    Object.assign(settings, {
      shortcut: 'Control+Alt+Shift+T',
      pageShortcuts: Object.fromEntries(['home', 'music', 'ai', 'focus', 'clipboard', 'note'].map((name, index) => [name, `Control+Alt+Shift+${index + 1}`])),
      aiShortcut: 'Control+Alt+Shift+Space',
      voiceShortcut: 'Control+Alt+Shift+V',
      aiPort: 47823,
      startWithWindows: false,
      theme: 'dark',
      glass: false,
      autoHide: false,
    });
    fsLib.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
  } else {
    try {
      const existing = JSON.parse(fsLib.readFileSync(settingsPath, 'utf8').replace(/^\uFEFF/, ''));
      if (existing && typeof existing === 'object' && !Array.isArray(existing) && existing.aiPort === 47824) {
        existing.aiPort = 47823;
        fsLib.writeFileSync(settingsPath, JSON.stringify(existing, null, 2) + '\n');
        migratedPort = true;
      }
    } catch {
      // Keep user file untouched on parse error; config.js will surface notice.
    }
  }

  const linksPath = path.join(configDir, 'links.json');
  if (!fsLib.existsSync(linksPath)) fsLib.copyFileSync(path.join(rootDir, 'config', 'links.json'), linksPath);

  return { profile, configDir, primaryUserData, syncedToken, migratedPort };
}

if (require.main === module) {
  const { app } = require('electron');
  let defaultUserData = '';
  let appData = '';
  try {
    defaultUserData = app.getPath('userData');
    appData = app.getPath('appData');
  } catch {
    // fallback handled inside prepareStudioProfile
  }
  const { profile } = prepareStudioProfile({ rootDir: root, appData, defaultUserData });
  app.setPath('userData', profile);
  app.commandLine.appendSwitch('studio-preview');

  require('../main.js');
  app.whenReady().then(() => {
    setTimeout(() => {
      const { state } = require('../main/state');
      if (state.win && !state.win.isDestroyed()) {
        state.win.setTitle('Notch Studio · Preview');
        state.win.show();
        require('../main/window').setExpanded(true);
      }
    }, 900);
  });
}

module.exports = { prepareStudioProfile, resolvePrimaryUserData };
