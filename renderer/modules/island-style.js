// =============================================================================
//  renderer/modules/island-style.js — Estilo de la isla (Fase E)
// -----------------------------------------------------------------------------
//  islandStyle ('notch' | 'floating' | 'attached'), glass (cristal simulado), glassTint y
//  tabbarTransparent (menú de pestañas sin fondo).
//  Todo se hace en CSS a partir de atributos de <html>; aquí solo se copian
//  los ajustes. main.js lo llama al cargar y cada vez que cambia settings.json.
// =============================================================================

import { state } from './state.js';

const HEX = /^#[0-9a-f]{6}$/i;

export function applyIslandStyle() {
  const root = document.documentElement;
  const settings = state.settings || {};
  root.dataset.islandStyle = ['notch', 'floating', 'attached'].includes(settings.islandStyle) ? settings.islandStyle : 'notch';
  root.dataset.dockMini = String(settings.dockWhenMinimized !== false);
  root.dataset.islandGlass = String(settings.glass === true);
  root.dataset.tabbarTransparent = String(settings.tabbarTransparent === true);
  root.dataset.christmas = String(settings.christmasDecor === true);
  // El tinte llega validado desde main/config.js; aquí se vuelve a comprobar porque
  // acaba dentro de CSS.
  if (HEX.test(settings.glassTint)) root.style.setProperty('--glass-tint', settings.glassTint);
  else root.style.removeProperty('--glass-tint');
}
