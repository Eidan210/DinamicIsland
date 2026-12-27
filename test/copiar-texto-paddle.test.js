'use strict';

// «Copiar texto» con el lector preciso (PaddleOCR v6 en un proceso aparte): orden de lectura,
// cuentas de la pantalla de selección, partes del lector que no necesitan el modelo, la pantalla
// con varios monitores (Electron simulado) y el paso al lector de Windows si algo falla.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const { blocks, rebuild } = require('../main/ocr-layout');
const core = require('../main/ocr-select-core');
const engine = require('../main/ocr-paddle/engine');

const item = (text, x0, y0, x1, y1) => ({ text, x0, y0, x1, y1 });

describe('orden de lectura (main/ocr-layout.js)', () => {
  it('párrafo: une los renglones partidos y la palabra cortada con guion', () => {
    const t = rebuild([item('El equipo terminó el mó-', 10, 10, 400, 40), item('dulo de inventario.', 10, 42, 300, 72)], { padded: true });
    assert.equal(t, 'El equipo terminó el módulo de inventario.');
  });

  it('dos ventanas lado a lado: primero una entera y luego la otra', () => {
    // cada ventana con su propio interlineado: sus renglones no van a la misma altura
    const items = [
      item('Notas de la reunión de hoy con todo el equipo', 10, 10, 620, 40),
      item('def vender(producto):', 900, 30, 1200, 56),
      item('y lo que falta para el viernes en ventas', 10, 50, 600, 80),
      item('return producto.id', 960, 66, 1260, 92),
      item('y quién lo revisa el lunes por la mañana', 10, 90, 600, 120),
    ];
    const t = rebuild(items, { padded: true });
    assert.ok(t.indexOf('viernes') < t.indexOf('def vender'), t);
  });

  it('una tabla no se corta en columnas: cada fila sale con tabuladores', () => {
    const rows = [['Producto', 'Precio'], ['Café', '$18.900'], ['Leche', '$4.350']];
    const items = rows.flatMap((r, i) => [item(r[0], 10, 10 + i * 40, 110, 40 + i * 40), item(r[1], 400, 10 + i * 40, 500, 40 + i * 40)]);
    assert.equal(rebuild(items, { padded: true }), 'Producto\tPrecio\nCafé\t$18.900\nLeche\t$4.350');
  });

  it('código: conserva la sangría', () => {
    const items = [
      item('def a():', 10, 10, 100, 36), item('if b:', 50, 40, 110, 66), item('return c', 90, 70, 190, 96),
    ];
    const b = blocks(items, { padded: true });
    assert.equal(b[0].kind, 'code');
    assert.match(b[0].text, /^def a\(\):\n {2,}if b:\n {4,}return c$/);
  });
});

describe('pantalla de selección: cuentas (main/ocr-select-core.js)', () => {
  const lines = [
    { text: 'Hola mundo', x0: 30, y0: 30, x1: 330, y1: 75, words: [{ text: 'Hola', x0: 30, x1: 150 }, { text: 'mundo', x0: 165, x1: 330 }] },
    { text: 'adiós', x0: 30, y0: 150, x1: 180, y1: 195, words: [{ text: 'adiós', x0: 30, x1: 180 }] },
    { text: '_', x0: 0, y0: 600, x1: 1500, y1: 900, words: [{ text: '_', x0: 0, x1: 1500 }] },
  ];

  it('pasa los píxeles a puntos de pantalla según el escalado (150 %)', () => {
    const p = core.prepare(lines, 1.5);
    assert.deepEqual([p.words[0].x0, p.words[0].y0, p.words[1].x1], [20, 20, 220]);
  });

  it('quita las cajas enormes de una sola letra (ruido del detector)', () => {
    const p = core.prepare(lines, 1);
    assert.ok(!p.words.some(w => w.text === '_'));
  });

  it('cada palabra sabe su bloque y el texto sale en orden', () => {
    const p = core.prepare(lines, 1);
    assert.equal(p.blocks.length, 2);
    assert.equal(core.textFor(p, p.words.map(w => w.id)), 'Hola mundo\n\nadiós');
    assert.equal(core.textFor(p, [1]), 'mundo');
  });

  it('zona: las palabras con el centro dentro', () => {
    const p = core.prepare(lines, 1);
    assert.deepEqual(core.wordsInRect(p, { x0: 140, y0: 0, x1: 400, y1: 100 }), [1]);
  });

  it('arrastrar: de una palabra a otra en orden de lectura, en cualquier dirección', () => {
    const p = core.prepare(lines, 1);
    assert.deepEqual(core.wordsBetween(p, 2, 1), [1, 2]);
  });

  it('varios monitores: de izquierda a derecha', () => {
    assert.equal(core.joinDisplays([{ x: 1920, y: 0, text: 'derecha' }, { x: 0, y: 0, text: 'izquierda' }, { x: 3000, y: 0, text: ' ' }]), 'izquierda\n\nderecha');
  });
});

