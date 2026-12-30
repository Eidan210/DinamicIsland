// =============================================================================
//  renderer/modules/michi-sesiones.js — Sesiones en vivo, con su detalle dentro
// -----------------------------------------------------------------------------
//  «Ver detalles» hace crecer la misma tarjeta: qué le pediste, por dónde va
//  (Leer, Editar, Probar, Hecho), qué cambió y qué hizo. Arriba salen los filtros
//  y «Conectar otro». Si la IA pide permiso o pregunta, se responde ahí mismo.
//  Con «Ver menos» todo vuelve a su sitio.
//
//  Las sesiones y sus peticiones llegan de ai.js (state.ai); aquí se dibujan y
//  cada respuesta va a la terminal por window.notch.ai.decide.
// =============================================================================

import { state } from './state.js';
import { SESSION_GROUP, STEPS, elapsedText, shortModelName } from './ai.js';
import { drawLineField } from './campo-dibujado.js';
import { askRepaint } from './michi-fotos.js';
import { pull } from './michi-rejilla.js';
import { ICONS, clamp, easeOut, lerp, over, pill, pressed, rgbs, round, shimmer, smooth, spin, stateDot, widthOf } from './michi-piezas.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const $ = (id) => document.getElementById(id);
export const DETAIL_H = 456;
export const OTHER_ID = 'ss-other';
const BASE_H = 300, ROW = 72, LINE = 17, ACT = 25, SENT_S = 1.7;
const FILTERS = [['all', 'Todas'], ['working', 'En curso'], ['waiting', 'Por responder'], ['finished', 'Finalizadas']];

const spring = (x = 0) => ({ x, v: 0 });
const grow = spring(), tab = spring(), listScroll = { y: 0, target: 0, max: 0 }, body = { y: 0, target: 0, max: 0, key: '' };
const look = new Map(); // sesión → { tab, file } que elegiste
const cards = new Map(); // sesión → { y, on (muelles), alertAt, status }
let open = false, adding = false, filter = 'all';
let sel = '', was = '', swapAt = null; // la sesión elegida y la que se va
let ask = null; // la pregunta que estás contestando
let sent = null; // { at, id, session, text } «Respuesta enviada»
let from = ''; // la sesión que mirabas antes de ir a contestar: al responder se vuelve a ella
let chips = spring(), V = null, rects = [], otherBox = null, heads = [], busy = '';

export const detailOpen = () => open;
export const connecting = () => adding;
export const sessionsMoving = () => Math.abs((open ? 1 : 0) - grow.x) > 0.001 || Math.abs(body.target - body.y) > 0.3 || Math.abs(listScroll.target - listScroll.y) > 0.3 || Boolean(sent);

export function openDetail() { if (!open) { open = true; askRepaint(); } }
export function closeDetail() { if (open) { open = adding = false; filter = 'all'; askRepaint(); } }
export function setConnecting(on) { adding = on; askRepaint(); }
export function resetSessions() {
  open = adding = false;
  filter = 'all';
  grow.x = grow.v = 0;
  sel = was = '';
  swapAt = ask = sent = V = otherBox = null;
  cards.clear();
  look.clear();
  rects = [];
}

const lookOf = (id) => { let q = look.get(id); if (!q) { q = { tab: '', file: '' }; look.set(id, q); } return q; };
const inFilter = (s) => filter === 'all' || SESSION_GROUP[s.status] === filter;

/** Las sesiones que se ven con el filtro puesto (la lista ordenada llega de michi-panel.js). */
export const filtered = (list) => (open ? list.filter(inFilter) : list);

const partsOf = (s, p) => {
  const diffs = Array.isArray(s.diffs) && s.diffs.length ? s.diffs : s.diff ? [s.diff] : [], events = Array.isArray(s.events) ? s.events : [];
  return { diffs, events, tabs: [...(p?.kind === 'permission' ? [['perm', 'Permiso']] : []), ['diff', 'Cambios'], ['act', 'Actividad']] };
};

/**
 * Una vez por cuadro.
 * @param o { dt, still, isl, ctx, ss (los datos de la lista), all (todas), list (las filtradas), selId, choose(id), pendingOf }
 */
export function feedSessions(d, t, dt, o) {
  if (o.still) { grow.x = open ? 1 : 0; grow.v = 0; } else pull(grow, open ? 1 : 0, dt, 170, 0.9);
  if (o.selId !== sel) { from = open && o.pendingOf(o.all.find((s) => s.id === o.selId) || {})?.kind === 'question' ? sel : ''; was = sel; sel = o.selId; swapAt = was ? t : null; body.key = ''; }
  const seen = new Set();
  o.all.forEach((s) => {
    seen.add(s.id);
    let c = cards.get(s.id);
    const at = o.list.indexOf(s), on = s.id === sel ? 1 : 0;
    if (!c) { c = { y: spring(Math.max(0, at)), on: spring(on), show: spring(at >= 0 ? 1 : 0), status: s.status, alertAt: null }; cards.set(s.id, c); }
    if (c.status !== s.status) { if (s.status === 'waiting') c.alertAt = t; c.status = s.status; }
    if (o.still) { if (at >= 0) c.y.x = at; c.on.x = on; c.show.x = at >= 0 ? 1 : 0; } else { if (at >= 0) pull(c.y, at, dt, 260, 0.84); pull(c.on, on, dt, 300, 0.86); pull(c.show, at >= 0 ? 1 : 0, dt, 320, 0.95); }
  });
  for (const id of cards.keys()) if (!seen.has(id)) cards.delete(id);
  const cur = o.all.find((s) => s.id === sel), p = cur ? o.pendingOf(cur) : null;
  if (p?.kind === 'question') { if (ask?.id !== p.id) ask = { id: p.id, session: cur.id, decision: p, index: 0, picked: {}, other: {}, openOther: {}, at: t, marks: new Map() }; } else if (ask && !sent && !state.ai.pending.some((q) => q.id === ask.id)) ask = null;
  if (sent && t - sent.at > SENT_S) { // contestada: la tarjeta vuelve a lo que mirabas
    sent = null; ask = null;
    if (from && o.all.some((s) => s.id === from)) { lookOf(from).tab = ''; o.choose(from); } else { swapAt = t; was = ''; }
  }
  if (cur) {
    const { diffs, events, tabs } = partsOf(cur, p), q = lookOf(cur.id);
    let key = tabs.some(([k]) => k === q.tab) ? q.tab : '';
    if ((key === 'diff' && !diffs.length) || (key === 'act' && !events.length)) key = '';
    key ||= p?.kind === 'permission' ? 'perm' : diffs.length ? 'diff' : 'act';
    q.now = key;
    const to = tabs.findIndex(([k]) => k === key);
    if (o.still || swapAt === t) { tab.x = to; tab.v = 0; } else pull(tab, to, dt, 280, 0.86);
    const file = diffs.find((f) => (f.path || f.file) === q.file) || diffs[0];
    const bodyKey = p?.kind === 'question' && ask ? `q:${ask.id}:${ask.index}` : `${cur.id}|${key}|${key === 'diff' ? file?.path || file?.file : ''}`;
    if (body.key !== bodyKey) { body.key = bodyKey; body.fresh = true; if (bodyKey.startsWith('q:')) body.y = body.target = 0; }
    pull(chips, diffs.length > 1 && key === 'diff' ? 1 : 0, dt, 260, 0.9);
    if (o.still) chips.x = diffs.length > 1 && key === 'diff' ? 1 : 0;
  }
  for (const s of [body, listScroll]) { s.target = clamp(s.target, 0, s.max); s.y += (s.target - s.y) * (o.still ? 1 : Math.min(1, dt * 14)); }
  if (!open) listScroll.target = 0;
  if (ask) for (const [key, m] of ask.marks) { if (o.still) m.x = m.to; else pull(m, m.to, dt, 380, 0.7); if (m.to === 0 && m.x < 0.002) ask.marks.delete(key); }
  V = { ...o, d, t, cur, p, draw };
  d.s2 = V;
  if (M?.SHAPES?.panelSesiones) M.SHAPES.panelSesiones.h = open ? DETAIL_H : BASE_H;
}

