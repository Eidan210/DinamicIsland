// =============================================================================
//  main/theme.js — La app va siempre en oscuro
// -----------------------------------------------------------------------------
//  La isla, el panel y Ajustes se dibujan en oscuro. Se lo decimos a Electron con
//  nativeTheme.themeSource para que también lo sean el menú del clic derecho y las listas del sistema,
//  aunque Windows esté en claro.
// =============================================================================

'use strict';

const { nativeTheme } = require('electron');
const { sendToRenderer } = require('./bridge');

/** El tema que se ve: siempre oscuro. */
function getEffectiveTheme() {
  return 'dark';
}

function applyTheme() {
  nativeTheme.themeSource = 'dark';
  sendToRenderer('theme:changed', getEffectiveTheme());
}

module.exports = { applyTheme, getEffectiveTheme };
