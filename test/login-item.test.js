'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const { APP_ID } = require('../main/state');

function fixture({ stored, enabled, isPackaged = true }) {
  const target = require.resolve('../main/login-item');
  const state = { settings: { startWithWindows: stored } };
  const operations = { reads: [], registrations: [], saves: [] };
  const app = {
    isPackaged,
    getLoginItemSettings(options) {
      operations.reads.push(options);
      return {
        openAtLogin: true, // Windows can keep the Run command while disallowing it.
        launchItems: [
          { name: APP_ID, scope: 'user', enabled },
          { name: 'different-startup-entry', scope: 'user', enabled: true },
        ],
      };
    },
    setLoginItemSettings(options) {
      operations.registrations.push(options);
      enabled = options.openAtLogin;
    },
  };
  const load = Module._load;
  delete require.cache[target];
  Module._load = function (request, parent, ...args) {
    if (parent?.filename === target) {
      if (request === 'electron') return { app };
      if (request === './state') return { APP_ID, state };
      if (request === './config') return { saveSetting: (...change) => operations.saves.push(change) };
    }
    return load.call(this, request, parent, ...args);
  };
  try { return { api: require(target), state, operations }; }
  finally { Module._load = load; delete require.cache[target]; }
}

test('el primer arranque conserva la elección del instalador aunque el perfil tenga el valor anterior', () => {
  const { api, state, operations } = fixture({ stored: false, enabled: true });
  api.syncLoginItemState();
  assert.equal(state.settings.startWithWindows, true);
  assert.deepEqual(operations.registrations, []);
  assert.deepEqual(operations.reads, [{ path: process.execPath, args: ['--hidden'] }]);
  assert.deepEqual(operations.saves, [['startWithWindows', true]]);
});

test('Michi refleja una desactivación en Windows incluso si el comando sigue registrado', () => {
  const { api, state, operations } = fixture({ stored: true, enabled: false });
  assert.equal(api.isStartWithWindowsEnabled(), false);
  api.syncLoginItemState();
  assert.equal(state.settings.startWithWindows, false);
  assert.deepEqual(operations.registrations, []);
  assert.deepEqual(operations.saves, [['startWithWindows', false]]);
});

test('la bandeja usa la identidad y el argumento de arranque del instalador', () => {
  const { api, state, operations } = fixture({ stored: false, enabled: false });
  api.setStartWithWindows(true);
  api.setStartWithWindows(false);
  assert.deepEqual(operations.registrations, [true, false].map(enabled => ({
    name: APP_ID, path: process.execPath, args: ['--hidden'], openAtLogin: enabled, enabled,
  })));
  assert.deepEqual(operations.saves, [['startWithWindows', true], ['startWithWindows', false]]);
  assert.equal(state.settings.startWithWindows, false);
});
