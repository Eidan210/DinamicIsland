// E0: la Casa de Clawd (otra ventana) solo puede usar los canales marcados con { casa: true }.
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { pathToFileURL } = require('node:url');
const { islandPage, settingsPage } = require('../main/window-security');

const registered = {};
const ipcMain = {
  on: (channel, handler) => { registered[`on:${channel}`] = handler; },
  handle: (channel, handler) => { registered[`handle:${channel}`] = handler; },
};
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? { ipcMain } : originalLoad.call(this, request, ...rest);
};

const ISLA = { id: 1, mainFrame: { url: pathToFileURL(islandPage).href } };
const CASA = { id: 2, mainFrame: { url: pathToFileURL(settingsPage).href } };
const EXTRAÑA = { id: 3, mainFrame: { url: 'about:blank' } };
const evento = sender => ({ sender, senderFrame: sender.mainFrame });

describe('bridge: remitentes permitidos', () => {
  before(() => {
    const { state } = require('../main/state');
    state.win = { isDestroyed: () => false, webContents: ISLA };
    require('../main/casa-clawd').getCasaWindow = () => ({ isDestroyed: () => false, webContents: CASA });
    const { onRendererRequest, onRendererMessage } = require('../main/bridge');
    onRendererRequest('prueba:solo-isla', () => 'ok');
    onRendererRequest('prueba:con-casa', () => 'ok', { casa: true });
    onRendererMessage('prueba:aviso-casa', () => { registered.avisoRecibido = true; }, { casa: true });
  });

  const llamar = (canal, sender) => registered[`handle:${canal}`](evento(sender));

  it('la isla siempre puede', async () => {
    assert.equal(await llamar('prueba:solo-isla', ISLA), 'ok');
    assert.equal(await llamar('prueba:con-casa', ISLA), 'ok');
  });

  it('la Casa solo puede en canales con casa:true', async () => {
    assert.equal(await llamar('prueba:con-casa', CASA), 'ok');
    assert.equal(await llamar('prueba:solo-isla', CASA), null);
  });

  it('una ventana desconocida nunca puede', async () => {
    assert.equal(await llamar('prueba:con-casa', EXTRAÑA), null);
    assert.equal(await llamar('prueba:solo-isla', EXTRAÑA), null);
  });

  it('los avisos (send) siguen la misma regla', () => {
    registered['on:prueba:aviso-casa'](evento(EXTRAÑA));
    assert.equal(registered.avisoRecibido, undefined);
    registered['on:prueba:aviso-casa'](evento(CASA));
    assert.equal(registered.avisoRecibido, true);
  });

  it('la Casa puede abrir la bandeja y las operaciones de archivos son exclusivas de la isla', () => {
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'main', 'ipc.js'), 'utf8');
    assert.equal((src.match(/\{ casa: true \}/g) || []).length, 52);
    for (const canal of ['welcome:show', 'ai:claude-status', 'ai:claude-connect', 'ai:claude-disconnect', 'ia:get', 'ia:connect', 'ia:install', 'ia:cancel', 'ia:disconnect', 'ia:intro-seen', 'ia:usage', 'casa:record-shortcut', 'casa:island-picture', 'license:get', 'license:activate', 'license:deactivate', 'license:start-trial', 'update:get', 'update:check', 'update:install', 'notifications:apps', 'calendar-accounts:get', 'calendar-accounts:connect', 'calendar-accounts:disconnect', 'calendar-accounts:sync', 'focus:get-insights', 'store:get', 'store:refresh', 'store:buy', 'store:equip', 'store:open-terms', 'hey:status', 'hey:download-model', 'voice:download-model', 'island:background-pick', 'island:background-clear', 'weather:set-city', 'weather:set-place']) {
      assert.match(src, new RegExp(`onRendererRequest\\('${canal}',[^]+?\\{ casa: true \\}\\);`));
    }
    assert.match(src, /onRendererRequest\('settings:displays:get',[^\n]+\{ casa: true \}/);
    assert.match(src, /onRendererMessage\('casa:open-tray',[^\n]+\{ casa: true \}/);
    const trayHandlers = src.slice(src.indexOf("onRendererRequest('tray:get'"), src.indexOf('// Centro de avisos'));
    assert.doesNotMatch(trayHandlers, /casa: true/);
    assert.doesNotMatch(src, /onRenderer(?:Request|Message)\('(?:notices:dismiss|notifications:open-app)',[^\n]+casa: true/);
    assert.doesNotMatch(src, /onRendererRequest\('calendar:event-(?:create|update|delete)',[^\n]+casa: true/);
    assert.doesNotMatch(src, /onRendererRequest\('store:look',[^\n]+casa: true/);
    assert.match(src, /onRendererRequest\('voice:status',[^\n]+\{ casa: true \}/);
    assert.doesNotMatch(src, /onRenderer(?:Request|Message)\('voice:(?:start|stop|cancel)',[^\n]+casa: true/);
    const chat = src.slice(src.indexOf("onRendererRequest('chat:get'"), src.indexOf("onRendererRequest('chat:history'"));
    assert.doesNotMatch(chat, /casa: true/);
    assert.match(src, /onRendererRequest\('chat:history',[^\n]+\{ casa: true \}/);
    assert.match(src, /onRendererRequest\('chat:resume',[^]+?\}, \{ casa: true \}\);/);
    assert.match(src, /onRendererRequest\('chat:forget',[^\n]+\{ casa: true \}/);
  });
});
