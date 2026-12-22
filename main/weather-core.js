// =============================================================================
//  main/weather-core.js — El clima, en palabras de Michi (lógica pura)
// -----------------------------------------------------------------------------
//  Qué cae según el código WMO de Open-Meteo, hasta cuándo o desde qué hora, y
//  cómo se lee la respuesta del buscador de ciudades. Sin red ni Electron.
// =============================================================================

'use strict';

/** Lo que cae: 'tormenta' (95–99), 'nieve' (71–77, 85–86), 'lluvia' (51–67, 80–82) o nada. */
function fallOf(code) {
  const n = Number(code);
  if (n >= 95 && n <= 99) return 'tormenta';
  if ((n >= 71 && n <= 77) || n === 85 || n === 86) return 'nieve';
  if ((n >= 51 && n <= 67) || (n >= 80 && n <= 82)) return 'lluvia';
  return '';
}

/**
 * Si está cayendo algo, hasta qué hora («until», '' si no para en lo que se ve); si no, a qué hora empieza («from»).
 * Las horas son las del sitio, como en el resto del clima: '00'…'23'.
 * @returns {{kind:string, until?:string, from?:string}|null}
 */
function outlook(data) {
  const now = fallOf(data?.current?.weather_code);
  const nowHour = String(data?.current?.time || '').slice(0, 13);
  const times = Array.isArray(data?.hourly?.time) ? data.hourly.time : [];
  const next = times
    .map((time, i) => ({ time: String(time), kind: fallOf(data.hourly.weather_code?.[i]) }))
    .filter(({ time }) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time) && time.slice(0, 13) > nowHour);
  if (now) return { kind: now, until: next.find(({ kind }) => !kind)?.time.slice(11, 13) || '' };
  const first = next.find(({ kind }) => kind);
  return first ? { kind: first.kind, from: first.time.slice(11, 13) } : null;
}

const plain = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Un sitio del buscador, limpio, o null si no trae nombre o coordenadas de verdad. */
function cleanPlace(item) {
  const name = plain(item?.name, 60);
  const lat = Number(item?.latitude ?? item?.lat ?? NaN);
  const lon = Number(item?.longitude ?? item?.lon ?? NaN);
  if (!name || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return null;
  const where = [plain(item.admin1 ?? item.region, 60), plain(item.country, 60)].filter((part, i, all) => part && part !== name && all.indexOf(part) === i).join(', ');
  return { name, where: plain(item.where, 130) || where, lat, lon };
}

/** La respuesta del buscador → hasta 5 sitios distintos. */
function parsePlaces(data, max = 5) {
  const seen = new Set();
  return (Array.isArray(data?.results) ? data.results : []).map(cleanPlace).filter((place) => {
    const key = place && `${place.name}|${place.where}`;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, max);
}

/** «Cúcuta, Colombia» → qué buscar («Cúcuta») y qué tiene que decir el resto para elegir entre varias. */
function splitQuery(text) {
  const [name, ...rest] = plain(text, 80).split(',').map((part) => part.trim());
  return { name: name || '', hints: rest.filter(Boolean) };
}

const flat = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Con «Cúcuta, Colombia» primero las que están en Colombia. */
function rankPlaces(places, hints) {
  if (!hints.length) return places;
  const score = (place) => hints.filter((hint) => flat(place.where).includes(flat(hint))).length;
  return [...places].sort((a, b) => score(b) - score(a));
}

module.exports = { fallOf, outlook, cleanPlace, parsePlaces, splitQuery, rankPlaces };
