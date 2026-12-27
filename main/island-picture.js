// =============================================================================
//  main/island-picture.js — Una foto de tu isla tal como está ahora
// -----------------------------------------------------------------------------
//  Para «Así se ve tu isla ahora» en Ajustes. Es el trozo de arriba de la
//  ventana de la isla, con su separación del borde: la hora, la canción, tu
//  mascota… lo que haya en ese momento. Solo se hace mientras Ajustes la enseña.
// =============================================================================

'use strict';

const { state } = require('./state');

const CLOSED = { w: 440, h: 96 };
const OPEN = { w: 800, h: 520 };

/** El recorte: centrado y desde el borde de arriba; más grande con la isla abierta. */
function pictureRect(width, height, big) {
  const size = big ? OPEN : CLOSED;
  const w = Math.min(size.w, width);
  return { x: Math.round((width - w) / 2), y: 0, width: w, height: Math.min(size.h, height) };
}

let busy = null;
async function islandPicture() {
  const win = state.win;
  if (!win || win.isDestroyed() || !win.isVisible()) return null;
  busy ||= (async () => {
    const [width, height] = win.getContentSize();
    const rect = pictureRect(width, height, Boolean(state.isExpanded || state.aiQuickOpen));
    const image = await win.webContents.capturePage(rect);
    if (!image || image.isEmpty()) return null;
    return { png: image.toPNG(), width: rect.width, height: rect.height, open: rect.width > CLOSED.w };
  })().catch(() => null).finally(() => { busy = null; });
  return busy;
}

module.exports = { islandPicture, pictureRect };
