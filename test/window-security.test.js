'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const vm = require('node:vm');
const security = require('../main/window-security');

function prepareBridge() {
  const handlers = new Map();
  const listeners = new Map();
  const ipcMain = {
    handle(channel, handler) { handlers.set(channel, handler); },
    on(channel, handler) { listeners.set(channel, handler); },
  };
  function windowAt(file) {
    const frame = { url: pathToFileURL(file).href };
    return { isDestroyed: () => false, webContents: { mainFrame: frame } };
  }
  const island = windowAt(security.islandPage);
  const settings = windowAt(security.settingsPage);
  const modules = { electron: { ipcMain }, './state': { state: { win: island } },
    './window-security': security, './casa-clawd': { getCasaWindow: () => settings } };
  const module = { exports: {} };
  vm.runInNewContext(readFileSync(require.resolve('../main/bridge'), 'utf8'), {
    module, require: name => modules[name],
  });
  return { bridge: module.exports, handlers, listeners, island: island.webContents, settings: settings.webContents };
}

test('IPC exige el documento principal de la ventana autorizada', () => {
  const { bridge, handlers, listeners, island, settings } = prepareBridge();
  const notices = [];
  bridge.onRendererRequest('island:state', () => 'island');
  bridge.onRendererRequest('settings:state', () => 'settings', { casa: true });
  bridge.onRendererMessage('island:notice', value => notices.push(value));
  const request = (channel, contents, frame = contents.mainFrame) => handlers.get(channel)({ sender: contents, senderFrame: frame });

  assert.equal(request('island:state', island), 'island');
  assert.equal(request('settings:state', settings), 'settings');
  assert.equal(request('island:state', settings), null);
  assert.equal(request('island:state', island, { ...island.mainFrame }), null);
  assert.equal(request('island:state', island, null), null);
  listeners.get('island:notice')({ sender: island, senderFrame: island.mainFrame }, 'recibido');
  island.mainFrame.url = pathToFileURL(security.settingsPage).href;
  assert.equal(request('island:state', island), null);
  listeners.get('island:notice')({ sender: island, senderFrame: island.mainFrame }, 'ignorado');
  assert.deepEqual(notices, ['recibido']);
});

test('las ventanas permiten copiar texto desde su documento principal y deniegan otros permisos de Chromium', () => {
  const { bridge, island, settings } = prepareBridge();
  let check;
  let request;
  bridge.installRendererPermissions({
    setPermissionCheckHandler(handler) { check = handler; },
    setPermissionRequestHandler(handler) { request = handler; },
  });

  const details = { requestingUrl: island.mainFrame.url, isMainFrame: true };
  assert.equal(check(island, 'clipboard-sanitized-write', 'file://', details), true);
  assert.equal(check(island, 'clipboard-read', 'file://', details), false);
  assert.equal(check(island, 'display-capture', 'file://', details), false);
  assert.equal(check(island, 'clipboard-sanitized-write', 'file://', { ...details, isMainFrame: false }), false);
  assert.equal(check(settings, 'clipboard-sanitized-write', 'file://', details), false);
  assert.equal(check(null, 'clipboard-sanitized-write', 'file://', details), false);
  let allowed;
  request(island, 'clipboard-sanitized-write', value => { allowed = value; }, details);
  assert.equal(allowed, true);
});
