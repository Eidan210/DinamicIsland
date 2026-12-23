// =============================================================================
//  main/plus/explain.js — «¿Qué es esto?»: captura el monitor donde está el
//  ratón (sin la isla) para que Qwen3-VL la explique en tu equipo.
// =============================================================================

'use strict';

const core = require('./explain-core');

/** Devuelve una imagen JPEG en data URL del monitor bajo el ratón, sin la isla. */
async function captureForExplain(deps = {}) {
  const { desktopCapturer, screen } = deps.electron || require('electron');
  const { state } = deps.state || require('../state');
  const { excludeIslandFromCapture } = deps.computer || require('../computer-control');
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const pixels = { width: display.size.width * display.scaleFactor, height: display.size.height * display.scaleFactor };
  const exclusion = excludeIslandFromCapture(state.win);
  try {
    if (exclusion) await exclusion.ready;
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: core.fitSize(pixels.width, pixels.height, deps) });
    const source = sources.find(entry => entry.display_id === String(display.id)) || sources[0];
    if (!source || source.thumbnail.isEmpty()) throw new Error('Windows no permitió capturar la pantalla.');
    return `data:image/jpeg;base64,${source.thumbnail.toJPEG(82).toString('base64')}`;
  } finally {
    exclusion?.release();
  }
}

module.exports = { captureForExplain };
