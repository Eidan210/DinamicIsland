// =============================================================================
//  main/plus/timeline-core.js — Línea de tiempo de tu día (Premium): la lógica
// -----------------------------------------------------------------------------
//  Qué hiciste y cuándo: las apps que tuviste delante (solo su nombre), los
//  Focus que terminaste, las tareas que cerraste y lo que le preguntaste a
//  Michi. Todo se queda en este PC (linea.json), solo 7 días, y cada cosa se
//  olvida con un toque, igual que la última hora o un día entero.
//  Sin Electron: lo prueba test/plus-tanda-i.test.js.
// =============================================================================

'use strict';

const KEEP_DAYS = 7;
const MAX_ENTRIES = 800;
const MIN_APP_MS = 2 * 60 * 1000; // menos de 2 minutos en una app no se enseña
const GAP_MS = 90 * 1000; // un hueco más largo corta el tramo
const MAX_TEXT = 120;

const KINDS = Object.freeze({ app: 'App', focus: 'Focus', task: 'Tarea', chat: 'Chat' });
const CATEGORY = { code: 'Programando', study: 'Estudiando', browse: 'Navegando', design: 'Diseñando', chat: 'Chateando', game: 'Jugando' };

const pad = n => String(n).padStart(2, '0');
function localDate(ms) {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function clock(ms) {
  const date = new Date(ms);
  const hours = date.getHours();
  return `${hours % 12 || 12}:${pad(date.getMinutes())} ${hours < 12 ? 'a. m.' : 'p. m.'}`;
}
function duration(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}
/** «10:15 – 10:40 a. m.»: el a. m./p. m. una sola vez si es el mismo. */
function range(start, end) {
  const a = clock(start);
  const b = clock(end);
  return a.slice(-5) === b.slice(-5) ? `${a.slice(0, -6)} – ${b}` : `${a} – ${b}`;
}
const cleanText = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);

function newState() {
  return { entries: [], open: null, seq: 0 };
}

function nextId(state, now) {
  state.seq = (state.seq + 1) % 1296;
  return `t${Number(now).toString(36)}${state.seq.toString(36)}`;
}

function cleanStored(raw, now) {
  const state = newState();
  if (!raw || !Array.isArray(raw.entries)) return state;
  for (const entry of raw.entries.slice(-MAX_ENTRIES)) {
    if (!entry || typeof entry.id !== 'string' || !/^t[a-z0-9]{1,20}$/.test(entry.id) || !KINDS[entry.kind]) continue;
    const start = Number(entry.start);
    const end = Number(entry.end ?? entry.start);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
    const clean = { id: entry.id, kind: entry.kind, start, end, text: cleanText(entry.text) };
    if (!clean.text) continue;
    if (entry.kind === 'app') { clean.key = cleanText(entry.key).toLowerCase().slice(0, 80); clean.category = CATEGORY[entry.category] ? entry.category : ''; }
    state.entries.push(clean);
  }
  prune(state, now);
  return state;
}

/** La app de delante en cada tic. active=false (sin tocar nada, bloqueado) cierra el tramo. */
function noteApp(state, app, now, active) {
  const open = state.open && state.entries.find(entry => entry.id === state.open);
  if (!app || !active) { state.open = null; return false; }
  if (open && open.key === app.key && now - open.end <= GAP_MS) { open.end = now; return true; }
  const entry = { id: nextId(state, now), kind: 'app', key: app.key, text: cleanText(app.label) || app.key, category: CATEGORY[app.kind] ? app.kind : '', start: now, end: now };
  state.entries.push(entry);
  state.open = entry.id;
  trim(state);
  return true;
}

function addEvent(state, kind, text, now) {
  if (!KINDS[kind] || kind === 'app') return null;
  const clean = cleanText(text);
  if (!clean) return null;
  const entry = { id: nextId(state, now), kind, text: clean, start: now, end: now };
  state.entries.push(entry);
  trim(state);
  return entry;
}

function trim(state) {
  if (state.entries.length > MAX_ENTRIES) state.entries.splice(0, state.entries.length - MAX_ENTRIES);
}

function prune(state, now) {
  const limit = now - KEEP_DAYS * 24 * 3600 * 1000;
  state.entries = state.entries.filter(entry => entry.end >= limit);
  if (state.open && !state.entries.some(entry => entry.id === state.open)) state.open = null;
}

const visible = entry => entry.kind !== 'app' || entry.end - entry.start >= MIN_APP_MS;

/** Lo que se enseña de un día, de lo más nuevo a lo más viejo. */
function forDay(state, date) {
  return state.entries.filter(entry => localDate(entry.start) === date && visible(entry))
    .sort((a, b) => b.start - a.start)
    .map(entry => ({
      id: entry.id,
      kind: entry.kind,
      label: KINDS[entry.kind],
      text: entry.text,
      detail: entry.kind === 'app' ? [CATEGORY[entry.category], duration(entry.end - entry.start)].filter(Boolean).join(' · ') : '',
      time: entry.kind === 'app' ? range(entry.start, entry.end) : clock(entry.start),
      start: entry.start,
    }));
}

/** Los días con algo que enseñar, del más nuevo al más viejo. */
function days(state, now) {
  const counts = new Map();
  for (const entry of state.entries) if (visible(entry)) counts.set(localDate(entry.start), (counts.get(localDate(entry.start)) || 0) + 1);
  const today = localDate(now);
  const yesterday = localDate(now - 24 * 3600 * 1000);
  return [...counts.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([date, count]) => {
    const [y, m, dd] = date.split('-').map(Number);
    const label = date === today ? 'Hoy' : date === yesterday ? 'Ayer'
      : new Date(y, m - 1, dd).toLocaleDateString('es', { weekday: 'long', day: 'numeric' });
    return { date, count, label: label.charAt(0).toUpperCase() + label.slice(1) };
  });
}

/** Olvidar: una cosa (id), todo lo que pasó desde `since`, un día o todo. Devuelve lo que se quitó. */
function forget(state, { id, since, date, all } = {}) {
  const removed = [];
  state.entries = state.entries.filter((entry) => {
    const gone = all === true || (id && entry.id === id) || (Number.isFinite(since) && entry.end >= since)
      || (date && localDate(entry.start) === date);
    if (gone) removed.push(entry);
    return !gone;
  });
  if (state.open && removed.some(entry => entry.id === state.open)) state.open = null;
  return removed;
}

/** Minutos por app que hay que quitar también del historial del día, por fecha. */
function appTimeOf(removed) {
  const result = [];
  for (const entry of removed) {
    if (entry.kind !== 'app' || !entry.key || entry.end <= entry.start) continue;
    result.push({ date: localDate(entry.start), key: entry.key, ms: entry.end - entry.start });
  }
  return result;
}

module.exports = {
  KEEP_DAYS, MAX_ENTRIES, MIN_APP_MS, GAP_MS, KINDS,
  localDate, clock, range, duration, newState, cleanStored, noteApp, addEvent, prune, forDay, days, forget, appTimeOf,
};
