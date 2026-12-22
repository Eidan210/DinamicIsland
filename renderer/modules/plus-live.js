// =============================================================================
//  renderer/modules/plus-live.js — Descargas, copias y comandos en la isla (Michi Premium)
// -----------------------------------------------------------------------------
//  main/plus/live.js manda la lista de lo que está en marcha (plus:live). Aquí se
//  elige la descarga que toca enseñar y se escribe lo que dibuja la isla en cada
//  forma: cerrada, abierta al pasar el puntero y la tarjeta de «Descarga lista» o
//  «Compilar falló». El comando de «michi-actividad» lo elige plus-terminal.js.
//  Los navegadores no dicen cuánto pesa lo que bajan: de una descarga se enseña lo
//  que lleva y su velocidad. El porcentaje sale en copias y comandos.
// =============================================================================

import { $ } from './utils.js';
import { state } from './state.js';
import { updateShape } from './island.js';
import { durationText, elapsedText, lineOf } from './plus-terminal.js';

const SHOW_AFTER_MS = 900; // un archivo que baja en un parpadeo no hace saltar la isla
const HANDOVER_MS = 300; // de la descarga a «Descarga lista»

const join = (...parts) => parts.filter(Boolean).join(' · ');

/** La descarga que se ve: la última que empezó (con «+2» si hay más a la vez). */
export function pickDownload(items, previous = null, now = Date.now()) {
  const all = (Array.isArray(items) ? items : []).filter((item) => item && item.kind === 'download');
  const list = all
    .filter((item) => item.state === 'running' && !item.hidden && now - (item.startedAt || 0) >= SHOW_AFTER_MS)
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  if (list.length) return { ...list[0], others: list.length - 1, until: 0 };
  // acaba de terminar: se queda un instante, hasta que llega su aviso (si no, la isla se cierra y se vuelve a abrir)
  if (previous && all.some((item) => item.id === previous.id && item.state === 'done')) {
    const until = previous.until || now + HANDOVER_MS;
    return now < until ? { ...previous, until } : null;
  }
  return null;
}

/** Lo que dibuja la isla de una descarga, una copia o un comando (michi-isla.js: «actividad»). */
export function drawData(item, now = Date.now()) {
  if (!item) return null;
  const name = `${item.title || ''}${item.others > 0 ? ` +${item.others}` : ''}`;
  if (item.kind === 'download') return { kind: 'download', name, frac: null, value: item.amount || '', sub: item.detail || '', canStop: true };
  const kind = item.copy ? 'copy' : 'task';
  if (item.state !== 'running') {
    const ok = item.state === 'done';
    return { kind, name, end: ok ? 'ok' : 'fail', frac: 1, value: ok ? 'Listo' : 'Falló', sub: lineOf(item), canStop: false };
  }
  const known = Number.isFinite(item.progress);
  const percent = known ? `${Math.round(Math.max(0, Math.min(1, item.progress)) * 100)} %` : '';
  const elapsed = elapsedText(now - (item.startedAt || now));
  const first = item.copy ? item.amount || (known ? percent : elapsed) : known ? percent : elapsed;
  return {
    kind, name, frac: known ? Math.max(0, Math.min(1, item.progress)) : null, value: known ? percent : elapsed,
    // lo que falta si ya se puede calcular; si no, la última línea que escribió
    sub: join(first, item.left || item.line), canStop: true,
  };
}

/** La tarjeta del final: «Descarga lista», «Terminó» o «Compilar falló», con sus botones. */
export function finishData(item, { ok, title = '', text = '', buttons = [] }) {
  if (ok || !item) return { ok, title, sub: text, buttons };
  const took = Number.isFinite(item.elapsedMs) ? durationText(item.elapsedMs) : '';
  // sin nombre, el título ya es el comando: debajo va lo que escribió al fallar
  const what = item.command && item.command !== item.title ? item.command : '';
  return { ok, title: `${item.title} falló`, sub: what ? join(what, took) : join(took, item.line), buttons };
}

/** La burbuja (cuando hay otra cosa en la isla): cuánto se llena su anillo. */
export function bubbleFill(item, now = Date.now()) {
  if (!item) return 0;
  if (item.state === 'done' || item.state === 'error') return 1;
  if (Number.isFinite(item.progress)) return Math.max(0, Math.min(1, item.progress));
  // sin porcentaje hace de segundero: una vuelta por minuto
  return (Math.floor(Math.max(0, now - (item.startedAt || now)) / 1000) % 60) / 60;
}

function paintBubbles(now = Date.now()) {
  const task = $('bubble-terminal');
  const download = $('bubble-download');
  if (task) {
    task.dataset.look = state.terminal?.copy ? 'copy' : 'task';
    task.dataset.state = state.terminal?.state || '';
    task.style.setProperty('--bubble-fill', String(bubbleFill(state.terminal, now)));
  }
  download?.style.setProperty('--bubble-fill', String(bubbleFill(state.download, now)));
}

export function initPlusLive() {
  const plus = window.notch?.plus;
  if (!plus?.onLive) return null;
  let ticker = null;
  let handover = null;
  const onItems = (items) => {
    state.liveItems = Array.isArray(items) ? items : [];
    state.download = pickDownload(state.liveItems, state.download);
    clearTimeout(handover);
    if (state.download?.until) handover = setTimeout(() => onItems(state.liveItems), HANDOVER_MS + 20);
    paintBubbles();
    // el anillo de las burbujas avanza aunque el comando no escriba nada
    const busy = Boolean(state.download || state.terminal);
    if (busy && !ticker) ticker = setInterval(() => paintBubbles(), 1000);
    else if (!busy && ticker) { clearInterval(ticker); ticker = null; }
    updateShape();
  };
  plus.onLive(onItems);
  plus.liveList?.().then(onItems).catch(() => {});
  return { onItems };
}
