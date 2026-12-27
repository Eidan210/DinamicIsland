// =============================================================================
//  modules/michi-listas.js — Las listas que se abren sobre el panel dibujado
//
//  · Avisos: la campana de la barra. Solo aparece cuando hay avisos; un punto azul
//    dice que alguno no lo has visto. Desde la lista se abre, se responde o se quita.
//  · Salida de audio: el botón junto a la letra, en Música. Un toque cambia de
//    altavoces a audífonos.
//  Los datos y lo que hace cada botón siguen en notices.js y outputs.js.
// =============================================================================

import { state } from './state.js';
import { isMotionReduced } from './utils.js';
import { askRepaint, drawPicture, picture } from './michi-fotos.js';
import { drawSymbol } from './michi-simbolos.js';
import { chooseOutput, describeOutput, onAudioChange } from './outputs.js';
import { clearNotices, dismissNotice, noticeGroups, onNoticesChange, seeNotices, setDrawnList, timeAgo } from './notices.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const list = { open: '', shown: '', k: 0, v: 0, y: 0, target: 0, max: 0, rows: [], fresh: new Set() };
const HEAD = 42, FOOT = 8, OUT_ROW = 40, OUT_PAD = 6;
const W = { avisos: 332, salida: 236 };

export const listOpen = () => Boolean(list.open) || list.k > 0.01;
export const listScrolling = () => Math.abs(list.target - list.y) > 0.3;
export const hasNotices = () => noticeGroups().length > 0;
export const noticesUnread = () => noticeGroups().some((group) => group.unread);
export const outputs = () => state.audio?.devices || [];

export function openList(name) {
  if (name === 'avisos') { list.fresh = new Set(noticeGroups().filter((g) => g.unread).map((g) => g.key)); seeNotices(); }
  list.open = list.shown = name;
  list.y = list.target = 0;
  askRepaint();
}
export function closeList() { if (list.open) { list.open = ''; askRepaint(); } }
export const toggleList = (name) => (list.open === name ? closeList() : openList(name));

/** El muelle de abrir y cerrar, y el desplazamiento. */
export function feedList(dt) {
  if (list.open === 'salida' && !outputs().length) list.open = '';
  if (list.open === 'avisos' && !hasNotices()) list.open = '';
  list.target = clamp(list.target, 0, list.max); // al quitar un aviso no queda un hueco abajo
  const to = list.open ? 1 : 0;
  if (isMotionReduced()) { list.k = to; list.v = 0; list.y = list.target; return; }
  list.v += ((to - list.k) * 340 - list.v * 2 * 0.8 * Math.sqrt(340)) * dt;
  list.k = Math.max(0, list.k + list.v * dt);
  list.y += (list.target - list.y) * Math.min(1, dt * 16);
}

export function listWheel(dy) {
  if (!list.open) return false;
  list.target = clamp(list.target + dy * 0.7, 0, list.max);
  return true;
}

/** Dónde cae la lista: bajo la campana o encima del botón de salida. */
function frame(b) {
  const name = list.shown, w = W[name] || 300;
  if (name === 'salida') {
    const h = Math.min(outputs().length, 4) * OUT_ROW + OUT_PAD * 2;
    return { x: b.w - 22 - w, y: b.h - 50 - h, w, h, view: h, up: true };
  }
  const room = b.h - 58 - 12, content = HEAD + list.rows.reduce((sum, row) => sum + row.h, 0) + FOOT;
  return { x: b.w - 22 - w, y: 58, w, h: Math.min(room, content), view: Math.min(room, content), up: false };
}

/** Las filas de avisos con sus medidas (dependen de cuánto ocupa el texto). */
function layoutNotices(ctx) {
  const { wrap, FONT, fit } = M.H;
  let y = HEAD;
  list.rows = noticeGroups().map((group) => {
    ctx.font = `450 12px ${FONT}`;
    let lines = group.text ? wrap(ctx, group.text.replace(/\s+/g, ' '), W.avisos - 54 - 18) : [];
    if (lines.length > 2) { lines = [lines[0], fit(ctx, lines.slice(1).join(' '), W.avisos - 54 - 20, 12, 450)]; }
    ctx.font = `600 11.5px ${FONT}`;
    let x = 54;
    const buttons = [];
    for (const action of group.actions) {
      const w = Math.ceil(ctx.measureText(action.label).width) + 22;
      if (x + w > W.avisos - 14) break;
      buttons.push({ ...action, x, w }); x += w + 6;
    }
    const body = 22 + lines.length * 16 + (buttons.length ? 32 : 0), h = Math.max(50, body + 18);
    const row = { group, lines, buttons, y, h };
    y += h;
    return row;
  });
}

