'use strict';

// =============================================================================
//  main/computer-overlay.js — La luz de toda la pantalla mientras la IA usa tu PC
// -----------------------------------------------------------------------------
//  La ventana de la isla mide 880 px: una luz por el borde del monitor no cabe
//  ahí. Esta es otra ventana, transparente, del tamaño del monitor que usa la IA:
//    • deja pasar todos los clics y nunca toma el foco;
//    • sale por debajo de la isla y se borra en cuanto la luz termina de irse;
//    • no aparece en las capturas que ve la IA (computer-control.js).
//  El dibujo está en renderer/pc-luz.js; aquí solo se le dice qué mostrar y por
//  dónde va el mouse.
// =============================================================================

const path = require('node:path');

const PAGE = path.join(__dirname, '..', 'renderer', 'pc-luz.html');
const PRELOAD = path.join(__dirname, 'computer-overlay-preload.js');
const POINTER_MS = 15;
const GONE_MS = 2500; // si la página no avisa de que se apagó, se cierra igual

const defaultDeps = {
  electron: () => require('electron'),
  islandWindow: () => require('./state').state.win,
  settings: () => require('./state').state.settings || {},
  log: (text) => { try { require('./diag-log').diag('usar-mi-pc', text); } catch {} },
};
let deps = { ...defaultDeps };
let entry = null; // { win, display, ready, look, pointer, last }
let listening = false;
let afterwards = null; // lo que queda por hacer cuando la luz ya no esté

const alive = (e = entry) => Boolean(e && !e.win.isDestroyed());
const nameOf = (provider) => (provider === 'claude' ? 'Claude' : 'Gemini');

/** ¿Quieta? El mismo ajuste de animaciones que la isla (null: lo que diga Windows, y eso lo sabe la página). */
function stillness() {
  const mode = deps.settings().animations;
  return mode === 'off' ? true : mode === 'system' ? null : false;
}

/** De dónde nace la luz: el centro de la isla, si está en este monitor. */
function originOf(display) {
  try {
    const win = deps.islandWindow();
    const b = win && !win.isDestroyed() ? win.getBounds() : null;
    const cx = b ? b.x + b.width / 2 : NaN;
    const { x, y, width, height } = display.bounds;
    if (b && cx > x && cx < x + width && b.y >= y - 40 && b.y < y + height) return cx - x;
  } catch {}
  return display.bounds.width / 2;
}

function send(e, channel, ...args) {
  if (alive(e) && e.ready) e.win.webContents.send(channel, ...args);
}

function listen() {
  if (listening) return;
  listening = true;
  const { ipcMain } = deps.electron();
  const from = (event) => (alive() && event.sender === entry.win.webContents ? entry : null);
  ipcMain.on('pc-luz:ready', (event) => {
    const e = from(event);
    if (!e || e.ready) return;
    e.ready = true;
    e.win.showInactive();
    raiseIsland();
    // Windows puede colocar la ventana nueva encima un instante después de mostrarla
    for (const ms of [60, 260]) setTimeout(() => { if (entry === e) raiseIsland(); }, ms).unref?.();
    send(e, 'pc-luz:state', e.look);
    follow(e);
  });
  ipcMain.on('pc-luz:gone', (event) => { const e = from(event); if (e && !e.look.light) drop(e); });
}

/** La isla siempre por encima de la luz: sus botones se ven y se pulsan igual. */
function raiseIsland() {
  try {
    const win = deps.islandWindow();
    if (win && !win.isDestroyed() && win.isVisible()) win.moveTop();
  } catch {}
}

/** El mouse, 60 veces por segundo mientras lo lleva la IA. Solo se avisa si se movió. */
function follow(e) {
  clearInterval(e.pointer);
  if (!e.look.own) { e.pointer = null; return; }
  const { screen } = deps.electron();
  const look = () => {
    if (!alive(e)) { clearInterval(e.pointer); return; }
    const p = screen.getCursorScreenPoint(), x = p.x - e.display.bounds.x, y = p.y - e.display.bounds.y;
    if (e.last && e.last.x === x && e.last.y === y) return;
    e.last = { x, y };
    send(e, 'pc-luz:pointer', x, y);
  };
  e.last = null;
  look();
  e.pointer = setInterval(look, POINTER_MS);
  e.pointer.unref?.();
}

function drop(e) {
  if (!e) return;
  clearInterval(e.pointer);
  clearTimeout(e.bye);
  if (entry === e) entry = null;
  if (!e.win.isDestroyed()) e.win.destroy();
}

function create(display, provider) {
  listen();
  const { BrowserWindow } = deps.electron();
  const { protectNavigation } = require('./window-security');
  const { x, y, width, height } = display.bounds;
  const win = new BrowserWindow({
    // un punto menos de alto: Windows no la confunde con un juego a pantalla completa
    x, y, width, height: height - 1,
    show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    focusable: false, skipTaskbar: true, alwaysOnTop: true, enableLargerThanScreen: true,
    title: 'Michi · Usar mi PC',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.setMenuBarVisibility?.(false);
  protectNavigation(win.webContents);
  const e = { win, display, ready: false, pointer: null, last: null, bye: null, look: { light: true, amber: false, own: false, name: nameOf(provider), still: stillness(), originX: originOf(display) } };
  win.on('closed', () => { clearInterval(e.pointer); clearTimeout(e.bye); if (entry === e) entry = null; if (!entry) { const then = afterwards; afterwards = null; then?.(); } });
  win.webContents.on('render-process-gone', () => { deps.log('la luz se cerró sola'); drop(e); });
  entry = e;
  win.loadFile(PAGE).catch((error) => { deps.log(`no se pudo abrir la luz: ${error.message}`); drop(e); });
  return e;
}

/** Enciende la luz en ese monitor (o la pasa a él). */
function show(display, { provider } = {}) {
  if (!display) return;
  try {
    if (alive() && entry.display.id === display.id && entry.look.light) return;
    const before = alive() ? entry : null;
    create(display, provider).look.own = before?.look.own === true;
    drop(before);
  } catch (error) { deps.log(`no se pudo abrir la luz: ${error.message}`); }
}

/** Cambia algo: { amber, own }. */
function set(change) {
  if (!alive()) return;
  const before = entry.look.own;
  Object.assign(entry.look, change);
  if (!entry.ready) return;
  raiseIsland();
  send(entry, 'pc-luz:state', change);
  if (entry.look.own !== before) follow(entry);
}

/** Un clic de la IA (en puntos de pantalla). */
function click(point) {
  if (!alive() || !point) return;
  send(entry, 'pc-luz:click', point.x - entry.display.bounds.x, point.y - entry.display.bounds.y);
}

/** La luz se va por donde vino y la ventana se cierra. */
function hide() {
  if (!alive() || !entry.look.light) return;
  const e = entry;
  if (!e.ready) { drop(e); return; }
  Object.assign(e.look, { light: false, own: false, amber: e.look.amber });
  send(e, 'pc-luz:state', { light: false, own: false });
  follow(e);
  e.bye = setTimeout(() => drop(e), GONE_MS);
  e.bye.unref?.();
}

/** Su ventana, para quitarla de las capturas que ve la IA. */
const getWindow = () => (alive() ? entry.win : null);

/** Llama a `then` cuando la luz se haya ido (solo la última que se pida). */
const onceGone = (then) => { afterwards = then; };

function configureForTests(overrides) {
  drop(entry);
  listening = false;
  deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps };
}

module.exports = { show, set, click, hide, getWindow, onceGone, configureForTests };
