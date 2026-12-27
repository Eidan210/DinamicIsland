// =============================================================================
//  main/window-icon.js — El logo de Michi en sus ventanas
// -----------------------------------------------------------------------------
//  Sin esto, Windows saca el logo de la barra de tareas del programa instalado y
//  de lo que recuerda de él: a veces no lo encuentra y pone una ventanita genérica.
//  Aquí cada ventana lleva su logo puesto, y la barra sabe de qué archivo sacarlo.
// =============================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { APP_ID, ROOT_DIR } = require('./state');

const FILE = 'michi.ico';

/** El logo en el disco. Instalado va suelto (resources/michi.ico): la barra no lee dentro de app.asar. */
function iconPath(resources = process.resourcesPath, exists = fs.existsSync) {
  const loose = resources ? path.join(resources, FILE) : '';
  return loose && exists(loose) ? loose : path.join(ROOT_DIR, 'assets', FILE);
}

function dressWindow(win, platform = process.platform, icon = iconPath()) {
  if (platform !== 'win32' || !win || win.isDestroyed()) return;
  try {
    win.setIcon(icon);
    if (!/\.asar[\\/]/.test(icon)) win.setAppDetails({ appId: APP_ID, appIconPath: icon, appIconIndex: 0 });
  } catch (error) {
    console.warn(`[ventanas] sin logo propio: ${error.message}`);
  }
}

/** Todas las ventanas de Michi, también las que se abran después. */
function initWindowIcons(app) {
  app.on('browser-window-created', (_event, win) => dressWindow(win));
}

module.exports = { initWindowIcons, dressWindow, iconPath };
