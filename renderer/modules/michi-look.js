// =============================================================================
//  renderer/modules/michi-look.js — El aspecto del borrador, siempre
// -----------------------------------------------------------------------------
//  El rediseño aprobado es una isla negra flotante, sin adornos, con el panel
//  negro por dentro. Algunos ajustes viejos lo cambiaban (tema claro con
//  Windows en modo claro, isla «pegada» arriba con orejas, cristal, barra de
//  pestañas transparente, luces de Navidad, gorro de Michi, fondo de color o
//  de imagen): con ellos la isla no se parecía en nada al borrador. Aquí se
//  fijan esos valores; el resto de tus ajustes se respeta tal cual.
// =============================================================================

export const DRAFT_LOOK = Object.freeze({
  islandStyle: 'floating',
  glass: false,
  tabbarTransparent: false,
  christmasDecor: false,
  clawdCostume: 'none',
  islandBackground: 'default',
});

/** Los ajustes con el aspecto del borrador encima. */
export function withDraftLook(settings = {}) {
  return { ...settings, ...DRAFT_LOOK };
}

/** El tema del borrador: siempre oscuro (la isla y el panel son negros). */
export const DRAFT_THEME = 'dark';
