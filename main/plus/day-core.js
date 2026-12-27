// =============================================================================
//  main/plus/day-core.js — Historial de tu día (Premium): la lógica
// -----------------------------------------------------------------------------
//  Cuenta cuánto tiempo pasa cada app delante, solo por su nombre (nunca el
//  título de la ventana ni lo que hay dentro) y solo mientras usas el PC: tras
//  2 minutos sin tocar nada deja de contar. Por la noche, un resumen en la isla.
//  Se queda en este PC (dia.json), con los últimos 14 días.
//  Sin Electron: lo prueba test/plus-tanda-b.test.js.
// =============================================================================

'use strict';

const { categorize } = require('./mood-core');

const IDLE_LIMIT_S = 120;
const MAX_STEP_MS = 60 * 1000; // un tic que llega tarde (suspensión) no cuenta de más
const KEEP_DAYS = 14;
const MAX_APPS = 60;
const MIN_SUMMARY_MS = 10 * 60 * 1000;
const HOURS = [0, 19, 20, 21, 22, 23];

const CATEGORY = { code: 'Programando', study: 'Estudiando', browse: 'Navegando', design: 'Diseñando', chat: 'Chateando', game: 'Jugando' };
// Procesos del sistema que no son «una app que usas».
const SKIP = new Set(['', 'lockapp', 'searchhost', 'searchapp', 'shellexperiencehost', 'startmenuexperiencehost', 'notch', 'electron', 'applicationframehost']);

const cleanText = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '';
const procKey = (value) => cleanText(value, 80).replace(/\.exe$/i, '').toLowerCase();

function localDate(ms) {
  const date = new Date(ms);
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** { key, label } de la app de delante, o null si no cuenta. */
function appOf(message) {
  const key = procKey(message?.rawName);
  if (SKIP.has(key)) return null;
  const label = cleanText(message?.appName, 40) || key.charAt(0).toUpperCase() + key.slice(1);
  return { key, label };
}

function newState() {
  return { days: {}, current: null, lastTick: 0, lastSummary: '' };
}

/**
 * Un tic (cada 30 s). Suma el tiempo desde el tic anterior a la app de delante,
 * si no llevas más de 2 min sin tocar nada.
 */
function tick(state, now, idleSeconds, { isGame } = {}) {
  const last = state.lastTick;
  state.lastTick = now;
  if (!last || now <= last || !state.current) return 0;
  if (idleSeconds >= IDLE_LIMIT_S) return 0;
  const step = Math.min(now - last, MAX_STEP_MS);
  const date = localDate(now);
  const day = state.days[date] || (state.days[date] = { apps: {} });
  const { key, label } = state.current;
  if (!day.apps[key] && Object.keys(day.apps).length >= MAX_APPS) return 0;
  const entry = day.apps[key] || (day.apps[key] = { label, ms: 0, kind: categorize(key, { isGame }) || '' });
  entry.label = label;
  entry.ms += step;
  return step;
}

function formatDuration(ms) {
  const minutes = Math.round(Math.max(0, ms) / 60000);
  if (minutes < 1) return 'menos de 1 min';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${String(rest).padStart(2, '0')} min` : `${hours} h`;
}

/** Totales de un día: apps ordenadas y tiempo por tipo. */
function summarize(day) {
  const apps = Object.entries(day?.apps || {})
    .map(([key, entry]) => ({ key, label: entry.label || key, ms: Math.max(0, Number(entry.ms) || 0), kind: entry.kind || '' }))
    .filter(app => app.ms >= 30 * 1000)
    .sort((a, b) => b.ms - a.ms);
  const total = apps.reduce((sum, app) => sum + app.ms, 0);
  const byKind = {};
  for (const app of apps) if (app.kind) byKind[app.kind] = (byKind[app.kind] || 0) + app.ms;
  const kinds = Object.entries(byKind).map(([kind, ms]) => ({ kind, label: CATEGORY[kind], ms })).sort((a, b) => b.ms - a.ms);
  return { total, apps, kinds };
}

function list(items) {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} y ${items.at(-1)}`;
}

/** El aviso de la noche, en dos frases. */
function nightText(summary) {
  const top = summary.apps.slice(0, 3).map(app => `${app.label} ${formatDuration(app.ms)}`);
  const lines = [`Hoy pasaste ${formatDuration(summary.total)} con el PC. Lo que más: ${list(top)}.`];
  const kind = summary.kinds[0];
  if (kind && kind.ms >= 0.3 * summary.total) lines.push(`Sobre todo ${kind.label.toLowerCase()} (${formatDuration(kind.ms)}).`);
  return lines.join(' ');
}

/** Lo mismo en datos sueltos, para las columnas de la isla. */
function nightDetail(summary) {
  return { total: formatDuration(summary.total), apps: summary.apps.slice(0, 2).map(app => ({ label: app.label, time: formatDuration(app.ms) })) };
}

/** ¿Toca el resumen? A partir de la hora elegida, una vez al día y si hubo uso. */
function shouldSummarize(state, now, hour) {
  if (!HOURS.includes(hour) || hour === 0) return false;
  const date = new Date(now);
  if (date.getHours() < hour) return false;
  const today = localDate(now);
  if (state.lastSummary === today) return false;
  return summarize(state.days[today]).total >= MIN_SUMMARY_MS;
}

/** Los últimos 7 días (para las barras de la Casa), del más viejo a hoy. */
function week(state, now) {
  const letters = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
  return Array.from({ length: 7 }, (_, index) => {
    const ms = now - (6 - index) * 24 * 3600 * 1000;
    const date = localDate(ms);
    return { date, letter: letters[new Date(ms).getDay()], ms: summarize(state.days[date]).total };
  });
}

/** Borra lo de hace más de 14 días. */
function prune(state, now) {
  const keep = new Set(Array.from({ length: KEEP_DAYS }, (_, index) => localDate(now - index * 24 * 3600 * 1000)));
  for (const date of Object.keys(state.days)) if (!keep.has(date)) delete state.days[date];
}

/** dia.json revisado. */
function cleanStored(raw, now) {
  const state = newState();
  for (const [date, day] of Object.entries(raw?.days || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !day || typeof day.apps !== 'object') continue;
    const apps = {};
    for (const [key, entry] of Object.entries(day.apps).slice(0, MAX_APPS)) {
      const cleanKey = procKey(key);
      const ms = Number(entry?.ms);
      if (!cleanKey || !Number.isFinite(ms) || ms <= 0) continue;
      apps[cleanKey] = { label: cleanText(entry.label, 40) || cleanKey, ms: Math.min(ms, 24 * 3600 * 1000), kind: Object.hasOwn(CATEGORY, entry.kind) ? entry.kind : '' };
    }
    state.days[date] = { apps };
  }
  state.lastSummary = /^\d{4}-\d{2}-\d{2}$/.test(raw?.lastSummary) ? raw.lastSummary : '';
  prune(state, now);
  return state;
}

module.exports = {
  IDLE_LIMIT_S, HOURS, CATEGORY, localDate, appOf, newState, tick, formatDuration, summarize, nightText, nightDetail, shouldSummarize, week, prune, cleanStored,
};
