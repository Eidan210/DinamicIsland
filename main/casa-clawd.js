// =============================================================================
//  main/casa-clawd.js — Ventana de Ajustes «Casa de Clawd» (Fase 16)
// -----------------------------------------------------------------------------
//  Ventana dedicada a los ajustes de Notch, con una sola instancia y preload seguro.
// =============================================================================

'use strict';

const { BrowserWindow } = require('electron');
const path = require('path');
const { settingsPage, protectNavigation } = require('./window-security');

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

  protectNavigation(casaWindow.webContents);
  casaWindow.loadFile(settingsPage);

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
