// =============================================================================
//  modules/michi-agenda.js — La lista del día en la Agenda dibujada
//
//  Aquí mismo, sin ir a la vista completa:
//   · «+» abre un renglón para escribir una tarea del día elegido. Si pones «a las 5»
//     o «17:30», esa es su hora; con «!» al final queda urgente;
//   · el círculo de cada tarea la marca como hecha (y la baja al final);
//   · la rueda baja por la lista cuando no cabe.
//  Tocar una tarea abre su editor; tocar un evento, la vista completa.
// =============================================================================

import { state } from './state.js';
import { addAgendaTask, editAgendaTask, toggleAgendaTask } from './agenda.js';
import { drawLineField } from './campo-dibujado.js';
import { askRepaint } from './michi-fotos.js';
import { createGrid, pull } from './michi-rejilla.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const EX = 18 + 232 + 14, TOP = 66, HEAD = 34, STEP = 56, ROW = 48;
const COLORS = ['#8C7BFF', '#FF9A3C', '#34D27B', '#5B8CFF', '#FF5E8A'];
const grid = createGrid({ cols: 1, step: STEP, visible: 3 });
const checks = new Map(); // tarea → { x, v }: cuánto está marcada
const quick = { open: false, k: { x: 0, v: 0 }, error: '', saving: false, bound: false };
let day = '', items = [], moving = false;

/** «Llamar a mamá a las 5 pm!» → { text: 'Llamar a mamá', dueTime: '17:00', priority: 'urgent' } */
export function readQuickTask(input) {
  let text = String(input || '').replace(/\s+/g, ' ').trim();
  const urgent = /!+$/.test(text);
  text = text.replace(/\s*!+$/, '');
  const clock = /(?:^|\s)(?:a las? (\d{1,2})(?::(\d{2})| y (media|cuarto))?|(\d{1,2}):(\d{2}))(?:\s*(a\.?\s?m\.?|p\.?\s?m\.?)(?![a-zñáéíóú])| (?:de|en|por) la (mañana|tarde|noche))?(?=$|[\s,.;])/i.exec(text);
  let dueTime = null;
  if (clock) {
    const half = (clock[6] || '').replace(/[^apm]/gi, '').toLowerCase(), part = (clock[7] || '').toLowerCase();
    let h = Number(clock[1] ?? clock[4]);
    const m = clock[2] ? Number(clock[2]) : clock[3] === 'media' ? 30 : clock[3] === 'cuarto' ? 15 : Number(clock[5] || 0);
    if (part === 'noche' && h === 12) h = 0;
    else if ((half === 'pm' || part === 'tarde' || part === 'noche') && h < 12) h += 12;
    else if ((half === 'am' || part === 'mañana') && h === 12) h = 0;
    else if (!half && !part && clock[1] && h >= 1 && h <= 6) h += 12; // «a las 5», sin más, es la tarde
    if (h < 24 && m < 60) {
      dueTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      const rest = `${text.slice(0, clock.index)} ${text.slice(clock.index + clock[0].length)}`.replace(/\s+/g, ' ').trim().replace(/[\s,;]+$/, '');
      if (rest) text = rest; else dueTime = null;
    }
  }
  return { text, dueTime, priority: urgent ? 'urgent' : 'normal' };
}

const hourText = (time) => {
  const [h, m] = time.split(':').map(Number);
  return state.settings?.hour12 ? `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` : time;
};

function bind() {
  const input = $('agenda-quick');
  if (!input || quick.bound) return;
  quick.bound = true;
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeQuick(); }
    else if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); void save(); }
  });
  input.addEventListener('input', () => { quick.error = ''; askRepaint(); });
  // si sales sin haber escrito nada, el renglón se guarda solo
  input.addEventListener('blur', () => setTimeout(() => { if (quick.open && !input.value.trim() && document.activeElement !== input) closeQuick(); }, 160));
}

