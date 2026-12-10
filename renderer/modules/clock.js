// =============================================================================
//  renderer/modules/clock.js — Fecha y hora en vivo (barra superior del panel)
// -----------------------------------------------------------------------------
//  El panel y el widget de Home comparten un pulso por segundo. El reloj junto
//  a Clawd solo necesita un pulso por minuto y la fecha cambia a medianoche.
// =============================================================================

import { $, setText, setRollingText, capitalize } from './utils.js';
import { state } from './state.js';
import { onPanelChange } from './panel.js';
import { onShapeChange } from './island.js';
import { createClosedDateFormatter, getClosedIslandContent } from './island-appearance.js';

const dateEl = $('date');
const clockMainEl = $('clock-main');
const clockSecondsEl = $('clock-seconds');
const islandClockEl = $('island-clock');

let dateFormatter = null;
let timeFormatter = null;
let clockTimer = null;
let clockMode = '';
let compactFormatter = null;
let compactDateFormatter = null;
let compactKey = '';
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
  compactDateFormatter = null;
  compactKey = '';
}

function getCompactMode() {
  if (state.shape === 'mini') {
    const content = getClosedIslandContent(state.settings);
    if (content === 'date') return 'date';
    return content === 'mascot' ? '' : 'time';
  }
  return state.settings.islandClock === true && ['pill', 'activity'].includes(state.shape) ? 'time' : '';
}

function renderCompactClock(now, mode) {
  if (!islandClockEl || !mode) return;
  const date = mode === 'date';
  const localDay = date ? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` : '';
  const key = `${mode}:${date ? localDay : Math.floor(now.getTime() / 60000)}`;
  if (key === compactKey) return;
  compactKey = key;

  let label, text;
  if (date) {
    compactDateFormatter ??= createClosedDateFormatter(dateFormatter.resolvedOptions().locale);
    label = text = compactDateFormatter.format(now);
  } else {
    const parts = compactFormatter.formatToParts(now);
    const hour = parts.find(part => part.type === 'hour')?.value || '';
    const minutes = parts.find(part => part.type === 'minute')?.value || '';
    text = `${hour}:${minutes}`;
    label = compactFormatter.format(now);
  }
  setText(islandClockEl, text);
  islandClockEl.dateTime = date ? localDay : now.toISOString();
  islandClockEl.setAttribute('aria-label', label);
  islandClockEl.title = label;
}

function renderClock(now) {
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
  const compact = getCompactMode();
  const mode = visible && (state.isExpanded ? 'panel' : compact);
  if (force !== true && clockTimer && mode === clockMode) return;
  stopClock();
  clockMode = mode;
  if (!mode) return;
  if (!dateFormatter) createFormatters();
  const now = new Date();
  if (mode === 'panel') renderClock(now);
  renderCompactClock(now, compact);
  const period = mode === 'panel' ? 1000 : 60000;
  // La fecha sola se actualiza a medianoche local, también al cambiar el horario de verano.
  const delay = mode === 'date' ? new Date(now).setHours(24, 0, 0, 0) - now.getTime() : period - (now.getTime() % period);
  clockTimer = setTimeout(() => {
    clockTimer = null;
    syncClock();
  }, delay + 5);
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