/** La rueda: la lista a la izquierda, lo que se lee a la derecha. */
export function sessionsWheel(event) {
  if (!open) return false;
  const r = $('island').getBoundingClientRect(), x = event.clientX - r.left, s = x < 238 ? listScroll : body;
  if (s.max <= 0) return true;
  s.target = clamp(s.target + event.deltaY * 0.7, 0, s.max);
  return true;
}

// ---------- Lo que hace cada botón ----------

const answerOf = (q) => {
  const key = q.question, other = ask.openOther[key] ? String(ask.other[key] || '').trim() : '';
  if (q.multiSelect) return [...(ask.picked[key] || []), other].filter(Boolean).join(', ');
  return ask.openOther[key] ? other : ask.picked[key] || '';
};
function mark(key, on) { const m = ask.marks.get(key) || { x: 0, v: 0, to: 0 }; m.to = on ? 1 : 0; ask.marks.set(key, m); }

function choose(i) {
  const q = ask?.decision.questions[ask.index], label = q?.options[i]?.label;
  if (!label || sent) return;
  const key = q.question;
  if (q.multiSelect) {
    const list = ask.picked[key] || [], on = list.includes(label);
    ask.picked[key] = on ? list.filter((s) => s !== label) : [...list, label];
    mark(`${ask.index}:${i}`, !on);
  } else {
    ask.picked[key] = label;
    ask.openOther[key] = false; // elegir una opción cierra «Escribir otra respuesta»
    q.options.forEach((o, j) => mark(`${ask.index}:${j}`, j === i));
  }
  askRepaint();
}

function writeOther() {
  const q = ask?.decision.questions[ask.index];
  if (!q || sent) return;
  ask.openOther[q.question] = true;
  if (!q.multiSelect) q.options.forEach((o, j) => mark(`${ask.index}:${j}`, false));
  const input = otherInput();
  input.value = ask.other[q.question] || '';
  body.target = body.max + 400;
  askRepaint();
  setTimeout(() => input.focus({ preventScroll: true }), 60);
}

/** El campo de verdad donde escribes tu respuesta: va encima del dibujo, transparente, como los demás. */
function otherInput() {
  let input = $(OTHER_ID);
  if (input) return input;
  input = document.createElement('input');
  input.id = OTHER_ID;
  input.className = 'michi-field';
  input.maxLength = 500;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Tu respuesta');
  input.addEventListener('input', () => { const q = ask?.decision.questions[ask.index]; if (q) ask.other[q.question] = input.value; askRepaint(); });
  input.addEventListener('keydown', (event) => { event.stopPropagation(); if (event.key === 'Enter' && input.value.trim()) { event.preventDefault(); void reply(); } });
  input.addEventListener('click', (event) => event.stopPropagation());
  $('island').append(input);
  return input;
}
export const otherField = () => (open && ask && otherBox && !sent ? [{ id: OTHER_ID, ...otherBox, size: 12.5 }] : []);

async function reply() {
  if (!ask || sent || busy) return;
  const { decision } = ask, q = decision.questions[ask.index], text = answerOf(q);
  if (!text) return;
  if (ask.index < decision.questions.length - 1) {
    ask.index += 1;
    ask.at = V?.t || 0;
    body.y = body.target = 0;
    if ($(OTHER_ID)) $(OTHER_ID).blur();
    askRepaint();
    return;
  }
  const answers = {};
  decision.questions.forEach((one, i) => { answers[one.question] = answers[i] = answerOf(one); });
  busy = decision.id;
  sent = { at: V?.t || 0, id: decision.id, session: ask.session, text };
  $(OTHER_ID)?.blur();
  askRepaint();
  let ok = false;
  try { ok = await window.notch.ai.decide(decision.id, 'answer', { answers }); } catch { ok = false; }
  busy = '';
  // ya la habías contestado en la terminal, o no llegó: vuelve lo que haya
  if (!ok) { sent = null; if (!state.ai.pending.some((p) => p.id === decision.id)) ask = null; askRepaint(); }
}

function decide(choice) {
  const id = V?.p?.id;
  if (!id || busy) return;
  busy = id;
  Promise.resolve(window.notch?.ai?.decide?.(id, choice)).catch(() => {}).finally(() => { busy = ''; askRepaint(); });
}

/** Los clics. run: { plan (abre el plan, en su página de siempre) } */
export function sessionsHits(run) {
  const out = [];
  for (const r of [...rects, ...heads]) {
    const [, kind, id] = r.key.split(':');
    let fn = null;
    if (kind === 'item') fn = () => V.choose(id);
    else if (kind === 'more') fn = V.p?.kind === 'plan' ? run.plan : open ? closeDetail : openDetail;
    else if (kind === 'less') fn = closeDetail;
    else if (kind === 'filter') fn = () => { filter = id; listScroll.target = 0; };
    else if (kind === 'add') fn = () => setConnecting(true);
    else if (kind === 'tab') fn = () => { lookOf(sel).tab = id; };
    else if (kind === 'file') fn = () => { Object.assign(lookOf(sel), { tab: 'diff', file: r.file }); };
    else if (kind === 'opt') fn = () => choose(Number(id));
    else if (kind === 'other') fn = writeOther;
    else if (kind === 'reply') fn = () => void reply();
    else if (['allow', 'deny', 'always', 'terminal'].includes(kind)) fn = () => decide(kind);
    else if (kind === 'head') fn = () => {};
    if (fn) out.push({ x: r.x, y: r.y, w: r.w, h: r.h, key: r.key, fn: () => { fn(); askRepaint(); } });
  }
  return out;
}