export function openQuick() {
  bind();
  quick.open = true;
  quick.error = '';
  grid.top();
  askRepaint();
  // el campo se coloca encima del dibujo en el cuadro siguiente
  setTimeout(() => $('agenda-quick')?.focus({ preventScroll: true }), 60);
}
export function closeQuick() {
  if (!quick.open) return;
  quick.open = false;
  const input = $('agenda-quick');
  if (input) { input.value = ''; input.blur(); }
  askRepaint();
}

async function save() {
  const input = $('agenda-quick'), draft = readQuickTask(input?.value);
  if (!draft.text || quick.saving) { if (!draft.text) closeQuick(); return; }
  quick.saving = true;
  const ok = await addAgendaTask(draft);
  quick.saving = false;
  // queda abierto para seguir anotando; Esc o un clic fuera lo cierran
  if (ok) input.value = ''; else quick.error = 'No se pudo guardar';
  askRepaint();
}

const idOf = (item, i) => item.id || `${item.kind}:${item.title}:${item.at}:${i}`;

/** Una vez por cuadro, desde agendaData. */
export function agendaList(A, d, t, dt) {
  const now = `${A.year}-${A.month}-${A.selectedDay}`;
  if (now !== day) { day = now; grid.open(); checks.clear(); closeQuick(); }
  items = A.items;
  grid.place(items.map(idOf), t, dt, { still: d.still });
  grid.scroll.max = Math.max(0, items.length * STEP - (STEP - ROW) + quick.k.x * STEP - (216 - HEAD));
  grid.scroll.target = clamp(grid.scroll.target, 0, grid.scroll.max);
  if (d.still) { quick.k.x = quick.open ? 1 : 0; quick.k.v = 0; } else pull(quick.k, quick.open ? 1 : 0, dt, 300, 0.86);
  moving = quick.k.v !== 0 || Math.abs(grid.scroll.target - grid.scroll.y) > 0.3;
  for (const item of items) {
    if (item.kind !== 'task') continue;
    let c = checks.get(item.id);
    if (!c) { c = { x: item.done ? 1 : 0, v: 0 }; checks.set(item.id, c); }
    if (d.still) c.x = item.done ? 1 : 0; else pull(c, item.done ? 1 : 0, dt, 320, 0.7);
    if (c.v !== 0) moving = true;
  }
  for (const slot of grid.slots.values()) if (slot.y.v !== 0 || t - slot.born < 0.6) moving = true;
  return (ctx, ...rest) => draw(ctx, A, d, ...rest);
}
export const agendaMoving = () => moving;
export const agendaWheel = (dy) => grid.wheel(dy);

const rowTop = (id) => HEAD + quick.k.x * STEP + (grid.slots.get(id)?.y.x || 0) * STEP - grid.scroll.y;

/** Los botones de la lista, en coordenadas de la isla. openFull: ir a la vista completa. */
export function agendaHits(b, openFull) {
  const ew = b.w - 18 - EX, bottom = b.h - 18, out = [];
  out.push({ x: EX + ew - 32, y: TOP, w: 32, h: 30, key: 'ag:add', fn: () => (quick.open ? closeQuick() : openQuick()) });
  if (quick.open) out.push({ x: EX, y: TOP + HEAD, w: ew, h: ROW, fn: () => $('agenda-quick')?.focus({ preventScroll: true }) });
  if (!items.length && !quick.open) out.push({ x: EX, y: TOP + HEAD, w: ew, h: ROW, key: 'ag:empty', hl: 'round', fn: openQuick });
  items.forEach((item, i) => {
    const id = idOf(item, i), y = TOP + rowTop(id), top = Math.max(TOP + HEAD - 4, y), end = Math.min(bottom, y + ROW);
    if (end - top < 10) return;
    if (item.kind === 'task') out.push({ x: EX, y: top, w: 42, h: end - top, key: `ag:check:${id}`, fn: () => void toggleAgendaTask(item.id) });
    out.push({ x: EX, y: top, w: ew, h: end - top, key: `ag:row:${id}`, fn: () => { if (item.kind === 'task') editAgendaTask(item.id); else openFull(); } });
  });
  return out;
}

