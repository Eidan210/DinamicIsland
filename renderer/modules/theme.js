// =============================================================================
//  renderer/modules/theme.js — El tema del panel
// -----------------------------------------------------------------------------
//  La isla y su panel van siempre en oscuro (main/theme.js hace lo mismo con los menús del sistema).
// =============================================================================

const root = document.documentElement;

export function setTheme() {
  root.dataset.theme = 'dark';
}

export function initTheme() {
  window.notch.theme.onChange(setTheme);
}
