// =============================================================================
//  main/login-item.js — Iniciar Notch al arrancar Windows
// -----------------------------------------------------------------------------
//  Permite que Notch se inicie automáticamente con Windows 11 utilizando la API
//  nativa app.setLoginItemSettings de Electron.
//  En modo desarrollo (--dev) registra la preferencia en configuración y avisa
//  de forma amigable que el arranque en el login requiere la app empaquetada.
// =============================================================================

'use strict';

const { app } = require('electron');
const { APP_ID, state } = require('./state');
const { saveSetting } = require('./config');

const loginCommand = () => ({ path: process.execPath, args: ['--hidden'] });

/**
 * Devuelve si Notch está configurado para iniciar con Windows.
 * @returns {boolean}
 */
function isStartWithWindowsEnabled() {
  if (app.isPackaged) {
    const current = app.getLoginItemSettings(loginCommand());
    if (!Array.isArray(current.launchItems)) return current.openAtLogin === true;
    return current.launchItems.some(item => item.scope === 'user' && item.name.toLowerCase() === APP_ID && item.enabled);
  }
  return Boolean(state.settings.startWithWindows);
}

function rememberStartup(enabled) {
  if (state.settings.startWithWindows === enabled) return;
  state.settings.startWithWindows = enabled;
  saveSetting('startWithWindows', enabled);
}

/**
 * Activa o desactiva el inicio automático con Windows.
 * @param {boolean} enable
 */
function setStartWithWindows(enable) {
  const shouldEnable = Boolean(enable);
  if (app.isPackaged) {
    app.setLoginItemSettings({
      ...loginCommand(),
      name: APP_ID,
      openAtLogin: shouldEnable,
      enabled: shouldEnable,
    });
    const current = isStartWithWindowsEnabled();
    rememberStartup(current);
    if (current !== shouldEnable) console.warn('[login-item] Windows no aplicó el cambio de inicio automático.');
  } else {
    rememberStartup(shouldEnable);
    console.log(
      `[login-item] Iniciar con Windows guardado como ${shouldEnable}. (Tendrá efecto completo al compilar con npm run pack o npm run dist).`
    );
  }
}

/**
 * Guarda como referencia el estado de Windows elegido en el instalador, la bandeja o el sistema.
 */
function syncLoginItemState() {
  if (app.isPackaged) rememberStartup(isStartWithWindowsEnabled());
}

module.exports = {
  isStartWithWindowsEnabled,
  setStartWithWindows,
  syncLoginItemState,
};
