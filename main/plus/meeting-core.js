// =============================================================================
//  main/plus/meeting-core.js — Calendario en la isla, sin Electron
// -----------------------------------------------------------------------------
//  Elige el próximo evento de la Agenda que toca enseñar en la isla (cuenta
//  atrás) y encuentra el enlace para unirse a la videollamada. Solo se aceptan
//  enlaces https de Meet, Teams, Zoom y Webex: cualquier otro se ignora.
// =============================================================================

'use strict';

const MINUTE = 60 * 1000;
const LEAD_OPTIONS = Object.freeze([5, 10, 15, 30]);
const DEFAULT_LEAD = 10;
// Tras la hora de inicio sigue en la isla un rato, por si llegas tarde.
const GRACE_MS = 10 * MINUTE;

const PROVIDERS = Object.freeze([
  { name: 'Meet', hosts: ['meet.google.com'] },
  { name: 'Teams', hosts: ['teams.microsoft.com', 'teams.live.com'] },
  { name: 'Zoom', hosts: ['zoom.us'], suffix: true },
  { name: 'Webex', hosts: ['webex.com'], suffix: true },
]);

/** El proveedor de una URL ya analizada, o null si no es de videollamada. */
function providerOf(url) {
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  for (const provider of PROVIDERS) {
    const match = provider.hosts.some(base => host === base || (provider.suffix && host.endsWith(`.${base}`)));
    if (!match) continue;
    // Una portada sola (meet.google.com/) no lleva a ninguna llamada.
    if (url.pathname.replace(/\/+$/, '').length < 2) return null;
    return provider.name;
  }
  return null;
}

/** Busca el primer enlace de videollamada en el texto del evento. */
function findJoinLink(...texts) {
  for (const text of texts) {
    const matches = String(text || '').match(/https:\/\/[^\s<>"'()[\]{}]+/gi) || [];
    for (const raw of matches) {
      const cleaned = raw.replace(/[.,;:!?»]+$/, '');
      let url;
      try { url = new URL(cleaned); } catch { continue; }
      const provider = providerOf(url);
      if (provider) return { url: url.toString(), provider };
    }
  }
  return null;
}

/** Comprueba de nuevo un enlace antes de abrirlo (lo pide la isla con un clic). */
function safeJoinUrl(value) {
  let url;
  try { url = new URL(String(value || '')); } catch { return ''; }
  return providerOf(url) ? url.toString() : '';
}

function cleanLead(value) {
  const minutes = Math.round(Number(value));
  return LEAD_OPTIONS.includes(minutes) ? minutes : DEFAULT_LEAD;
}

/**
 * El evento que se ve ahora en la isla: el que empieza antes, desde `lead`
 * minutos antes de su inicio hasta 10 min después (o su fin, si es antes).
 * Sin eventos de todo el día ni bloques del Horario.
 */
function pickEvent(events, now, { lead = DEFAULT_LEAD } = {}) {
  const leadMs = cleanLead(lead) * MINUTE;
  let best = null;
  for (const event of Array.isArray(events) ? events : []) {
    if (!event || event.allDay || event.source === 'schedule') continue;
    const start = Number(event.startMs);
    if (!Number.isFinite(start)) continue;
    const ends = Number.isFinite(Number(event.endMs)) && Number(event.endMs) > start;
    const end = ends ? Number(event.endMs) : start + 30 * MINUTE;
    if (now < start - leadMs || now >= Math.min(end, start + GRACE_MS)) continue;
    if (!best || start < best.startMs) best = { ...event, startMs: start, endMs: end, openEnd: !ends };
  }
  return best;
}

/** «en 9 min», «en 0:45», «Ahora», «hace 3 min». */
function countdownText(startMs, now) {
  const diff = startMs - now;
  if (diff > 60 * MINUTE) {
    const minutes = Math.ceil(diff / MINUTE);
    return `en ${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
  }
  if (diff >= MINUTE) return `en ${Math.ceil(diff / MINUTE)} min`;
  if (diff > 0) return `en 0:${String(Math.ceil(diff / 1000)).padStart(2, '0')}`;
  const late = Math.floor(-diff / MINUTE);
  return late < 1 ? 'Ahora' : `hace ${late} min`;
}

/** Lo que recibe la isla (sin la descripción del evento). */
function view(event) {
  if (!event) return null;
  const join = findJoinLink(event.location, event.description, event.url);
  return {
    id: String(event.id || ''),
    title: String(event.title || 'Evento').slice(0, 80),
    time: String(event.time || ''),
    startMs: event.startMs,
    endMs: event.endMs,
    provider: join ? join.provider : '',
    canJoin: Boolean(join),
    ...(event.openEnd ? { openEnd: true } : {}),
  };
}

module.exports = {
  LEAD_OPTIONS,
  DEFAULT_LEAD,
  GRACE_MS,
  providerOf,
  findJoinLink,
  safeJoinUrl,
  cleanLead,
  pickEvent,
  countdownText,
  view,
};
