// =============================================================================
//  renderer/modules/theme.js — El tema del panel
// -----------------------------------------------------------------------------
//  main/theme.js decide el tema ("theme" de settings.json; con "auto", el modo
//  de Windows) y nos lo manda. La isla, abierta o cerrada, se queda en oscuro.
// =============================================================================

const root = document.documentElement;

export function setTheme() {
  // La isla y su panel van dibujados siempre en oscuro. Las páginas completas de detrás seguían el tema
  // claro y quedaban en blanco sobre blanco: van en oscuro también, como el resto.
  root.dataset.theme = 'dark';
}

export function initTheme() {
  window.notch.theme.onChange(setTheme);
}
