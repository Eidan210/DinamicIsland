// =============================================================================
//  renderer/modules/michi-charla.js — La conversación de la IA, en el mismo panel
// -----------------------------------------------------------------------------
//  Tocar la respuesta hace crecer el panel de la IA hasta enseñar la conversación
//  entera, sin cambiar de página: tu último mensaje, la respuesta y la caja de
//  escribir viajan a su sitio nuevo. Con la flecha vuelve a la vista corta.
//
//  Todo lo de la página del chat sigue aquí: copiar una respuesta o su código,
//  volver a usar un mensaje, el proceso, los avisos, la memoria, comparar dos IA
//  lado a lado, adjuntar un texto, sugerir una nota, copiar todo, descargar la IA
//  local y seleccionar texto con el ratón (Ctrl+C). Quien manda, guarda y
//  responde es chat.js; aquí solo se dibuja y se pasa cada clic.
// =============================================================================

import { state } from './state.js';
import { CLI_NAMES, composerView, reuseMessage } from './chat.js';
import { areaRows, drawAreaField } from './campo-dibujado.js';
import { learnedSummary } from './plus-learned.js';
import { askRepaint } from './michi-fotos.js';
import { pull } from './michi-rejilla.js';
import { shortModel } from './utils.js';
import { CODE, LINE, charAt, drawText, heightAt, layout, textBetween } from './michi-texto.js';
import { ICONS, clamp, easeOut, lerp, over, pill, pressed, rgbs, round, shimmer, smooth, spin, widthOf } from './michi-piezas.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const $ = (id) => document.getElementById(id);
export const CHARLA_H = 456;
const X = 22, TOP = 66, ROW = 20, MAX_ROWS = 4;
const MODEL = { gemini: 'Gemini', claude: 'Claude', chatgpt: 'ChatGPT', codex: 'ChatGPT', local: 'Local' };
const STARTERS = [['Explicar una idea', 'Explícame de forma breve y clara: '], ['Resumir un texto', 'Resume en 3 puntos clave: '], ['Pulir un borrador', 'Reescribe este texto con un tono natural y directo: ']];
const spring = () => ({ x: 0, v: 0 });

let open = false, wanted = false; // wanted: hay que decidir cómo viaja la respuesta en el próximo cuadro
const grow = spring(), plus = { ...spring(), open: false }, total = spring(), tallBox = spring(), extra = spring();
const scroll = { y: 0, target: 0, max: 0 };
const docs = new Map(); // mensaje → su texto repartido en renglones
const seen = new Map(); // mensaje → { shown, doneAt, bornAt }
const flags = new Map(); // «id:qué» → hasta cuándo se lee «Copiada»
const steps = new Set(); // mensajes con su proceso abierto
let first = true, plain = true, lastTotal = 0, view = null, layer = null;
let rects = [], backs = [], lines = [], field = null;
let stale = false; // se cerró el panel: la próxima vez empieza de cero
let sel = null; // { id, a, b, drag }

export const charlaOpen = () => open;
export const charlaMenu = () => plus.open || plus.x > 0.01;
export const charlaShift = () => 38 * smooth(grow.x);
export const charlaMoving = () => Boolean(view) && (Math.abs((open ? 1 : 0) - grow.x) > 0.001 || Math.abs(scroll.target - scroll.y) > 0.3 || Math.abs((plus.open ? 1 : 0) - plus.x) > 0.001 || view.t - (scroll.at ?? -9) < 1.35);

export function openCharla() {
  if (open) return;
  open = wanted = first = true;
  Object.assign(scroll, { y: 0, target: 0 });
  bind();
  askRepaint();
}
export function closeCharla() {
  if (!open) return;
  open = false;
  wanted = true;
  plus.open = false;
  sel = null;
  scroll.target = 0;
  askRepaint();
}
export function closePlus() { plus.open = false; }
/** Se cerró el panel o cambiaste de sección: la próxima vez empieza en la vista corta. */
export function resetCharla(later) {
  if (!open && !view) return;
  if (later) { open = plus.open = false; stale = true; return; } // mientras la isla se encoge se sigue viendo como estaba
  stale = false;
  open = plus.open = false;
  grow.x = grow.v = plus.x = plus.v = extra.x = extra.v = 0;
  view = sel = field = null;
  rects = []; backs = []; lines = [];
  docs.clear(); seen.clear(); flags.clear(); steps.clear();
  dropCharla();
}
/** Suelta la hoja donde se pintan los mensajes (se rehace sola). */
export function dropCharla() { layer?.remove?.(); layer = null; }

const messages = () => (state.chat.messages || []).filter((m) => !m.quick);

function docOf(ctx, m, w) {
  const key = `${Math.round(w)}|${m.text}`;
  let hit = docs.get(m.id);
  if (hit?.key !== key) { hit = { key, doc: layout(ctx, m.text || '', w) }; docs.set(m.id, hit); }
  return hit.doc;
}

const NOTE = { cancelled: 'La respuesta se detuvo antes de recibir texto.' };
function notesOf(m) {
  const out = [];
  if (m.note) out.push([m.note, false]);
  if (m.status === 'error') out.push([m.error || 'No se pudo responder. Vuelve a intentarlo.', true]);
  if (m.status === 'cancelled') out.push([m.text ? 'Detenida' : NOTE.cancelled, false]);
  return out;
}

