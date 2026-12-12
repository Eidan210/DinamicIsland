// =============================================================================
//  main/plus/xp-core.js — Niveles del Michi (Premium): la cuenta, sin Electron
// -----------------------------------------------------------------------------
//  El Michi gana experiencia con lo que ya haces en la isla: minutos de
//  enfoque, tareas terminadas, vasos de agua y commits (Michi con
//  personalidad). Hay un tope diario para que marcar y desmarcar una tarea no
//  regale puntos, y una racha de días seguidos.
// =============================================================================

'use strict';

const DAILY_CAP = 300;
const MAX_KEYS = 200;
const REWARDS = Object.freeze({ focus: 1, task: 10, water: 3, commit: 5 });
const TITLES = [
  [20, 'Michi leyenda'],
  [12, 'Michi maestro'],
  [8, 'Michi constante'],
  [5, 'Michi enfocado'],
  [3, 'Michi aprendiz'],
  [1, 'Gatito curioso'],
];

/** XP total que hace falta para llegar a un nivel (nivel 1 = 0, 2 = 50, 3 = 150…). */
function threshold(level) {
  const n = Math.max(1, Math.floor(level));
  return 25 * n * (n - 1);
}

function levelFor(xp) {
  const total = Math.max(0, Math.floor(Number(xp) || 0));
  let level = 1;
  while (threshold(level + 1) <= total && level < 999) level += 1;
  const from = threshold(level);
  const to = threshold(level + 1);
  return { level, xp: total, into: total - from, needed: to - from, progress: (total - from) / (to - from), title: titleFor(level) };
}

function titleFor(level) {
  return (TITLES.find(([min]) => level >= min) || TITLES[TITLES.length - 1])[1];
}

function dayKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function previousDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - 1));
}

function normalize(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const day = typeof s.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.day) ? s.day : '';
  return {
    xp: Math.max(0, Math.floor(Number(s.xp) || 0)),
    day,
    today: Math.max(0, Math.floor(Number(s.today) || 0)),
    keys: Array.isArray(s.keys) ? s.keys.filter((k) => typeof k === 'string').slice(-MAX_KEYS) : [],
    streak: Math.max(0, Math.floor(Number(s.streak) || 0)),
    lastActive: typeof s.lastActive === 'string' ? s.lastActive : '',
  };
}

/**
 * Suma experiencia. `amount` es cuántas unidades (minutos, tareas, vasos).
 * `key` evita contar dos veces lo mismo en el día (p. ej. la misma tarea).
 */
function award(raw, { reason, amount = 1, key = '', now = Date.now() } = {}) {
  const state = normalize(raw);
  const before = levelFor(state.xp).level;
  const per = REWARDS[reason];
  if (!per) return { state, gained: 0, leveledUp: false, level: before };
  const today = dayKey(now);
  if (state.day !== today) { state.day = today; state.today = 0; state.keys = []; }
  if (key && state.keys.includes(key)) return { state, gained: 0, leveledUp: false, level: before };
  let gained = Math.max(0, Math.round(per * Math.min(240, Number(amount) || 0)));
  if (!gained) return { state, gained: 0, leveledUp: false, level: before };
  let streakBonus = 0;
  if (state.lastActive !== today) {
    state.streak = state.lastActive === previousDay(today) ? state.streak + 1 : 1;
    state.lastActive = today;
    if (state.streak > 1) streakBonus = 5 * Math.min(state.streak, 7);
  }
  gained = Math.min(gained + streakBonus, DAILY_CAP - state.today);
  if (gained <= 0) return { state, gained: 0, leveledUp: false, level: before };
  state.xp += gained;
  state.today += gained;
  if (key) state.keys = [...state.keys, key].slice(-MAX_KEYS);
  const level = levelFor(state.xp).level;
  return { state, gained, leveledUp: level > before, level };
}

function describe(raw) {
  const state = normalize(raw);
  return { ...levelFor(state.xp), today: state.today, dailyCap: DAILY_CAP, streak: state.streak };
}

function levelUpMessage(level) {
  return { title: `El Michi subió al nivel ${level}`, text: `Ahora es «${titleFor(level)}». Sigue así` };
}

module.exports = { DAILY_CAP, REWARDS, threshold, levelFor, titleFor, dayKey, normalize, award, describe, levelUpMessage };
