// =============================================================================
//  renderer/modules/plus-terminal.js — La terminal en la isla (Michi Premium)
// -----------------------------------------------------------------------------
//  Lo que lanzas con «michi-actividad "Compilar" npm run build» se ve en la
//  isla mientras dura: el nombre, el porcentaje si la salida lo dice (o el
//  cronómetro) y, al terminar, «Listo» o «Falló» unos segundos. La última
//  línea de la salida va en el texto de ayuda. Claude Code sigue teniendo su
//  propia actividad (ai.js), que va antes.
//  Se ve como una actividad en vivo de iPhone: icono de app, nombre y última
//  línea a la izquierda; el % o el cronómetro con su anillo a la derecha.
// =============================================================================

import { $ } from './utils.js';
import { state } from './state.js';
import { updateShape } from './island.js';

const DONE_MS = 6000;

/** «0:42», «12:05», «1:02:09». */
export function elapsedText(ms) {
  const secs = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = String(secs % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** «12 s», «2 min 05 s», «1 h 03 min». */
export function durationText(ms) {
  const secs = Math.max(0, Math.round(Number(ms) / 1000) || 0);
  if (secs < 60) return `${secs} s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins} min ${String(secs % 60).padStart(2, '0')} s`;
  return `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min`;
}

/** La línea pequeña bajo el nombre: la última salida, o cuánto tardó al terminar. */
export function lineOf(term) {
  if (!term) return '';
  const took = Number.isFinite(term.elapsedMs) ? durationText(term.elapsedMs) : '';
  if (term.state === 'done') return took ? `Terminó en ${took}` : 'Terminó';
  if (term.state === 'error') return term.line || (took ? `Falló tras ${took}` : 'Falló');
  return term.line || '';
}

/** Lo que enseña el lado derecho: el texto, cuánto se llena el anillo y si es un %. */
export function meterOf(term, now = Date.now()) {
  if (!term) return null;
  if (term.state === 'done') return { text: 'Listo', fill: 1, mode: 'done' };
  if (term.state === 'error') return { text: 'Falló', fill: 1, mode: 'error' };
  if (Number.isFinite(term.progress)) {
    const value = Math.max(0, Math.min(1, term.progress));
    return { text: `${Math.round(value * 100)}%`, fill: value, mode: 'percent' };
  }
  const ms = Math.max(0, now - (term.startedAt || now));
  // Sin porcentaje, el anillo hace de segundero: da una vuelta cada minuto.
  return { text: elapsedText(ms), fill: (Math.floor(ms / 1000) % 60) / 60, mode: 'clock' };
}

/** De la lista de actividades en vivo, la tarea de terminal que toca enseñar (las que quitaste con la ✕, no). */
export function pickTerminal(items, previous = null, now = Date.now()) {
  const tasks = (Array.isArray(items) ? items : []).filter(item => item && item.kind === 'task' && !item.hidden);
  const running = tasks.filter(item => item.state === 'running').sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  if (running.length) return { ...running[0], others: running.length - 1, until: 0 };
  const finished = tasks.find(item => item.state === 'done' || item.state === 'error');
  if (finished && (!previous || previous.id !== finished.id || previous.state === 'running')) return { ...finished, others: 0, until: now + DONE_MS };
  if (previous && previous.until > now) return previous;
  return null;
}

export function initPlusTerminal() {
  const plus = window.notch?.plus;
  const title = $('activity-term-title');
  const time = $('activity-term-time');
  const box = $('activity-term');
  const line = $('activity-term-line');
  const activity = $('activity');
  if (!plus?.onLive || !title || !time || !box) return null;
  let timer = null;

  function paint() {
    const term = state.terminal;
    if (!term) return;
    const now = Date.now();
    if (term.state !== 'running' && now >= term.until) { set(null); return; }
    const meter = meterOf(term, now);
    if (time.textContent !== meter.text) time.textContent = meter.text;
    activity?.style.setProperty('--term-progress', String(meter.fill));
    if (activity && activity.dataset.termMode !== meter.mode) activity.dataset.termMode = meter.mode;
  }

  function set(next) {
    state.terminal = next;
    clearInterval(timer);
    timer = null;
    if (next) {
      box.dataset.state = next.state;
      title.textContent = next.others > 0 ? `${next.title} +${next.others}` : next.title;
      box.title = next.line ? `${next.title} · ${next.line}` : next.title;
      if (line) line.textContent = lineOf(next);
      paint();
      timer = setInterval(paint, 1000);
    } else {
      title.textContent = '';
      time.textContent = '';
      box.title = '';
      if (line) line.textContent = '';
      delete box.dataset.state;
      if (activity) delete activity.dataset.termMode;
    }
    updateShape();
  }

  const onItems = items => set(pickTerminal(items, state.terminal));
  plus.onLive(onItems);
  plus.liveList?.().then(onItems).catch(() => {});
  return { set };
}
