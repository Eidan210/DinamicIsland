'use strict';

// =============================================================================
//  main/plus/streak-core.js — Racha de estudio (Premium), la lógica
// -----------------------------------------------------------------------------
//  Un día cuenta si haces al menos tu meta de Focus (25 min por defecto). La
//  racha son los días seguidos que la cumples; hoy no la rompe hasta que acaba.
//  Sale de las mismas cuentas de Focus de siempre (focus-stats.json): nada nuevo
//  se guarda fuera de tu PC.
//  Sin Electron: lo prueba test/plus-tanda-g.test.js.
// =============================================================================

const WEEKS = 15;
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const minutesOn = (history, key) => Math.max(0, Number(history?.[key]) || 0);

function cleanGoal(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(5, Math.min(240, n)) : 25;
}

function cleanHour(value) {
  const n = Math.round(Number(value));
  if (n === -1) return -1;
  return Number.isFinite(n) && n >= 0 && n <= 23 ? n : 19;
}

/** Racha actual, la mejor, si hoy ya cuenta y la cuadrícula de las últimas semanas. */
function computeStreak(history = {}, now = new Date(), goal = 25) {
  const target = cleanGoal(goal);
  const counts = key => minutesOn(history, key) >= target;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayMinutes = minutesOn(history, dayKey(today));
  const todayDone = todayMinutes >= target;

  let current = 0;
  for (let cursor = todayDone ? today : addDays(today, -1); counts(dayKey(cursor)) && current < 3650; cursor = addDays(cursor, -1)) current += 1;

  // La mejor: recorre los días con minutos, en orden.
  const keys = Object.keys(history || {}).filter(key => /^\d{4}-\d{2}-\d{2}$/.test(key) && counts(key)).sort();
  let best = 0;
  let run = 0;
  let previous = null;
  for (const key of keys) {
    const [y, m, d] = key.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    run = previous && dayKey(addDays(previous, 1)) === key ? run + 1 : 1;
    best = Math.max(best, run);
    previous = date;
  }
  best = Math.max(best, current);

  // Cuadrícula: columnas de lunes a domingo, la última es esta semana.
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  const start = addDays(monday, -7 * (WEEKS - 1));
  const weeks = [];
  for (let w = 0; w < WEEKS; w += 1) {
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const date = addDays(start, w * 7 + i);
      const key = dayKey(date);
      const minutes = minutesOn(history, key);
      const level = minutes <= 0 ? 0 : minutes < target ? 1 : minutes < target * 2 ? 2 : minutes < target * 4 ? 3 : 4;
      days.push({ date: key, minutes: Math.round(minutes), level, future: date > today, today: key === dayKey(today) });
    }
    weeks.push(days);
  }
  const studiedDays = Object.keys(history || {}).filter(key => /^\d{4}-\d{2}-\d{2}$/.test(key) && counts(key)).length;
  return { goal: target, current, best, todayDone, todayMinutes: Math.round(todayMinutes), left: Math.max(0, Math.ceil(target - todayMinutes)), studiedDays, weeks };
}

/** ¿Toca el recordatorio de la tarde? Solo si hay racha que perder y hoy aún no cuenta. */
function reminderDue(view, now, hour, remindedDay) {
  if (cleanHour(hour) < 0 || !view || view.current <= 0 || view.todayDone) return false;
  return now.getHours() >= cleanHour(hour) && remindedDay !== dayKey(now);
}

const days = n => `${n} ${n === 1 ? 'día' : 'días'}`;

function reminderNotice(view) {
  return {
    key: 'streak:reminder', kind: 'pomodoro', tone: 'info', alert: true,
    title: `Tu racha de ${days(view.current)} sigue viva`,
    text: `Te faltan ${view.left} min de Focus hoy para mantenerla.`,
  };
}

function celebrateNotice(view) {
  const record = view.current > 1 && view.current >= view.best;
  return {
    key: 'streak:today', kind: 'pomodoro', tone: 'success', alert: true,
    title: record ? `Nuevo récord: ${days(view.current)}` : `Racha de ${days(view.current)}`,
    text: view.current === 1 ? 'Hoy ya cuenta. Mañana empieza la racha.' : `Hoy ya cuenta. Tu mejor racha: ${days(view.best)}.`,
  };
}

module.exports = { WEEKS, dayKey, cleanGoal, cleanHour, computeStreak, reminderDue, reminderNotice, celebrateNotice };
