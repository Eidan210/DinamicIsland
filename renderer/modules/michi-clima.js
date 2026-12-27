// =============================================================================
//  renderer/modules/michi-clima.js — Michi según el clima
// -----------------------------------------------------------------------------
//  El proceso principal (main/weather.js) trae el tiempo de tu ciudad. Aquí se
//  decide cómo se viste Michi (paraguas, bufanda o gafas de sol), si se ve la luna
//  y qué dice la tarjeta al dejar el puntero sobre la isla (vendor/michi-isla.js:
//  «reposo» y «climaAbierto»). Sin datos, o si son viejos, Michi de siempre.
// =============================================================================

import { state } from './state.js';
import { refreshLienzo } from './michi-lienzo.js';

const COLD = 12; // menos de 12 °C: bufanda
const HOT = 28; // más de 28 °C y despejado: gafas de sol
const STALE_MS = 3 * 60 * 60 * 1000; // sin conexión tanto rato, lo guardado ya no vale

const degrees = (n) => `${Math.round(n)}°`.replace('-', '−');

/** '18' → «las 6» o «las 18», según cómo tengas el reloj. */
export function hourText(hour, hour12) {
  const h = Number(hour), shown = hour12 ? h % 12 || 12 : h;
  return `${shown === 1 ? 'la' : 'las'} ${shown}`;
}

const FALLING = { lluvia: 'llueve', nieve: 'nieva', tormenta: 'tormenta' };

/** «llueve hasta las 6», «lluvia a las 4», «llueve para rato» o nada. */
export function fallText(falls, hour12) {
  if (!falls?.kind || !FALLING[falls.kind]) return '';
  if (falls.from) return `${falls.kind} a ${hourText(falls.from, hour12)}`;
  return `${FALLING[falls.kind]} ${falls.until ? `hasta ${hourText(falls.until, hour12)}` : 'para rato'}`;
}

/** Lo que trae el proceso principal → lo que dibuja la isla (null: apagado, sin datos o demasiado viejos). */
export function skyData(weather, { hour12 = false, on = true, now = Date.now() } = {}) {
  const temp = Number(weather?.temp);
  if (!on || !weather || weather.enabled === false || weather.temp === '--' || !Number.isFinite(temp) || !(now - weather.updatedAt < STALE_MS)) return null;
  // lo que cae ahora («from» es lo que caerá más tarde)
  const falling = weather.falls && !weather.falls.from ? weather.falls.kind : '';
  const snow = falling === 'nieve', storm = falling === 'tormenta', rain = storm || falling === 'lluvia';
  const clear = weather.code === 0 || weather.code === 1, night = weather.night === true;
  const cold = temp < COLD, hot = temp > HOT && clear && !night;
  const range = Number.isFinite(Number(weather.max)) && Number.isFinite(Number(weather.min)) ? [`Máx ${degrees(weather.max)}`, `Mín ${degrees(weather.min)}`] : [];
  return {
    temp: degrees(temp),
    wear: rain ? 'paraguas' : snow || cold ? 'bufanda' : hot ? 'gafas' : undefined,
    rain, snow, storm,
    moon: clear && night,
    tone: falling || (clear && night ? 'noche' : hot ? 'calor' : cold ? 'frio' : clear && !night ? 'sol' : 'nubes'),
    title: [weather.city, weather.label].filter(Boolean).join(' · '),
    sub: [...range, fallText(weather.falls, hour12)].filter(Boolean).join(' · '),
  };
}

export function initMichiClima() {
  const api = window.notch?.weather;
  if (!api?.get) return;
  let last = null, expire = 0;
  const show = () => {
    clearTimeout(expire);
    const settings = state.settings || {};
    state.weather = last && Date.now() - last.updatedAt < STALE_MS ? last : null; // la tarjeta del Inicio
    state.sky = skyData(last, { hour12: settings.hour12 === true, on: settings.weather === true && settings.weatherMichi !== false });
    if (state.weather) expire = setTimeout(show, Math.max(1000, last.updatedAt + STALE_MS - Date.now() + 1000));
    refreshLienzo();
  };
  api.onChange?.((weather) => { last = weather; show(); });
  window.notch.onSettingsChange?.(show); // state.settings ya trae lo nuevo (main.js se apunta antes)
  // el proceso principal lo manda al arrancar; si la página tardó más en cargar, se le pide
  api.get().then((weather) => { if (!last) { last = weather; show(); } }).catch(() => {});
}
