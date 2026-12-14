// =============================================================================
//  renderer/widgets/month.js — Widget Mes: cuánto queda y qué tienes
// -----------------------------------------------------------------------------
//  1x1: un punto por día del mes (los pasados apagados, hoy en color) y
//       «Quedan N días».
//  2x1: el calendario del mes con una marca en los días que tienen eventos
//       y, al lado, tus dos próximos eventos.
//  Los eventos son los de la Agenda (calendario conectado y horario semanal).
// =============================================================================

import { $, setText } from '../modules/utils.js';
import { onClockTick } from '../modules/clock.js';

const widget = $('home-month');
const grid = $('home-month-grid');
const titleEl = $('home-month-title');
const leftEl = $('home-month-left');
const listEl = $('home-month-events');

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

const pad = (value) => String(value).padStart(2, '0');
const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** El mes de `now` con sus días y los próximos eventos (sin DOM, para probarlo). */
export function monthModel(now, events = [], upcomingCount = 2) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = now.getDate();
  const first = new Date(year, month, 1).getDay(); // 0 = domingo
  const prefix = `${year}-${pad(month + 1)}-`;
  const list = Array.isArray(events) ? events.filter((event) => event && typeof event.date === 'string' && typeof event.title === 'string') : [];
  const withEvents = new Set(list.filter((event) => event.date.startsWith(prefix)).map((event) => Number(event.date.slice(8, 10))));
  const nowMs = now.getTime();
  const todayKey = dateKey(now);
  const upcoming = list
    .filter((event) => (event.allDay ? event.date >= todayKey : Number(event.endMs || event.startMs) > nowMs))
    .sort((a, b) => (a.date === b.date ? (a.startMs || 0) - (b.startMs || 0) : a.date.localeCompare(b.date)))
    .slice(0, upcomingCount)
    .map((event) => {
      const [, m, d] = event.date.split('-').map(Number);
      const day = event.date === todayKey ? 'Hoy' : `${d} ${MONTHS[m - 1].slice(0, 3)}`;
      return { title: event.title.slice(0, 80), when: event.allDay ? day : `${day} · ${event.time}` };
    });
  return {
    name: MONTHS[month],
    year,
    daysInMonth,
    daysLeft: daysInMonth - today,
    leading: (first + 6) % 7, // huecos antes del día 1 con la semana empezando en lunes
    days: Array.from({ length: daysInMonth }, (_, index) => {
      const day = index + 1;
      return { day, state: day < today ? 'past' : day === today ? 'today' : 'future', hasEvent: withEvents.has(day) };
    }),
    upcoming,
  };
}

export function daysLeftText(daysLeft) {
  if (daysLeft <= 0) return 'Último día del mes';
  return daysLeft === 1 ? 'Queda 1 día' : `Quedan ${daysLeft} días`;
}

let events = [];
let drawn = '';

async function loadEvents() {
  try {
    const calendar = await window.notch?.calendar?.get?.();
    events = Array.isArray(calendar?.events) ? calendar.events : [];
  } catch {
    events = [];
  }
}

function cell(className, text = '') {
  const element = document.createElement('span');
  element.className = className;
  if (text) element.textContent = text;
  return element;
}

function render(now = new Date()) {
  if (!widget || !grid) return;
  const size = widget.dataset.size || '1x1';
  const model = monthModel(now, events);
  const key = `${size}|${dateKey(now)}|${model.days.map((day) => Number(day.hasEvent)).join('')}|${model.upcoming.map((event) => event.title + event.when).join('|')}`;
  if (key === drawn) return;
  drawn = key;
  widget.dataset.view = size === '2x1' ? 'calendar' : 'dots';
  setText(titleEl, model.name.charAt(0).toUpperCase() + model.name.slice(1));
  setText(leftEl, daysLeftText(model.daysLeft));
  const cells = [];
  if (size === '2x1') {
    for (const letter of WEEKDAYS) cells.push(cell('month-weekday', letter));
    for (let i = 0; i < model.leading; i++) cells.push(cell('month-day is-blank'));
    for (const day of model.days) {
      const element = cell(`month-day is-${day.state}${day.hasEvent ? ' has-event' : ''}`, String(day.day));
      if (day.hasEvent) element.title = 'Tiene eventos';
      cells.push(element);
    }
  } else {
    for (const day of model.days) cells.push(cell(`month-dot is-${day.state}`));
  }
  grid.replaceChildren(...cells);
  grid.setAttribute('aria-label', `${model.name}: día ${model.days.find((day) => day.state === 'today')?.day} de ${model.daysInMonth}`);
  if (listEl) {
    listEl.replaceChildren(...(model.upcoming.length ? model.upcoming.map((event) => {
      const row = document.createElement('li');
      row.append(cell('month-event-when', event.when), cell('month-event-title', event.title));
      return row;
    }) : [Object.assign(document.createElement('li'), { className: 'month-event-empty', textContent: 'Sin eventos próximos' })]));
  }
}

export const monthWidget = {
  type: 'month',
  name: 'Mes',
  description: 'Los días que quedan y tu calendario con eventos',
  icon: 'i-w-week',
  accent: 'var(--accent)',
  sizes: ['1x1', '2x1'],
  goto: 'agenda',
  init() {
    void loadEvents().then(() => render());
    window.notch?.calendar?.onChange?.(() => { void loadEvents().then(() => render()); });
    onClockTick((now) => render(now));
  },
  render: () => render(),
  news: () => [],
};
