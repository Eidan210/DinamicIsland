'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createFixture(preview = false, displays = []) {
  const events = [], localAi = [];
  const state = { settings: {}, win: null, isExpanded: false, dialogOpen: false, aiQuickOpen: false };
  class Window extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.hidden = true;
      this.webContents = new EventEmitter();
      this.webContents.setWindowOpenHandler = () => {};
      this.webContents.setZoomFactor = value => { this.zoom = value; };
    }
    loadFile() {}
    setIgnoreMouseEvents() {}
    isDestroyed() { return false; }
    isVisible() { return !this.hidden; }
    focus() { this.focusCalls = (this.focusCalls || 0) + 1; }
    showInactive() {
      if (!this.hidden) return;
      this.hidden = false;
      this.emit('show');
    }
    hide() { this.hidden = true; }
    setBounds(bounds) { this.placedBounds = bounds; }
  }
  const mocks = {
    electron: { app: { commandLine: { hasSwitch: () => preview } }, BrowserWindow: Window, Menu: {}, screen: { getAllDisplays: () => displays, getPrimaryDisplay: () => ({bounds:{x:0,y:0,width:1920,height:1080},workArea:{y:0}}) } },
    './state': { IS_DEV: false, ROOT_DIR: path.join(__dirname, '..'), state },
    './bridge': { sendToRenderer: (...args) => events.push(args) }, './pomodoro': {}, './music': {}, './relevo': require('../main/relevo'),
    './local-ai': { syncLocalAiSection: () => localAi.push(state.isExpanded) }, // abrir o cerrar decide si el motor sigue cargado
    './window-security': require('../main/window-security'),
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../main/window.js'), 'utf8'), { require: name => mocks[name] || require(name), module, exports: module.exports, console, process, setTimeout, clearTimeout, setInterval, clearInterval });
  module.exports.createWindow();
  return { ...module.exports, state, events, localAi };
}

test('Studio abre el panel una sola vez al terminar el saludo visible', async () => {
  const h = createFixture(true);
  const visibility = h.waitForLaunchWindow();
  assert.equal(h.state.isExpanded, false);
  h.state.win.emit('ready-to-show');
  assert.equal(await visibility, true);
  assert.equal(h.state.isExpanded, false);
  h.finishLaunchGreeting();
  h.finishLaunchGreeting();
  assert.equal(h.state.isExpanded, true);
  assert.deepEqual(h.events.filter(([channel]) => channel === 'notch:expanded'), [['notch:expanded', true]]);
});

test('un arranque duplicado espera el saludo y una apertura explícita cancela la espera', () => {
  const h = createFixture(false);
  h.openAfterLaunchGreeting();
  assert.equal(h.state.isExpanded, false);
  h.setExpanded(true);
  h.setExpanded(false);
  h.finishLaunchGreeting();
  assert.equal(h.state.isExpanded, false);
  h.openAfterLaunchGreeting();
  assert.equal(h.state.isExpanded, true);
});

test('la espera de visibilidad concluye si la ventana se cierra antes de mostrarse', async () => {
  const h = createFixture(true);
  const visibility = h.waitForLaunchWindow();
  h.state.win.emit('closed');
  assert.equal(await visibility, false);
  assert.equal(h.state.win, null);
});

test('cambiar forma y separación mantiene la ventana fija, y la escala actualiza sus dimensiones', () => {
  const h = createFixture(false);
  const win = h.state.win;
  assert.equal(win.options.height, 556);
  const previous = h.state.settings;
  h.state.settings = { islandStyle: 'floating', topGap: 12, dockWhenMinimized: false };
  h.applyScreenPlacement(previous);
  assert.equal(win.placedBounds, undefined);

  const beforeScale = h.state.settings;
  h.state.settings = { ...beforeScale, scale: 125 };
  h.applyScreenPlacement(beforeScale);
  assert.equal(win.placedBounds.height, 695);
  assert.equal(win.placedBounds.width, 1100);
  assert.equal(win.zoom, 1.25);
});

test('el monitor elegido por su nombre usa el mismo id para colocar la isla y vuelve al principal al desconectarlo', () => {
  const displays = [{ id: 52, label: 'Dell', bounds: { x: 1920, width: 2560, height: 1440 }, workArea: { y: 24 } }];
  const fixture = createFixture(false, displays);
  assert.equal(fixture.getDisplayOptions()[0].label, 'Dell · 2560 × 1440');
  const previous = fixture.state.settings;
  fixture.state.settings = { monitor: fixture.getDisplayOptions()[0].id };
  fixture.applyScreenPlacement(previous);
  const { win } = fixture.state;
  assert.equal(win.placedBounds.x, 2760);
  assert.equal(win.placedBounds.y, 24);
  displays.pop();
  fixture.repositionWindow();
  assert.equal(win.placedBounds.x, 520);
  assert.equal(win.placedBounds.y, 0);
  assert.equal(fixture.state.settings.monitor, '52');
});

for (const preview of [false, true]) {
  test(`clicking another window collapses the island (${preview ? 'Studio preview' : 'normal profile'})`, () => {
    const h = createFixture(preview);
    h.setExpanded(true);assert.equal(h.state.isExpanded,true);
    h.state.win.emit('blur');
    assert.equal(h.state.isExpanded,false);
    assert.deepEqual(h.events.at(-1), ['notch:expanded', false]);
    assert.deepEqual(h.localAi, [true, false], 'el motor de la IA local se entera de abrir y de cerrar');
  });
}

test('an open file picker keeps the island open until the picker finishes', () => {
  const h = createFixture(true);
  h.setExpanded(true);h.state.dialogOpen=true;h.state.win.emit('blur');
  assert.equal(h.state.isExpanded,true);
  h.state.dialogOpen=false;h.state.win.emit('blur');assert.equal(h.state.isExpanded,false);
});

test('game invitations briefly appear above fullscreen without focusing or expanding the island', () => {
  const h = createFixture(false);
  h.setFullscreenHidden(true); assert.equal(h.state.win.hidden, true);
  h.setGamingPromptVisible(true);
  assert.equal(h.state.win.hidden, false); assert.equal(h.state.isExpanded, false);
  assert.equal(h.state.win.focusCalls || 0, 0); assert.equal(h.isFullscreenActive(), true);
  assert.deepEqual(h.events.at(-1), ['notch:fullscreen', false]);
  h.setGamingPromptVisible(false); assert.equal(h.state.win.hidden, true);
});
test('a game invitation respects an explicitly paused island', () => {
  const h = createFixture(false); h.state.isPaused = true;
  h.setFullscreenHidden(true); h.setGamingPromptVisible(true);
  assert.equal(h.state.win.hidden, true);
});
