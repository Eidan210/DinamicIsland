// =============================================================================
//  main/window-icon.js — El logo de Michi en sus ventanas
// -----------------------------------------------------------------------------
//  El de la barra de título y Alt+Tab. El de la barra de tareas Windows lo saca del
//  acceso directo del menú Inicio: de ese se ocupa main/acceso-directo.js.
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