/** Y permite y N deniega, si el permiso está a la vista y no estás escribiendo. Devuelve si la usó. */
export function sessionsKey(event) {
  if (!open || V?.p?.kind !== 'permission' || event.ctrlKey || event.altKey || event.metaKey) return false;
  const el = document.activeElement, key = event.key.toLowerCase();
  if (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return false;
  if (key === 'n') decide('deny'); else if (key === 'y' && !V.p.cut) decide('allow'); else return false;
  return true;
}

// ---------- El dibujo ----------

function draw(ctx, b, t, d) {
  const { H, C } = M, { rrect, text, SURF, AGENTS } = H, still = V.still;
  const k = clamp(grow.x, 0, 1), e = smooth(k), top0 = b.y + 66, lx = b.x + 18, lw = 214, top = top0 + 36 * e, bh = b.y + b.h - 18 - top;
  rects = []; heads = []; otherBox = null;
  const hot = (key, x, y, w, h, more) => rects.push({ key, x: x - b.x, y: y - b.y, w, h, ...more });
  if (k > 0.02) { // filtros y «Conectar otro»
    const fk = easeOut((k - 0.25) / 0.75);
    ctx.save(); ctx.globalAlpha *= fk; ctx.translate(0, -8 * (1 - fk));
    let x = lx;
    for (const [key, label] of FILTERS) {
      const n = key === 'all' ? V.all.length : V.all.filter((s) => SESSION_GROUP[s.status] === key).length, a = widthOf(ctx, label, 12, 600), c = String(n), w = a + 26 + widthOf(ctx, c, 12, 600), on = filter === key, hk = `sd:filter:${key}`;
      ctx.fillStyle = on ? 'rgba(255,255,255,0.16)' : `rgba(255,255,255,${0.05 + 0.07 * over(d, hk)})`; rrect(ctx, x, top0 - 2, w, 26, 13); ctx.fill();
      text(ctx, label, x + 11, top0 + 11.5, 12, 600, on ? C.text : C.text2, 'left');
      text(ctx, c, x + 16 + a, top0 + 11.5, 12, 600, key === 'waiting' && n ? '#F7C04A' : C.text3, 'left');
      if (open) hot(hk, x, top0 - 2, w, 26);
      x += w + 6;
    }
    const w = 122, xx = b.x + b.w - 18 - w;
    ctx.fillStyle = `rgba(255,255,255,${0.05 + 0.07 * over(d, 'sd:add')})`; rrect(ctx, xx, top0 - 2, w, 26, 13); ctx.fill();
    ICONS.mas(ctx, xx + 17, top0 + 11, C.text2);
    text(ctx, 'Conectar otro', xx + 30, top0 + 11.5, 12, 600, C.text2, 'left');
    if (open) hot('sd:add', xx, top0 - 2, w, 26);
    ctx.restore();
  }
  list(ctx, b, t, d, { k, lx, lw, top, bh, hot, still });
  const rx = lx + lw + 12, rw = b.x + b.w - 18 - rx;
  ctx.fillStyle = SURF; rrect(ctx, rx, top, rw, bh, 24); ctx.fill();
  const G = { k, e, rx, rw, top, bh, hot, still };
  if (!V.list.length) { // el filtro no deja ninguna
    ctx.save(); ctx.globalAlpha *= e;
    H.kitten(ctx, 'acostado', rx + rw / 2, top + bh / 2 - 22, 40, 0, {});
    text(ctx, $('session-filter-empty')?.textContent || 'No hay sesiones en este filtro.', rx + rw / 2, top + bh / 2 + 20, 13, 500, C.text2, 'center');
    ctx.restore();
    if (open) pill(ctx, d, rects, b, 'sd:less', 'Ver menos', rx + rw - 118, top + bh - 42, 100, 26, { white: true, size: 12 });
    return;
  }
  ctx.save(); rrect(ctx, rx, top, rw, bh, 24); ctx.clip();
  const q = swapAt == null || still ? 1 : clamp((t - swapAt) / 0.42, 0, 1), old = q < 1 && was ? V.all.find((s) => s.id === was) : null;
  const one = (s, alpha, dx, live) => { if (alpha <= 0.01 || !s) return; const keep = rects; if (!live) rects = []; ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(dx, 0); detail(ctx, b, t, d, s, G, live); ctx.restore(); if (!live) rects = keep; };
  one(old, clamp(1 - q * 3.4, 0, 1), -22 * easeOut(q), false);
  one(V.cur, q < 1 ? easeOut((q - 0.14) / 0.6) : 1, 22 * (1 - easeOut((q - 0.1) / 0.8)), true);
  ctx.restore();
}

function list(ctx, b, t, d, { k, lx, lw, top, bh, hot, still }) {
  const { rrect, text, fit, SURF, AGENTS, agentBadge, stroke } = M.H, C = M.C, L = V.all;
  listScroll.max = open ? Math.max(0, V.list.length * ROW - 8 - bh) : 0;
  // cerrada caben tres; si la elegida es otra, se ve en el tercer sitio
  const at = V.list.findIndex((s) => s.id === sel), lift = (1 - k) * Math.max(0, at - 2) * ROW, bottom = top + bh + 4 * k;
  ctx.save(); ctx.beginPath(); ctx.rect(lx - 6, top - 6, lw + 12, bh + 10); ctx.clip();
  L.forEach((s) => {
    const c = cards.get(s.id), item = V.ss.items.get(s.id), show = c ? clamp(c.show.x, 0, 1) : 0;
    if (!c || !item || show <= 0.01) return;
    const y = top + c.y.x * ROW - listScroll.y - lift, on = clamp(c.on.x, 0, 1), key = `sd:item:${s.id}`, ag = AGENTS[item.ag] || AGENTS.Claude;
    // lo que no cabe entero se atenúa: hay más si bajas la lista
    const seen = clamp((Math.min(y + 64, bottom) - Math.max(y, top - 1)) / 64, 0, 1), third = c.y.x > 2.5 && lift === 0 ? smooth((k - 0.4) / 0.5) : 1, a = show * third * (seen > 0.98 ? 1 : seen * seen);
    if (a <= 0.01) return;
    ctx.save(); ctx.globalAlpha *= a; if (third < 1) ctx.translate(0, 14 * (1 - third));
    ctx.fillStyle = SURF; rrect(ctx, lx, y, lw, 64, 20); ctx.fill();
    ctx.fillStyle = `rgba(255,255,255,${0.085 * on + 0.05 * over(d, key) * (1 - on)})`; rrect(ctx, lx, y, lw, 64, 20); ctx.fill();
    if (on > 0.01) { ctx.save(); ctx.globalAlpha *= on; ctx.strokeStyle = rgbs(ag.c, 0.5); ctx.lineWidth = 1; rrect(ctx, lx + 0.5, y + 0.5, lw - 1, 63, 20); ctx.stroke(); ctx.restore(); }
    const al = c.alertAt == null || still ? 9 : t - c.alertAt; // cuando te necesita, late una vez en amarillo
    if (al > 0 && al < 1.6) { ctx.save(); ctx.globalAlpha *= Math.sin((al / 1.6) * Math.PI); ctx.strokeStyle = '#F7C04A'; ctx.lineWidth = 1.6; const g = 2.5 * Math.sin(al * 6); rrect(ctx, lx - g, y - g, lw + g * 2, 64 + g * 2, 20 + g); ctx.stroke(); ctx.restore(); }
    agentBadge(ctx, lx + 12, y + 14, 34, ag.c, ag.i, item.ag);
    text(ctx, fit(ctx, item.proj, lw - 110, 13.5, 600), lx + 56, y + 23, 13.5, 600, C.text, 'left');
    text(ctx, item.time || '', lx + lw - 14, y + 23, 11.5, 500, C.text3, 'right');
    const dy = y + 43, dot = (color, r = 3.6) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(lx + 60, dy, r, 0, Math.PI * 2); ctx.fill(); };
    if (item.st === 'trabaja') dot(rgbs(ag.c, still ? 1 : 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 4))));
    else if (item.st === 'permiso') dot('#F7C04A');
    else if (item.st === 'error') dot('#FF5A4F');
    else { dot(C.green, 5); stroke(ctx, 1.4, '#000'); ctx.beginPath(); ctx.moveTo(lx + 57.8, dy); ctx.lineTo(lx + 59.6, dy + 1.8); ctx.lineTo(lx + 62.4, dy - 1.6); ctx.stroke(); }
    text(ctx, fit(ctx, item.txt || '', lw - 84, 12, 500), lx + 70, dy + 0.5, 12, 500, item.st === 'permiso' ? '#F7C04A' : item.st === 'error' ? '#FF8A80' : C.text2, 'left');
    const y1 = Math.max(y, top), y2 = Math.min(y + 64, bottom);
    if (a > 0.3 && y2 - y1 > 10) hot(key, lx, y1, lw, y2 - y1);
    ctx.restore();
  });
  ctx.restore();
  if (L.length > 3 && k < 0.4) { ctx.save(); ctx.globalAlpha *= 1 - k / 0.4; text(ctx, `+${L.length - 3} más en Ver detalles`, lx + lw / 2, b.y + 66 + b.h - 84 - 2, 11, 500, C.text3, 'center'); ctx.restore(); }
}