describe('lector preciso: partes sin modelo (main/ocr-paddle/engine.js)', () => {
  it('lee la lista de letras de los metadatos del modelo ONNX (campo 14)', () => {
    const str = (field, s) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([Buffer.from([(field << 3) | 2, b.length]), b]); };
    const entry = Buffer.concat([str(1, 'character'), str(2, 'a\nb\nc')]);
    const model = Buffer.concat([Buffer.from([0x08, 0x07]), Buffer.from([(14 << 3) | 2, entry.length]), entry]);
    const file = path.join(require('node:os').tmpdir(), `michi-onnx-${process.pid}.onnx`);
    fs.writeFileSync(file, model);
    try { assert.deepEqual(engine.onnxMetadata(file), { character: 'a\nb\nc' }); } finally { fs.rmSync(file, { force: true }); }
  });

  it('CTC: sin repetidos ni «nada», y cada letra sabe dónde está', () => {
    const chars = ['', 'h', 'o', 'l', ' '];
    const steps = [1, 1, 0, 2, 3, 3, 0, 4, 1];
    const logits = new Float32Array(steps.length * chars.length);
    steps.forEach((c, t) => { logits[t * chars.length + c] = 1; });
    const r = engine.decode(logits, steps.length, chars.length, 0, chars, 10);
    assert.equal(r.letters.map(l => l.ch).join(''), 'hol h');
    assert.deepEqual([r.letters[0].t0, r.letters[0].t1], [0, 1]);
    const line = engine.toLine({ x0: 100, y0: 0, x1: 200, y1: 20 }, r);
    assert.deepEqual(line.words.map(w => w.text), ['hol', 'h']);
  });

  it('detección: zonas de texto del mapa a cajas, sin las manchas pequeñas', () => {
    const tw = 64, th = 32, prob = new Float32Array(tw * th);
    for (let y = 10; y < 18; y++) for (let x = 5; x < 50; x++) prob[y * tw + x] = 0.9;
    prob[2 * tw + 60] = 0.9; // un punto suelto
    const boxes = engine.boxesFromMap(prob, tw, th, tw, th);
    assert.equal(boxes.length, 1);
    assert.ok(boxes[0].x0 < 5 && boxes[0].x1 > 50 && boxes[0].y0 < 10 && boxes[0].y1 > 18);
  });

  it('franjas: el mismo renglón leído dos veces queda una sola vez', () => {
    const out = engine.dedupe([{ x0: 0, y0: 100, x1: 500, y1: 140 }, { x0: 2, y0: 101, x1: 498, y1: 139 }, { x0: 0, y0: 200, x1: 500, y1: 240 }]);
    assert.equal(out.length, 2);
  });

  it('las franjas no se tragan la memoria: menos de un millón de píxeles cada una', () => {
    assert.ok(engine.STRIP_PIXELS <= 1024 * 1024);
    assert.ok(engine.STRIP_OVERLAP >= 96);
  });
});

