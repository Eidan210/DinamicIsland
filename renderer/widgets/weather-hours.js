// =============================================================================
//  renderer/widgets/weather-hours.js — Widget El tiempo por horas
// -----------------------------------------------------------------------------
//  Las próximas horas con su icono y temperatura (Open-Meteo, la misma
//  consulta que el widget Clima: no hace una conexión más). Si el clima está
//  apagado en Ajustes, no se conecta a nada.
// =============================================================================

import { $, setText } from '../modules/utils.js';
import { state } from '../modules/state.js';

const widget = $('home-weather-hours');
const row = $('home-weather-hours-row');
const cityEl = $('home-weather-hours-city');
const REFRESH = 15 * 60 * 1000;
const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = { sun: 'i-w-weather', 'cloud-sun': 'i-w-weather', cloud: 'i-w-cloud', rain: 'i-w-rain', snow: 'i-w-cloud', thunder: 'i-w-storm' };

let data = null;
let loadedAt = 0;
let context = null;

/** Las horas que se pintan: como mucho `count`, con su icono (luna de noche). */
export function hourCells(hours, count = 5) {
  if (!Array.isArray(hours)) return [];
  return hours
    .filter((hour) => hour && /^\d{2}$/.test(hour.hour) && Number.isFinite(hour.temp))
    .slice(0, count)
    .map((hour) => {
      const night = Number(hour.hour) < 6 || Number(hour.hour) >= 19;
      const icon = ICONS[hour.icon] || 'i-w-cloud';
      return { label: `${hour.hour}:00`, temp: `${Math.round(hour.temp)}°`, icon: night && icon === 'i-w-weather' ? 'i-w-moon' : icon };
    });
}

async function load(force = false) {
  if (!state.settings?.weather) { data = null; return render(); }
  if (!force && data && Date.now() - loadedAt < REFRESH) return render();
  try {
    data = await window.notch?.weather?.get?.();
    loadedAt = Date.now();
  } catch {
    // sin conexión: se queda lo último
  }
  render();
}

function render() {
  if (!widget || !row) return;
  if (!state.settings?.weather) {
    setText(cityEl, 'Activa el clima en Ajustes');
    row.replaceChildren();
    return;
  }
  setText(cityEl, data?.city || state.settings?.weatherCity || 'Clima');
  const cells = hourCells(data?.hours);
  if (!cells.length) {
    const empty = document.createElement('span');
    empty.className = 'hours-empty';
    empty.textContent = data ? 'Sin pronóstico por horas' : 'Cargando…';
    row.replaceChildren(empty);
    return;
  }
  row.replaceChildren(...cells.map((cell) => {
    const item = document.createElement('span');
    item.className = 'hours-item';
    item.dataset.icon = cell.icon;
    const label = document.createElement('span');
    label.className = 'hours-label';
    label.textContent = cell.label;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `#${cell.icon}`);
    svg.append(use);
    const temp = document.createElement('span');
    temp.className = 'hours-temp';
    temp.textContent = cell.temp;
    item.append(label, svg, temp);
    return item;
  }));
}

export const weatherHoursWidget = {
  type: 'weather-hours',
  name: 'Tiempo por horas',
  description: 'Las próximas horas, con Open-Meteo',
  icon: 'i-w-cloud',
  accent: '#38BDF8',
  sizes: ['2x1'],
  goto: null,
  init(ctx) {
    context = ctx || null;
    window.notch?.weather?.onChange?.((res) => { if (!res || res.enabled === false) return; data = res; loadedAt = Date.now(); render(); });
    if (context?.isVisible?.()) void load();
  },
  render() {
    if (context?.isVisible?.() && Date.now() - loadedAt > REFRESH) void load();
    else render();
  },
  news: () => [],
};