function detail(ctx, b, t, d, s, G, live) {
  const { rrect, text, fit, num, aiLogo, kittenLaptop, slideText, wrap, AGENTS, FONT, MONO } = M.H, C = M.C, { k, e, rx, rw, top, bh, hot, still } = G;
  const item = V.ss.items.get(s.id), ag = AGENTS[item?.ag] || AGENTS.Claude, D = live ? V.ss.detail : null, p = live ? V.p : null, fy = top + bh - 46;
  const asking = live && ask && ask.session === s.id && (p?.kind === 'question' || sent) ? smooth((k - 0.3) / 0.5) : 0, perm = D?.perm || null;
  // cabecera: quién es y en qué carpeta; al acercar el puntero, con qué modelo
  const rows = perm?.rows || [], permH0 = perm ? Math.min(118, rows.length * LINE + 15) : 0, up = Math.max(e, permH0 > 34 ? 1 : 0), hk = over(d, 'sd:head') * e;
  aiLogo(ctx, item?.ag, rx + 18, top + 16, 18);
  text(ctx, ag.name, rx + 44, top + 25.5, 14, 700, rgbs(ag.c), 'left');
  const size = 11.5 - 1.2 * e, nameW = widthOf(ctx, ag.name, 14, 700), arrow = live && (perm || p) && !sent ? smooth((e - 0.5) * 2) : 0, px = rx + rw - 18 - 36 * up - 28 * arrow, room = px - (rx + 44 + nameW + 12), path = item?.path || '';
  // con un permiso, una pregunta o un plan el pie lo ocupan las respuestas: «Ver menos» es la flecha de la cabecera
  if (arrow > 0.01) { ctx.save(); ctx.globalAlpha *= arrow; round(ctx, d, live && k > 0.6 ? rects : [], b, 'sd:less', rx + rw - 64, top + 25.5, 11, (c, x, y, col) => { c.save(); c.translate(x, y - 0.5); c.rotate(Math.PI / 2); c.scale(0.8, 0.8); ICONS.atras(c, 0, 0, col); c.restore(); }); ctx.restore(); }
  text(ctx, fit(ctx, path, room, size, 500, MONO), px, top + 25.5, size, 500, `rgba(255,255,255,${0.45 * (1 - hk)})`, 'right', MONO);
  if (hk > 0.01) text(ctx, fit(ctx, shortModelName(s.model, s.source) || 'Sin modelo todavía', room, 12, 500), px, top + 25.5 + 5 * (1 - hk), 12, 500, `rgba(255,255,255,${0.7 * hk})`, 'right');
  const mood = asking && !sent ? 'pregunta' : s.status === 'waiting' ? 'pregunta' : s.status === 'done' ? 'listo' : s.status === 'idle' ? 'listo' : 'trabaja';
  kittenLaptop(ctx, lerp(rx + rw - 44, rx + rw - 32, up), top + lerp(92, 26, up), lerp(34, 26, up), still ? 0 : t, ag.c, mood, 1);
  if (k > 0.9) heads.push({ key: 'sd:head', x: rx + 10 - b.x, y: top + 8 - b.y, w: rw - 20, h: 32 });
  if (asking > 0.01) { ctx.save(); ctx.globalAlpha *= asking; askView(ctx, b, t, d, s, ag, G); ctx.restore(); if (asking > 0.99) return; }
  ctx.save(); ctx.globalAlpha *= 1 - asking;
  compact(ctx, b, t, d, s, ag, G, D, perm, permH0, fy);
  const work = s.status === 'working';
  if (k > 0.2) {
    const row = (i, fn) => { const q = easeOut((k - 0.24 - i * 0.06) / 0.34); if (q <= 0.01) return; ctx.save(); ctx.globalAlpha *= q; ctx.translate(0, 12 * (1 - q)); fn(q); ctx.restore(); };
    row(0, () => { // qué le pediste y cuánto lleva
      const clock = elapsedText(s), cw = clock ? widthOf(ctx, clock, 12, 500) + 16 : 0, task = s.task || (s.status === 'idle' ? 'Sesión abierta, esperando tarea' : 'Aún no hace nada');
      slideText(ctx, `sd:${s.id}`, task, rx + 18, top + 53, rw - 36 - cw - 4, 13.5, 600, '#ffffff', t, still);
      if (clock) { ctx.save(); ctx.globalAlpha *= smooth((e - 0.72) / 0.28); num(ctx, clock, rx + rw - 18, top + 53, 12, 500, C.text2, 'right'); ctx.restore(); }
    });
    row(1, () => stages(ctx, t, s, ag, rx, rw, top + 84, still, work));
    const { diffs, events, tabs } = partsOf(s, p), q = lookOf(s.id), nowTab = q.now || (diffs.length ? 'diff' : 'act'), ty = top + 122, segW = tabs.length > 2 ? 270 : 196, one = segW / tabs.length, tx = live ? tab.x : tabs.findIndex(([key]) => key === nowTab);
    const file = diffs.find((f) => (f.path || f.file) === q.file) || diffs[0];
    row(2, () => {
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; rrect(ctx, rx + 14, ty, segW, 28, 14); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; rrect(ctx, rx + 16 + one * tx, ty + 2, one - 4, 24, 12); ctx.fill();
      tabs.forEach(([key, label], i) => {
        const on = clamp(1 - Math.abs(tx - i), 0, 1), empty = (key === 'diff' && !diffs.length) || (key === 'act' && !events.length), n = key === 'diff' ? (diffs.length > 1 ? diffs.length : 0) : key === 'act' && events.length > 5 ? events.length : 0;
        const c = n ? String(n) : '', lw = widthOf(ctx, label, 12, 600), nw = c ? (widthOf(ctx, c, 11, 600) + 5) * (key === 'act' ? smooth(on) : 1) : 0, x = rx + 14 + one * (i + 0.5) - (lw + nw) / 2;
        text(ctx, label, x, ty + 14.5, 12, 600, `rgba(255,255,255,${empty ? 0.25 : 0.55 + 0.45 * Math.max(on, over(d, `sd:tab:${key}`) * 0.6)})`, 'left');
        if (c && nw > 4) text(ctx, c, x + lw + 5, ty + 14.5, 11, 600, `rgba(255,255,255,${0.42 * (key === 'act' ? smooth((on - 0.5) * 2) : 1)})`, 'left');
        if (!empty && live && k > 0.6) hot(`sd:tab:${key}`, rx + 14 + one * i, ty, one, 28);
      });
      const right = rx + rw - 18, left = rx + 14 + segW + 12;
      if (nowTab === 'act' && (s.tests || s.build || !file)) results(ctx, s, right, left, ty + 14.5);
      else if (nowTab !== 'perm' && file) {
        let x = right;
        for (const [v, sign, color] of [[file.removed, '−', '#FF9C94'], [file.added, '+', '#7FE3A5']]) if (Number(v) > 0) { const str = `${sign}${v}`; text(ctx, str, x, ty + 14.5, 12, 600, color, 'right'); x -= widthOf(ctx, str, 12, 600) + 6; }
        if (x - left > 60) text(ctx, fit(ctx, file.file || file.path || '', x - 6 - left, 11.5, 500, MONO), x - 4, ty + 14.5, 11.5, 500, C.text2, 'right', MONO);
      }
    });
    const fk = clamp(chips.x, 0, 1);
    if (fk > 0.01 && diffs.length > 1) row(2, () => files(ctx, d, diffs, file, rx + 14, ty + 35, rw - 28, fk, hot, live && k > 0.6));
    const extra = perm && p?.canAlways ? 40 : 0, cy = ty + 36 + 30 * fk, ch = fy - 8 - extra - cy;
    if (ch > 20) row(3, () => {
      ctx.fillStyle = '#0D0D0F'; rrect(ctx, rx + 14, cy, rw - 28, ch, 14); ctx.fill();
      ctx.save(); rrect(ctx, rx + 14, cy, rw - 28, ch, 14); ctx.clip();
      const box = { x: rx + 14, y: cy, w: rw - 28, h: ch };
      tabs.forEach(([key], i) => {
        const a = smooth(1 - Math.abs(tx - i) * 1.5);
        if (a <= 0.01) return;
        ctx.save(); ctx.globalAlpha *= a; ctx.translate((i - tx) * 30, 0);
        const y = live && key === nowTab ? body.y : 0;
        ctx.font = `500 12px ${FONT}`;
        const tall = key === 'perm' ? code(ctx, [...(p?.description ? wrap(ctx, p.description, box.w - 30).map((line) => ({ kind: 'note', s: line })) : []), ...rows.map((r) => ({ kind: r.kind, s: r.t }))], box, y, k, true) : key === 'diff' ? code(ctx, diffRows(ctx, file, box.w), box, y, k) : activity(ctx, t, s, events, ag, box, y, still);
        ctx.restore();
        if (live && key === nowTab) { body.max = tall - ch > 8 ? tall - ch : 0; if (body.fresh) { body.fresh = false; body.y = body.target = key === 'act' && work ? body.max : 0; } else if (key === 'act' && work && body.last === ch && body.was < body.max && body.target >= body.was - 4) body.target = body.max; body.was = body.max; body.last = ch; }
      });
      ctx.restore();
      if (live && body.max > 0) { const th = Math.max(18, (ch * ch) / (ch + body.max)); ctx.fillStyle = 'rgba(255,255,255,0.28)'; rrect(ctx, rx + rw - 20, cy + 5 + (ch - 10 - th) * (body.y / body.max), 3, th, 1.5); ctx.fill(); }
    });
    if (perm && k > 0.5) { // el permiso, con todas sus respuestas
      ctx.save(); ctx.globalAlpha *= (k - 0.5) * 2;
      if (extra) pill(ctx, d, rects, b, 'sd:always', `Siempre: ${fit(ctx, p.alwaysLabel, rw - 120, 12.5, 600)}`, rx + 14, fy - 39, rw - 28, 32, { enabled: p.cut ? 0 : 1 });
      const bw = (rw - 28 - 132 - 16) / 2;
      pill(ctx, d, rects, b, 'sd:terminal', 'En la terminal', rx + 14, fy + 1, 132, 32, { icon: ICONS.terminal, white: p.cut });
      pill(ctx, d, rects, b, 'sd:deny', 'Denegar', rx + 154, fy + 1, bw, 32, {});
      pill(ctx, d, rects, b, 'sd:allow', 'Permitir', rx + 162 + bw, fy + 1, bw, 32, { white: !p.cut, enabled: p.cut ? 0 : 1 });
      ctx.restore();
    }
  }
  // pie: lo que hace ahora y el botón de siempre
  const pk = perm ? clamp(1 - k * 2, 0, 1) : 1;
  if (!perm) {
    ctx.save(); ctx.globalAlpha *= pk;
    ctx.fillStyle = '#1B1B1E'; rrect(ctx, rx + 14, fy, rw - 28, 34, 17); ctx.fill();
    if (k < 0.5) { ctx.save(); ctx.globalAlpha *= 1 - k * 2; text(ctx, fit(ctx, live ? D.note : '', rw - 158, 12.5, 450), rx + 30, fy + 17.5, 12.5, 450, C.text3, 'left'); ctx.restore(); } else {
      ctx.save(); ctx.globalAlpha *= (k - 0.5) * 2;
      const kind = work ? 'run' : s.status === 'waiting' ? 'wait' : s.status === 'error' ? 'err' : 'ok', now = nowText(s, p), nw = rw - 28 - 34 - 122;
      if (kind === 'run') spin(ctx, rx + 34, fy + 17, 5.5, t, rgbs(ag.c), still, 1.7); else stateDot(ctx, kind, rx + 34, fy + 17, 7, t, rgbs(ag.c), still);
      if (work && widthOf(ctx, now, 12.5, 500) <= nw) shimmer(ctx, now, rx + 48, fy + 17.5, 12.5, 500, t, 0.55, still);
      else slideText(ctx, `sd:now:${s.id}`, now, rx + 48, fy + 17.5, nw, 12.5, 500, kind === 'err' ? '#FF8A80' : kind === 'wait' ? '#F7C04A' : '#D6D6DA', t, still);
      ctx.restore();
    }
    const label = p?.kind === 'plan' && k > 0.5 ? 'Ver el plan' : k > 0.5 ? 'Ver menos' : 'Ver detalles';
    pill(ctx, d, rects, b, p?.kind === 'plan' || k <= 0.5 ? 'sd:more' : 'sd:less', label, rx + rw - 118, fy + 4, 100, 26, { white: true, size: 12 });
    ctx.restore();
  }
  ctx.restore();
}

