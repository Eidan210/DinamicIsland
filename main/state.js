// =============================================================================
//  main/state.js — Estado compartido del proceso principal
// -----------------------------------------------------------------------------
//  Varios módulos necesitan saber lo mismo (la ventana, la configuración, si el
//  panel está abierto...). En vez de pasarlo de un lado a otro, vive aquí, en
//  un único objeto `state` que todos importan y leen en el momento de usarlo.
// =============================================================================

'use strict';

const path = require('node:path');

// `npm run dev` arranca con --dev: abre las DevTools y el panel NO se cierra al
// perder el foco (si no, se cerraría cada vez que haces clic en las DevTools).
const IS_DEV = process.argv.includes('--dev');

// Identificador de la app para Windows (notificaciones). Debe ser igual que
// "appId" en package.json.
const APP_ID = 'com.eidancuadros.notch';

// Carpeta raíz del proyecto (donde está main.js). Este archivo está en main/.
const ROOT_DIR = path.join(__dirname, '..');

// Las páginas del panel, en el orden de la barra de pestañas. Los nombres deben
// coincidir con data-tab / data-view de renderer/index.html.
const PAGES = ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'];

const state = {
  win: null, // la única ventana de la app (la crea main/window.js)
  settings: {}, // config/settings.json ya revisado (lo rellena main/config.js)
  isExpanded: false, // ¿el panel está abierto? La "verdad" vive aquí, no en la página.
  currentTab: 'home', // la página que se ve en el panel (la página nos avisa al cambiar)
  isQuitting: false, // pasa a true cuando el usuario elige "Salir"
  isSystemShutdown: false, // pasa a true cuando Windows apaga o cierra sesión (conserva relaunch)
  dialogOpen: false,
  tourHold: false, // el recorrido de Premium espera a que pruebes algo: un clic fuera no cierra el panel
  aiQuickOpen: false, // hay una ventana de Windows abierta (elegir archivos): el panel no se cierra
};

module.exports = { IS_DEV, APP_ID, ROOT_DIR, PAGES, state };
