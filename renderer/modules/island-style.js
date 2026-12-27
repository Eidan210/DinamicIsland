// =============================================================================
//  renderer/modules/island-style.js — Estilo de la isla (Fase E)
// -----------------------------------------------------------------------------
//  islandStyle ('notch' | 'floating' | 'attached'), glass (cristal simulado), glassTint y
//  tabbarTransparent (menú de pestañas sin fondo).
//  Todo se hace en CSS a partir de atributos de <html>; aquí solo se copian
//  los ajustes. main.js lo llama al cargar y cada vez que cambia settings.json.
// =============================================================================

import { state } from './state.js';
import { applyIslandPlacement } from './island-appearance.js';

const HEX = /^#[0-9a-f]{6}$/i;
const BG_MODES = ['default', 'color', 'image'];

/** Fondo del panel abierto: modo, color y cuánto se oscurece la foto (0–0,8). */
export function islandBackgroundVars(settings = {}) {
  const mode = BG_MODES.includes(settings.islandBackground) ? settings.islandBackground : 'default';
  const color = HEX.test(settings.islandColor) ? settings.islandColor.toLowerCase() : '#1b2a4a';
  const dim = Number.isFinite(Number(settings.islandImageDim)) ? Math.min(80, Math.max(0, Number(settings.islandImageDim))) : 45;
  return { mode, color, dim: (dim / 100).toFixed(2) };
}

let backgroundImage = null; // data:image/jpeg;base64,... o null
let backgroundAsked = false;
/** Tu foto, para la isla dibujada (null: aún no hay). */
export const backgroundPhoto = () => backgroundImage;

function paintBackgroundImage(root) {
  const ok = typeof backgroundImage === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(backgroundImage);
  if (ok) root.style.setProperty('--island-image', `url("${backgroundImage}")`);
  else root.style.removeProperty('--island-image');
  root.dataset.islandBgReady = String(ok);
}

function loadBackgroundImage(root) {
  if (backgroundAsked || !window.notch?.islandBackground) return;
  backgroundAsked = true;
  window.notch.islandBackground.onChange?.((image) => {
    backgroundImage = image || null;
    paintBackgroundImage(document.documentElement);
  });
  window.notch.islandBackground.get().then((image) => {
    backgroundImage = image || null;
    paintBackgroundImage(root);
  }).catch(() => {});
}

export function applyIslandStyle() {
  const root = document.documentElement;
  const settings = state.settings || {};
  applyIslandPlacement(root, settings);
  root.dataset.islandGlass = String(settings.glass === true);
  root.dataset.tabbarTransparent = String(settings.tabbarTransparent === true);
  root.dataset.christmas = String(settings.christmasDecor === true);
  // El tinte llega validado desde main/config.js; aquí se vuelve a comprobar porque
  // acaba dentro de CSS.
  if (HEX.test(settings.glassTint)) root.style.setProperty('--glass-tint', settings.glassTint);
  else root.style.removeProperty('--glass-tint');
  const background = islandBackgroundVars(settings);
  root.dataset.islandBg = background.mode;
  root.style.setProperty('--island-color', background.color);
  root.style.setProperty('--island-image-dim', background.dim);
  if (background.mode === 'image') {
    loadBackgroundImage(root);
    paintBackgroundImage(root);
  }
}