/** La tarjeta corta de siempre: los tres últimos pasos, o el permiso entero. */
function compact(ctx, b, t, d, s, ag, G, D, perm, permH, fy) {
  const { rrect, text, fit, wrap, FONT } = M.H, C = M.C, { k, rx, rw, top, bh, still } = G, a = clamp(1 - k * 4.4, 0, 1);
  if (a <= 0.01) return;
  const steps = D?.steps || [], permTop = top + bh - 57 - permH, room = perm ? Math.max(0, Math.floor((permTop - (top + 58) + 15) / 26)) : 3;
  ctx.save(); ctx.globalAlpha *= a;
  if (!steps.length && !perm) {
    ctx.font = `500 13px ${FONT}`;
    const ls = wrap(ctx, D?.empty || 'Aún no hace nada', rw - 104);
    ls.slice(0, 4).forEach((l, i) => text(ctx, i === 3 && ls.length > 4 ? fit(ctx, `${l}…`, rw - 104, 13, 500) : l, rx + 22, top + 58 + i * 19, 13, 500, C.text2, 'left'));
  }
  (room ? steps.slice(-Math.min(3, room)) : []).forEach(([kind, label], i, arr) => {
    const y = top + 58 + i * 26, x = rx + 22, lab = fit(ctx, label, rw - 108, 13, 500);
    stateDot(ctx, kind, x, y, 8, t, rgbs(ag.c), still);
    if (i < arr.length - 1) { ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(x - 0.5, y + 10, 1, 8); }
    if (kind === 'run') shimmer(ctx, lab, x + 16, y + 0.5, 13, 500, t, 0.5, still); else text(ctx, lab, x + 16, y + 0.5, 13, 500, kind === 'wait' ? '#F7C04A' : kind === 'err' ? '#FF8A80' : C.text, 'left');
  });
  if (perm) {
    const x = rx + 14, w = rw - 28, max = Math.max(0, perm.rows.length * LINE + 15 - permH), y = perm.scroll || 0, bw = (w - 8) / 2;
    perm.onMax?.(max);
    ctx.fillStyle = C.fill2; rrect(ctx, x, permTop, w, permH, 12); ctx.fill();
    ctx.save(); rrect(ctx, x, permTop, w, permH, 12); ctx.clip();
    code(ctx, perm.rows.map((r) => ({ kind: r.kind, s: r.t })), { x, y: permTop, w, h: permH }, y, 1, true);
    if (y < max - 1) { const g = ctx.createLinearGradient(0, permTop + permH - 22, 0, permTop + permH); g.addColorStop(0, 'rgba(28,28,30,0)'); g.addColorStop(1, 'rgba(28,28,30,0.96)'); ctx.fillStyle = g; ctx.fillRect(x, permTop + permH - 22, w, 22); }
    ctx.restore();
    if (max > 0) { const th = Math.max(16, (permH * permH) / (permH + max)); ctx.fillStyle = 'rgba(255,255,255,0.32)'; rrect(ctx, x + w - 6, permTop + 4 + (permH - 8 - th) * (y / max), 3, th, 1.5); ctx.fill(); }
    const out = k < 0.02 ? rects : [];
    pill(ctx, d, out, b, 'sd:deny', 'Denegar', x, fy, bw, 32, { size: 13 });
    pill(ctx, d, out, b, perm.cut ? 'sd:terminal' : 'sd:allow', perm.cut ? 'Ver en la terminal' : 'Permitir', x + 8 + bw, fy, bw, 32, { size: 13, white: true });
    // el detalle también se abre con un permiso pendiente: tocando la tarjeta
    if (k < 0.02) out.push({ key: 'sd:more', x: rx - b.x, y: top - b.y, w: rw, h: permTop - top });
  }
  ctx.restore();
}

