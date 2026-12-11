// =============================================================================
//  main/plus/summary-core.js — Resumen al encender (Premium), la lógica
// -----------------------------------------------------------------------------
//  Junta en un aviso corto lo del día: el tiempo, lo que tienes en la agenda
//  hoy y las tareas pendientes. Una vez al día (desde las 5:00).
//  Sin Electron: lo prueba test/plus-tanda3.test.js.
// =============================================================================

'use strict';

function greeting(hour) {
  if (hour >= 5 && hour < 12) return 'Buenos días';
  if (hour >= 12 && hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

function localDate(date) {
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** ¿Toca el resumen? Una vez por día, y no de madrugada. */
function shouldShow({ lastDate, now }) {
  return now.getHours() >= 5 && lastDate !== localDate(now);
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * @param {{now:Date, weather?:object, events?:object[], tasks?:object[]}} input
 * @returns {{title:string, text:string, parts:string[]}}
 */
function buildSummary({ now, weather, events = [], tasks = [] }) {
  const parts = [];
  if (weather && weather.enabled !== false && Number.isFinite(Number(weather.temp)) && !weather.error) {
    parts.push(`${Math.round(Number(weather.temp))} °C${weather.label ? `, ${String(weather.label).toLowerCase()}` : ''}`);
  }
  const today = localDate(now);
  const left = events.filter(event => event && event.date === today && (event.allDay || !(event.endMs < now.getTime())));
  if (left.length) {
    const first = left.find(event => !event.allDay && event.startMs >= now.getTime()) || left[0];
    const when = first.allDay ? 'todo el día' : `a las ${first.time}`;
    parts.push(`${plural(left.length, 'evento hoy', 'eventos hoy')}: «${clip(String(first.title || 'Evento'), 28)}» ${when}`);
  } else {
    parts.push('Agenda libre hoy');
  }
  const open = tasks.filter(task => task && !task.completed);
  if (open.length) {
    const urgent = open.filter(task => task.priority === 'urgent').length;
    parts.push(`${plural(open.length, 'tarea pendiente', 'tareas pendientes')}${urgent ? ` (${urgent} urgente${urgent === 1 ? '' : 's'})` : ''}`);
  }
  return { title: greeting(now.getHours()), text: parts.join(' · '), parts };
}

module.exports = { greeting, localDate, shouldShow, buildSummary };