// ---------- la pantalla con Electron simulado ----------
function fakeElectron(displays, opts = {}) {
  const windows = [];
  // canales del proceso principal: la pantalla simulada avisa de que ya pintó, como la de verdad
  const handlers = {};
  const ipcMain = { on: (ch, fn) => { handlers[ch] = fn; } };
  const sizeOf = (d) => ({ width: d.size.width * d.scaleFactor, height: d.size.height * d.scaleFactor });
  const img = (size) => ({
    size,
    isEmpty: () => false, getSize: () => size,
    resize: ({ width, height }) => img({ width, height }),
    toDataURL: () => 'data:image/png;base64,AA==',
    toBitmap: () => Buffer.alloc(4),
  });
  class BrowserWindow {
    constructor(o) { this.o = o; this.destroyed = false; this.sent = []; this.handlers = {}; windows.push(this);
      const wc = { send: (ch, d) => { this.sent.push([ch, d]); if (ch === 'ocr-select:init') setTimeout(() => handlers['ocr-select:painted']?.({ sender: wc }), 5); }, on: () => {}, setWindowOpenHandler: () => {} };
      this.webContents = wc; }
    setAlwaysOnTop() {} setMenuBarVisibility() {} setBounds(b) { this.bounds = b; }
    loadFile() { return Promise.resolve(); }
    on(ev, fn) { this.handlers[ev] = fn; }
    show() { this.shown = 'focus'; } focus() {} showInactive() { this.shown = 'inactive'; }
    isDestroyed() { return this.destroyed; } destroy() { this.destroyed = true; }
  }
  return {
    windows, handlers, ipcMain,
    electron: {
      BrowserWindow,
      screen: { getAllDisplays: () => displays, getCursorScreenPoint: () => opts.cursor || { x: 10, y: 10 }, getDisplayNearestPoint: (p) => displays.find(d => p.x >= d.bounds.x && p.x < d.bounds.x + d.bounds.width) || displays[0] },
      desktopCapturer: { getSources: async ({ thumbnailSize }) => displays.map(d => ({ display_id: String(d.id), thumbnail: img(opts.exactThumbs ? sizeOf(d) : thumbnailSize) })) },
    },
  };
}

function loadSelect() {
  const file = require.resolve('../main/ocr-select.js');
  delete require.cache[file];
  const original = Module._load;
  Module._load = function (request, parent, ...rest) {
    if (request === './window-security') return { protectNavigation: () => {} };
    if (request === './diag-log') return { diag: () => {} };
    return original.call(this, request, parent, ...rest);
  };
  try { return require(file); } finally { Module._load = original; }
}

const tick = () => new Promise(r => setTimeout(r, 120));
// sin esperas: la pantalla se quita al momento (en la app espera lo justo para animar la luz de vuelta)
const NOW = { done: 0, cancel: 0, fail: 0 };

