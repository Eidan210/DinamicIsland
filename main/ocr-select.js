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

  const me = { hooks, entries: [], closed: false, reading: false, client };
  session = me;
  try {
    const tOpen = Date.now();
    await wait(90); // la isla ya se ocultó: Windows necesita un momento para quitarla de la imagen
    const shots = await captureDisplays(electron);
    const tShot = Date.now();
    if (me.closed) return true;
    if (!shots.length) throw new Error('Windows no permitió capturar la pantalla.');

    const cursor = electron.screen.getCursorScreenPoint();
    const here = electron.screen.getDisplayNearestPoint(cursor);
    // primero el monitor del ratón: es el que se lee antes
    shots.sort((a, b) => (b.display.id === here.id) - (a.display.id === here.id));

    for (const shot of shots) {
      const win = makeWindow(electron, shot.display);
      const entry = { ...shot, win, prepared: null, selected: [], loaded: null, painted: null };
      // se muestra cuando la pantalla congelada ya está pintada (o a los 800 ms, por si acaso)
      entry.painted = new Promise((resolve) => { entry.onPainted = resolve; setTimeout(resolve, 800); });
      entry.loaded = win.loadFile(PAGE).then(() => {
        if (win.isDestroyed()) return;
        win.webContents.send('ocr-select:init', {
          image: shot.image.toDataURL(), width: shot.display.bounds.width, height: shot.display.bounds.height,
          main: shot.display.id === here.id,
        });
      });
      win.on('closed', () => { if (!me.closed) close('cancel'); });
      me.entries.push(entry);
    }
    await Promise.all(me.entries.map(e => e.loaded));
    await Promise.all(me.entries.map(e => e.painted));
    if (me.closed) return true;
    for (const e of me.entries) {
      if (e.win.isDestroyed()) continue;
      e.win.setBounds(e.display.bounds); // con varios escalados, Windows a veces lo coloca mal la primera vez
      if (e.display.id === here.id) { e.win.show(); e.win.focus(); } else e.win.showInactive();
    }
    hooks.onOpen?.();
    diag(`pantalla de Copiar texto: captura ${tShot - tOpen} ms, abierta en ${Date.now() - tOpen} ms (${me.entries.length} monitor(es))`);

    // leer cada monitor, uno tras otro
    for (const e of me.entries) {
      if (me.closed) return true;
      const size = e.image.getSize();
      const t0 = Date.now();
      me.reading = true;
      const scale = e.display.scaleFactor || size.width / e.display.bounds.width;
      const onPartial = (lines) => {
        if (me.closed || e.win.isDestroyed()) return;
        const r = (v) => Math.round(v / scale * 10) / 10;
        e.win.webContents.send('ocr-select:partial', lines.map(l => ({ x0: r(l.x0), y0: r(l.y0), x1: r(l.x1), y1: r(l.y1) })));
      };
      const result = await client.read({ data: e.image.toBitmap(), width: size.width, height: size.height, format: 'bgra' }, { onPartial });
      me.reading = false;
      if (me.closed) return true;
      e.prepared = core.prepare(result.lines, scale);
      diag(`lector preciso: ${result.lines.length} renglones en ${result.ms} ms (total ${Date.now() - t0} ms, proceso ${result.rssMB} MB, pico ${result.peakMB} MB)`);
      if (!e.win.isDestroyed()) e.win.webContents.send('ocr-select:lines', { words: e.prepared.words, lines: e.prepared.lines, blocks: e.prepared.blocks });
    }
    return true;
  } catch (err) {
    if (me.closed) return true; // se cerró a mitad (Esc o el atajo otra vez): no es un fallo
    diag(`lector preciso falló: ${err && err.message}`);
    close('fallback', String(err && err.message || err));
    return true;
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

function close(reason = 'cancel', detail = '', action = 'copy') {
  const me = session;
  if (!me || me.closed) return;
  me.closed = true;
  const text = reason === 'done' ? selectedText() : '';
  session = null;
  for (const e of me.entries) { if (!e.win.isDestroyed()) e.win.destroy(); e.image = null; }
  // cerrado mientras leía: se para el lector para no gastar procesador en algo que ya no se usa
  if (me.reading) { try { me.client.stop(); } catch {} }
  if (reason === 'done') me.hooks.onDone?.(text, action);
  else if (reason === 'fallback') me.hooks.onFallback?.(detail);
  else me.hooks.onCancel?.();
}

let ipcReady = false;
function initIpc(ipcMain = require('electron').ipcMain) {
  if (ipcReady) return;
  ipcReady = true;
  const fromOverlay = (event) => Boolean(session?.entries.some(e => !e.win.isDestroyed() && e.win.webContents === event.sender));
  ipcMain.on('ocr-select:select', (event, words) => { if (fromOverlay(event)) onSelect(event.sender, words); });
  ipcMain.on('ocr-select:done', (event, action) => {
    if (!fromOverlay(event)) return;
    close('done', '', ['copy', 'translate', 'ask'].includes(action) ? action : 'copy');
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
