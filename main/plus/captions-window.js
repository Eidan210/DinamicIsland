// =============================================================================
//  main/plus/captions-window.js — Ventana de subtítulos en vivo (Premium)
// -----------------------------------------------------------------------------
//  Una franja transparente abajo en la pantalla del cursor, siempre encima y
//  que deja pasar los clics. No tiene preload ni puede enviar nada: el
//  proceso principal le pasa las líneas ya limpias como JSON.
// =============================================================================

'use strict';

const path = require('node:path');
const { protectNavigation } = require('../window-security');

const PAGE = path.join(__dirname, '..', '..', 'renderer', 'captions.html');
const WIDTH = 980;
const HEIGHT = 150;

let win = null;
let ready = null;
let lastPayload = null;

function place(electron) {
  const { screen } = electron;
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area = display.workArea;
  const width = Math.min(WIDTH, area.width - 40);
  win.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: area.y + area.height - HEIGHT - 36, width, height: HEIGHT });
}

function ensureWindow() {
  if (win && !win.isDestroyed()) return win;
  const electron = require('electron');
  win = new electron.BrowserWindow({
    width: WIDTH, height: HEIGHT, show: false, frame: false, transparent: true, resizable: false, movable: false,
    focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, backgroundColor: '#00000000',
    title: 'Subtítulos de Michi',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: true },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  // Que no salga en capturas ni en «¿Qué es esto?».
  win.setContentProtection(true);
  protectNavigation(win.webContents);
  ready = win.loadFile(PAGE).then(() => true, () => false);
  win.on('closed', () => { win = null; ready = null; });
  place(electron);
  return win;
}

/** lines: [{ text, original }] (las más nuevas al final). */
async function showCaptions(payload) {
  lastPayload = payload;
  const target = ensureWindow();
  if (!(await ready) || target.isDestroyed() || lastPayload !== payload) return;
  await target.webContents.executeJavaScript(`window.setCaptions(${JSON.stringify(payload)})`).catch(() => {});
  if (!target.isVisible()) target.showInactive();
}

function hideCaptions() {
  lastPayload = null;
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
}

module.exports = { showCaptions, hideCaptions };
