// =============================================================================
//  main/focus-insights.js — Estadísticas semanales de Focus (sin Electron)
// -----------------------------------------------------------------------------
//  A partir de focus.json (minutos por día y, desde esta versión, por hora):
//    • barras de lunes a domingo de esta semana,
//    • total y comparación con la semana anterior,
//    • racha de días seguidos con Focus,
//    • la hora del día con más minutos en las últimas 4 semanas.
// =============================================================================

'use strict';

const DAY_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const HOURLY_KEEP_DAYS = 60;

const pad2 = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const addDays = (d, days) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const minutesOf = (history, key) => Math.max(0, Number(history?.[key]) || 0);

function mondayOf(d) {
  const offset = (d.getDay() + 6) % 7;
  return addDays(d, -offset);
}

/** Suma los minutos de un bloque a su hora (el bloque termina en `end`). */
function addHourly(hourly, minutes, end = new Date()) {
  const next = hourly && typeof hourly === 'object' ? { ...hourly } : {};
  let remaining = Math.max(1, Math.round(Number(minutes) || 0));
  let cursor = new Date(end.getTime() - remaining * 60000);
  while (remaining > 0) {
    const key = dateKey(cursor);
    const hour = cursor.getHours();
    const untilNextHour = 60 - cursor.getMinutes();
    const chunk = Math.min(remaining, untilNextHour);
    const day = { ...(next[key] || {}) };
    day[hour] = (Number(day[hour]) || 0) + chunk;
    next[key] = day;
    remaining -= chunk;
    cursor = new Date(cursor.getTime() + chunk * 60000);
  }
  return pruneHourly(next, end);
}

function pruneHourly(hourly, now = new Date()) {
  const oldest = dateKey(addDays(now, -HOURLY_KEEP_DAYS));
  return Object.fromEntries(Object.entries(hourly || {}).filter(([key]) => key >= oldest));
}

function computeInsights({ history = {}, hourly = {}, dailyTargetMinutes = 120 } = {}, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = mondayOf(today);
  const week = DAY_LABELS.map((label, index) => {
    const day = addDays(monday, index);
    const key = dateKey(day);
    return { date: key, label, minutes: minutesOf(history, key), isToday: key === dateKey(today), isFuture: day > today };
  });
  const weekTotal = week.reduce((sum, day) => sum + day.minutes, 0);

  // Semana anterior hasta el mismo día, para comparar justo.
  const daysSoFar = (today.getDay() + 6) % 7 + 1;
  let previousTotal = 0;
  let previousSameDays = 0;
  for (let index = 0; index < 7; index++) {
    const minutes = minutesOf(history, dateKey(addDays(monday, index - 7)));
    previousTotal += minutes;
    if (index < daysSoFar) previousSameDays += minutes;
  }
  const change = previousSameDays > 0 ? Math.round(((weekTotal - previousSameDays) / previousSameDays) * 100) : null;

  // Racha: días seguidos con Focus hasta hoy (si hoy aún no hay, cuenta desde ayer).
  let streak = 0;
  let cursor = minutesOf(history, dateKey(today)) > 0 ? today : addDays(today, -1);
  while (minutesOf(history, dateKey(cursor)) > 0 && streak < 3650) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }

  // Mejor hora: más minutos acumulados en las últimas 28 jornadas.
  const byHour = new Array(24).fill(0);
  const since = dateKey(addDays(today, -27));
  for (const [key, hours] of Object.entries(hourly || {})) {
    if (key < since || key > dateKey(today) || !hours || typeof hours !== 'object') continue;
    for (const [hour, minutes] of Object.entries(hours)) {
      const index = Number(hour);
      if (Number.isInteger(index) && index >= 0 && index < 24) byHour[index] += Math.max(0, Number(minutes) || 0);
    }
  }
  const bestMinutes = Math.max(...byHour);
  const bestHour = bestMinutes > 0 ? byHour.indexOf(bestMinutes) : null;

  return {
    week,
    weekTotal,
    previousTotal,
    previousSameDays,
    change,
    streak,
    bestHour,
    bestHourMinutes: bestMinutes,
    dailyTargetMinutes: Math.max(15, Number(dailyTargetMinutes) || 120),
    daysOnTarget: week.filter((day) => day.minutes >= Math.max(15, Number(dailyTargetMinutes) || 120)).length,
  };
}

module.exports = { addHourly, pruneHourly, computeInsights, dateKey };