function nowText(s, p) {
  if (s.status === 'waiting') return p?.kind === 'plan' ? 'Tiene un plan listo' : 'Espera tu respuesta';
  if (s.status === 'working') return s.tool ? `${s.tool.verb || 'Trabajando'} ${s.tool.target || ''}`.trim() : 'Pensando…';
  if (s.status === 'error') return s.error?.text || s.errors?.[0] || 'Revisa la terminal';
  if (s.status === 'done') return String(s.summary || 'Turno completado').replace(/\s+/g, ' ');
  return 'Esperando una nueva tarea';
}

function stages(ctx, t, s, ag, rx, rw, y, still, work) {
  const { rrect, text, stroke, check } = M.H, C = M.C, x0 = rx + 40, x1 = rx + rw - 40, at = STEPS.findIndex(([key]) => key === s.step);
  STEPS.forEach(([key, label], i) => {
    const x = lerp(x0, x1, i / 3), done = key === 'done' ? s.step === 'done' : Boolean(s.steps?.[key]), current = work && i === at, bad = key === 'test' && (s.tests === 'failed' || s.build === 'failed');
    if (i < 3) {
      const xa = x + 16, xb = lerp(x0, x1, (i + 1) / 3) - 16;
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; rrect(ctx, xa, y - 1, xb - xa, 2, 1); ctx.fill();
      if (i < at) { ctx.fillStyle = rgbs(ag.c, 0.75); rrect(ctx, xa, y - 1, xb - xa, 2, 1); ctx.fill(); } else if (current && !still) { // la luz va hacia lo que sigue
        const gx = lerp(xa, xb, (t * 0.7) % 1), g = ctx.createLinearGradient(gx - 22, 0, gx + 22, 0);
        g.addColorStop(0, rgbs(ag.c, 0)); g.addColorStop(0.5, rgbs(ag.c, 0.9)); g.addColorStop(1, rgbs(ag.c, 0));
        ctx.save(); rrect(ctx, xa, y - 1, xb - xa, 2, 1); ctx.clip(); ctx.fillStyle = g; ctx.fillRect(xa, y - 1, xb - xa, 2); ctx.restore();
      }
    }
    if (bad && !current) stateDot(ctx, 'err', x, y, 11, t);
    else {
      ctx.fillStyle = current ? rgbs(ag.c, 0.24) : done ? rgbs(ag.c, 0.2) : 'rgba(255,255,255,0.07)'; ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
      if (current) { stroke(ctx, 1.8, rgbs(ag.c)); const a = still ? -1.6 : t * 3.4; ctx.beginPath(); ctx.arc(x, y, 11, a, a + 4); ctx.stroke(); ctx.fillStyle = rgbs(ag.c); ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); } else if (done) check(ctx, x, y, 10, rgbs(ag.c), 1, 1.7);
      else { ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill(); }
    }
    text(ctx, label, x, y + 21, 11, current ? 600 : 500, bad && !current ? '#FF8A80' : current ? C.text : C.text2, 'center');
  });
}

/** Cómo quedó: archivos, pruebas y compilación. */
function results(ctx, s, right, left, y) {
  const { text } = M.H, C = M.C, parts = [];
  if (s.fileCount) parts.push([`${s.fileCount} ${s.fileCount === 1 ? 'archivo' : 'archivos'}`, C.text2]);
  if (s.tests) parts.push(['Pruebas', s.tests === 'passed' ? C.green : '#FF8A80', s.tests === 'passed']);
  if (s.build) parts.push(['Build', s.build === 'passed' ? C.green : '#FF8A80', s.build === 'passed']);
  let x = right;
  for (const [label, color, ok] of parts.reverse()) {
    const w = widthOf(ctx, label, 11.5, 500) + (ok == null ? 0 : 14);
    if (x - w < left) break;
    text(ctx, label, x, y, 11.5, 500, color, 'right');
    if (ok != null) (ok ? ICONS.hecho : ICONS.cerrar)(ctx, x - w + 5, y - 0.5, color);
    x -= w + 10;
  }
}

