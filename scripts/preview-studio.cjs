'use strict';

// A separate profile keeps experimental notes, layouts, settings and sessions
// away from the daily app. No commit, installation or data migration required.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = path.join(root, 'out', 'studio-preview-profile');
const configDir = path.join(profile, 'config');
fs.mkdirSync(configDir, { recursive: true });
app.setPath('userData', profile);
app.commandLine.appendSwitch('studio-preview');

const settingsPath = path.join(configDir, 'settings.json');
if (!fs.existsSync(settingsPath)) {
  const settings = JSON.parse(fs.readFileSync(path.join(root, 'config/settings.json'), 'utf8').replace(/^\uFEFF/, ''));
  Object.assign(settings, {
    shortcut: 'Control+Alt+Shift+T',
    pageShortcuts: Object.fromEntries(['home', 'music', 'ai', 'focus', 'clipboard', 'note'].map((name, index) => [name, `Control+Alt+Shift+${index + 1}`])),
    aiShortcut: 'Control+Alt+Shift+Space',
    voiceShortcut: 'Control+Alt+Shift+V',
    aiPort: 47824,
    startWithWindows: false,
    theme: 'dark',
    glass: false,
    autoHide: false,
  });
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
}
const linksPath = path.join(configDir, 'links.json');
if (!fs.existsSync(linksPath)) fs.copyFileSync(path.join(root, 'config/links.json'), linksPath);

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
