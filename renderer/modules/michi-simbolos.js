// =============================================================================
//  modules/michi-simbolos.js — Los iconos de siempre, pintados en el lienzo
//
//  index.html guarda los iconos como <symbol>. Aquí se leen una vez y se pintan
//  en la isla dibujada, para no tener dos dibujos distintos del mismo icono.
// =============================================================================

// Este es una foto y no se puede pintar de un color
const SAME_AS = { 'i-airpods-pro-2': 'i-headphones' };
const cache = new Map(); // id → [{ path, solid }]
const num = (el, name) => Number(el.getAttribute(name)) || 0;

function shape(el) {
  const kind = el.tagName.toLowerCase();
  if (kind === 'path') return new Path2D(el.getAttribute('d') || '');
  const path = new Path2D();
  if (kind === 'circle') path.arc(num(el, 'cx'), num(el, 'cy'), num(el, 'r'), 0, Math.PI * 2);
  else if (kind === 'rect') path.roundRect(num(el, 'x'), num(el, 'y'), num(el, 'width'), num(el, 'height'), num(el, 'rx'));
  else if (kind === 'line') { path.moveTo(num(el, 'x1'), num(el, 'y1')); path.lineTo(num(el, 'x2'), num(el, 'y2')); }
  else return null;
  return path;
}

function parts(id) {
  if (cache.has(id)) return cache.get(id);
  const symbol = document.getElementById(id);
  if (!symbol) return [];
  const list = [...symbol.querySelectorAll('path, circle, rect, line')]
    .map((el) => ({ path: shape(el), solid: el.classList.contains('icon-solid') || el.getAttribute('fill') === 'currentColor' }))
    .filter((part) => part.path);
  cache.set(id, list);
  return list;
}

/** Pinta el icono `id` centrado en (cx, cy) a `size` px. */
export function drawSymbol(ctx, id, cx, cy, size, color, width = 1.8) {
  const k = size / 24;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(k, k);
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  for (const { path, solid } of parts(SAME_AS[id] || id)) { if (solid) ctx.fill(path); else ctx.stroke(path); }
  ctx.restore();
}
