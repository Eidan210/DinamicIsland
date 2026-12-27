// =============================================================================
//  modules/michi-fondo.js — Tu color o tu foto detrás del panel dibujado
//
//  Ajustes › Apariencia › «Fondo del panel abierto». Un color muy claro se baja lo
//  justo para que las letras blancas se sigan leyendo; la foto se oscurece lo que
//  tú digas. La isla cerrada siempre es negra.
// =============================================================================

import { state } from './state.js';
import { backgroundPhoto, islandBackgroundVars } from './island-style.js';
import { askRepaint } from './michi-fotos.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
let key = '';
let photo = { src: '', img: null };

const luminance = ([r, g, b]) => {
  const f = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const css = (c) => `rgb(${c.map(Math.round).join(',')})`;

/** El color que elegiste y el de las tarjetas, oscurecidos si hace falta para leer encima. */
export function panelColors(hex) {
  let c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  while (luminance(c) > 0.085) c = c.map((v) => v * 0.94);
  return { base: css(c), low: css(c.map((v) => v * 0.72)), card: css(c.map((v) => v + (255 - v) * 0.09)) };
}

function loadPhoto(src) {
  if (photo.src === src) return photo.img;
  photo = { src, img: null };
  if (src) {
    const img = new Image();
    img.onload = () => { if (photo.src === src) { photo.img = img; askRepaint(); } };
    img.src = src;
  }
  return null;
}

/** Pone en el dibujo el fondo que dicen los ajustes (solo cuando cambian). */
export function syncPanelSkin() {
  const { mode, color, dim } = islandBackgroundVars(state.settings || {});
  const img = mode === 'image' ? loadPhoto(backgroundPhoto() || '') : null;
  const next = `${mode}|${color}|${dim}|${img ? photo.src.length : 0}`;
  if (next === key) return;
  key = next;
  if (mode === 'color') {
    const { base, low, card } = panelColors(color);
    M.H.setSkin({ surf: card, paint(ctx, x, y, w, h) {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, base); g.addColorStop(1, low);
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    } });
  } else if (img) {
    M.H.setSkin({ surf: 'rgba(18,18,20,0.62)', paint(ctx, x, y, w, h) {
      const k = Math.max(w / img.naturalWidth, h / img.naturalHeight), sw = w / k, sh = h / k;
      ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
      ctx.fillStyle = `rgba(0,0,0,${dim})`; ctx.fillRect(x, y, w, h);
    } });
  } else M.H.setSkin(null);
}
