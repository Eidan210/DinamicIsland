// =============================================================================
//  renderer/modules/timers.js — Temporizador y alarmas rápidas
// -----------------------------------------------------------------------------
//  La cuenta de verdad vive en main/timers.js; aquí se enseña. Con `endsAt` cada
//  sitio calcula lo que falta, así que main no manda nada cada segundo.
//    • Isla: la que antes termina (michi-actividades.js la dibuja). Con Focus en
//      la isla, sale a su lado en una burbuja.
//    • Al llegar a cero suena y la isla vibra hasta que la tocas (forma 'timer').
//    • Si la isla está ocupada (panel abierto, IA rápida, dictado, llamada), lo
//      mismo sale en una pastilla justo debajo, con sus botones.
//    • Todas las demás, en la página de Focus.
// =============================================================================

import { $, setText } from './utils.js';
import { state } from './state.js';
import { onShapeChange, updateShape } from './island.js';
import { showTimerNote } from './notices.js';
import { getCurrentTab, onTabChange } from './tabs.js';
import { createChime } from './timbre.js';

const NOTE_MS = 3000; // lo que dura «Temporizador de 10 min · Te aviso a las 4:28»
const VOICE_WAIT = 900; // al pedirlo por voz, lo que se espera a que la isla suelte el dictado

const island = $('island');
const bubble = $('bubble-timer');
const pill = $('timer-pill');
const list = $('focus-timers');
const rows = new Map(); // id → fila de la página de Focus

let chime = null;
let hearing = false; // Hey Michi está oyendo una orden
let showTimer = null; // hasta que una alarma entra en su última hora
let bubbleTimer = null;
let listTimer = null;
let note = null; // { title, sub, done, until }: lo que confirma la pastilla
let noteTimer = null;
let waiting = null; // confirmación que espera a que acabe el dictado

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// -----------------------------------------------------------------------------
//  Qué cuenta se ve y cuánto le falta
// -----------------------------------------------------------------------------

/** La de la isla: la que antes termina y, si todas están en pausa, la primera. Las alarmas, solo en su última hora. */
export function pickTimer(timers, now = Date.now()) {
  return timers.find((timer) => timer.status === 'running' && now >= timer.showFrom)
    || timers.find((timer) => timer.status === 'paused') || null;
}

/** Lo que le falta, en milisegundos. */
export function leftOf(timer, now = Date.now()) {
  if (timer.status === 'ringing') return 0;
  return Math.max(0, timer.status === 'paused' ? timer.remainingMs : timer.endsAt - now);
}

/** Lo que necesita el dibujo (vendor/michi-isla.js: d.count). */
export function countData(timer, now = Date.now()) {
  if (!timer) return null;
  const left = leftOf(timer, now);
  const ringing = timer.status === 'ringing';
  return {
    id: timer.id,
    left: Math.ceil(left / 1000),
    frac: ringing ? 1 : clamp(left / (timer.totalMs || 1), 0, 1),
    label: timer.name,
    paused: timer.status === 'paused',
    alarm: timer.kind === 'alarm',
    ...(ringing ? { title: timer.title, again: timer.again, quiet: timer.quiet } : {}),
  };
}

