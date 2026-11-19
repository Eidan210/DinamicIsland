// =============================================================================
//  renderer/modules/clock.js — Fecha y hora en vivo (barra superior del panel)
// -----------------------------------------------------------------------------
//  El panel y el widget de Home comparten un pulso por segundo. El reloj junto
//  a Clawd solo necesita un pulso por minuto, y se detiene si no está visible.
// =============================================================================

import { $, setText, setRollingText, capitalize } from './utils.js';
import { state } from './state.js';
import { onPanelChange } from './panel.js';
import { onShapeChange } from './island.js';

const dateEl = $('date');
const clockMainEl = $('clock-main');
const clockSecondsEl = $('clock-seconds');
const islandClockEl = $('island-clock');

let dateFormatter = null;
let timeFormatter = null;
let clockTimer = null;
let clockMode = '';
let compactFormatter = null;
let compactMinute = -1;
let fullscreenHidden = false;
let appPaused = false;
const tickListeners = [];

/** Avisa a `listener(ahora)` en cada segundo, mientras el panel está abierto. */
export function onClockTick(listener) {
  tickListeners.push(listener);
}

/** Crea los formateadores de fecha/hora con el idioma de settings.json (crearlos es lo caro). */
function createFormatters() {
  const dateOptions = { weekday: 'long', day: 'numeric', month: 'long' };
  const timeOptions = { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: state.settings.hour12 };
  try {
    dateFormatter = new Intl.DateTimeFormat(state.settings.locale, dateOptions);
    timeFormatter = new Intl.DateTimeFormat(state.settings.locale, timeOptions);
  } catch {
    // Un "locale" mal escrito en settings.json (p. ej. "es_ES") lanza error.
    console.warn(`Idioma no válido en settings.json: "${state.settings.locale}". Uso es-ES.`);
    dateFormatter = new Intl.DateTimeFormat('es-ES', dateOptions);
    timeFormatter = new Intl.DateTimeFormat('es-ES', timeOptions);
  }
  compactFormatter = new Intl.DateTimeFormat(dateFormatter.resolvedOptions().locale, {
    hour: '2-digit', minute: '2-digit', hour12: state.settings.hour12,
  });
  compactMinute = -1;
}

function compactVisible() {
  return state.settings.islandClock === true && ['mini', 'pill', 'activity'].includes(state.shape);
}

function renderCompactClock(now) {
  if (!islandClockEl || !compactVisible()) return;
  const minute = Math.floor(now.getTime() / 60000);
  if (minute === compactMinute) return;
  compactMinute = minute;
  const parts = compactFormatter.formatToParts(now);
  const hour = parts.find(part => part.type === 'hour')?.value || '';
  const minutes = parts.find(part => part.type === 'minute')?.value || '';
  setText(islandClockEl, `${hour}:${minutes}`);
  islandClockEl.dateTime = now.toISOString();
  islandClockEl.setAttribute('aria-label', compactFormatter.format(now));
  islandClockEl.title = compactFormatter.format(now);
}

function renderClock() {
  const now = new Date();

  // "sábado, 31 de octubre" → "Sábado, 31 de octubre"
  setText(dateEl, capitalize(dateFormatter.format(now)));

  // formatToParts separa horas, minutos, segundos y a. m./p. m. para poder
  // pintar los segundos más tenues que la hora.
  const parts = {};
  for (const part of timeFormatter.formatToParts(now)) parts[part.type] = part.value;

  // Los dígitos que cambian "ruedan" hacia arriba, como en el iPhone. Los
  // segundos no: cambian cada segundo y la animación no pararía nunca.
  setRollingText(clockMainEl, `${parts.hour}:${parts.minute}`);
  setText(clockSecondsEl, `:${parts.second}` + (parts.dayPeriod ? ` ${parts.dayPeriod}` : ''));
  tickListeners.forEach((listener) => listener(now));
}

function syncClock(force = false) {
  const visible = !document.hidden && !fullscreenHidden && !appPaused;
  const mode = visible && (state.isExpanded ? 'panel' : compactVisible() ? 'compact' : '');
  if (force !== true && clockTimer && mode === clockMode) return;
  stopClock();
  clockMode = mode;
  if (!mode) return;
  if (!dateFormatter) createFormatters();
  if (state.isExpanded) renderClock();
  renderCompactClock(new Date());
  // El panel usa segundos; con la isla cerrada basta un único despertar al minuto.
  const period = state.isExpanded ? 1000 : 60000;
  clockTimer = setTimeout(() => {
    clockTimer = null;
    syncClock();
  }, period - (Date.now() % period) + 5);
}

function stopClock() {
  clearTimeout(clockTimer);
  clockTimer = null;
}

/** Al arrancar y cada vez que cambia settings.json (idioma, formato de 12 h). */
export function applyClockSettings() {
  createFormatters();
  document.documentElement.dataset.islandClock = String(state.settings.islandClock === true);
  syncClock(true);
}

export function initClock() {
  onPanelChange(() => syncClock());
  onShapeChange(() => syncClock());
  document.addEventListener('visibilitychange', syncClock);
  window.notch.onFullscreenChange?.(hidden => { fullscreenHidden = hidden; syncClock(); });
  window.notch.onPausedChange?.(paused => { appPaused = paused; syncClock(); });
}