function files(ctx, d, diffs, file, x, y, w, k, hot, live) {
  const { rrect, text, FONT } = M.H, C = M.C, gap = 6, names = diffs.map((f) => f.file || f.path || ''), sizes = names.map((n) => widthOf(ctx, n, 11, 500) + 20), total = sizes.reduce((a, q) => a + q + gap, -gap);
  // la fila se corre para que el archivo elegido se vea entero
  const at = diffs.indexOf(file), from = sizes.slice(0, at).reduce((a, q) => a + q + gap, 0), off = clamp(from - (w - sizes[at]) / 2, 0, Math.max(0, total - w));
  ctx.save(); ctx.globalAlpha *= smooth(k); ctx.beginPath(); ctx.rect(x, y - 2, w, 28); ctx.clip();
  let cx = x - off;
  diffs.forEach((f, i) => {
    const key = `sd:file:${i}`, on = i === at, x1 = Math.max(cx, x), x2 = Math.min(cx + sizes[i], x + w);
    if (x2 - x1 > 4) {
      ctx.fillStyle = `rgba(255,255,255,${on ? 0.16 : 0.05 + 0.07 * over(d, key)})`; rrect(ctx, cx, y, sizes[i], 22, 11); ctx.fill();
      text(ctx, names[i], cx + 10, y + 11.5, 11, 500, on ? C.text : C.text2, 'left', FONT);
      if (live) hot(key, x1, y, x2 - x1, 22, { file: f.path || f.file });
    }
    cx += sizes[i] + gap;
  });
  ctx.restore();
}

let cut = { key: '', rows: [] };
/** Las líneas del cambio; las largas siguen en el renglón de abajo. */
function diffRows(ctx, file, w) {
  if (!file) return [];
  const lines = Array.isArray(file.lines) ? file.lines : [], key = `${file.path || file.file}|${file.added}|${file.removed}|${lines.length}|${lines[0]?.text}|${lines.at(-1)?.text}|${lines[0]?.n || lines.at(-1)?.n}|${w}`;
  if (cut.key === key) return cut.rows;
  ctx.font = `500 12px ${M.H.MONO}`;
  const n = Math.max(12, Math.floor((w - (lines.some((line) => line?.n) ? 60 : 40)) / ctx.measureText('0').width)), rows = [];
  for (const line of lines) {
    const kind = line?.kind === 'add' || line?.kind === 'del' ? line.kind : 'ctx', s = String(line?.text ?? '').replace(/\t/g, '  ');
    for (let i = 0; i === 0 || i < s.length; i += n) rows.push({ kind, s: s.slice(i, i + n), n: i ? null : line?.n, sign: i ? '' : kind === 'add' ? '+' : kind === 'del' ? '−' : '' });
  }
  if (Number(file.hidden) > 0) rows.push({ kind: 'more', s: file.hidden === 1 ? 'Hay 1 cambio más que no cabe aquí' : `Hay ${file.hidden} cambios más que no caben aquí` });
  cut = { key, rows };
  return rows;
}

const INK = { note: 'rgba(255,255,255,0.6)', add: '#C9F5D9', del: '#FFC9C4', ctx: 'rgba(255,255,255,0.62)', more: '#F7C04A', file: '#fff', cmd: 'rgba(255,255,255,0.88)' };
function code(ctx, rows, box, y0, k, plain) {
  const { text, FONT, MONO } = M.H, g = rows.some((r) => r.n) ? 20 : 0; // con números de línea, el texto les hace sitio
  rows.forEach((r, i) => {
    const y = box.y + 15.5 + i * LINE - y0;
    if (y < box.y - LINE || y > box.y + box.h + LINE) return;
    const lk = clamp((k - 0.44 - Math.min(i, 8) * 0.03) / 0.22, 0, 1);
    if (lk <= 0) return;
    ctx.save(); ctx.globalAlpha *= lk; ctx.translate(10 * (1 - easeOut(lk)), 0);
    if (r.kind === 'add' || r.kind === 'del') { ctx.fillStyle = r.kind === 'add' ? 'rgba(52,210,123,0.13)' : 'rgba(255,90,79,0.13)'; ctx.fillRect(box.x, y - LINE / 2, box.w, LINE); }
    if (r.n) text(ctx, String(r.n), box.x + 26, y, 10.5, 500, M.C.text3, 'right', MONO);
    if (r.sign) text(ctx, r.sign, box.x + 14 + (g ? 22 : 0), y, 12, 600, r.kind === 'add' ? '#7FE3A5' : '#FF9C94', 'center', MONO);
    text(ctx, r.s, box.x + (plain || r.kind === 'more' ? 12 : 26 + g), y, 12, 500, INK[r.kind] || INK.cmd, 'left', r.kind === 'more' || r.kind === 'note' ? FONT : MONO);
    ctx.restore();
  });
  return rows.length * LINE + 5;
}