/** Los mensajes, repartidos: cada fila es tu mensaje o las respuestas a él (dos si estás comparando). */
function build(ctx, w, t, dt, o) {
  const rows = [], list = messages();
  for (const m of list) {
    if (m.role === 'user') {
      ctx.font = `500 13.5px ${M.H.FONT}`;
      const text = String(m.text || '').split('\n').flatMap((line) => (line ? M.H.wrap(ctx, line, w - 88) : ['']));
      const learned = m.learned ? learnedSummary(m.learned) : null;
      rows.push({ user: true, m, text, learned: learned?.detail ? learned : null, h: 32 + (text.length - 1) * ROW + (learned?.detail ? 30 : 0) });
    } else {
      const prev = rows.at(-1), pair = prev && !prev.user && m.group && prev.cells[0].m.group === m.group;
      if (pair) prev.cells.push({ m }); else rows.push({ cells: [{ m }] });
    }
  }
  for (const row of rows) {
    if (row.user) continue;
    const n = row.cells.length, cw = (w - (n - 1) * 18) / n;
    row.cells.forEach((c, i) => {
      const { m } = c, live = m.status === 'streaming';
      c.x = i * (cw + 18); c.w = cw;
      c.doc = m.text ? docOf(ctx, m, cw - 24) : null;
      let s = seen.get(m.id);
      if (!s) { s = { shown: first ? Infinity : 0, doneAt: first || !live ? -9 : null, bornAt: first ? -9 : t }; seen.set(m.id, s); }
      const all = c.doc?.n || 0;
      if (s.shown === Infinity) s.shown = live ? all : Infinity;
      if (s.shown < all || live) s.shown = o.still ? all : Math.min(all, s.shown + Math.max(105, (all - s.shown) * 2.4) * dt);
      c.writing = live || s.shown < all;
      if (!c.writing && s.doneAt == null) s.doneAt = t;
      if (!c.writing) s.shown = Infinity;
      c.seen = s;
      c.top = c.doc ? heightAt(c.doc, s.shown) : live ? LINE : 0;
      c.steps = Array.isArray(m.steps) ? m.steps.filter((q) => typeof q === 'string' && q.trim()).slice(-8) : [];
      c.list = steps.has(m.id) && c.steps.length ? c.steps.length * 19 + 8 : 0;
      ctx.font = `450 12.5px ${M.H.FONT}`;
      c.notes = live ? [] : notesOf(m).flatMap(([text, bad]) => M.H.wrap(ctx, text, cw - 24).map((line) => [line, bad]));
      c.fix = !live && o.failed === m.id ? o.fix : [];
      c.done = !c.writing && Boolean(m.text || c.steps.length);
      c.h = c.top + c.list + (c.notes.length ? c.notes.length * 18 + 4 : 0) + (c.fix.length ? 36 : 0) + (c.done ? 24 : 0);
    });
    row.h = Math.max(...row.cells.map((c) => c.h));
  }
  let y = 0;
  rows.forEach((row, i) => { row.y = y; y += row.h + (i < rows.length - 1 ? (row.user ? 11.5 : 12) : 0); });
  return { rows, h: y };
}

/** Cuántos renglones hay antes del código, si después de él no hay más palabras. */
const firstLines = (doc) => { const n = doc.items.findIndex((it) => it.k === 'code'); return n < 0 ? doc.items.length : doc.items.slice(n).every((it) => it.k === 'code') ? n : -1; };
/** ¿Tu último mensaje y su respuesta se leen igual en las dos vistas? Entonces viajan; si no, una se funde en la otra. */
function samePair(rows, A) {
  const at = rows.findLastIndex((r) => r.user), q = rows[at], a = rows[at + 1];
  if (at < 0 || !A || A.failed || A.scroll > 1 || at < rows.length - 2 || q.text.length > 1 || q.learned) return false;
  if (!a) return true;
  return a.cells.length === 1 && !a.cells[0].notes.length && !a.cells[0].list && Boolean(a.cells[0].doc) && firstLines(a.cells[0].doc) === A.lines && a.cells[0].doc.items.every((it) => it.k === 'code' || (it.k === 'line' && !it.mark && !it.bar && it.table === undefined && it.h === LINE && it.runs.every((run) => !run.f)));
}

/**
 * Una vez por cuadro, después de los datos de la vista corta (d.ia).
 * @param o { ctx, isl, still, grow (lo que ya creció la vista corta), failed, fix }
 */
export function feedCharla(d, t, dt, o) {
  if (stale) resetCharla();
  if (!open && grow.x <= 0.001 && !wanted) { if (view) resetCharla(); d.cv = null; return; }
  const goal = open ? 1 : 0;
  if (o.still) { grow.x = goal; plus.x = plus.open ? 1 : 0; grow.v = plus.v = 0; } else { pull(grow, goal, dt, 170, 0.9); pull(plus, plus.open ? 1 : 0, dt, 340, 0.74); }
  const w = (M.SHAPES.panelIA.w || 640) - 44, B = build(o.ctx, w, t, dt, o);
  if (wanted) { plain = samePair(B.rows, d.ia); wanted = false; if (o.isl) o.isl.opening = open; if (first) { total.x = B.h; total.v = 0; lastTotal = B.h; } }
  // leyendo más arriba, lo que llega abajo no te mueve el texto
  if (scroll.target > 30 && B.h > lastTotal) { scroll.target += B.h - lastTotal; scroll.y += B.h - lastTotal; }
  const lastUser = B.rows.findLast((r) => r.user)?.m;
  if (view && !first && lastUser && lastUser.id !== view.lastUser) { seen.set(`fly:${lastUser.id}`, { at: t }); scroll.target = 0; }
  lastTotal = B.h;
  if (o.still || first) { total.x = B.h; total.v = 0; } else pull(total, B.h, dt, 240, 0.95);
  // la caja crece con lo que escribes, hasta cuatro renglones
  const input = $('chat-input'), fw = w - 46 - 60, rows = clamp(input?.value ? areaRows(o.ctx, input, fw, M.H.FONT) : 1, 1, MAX_ROWS);
  const notes = strips(o);
  if (o.still || first) { tallBox.x = (rows - 1) * ROW; extra.x = notes.h; } else { pull(tallBox, (rows - 1) * ROW, dt, 300, 0.9); pull(extra, notes.h, dt, 260, 0.9); }
  scroll.target = clamp(scroll.target, 0, scroll.max);
  scroll.y += (scroll.target - scroll.y) * (o.still ? 1 : Math.min(1, dt * 14));
  view = { ...B, t, rows, list: B.rows, notes, lastUser: lastUser?.id, short: o.grow, still: o.still, draw };
  first = false;
  d.cv = view;
}

