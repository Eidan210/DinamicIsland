// =============================================================================
//  main/weather.js — Consulta de clima con Open-Meteo (opcional)
// -----------------------------------------------------------------------------
//  Solo se activa si el usuario pone "weather": true en settings.json.
//  No envía ningún dato personal ni clave de API: las coordenadas de la ciudad
//  y, al elegirla, su nombre (para saber dónde queda). Nunca usa la ubicación
//  de Windows.
//  Dispone de caché de 15 minutos, timeout de 10 s y 1 reintento.
//  Para que Michi se vista según el clima, se mira cada 30 minutos y al despertar
//  el equipo o la isla (startWeather); la página recibe «weather:changed».
// =============================================================================

'use strict';

const https = require('node:https');
const config = require('./config');
const core = require('./weather-core');

const CACHE_MS = 15 * 60 * 1000; // 15 minutos
const TIMEOUT_MS = 10000; // 10 segundos
const EVERY_MS = 30 * 60 * 1000; // con la isla en reposo
const RETRY_MS = [60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000]; // sin conexión: cada vez se espera más
const ASK_MS = 9000;
const WAKE_MS = 5000; // al despertar, la red tarda unos segundos en volver

let cachedWeather = null;
let lastFetchTime = 0;
let cachedFor = ''; // la ciudad y las coordenadas de lo guardado
let pending = null; // la consulta en marcha ({ key, promise }): quien pregunte mientras tanto espera a la misma

// Códigos WMO de Open-Meteo traducidos al español y asociados a icono local
const WEATHER_CODES = {
  0: { label: 'Despejado', icon: 'sun' },
  1: { label: 'Cielo despejado', icon: 'sun' },
  2: { label: 'Parcialmente nublado', icon: 'cloud-sun' },
  3: { label: 'Nublado', icon: 'cloud' },
  45: { label: 'Niebla', icon: 'cloud' },
  48: { label: 'Niebla con escarcha', icon: 'cloud' },
  51: { label: 'Llovizna ligera', icon: 'rain' },
  53: { label: 'Llovizna moderada', icon: 'rain' },
  55: { label: 'Llovizna densa', icon: 'rain' },
  56: { label: 'Llovizna helada', icon: 'rain' },
  57: { label: 'Llovizna helada densa', icon: 'rain' },
  61: { label: 'Lluvia leve', icon: 'rain' },
  63: { label: 'Lluvia moderada', icon: 'rain' },
  65: { label: 'Lluvia intensa', icon: 'rain' },
  66: { label: 'Lluvia helada leve', icon: 'rain' },
  67: { label: 'Lluvia helada fuerte', icon: 'rain' },
  71: { label: 'Nieve leve', icon: 'snow' },
  73: { label: 'Nieve moderada', icon: 'snow' },
  75: { label: 'Nieve intensa', icon: 'snow' },
  77: { label: 'Granizo', icon: 'snow' },
  80: { label: 'Chubascos leves', icon: 'rain' },
  81: { label: 'Chubascos moderados', icon: 'rain' },
  82: { label: 'Chubascos violentos', icon: 'rain' },
  85: { label: 'Chubascos de nieve', icon: 'snow' },
  86: { label: 'Nevadas fuertes', icon: 'snow' },
  95: { label: 'Tormenta eléctrica', icon: 'thunder' },
  96: { label: 'Tormenta con granizo leve', icon: 'thunder' },
  99: { label: 'Tormenta con granizo fuerte', icon: 'thunder' },
};

function describeWeatherCode(code) {
  return WEATHER_CODES[code] || { label: 'Parcialmente nublado', icon: 'cloud-sun' };
}

function fetchJson(url, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Michi-DynamicIsland/0.15' } }, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        raw += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch (err) {
          reject(err);
        }
      });
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error('Timeout de conexión'));
    });

    req.on('error', reject);
  });
}

async function fetchWithRetry(url, retries = 1) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetchJson(url);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/**
 * Las próximas horas (como mucho `count`) a partir de la hora actual del sitio.
 * Open-Meteo da las horas en la hora local del sitio ("2026-12-14T18:00"), igual
 * que current.time, así que basta compararlas como texto.
 */
function parseHours(data, count = 6) {
  const times = data?.hourly?.time;
  const temps = data?.hourly?.temperature_2m;
  const codes = data?.hourly?.weather_code;
  if (!Array.isArray(times) || !Array.isArray(temps)) return [];
  const nowText = String(data?.current?.time || '');
  const nowHour = /^\d{4}-\d{2}-\d{2}T\d{2}/.test(nowText) ? nowText.slice(0, 13) : '';
  const hours = [];
  for (let i = 0; i < times.length && hours.length < count; i++) {
    const time = String(times[i] || '');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time) || (nowHour && time.slice(0, 13) <= nowHour)) continue;
    const temp = Number(temps[i]);
    if (!Number.isFinite(temp)) continue;
    const code = Number(codes?.[i]);
    hours.push({ hour: time.slice(11, 13), temp: Math.round(temp), icon: describeWeatherCode(Number.isFinite(code) ? code : 0).icon });
  }
  return hours;
}