/** Los botones de la lista abierta, en coordenadas de la isla. */
export function listHits(ctx, b) {
  if (!list.open) return [];
  ctx.save();
  if (list.shown === 'avisos') layoutNotices(ctx);
  ctx.restore();
  const g = frame(b), hits = [];
  if (list.shown === 'salida') {
    list.max = Math.max(0, outputs().length * OUT_ROW + OUT_PAD * 2 - g.h);
    outputs().forEach((device, i) => {
      const y = g.y + OUT_PAD + i * OUT_ROW - list.y;
      if (y > g.y - OUT_ROW / 2 && y < g.y + g.h - OUT_ROW / 2) hits.push({ x: g.x, y, w: g.w, h: OUT_ROW, key: `sal:${i}`, fn: () => { chooseOutput(device.id); closeList(); } });
    });
  } else {
    list.max = Math.max(0, list.rows.reduce((sum, row) => sum + row.h, HEAD + FOOT) - g.h);
    hits.push({ x: g.x + g.w - 68, y: g.y + 6, w: 60, h: 30, key: 'avi:clear', fn: () => { clearNotices(); closeList(); } });
    for (const row of list.rows) {
      const y = g.y + row.y - list.y, seen = (top, h) => top + h > g.y + HEAD && top < g.y + g.h - 4;
      if (seen(y + 6, 28)) hits.push({ x: g.x + g.w - 40, y: y + 6, w: 32, h: 28, key: `avi:x:${row.group.key}`, fn: () => dismissNotice(row.group.key) });
      for (const button of row.buttons) {
        const top = y + row.h - 38;
        if (seen(top, 26)) hits.push({ x: g.x + button.x, y: top, w: button.w, h: 26, key: `avi:${row.group.key}:${button.label}`, fn: () => button.run() });
      }
      const from = Math.max(g.y + HEAD, y), to = Math.min(g.y + g.h, y + row.h); // solo lo que se ve de la fila
      if (to > from) hits.push({ x: g.x, y: from, w: g.w, h: to - from, key: `avi:row:${row.group.key}`, fn: () => row.group.open?.() });
    }
  }
  return [...hits, { ...g, fn: () => {} }];
}

const TONE = { success: '#34D27B', warning: '#FFB340', danger: '#FF5A4F', info: '#FFFFFF' };

export function drawList(ctx, b, d) {
  if (list.k <= 0.01 || !list.shown) return;
  if (list.shown === 'avisos') { ctx.save(); layoutNotices(ctx); ctx.restore(); }
  const { rrect, text, fit } = M.H, C = M.C, g = frame({ w: b.w, h: b.h }), k = clamp(list.k, 0, 1.08);
  const hov = d.hov || {}, over = (key) => clamp(hov[key] || 0, 0, 1);
  const px = g.w - (list.shown === 'salida' ? 14 : 92), py = g.up ? g.h : 0; // crece desde su botón
  ctx.save();
  ctx.translate(b.x + g.x + px, b.y + g.y + py);
  ctx.scale(0.88 + 0.12 * k, 0.88 + 0.12 * k);
  ctx.translate(-px, -py);
  ctx.globalAlpha *= clamp(k, 0, 1);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#1C1C1E'; rrect(ctx, 0, 0, g.w, g.h, 20); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1; rrect(ctx, 0.5, 0.5, g.w - 1, g.h - 1, 20); ctx.stroke();
  ctx.save(); rrect(ctx, 0, 0, g.w, g.h, 20); ctx.clip();
  if (list.shown === 'salida') drawOutputs(ctx, g, over);
  else {
    for (const row of list.rows) {
      const y = row.y - list.y;
      if (y > g.h || y + row.h < HEAD) continue;
      drawNotice(ctx, g, row, y, over);
    }
    // la cabecera va encima de lo que se desplaza
    const veil = ctx.createLinearGradient(0, 0, 0, HEAD + 6);
    veil.addColorStop(0, '#1C1C1E'); veil.addColorStop(0.82, '#1C1C1E'); veil.addColorStop(1, 'rgba(28,28,30,0)');
    ctx.fillStyle = veil; ctx.fillRect(0, 0, g.w, HEAD + 6);
    text(ctx, 'Avisos', 18, 22, 14, 600, C.text, 'left');
    text(ctx, 'Borrar', g.w - 18, 22, 12.5, 500, `rgba(255,255,255,${0.56 + 0.44 * over('avi:clear')})`, 'right');
    if (list.max > 1) { const bar = Math.max(24, (g.h - HEAD) * (g.h / (g.h + list.max))), at = HEAD + (g.h - HEAD - bar - 6) * (list.y / list.max); ctx.fillStyle = 'rgba(255,255,255,0.22)'; rrect(ctx, g.w - 5, at, 2.5, bar, 1.25); ctx.fill(); }
  }
  ctx.restore();
  ctx.restore();

  function drawNotice(c, box, row, y, on) {
    const { group } = row, cx = 28, cy = y + 25, hk = Math.max(on(`avi:row:${group.key}`), on(`avi:x:${group.key}`), ...row.buttons.map((q) => on(`avi:${group.key}:${q.label}`)));
    if (row.y > HEAD) { c.fillStyle = 'rgba(255,255,255,0.07)'; c.fillRect(54, y, box.w - 54 - 16, 1); }
    const img = group.appIcon ? picture(`aviso:${group.key}`, group.appIcon) : null;
    if (img?.ready) drawPicture(c, img.img, cx - 14, cy - 14, 28, 28, { whole: true });
    else {
      c.fillStyle = 'rgba(255,255,255,0.1)'; c.beginPath(); c.arc(cx, cy, 14, 0, Math.PI * 2); c.fill();
      drawSymbol(c, group.icon, cx, cy, 16, TONE[group.tone] || '#fff', 1.9);
    }
    if (list.fresh.has(group.key)) { c.fillStyle = '#4C9BFF'; c.beginPath(); c.arc(7, cy, 2.8, 0, Math.PI * 2); c.fill(); }
    const tail = 62;
    text(c, fit(c, group.count > 1 ? `${group.title} (${group.count})` : group.title, box.w - 54 - tail, 13, 600), 54, y + 18, 13, 600, C.text, 'left');
    c.save(); c.globalAlpha *= 1 - hk; text(c, timeAgo(group.time), box.w - 18, y + 18, 11, 500, C.text3, 'right'); c.restore();
    if (hk > 0.01) {
      const xk = on(`avi:x:${group.key}`);
      c.save(); c.globalAlpha *= hk; c.fillStyle = `rgba(255,255,255,${0.12 + 0.14 * xk})`; c.beginPath(); c.arc(box.w - 24, y + 19, 10, 0, Math.PI * 2); c.fill();
      drawSymbol(c, 'i-close', box.w - 24, y + 19, 12, '#fff', 2.4); c.restore();
    }
    row.lines.forEach((line, i) => text(c, line, 54, y + 36 + i * 16, 12, 450, C.text2, 'left'));
    for (const button of row.buttons) {
      const bk = on(`avi:${group.key}:${button.label}`), top = y + row.h - 38;
      c.fillStyle = `rgba(255,255,255,${0.12 + 0.12 * bk})`; rrect(c, button.x, top, button.w, 26, 13); c.fill();
      text(c, button.label, button.x + button.w / 2, top + 13.5, 11.5, 600, C.text, 'center');
    }
  }
}

