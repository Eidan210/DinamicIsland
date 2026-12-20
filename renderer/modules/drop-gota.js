// =============================================================================
//  renderer/modules/drop-gota.js — La gota que sale de la isla hacia el archivo
// -----------------------------------------------------------------------------
//  Mientras arrastras un archivo cerca de la isla, una gota negra sale de su
//  borde de abajo hacia el puntero, como un líquido que lo quiere atrapar: más
//  grande cuanto más cerca, y se recoge cuando entras en la isla o te alejas.
//  Solo transform y opacity; se apaga con movimiento reducido.
// =============================================================================

import { state } from './state.js';
import { isMotionReduced } from './utils.js';

const REACH = 220; // px alrededor de la isla en los que la gota se asoma

// El dibujo de la isla (michi-lienzo.js) pinta su propia gota y el archivo que vuela:
// aquí solo se apunta dónde va el archivo que arrastras.
const drag = { x: 0, y: 0, at: 0, over: false };
export function getDragPoint() { return drag; }

export function initDropGota() {
  const island = document.getElementById('island');
  const stage = document.getElementById('stage') || island?.parentElement;
  if (!island || !stage || typeof document.createElementNS !== 'function') return;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'michi-gota');
  svg.setAttribute('aria-hidden', 'true');
  const neck = document.createElementNS(NS, 'path');
  const drop = document.createElementNS(NS, 'circle');
  svg.append(neck, drop);
  document.body.appendChild(svg);

  let frame = null;
  let target = null;
  const cur = { x: 0, y: 0, r: 0 };

  const hide = () => {
    target = null;
    svg.dataset.on = 'false';
  };

  const step = () => {
    frame = null;
    if (!target) return;
    cur.x += (target.x - cur.x) * 0.35;
    cur.y += (target.y - cur.y) * 0.35;
    cur.r += (target.r - cur.r) * 0.3;
    const rect = island.getBoundingClientRect();
    const ax = Math.max(rect.left + rect.height / 2, Math.min(rect.right - rect.height / 2, cur.x));
    const ay = rect.bottom - 2;
    const w = Math.max(10, cur.r * 1.3);
    const midY = (ay + cur.y) / 2;
    neck.setAttribute('d', `M ${ax - w} ${ay - 2} C ${ax - w * 0.35} ${midY}, ${cur.x - cur.r * 0.95} ${midY}, ${cur.x - cur.r * 0.9} ${cur.y} L ${cur.x + cur.r * 0.9} ${cur.y} C ${cur.x + cur.r * 0.95} ${midY}, ${ax + w * 0.35} ${midY}, ${ax + w} ${ay - 2} Z`);
    drop.setAttribute('cx', cur.x.toFixed(1));
    drop.setAttribute('cy', cur.y.toFixed(1));
    drop.setAttribute('r', Math.max(0, cur.r).toFixed(1));
    if (Math.abs(target.x - cur.x) + Math.abs(target.y - cur.y) + Math.abs(target.r - cur.r) > 0.5) frame = requestAnimationFrame(step);
  };

  document.addEventListener('dragover', (event) => {
    drag.x = event.clientX; drag.y = event.clientY; drag.at = performance.now(); drag.over = true;
    if (isMotionReduced() || state.isExpanded || island.dataset.michiCanvas === 'on') return hide();
    const rect = island.getBoundingClientRect();
    const x = event.clientX;
    const y = event.clientY;
    const inside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    const dx = Math.max(rect.left - x, 0, x - rect.right);
    const dy = Math.max(rect.top - y, 0, y - rect.bottom);
    const dist = Math.hypot(dx, dy);
    if (inside || y < rect.bottom || dist > REACH) return hide();
    const near = 1 - dist / REACH;
    if (!target) Object.assign(cur, { x, y: rect.bottom, r: 0 });
    target = { x, y: rect.bottom + (y - rect.bottom) * 0.55, r: 6 + 16 * near };
    svg.dataset.on = 'true';
    if (frame === null) frame = requestAnimationFrame(step);
  });
  for (const type of ['drop', 'dragleave', 'dragend']) document.addEventListener(type, (event) => {
    if (type === 'dragleave' && event.relatedTarget) return;
    drag.over = false;
    hide();
  });
}