describe('pantalla de «Copiar texto» con varios monitores (Electron simulado)', () => {
  const displays = [
    { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: 2, bounds: { x: 1920, y: 0, width: 1707, height: 960 }, size: { width: 1707, height: 960 }, scaleFactor: 1.5 },
  ];

  it('abre una pantalla por monitor, lee primero la del ratón y cada una a su escala', async () => {
    const select = loadSelect();
    const fake = fakeElectron(displays, { cursor: { x: 2500, y: 300 } });
    select.initIpc(fake.ipcMain);
    const reads = [];
    const client = {
      isAvailable: () => true, stop: () => {},
      read: async (image) => { reads.push(image); return { lines: [{ text: `pantalla ${reads.length}`, x0: 30, y0: 30, x1: 330, y1: 75, words: [{ text: 'pantalla', x0: 30, x1: 200 }, { text: String(reads.length), x0: 210, x1: 330 }] }], ms: 10 }; },
    };
    let done = null;
    await select.open({ onDone: (text, action) => { done = { text, action }; } }, { electron: fake.electron, client, linger: NOW });
    assert.equal(fake.windows.length, 2);
    assert.deepEqual(fake.windows.map(w => w.o.x), [1920, 0], 'primero el monitor del ratón');
    assert.equal(fake.windows[0].shown, 'focus');
    assert.equal(fake.windows[1].shown, 'inactive');
    // la captura de cada monitor va a su tamaño real en píxeles
    assert.deepEqual(reads.map(r => [r.width, r.height]), [[2561, 1440], [1920, 1080]]);
    const sentLines = fake.windows[0].sent.find(([ch]) => ch === 'ocr-select:lines')[1];
    assert.equal(sentLines.words[0].x0, 20, 'a 150 % los píxeles se pasan a puntos');
    assert.equal(select.isOpen(), true);
    select.close('done', '', 'translate');
    assert.equal(done.action, 'translate');
    assert.ok(fake.windows.every(w => w.destroyed));
  });

  it('el texto elegido en dos monitores sale de izquierda a derecha', async () => {
    const select = loadSelect();
    const fake = fakeElectron(displays, { exactThumbs: true });
    select.initIpc(fake.ipcMain);
    const client = { isAvailable: () => true, stop: () => {}, read: async (img) => ({ lines: [{ text: img.width === 1920 ? 'izquierda' : 'derecha', x0: 10, y0: 10, x1: 200, y1: 40 }], ms: 5 }) };
    let text = null;
    await select.open({ onDone: (t) => { text = t; } }, { electron: fake.electron, client, linger: NOW });
    // se elige como lo haría cada pantalla, por su canal
    const { handlers } = fake;
    for (const w of fake.windows) handlers['ocr-select:select']({ sender: w.webContents }, [0]);
    handlers['ocr-select:done']({ sender: fake.windows[0].webContents }, 'copy');
    assert.equal(text, 'izquierda\n\nderecha');
  });

  it('si el lector preciso falla, se cierra y pasa al de Windows', async () => {
    const select = loadSelect();
    const fake = fakeElectron(displays.slice(0, 1));
    select.initIpc(fake.ipcMain);
    let fallback = null;
    await select.open({ onFallback: (why) => { fallback = why; } }, { electron: fake.electron, client: { isAvailable: () => true, stop: () => {}, read: async () => { throw new Error('ONNX Runtime no cargó'); } }, linger: NOW });
    assert.match(fallback, /ONNX Runtime/);
    assert.equal(select.isOpen(), false);
    assert.ok(fake.windows.every(w => w.destroyed));
  });

  it('sin los modelos no abre nada (y se usa el de Windows)', async () => {
    const select = loadSelect();
    const fake = fakeElectron(displays.slice(0, 1));
    assert.equal(await select.open({}, { electron: fake.electron, client: { isAvailable: () => false } }), false);
    assert.equal(fake.windows.length, 0);
  });

  it('cerrar mientras lee para el lector y no cuenta como fallo', async () => {
    const select = loadSelect();
    const fake = fakeElectron(displays.slice(0, 1));
    select.initIpc(fake.ipcMain);
    let stopped = 0, fallback = 0, cancelled = 0;
    const client = { isAvailable: () => true, stop: () => { stopped++; }, read: () => new Promise((_, rej) => setTimeout(() => rej(new Error('Lector detenido.')), 60)) };
    const opening = select.open({ onFallback: () => { fallback++; }, onCancel: () => { cancelled++; } }, { electron: fake.electron, client, linger: NOW });
    await tick();
    select.close('cancel');
    await opening;
    await tick();
    assert.equal(stopped, 1);
    assert.equal(cancelled, 1);
    assert.equal(fallback, 0);
  });

  it('la píldora del escaneo va en la pantalla de la isla, a su altura', async () => {
    const select = loadSelect();
    const fake = fakeElectron(displays, { cursor: { x: 2500, y: 300 } });
    select.initIpc(fake.ipcMain);
    const client = { isAvailable: () => true, stop: () => {}, read: async () => ({ lines: [], ms: 1 }) };
    await select.open({ island: { cx: 960, top: 12, k: 1 } }, { electron: fake.electron, client, linger: NOW });
    const inits = fake.windows.map(w => w.sent.find(([ch]) => ch === 'ocr-select:init')[1]);
    assert.deepEqual(inits.map(i => i.pill), [null, { x: 960, y: 12, k: 1 }], 'solo en la pantalla de la isla (la de la izquierda)');
    assert.ok(inits.every(i => i.firstStrip > 0 && i.firstStrip <= 1));
    assert.ok(fake.windows.every(w => w.sent.some(([ch]) => ch === 'ocr-select:reading')), 'cada pantalla sabe cuándo empieza su lectura');
    select.close('cancel');
  });

  it('el lector dice hasta dónde va leído en cada franja (la luz baja a ese ritmo)', async () => {
    const select = loadSelect();
    const fake = fakeElectron(displays.slice(0, 1));
    select.initIpc(fake.ipcMain);
    const client = { isAvailable: () => true, stop: () => {}, read: async (_img, o) => { o.onPartial([], { done: 0.3 }); o.onPartial([{ x0: 10, y0: 400, x1: 90, y1: 420 }], { done: 1 }); return { lines: [], ms: 1 }; } };
    await select.open({}, { electron: fake.electron, client, linger: NOW });
    const parts = fake.windows[0].sent.filter(([ch]) => ch === 'ocr-select:partial').map(([, d]) => d);
    assert.deepEqual(parts.map(p => [p.done, p.lines.length]), [[0.3, 0], [1, 1]]);
    select.close('cancel');
  });

  it('Esc: la luz vuelve a la isla y luego se quita la pantalla (el lector se para al momento)', async () => {
    const select = loadSelect();
    const fake = fakeElectron(displays.slice(0, 1));
    select.initIpc(fake.ipcMain);
    let stopped = 0, cancelled = 0;
    const client = { isAvailable: () => true, stop: () => { stopped++; }, read: () => new Promise(() => {}) };
    void select.open({ onCancel: () => { cancelled++; } }, { electron: fake.electron, client, linger: { done: 0, cancel: 60, fail: 0 } });
    await tick();
    select.close('cancel');
    assert.equal(stopped, 1);
    assert.ok(fake.windows[0].sent.some(([ch]) => ch === 'ocr-select:closing'));
    assert.equal(fake.windows[0].destroyed, false, 'aún anima la vuelta');
    assert.equal(select.isOpen(), false, 'el atajo puede volver a abrir enseguida');
    await tick();
    assert.equal(fake.windows[0].destroyed, true);
    assert.equal(cancelled, 1);
  });

  it('cerrar antes de que se abra (atajo dos veces seguidas) no deja ventanas', async () => {
    const select = loadSelect();
    const fake = fakeElectron(displays);
    const client = { isAvailable: () => true, stop: () => {}, read: async () => ({ lines: [], ms: 1 }) };
    const opening = select.open({}, { electron: fake.electron, client, linger: NOW });
    select.close('cancel');
    await opening;
    assert.ok(fake.windows.every(w => w.destroyed));
    assert.equal(select.isOpen(), false);
  });
});