function drawOutputs(ctx, g, over) {
  const { rrect, text, fit } = M.H, C = M.C, pending = state.audio?.pendingId;
  outputs().forEach((device, i) => {
    const y = OUT_PAD + i * OUT_ROW - list.y, on = device.id === pending || (!pending && device.isDefault), k = over(`sal:${i}`), cy = y + OUT_ROW / 2;
    if (k > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.1 * k})`; rrect(ctx, 6, y + 2, g.w - 12, OUT_ROW - 4, 13); ctx.fill(); }
    drawSymbol(ctx, describeOutput(device).icon, 27, cy, 19, on ? '#fff' : 'rgba(255,255,255,0.7)');
    text(ctx, fit(ctx, device.name, g.w - 46 - 38, 13, on ? 600 : 500), 46, cy + 0.5, 13, on ? 600 : 500, on ? C.text : 'rgba(255,255,255,0.8)', 'left');
    if (on) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(g.w - 30, cy); ctx.lineTo(g.w - 26.5, cy + 3.5); ctx.lineTo(g.w - 19, cy - 4); ctx.stroke(); }
  });
}

/** El botón de salida de audio, junto al de la letra. */
export function drawOutputButton(ctx, b, d) {
  if (!outputs().length) return;
  const k = clamp(d.hov?.['mu:out'] || 0, 0, 1), cx = b.x + b.w - 26 - 76 - 10 - 14, cy = b.y + b.h - 30;
  ctx.fillStyle = `rgba(255,255,255,${0.12 + 0.1 * k + (list.open === 'salida' ? 0.1 : 0)})`; ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.fill();
  drawSymbol(ctx, 'i-airplay', cx, cy, 16, '#fff', 1.9);
}
export const outputButtonHit = (b) => ({ x: b.w - 26 - 76 - 10 - 28, y: b.h - 44, w: 28, h: 28, key: 'mu:out', fn: () => toggleList('salida') });

export function initLists(ready) {
  onNoticesChange(() => askRepaint());
  onAudioChange(() => askRepaint());
  // tocar un aviso de la isla abre el panel con la lista; en las páginas de siempre, la de siempre
  setDrawnList(() => { if (!ready()) return false; openList('avisos'); return true; });
}