// Lo que va entre los mensajes y la caja: la descarga de la IA local, el archivo adjunto y los avisos
function strips() {
  const c = composerView(), setup = $('chat-local-setup'), out = { h: 0, file: c.file, notice: '', bad: c.failed, budget: c.budget, locked: c.locked, canSend: c.canSend, setup: null };
  if (setup && !setup.hidden) {
    const bar = setup.querySelector('[data-local-progress]'), btn = setup.querySelector('[data-local-action]');
    out.setup = { text: setup.querySelector('[data-local-text]')?.textContent || '', bar: bar && !bar.hidden ? clamp(bar.value / (bar.max || 1), 0, 1) : null, label: btn && !btn.hidden ? btn.textContent.trim() : '', off: btn?.disabled };
    out.h += 46;
  }
  if (c.notice) out.notice = c.notice;
  if (out.file || out.notice || out.budget) out.h += 32;
  return out;
}

export function charlaWheel(dy) {
  if (scroll.max <= 0) return true;
  scroll.target = clamp(scroll.target - dy * 0.8, 0, scroll.max);
  return true;
}

/** Dónde va el campo de escribir de verdad (coordenadas de la isla abierta del todo). */
export function charlaField(b) {
  const h = 38 + Math.round(tallBox.x);
  return { id: 'chat-input', x: X + 46 + 2, y: b.h - 18 - h + 4, w: b.w - 44 - 46 - 46, h: h - 8, size: 13.5, area: true, row: ROW };
}

const say = (id, what) => { flags.set(`${id}:${what}`, performance.now() + 1300); setTimeout(askRepaint, 1340); askRepaint(); };
const said = (id, what) => (flags.get(`${id}:${what}`) || 0) > performance.now();

async function copyAnswer(id) {
  let ok = false;
  try { ok = await window.notch.chat.copy(id); } catch { ok = false; }
  say(id, ok ? 'copy' : 'fail');
}
async function copyCode(key, raw) {
  try { await navigator.clipboard.writeText(raw); say(key, 'copy'); } catch { say(key, 'fail'); }
}
async function undoLearned(m) {
  const result = await window.notch?.plus?.knowMeUndo?.(m.learned?.undo).catch(() => null);
  if (result?.ok) { flags.set(`${m.id}:undone`, Infinity); askRepaint(); }
}

const PLUS = [
  ['file', 'Adjuntar un texto', 'chat-attach', ICONS.archivo],
  ['note', 'Sugerir una nota', 'chat-suggest-note', ICONS.lapiz],
  ['copy', 'Copiar la conversación', 'chat-copy-all', ICONS.copia],
  ['ocr', 'Leer pantalla'], ['voice', 'Dictar'], ['translate', 'Traducir'],
];
/** Las opciones del «+»: la nota sugerida es de Premium, así que en la beta no sale. */
const plusRows = () => PLUS.filter(([, , id]) => !id || !$(id)?.hidden);

/** Los clics, con lo que hace cada uno. run: lo que ya sabe hacer el panel (michi-panel.js). */
export function charlaHits(b, run) {
  if (!view) return [];
  const FN = {
    'cv:back': closeCharla, 'cv:new': () => { sel = null; $('chat-new')?.click(); }, 'cv:plus': () => { plus.open = !plus.open; askRepaint(); },
    'ia:model': run.model, 'ia:pc': run.pc, 'ia:send': run.send, 'cv:setup': () => $('chat-local-setup')?.querySelector('[data-local-action]')?.click(),
    'cv:unfile': () => $('chat-file-remove')?.click(), 'cv:manage': () => window.dispatchEvent(new CustomEvent('michi:know-me-open')),
  };
  const out = [...rects, ...backs].map((r) => {
    let fn = FN[r.key];
    const [, kind, id] = r.key.split(':');
    if (r.key.startsWith('cv:m:')) fn = () => { plus.open = false; const row = PLUS.find(([key]) => key === r.key.slice(5)); if (row[2]) $(row[2])?.click(); else run.tool(row[0]); };
    else if (kind === 'copy') fn = () => void copyAnswer(id);
    else if (kind === 'code') fn = () => void copyCode(r.key.slice(8), r.raw);
    else if (kind === 'reuse') fn = () => reuseMessage(id);
    else if (kind === 'steps') fn = () => { if (!steps.delete(id)) steps.add(id); askRepaint(); };
    else if (kind === 'undo') fn = () => void undoLearned(messages().find((m) => m.id === id) || {});
    else if (kind === 'fix') fn = run.fix(id);
    else if (kind === 'who') fn = () => {};
    else if (kind === 'start') fn = () => run.write(STARTERS[Number(id)][1]);
    return { ...r, fn };
  }).filter((r) => r.fn);
  if (plus.open) return [...out.filter((r) => r.key.startsWith('cv:m:') || r.key === 'cv:plus'), { x: 0, y: 58, w: b.w, h: b.h, fn: closePlus }];
  // tocar la caja, en cualquier sitio, es para escribir
  if (field) out.push({ x: field.x - b.x0, y: field.y - b.y0, w: field.w, h: field.h, fn: () => $('chat-input')?.focus({ preventScroll: true }) });
  return out;
}

// ---------- El dibujo ----------

