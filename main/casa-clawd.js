// =============================================================================
//  main/casa-clawd.js — Ventana de Ajustes «Casa de Clawd» (Fase 16)
// -----------------------------------------------------------------------------
//  Ventana dedicada para la configuración modular de Notch organizada en
//  14 secciones estructuradas. Ventana singleton, oscura y con preload seguro.
// =============================================================================

'use strict';

const { BrowserWindow } = require('electron');
const path = require('path');

let casaWindow = null;

/**
 * Abre la Casa de Clawd o la enfoca si ya está abierta.
 * @returns {BrowserWindow}
 */
function openCasaClawd() {
  if (casaWindow && !casaWindow.isDestroyed()) {
    if (casaWindow.isMinimized()) casaWindow.restore();
    casaWindow.focus();
    return casaWindow;
  }

  casaWindow = new BrowserWindow({
    width: 980,
    height: 740,
    minWidth: 760,
    minHeight: 520,
    title: 'Casa de Clawd — Ajustes de Notch',
    backgroundColor: '#0c0c10',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true, // igual que la isla: el preload solo usa contextBridge/ipcRenderer
    },
  });

  casaWindow.loadFile(path.join(__dirname, '..', 'renderer', 'casa-clawd.html'));

  // Seguridad, igual que la isla: esta ventana puede guardar ajustes, así que nunca navega a otra
  // página (un enlace, un archivo soltado encima) ni abre ventanas nuevas.
  casaWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  casaWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  casaWindow.once('ready-to-show', () => {
    if (casaWindow && !casaWindow.isDestroyed()) {
      casaWindow.show();
      casaWindow.focus();
    }
  });

  casaWindow.on('closed', () => {
    casaWindow = null;
  });

  return casaWindow;
}

function getCasaWindow() {
  return casaWindow && !casaWindow.isDestroyed() ? casaWindow : null;
}

module.exports = {
  openCasaClawd,
  getCasaWindow,
};
