'use strict';

// Los widgets del escritorio se revisan cada 5 s, pero solo se vuelven a pintar
// cuando algo cambió (la hora va por minutos).

const test = require('node:test');
const assert = require('node:assert/strict');

test('widgets: no vuelve a pintar lo mismo en cada revisión', async () => {
  const mod = require('../main/plus/widgets');
  let settings = { desktopWidgets: true, desktopWidgetItems: ['clock', 'tasks'] };
  const painted = [];
  let loaded;
  class FakeWin {
    constructor() { this.destroyed = false; this.webContents = { executeJavaScript: async (code) => { painted.push(code); }, on() {}, setWindowOpenHandler() {} }; }
    loadFile() { return new Promise((resolve) => { loaded = resolve; }); }
    on() {}
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
    setBounds() {}
    showInactive() {}
  }
  let tasks = null;
  mod.configureForTests({
    premium: () => true, settings: () => settings,
    electron: () => ({ BrowserWindow: FakeWin }), display: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
    music: () => null, pomodoro: () => null, tasks: () => tasks, weather: async () => null,
  });
  try {
    mod.syncWidgets();
    loaded();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(painted.length, 1, 'se pinta al abrir');
    mod.syncWidgets();
    mod.syncWidgets();
    assert.equal(painted.length, 1, 'nada cambió: no se repinta');
    tasks = { tasks: [{ id: 't1', text: 'Comprar pan', done: false }] };
    mod.syncWidgets();
    assert.equal(painted.length, 2, 'cambió algo: se repinta');
    settings = { ...settings, desktopWidgets: false };
    mod.syncWidgets();
  } finally {
    mod.configureForTests(null);
  }
});
