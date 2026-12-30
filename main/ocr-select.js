// =============================================================================
//  main/ocr-select.js — Pantalla nueva de «Copiar texto» (lector preciso)
// -----------------------------------------------------------------------------
//  1. Congela cada monitor (captura sin la isla).
//  2. Abre encima una pantalla por monitor: se oscurece y un brillo la recorre
//     mientras el lector preciso (PaddleOCR, en un proceso aparte) la lee.
//  3. Los renglones encontrados se iluminan; clic elige un bloque, arrastrar
//     elige palabras o una zona, Mayús + clic añade.
//  4. Copiar / Traducir / Preguntar llevan el texto a la isla, como siempre.
//
//  Si el lector preciso falla, se cierra esta pantalla y se abre el selector de
//  siempre con el lector de Windows. Nada sale del equipo.
// =============================================================================

'use strict';

const path = require('node:path');
const core = require('./ocr-select-core');

const PAGE = path.join(__dirname, '..', 'renderer', 'ocr-select.html');
const PRELOAD = path.join(__dirname, 'ocr-select-preload.js');

let session = null;
// cuánto espera la pantalla antes de quitarse: lo justo para que se vea la luz volver a la isla
const LINGER = { done: 60, cancel: 240, fail: 700 };

const diag = (msg) => { try { require('./diag-log').diag('ocr', msg); } catch {} };
const wait = (ms) => new Promise(r => setTimeout(r, ms));

function isOpen() { return Boolean(session); }

/** Captura cada monitor a su resolución real. Devuelve [{ display, image }]. */
async function captureDisplays(electron) {
  const { desktopCapturer, screen } = electron;
  const displays = screen.getAllDisplays();
  const px = (d) => ({ width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) });
  const max = displays.reduce((m, d) => { const p = px(d); return { width: Math.max(m.width, p.width), height: Math.max(m.height, p.height) }; }, { width: 0, height: 0 });
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: max });
  return displays.map((display, i) => {
    const source = sources.find(s => s.display_id === String(display.id)) || (displays.length === sources.length ? sources[i] : null);
    if (!source || source.thumbnail.isEmpty()) return null;
    const want = px(display);
    let image = source.thumbnail;
    const size = image.getSize();
    if (size.width !== want.width || size.height !== want.height) image = image.resize({ ...want, quality: 'best' });
    return { display, image };
  }).filter(Boolean);
}