function draw(ctx, b, t, d, V) {
  const { H, C } = M, { rrect, text, fit, SURF, aiDot, AIC, stroke } = H, A = d.ia || {};
  const k = clamp(grow.x, 0, 1), e = smooth(k), x = b.x + X, w = b.w - 44, top = b.y + TOP, still = V.still, mc = AIC[A.model] || AIC.Claude;
  rects = []; backs = []; lines = [];
  H.draftGlow(ctx, b, 46, t, clamp(A.glowK || 0, 0, 1.2) * 1.15);
  const ih = 38 + tallBox.x * k, iyC = top + 182 + V.short, iy = lerp(iyC, b.y + b.h - 18 - ih, k);
  const vt = top + 38, vb = lerp(top + 134 + V.short, iy - 12 - extra.x, k);
  messagesView(ctx, b, t, d, V, { A, k, e, x, w, top, vt, vb, mc, iy });
  header(ctx, b, t, d, V, { A, k, e, x, w, top, mc });
  if (k > 0.5 && V.notes.h) stripsView(ctx, b, t, d, V, x, iy - 6 - extra.x, w, (k - 0.5) * 2 * smooth(extra.x / V.notes.h));
  // las ideas y los cuatro atajos son de la vista corta: al crecer pasan al «+»
  const ck = clamp(1 - k * 2.4, 0, 1);
  if (ck > 0.01) {
    ctx.save(); ctx.globalAlpha *= ck;
    if (A.mem && A.memK > 0.5) H.memoryLine(ctx, x, iyC - 36, w, A.mem, A.memK);
    else {
      let cx = x;
      for (const c of A.chips || []) { const cw = widthOf(ctx, c, 12.5, 500) + 24, lead = A.primary && c === A.chips[0]; ctx.fillStyle = lead ? '#fff' : SURF; rrect(ctx, cx, iyC - 36, cw, 26, 13); ctx.fill(); text(ctx, c, cx + 12, iyC - 22.5, 12.5, lead ? 600 : 500, lead ? '#000' : C.text2, 'left'); cx += cw + 8; }
    }
    ctx.translate(0, 14 * (1 - ck));
    const T = A.tools || [], ty = iyC + 50, tw = (w - 8 * (T.length - 1)) / Math.max(1, T.length);
    T.forEach(([key, label, keys], i) => {
      const tx = x + i * (tw + 8);
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; rrect(ctx, tx, ty, tw, 44, 16); ctx.fill();
      H.toolIcon(ctx, key, tx + 22, ty + 22, 'rgba(255,255,255,0.75)');
      text(ctx, fit(ctx, label, tw - 52, 12.5, 600), tx + 40, ty + 16.5, 12.5, 600, C.text, 'left');
      let kx = tx + 40;
      for (const q of String(keys || '').split(' ').filter(Boolean)) { const kw = widthOf(ctx, q, 10, 600) + 8; if (kx + kw > tx + tw - 6) break; ctx.fillStyle = 'rgba(255,255,255,0.1)'; rrect(ctx, kx, ty + 25, kw, 14, 4); ctx.fill(); text(ctx, q, kx + kw / 2, ty + 32.5, 10, 600, 'rgba(255,255,255,0.6)', 'center'); kx += kw + 3; }
    });
    ctx.restore();
  }
  // la caja de escribir, con «+» delante
  const px = 46 * e, bx = x + px, bw = w - px, gk = clamp(A.glowK || 0, 0, 1);
  if (k > 0.02) { ctx.save(); ctx.globalAlpha *= e; round(ctx, d, rects, b, 'cv:plus', x + 19 - 12 * (1 - e), iy + ih - 19, 19, (c, xx, yy, col) => ICONS.mas(c, xx, yy, col, plus.x * Math.PI / 4)); ctx.restore(); }
  if (gk > 0.01) {
    const a0 = still ? 0 : t * 1.6, cx = bx + bw / 2, cy = iy + ih / 2;
    ctx.save(); rrect(ctx, bx - 1.5, iy - 1.5, bw + 3, ih + 3, 20.5); ctx.clip();
    const g = ctx.createLinearGradient(cx + Math.cos(a0) * bw / 2, cy + Math.sin(a0) * 40, cx - Math.cos(a0) * bw / 2, cy - Math.sin(a0) * 40);
    g.addColorStop(0, '#FF9A3C'); g.addColorStop(0.35, '#FF5E8A'); g.addColorStop(0.7, '#B36BFF'); g.addColorStop(1, '#36D1E6');
    ctx.globalAlpha *= gk; ctx.fillStyle = g; ctx.fillRect(bx - 2, iy - 2, bw + 4, ih + 4); ctx.restore();
  }
  ctx.fillStyle = '#161618'; rrect(ctx, bx, iy, bw, ih, 19); ctx.fill();
  field = k > 0.95 ? { x: bx, y: iy, w: bw - 40, h: ih } : null;
  const input = $('chat-input'), tx = bx + 18;
  if (A.busy && !input?.value) shimmer(ctx, 'Michi está pensando…', tx, iy + ih - 18.5, 13.5, 500, t, 0.4, still);
  else if (!input?.value) text(ctx, 'Pregúntale a Michi', tx, iy + ih - 18.5, 13.5, 450, 'rgba(255,255,255,0.32)', 'left');
  if (input && (input.value || !A.busy)) drawAreaField(ctx, input, t, { x: tx, w: w - 46 - 60, top: iy + 9, h: ih - 18, row: ROW, font: H.FONT, still, focused: document.activeElement === input && !plus.open, color: '#FF9A3C', select: 'rgba(255,154,60,0.34)' });
  { // enviar, o parar mientras responde
    const sx = bx + bw - 19, sy = iy + ih - 19, on = V.notes.canSend || !input?.value ? 1 : 0.4;
    pressed(ctx, d, 'ia:send', sx - 13, sy - 13, 26, 26, () => {
      ctx.fillStyle = `rgba(255,255,255,${on * (1 - 0.12 * over(d, 'ia:send'))})`; ctx.beginPath(); ctx.arc(sx, sy, 13, 0, Math.PI * 2); ctx.fill();
      if (A.busy) { ctx.fillStyle = '#000'; rrect(ctx, sx - 4.5, sy - 4.5, 9, 9, 2.2); ctx.fill(); } else { stroke(ctx, 1.9, '#000'); ctx.beginPath(); ctx.moveTo(sx, sy + 5); ctx.lineTo(sx, sy - 5); ctx.moveTo(sx - 4.5, sy - 1); ctx.lineTo(sx, sy - 5.5); ctx.lineTo(sx + 4.5, sy - 1); ctx.stroke(); }
    });
    rects.push({ key: 'ia:send', x: sx - 15 - b.x, y: sy - 15 - b.y, w: 30, h: 30 });
  }
  if (plus.x > 0.01) plusMenu(ctx, b, d, V, x, iy + ih - 48);
}

