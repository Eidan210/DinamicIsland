// =============================================================================
//  renderer/modules/plus-weather-scene.js — Fondos según el clima (Michi Premium)
// -----------------------------------------------------------------------------
//  El widget Clima de Inicio lleva el cielo de ahora (weather-scenes.css):
//  pone data-sky y data-night y tres capas decorativas. Usa el mismo clima que
//  el widget (Open-Meteo, guardado 15 min en el proceso principal).
// =============================================================================

import { state } from './state.js';

const REFRESH_MS = 15 * 60 * 1000;

/** El cielo que toca: icono del clima, su texto y la hora local. */
export function skyFor(weather, hour = new Date().getHours()) {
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

/** Pone o quita el cielo en un elemento, creando nodos uno a uno. */
export function paintSky(element, scene) {
  if (!element) return;
  let layer = element.querySelector(':scope > .sky');
  if (!scene) {
    delete element.dataset.sky;
    delete element.dataset.night;
    layer?.remove();
    return;
  }
  if (!layer) {
    layer = document.createElement('span');
    layer.className = 'sky';
    layer.setAttribute('aria-hidden', 'true');
    for (const name of ['sky-a', 'sky-b', 'sky-c']) {
      const part = document.createElement('i');
      part.className = name;
      layer.append(part);
    }
    element.prepend(layer);
  }
  element.dataset.sky = scene.sky;
  element.dataset.night = String(scene.night);
}

/** El icono que va con ese cielo (los del widget: sol, luna, nube, lluvia, tormenta). */
export function iconFor(scene) {
  if (!scene) return 'i-w-weather';
  if (scene.sky === 'storm') return 'i-w-storm';
  if (scene.sky === 'rain') return 'i-w-rain';
  if (scene.sky === 'clear' || scene.sky === 'partly') return scene.night ? 'i-w-moon' : 'i-w-weather';
  return 'i-w-cloud';
}

export function initPlusWeatherScene() {
  const widget = document.getElementById('home-weather');
  const api = window.notch?.weather;
  if (!widget || !api?.get) return null;
  let weather = null;

  function paint() {
    const on = state.settings?.weather && state.settings?.weatherScenes !== false;
    const scene = on ? skyFor(weather) : null;
    paintSky(widget, scene);
    document.getElementById('home-weather-icon')?.setAttribute('href', `#${iconFor(scene)}`);
  }

  async function refresh() {
    if (state.settings?.weather && state.settings?.weatherScenes !== false) {
      weather = await api.get().catch(() => null);
    }
    paint();
  }

  window.notch.onSettingsChange?.(() => { void refresh(); });
  setInterval(() => { void refresh(); }, REFRESH_MS);
  // La noche llega sin que cambie el clima: repinta cada 10 minutos.
  setInterval(paint, 10 * 60 * 1000);
  void refresh();
  return { refresh };
}