/** 347 → «5:47»; 3907 → «1:05:07». */
export function countText(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(seconds % 60).padStart(2, '0')}`;
}

const NUMBER = '(?:\\d+|un|una|media|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|quince|veinte|treinta|cuarenta)';
const ASKS = new RegExp('^(?:en |pon(?:me)? |crea |agrega |a[ñn]ade )?(?:(?:un|una|el|la|otro|otra) )?'
  + `(?:(?:temporizador|timer|alarma|cuenta atr[aá]s) \\S|${NUMBER} ?(?:h|horas?|m|min|minutos?|s|seg|segundos?)(?![a-zñáéíóú]))`
  + '|^(?:av[ií]same|despi[eé]rtame) (?:en|a) ', 'i');
/** ¿Lo escrito en la paleta suena a temporizador o alarma? Solo decide el orden: quien lo entiende es main/timers-core.js. */
export const asksTimer = (text) => ASKS.test(String(text || '').trim().replace(/\s+/g, ' '));

export function timerAction(id, action) {
  window.notch?.timers?.action?.(id, action);
}

// -----------------------------------------------------------------------------
//  Cambios
// -----------------------------------------------------------------------------

export function setTimers(next) {
  state.timers = Array.isArray(next?.timers) ? next.timers : [];
  refresh();
}

function refresh() {
  const now = Date.now();
  state.ringing = state.timers.find((timer) => timer.status === 'ringing') || null;
  state.timer = pickTimer(state.timers, now);
  // una alarma lejana sale en la isla cuando le queda una hora
  clearTimeout(showTimer);
  const soon = state.timers.filter((timer) => timer.status === 'running' && timer.showFrom > now).map((timer) => timer.showFrom - now);
  if (soon.length) showTimer = setTimeout(refresh, Math.min(...soon, 2 ** 31 - 1) + 20);
  if (state.ringing) endNote();
  syncSound();
  renderList();
  updateShape(); // (también revisa la burbuja y la pastilla: onShapeChange)
}

/** Suena mientras algo suene y no se haya callado; con el micrófono escuchando, en silencio. */
function syncSound() {
  const ring = state.timers.some((timer) => timer.status === 'ringing' && timer.sound && !timer.quiet);
  if (ring && !chime) chime = createChime();
  chime?.mute(hearing || state.shape === 'voice');
  if (ring) chime.start();
  else if (chime) { chime.stop(); chime = null; }
}

// -----------------------------------------------------------------------------
//  La confirmación
// -----------------------------------------------------------------------------

/** La isla puede enseñar la confirmación si no está haciendo otra cosa. */
const islandFree = () => !state.isExpanded && !['voice', 'ai-input', 'call', 'drop', 'timer', 'decision', 'game-prompt', 'pc'].includes(state.shape);

function endNote() {
  clearTimeout(noteTimer);
  note = null;
  if (waiting) { clearTimeout(waiting.timer); waiting = null; }
}

export function confirmTimer(next) {
  if (!next?.title) return;
  endNote();
  // Dicho por voz, la respuesta llega justo antes de que la isla suelte el dictado: un momento.
  if (state.shape === 'voice') {
    waiting = { next, timer: setTimeout(() => { waiting = null; presentNote(next); }, VOICE_WAIT) };
    return;
  }
  presentNote(next);
}

function presentNote(next) {
  // la tarjeta de Hey Michi ya enseña este mismo título y detalle: no se repite debajo
  if (state.shape === 'voice' && state.voice?.card?.title === next.title) return;
  if (islandFree()) { showTimerNote(next, NOTE_MS); return; }
  note = next;
  renderPill();
  noteTimer = setTimeout(() => { note = null; renderPill(); }, NOTE_MS);
}

// -----------------------------------------------------------------------------
//  La pastilla de debajo de la isla
// -----------------------------------------------------------------------------

function pillContent() {
  if (state.ringing && state.shape !== 'timer') return { ring: true, title: state.ringing.title, sub: state.ringing.name, again: state.ringing.again };
  return note ? { ring: false, title: note.title, sub: note.sub, done: note.done !== false } : null;
}

/** Va justo debajo de la isla o, si no cabe en la ventana (un panel muy alto), sobre su borde de abajo. */
function placePill() {
  if (!pill || pill.hidden) return;
  const inside = String(island.getBoundingClientRect().bottom + 8 + pill.offsetHeight > window.innerHeight);
  if (pill.dataset.inside !== inside) pill.dataset.inside = inside;
}

function renderPill() {
  if (!pill) return;
  const content = pillContent();
  if (!content) {
    if (!pill.hidden) {
      pill.hidden = true;
      pill.dispatchEvent(new Event('mouseleave')); // quitada con el puntero encima: la ventana vuelve a dejar pasar los clics
    }
    return;
  }
  pill.dataset.mode = content.ring ? 'ring' : 'note';
  pill.dataset.done = String(content.done === true);
  setText($('timer-pill-title'), content.title);
  setText($('timer-pill-sub'), content.sub || '');
  setText($('timer-pill-again'), content.again || '');
  pill.hidden = false;
  placePill();
}

// -----------------------------------------------------------------------------
//  La burbuja y la lista de Focus
// -----------------------------------------------------------------------------

function renderBubble() {
  clearTimeout(bubbleTimer);
  const timer = state.timer;
  if (!bubble || !timer) return;
  const status = timer.status === 'paused' ? 'paused' : '';
  if (bubble.dataset.state !== status) bubble.dataset.state = status;
  if (bubble.title !== timer.name) {
    bubble.title = timer.name;
    bubble.setAttribute('aria-label', `Abrir Focus: ${timer.name}`);
  }
  bubble.style.setProperty('--bubble-fill', countData(timer).frac.toFixed(4));
  // el anillo es pequeño: se mueve cuando avanza algo que se note, y solo mientras se ve
  if (timer.status === 'running' && bubble.classList.contains('is-visible')) {
    bubbleTimer = setTimeout(renderBubble, clamp(timer.totalMs / 200, 1000, 30_000));
  }
}

const SVG = 'http://www.w3.org/2000/svg';

function iconButton(action, icon, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'focus-timer-btn';
  button.dataset.timerAction = action;
  button.title = label;
  if (icon) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG, 'use');
    use.setAttribute('href', `#${icon}`);
    svg.append(use);
    button.append(svg);
  } else button.textContent = label;
  return button;
}