export const agendaField = (b) => (quick.open ? [{ id: 'agenda-quick', x: EX + 40, y: TOP + HEAD + 9, w: b.w - 18 - EX - 40 - 76, h: 30, size: 13.5 }] : []);

function draw(ctx, A, d, ex, top, ew, bh, t) {
  const { rrect, text, fit, FONT, SURF } = M.H, C = M.C, hov = d.hov || {}, over = (key) => clamp(hov[key] || 0, 0, 1);
  // «+», que gira hasta ser una × mientras escribes
  const ax = ex + ew - 14, ay = top + 15, hk = over('ag:add');
  ctx.save();
  ctx.fillStyle = `rgba(255,255,255,${0.12 + 0.12 * hk})`; ctx.beginPath(); ctx.arc(ax, ay, 14, 0, Math.PI * 2); ctx.fill();
  ctx.translate(ax, ay); ctx.rotate(clamp(quick.k.x, 0, 1) * Math.PI / 4);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.moveTo(0, -5); ctx.lineTo(0, 5); ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.beginPath(); ctx.rect(ex - 2, top + HEAD - 5, ew + 4, bh - HEAD + 5); ctx.clip();
  const qk = clamp(quick.k.x, 0, 1);
  if (!items.length && qk < 0.99) {
    ctx.save(); ctx.globalAlpha *= 1 - qk;
    ctx.fillStyle = SURF; rrect(ctx, ex, top + HEAD + qk * 20, ew, ROW, 16); ctx.fill();
    text(ctx, 'Nada para este día', ex + 18, top + HEAD + 17 + qk * 20, 13.5, 600, C.text2, 'left');
    text(ctx, 'Toca para anotar una tarea', ex + 18, top + HEAD + 34 + qk * 20, 12, 450, C.text3, 'left');
    ctx.restore();
  }
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  items.forEach((item, i) => {
    const id = idOf(item, i), y = top + rowTop(id);
    if (y > top + bh || y + ROW < top + HEAD - 5) return;
    const k = d.still ? 1 : M.H.easeSpring(grid.entered(id, t)), hv = Math.max(over(`ag:row:${id}`), over(`ag:check:${id}`));
    const done = item.kind === 'task' ? clamp(checks.get(item.id)?.x ?? 0, 0, 1) : 0;
    const past = item.kind === 'event' && A.selectedIsToday && item.at >= 0 && item.at < nowMin - 30;
    ctx.save(); ctx.globalAlpha *= clamp(k * 1.3, 0, 1); ctx.translate((1 - k) * 18, 0);
    ctx.fillStyle = SURF; rrect(ctx, ex, y, ew, ROW, 16); ctx.fill();
    if (hv > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.05 * hv})`; rrect(ctx, ex, y, ew, ROW, 16); ctx.fill(); }
    let tx = ex + 28;
    if (item.kind === 'task') {
      tx = ex + 44;
      const cx = ex + 23, cy = y + ROW / 2, ck = over(`ag:check:${id}`);
      ctx.lineWidth = 1.6; ctx.strokeStyle = item.urgent && !item.done ? C.red : `rgba(255,255,255,${0.42 + 0.4 * ck})`;
      ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2); ctx.stroke();
      if (done > 0.01) {
        ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(cx, cy, 9.8 * done, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#000'; ctx.lineWidth = 1.9; ctx.lineCap = ctx.lineJoin = 'round'; ctx.globalAlpha *= clamp(done * 1.6 - 0.6, 0, 1);
        ctx.beginPath(); ctx.moveTo(cx - 3.8, cy + 0.2); ctx.lineTo(cx - 1, cy + 3); ctx.lineTo(cx + 4, cy - 3); ctx.stroke();
        ctx.globalAlpha = clamp(k * 1.3, 0, 1);
      }
    } else { ctx.fillStyle = item.color || COLORS[i % COLORS.length]; rrect(ctx, ex + 12, y + 10, 4, 28, 2); ctx.fill(); }
    const title = fit(ctx, item.title, ew - (tx - ex) - 16, 13.5, 600), dim = Math.max(done, past ? 1 : 0);
    text(ctx, title, tx, y + 17, 13.5, 600, `rgba(255,255,255,${1 - 0.5 * dim})`, 'left');
    if (done > 0.02) { ctx.font = `600 13.5px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(tx, y + 17, ctx.measureText(title).width * done, 1.2); }
    const sub = item.kind === 'event' ? item.time : [item.done ? 'Hecha' : item.urgent ? 'Urgente' : 'Tarea', item.time && hourText(item.time)].filter(Boolean).join(' · ');
    text(ctx, fit(ctx, sub, ew - (tx - ex) - 16, 12, 450), tx, y + 34, 12, 450, C.text3, 'left');
    ctx.restore();
  });
  // la línea de «ahora», entre lo que ya pasó y lo que sigue
  if (A.selectedIsToday && qk < 0.5) {
    const next = items.findIndex((item) => item.at >= nowMin);
    if (next > 0 && items[next].at < 1440) { const y = top + rowTop(idOf(items[next], next)) - 4; ctx.fillStyle = C.orange; ctx.beginPath(); ctx.arc(ex + 3, y, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(ex + 3, y - 0.75, ew - 3, 1.5); }
  }
  // el renglón para anotar
  if (qk > 0.01) {
    const y = top + HEAD - (1 - qk) * 16, input = $('agenda-quick'), draft = readQuickTask(input?.value);
    ctx.save(); ctx.globalAlpha *= qk;
    ctx.fillStyle = '#232326'; rrect(ctx, ex, y, ew, ROW, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(255,154,60,0.55)'; ctx.lineWidth = 1.2; rrect(ctx, ex + 0.6, y + 0.6, ew - 1.2, ROW - 1.2, 15.4); ctx.stroke();
    ctx.strokeStyle = draft.priority === 'urgent' ? C.red : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.6; ctx.setLineDash([3, 2.6]); ctx.beginPath(); ctx.arc(ex + 23, y + ROW / 2, 9, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    const w = ew - 40 - 76, cy = y + ROW / 2 + 0.5;
    if (input && !input.value) text(ctx, fit(ctx, 'Comprar pan a las 5', w, 13.5, 450), ex + 42, cy, 13.5, 450, C.text3, 'left');
    if (input) drawLineField(ctx, input, t, { x: ex + 42, w: w - 4, cy, size: 13.5, font: FONT, still: d.still, focused: document.activeElement === input, color: '#FF9A3C', select: 'rgba(255,154,60,0.34)' });
    const hint = quick.error || (draft.dueTime ? hourText(draft.dueTime) : input?.value ? 'Intro' : '');
    if (hint) {
      ctx.font = `600 11.5px ${FONT}`;
      const hw = ctx.measureText(hint).width + 16, hx = ex + ew - 12 - hw;
      ctx.fillStyle = quick.error ? 'rgba(255,90,79,0.22)' : draft.dueTime ? 'rgba(255,154,60,0.2)' : 'rgba(255,255,255,0.1)'; rrect(ctx, hx, cy - 11, hw, 22, 11); ctx.fill();
      text(ctx, hint, hx + hw / 2, cy + 0.5, 11.5, 600, quick.error ? '#FF8A80' : draft.dueTime ? '#FFB36B' : C.text2, 'center');
    }
    ctx.restore();
  }
  ctx.restore();
  // barra fina: dónde vas en la lista
  if (grid.scroll.max > 1) { const h = bh - HEAD, bar = Math.max(24, h * h / (h + grid.scroll.max)); ctx.fillStyle = 'rgba(255,255,255,0.24)'; rrect(ctx, ex + ew + 5, top + HEAD + (h - bar) * (grid.scroll.y / grid.scroll.max), 2.5, bar, 1.25); ctx.fill(); }
}
