'use strict';

// A separate profile keeps experimental notes, layouts, settings and sessions
// away from the daily app. No commit, installation or data migration required.
const { app } = require('electron');
const path = require('node:path');
const { prepareStudioProfile } = require('./studio-profile.cjs');

const root = path.resolve(__dirname, '..');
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