function header(ctx, b, t, d, V, { A, k, e, x, w, top, mc }) {
  const { rrect, text, stroke, aiDot, SURF } = M.H, C = M.C, sh = 38 * e;
  if (k > 0.02) {
    ctx.save(); ctx.globalAlpha *= e;
    round(ctx, d, rects, b, 'cv:back', x + 15 - 10 * (1 - e), top + 15, 15, ICONS.atras);
    round(ctx, d, rects, b, 'cv:new', x + w - 15 + 10 * (1 - e), top + 15, 15, ICONS.nueva, V.list.length ? 1 : 0.3);
    ctx.restore();
  }
  const mx = x + sh, hk = over(d, 'ia:model');
  ctx.fillStyle = SURF; rrect(ctx, mx, top, 112, 30, 15); ctx.fill();
  if (hk > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.08 * hk})`; rrect(ctx, mx, top, 112, 30, 15); ctx.fill(); }
  aiDot(ctx, mx + 18, top + 15, 8, A.model, mc);
  text(ctx, A.model || '', mx + 32, top + 15.5, 13, 600, C.text, 'left');
  ctx.save(); ctx.translate(mx + 95, top + 15); ctx.rotate(Math.PI * clamp(A.menuK || 0, 0, 1)); stroke(ctx, 1.4, C.text2); ctx.beginPath(); ctx.moveTo(-3, -1.5); ctx.lineTo(0, 1.5); ctx.lineTo(3, -1.5); ctx.stroke(); ctx.restore();
  rects.push({ key: 'ia:model', x: mx - b.x, y: top - b.y, w: 112, h: 30 });
  const rx = x + w - sh, pk = clamp(A.usePcK || 0, 0, 1), off = $('chat-computer')?.disabled && !A.busy && k > 0.5 ? 0.45 : 1;
  ctx.save(); ctx.globalAlpha *= off;
  text(ctx, 'Usar mi PC', rx - 52, top + 15.5, 12.5, 500, C.text2, 'right');
  const ty = lerp(top + 5, top + 3, e);
  ctx.fillStyle = `rgb(${Math.round(lerp(58, 52, pk))},${Math.round(lerp(58, 210, pk))},${Math.round(lerp(62, 123, pk))})`; rrect(ctx, rx - 42, ty, 42, 24, 12); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(rx - 30 + 18 * pk, ty + 12, 10, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  rects.push({ key: 'ia:pc', x: rx - 128 - b.x, y: top - b.y, w: 128, h: 32 });
}

function messagesView(main, b, t, d, V, G) {
  const { H, C } = M, { k, e, x, w, top, vt, vb, mc, A, iy } = G, { rrect, text, fit, aiDot, warnDot, AIC } = H, still = V.still;
  const rows = V.list, seenH = vb - vt;
  if (!rows.length) { emptyView(main, b, t, d, x, w, vt, vb, e); return; }
  // los mensajes van en su propia hoja: así los de arriba se desvanecen también con un fondo de color
  const T = main.getTransform ? main.getTransform() : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const px = Math.floor(b.x * T.a + T.e), py = Math.floor((vt - 2) * T.d + T.f), pw = Math.ceil(b.w * T.a) + 2, ph = Math.ceil(Math.max(1, seenH + 4) * T.d) + 2;
  layer ||= H.pageCanvas(); // en la página: suelta, la letra sale con otro ancho
  if (layer.width < pw || layer.height < ph) { layer.width = Math.max(layer.width, pw); layer.height = Math.max(layer.height, Math.ceil(ph * 1.1)); }
  const ctx = layer.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, layer.width, layer.height);
  ctx.setTransform(T.a, 0, 0, T.d, T.e - px, T.f - py);
  ctx.save(); ctx.beginPath(); ctx.rect(b.x, vt, b.w, seenH); ctx.clip();

  if (k > 0.9) scroll.max = Math.max(0, V.h + 10 - seenH);
  const at = rows.findLastIndex((r) => r.user), lastQ = at < 0 ? Math.max(0, rows.length - 1) : at;
  const base = Math.min(vb - total.x, vt + 10) + scroll.y, toShort = top + 44 - (base + rows[lastQ].y);
  // cuando la vista corta no enseña lo mismo (una respuesta larga, un aviso…), una se funde en la otra
  const ghost = plain ? 0 : clamp(1 - k * 3.2, 0, 1);
  if (ghost > 0.01) shortPair(ctx, A, x, w, top, (base + rows[lastQ].y - top - 44) * e, V.short, mc, ghost);
  const inset = smooth((k - 0.25) / 0.6);
  rows.forEach((row, i) => {
    const old = i < lastQ, y0 = base + row.y + toShort * (1 - e), a = old || !plain ? inset : 1;
    if (a <= 0.01 || y0 > vb + 60 || y0 + row.h < vt - 60) return;
    ctx.save(); ctx.globalAlpha *= a;
    if (old) ctx.translate(0, -26 * (1 - easeOut((k - 0.2) / 0.8)));
    if (row.user) userRow(ctx, b, t, d, row, x, y0, w, G); else for (const c of row.cells) answer(ctx, b, t, d, c, x + c.x, y0, old || !plain ? 1 : e, G, still);
    ctx.restore();
  });
  ctx.restore();
  // arriba, lo que pasa por debajo de la barra se desvanece; abajo, solo si hay más que leer
  const fade = (y, h, a, up) => { if (a <= 0.01) return; const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(up ? 0 : 1, `rgba(0,0,0,${a})`); g.addColorStop(up ? 1 : 0, 'rgba(0,0,0,0)'); ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = g; ctx.fillRect(b.x, y - (up ? 1 : 0), b.w, h + 1); ctx.restore(); };
  fade(vt, 26, e * clamp((scroll.max - scroll.y) / 12, 0, 1), true);
  fade(vb - 22, 22, e * clamp((scroll.y + Math.max(0, V.h - total.x)) / 12, 0, 1), false);
  main.save(); if (main.setTransform) main.setTransform(1, 0, 0, 1, 0, 0); main.drawImage(layer, 0, 0, pw, ph, px, py, pw, ph); main.restore();
  // la barra sale al desplazarte y se va sola
  if (Math.abs(scroll.target - scroll.y) > 0.5) scroll.at = t;
  const bar = clamp((1.3 - (t - (scroll.at ?? -9))) / 0.35, 0, 1);
  if (scroll.max > 1 && k > 0.6 && bar > 0) { const tall = Math.max(24, seenH * seenH / (seenH + scroll.max)); main.fillStyle = `rgba(255,255,255,${0.26 * bar * (k - 0.6) / 0.4})`; rrect(main, b.x + b.w - 13, vt + (seenH - tall) * (1 - scroll.y / scroll.max), 3, tall, 1.5); main.fill(); }

  function userRow(c, box, now, dd, row, x0, y0, w0) {
    const { m } = row, fly = seen.get(`fly:${m.id}`), q = fly && !still ? clamp((now - fly.at) / 0.5, 0, 1) - 1 : 0, f = 1 + 2 * q * q * q + q * q;
    const wide = Math.max(...row.text.map((line) => widthOf(c, line, 13.5, 500))) + 28, bh = 32 + (row.text.length - 1) * ROW;
    const bx = lerp(x0 + 46, x0 + w0 - wide, Math.min(1, f)), by = lerp(iy + 3, y0, f), grey = Math.round(lerp(22, 42, clamp(f, 0, 1)));
    c.fillStyle = f < 1 ? `rgb(${grey},${grey},${grey + 2})` : C.button; rrect(c, bx, by, wide, bh, 16); c.fill();
    row.text.forEach((line, i) => text(c, line, bx + 14, by + 16.5 + i * ROW, 13.5, 500, C.text, 'left'));
    if (k > 0.5 && f >= 1) {
      c.save(); c.globalAlpha *= (k - 0.5) * 2;
      const key = `cv:reuse:${m.id}`;
      ICONS.reusar(c, bx - 16, by + 16, `rgba(255,255,255,${0.3 + 0.5 * over(dd, key)})`); hot(key, bx - 28, by + 4, 24, 24);
      if (row.learned) { // lo que Michi recordó de este mensaje
        const cy = by + bh + 16, undone = flags.has(`${m.id}:undone`), title = undone ? 'Quedó como estaba' : row.learned.title;
        let right = x0 + w0;
        for (const [name, label] of [['cv:manage', 'Gestionar'], ...(m.learned.undo && !undone ? [[`cv:undo:${m.id}`, 'Deshacer']] : [])]) { const lw = widthOf(c, label, 11.5, 600); text(c, label, right, cy, 11.5, 600, `rgba(255,255,255,${0.6 + 0.4 * over(dd, name)})`, 'right'); hot(name, right - lw - 6, cy - 11, lw + 12, 22); right -= lw + 14; }
        const tw = widthOf(c, title, 11.5, 600), detail = undone ? '' : fit(c, row.learned.detail, Math.max(40, right - x0 - tw - 40), 11.5, 450), dw = detail ? widthOf(c, detail, 11.5, 450) + 7 : 0;
        if (detail) text(c, detail, right, cy, 11.5, 450, C.text3, 'right');
        text(c, title, right - dw, cy, 11.5, 600, C.text2, 'right');
        c.fillStyle = '#FFC94D'; c.beginPath(); c.arc(right - dw - tw - 10, cy, 2.6, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }
  }

  function answer(c, box, now, dd, cell, x0, y0, more, _G, quiet) {
    const { m } = cell, name = MODEL[m.provider] || A.model || 'Claude', col = AIC[name] || AIC.Claude, live = m.status === 'streaming', bad = m.status === 'error';
    if (bad) warnDot(c, x0 + 8, y0 + 11, 7.5);
    else if (live && !cell.doc) { const p = quiet ? 1 : 0.86 + 0.14 * Math.sin(now * 6); c.save(); c.translate(x0 + 8, y0 + 11); c.scale(p, p); if (!quiet) c.rotate(Math.sin(now * 2) * 0.35); aiDot(c, 0, 0, 7, name, col); c.restore(); } else aiDot(c, x0 + 8, y0 + 11, 7, name, col);
    const left = x0 + 24;
    let y = y0;
    if (cell.doc) {
      const s = cell.seen;
      const paint = (items) => drawText(c, cell.doc, left, y0, {
        items,
        shown: s.shown, fresh: s.doneAt === -9 || quiet ? null : col, top: vt, bottom: vb, sel: sel?.id === m.id && sel.a !== sel.b ? [Math.min(sel.a, sel.b), Math.max(sel.a, sel.b)] : null,
        copy: (item, cx, cy) => { const id = `${m.id}-${item.off}`, key = `cv:code:${id}`, ok = said(id, 'copy'), ink = `rgba(255,255,255,${0.6 + 0.4 * over(dd, key)})`, label = ok ? 'Copiado' : said(id, 'fail') ? 'Reintentar' : 'Copiar', lw = widthOf(c, label, 11.5, 500), rx = cx + item.w - 14; (ok ? ICONS.hecho : ICONS.copia)(c, rx - lw - 12, cy + 15, ink); text(c, label, rx, cy + 15.5, 11.5, 500, ink, 'right'); hot(key, rx - lw - 24, cy + 4, lw + 34, 24, { raw: item.raw }); },
      });
      // al volver a la vista corta quedan las palabras: el código aparece y se va con la conversación
      const words = more < 1 ? firstLines(cell.doc) : -1;
      if (words > 0 && words < cell.doc.items.length) { paint(cell.doc.items.slice(0, words)); c.save(); c.globalAlpha *= more * more; paint(cell.doc.items.slice(words)); c.restore(); } else paint();
      lines.push({ id: m.id, doc: cell.doc, x: left, y: y0, h: cell.top });
    } else if (live) shimmer(c, fit(c, cell.steps.at(-1) || m.activity || 'Pensando…', cell.w - 30, 13.5, 500), left, y0 + 11.5, 13.5, 500, now, 0.4, quiet);
    y += cell.top;
    if (cell.list) { cell.steps.forEach((step, i) => { c.fillStyle = 'rgba(255,255,255,0.3)'; c.beginPath(); c.arc(left + 4, y + 14 + i * 19, 2, 0, Math.PI * 2); c.fill(); text(c, fit(c, step, cell.w - 44, 12, 450), left + 14, y + 14.5 + i * 19, 12, 450, C.text2, 'left'); }); y += cell.list; }
    cell.notes.forEach(([line, red], i) => text(c, line, left, y + 11 + i * 18, 12.5, 450, red ? '#FFB36B' : C.text2, 'left'));
    if (cell.notes.length) y += cell.notes.length * 18 + 4;
    if (cell.fix.length) { let cx = left; cell.fix.forEach((label, i) => { const pw_ = widthOf(c, label, 12.5, 600) + 26, tmp = []; pill(c, dd, tmp, b, `cv:fix:${label}`, label, cx, y + 5, pw_, 28, { white: !i }); tmp.forEach((r) => hot(r.key, r.x + b.x, r.y + b.y, r.w, r.h)); cx += pw_ + 8; }); y += 36; }
    if (!cell.done) return;
    const dk = clamp((now - cell.seen.doneAt) / 0.3, 0, 1) * more;
    if (dk <= 0.01) return;
    c.save(); c.globalAlpha *= dk;
    let cx = left;
    if (m.text) { const key = `cv:copy:${m.id}`, ok = said(m.id, 'copy'), ink = `rgba(255,255,255,${0.42 + 0.5 * over(dd, key)})`; (ok ? ICONS.hecho : ICONS.copia)(c, cx + 6, y + 14, ink); text(c, ok ? 'Copiada' : said(m.id, 'fail') ? 'Reintentar' : 'Copiar', cx + 17, y + 14.5, 11.5, 500, ink, 'left'); hot(key, cx - 2, y + 3, 62, 22); cx += 70; }
    // al acercar el puntero, quién respondió y cómo lo hizo
    const near = Math.max(over(dd, `cv:copy:${m.id}`), over(dd, `cv:steps:${m.id}`), over(dd, `cv:who:${m.id}`), steps.has(m.id) ? 1 : 0);
    hot(`cv:who:${m.id}`, x0, y0, cell.w, cell.h, { back: true });
    if (near > 0.01) {
      c.globalAlpha *= near;
      if (cell.steps.length) { const label = steps.has(m.id) ? 'Ocultar proceso' : 'Ver proceso', key = `cv:steps:${m.id}`, lw = widthOf(c, label, 11.5, 500); text(c, label, cx, y + 14.5, 11.5, 500, `rgba(255,255,255,${0.42 + 0.5 * over(dd, key)})`, 'left'); hot(key, cx - 4, y + 3, lw + 8, 22); cx += lw + 14; }
      const who = [shortModel(m.model) || (m.provider === 'local' ? 'En tu equipo' : name), CLI_NAMES[m.cli]].filter(Boolean).join(' · ');
      text(c, fit(c, who, Math.max(20, x0 + cell.w - cx), 11.5, 450), cx, y + 14.5, 11.5, 450, C.text3, 'left');
    }
    c.restore();
  }

  function hot(key, hx, hy, hw, hh, more) {
    const y1 = Math.max(hy, vt), y2 = Math.min(hy + hh, vb);
    if (k < 0.6 || y2 - y1 < 6) return;
    const r = { key, x: hx - b.x, y: y1 - b.y, w: hw, h: y2 - y1, ...more };
    if (more?.back) backs.push(r); else rects.push(r);
  }
}

/** Tu último mensaje y la respuesta tal como los enseña la vista corta, para fundirlos con la conversación. */
function shortPair(ctx, A, x, w, top, dy, grown, mc, alpha) {
  const { rrect, text, fit, wrap, aiDot, warnDot, FONT } = M.H, C = M.C;
  ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(0, dy);
  if (A.user) { const q = fit(ctx, A.user, w - 60, 13.5, 500), qw = widthOf(ctx, q, 13.5, 500) + 28; ctx.fillStyle = C.button; rrect(ctx, x + w - qw, top + 44, qw, 32, 16); ctx.fill(); text(ctx, q, x + w - qw + 14, top + 60.5, 13.5, 500, C.text, 'left'); }
  if (A.answer) {
    const n = 2 + Math.round(grown / LINE), sy = A.scroll || 0;
    if (sy <= 11) (A.failed ? warnDot(ctx, x + 8, top + 98 - sy, 7.5) : aiDot(ctx, x + 8, top + 98 - sy, 7, A.model, mc));
    ctx.beginPath(); ctx.rect(x, top + 86, w, n * LINE + 2); ctx.clip();
    ctx.font = `450 13.5px ${FONT}`;
    wrap(ctx, A.answer.replace(/\s+/g, ' '), w - 24).forEach((line, i) => text(ctx, line, x + 24, top + 98.5 + i * LINE - sy, 13.5, 450, 'rgba(255,255,255,0.9)', 'left'));
  }
  ctx.restore();
}

function emptyView(ctx, b, t, d, x, w, vt, vb, e) {
  const { text, fit, kitten } = M.H, C = M.C, cx = x + w / 2, cy = (vt + vb) / 2;
  if (e < 0.02) return;
  ctx.save(); ctx.globalAlpha *= e;
  kitten(ctx, 'sentado', cx, cy - 68, 46, 0, {});
  text(ctx, '¿Qué tienes en mente?', cx, cy - 18, 18, 700, C.text, 'center');
  text(ctx, fit(ctx, $('chat-empty-copy')?.textContent || 'Pregunta lo que quieras o adjunta un archivo de texto.', w - 40, 13, 450), cx, cy + 6, 13, 450, C.text2, 'center');
  const sizes = STARTERS.map(([label]) => widthOf(ctx, label, 12.5, 600) + 30);
  let sx = cx - (sizes.reduce((a, q) => a + q, 0) + 16) / 2;
  STARTERS.forEach(([label], i) => { pill(ctx, d, rects, b, `cv:start:${i}`, label, sx, cy + 30, sizes[i], 32, { soft: 0.08 }); sx += sizes[i] + 8; });
  ctx.restore();
}

function stripsView(ctx, b, t, d, V, x, y, w, alpha) {
  const { rrect, text, fit, SURF } = M.H, C = M.C, N = V.notes;
  ctx.save(); ctx.globalAlpha *= clamp(alpha, 0, 1);
  if (N.setup) {
    const S = N.setup, bw = S.label ? widthOf(ctx, S.label, 12.5, 600) + 28 : 0;
    ctx.fillStyle = SURF; rrect(ctx, x, y, w, 40, 20); ctx.fill();
    text(ctx, fit(ctx, S.text, w - bw - 44, 12.5, 500), x + 18, y + (S.bar == null ? 20.5 : 16), 12.5, 500, C.text2, 'left');
    if (S.bar != null) { const lw = w - bw - 50; ctx.fillStyle = 'rgba(255,255,255,0.1)'; rrect(ctx, x + 18, y + 28, lw, 4, 2); ctx.fill(); ctx.fillStyle = C.green; rrect(ctx, x + 18, y + 28, Math.max(4, lw * S.bar), 4, 2); ctx.fill(); }
    if (S.label) pill(ctx, d, rects, b, 'cv:setup', S.label, x + w - bw - 6, y + 6, bw, 28, { white: true, enabled: S.off ? 0 : 1 });
    y += 46;
  }
  let cx = x + 46;
  if (N.file) {
    const name = fit(ctx, N.file, 220, 12, 600), fw = widthOf(ctx, name, 12, 600) + 54;
    ctx.fillStyle = SURF; rrect(ctx, cx, y, fw, 26, 13); ctx.fill();
    ICONS.archivo(ctx, cx + 15, y + 13, C.text2); text(ctx, name, cx + 26, y + 13.5, 12, 600, C.text, 'left');
    ICONS.cerrar(ctx, cx + fw - 14, y + 13, `rgba(255,255,255,${0.5 + 0.5 * over(d, 'cv:unfile')})`);
    if (!N.locked) rects.push({ key: 'cv:unfile', x: cx + fw - 26 - b.x, y: y - b.y, w: 26, h: 26 });
    cx += fw + 10;
  }
  const bw = N.budget ? widthOf(ctx, N.budget, 11.5, 500) + 12 : 0;
  if (N.budget) text(ctx, N.budget, x + w - 4, y + 13.5, 11.5, 500, N.bad ? '#FF8A80' : C.text3, 'right');
  if (N.notice) text(ctx, fit(ctx, N.notice, x + w - bw - cx - 6, 12, 500), cx + 4, y + 13.5, 12, 500, N.bad ? '#FFB36B' : C.text2, 'left');
  ctx.restore();
}

function plusMenu(ctx, b, d, V, x, bottom) {
  const { rrect, text, toolIcon } = M.H, R = plusRows(), k = clamp(plus.x, 0, 1.08), rh = 31, w = 222, h = R.length * rh + 12, y0 = bottom - h;
  ctx.save();
  ctx.translate(x + 19, bottom); ctx.scale(0.86 + 0.14 * k, 0.86 + 0.14 * k); ctx.translate(-x - 19, -bottom); ctx.globalAlpha *= clamp(k, 0, 1);
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 10; ctx.fillStyle = '#1C1C1E'; rrect(ctx, x, y0, w, h, 20); ctx.fill(); ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1; rrect(ctx, x + 0.5, y0 + 0.5, w - 1, h - 1, 20); ctx.stroke();
  const cut = R.findIndex(([, , id]) => !id);
  R.forEach(([key, label, id, icon], i) => {
    const y = y0 + 6 + i * rh, ik = clamp((k - (R.length - 1 - i) * 0.05) / 0.75, 0, 1), hk = `cv:m:${key}`, on = !id || !$(id)?.disabled, hh = on ? over(d, hk) : 0, ink = `rgba(255,255,255,${on ? 0.85 : 0.3})`;
    ctx.save(); ctx.globalAlpha *= ik; ctx.translate(0, (1 - ik) * 8);
    if (hh > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.1 * hh})`; rrect(ctx, x + 6, y + 1, w - 12, rh - 2, 13); ctx.fill(); }
    if (i === cut) { ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(x + 16, y - 0.5, w - 32, 1); }
    if (icon) icon(ctx, x + 25, y + rh / 2, ink); else { ctx.save(); ctx.translate(x + 25, y + rh / 2); ctx.scale(0.85, 0.85); toolIcon(ctx, key, 0, 0, ink); ctx.restore(); }
    text(ctx, label, x + 46, y + rh / 2 + 0.5, 13, 500, on ? '#fff' : 'rgba(255,255,255,0.35)', 'left');
    if (on) rects.push({ key: hk, x: x - b.x, y: y - b.y, w, h: rh });
    ctx.restore();
  });
  ctx.restore();
}

