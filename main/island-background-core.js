// =============================================================================
//  main/island-background-core.js — Fondo del panel abierto (lógica pura)
// -----------------------------------------------------------------------------
//  islandBackground: 'default' (el acabado de Michi), 'color' (un color que
//  eliges) o 'image' (una foto tuya, oscurecida para que el texto se lea).
//  La isla cerrada sigue siendo negra: es la que se funde con el borde de la
//  pantalla. Sin Electron: lo prueba test/ideas-tanda-f.test.js.
// =============================================================================

'use strict';

const MODES = ['default', 'color', 'image'];
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'];
const MAX_INPUT = 12 * 1024 * 1024;
const MAX_WIDTH = 1400;
const DEFAULT_COLOR = '#1b2a4a';

function cleanMode(value) {
  return MODES.includes(value) ? value : 'default';
}

function cleanColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toLowerCase() : DEFAULT_COLOR;
}

/** Cuánto se oscurece la foto: de 0 a 80 %, de 5 en 5. */
function cleanDim(value) {
  const number = Math.round(Number(value) / 5) * 5;
  return Number.isFinite(number) ? Math.min(80, Math.max(0, number)) : 45;
}

function isImageFile(file) {
  const ext = String(file || '').split('.').pop().toLowerCase();
  return String(file || '').includes('.') && IMAGE_EXTENSIONS.includes(ext);
}

/** Ancho y alto finales: nunca más de MAX_WIDTH de ancho y sin agrandar. */
function fitWidth(width, height, max = MAX_WIDTH) {
  if (!(width > 0) || !(height > 0)) return null;
  if (width <= max) return { width, height };
  return { width: max, height: Math.max(1, Math.round((height * max) / width)) };
}

module.exports = { MODES, IMAGE_EXTENSIONS, MAX_INPUT, MAX_WIDTH, DEFAULT_COLOR, cleanMode, cleanColor, cleanDim, isImageFile, fitWidth };
