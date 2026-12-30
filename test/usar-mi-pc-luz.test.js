'use strict';
// La luz de «Usar mi PC»: una ventana que no estorba, sale bajo la isla y se borra al terminar.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const light = require('../main/computer-overlay');

const display = (id, x = 0) => ({ id, bounds: { x, y: 0, width: 1280, height: 720 }, scaleFactor: 1.5 });

function setup({ animations = 'always', islandAt = 200 } = {}) {
  const ipc = new EventEmitter(), windows = [], island = { raised: 0, isDestroyed: () => false, isVisible: () => true, moveTop() { this.raised++; }, getBounds: () => ({ x: islandAt, y: 0, width: 880, height: 556 }) };
  let point = { x: 300, y: 200 };
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options; this.calls = []; this.dead = false; this.sent = [];
      this.webContents = Object.assign(new EventEmitter(), { send: (...args) => this.sent.push(args), setWindowOpenHandler() {} });
      windows.push(this);
    }
    isDestroyed() { return this.dead; }
    destroy() { this.dead = true; this.emit('closed'); }
    loadFile() { return Promise.resolve(); }
  }
  for (const name of ['setAlwaysOnTop', 'setIgnoreMouseEvents', 'setMenuBarVisibility', 'showInactive']) BrowserWindow.prototype[name] = function (...args) { this.calls.push([name, ...args]); };
  light.configureForTests({ electron: () => ({ BrowserWindow, ipcMain: ipc, screen: { getCursorScreenPoint: () => point } }), islandWindow: () => island, settings: () => ({ animations }), log() {} });
  return { ipc, windows, island, move: (x, y) => { point = { x, y }; }, ready: (win) => ipc.emit('pc-luz:ready', { sender: win.webContents }), gone: (win) => ipc.emit('pc-luz:gone', { sender: win.webContents }) };
}
afterEach(() => light.configureForTests());

test('deja pasar los clics, no toma el foco, queda bajo la isla y nace en ella', () => {
  const env = setup();
  light.show(display(1), { provider: 'claude' });
  const [win] = env.windows;
  assert.deepEqual([win.options.focusable, win.options.transparent, win.options.show, win.options.height], [false, true, false, 719]);
  assert.ok(win.calls.some(([name, on, extra]) => name === 'setIgnoreMouseEvents' && on === true && extra === undefined));
  assert.equal(win.calls.some(([name]) => name === 'showInactive'), false, 'no se ve hasta que está lista');
  env.ready(win);
  assert.ok(win.calls.some(([name]) => name === 'showInactive'));
  assert.ok(env.island.raised >= 1);
  assert.deepEqual(win.sent[0], ['pc-luz:state', { light: true, amber: false, own: false, name: 'Claude', still: false, originX: 640 }]);
});

test('sigue al mouse solo mientras lo lleva la IA, en puntos de su monitor', async () => {
  const env = setup();
  light.show(display(2, 1280), { provider: 'gemini' });
  const [win] = env.windows;
  env.move(1300, 40);
  env.ready(win);
  assert.equal(win.sent[0][1].originX, 640, 'la isla está en otro monitor: nace en el centro');
  light.set({ own: true, amber: false });
  assert.deepEqual(win.sent.at(-1), ['pc-luz:pointer', 20, 40]);
  light.click({ x: 1310, y: 50 });
  assert.deepEqual(win.sent.at(-1), ['pc-luz:click', 30, 50]);
  light.set({ own: false });
  const sent = win.sent.length;
  env.move(1400, 90);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(win.sent.length, sent);
});

test('al terminar se despide y la ventana se borra; lo que esperaba a eso se hace entonces', () => {
  const env = setup();
  let after = 0;
  light.show(display(1), { provider: 'claude' });
  const [win] = env.windows;
  env.ready(win);
  light.onceGone(() => after++);
  light.hide();
  assert.deepEqual(win.sent.at(-1), ['pc-luz:state', { light: false, own: false }]);
  assert.deepEqual([win.dead, after], [false, 0]);
  env.gone(win);
  assert.deepEqual([win.dead, after, light.getWindow()], [true, 1, null]);
  light.show(display(1), { provider: 'claude' });
  light.hide();
  assert.equal(env.windows[1].dead, true, 'si aún no se había visto, se quita sin más');
});

test('pasa al monitor que mira la IA, y con «reducir movimiento» se lo dice a la página', () => {
  const env = setup({ animations: 'off' });
  light.show(display(1), { provider: 'claude' });
  env.ready(env.windows[0]);
  assert.equal(env.windows[0].sent[0][1].still, true);
  light.show(display(1), { provider: 'claude' });
  assert.equal(env.windows.length, 1);
  light.show(display(2, 1280), { provider: 'claude' });
  assert.deepEqual([env.windows.length, env.windows[0].dead], [2, true]);
});

test('el ayudante y la app hablan igual, y el cursor va dentro del .exe con todos sus tamaños', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const helper = read('helpers/WinHelper/ComputerModule.cs'), main = read('main/computer-control.js');
  for (const word of ['begin', 'hold', 'cancel']) { assert.ok(helper.includes(`action == "${word}"`), word); assert.ok(main.includes(`action: '${word}'`), word); }
  for (const word of ['user', 'back', 'click']) assert.ok(helper.includes(`@event = "${word}"`), word);
  assert.match(read('helpers/WinHelper/Program.cs'), /AiCursor\.Restore\(\)/);
  const art = require('node:zlib').gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'helpers/WinHelper/ai-cursor.bin')));
  let at = 8;
  const sizes = art.readInt32LE(0), frames = art.readInt32LE(4);
  for (let i = 0; i < sizes; i++) { const side = art.readInt32LE(at); at += 4 + side * side * 4 * frames; }
  assert.deepEqual([sizes, frames, at], [8, 6, art.length]);
});