function agoText(at) {
  const s = Math.max(0, Math.floor((Date.now() - (at || Date.now())) / 1000));
  return s < 5 ? 'ahora' : `hace ${s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h`}`;
}

function activity(ctx, t, s, events, ag, box, y0, still) {
  const { text, fit, MONO } = M.H, C = M.C;
  if (!events.length) { text(ctx, s.status === 'idle' ? 'Esperando una nueva tarea' : 'Aún no hay pasos', box.x + box.w / 2, box.y + box.h / 2, 12.5, 500, C.text3, 'center'); return 0; }
  events.forEach((ev, i) => {
    const y = box.y + 18 + i * ACT - y0, x = box.x + 18;
    if (y < box.y - ACT || y > box.y + box.h + ACT) return;
    const kind = ev.status === 'error' ? 'err' : ev.status === 'waiting' ? 'wait' : ev.status === 'running' ? 'run' : 'ok';
    stateDot(ctx, kind, x, y, 7.5, t, rgbs(ag.c), still);
    let right = box.x + box.w - 14;
    if (Number(ev.added) > 0 || Number(ev.removed) > 0) {
      for (const [v, sign, color] of [[ev.removed, '−', '#FF9C94'], [ev.added, '+', '#7FE3A5']]) if (Number(v) > 0) { text(ctx, `${sign}${v}`, right, y + 0.5, 11, 600, color, 'right'); right -= widthOf(ctx, `${sign}${v}`, 11, 600) + 5; }
    } else { const a = agoText(ev.at); text(ctx, a, right, y + 0.5, 11, 500, C.text3, 'right'); right -= widthOf(ctx, a, 11, 500) + 6; }
    const verb = ev.verb || 'Acción', vw = widthOf(ctx, verb, 12.5, 600);
    text(ctx, verb, x + 16, y + 0.5, 12.5, 600, kind === 'err' ? '#FF8A80' : C.text, 'left');
    text(ctx, fit(ctx, ev.error || ev.target || '', right - x - 27 - vw, 11.5, 500, MONO), x + 23 + vw, y + 0.5, 11.5, 500, C.text2, 'left', MONO);
  });
  return events.length * ACT + 12;
}

// ---------- Una pregunta de la IA, en la misma tarjeta ----------
function askView(ctx, b, t, d, s, ag, G) {
  const { rrect, text, fit, wrap, check, burst, easeSpring, FONT } = M.H, C = M.C, { rx, rw, top, bh, still } = G, fy = top + bh - 46, D = ask.decision, q = D.questions[ask.index];
  if (!q) return;
  const gone = sent ? easeOut((t - sent.at) / 0.4) : 0, p = still ? 9 : t - Math.max(ask.at, swapAt || 0), x = rx + 14, w = rw - 28, last = ask.index === D.questions.length - 1, live = !sent && open;
  if (gone < 0.99) {
    ctx.save(); ctx.globalAlpha *= 1 - gone; ctx.translate(0, -12 * gone);
    const step = D.questions.length > 1 ? `${ask.index + 1}/${D.questions.length}` : '', sw = step ? widthOf(ctx, step, 11, 600) + 22 : 0;
    ctx.font = `600 14px ${FONT}`;
    const words = wrap(ctx, q.question, rw - 36 - sw), qh = (words.length - 1) * 19, y0 = top + 74 + qh, room = fy - 8 - y0;
    if (step) { ctx.fillStyle = rgbs(ag.c, 0.2); rrect(ctx, rx + 18, top + 47, sw - 8, 18, 9); ctx.fill(); text(ctx, step, rx + 18 + (sw - 8) / 2, top + 56.5, 11, 600, rgbs(ag.c), 'center'); }
    words.forEach((line, i) => text(ctx, line, rx + 18 + (i ? 0 : sw), top + 56 + i * 19, 14, 600, C.text, 'left'));
    ctx.save(); ctx.beginPath(); ctx.rect(rx, y0, rw, room + 2); ctx.clip();
    let y = y0 + 2 - body.y;
    const see = (yy, h) => Math.min(yy + h, fy - 8) - Math.max(yy, y0) > 8;
    const touch = (key, yy, h) => { if (live && see(yy, h)) G.hot(key, x, Math.max(yy, y0), w, Math.min(yy + h, fy - 8) - Math.max(yy, y0)); };
    q.options.forEach((o, i) => {
      ctx.font = `450 11.5px ${FONT}`;
      const desc = o.description ? wrap(ctx, o.description, w - 60) : [], h = desc.length ? 36 + desc.length * 14 : 38, k = still ? 1 : easeSpring(clamp((p - 0.05 - i * 0.05) / 0.45, 0, 1)), on = clamp(ask.marks.get(`${ask.index}:${i}`)?.x || 0, 0, 1), key = `sd:opt:${i}`, yy = y;
      ctx.save(); ctx.globalAlpha *= clamp(k, 0, 1); ctx.translate(0, 14 * (1 - k));
      pressed(ctx, d, key, x, yy, w, h, () => {
        ctx.fillStyle = `rgba(255,255,255,${0.055 + 0.05 * over(d, key) + 0.05 * on})`; rrect(ctx, x, yy, w, h, 16); ctx.fill();
        if (on > 0.01) { ctx.save(); ctx.globalAlpha *= on; ctx.lineWidth = 1.2; ctx.strokeStyle = rgbs(ag.c, 0.8); rrect(ctx, x + 0.6, yy + 0.6, w - 1.2, h - 1.2, 15.5); ctx.stroke(); ctx.restore(); }
        text(ctx, fit(ctx, o.label, w - 60, 13, 600), x + 16, desc.length ? yy + 17.5 : yy + h / 2 + 0.5, 13, 600, C.text, 'left');
        desc.forEach((line, j) => text(ctx, line, x + 16, yy + 34.5 + j * 14, 11.5, 450, C.text2, 'left'));
        const cx = x + w - 22, cy = yy + h / 2, box = q.multiSelect;
        ctx.lineWidth = 1.5; ctx.strokeStyle = `rgba(255,255,255,${0.28 * (1 - on)})`;
        if (box) { rrect(ctx, cx - 8, cy - 8, 16, 16, 5); ctx.stroke(); } else { ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.stroke(); }
        if (on > 0.01) { ctx.save(); ctx.translate(cx, cy); const z = 0.5 + 0.5 * on; ctx.scale(z, z); ctx.globalAlpha *= on; check(ctx, 0, 0, 9, rgbs(ag.c), on, 1.8); ctx.restore(); }
      });
      touch(key, yy, h);
      ctx.restore();
      y += h + 8;
    });
    { // tu propia respuesta
      const k = still ? 1 : easeOut((p - 0.15) / 0.35), key = 'sd:other', writing = ask.openOther[q.question] === true, input = writing ? $(OTHER_ID) : null;
      ctx.save(); ctx.globalAlpha *= k;
      ctx.fillStyle = `rgba(255,255,255,${0.035 + 0.05 * Math.max(over(d, key), writing ? 1 : 0)})`; rrect(ctx, x, y, w, 38, 16); ctx.fill();
      if (writing) { ctx.lineWidth = 1.2; ctx.strokeStyle = rgbs(ag.c, 0.6); rrect(ctx, x + 0.6, y + 0.6, w - 1.2, 36.8, 15.5); ctx.stroke(); }
      ctx.save(); ctx.translate(x + 21, y + 19); ctx.scale(0.72 / 0.8, 0.72 / 0.8); ICONS.lapiz(ctx, 0, 0, C.text2); ctx.restore();
      if (!input || !input.value) text(ctx, writing ? (q.multiSelect ? 'Añade otra respuesta' : 'Escribe tu respuesta') : 'Escribir otra respuesta', x + 36, y + 19.5, 12.5, 500, writing ? C.text3 : C.text2, 'left');
      if (input) {
        if (live) drawLineField(ctx, input, t, { x: x + 36, w: w - 56, cy: y + 19.5, size: 12.5, font: FONT, still, focused: document.activeElement === input, color: rgbs(ag.c), select: rgbs(ag.c, 0.34) });
        if (see(y, 38) && y + 38 <= fy) otherBox = { x: x + 34 - b.x, y: y + 4 - b.y, w: w - 50, h: 30 };
      } else touch(key, y, 38);
      ctx.restore();
      y += 38;
    }
    ctx.restore();
    if (live) {
      body.max = Math.max(0, y + body.y - y0 - room);
      if (body.max > 1) { const th = Math.max(18, (room * room) / (room + body.max)); ctx.fillStyle = 'rgba(255,255,255,0.28)'; rrect(ctx, rx + rw - 8, y0 + (room - th) * (body.y / body.max), 3, th, 1.5); ctx.fill(); }
    }
    const out = live ? rects : [];
    pill(ctx, d, out, b, 'sd:terminal', 'En la terminal', x, fy + 1, 132, 32, { icon: ICONS.terminal });
    pill(ctx, d, out, b, 'sd:reply', last ? 'Responder' : 'Siguiente', rx + 154, fy + 1, rw - 168, 32, { white: true, enabled: ask.ready ?? 0 });
    ctx.restore();
  }
  ask.ready = clamp((ask.ready ?? 0) + (answerOf(q) ? 1 : -1) * (still ? 1 : 0.12), 0, 1);
  if (sent) {
    const q0 = still ? 9 : t - sent.at, cx = rx + rw / 2, cy = top + bh / 2 - 12, z = easeSpring(clamp((q0 - 0.12) / 0.55, 0, 1));
    ctx.save(); ctx.globalAlpha *= clamp(z, 0, 1); ctx.translate(cx, cy - 16); ctx.scale(z, z);
    ctx.fillStyle = 'rgba(52,210,123,0.18)'; ctx.beginPath(); ctx.arc(0, 0, 25, 0, Math.PI * 2); ctx.fill();
    check(ctx, 0, 0, 22, C.green, clamp((q0 - 0.2) / 0.35, 0, 1), 3); ctx.restore();
    if (!still) burst(ctx, cx, cy - 16, 40, clamp((q0 - 0.15) / 0.7, 0, 1), rgbs(ag.c));
    ctx.save(); ctx.globalAlpha *= easeOut((q0 - 0.25) / 0.4);
    text(ctx, 'Respuesta enviada', cx, cy + 32, 14, 600, C.text, 'center');
    text(ctx, fit(ctx, `${V.ss.items.get(s.id)?.ag || ag.name} sigue con «${sent.text}»`, rw - 50, 12, 450), cx, cy + 52, 12, 450, C.text2, 'center');
    ctx.restore();
  }
}