// ---------- Seleccionar texto con el ratón ----------
let bound = false;
let probe = null;
function bind() {
  const island = $('island');
  if (bound || !island) return;
  bound = true;
  const at = (event, near) => {
    probe ||= M.H.pageCanvas().getContext('2d');
    const hit = near ? lines.find((l) => l.id === near) : lines.find((l) => event.clientY >= l.y && event.clientY < l.y + l.h && event.clientX >= l.x - 6);
    return hit ? { id: hit.id, i: charAt(probe, hit.doc, event.clientX - hit.x, event.clientY - hit.y) } : null;
  };
  island.addEventListener('pointerdown', (event) => {
    if (!open || event.button !== 0 || event.target !== island || plus.open) return;
    const p = at(event);
    sel = p ? { id: p.id, a: p.i, b: p.i, drag: true } : null;
    askRepaint();
  });
  window.addEventListener('pointermove', (event) => {
    if (!sel?.drag) return;
    if (!(event.buttons & 1)) { sel.drag = false; return; }
    const p = at(event, sel.id);
    if (p) { sel.b = p.i; askRepaint(); }
  });
  window.addEventListener('pointerup', () => { if (sel) sel.drag = false; });
  document.addEventListener('keydown', (event) => {
    if (!open || !sel || sel.a === sel.b || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'c') return;
    const el = document.activeElement;
    if (el && 'selectionStart' in el && el.selectionStart !== el.selectionEnd) return; // hay algo elegido en la caja
    const doc = docs.get(sel.id)?.doc;
    if (!doc) return;
    event.preventDefault();
    void navigator.clipboard.writeText(textBetween(doc, Math.min(sel.a, sel.b), Math.max(sel.a, sel.b))).catch(() => {});
  });
}
