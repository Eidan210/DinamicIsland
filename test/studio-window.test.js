'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createFixture(preview = false) {
  const events = [];
  const state = { settings: {}, win: null, isExpanded: false, dialogOpen: false, aiQuickOpen: false };
  class Window extends EventEmitter {
    constructor(options) { super();this.options=options;this.webContents=new EventEmitter();this.webContents.setWindowOpenHandler=()=>{}; }
    loadFile() {} setIgnoreMouseEvents() {} isDestroyed() { return false; } focus() { this.focusCalls = (this.focusCalls || 0) + 1; } showInactive() { this.hidden = false; } hide() { this.hidden = true; }
  }
  const mocks = {
    electron: { app: { commandLine: { hasSwitch: () => preview } }, BrowserWindow: Window, Menu: {}, screen: { getAllDisplays: () => [], getPrimaryDisplay: () => ({bounds:{x:0,y:0,width:1920,height:1080},workArea:{y:0}}) } },
    './state': { IS_DEV: false, ROOT_DIR: path.join(__dirname, '..'), state },
    './bridge': { sendToRenderer: (...args) => events.push(args) }, './pomodoro': {}, './music': {},
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../main/window.js'), 'utf8'), { require: name => mocks[name] || require(name), module, exports: module.exports, console, process, setTimeout, clearTimeout, setInterval, clearInterval });
  module.exports.createWindow();
  return { ...module.exports, state, events };
}

for (const preview of [false, true]) {
  test(`clicking another window collapses the island (${preview ? 'Studio preview' : 'normal profile'})`, () => {
    const h = createFixture(preview);
    h.setExpanded(true);assert.equal(h.state.isExpanded,true);
    h.state.win.emit('blur');
    assert.equal(h.state.isExpanded,false);
    assert.deepEqual(h.events.at(-1), ['notch:expanded', false]);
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
