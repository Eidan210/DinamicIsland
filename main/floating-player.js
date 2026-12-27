// =============================================================================
//  main/floating-player.js — Reproductor flotante con letra
// -----------------------------------------------------------------------------
//  Una ventanita sin marco, siempre encima, que puedes arrastrar a cualquier
//  sitio (y a otra pantalla). Muestra la canción, los botones y la letra
//  sincronizada. Recuerda dónde la dejaste. Su preload solo puede mandar
//  órdenes de la lista (main/floating-player-preload.js).
// =============================================================================

'use strict';

const path = require('node:path');
const core = require('./floating-player-core');

const PAGE = path.join(__dirname, '..', 'renderer', 'floating-player.html');
const PRELOAD = path.join(__dirname, 'floating-player-preload.js');

const defaultDeps = {
  electron: () => require('electron'),
  settings: () => require('./state').state.settings || {},
  setSetting: (key, value) => {
    const config = require('./config');
    const { state } = require('./state');
    if (config.saveSetting(key, value) === false) return false;
    if (state.settings) state.settings = config.validateSettings({ ...state.settings, [key]: value });
    try { require('./bridge').sendToRenderer('settings:changed', state.settings); } catch {}
    return true;
  },
  music: () => { try { return require('./music').getMusicState(); } catch { return null; } },
  lyrics: () => { try { return require('./lyrics').getLyricsState(); } catch { return null; } },
  command: (name) => { try { require('./music').sendMediaCommand(name); } catch {} },
  fallbackArea: () => {
    try { return require('./window').getTargetDisplay().workArea; } catch { return require('electron').screen.getPrimaryDisplay().workArea; }
  },
};
let deps = { ...defaultDeps };
const d = () => deps;

let win = null;
let moveTimer = null;
let listening = false;

function showLyrics() {
  return d().settings().floatingPlayerLyrics !== false;
}

function isOpen() {
  return Boolean(win && !win.isDestroyed());
}

function bounds(position = d().settings().floatingPlayerPos) {
  const { screen } = d().electron();
  const areas = screen.getAllDisplays().map((display) => display.workArea);
  return core.placeWindow(position, areas, d().fallbackArea(), core.sizeFor(showLyrics()));
}

/** Manda el estado a la ventana (si está abierta). */
function push() {
  if (!isOpen()) return;
  win.webContents.send('player:state', core.playerView(d().music(), d().lyrics(), showLyrics(), d().settings().lyricsOffset));
}

function fromPlayer(event) {
  if (!isOpen() || event.sender !== win.webContents) return false;
  const frame = event.senderFrame;
  const { matchesPage } = require('./window-security');
  return Boolean(frame) && frame === event.sender.mainFrame && matchesPage(frame.url, PAGE);
}

function listen() {
  if (listening) return;
  listening = true;
  const { ipcMain } = d().electron();
  ipcMain.on('player:ready', (event) => { if (fromPlayer(event)) push(); });
  ipcMain.on('player:command', (event, name) => {
    if (!fromPlayer(event) || !core.COMMANDS.has(name)) return;
    if (name === 'close') return setOpen(false);
    if (name === 'lyrics') {
      d().setSetting('floatingPlayerLyrics', !showLyrics());
      return sync();
    }
    d().command(name);
  });
}

function create() {
  const { BrowserWindow } = d().electron();
  const { protectNavigation } = require('./window-security');
  listen();
  win = new BrowserWindow({
    ...bounds(), show: false, frame: false, transparent: true, resizable: false, movable: true,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
    hasShadow: false, backgroundColor: '#00000000', title: 'Reproductor de Michi',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setAlwaysOnTop(true, 'floating');
  protectNavigation(win.webContents);
  win.on('moved', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      if (!isOpen()) return;
      const [x, y] = win.getPosition();
      d().setSetting('floatingPlayerPos', { x, y });
    }, 400);
  });
  win.on('closed', () => {
    clearTimeout(moveTimer);
    win = null;
  });
  win.once('ready-to-show', () => { if (isOpen()) win.showInactive(); });
  void win.loadFile(PAGE).catch(() => {});
}

/** Abre o cierra la ventanita y lo guarda en los ajustes. */
function setOpen(open) {
  const wanted = open === true;
  if (d().settings().floatingPlayer !== wanted) d().setSetting('floatingPlayer', wanted);
  sync();
  return { ok: true, open: isOpen() };
}

/** Al arrancar y cuando cambian los ajustes: abre o cierra según floatingPlayer. */
function sync() {
  const wanted = d().settings().floatingPlayer === true;
  if (!wanted) {
    if (isOpen()) win.destroy();
    win = null;
    return;
  }
  if (!isOpen()) return create();
  const next = core.sizeFor(showLyrics());
  const [width, height] = win.getSize();
  if (width !== next.width || height !== next.height) {
    const [x, y] = win.getPosition();
    win.setBounds(bounds({ x, y }));
  }
  push();
}

/** La isla avisa de un cambio de música o de letra (main/bridge.js). */
function onBroadcast(channel) {
  if (channel === 'media:state' || channel === 'lyrics:state') push();
}

function configureForTests(overrides) {
  if (isOpen()) win.destroy();
  win = null;
  listening = false;
  deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps };
}

module.exports = { setOpen, sync, onBroadcast, isOpen, configureForTests, PAGE, PRELOAD };
