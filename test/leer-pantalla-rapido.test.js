'use strict';

// Leer pantalla más rápido y sin trabarse (Dec 30): el lector se abre al pulsar el atajo, empieza a leer
// en cuanto está la captura (sin esperar a que se vea la pantalla), la imagen va tal cual (sin PNG) y la
// luz que baja sigue al lector sin pararse en seco ni saltar.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const engine = require('../main/ocr-paddle/engine');

function loadSelect() {
  const file = require.resolve('../main/ocr-select.js');
  delete require.cache[file];
  const original = Module._load;
  Module._load = function (request, parent, ...rest) {
    if (request === './window-security') return { protectNavigation: () => {} };
    if (request === './diag-log') return { diag: (...a) => { if (process.env.DBG) console.log('DIAG', ...a); } };
    return original.call(this, request, parent, ...rest);
  };
  try { return require(file); } finally { Module._load = original; }
}

// Electron simulado: la página tarda en pintar (paintMs) para ver qué pasa mientras tanto
function fake(paintMs) {
  const log = [];
  const handlers = {};
  const display = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 }, scaleFactor: 1 };
  const img = { isEmpty: () => false, getSize: () => ({ width: 1920, height: 1080 }), resize: () => img, toDataURL: () => { log.push('png'); return 'data:,'; }, toBitmap: () => Buffer.alloc(16) };
  class BrowserWindow {
    constructor() { this.sent = []; const wc = { send: (ch, d) => { this.sent.push([ch, d]); log.push(`send ${ch}`); if (ch === 'ocr-select:init') setTimeout(() => { log.push('painted'); handlers['ocr-select:painted']?.({ sender: wc }); }, paintMs); }, on: () => {}, setWindowOpenHandler: () => {} }; this.webContents = wc; }
    setAlwaysOnTop() {} setMenuBarVisibility() {} setBounds() {} loadFile() { return Promise.resolve(); } on() {}
    show() { log.push('show'); } focus() {} showInactive() { log.push('show'); }
    isDestroyed() { return false; } destroy() {}
  }
  return {
    log, ipcMain: { on: (ch, fn) => { handlers[ch] = fn; } },
    electron: { BrowserWindow, screen: { getAllDisplays: () => [display], getCursorScreenPoint: () => ({ x: 5, y: 5 }), getDisplayNearestPoint: () => display },
      desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail: img }] } },
  };
}

describe('Leer pantalla más rápido', () => {
  it('el lector empieza a leer antes de que la pantalla se vea, y lo que manda llega en orden al verse', async () => {
    const select = loadSelect();
    const f = fake(80);
    select.initIpc(f.ipcMain);
    const client = {
      isAvailable: () => true, stop: () => {},
      read: async (_img, o) => { f.log.push('read'); o.onPartial([{ x0: 1, y0: 2, x1: 3, y1: 4 }], { done: 0.3 }); await new Promise(r => setTimeout(r, 150)); o.onPartial([], { done: 1 }); return { lines: [], ms: 1 }; },
    };
    await select.open({}, { electron: f.electron, client, linger: { done: 0, cancel: 0, fail: 0 } });
    assert.ok(f.log.indexOf('read') < f.log.indexOf('painted'), f.log.join(' > '));
    assert.ok(f.log.indexOf('send ocr-select:reading') > f.log.indexOf('show'), 'lo leído espera a que la pantalla se vea: ' + f.log.join(' > '));
    const win = f.log; // orden: init, (pinta), show, shown, reading, partial 0.3, partial 1, lines
    const order = ['send ocr-select:init', 'show', 'send ocr-select:shown', 'send ocr-select:reading', 'send ocr-select:partial', 'send ocr-select:lines'];
    let at = -1;
    for (const step of order) { const i = win.indexOf(step, at + 1); assert.ok(i > at, `${step} en ${win.join(' > ')}`); at = i; }
    select.close('cancel');
  });

  it('cada trozo leído lleva la hora del lector (la luz calcula su paso aunque lleguen juntos)', async () => {
    const select = loadSelect();
    const f = fake(5);
    select.initIpc(f.ipcMain);
    const sent = [];
    const client = { isAvailable: () => true, stop: () => {}, read: async (_i, o) => { o.onPartial([], { done: 0.5 }); return { lines: [], ms: 1 }; } };
    const BW = f.electron.BrowserWindow;
    f.electron.BrowserWindow = class extends BW { constructor(...a) { super(...a); sent.push(this.sent); } };
    await select.open({}, { electron: f.electron, client, linger: { done: 0, cancel: 0, fail: 0 } });
    const part = sent[0].find(([ch]) => ch === 'ocr-select:partial')[1];
    assert.ok(Number.isFinite(part.t) && part.t >= 0);
    select.close('cancel');
  });

  it('la pantalla congelada va tal cual (BGRA), sin pasarla a PNG', async () => {
    const select = loadSelect();
    const f = fake(5);
    select.initIpc(f.ipcMain);
    const client = { isAvailable: () => true, stop: () => {}, read: async () => ({ lines: [], ms: 1 }) };
    await select.open({}, { electron: f.electron, client, linger: { done: 0, cancel: 0, fail: 0 } });
    assert.ok(!f.log.includes('png'));
    select.close('cancel');
    const page = read('renderer/ocr-select.js');
    assert.match(read('renderer/ocr-select.html'), /<canvas id="shot"><\/canvas>/);
    assert.match(page, /putImageData\(img, 0, 0\)/);
  });

  it('el lector se abre al pulsar el atajo, mientras se captura la pantalla', () => {
    assert.match(read('main/ocr.js'), /if \(precise\) \{ try \{ require\('\.\/ocr-paddle\/client'\)\.warm\?\.\(\); \} catch \{\} \}/);
    assert.match(read('main/ocr-paddle/worker.js'), /if \(msg\.type === 'warm'\)/);
    assert.equal(typeof require('../main/ocr-paddle/client').warm, 'function');
  });

  it('en un PC de 8 hilos o más el lector usa todos menos dos (hasta 6); en uno chico, hasta 4 como antes', () => {
    assert.deepEqual([2, 4, 6, 8, 12, 16, 32].map(n => engine.defaultThreads(n)), [2, 4, 4, 6, 6, 6, 6]);
  });

  it('apartar la isla no espera más de lo necesario aunque la ventana no esté pintando', () => {
    assert.match(read('renderer/modules/ai-quick.js'), /setTimeout\(tell, typeof requestAnimationFrame === 'function' \? 50 : 0\);/);
  });

  it('la luz sigue al lector sin saltar, y la píldora crece desde que se ve con lo que dice dentro', () => {
    const page = read('renderer/ocr-select.js');
    assert.match(page, /const into = data \|\| scan\.frontier >= H \? 0 : scan\.step \* \(1 - AHEAD\) \* \(1 - Math\.exp/);
    assert.match(page, /api\.onShown\?\.\(\(\) => \{ if \(!still && !data\) \{ pill\.openAt = performance\.now\(\);/);
    assert.match(page, /pillContent\(b, t, now, sm\(\(now - pill\.openAt\) \/ 90\)/);
    // sin tarjeta gráfica sigue la versión ligera que salta por franjas; si solo va justo, la luz no salta
    assert.match(page, /if \(body\.classList\.contains\('soft'\)\) \{/);
  });
});