describe('«Copiar texto» en Michi (main/ocr.js) con el lector preciso', () => {
  function loadOcr(selectFake, win = null, appState = { settings: {} }, keep = false) {
    const sent = { helper: [], renderer: [], quick: [] };
    appState.win = win;
    const fakes = {
      electron: { clipboard: { writeText: (t) => { sent.clip = t; } }, shell: {} },
      './state': { state: appState },
      './bridge': { sendToRenderer: (channel, data) => sent.renderer.push([channel, data]) },
      './helper': { sendToHelper: line => sent.helper.push(line), onHelperMessage: () => {}, onHelperStatus: () => {}, getHelperStatus: () => 'ok' },
      './notices': { addNotice: () => {}, clearNotice: () => {} },
      './ai-quick': { openAiQuick: (d) => sent.quick.push(d), closeAiQuick: () => {} },
      './window': { setExpanded: () => {}, setFullscreenHidden: (v) => { appState.fullscreenHidden = v; sent.fullscreen = v; } },
      './voice': { cancelVoice: () => {} },
      './diag-log': { diag: () => {} },
      './ocr-paddle/client': { isAvailable: () => true },
      './ocr-select': selectFake,
    };
    const original = Module._load;
    Module._load = function (request, parent, ...rest) {
      if (Object.prototype.hasOwnProperty.call(fakes, request)) return fakes[request];
      return original.call(this, request, parent, ...rest);
    };
    const file = require.resolve('../main/ocr.js');
    delete require.cache[file];
    // keep: los require de después (dentro de main/ocr.js) siguen viendo los módulos falsos hasta done()
    if (keep) return { ocr: require(file), sent, done: () => { Module._load = original; } };
    try { return { ocr: require(file), sent }; } finally { Module._load = original; }
  }

  it('usa la pantalla nueva y lo elegido llega a la isla (con Traducir si se pidió)', async () => {
    let hooks = null, open = false;
    const { ocr, sent } = loadOcr({ initIpc: () => {}, isOpen: () => open, close: () => {}, open: async (h) => { hooks = h; open = true; return true; } });
    ocr.startOcrCapture();
    await tick();
    assert.equal(sent.helper.filter(l => l.startsWith('ocr capture')).length, 0, 'no abre el selector de Windows');
    hooks.onDone('Hola', 'translate');
    assert.equal(sent.clip, 'Hola');
    const result = sent.renderer.filter(([ch]) => ch === 'ocr:result').at(-1)[1];
    assert.equal(result.then, 'translate');
    assert.equal(result.engine, 'paddle');
    assert.equal(ocr.getOcrStatus().capturing, false);
  });

  it('la isla se vuelve invisible, se oculta solo para la captura y vuelve ya con la tarjeta', async () => {
    const calls = [];
    const win = {
      visible: true, isDestroyed: () => false, isVisible() { return this.visible; },
      hide() { this.visible = false; calls.push('hide'); }, showInactive() { this.visible = true; calls.push('show'); },
      setIgnoreMouseEvents: (on, o) => calls.push(`ratón ${on}${o?.forward ? ' (pasa)' : ''}`), focus: () => {},
    };
    let hooks = null;
    const { ocr, sent } = loadOcr({ initIpc: () => {}, isOpen: () => false, close: () => {}, open: async (h) => { hooks = h; return true; } }, win);
    ocr.startOcrCapture();
    await tick();
    const fades = () => sent.renderer.filter(([ch]) => ch === 'ocr:island-fade').map(([, d]) => d);
    assert.deepEqual(fades(), [true], 'primero la isla se vuelve invisible');
    assert.equal(win.visible, true, 'su ventana aún no se oculta');
    const capturing = hooks.beforeCapture();
    ocr.islandFadedOut(); // la página avisa de que ya la pintó invisible
    await capturing;
    assert.equal(win.visible, false, 'oculta mientras se captura: nunca sale en la imagen');
    hooks.afterCapture();
    assert.equal(win.visible, true, 'vuelve enseguida, todavía invisible');
    const shown = hooks.onDone('Hola', 'copy');
    assert.deepEqual(fades(), [true, 'card'], 'se deja ver cuando ya tiene la forma de la tarjeta');
    ocr.cardShown();
    await shown;
    assert.deepEqual(calls.filter(c => c === 'hide' || c === 'show'), ['hide', 'show']);
  });

  // En Windows la pantalla del escaneo tapa el monitor y el ayudante la tomaba por un juego en pantalla
  // completa: la isla se escondía y al quitarla no volvía (había que llamarla con Ctrl + Alt + T).
  for (const [exit, finish] of [
    ['al copiar', (h) => h.onDone('Hola', 'copy')],
    ['con Esc', (h) => h.onCancel()],
    ['si el lector falla', (h) => h.onFallback('no cargó')],
  ]) {
    it(`la pantalla del escaneo no cuenta como pantalla completa y al quitarla se vuelve a mirar (${exit})`, async (t) => {
      let hooks = null, open = false;
      const appState = { settings: {}, fullscreenHidden: false };
      const { ocr, sent, done } = loadOcr({ initIpc: () => {}, isOpen: () => open, close: () => {}, open: async (h) => { hooks = h; open = true; return true; } }, null, appState, true);
      t.after(done);
      ocr.startOcrCapture();
      await tick();
      assert.ok(sent.helper.includes('fullscreen pause'), 'el ayudante deja de mirar mientras está abierta');
      assert.equal(ocr.ownScreenUp(), true, 'lo que vea en pantalla completa es la pantalla de Michi');
      appState.fullscreenHidden = true; // por si llegó a marcarse (un ayudante viejo)
      finish(hooks);
      open = false;
      hooks.onClosed();
      assert.equal(appState.fullscreenHidden, false, 'la isla vuelve a su sitio');
      assert.equal(sent.helper.at(-1), 'fullscreen resume', 'y el ayudante vuelve a mirar');
      assert.equal(ocr.ownScreenUp(), true, 'un momento después aún no cuenta (Windows tarda en enterarse)');
    });
  }

  it('si ya había algo en pantalla completa antes de empezar, la isla sigue escondida', async (t) => {
    let hooks = null, open = false;
    const appState = { settings: {}, fullscreenHidden: true };
    const { ocr, done } = loadOcr({ initIpc: () => {}, isOpen: () => open, close: () => {}, open: async (h) => { hooks = h; open = true; return true; } }, null, appState, true);
    t.after(done);
    ocr.startOcrCapture();
    await tick();
    hooks.onCancel();
    open = false;
    hooks.onClosed();
    assert.equal(appState.fullscreenHidden, true);
  });

  it('si la pantalla no llegó a abrirse, la pantalla completa vuelve a contar', async () => {
    const { ocr, sent } = loadOcr({ initIpc: () => {}, isOpen: () => false, close: () => {}, open: async () => false });
    ocr.startOcrCapture();
    await tick();
    assert.ok(sent.helper.includes('fullscreen resume'));
  });

  it('si falla, abre el selector de Windows', async () => {
    let hooks = null;
    const { ocr, sent } = loadOcr({ initIpc: () => {}, isOpen: () => false, close: () => {}, open: async (h) => { hooks = h; return true; } });
    ocr.startOcrCapture();
    await tick();
    hooks.onFallback('no cargó');
    assert.equal(sent.helper.filter(l => l.startsWith('ocr capture')).length, 1);
  });

  it('el atajo otra vez con la pantalla abierta la cierra', async () => {
    let closed = 0, open = false;
    const select = { initIpc: () => {}, isOpen: () => open, close: () => { closed++; open = false; }, open: async () => { open = true; return true; } };
    const { ocr } = loadOcr(select);
    ocr.startOcrCapture();
    await tick();
    ocr.startOcrCapture();
    assert.equal(closed, 1);
  });
});

