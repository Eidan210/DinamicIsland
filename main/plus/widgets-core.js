'use strict';

// =============================================================================
//  main/plus/widgets-core.js — Widgets en el escritorio (Premium), la lógica
// -----------------------------------------------------------------------------
//  Una columna de tarjetas en una esquina del escritorio: la hora, el clima,
//  tus tareas, la canción y el Focus. Quedan debajo de tus ventanas, como
//  los widgets de macOS. Solo muestran; no se puede escribir en ellos.
//  Sin Electron: lo prueba test/plus-tanda-f.test.js.
// =============================================================================

const ITEMS = ['clock', 'weather', 'tasks', 'music', 'focus'];
const CORNERS = ['top-right', 'bottom-right', 'top-left', 'bottom-left'];
const WIDTH = 272;
const MARGIN = 24;
const GAP = 12;
const HEIGHTS = { clock: 112, weather: 132, tasks: 152, music: 92, focus: 92 };

function cleanItems(raw) {
  if (!Array.isArray(raw)) return [...ITEMS];
  const out = [];
  for (const item of raw) if (ITEMS.includes(item) && !out.includes(item)) out.push(item);
  return out;
}

function cleanCorner(raw) {
  return CORNERS.includes(raw) ? raw : 'top-right';
}

/** Alto de la columna con estas tarjetas. */
function columnHeight(items) {
  const list = cleanItems(items);
  if (!list.length) return 0;
  return list.reduce((sum, item) => sum + HEIGHTS[item], 0) + GAP * (list.length - 1) + 16;
}

/** Dónde va la ventana dentro del área útil de la pantalla. */
function widgetBounds(workArea, corner, items) {
  const area = workArea || { x: 0, y: 0, width: 1280, height: 720 };
  const height = Math.min(columnHeight(items), Math.max(120, area.height - MARGIN * 2));
  const width = WIDTH + 16;
  const right = cleanCorner(corner).endsWith('right');
  const bottom = cleanCorner(corner).startsWith('bottom');
  // Arriba dejamos sitio para la isla, que vive en el borde superior.
  const top = area.y + MARGIN + 48;
  return {
    x: Math.round(right ? area.x + area.width - width - MARGIN : area.x + MARGIN),
    y: Math.round(bottom ? area.y + area.height - height - MARGIN : top),
    width, height,
  };
}

const pad = n => String(n).padStart(2, '0');
const plain = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function clockCard(now, hour12) {
  let hours = now.getHours();
  let suffix = '';
  if (hour12) { suffix = hours >= 12 ? 'p. m.' : 'a. m.'; hours = hours % 12 || 12; }
  const date = now.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
  return { kind: 'clock', time: `${hour12 ? hours : pad(hours)}:${pad(now.getMinutes())}`, suffix, date: date.charAt(0).toUpperCase() + date.slice(1) };
}

/** El cielo para los fondos según el clima (igual que renderer/modules/plus-weather-scene.js). */
function skyFor(weather, hour) {
  if (!weather || weather.enabled === false || weather.temp === '--') return null;
  const icon = String(weather.icon || '');
  const label = String(weather.label || '').toLowerCase();
  let sky = 'cloudy';
  if (icon === 'thunder') sky = 'storm';
  else if (icon === 'rain') sky = 'rain';
  else if (icon === 'snow') sky = 'snow';
  else if (label.includes('niebla')) sky = 'fog';
  else if (icon === 'sun') sky = 'clear';
  else if (icon === 'cloud-sun') sky = 'partly';
  return { sky, night: hour < 6 || hour >= 19 };
}

/** El icono del widget: el del clima, con luna de noche si está despejado. */
function weatherIcon(weather, hour) {
  const raw = plain(weather.icon, 20);
  const icon = { thunder: 'storm', 'cloud-sun': 'cloud' }[raw] || raw || 'cloud';
  if ((raw === 'sun' || raw === 'cloud-sun') && (hour < 6 || hour >= 19)) return 'moon';
  return icon;
}

function weatherCard(weather, now = new Date(), scenes = true) {
  if (!weather || weather.enabled === false) return { kind: 'weather', empty: 'Activa el clima en Ajustes' };
  const temp = Number(weather.temp);
  return {
    kind: 'weather',
    temp: Number.isFinite(temp) ? `${Math.round(temp)}°` : '--°',
    label: plain(weather.label, 40),
    city: plain(weather.city, 40),
    range: Number.isFinite(Number(weather.min)) && Number.isFinite(Number(weather.max)) ? `Máx. ${Math.round(weather.max)}° · Mín. ${Math.round(weather.min)}°` : '',
    icon: weatherIcon(weather, now.getHours()),
    ...(scenes ? { scene: skyFor(weather, now.getHours()) } : {}),
  };
}

function tasksCard(tasks) {
  const active = (tasks?.tasks || []).filter(task => task && !task.completed);
  return {
    kind: 'tasks',
    items: active.slice(0, 3).map(task => ({ text: plain(task.text, 60), urgent: task.priority === 'urgent' })),
    more: Math.max(0, active.length - 3),
    empty: active.length ? '' : 'Nada pendiente',
  };
}

function musicCard(music) {
  if (!music || !music.title || music.status === 'none') return { kind: 'music', empty: 'Nada sonando' };
  return { kind: 'music', title: plain(music.title, 60), artist: plain(music.artist, 60), playing: music.status === 'playing' };
}

function focusCard(pomodoro) {
  const done = Number(pomodoro?.completedToday) || 0;
  if (pomodoro && (pomodoro.status === 'running' || pomodoro.status === 'paused') && Number.isFinite(pomodoro.remainingMs)) {
    const secs = Math.max(0, Math.ceil(pomodoro.remainingMs / 1000));
    const total = Number(pomodoro.durationMs) > 0 ? pomodoro.durationMs : 25 * 60_000;
    return {
      kind: 'focus', time: `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`, paused: pomodoro.status === 'paused',
      progress: Math.max(0, Math.min(1, 1 - pomodoro.remainingMs / total)),
      detail: pomodoro.status === 'paused' ? 'En pausa' : pomodoro.phase === 'break' ? 'Descanso' : 'Concentrado',
    };
  }
  return { kind: 'focus', empty: done ? `${done} ${done === 1 ? 'sesión' : 'sesiones'} hoy` : 'Sin Focus todavía hoy' };
}

/** Lo que pinta la ventana de widgets, ya limpio. */
function widgetsView({ items, now = new Date(), hour12 = false, weather = null, tasks = null, music = null, pomodoro = null, scenes = true } = {}) {
  const make = { clock: () => clockCard(now, hour12), weather: () => weatherCard(weather, now, scenes), tasks: () => tasksCard(tasks), music: () => musicCard(music), focus: () => focusCard(pomodoro) };
  return { cards: cleanItems(items).map(item => make[item]()) };
}

module.exports = { skyFor, ITEMS, CORNERS, WIDTH, HEIGHTS, cleanItems, cleanCorner, columnHeight, widgetBounds, widgetsView };
