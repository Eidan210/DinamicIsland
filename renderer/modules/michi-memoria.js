// =============================================================================
//  renderer/modules/michi-memoria.js — «Memoria actualizada» en el panel compacto
// -----------------------------------------------------------------------------
//  La IA de tu equipo decide qué recordar después de responder. Cuando guarda,
//  cambia u olvida algo, la fila de ideas del chat (Resumir, Explicar…) deja su
//  sitio unos segundos a una línea que lo cuenta, con «Deshacer» y «Ver todo».
//  El dibujo está en vendor/michi-isla.js (panelIA); aquí, cuándo sale.
//  La conversación completa lo enseña debajo de tu mensaje (plus-learned.js).
// =============================================================================

import { learnedSummary } from './plus-learned.js';
import { askRepaint } from './michi-fotos.js';

const STAY = 8; // segundos a la vista; con el ratón encima, espera
const UNDONE_STAY = 1.8;

let row = null; // { key, id, title, text, undo, until, undone }
let seen = new Set();
let timer = null;

const later = (seconds) => {
  clearTimeout(timer);
  timer = setTimeout(askRepaint, Math.max(0, seconds) * 1000 + 30);
};

/** El último cambio de memoria de la conversación que aún no se ha enseñado. */
function newest(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const learned = messages[i].role === 'user' && !messages[i].quick ? messages[i].learned : null;
    if (!learned) continue;
    const key = `${messages[i].id}:${learned.undo || ''}`;
    return seen.has(key) ? null : { key, learned };
  }
  return null;
}

/** Lo que toca dibujar en este cuadro: { title, text, undo, undone } o null. */
export function memoryRow(messages, now, { busy = false, hovered = false } = {}) {
  const fresh = busy ? null : newest(messages || []);
  if (fresh && fresh.key !== row?.key) {
    const { title, detail } = learnedSummary(fresh.learned);
    seen.add(fresh.key);
    if (seen.size > 40) seen = new Set([...seen].slice(-20));
    if (detail) { row = { key: fresh.key, id: fresh.key.split(':')[0], title, text: title === 'Michi lo olvidó' ? detail.replace(/^Olvidó: /, '') : detail, undo: fresh.learned.undo || '', until: now + STAY, undone: false }; later(STAY); }
  }
  if (!row) return null;
  if (hovered && !row.undone && row.until - now < 1.5) { row.until = now + 1.5; later(1.5); }
  const gone = !messages?.some((message) => message.id === row.id); // empezaste otra conversación
  if (now >= row.until || busy || gone) { row = null; return null; }
  return row;
}

export async function undoRow(now) {
  const target = row;
  if (!target?.undo || target.undone) return;
  const result = await window.notch?.plus?.knowMeUndo?.(target.undo).catch(() => null);
  if (!result?.ok || row !== target) return;
  target.undone = true;
  target.title = 'Listo, lo dejé como estaba';
  target.text = '';
  target.until = now() + UNDONE_STAY;
  later(UNDONE_STAY);
  askRepaint();
}

export function resetMemoryRow() {
  clearTimeout(timer);
  row = null;
  seen = new Set();
}