function makeWindow(electron, display) {
  const { BrowserWindow } = electron;
  const { protectNavigation } = require('./window-security');
  const win = new BrowserWindow({
    ...display.bounds,
    show: false, frame: false, transparent: false, backgroundColor: '#000000',
    resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, enableLargerThanScreen: true,
    title: 'Michi · Copiar texto',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setMenuBarVisibility?.(false);
  protectNavigation(win.webContents);
  return win;
}

/**
 * Abre la pantalla nueva. Devuelve false si no se puede (y entonces se usa el lector de Windows).
 * hooks: { onDone(text, action), onCancel(), onFallback(reason) }
 */
async function open(hooks = {}, deps = {}) {
  if (session) return true;
  const electron = deps.electron || require('electron');
  const client = deps.client || require('./ocr-paddle/client');
  if (!client.isAvailable()) return false;

  const me = { hooks, entries: [], closed: false, reading: false, client, linger: deps.linger ?? LINGER };
  session = me;
  try {
    const tOpen = Date.now();
    await hooks.beforeCapture?.(); // la isla se vuelve invisible y se oculta su ventana
    const tFaded = Date.now();
    await wait(90); // la isla ya se ocultó: Windows necesita un momento para quitarla de la imagen
    const shots = await captureDisplays(electron);
    const tShot = Date.now();
    hooks.afterCapture?.(); // la isla ya no hace falta oculta: vuelve invisible, debajo de esta pantalla
    if (me.closed) return true;
    if (!shots.length) throw new Error('Windows no permitió capturar la pantalla.');

    const cursor = electron.screen.getCursorScreenPoint();
    const here = electron.screen.getDisplayNearestPoint(cursor);
    // primero el monitor del ratón: es el que se lee antes
    shots.sort((a, b) => (b.display.id === here.id) - (a.display.id === here.id));

    // la píldora que lleva el escaneo va donde está la isla (oculta para la captura): parece la isla misma
    const pillOn = pillSpot(electron, shots, hooks.island, here);
    const animations = ['off', 'system', 'always'].includes(hooks.animations) ? hooks.animations : 'system';
    for (const shot of shots) {
      const win = makeWindow(electron, shot.display);
      // queue: lo que el lector manda antes de que la pantalla se vea (lee desde la captura, no desde que se ve)
      const entry = { ...shot, win, prepared: null, selected: [], loaded: null, painted: null, live: false, queue: [] };
      // se muestra cuando la pantalla congelada ya está pintada (o a los 800 ms, por si acaso)
      entry.painted = new Promise((resolve) => { entry.onPainted = resolve; setTimeout(resolve, 800); });
      const size = shot.image.getSize();
      entry.loaded = win.loadFile(PAGE).then(() => {
        if (win.isDestroyed()) return;
        win.webContents.send('ocr-select:init', {
          // la imagen tal cual (BGRA): sin pasarla a PNG, que en 4K tardaba casi medio segundo
          bitmap: shot.image.toBitmap(), bw: size.width, bh: size.height,
          width: shot.display.bounds.width, height: shot.display.bounds.height,
          main: shot.display.id === here.id,
          pill: pillOn && pillOn.display === shot.display.id ? pillOn.spot : null,
          animations,
          // sin aceleración gráfica (el compositor va por procesador) se usa la versión ligera desde el principio
          lite: process.env.MICHI_OCR_FX === 'full' ? false : softwareCompositing(electron),
          fx: process.env.MICHI_OCR_FX === 'full' ? 'full' : '',
          // hasta dónde llega la primera franja del lector (la luz baja hasta ahí mientras la lee)
          firstStrip: firstStrip(size),
        });
      });
      win.on('closed', () => { if (!me.closed) close('cancel'); });
      me.entries.push(entry);
    }
    // el lector empieza ya, a la vez que se abre la pantalla
    const reading = readAll(me);
    reading.catch(() => {});
    await Promise.all(me.entries.map(e => e.loaded));
    await Promise.all(me.entries.map(e => e.painted));
    if (me.closed) return true;
    for (const e of me.entries) {
      if (e.win.isDestroyed()) continue;
      e.win.setBounds(e.display.bounds); // con varios escalados, Windows a veces lo coloca mal la primera vez
      if (e.display.id === here.id) { e.win.show(); e.win.focus(); } else e.win.showInactive();
      e.win.webContents.send('ocr-select:shown');
      // lo que el lector ya mandó, en orden y con su hora: la luz sigue al lector desde donde va
      e.live = true;
      for (const [ch, data] of e.queue.splice(0)) e.win.webContents.send(ch, data);
    }
    hooks.onOpen?.();
    diag(`pantalla de Copiar texto: captura ${tShot - tOpen} ms (isla ${tFaded - tOpen} ms), abierta en ${Date.now() - tOpen} ms (${me.entries.length} monitor(es))`);
    await reading;
    return true;
  } catch (err) {
    if (me.closed) return true; // se cerró a mitad (Esc o el atajo otra vez): no es un fallo
    diag(`lector preciso falló: ${err && err.message}`);
    // la isla dice «Uso el lector de Windows» un momento y luego sale el selector de siempre
    me.reading = false;
    for (const e of me.entries) if (!e.win.isDestroyed()) e.win.webContents.send('ocr-select:failed');
    if (me.linger.fail) await wait(me.linger.fail);
    close('fallback', String(err && err.message || err));
    return true;
  }
}

/** Manda a una pantalla, o lo guarda hasta que se vea. */
function post(e, ch, data) {
  if (e.win.isDestroyed()) return;
  if (e.live) e.win.webContents.send(ch, data);
  else e.queue.push([ch, data]);
}

/** Lee cada monitor, uno tras otro, desde que está la captura. */
async function readAll(me) {
  for (const e of me.entries) {
    if (me.closed) return;
    const size = e.image.getSize();
    const t0 = Date.now();
    me.reading = true;
    post(e, 'ocr-select:reading', { t: 0 });
    const scale = e.display.scaleFactor || size.width / e.display.bounds.width;
    const onPartial = (lines, info) => {
      if (me.closed || e.win.isDestroyed()) return;
      const r = (v) => Math.round(v / scale * 10) / 10;
      const done = Number.isFinite(info?.done) ? Math.max(0, Math.min(1, info.done)) : null;
      // t: ms desde que empezó a leer este monitor (la pantalla calcula el paso del lector con esto)
      post(e, 'ocr-select:partial', { lines: lines.map(l => ({ x0: r(l.x0), y0: r(l.y0), x1: r(l.x1), y1: r(l.y1) })), done, t: Date.now() - t0 });
    };
    const result = await me.client.read({ data: e.image.toBitmap(), width: size.width, height: size.height, format: 'bgra' }, { onPartial });
    me.reading = false;
    if (me.closed) return;
    e.prepared = core.prepare(result.lines, scale);
    diag(`lector preciso: ${result.lines.length} renglones en ${result.ms} ms (total ${Date.now() - t0} ms, arranque ${result.startMs ?? '?'} ms, modelos ${result.timing?.engine ?? '?'} ms, det ${result.timing?.det} ms, rec ${result.timing?.rec} ms, proceso ${result.rssMB} MB, pico ${result.peakMB} MB)`);
    post(e, 'ocr-select:lines', { words: e.prepared.words, lines: e.prepared.lines, blocks: e.prepared.blocks });
  }
}

function onSelect(sender, words) {
  const e = session?.entries.find(x => !x.win.isDestroyed() && x.win.webContents === sender);
  if (!e) return;
  e.selected = Array.isArray(words) ? words.slice(0, 20000) : [];
  const total = session.entries.reduce((n, x) => n + x.selected.length, 0);
  for (const x of session.entries) if (x !== e && !x.win.isDestroyed()) x.win.webContents.send('ocr-select:selection', { total });
}

function selectedText() {
  if (!session) return '';
  return core.joinDisplays(session.entries.map(e => ({
    x: e.display.bounds.x, y: e.display.bounds.y,
    text: e.prepared ? core.textFor(e.prepared, e.selected) : '',
  })));
}

// La captura que viaja a la isla: lo elegido (o la zona sin texto) recortado de la pantalla congelada.
// Como mucho 720 × 480 en JPEG: se ve nítida en la tarjeta y pesa poco.
const CAPTURE_MAX = { width: 720, height: 480 };
function selectedCapture() {
  if (!session) return null;
  const withWords = session.entries.filter(e => e.prepared && e.selected.length).sort((a, b) => b.selected.length - a.selected.length)[0];
  const e = withWords || session.entries.find(x => x.zone);
  if (!e || !e.image) return null;
  try {
    const cap = core.captureFor(e.prepared, withWords ? e.selected : [], withWords ? null : e.zone, e.display.bounds);
    if (!cap) return null;
    const size = e.image.getSize();
    const k = size.width / e.display.bounds.width;
    const r = cap.rect;
    const px = { x: Math.round(r.x * k), y: Math.round(r.y * k), width: Math.max(1, Math.round(r.width * k)), height: Math.max(1, Math.round(r.height * k)) };
    px.width = Math.min(px.width, size.width - px.x); px.height = Math.min(px.height, size.height - px.y);
    let img = e.image.crop(px);
    const fit = Math.min(1, CAPTURE_MAX.width / px.width, CAPTURE_MAX.height / px.height);
    if (fit < 1) img = img.resize({ width: Math.max(1, Math.round(px.width * fit)), height: Math.max(1, Math.round(px.height * fit)), quality: 'best' });
    const out = img.getSize();
    return { src: `data:image/jpeg;base64,${img.toJPEG(84).toString('base64')}`, width: out.width, height: out.height, lines: cap.lines, zone: !withWords };
  } catch (err) {
    diag(`no se pudo recortar la captura: ${err && err.message}`);
    return null;
  }
}

function close(reason = 'cancel', detail = '', action = 'copy') {
  const me = session;
  if (!me || me.closed) return;
  me.closed = true;
  const text = reason === 'done' ? selectedText() : '';
  const capture = reason === 'done' ? selectedCapture() : null;
  session = null;
  // cerrado mientras leía: se para el lector para no gastar procesador en algo que ya no se usa
  if (me.reading) { try { me.client.stop(); } catch {} }
  const destroy = () => {
    for (const e of me.entries) { if (!e.win.isDestroyed()) e.win.destroy(); e.image = null; }
    me.hooks.onClosed?.(); // la pantalla ya no está: Michi vuelve a mirar si hay algo en pantalla completa
  };
  if (reason === 'done') {
    // la isla se abre en su tarjeta debajo y la pantalla se quita justo después: sin hueco entre las dos
    // (si la isla avisa cuando ya pintó su tarjeta, se espera a eso: en un PC lento no se ve la isla vieja en medio)
    const shown = me.hooks.onDone?.(text, action, capture);
    if (shown && typeof shown.then === 'function') shown.then(() => later(destroy, me.linger.done), () => later(destroy, me.linger.done));
    else later(destroy, me.linger.done);
  } else if (reason === 'fallback') {
    destroy();
    me.hooks.onFallback?.(detail);
  } else {
    // Esc o el atajo otra vez: la luz vuelve a la isla (la pantalla lo anima) y luego se quita
    for (const e of me.entries) if (!e.win.isDestroyed()) e.win.webContents.send('ocr-select:closing');
    later(() => { destroy(); me.hooks.onCancel?.(); }, me.linger.cancel);
  }
}

/** ¿Chrome compone la pantalla sin la tarjeta gráfica? Entonces cada efecto le quita procesador al lector. */
function softwareCompositing(electron) {
  try {
    const st = electron.app?.getGPUFeatureStatus?.();
    return Boolean(st && !/^enabled/.test(String(st.gpu_compositing || '')));
  } catch {
    return false;
  }
}

const later = (fn, ms) => (ms ? setTimeout(fn, ms) : fn());

/** Dónde va la píldora del escaneo: en la pantalla de la isla y a su altura (o arriba en el centro). */
function pillSpot(electron, shots, island, here) {
  const inside = (d, x, y) => x >= d.bounds.x && x < d.bounds.x + d.bounds.width && y >= d.bounds.y && y < d.bounds.y + d.bounds.height;
  const at = island && shots.find(s => inside(s.display, island.cx, island.top));
  if (at) {
    const d = at.display;
    return { display: d.id, spot: { x: island.cx - d.bounds.x, y: island.top - d.bounds.y, k: island.k || 1 } };
  }
  const d = (shots.find(s => s.display.id === here.id) || shots[0]).display;
  const work = d.workArea || d.bounds;
  return { display: d.id, spot: { x: d.bounds.width / 2, y: work.y - d.bounds.y + 12, k: 1 } };
}

/** Qué parte de la pantalla lee el lector en su primera franja (la misma cuenta que engine.detect). */
function firstStrip(size) {
  const { STRIP_PIXELS = 640 * 1024 } = (() => { try { return require('./ocr-paddle/engine'); } catch { return {}; } })();
  const h = Math.max(256, Math.min(size.height, Math.floor(STRIP_PIXELS / Math.max(1, size.width) / 32) * 32));
  return Math.min(1, h / Math.max(1, size.height));
}

let ipcReady = false;
function initIpc(ipcMain = require('electron').ipcMain) {
  if (ipcReady) return;
  ipcReady = true;
  const fromOverlay = (event) => Boolean(session?.entries.some(e => !e.win.isDestroyed() && e.win.webContents === event.sender));
  ipcMain.on('ocr-select:select', (event, words) => { if (fromOverlay(event)) onSelect(event.sender, words); });
  ipcMain.on('ocr-select:done', (event, action, zone) => {
    if (!fromOverlay(event)) return;
    // una zona sin texto: va a la isla para que Michi te cuente qué se ve
    const e = session.entries.find(x => !x.win.isDestroyed() && x.win.webContents === event.sender);
    const z = zone && typeof zone === 'object' ? zone : null;
    if (e && z && ['x0', 'y0', 'x1', 'y1'].every(k => Number.isFinite(z[k]))) e.zone = { x0: z.x0, y0: z.y0, x1: z.x1, y1: z.y1 };
    close('done', '', ['copy', 'translate', 'ask', 'explain'].includes(action) ? action : 'copy');
  });
  ipcMain.on('ocr-select:cancel', (event) => { if (fromOverlay(event)) close('cancel'); });
  ipcMain.on('ocr-select:painted', (event) => {
    const e = session?.entries.find(x => !x.win.isDestroyed() && x.win.webContents === event.sender);
    e?.onPainted?.();
  });
}

/** Para las pruebas: lo leído y lo elegido en cada monitor. */
function snapshot() {
  return session ? session.entries.map(e => ({ display: e.display.id, prepared: e.prepared, selected: e.selected.slice() })) : [];
}

module.exports = { open, close, isOpen, initIpc, selectedText, snapshot };