// ---------- La ciudad ----------

// Sin ciudad de fábrica: hasta que la elijas no se pide el clima de ningún sitio
const cityOf = (settings) => String(settings.weatherCity || '').trim();
const OLD_SPOT = [7.1193, -73.1227]; // el centro de Bucaramanga, que antes venía puesto en todas las instalaciones
const hasSpot = (settings) => [settings.weatherLat, settings.weatherLon].every((v) => typeof v === 'number' && Number.isFinite(v));
const isOldSpot = (settings) => settings.weatherLat === OLD_SPOT[0] && settings.weatherLon === OLD_SPOT[1];

/** ¿Las coordenadas guardadas son las de otra ciudad? (se cambió el nombre y todavía no se ha buscado dónde queda) */
function needsPlace(settings) {
  const city = cityOf(settings);
  if (settings.weatherPlace) return settings.weatherPlace !== city;
  return !hasSpot(settings) || (isOldSpot(settings) && city !== 'Bucaramanga'); // coordenadas escritas a mano en settings.json: valen
}

/** Las ciudades que se llaman así, primero la más probable. Lanza si no hay conexión. */
async function searchPlaces(text) {
  const { name, hints } = core.splitQuery(text);
  if (name.length < 2) return [];
  const data = await fetchWithRetry(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=${hints.length ? 20 : 8}&language=es&format=json`, 1);
  return core.rankPlaces(core.parsePlaces(data, 20), hints).slice(0, 5);
}

function saveValues(values) {
  const ok = config.saveSettings(values) !== false;
  // ya, sin esperar a que se relea el archivo
  try { const { state } = require('./state'); if (ok && state.settings) state.settings = config.validateSettings({ ...state.settings, ...values }); } catch {}
  return ok;
}

/** Elige una de las ciudades encontradas. */
function setPlace(item) {
  const place = core.cleanPlace(item);
  if (!place) return { ok: false };
  const ok = saveValues({ weatherCity: place.name, weatherLat: place.lat, weatherLon: place.lon, weatherPlace: place.name, weatherAsked: true });
  if (ok) { forget(); void tick(true); }
  return { ok, place };
}

/**
 * La ciudad que se escribió en Ajustes: busca dónde queda y guarda la primera.
 * @returns {Promise<{ok:boolean, reason?:'offline'|'unknown', place?:object, places?:object[]}>}
 */
async function setCity(text) {
  let places;
  try { places = await searchPlaces(text); } catch { return { ok: false, reason: 'offline' }; }
  if (!places.length) return { ok: false, reason: 'unknown' };
  return { ...setPlace(places[0]), places };
}

/**
 * La bienvenida enseña tu ciudad y su clima mientras la escribes. No guarda nada: eso pasa al darle a «Seguir» (setPlace).
 * @param {string|object} query lo escrito, o una de las ciudades ya encontradas
 * @returns {Promise<{ok:boolean, reason?:'offline'|'unknown', places?:object[], weather?:object|null}>}
 */
async function peek(query) {
  let places = [core.cleanPlace(query)].filter(Boolean);
  if (!places.length) {
    try { places = await searchPlaces(String(query ?? '').slice(0, 80)); } catch { return { ok: false, reason: 'offline' }; }
  }
  if (!places.length) return { ok: false, reason: 'unknown' };
  const weather = await fetchWithRetry(forecastUrl(places[0].lat, places[0].lon), 1).then(readForecast).catch(() => null);
  return { ok: true, places, weather };
}

// ---------- El clima ----------

/**
 * Obtiene el clima actual y del día.
 * Devuelve { enabled: false } si está desactivado en ajustes.
 */
async function getWeather() {
  const settings = config.loadSettings();
  if (!settings.weather) {
    return { enabled: false };
  }
  const key = [cityOf(settings), settings.weatherLat, settings.weatherLon, settings.weatherPlace].join('|');
  if (pending?.key === key) return pending.promise;
  const mine = { key, promise: readWeather(settings).finally(() => { if (pending === mine) pending = null; }) };
  pending = mine;
  return mine.promise;
}

const forecastUrl = (lat, lon) => `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,weather_code,is_day&hourly=temperature_2m,weather_code&forecast_hours=12&daily=temperature_2m_max,temperature_2m_min&timezone=auto`;

/** Lo que se enseña de una respuesta de Open-Meteo: ahora, el mínimo y el máximo de hoy y las próximas horas. */
function readForecast(data) {
  const temp = Math.round(data?.current?.temperature_2m ?? 0);
  const code = Number(data?.current?.weather_code ?? 0);
  return {
    temp,
    min: Math.round(data?.daily?.temperature_2m_min?.[0] ?? temp),
    max: Math.round(data?.daily?.temperature_2m_max?.[0] ?? temp),
    code,
    ...describeWeatherCode(code),
    night: data?.current?.is_day === 0,
    hours: parseHours(data),
  };
}

const noData = (city, label, error) => ({ enabled: true, error, city, temp: '--', min: '--', max: '--', label, icon: 'cloud', updatedAt: 0 });

async function readWeather(settings) {
  const now = Date.now();
  const city = cityOf(settings);
  if (!city) return noData('', 'Elige tu ciudad', 'no-city');
  let lat = settings.weatherLat;
  let lon = settings.weatherLon;

  if (needsPlace(settings)) {
    // nunca se enseña el clima de otra ciudad con el nombre de la tuya
    let places;
    try { places = await searchPlaces(city); } catch (error) { return noData(city, 'Sin conexión', error.message); }
    if (!places.length) return noData(city, 'No encuentro esa ciudad', 'unknown-city');
    ({ lat, lon } = places[0]);
    saveValues({ weatherLat: lat, weatherLon: lon, weatherPlace: city, weatherAsked: true });
  }

  const key = `${city}|${lat}|${lon}`;
  if (key !== cachedFor) { cachedWeather = null; cachedFor = key; }
  if (cachedWeather && now - lastFetchTime < CACHE_MS) {
    return { enabled: true, ...cachedWeather, cached: true };
  }

  const url = forecastUrl(lat, lon);

  try {
    const data = await fetchWithRetry(url, 1);
    cachedWeather = { city, ...readForecast(data), falls: core.outlook(data), updatedAt: now };
    lastFetchTime = now;
    return { enabled: true, ...cachedWeather, cached: false };
  } catch (error) {
    if (cachedWeather) {
      return {
        enabled: true,
        ...cachedWeather,
        offline: true,
        error: error.message,
      };
    }
    return noData(city, 'Sin conexión', error.message);
  }
}

function forget() {
  cachedWeather = null;
  cachedFor = '';
  lastFetchTime = 0;
}

// ---------- Michi se viste según el clima ----------

let deps = null;
let timer = null;
let fails = 0;
let lastTick = 0;
let asking = null;

const wanted = (settings) => settings.weather === true && settings.weatherMichi !== false;

/** Mira el clima, se lo pasa a la página y programa la próxima vez. */
async function tick(always = false) {
  clearTimeout(timer);
  timer = null;
  if (!deps) return;
  const settings = config.loadSettings();
  if (!settings.weather) { deps.send('weather:changed', { enabled: false }); return; }
  if (!always && !wanted(settings)) return;
  lastTick = Date.now();
  const weather = await getWeather();
  if (!deps) return;
  deps.send('weather:changed', weather);
  if (!wanted(config.loadSettings())) return;
  if (weather.error === 'no-city') { askCity(); return; } // nada que reintentar hasta que la elijas
  fails = weather.error ? fails + 1 : 0;
  clearTimeout(timer);
  timer = setTimeout(() => tick(), fails ? RETRY_MS[Math.min(fails, RETRY_MS.length) - 1] : EVERY_MS);
  timer.unref?.();
}

/** ¿Falta preguntar en qué ciudad está? Solo si no hay ninguna y nunca se le preguntó. */
// (con la bienvenida pendiente la ciudad se pregunta allí)
const mustAsk = (settings) => wanted(settings) && settings.welcomeDone !== false && !settings.weatherAsked && !cityOf(settings);

/** La primera vez se pregunta, una sola vez y pasado el saludo de la isla. `ask` devuelve false si ahora no puede. */
function askCity() {
  if (asking || !mustAsk(config.loadSettings())) return;
  asking = setTimeout(() => {
    asking = null;
    const settings = config.loadSettings();
    if (deps && mustAsk(settings) && deps.ask?.(cityOf(settings)) !== false) saveValues({ weatherAsked: true });
  }, ASK_MS);
  asking.unref?.();
}

/** Al volver a usar la isla o al despertar el equipo, si lo que hay ya es viejo. */
function onWake(delay = 0) {
  if (!deps || !wanted(config.loadSettings()) || Date.now() - lastTick < EVERY_MS) return;
  clearTimeout(timer);
  timer = setTimeout(() => tick(), delay);
  timer.unref?.();
}

const KEYS = ['weather', 'weatherMichi', 'weatherCity', 'weatherLat', 'weatherLon'];
function onSettingsChanged(previous, next = config.loadSettings()) {
  if (!deps || !KEYS.some((key) => previous?.[key] !== next[key])) return;
  fails = 0;
  void tick(true);
}

const onResume = () => onWake(WAKE_MS);

/** @param {{send:(channel:string,data:object)=>void, ask?:(city:string)=>boolean|void, power?:object}} options */
function startWeather(options) {
  stopWeather();
  deps = options;
  deps.power?.on?.('resume', onResume);
  return tick();
}

function stopWeather() {
  clearTimeout(timer);
  timer = null;
  deps?.power?.removeListener?.('resume', onResume);
  deps = null;
  fails = 0;
  lastTick = 0;
  clearTimeout(asking);
  asking = null;
}

module.exports = {
  getWeather,
  searchPlaces,
  peek,
  setCity,
  setPlace,
  startWeather,
  stopWeather,
  onSettingsChanged,
  onWake,
  forget,
  parseHours,
  describeWeatherCode,
  WEATHER_CODES,
};
