// =============================================================================
//  main/bridge.js — Hablar con la página (IPC)
// -----------------------------------------------------------------------------
//  La página (renderer) y el proceso principal se comunican con mensajes IPC:
//    • main → página:   sendToRenderer('canal', datos)
//    • página → main:   onRendererMessage('canal', handler)   (aviso, sin respuesta)
//                        onRendererRequest('canal', handler)   (pregunta con respuesta)
//  La página solo puede usar los canales que expone preload.js.
// =============================================================================

'use strict';

const { ipcMain } = require('electron');
const { state } = require('./state');
const { islandPage, settingsPage, matchesPage } = require('./window-security');

// Avisos que la Casa de Clawd también necesita (para reflejar ajustes editados a mano).
const CASA_BROADCASTS = new Set(['ia:state', 'settings:changed', 'settings:displays:changed', 'calendar:state', 'license:state', 'update:state', 'edition:changed', 'calendar-accounts:state', 'focus:stats', 'store:state', 'voice:download-progress', 'hey:state', 'plus:ai', 'plus:listen', 'plus:plugins', 'plus:sync']);

/** Manda un mensaje a la página (si la ventana sigue viva). */
function sendToRenderer(channel, data) {
  const { win } = state;
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
  if (channel === 'media:state' || channel === 'lyrics:state') {
    try { require('./floating-player').onBroadcast(channel); } catch {} // el reproductor flotante, si está abierto
  }
  if (CASA_BROADCASTS.has(channel)) {
    const casa = require('./casa-clawd').getCasaWindow(); // require tardío: evita dependencia circular
    if (casa) casa.webContents.send(channel, data);
  }
}

function isWindow(contents, win) {
  return !!contents && !!win && !win.isDestroyed() && contents === win.webContents;
}

function pageForWindow(contents, includeSettings) {
  if (isWindow(contents, state.win)) return islandPage;
  if (includeSettings && isWindow(contents, require('./casa-clawd').getCasaWindow())) return settingsPage;
  return null;
}

function isTrustedSender(event, includeSettings) {
  const page = pageForWindow(event.sender, includeSettings);
  if (!page) return false;
  const frame = event.senderFrame;
  return Boolean(frame) && frame === event.sender.mainFrame && matchesPage(frame.url, page);
}

// Grabador (Premium): solo deja capturar la pantalla a la isla, y solo justo
// después de que pulses «Grabar» (main/plus/recorder.js abre la puerta unos segundos).
let captureGate = () => false;
function setCaptureGate(fn) {
  captureGate = typeof fn === 'function' ? fn : () => false;
}

function installRendererPermissions(session) {
  function allows(contents, permission, details) {
    if (permission === 'display-capture' || permission === 'media') {
      return isWindow(contents, state.win) && matchesPage(contents.mainFrame?.url, islandPage) && captureGate() === true;
    }
    if (permission !== 'clipboard-sanitized-write' || details?.isMainFrame !== true) return false;
    const page = pageForWindow(contents, true);
    return !!page && matchesPage(contents.mainFrame?.url, page)
      && (details.requestingUrl === undefined || matchesPage(details.requestingUrl, page));
  }
  session.setPermissionCheckHandler((contents, permission, _origin, details) => allows(contents, permission, details));
  session.setPermissionRequestHandler((contents, permission, callback, details) => callback(allows(contents, permission, details)));
}

/** Registra un aviso (send/on) que solo atiende a nuestra ventana (y a la Casa si casa:true). */
function onRendererMessage(channel, handler, { casa = false } = {}) {
  ipcMain.on(channel, (event, ...args) => {
    if (isTrustedSender(event, casa)) handler(...args);
  });
}

/** Registra una pregunta con respuesta (invoke/handle). */
function onRendererRequest(channel, handler, { casa = false } = {}) {
  ipcMain.handle(channel, (event, ...args) => (isTrustedSender(event, casa) ? handler(...args) : null));
}

module.exports = { sendToRenderer, onRendererMessage, onRendererRequest, installRendererPermissions, setCaptureGate, isIslandContents: (contents) => isWindow(contents, state.win) && matchesPage(contents.mainFrame?.url, islandPage) };
