// =============================================================================
//  main/notice-actions.js — Botones de los avisos (con Electron)
// -----------------------------------------------------------------------------
//  La lógica y la lista de lo permitido están en notice-actions-core.js.
//  Aquí solo se cumplen: abrir la página de Energía de Windows, abrir un
//  archivo seguro, enseñarlo en el Explorador o traer una terminal al frente.
// =============================================================================

'use strict';

const { randomBytes } = require('node:crypto');
const core = require('./notice-actions-core');

const registry = core.createActionRegistry({ randomToken: () => randomBytes(12).toString('base64url') });

function handlers() {
  const { shell } = require('electron');
  const fs = require('node:fs');
  return {
    async batterySaver() {
      if (process.platform !== 'win32') return { ok: false, error: 'Solo en Windows.' };
      try { await shell.openExternal('ms-settings:batterysaver'); return { ok: true }; } catch { return { ok: false, error: 'No se pudo abrir Configuración.' }; }
    },
    async weatherCity() {
      require('./casa-clawd').openCasaClawd('sec-widgets');
      return { ok: true };
    },
    async tourStart() { return require('./recorrido').getTour().start(); },
    async tourLater() { return require('./recorrido').getTour().dismiss(); },
    async openFile(file) {
      if (!fs.existsSync(file)) return { ok: false, error: 'El archivo ya no está.' };
      const error = await shell.openPath(file);
      return error ? { ok: false, error: 'No se pudo abrir.' } : { ok: true };
    },
    async showFile(file) {
      if (!fs.existsSync(file)) return { ok: false, error: 'El archivo ya no está.' };
      shell.showItemInFolder(file);
      return { ok: true };
    },
    async showWindow(window) {
      const shown = await require('./plus/live-tasks').show(window);
      return shown ? { ok: true } : { ok: false, error: 'Esa ventana ya no está.' };
    },
  };
}

/** Prepara un botón para un aviso; null si no se permite. */
function registerAction(action) {
  return registry.register(action);
}

function runAction(request) {
  return registry.run(request, handlers());
}

module.exports = { registerAction, runAction };