describe('instalador: el lector preciso va con versión y huella fijas', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const prep = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'prepare-ocr.cjs'), 'utf8');

  it('ONNX Runtime con versión exacta y sin lo que no se usa (DirectML, otros sistemas)', () => {
    assert.equal(pkg.dependencies['onnxruntime-node'], '1.31.1');
    assert.ok(pkg.build.files.some(f => /DirectML\.dll/.test(f) && f.startsWith('!')));
    assert.ok(pkg.build.files.some(f => /\{darwin,linux\}/.test(f) && f.startsWith('!')));
    assert.ok(pkg.build.asarUnpack.some(f => /onnxruntime-node\/bin\/napi-v6\/win32\/x64/.test(f)));
  });

  it('los modelos salen del paquete oficial de RapidOCR con su SHA-256, y van sus licencias', () => {
    assert.match(prep, /files\.pythonhosted\.org\/packages\/.*rapidocr-\$\{name\}|rapidocr-\$\{version\}-py3-none-any\.whl/);
    assert.match(prep, /2ee479ab844a802aaffb22b8dd3ae05b5a5f73094578cfdd533c16bf8431a31d/);
    assert.match(prep, /MODEL_LICENSES/);
    assert.ok(pkg.build.extraResources.some(r => r.to === 'ocr'));
    assert.ok(pkg.scripts['build:installer'].includes('prepare:ocr'));
  });
});
