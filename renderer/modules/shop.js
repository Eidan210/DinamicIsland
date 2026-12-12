// =============================================================================
//  renderer/modules/shop.js — Aspecto comprado en la tienda (isla)
// -----------------------------------------------------------------------------
//  main/store.js manda { colors, accessory, island } ya revisados cuando cambia lo que
//  tienes puesto, la licencia o el catálogo. Sin nada puesto, todo vuelve al
//  aspecto normal. Los colores viven en variables --store-* (renderer/shop.css).
// =============================================================================

import { applyShopColors } from './shop-look.js';
import { setKittenAccessory } from './kitten.js';

const root = document.documentElement;

export function applyShopLook(look) {
  applyShopColors(root, look?.colors || null);
  // Estilo del borde de la isla de un pack de temporada: solo valores de la lista cerrada.
  root.dataset.storeIsland = ['contorno', 'brillo'].includes(look?.island) ? look.island : '';
  setKittenAccessory(look?.accessory || null);
}

export function initShop() {
  const store = window.notch?.store;
  if (!store?.look) return;
  store.onLook(applyShopLook);
  void store.look().then(applyShopLook).catch(() => {});
}