function createRow(id) {
  const item = document.createElement('li');
  item.className = 'focus-timer';
  item.dataset.timerId = id;
  const text = document.createElement('span');
  text.className = 'focus-timer-text';
  const name = document.createElement('strong');
  const time = document.createElement('span');
  time.className = 'focus-timer-time';
  text.append(name, time);
  const more = iconButton('add', '', '+1');
  const toggle = iconButton('toggle', 'i-pause', 'Pausar');
  const stop = iconButton('stop', 'i-close', 'Quitar');
  item.append(text, more, toggle, stop);
  return { item, name, time, more, toggle, stop, icon: toggle.querySelector('use') };
}

/** Las cuentas en la página de Focus (con «Vista completa»; el panel dibujado lee state.timers). */
function renderList() {
  if (!list) return;
  const items = state.timers;
  list.hidden = items.length === 0;
  const ids = new Set(items.map((timer) => timer.id));
  for (const [id, row] of rows) if (!ids.has(id)) { row.item.remove(); rows.delete(id); }
  const box = $('focus-timers-list');
  items.forEach((timer, index) => {
    let row = rows.get(timer.id);
    if (!row) { row = createRow(timer.id); rows.set(timer.id, row); }
    if (box.children[index] !== row.item) box.insertBefore(row.item, box.children[index] || null);
    const paused = timer.status === 'paused';
    row.item.dataset.state = timer.status;
    setText(row.name, timer.name);
    row.more.hidden = row.toggle.hidden = timer.kind === 'alarm' || timer.status === 'ringing';
    row.icon.setAttribute('href', paused ? '#i-play' : '#i-pause');
    row.toggle.title = paused ? 'Seguir' : 'Pausar';
    row.more.setAttribute('aria-label', `Un minuto más: ${timer.name}`);
    row.toggle.setAttribute('aria-label', `${row.toggle.title}: ${timer.name}`);
    row.stop.setAttribute('aria-label', `Quitar: ${timer.name}`);
  });
  tickList();
}

/** Lo que se lee de una cuenta en una lista: lo que falta, o cuándo suena una alarma lejana. */
export function rowText(timer, now = Date.now()) {
  if (timer.status === 'ringing') return '¡Tiempo!';
  const left = countText(Math.ceil(leftOf(timer, now) / 1000));
  if (timer.status === 'paused') return `${left} · en pausa`;
  if (now >= timer.showFrom) return left;
  const minutes = Math.round((timer.endsAt - now) / 60_000);
  return `en ${[Math.floor(minutes / 60) && `${Math.floor(minutes / 60)} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ')}`;
}

/** Cada segundo, solo mientras la página de siempre se está viendo. */
function tickList() {
  clearTimeout(listTimer);
  const now = Date.now();
  for (const timer of state.timers) { const row = rows.get(timer.id); if (row) setText(row.time, rowText(timer, now)); }
  const seen = state.isExpanded && getCurrentTab() === 'focus' && document.documentElement.dataset.michiMarco === 'on';
  if (seen && state.timers.some((timer) => timer.status === 'running')) listTimer = setTimeout(tickList, 1000 - (now % 1000) + 15);
}

// -----------------------------------------------------------------------------

export function initTimers() {
  pill?.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button[data-timer-action]') : null;
    if (button && state.ringing) timerAction(state.ringing.id, button.dataset.timerAction);
  });
  list?.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button[data-timer-action]') : null;
    const id = button?.closest('[data-timer-id]')?.dataset.timerId;
    if (id) timerAction(id, button.dataset.timerAction);
  });
  onShapeChange((shape) => {
    renderBubble();
    renderPill();
    if (chime) syncSound();
    if (rows.size) tickList();
    if (waiting && shape !== 'voice') {
      const { next, timer } = waiting;
      clearTimeout(timer);
      waiting = null;
      setTimeout(() => presentNote(next)); // cuando acabe este cambio de forma
    }
  });
  onTabChange(() => { if (rows.size) tickList(); });
  if (typeof ResizeObserver === 'function' && island && pill) new ResizeObserver(placePill).observe(island);
  window.addEventListener('resize', placePill);
  window.notch?.heyMichi?.onState?.((hey) => {
    hearing = hey?.state === 'hearing';
    if (chime) syncSound();
  });
  window.notch?.timers?.onChange?.(setTimers);
  window.notch?.timers?.onNote?.(confirmTimer);
  void window.notch?.timers?.get?.().then(setTimers).catch(() => {});
}
