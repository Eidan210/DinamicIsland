// =============================================================================
//  main/lyrics.js — Letras de las canciones (LRCLIB)
// -----------------------------------------------------------------------------
//  LRCLIB (https://lrclib.net) es una base de datos libre de letras. Es la
//  ÚNICA conexión a internet de Notch, y solo le mandamos el título, el
//  artista, el álbum y la duración de la canción que suena. Se apaga con
//  "lyrics": false en settings.json.
//
//  Al cambiar de canción:
//    1. Miramos la caché (carpeta lyrics/ dentro de los datos de Notch).
//    2. Si no está, esperamos un momento (por si estás pasando canciones) y
//       preguntamos a LRCLIB: primero /api/get (búsqueda exacta) y, si no la
//       encuentra o no trae tiempos, /api/search (aproximada). Si los tiempos
//       son de otra versión (directo, remix, vídeo con intro...), damos el
//       texto sin seguirla: ver timingFits en main/lrc.js.
//    3. Guardamos la respuesta en la caché (también el "no hay letra", que se
//       vuelve a buscar a los 7 días) y se la mandamos a la página.
//
//  Estados que ve la página: off (apagadas) | idle (no suena nada) | loading |
//  synced (con tiempos) | plain (sin tiempos) | instrumental | none | error.
// =============================================================================

'use strict';

const { app, net } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { state } = require('./state');
const { sendToRenderer } = require('./bridge');
const music = require('./music');
const { cleanTitle, pickBest, recordToLyrics, timingFits, SAME_VERSION_S } = require('./lrc');

// NOTCH_LRCLIB_URL solo sirve para las pruebas (un LRCLIB falso en tu PC).
const LRCLIB_URL = process.env.NOTCH_LRCLIB_URL || 'https://lrclib.net';
const FETCH_DELAY = 1500; // ms tras cambiar de canción antes de preguntar a LRCLIB
const REQUEST_TIMEOUT = 10 * 1000; // si LRCLIB no contesta en 10 s, lo dejamos
const NOT_FOUND_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // "no hay letra" se vuelve a buscar a los 7 días
const CACHE_VERSION = 2; // 2: guarda de qué duración es la letra (la 1 podía ser de otra versión)

const lyrics = {
  key: '', // de qué canción es (título + artista + álbum)
  status: 'idle',
  lines: null, // [{ time, text }] si status es 'synced'
  plain: null, // texto si status es 'plain'
};

let lookup = 0; // número de la búsqueda en marcha: lo que llegue de otra anterior no se enseña
let pendingTrack = null; // la canción que espera su turno para preguntar a LRCLIB
let fetchTimer = null;
let lyricsDuration = 0; // con qué duración se eligió la letra de ahora (0 = aún no se sabía)

function getUserDataDir() {
  if (typeof app?.getPath === 'function') {
    try {
      return app.getPath('userData');
    } catch {}
  }
  return path.join(process.env.APPDATA || process.cwd(), 'Notch');
}

/** LRCLIB pide que cada app se presente con su nombre, versión y web. */
function getUserAgent() {
  const version = typeof app?.getVersion === 'function' ? app.getVersion() : '0.18.0';
  return `Michi/${version} (https://github.com/Eidan210/DinamicIsland)`;
}

function trackKey(track) {
  return track.title ? `${track.title}\n${track.artist}\n${track.album}` : '';
}

function getLyricsState() {
  return { ...lyrics };
}

function setLyrics(next) {
  lyrics.key = next.key;
  lyrics.status = next.status;
  lyrics.lines = next.status === 'synced' ? next.lines : null;
  lyrics.plain = next.status === 'plain' ? next.plain : null;
  sendToRenderer('lyrics:state', getLyricsState());
}

// -----------------------------------------------------------------------------
// Cambio de canción
// -----------------------------------------------------------------------------

async function onTrackChange(track, { force = false } = {}) {
  const key = trackKey(track);
  if (!state.settings.lyrics) {
    cancelFetch();
    setLyrics({ key, status: 'off' });
    return;
  }
  if (!key) {
    cancelFetch();
    setLyrics({ key: '', status: 'idle' });
    return;
  }
  const recheck = key === lyrics.key && !force;
  if (recheck) {
    // La misma canción: solo se vuelve a mirar si ahora sabemos que dura otra cosa.
    if (!(track.duration > 0) || Math.abs(track.duration - lyricsDuration) <= SAME_VERSION_S) return;
  }

  cancelFetch();
  lyricsDuration = track.duration || 0;
  const turn = ++lookup;
  if (!recheck) setLyrics({ key, status: 'loading' });

  const cached = await readCache(key, track.duration);
  if (turn !== lookup) return; // mientras leíamos, cambiaste de canción (o supimos su duración)
  if (cached) {
    setLyrics({ key, ...cached });
    return;
  }

  if (lyrics.status !== 'loading') setLyrics({ key, status: 'loading' });
  pendingTrack = { ...track };
  fetchTimer = setTimeout(() => fetchPending(key, turn), FETCH_DELAY);
}

function cancelFetch() {
  clearTimeout(fetchTimer);
  fetchTimer = null;
  pendingTrack = null;
}

async function fetchPending(key, turn) {
  const track = pendingTrack;
  fetchTimer = null;
  pendingTrack = null;
  if (!track || trackKey(track) !== key) return;
  lyricsDuration = track.duration || 0;

  let result;
  try {
    result = await findLyrics(track);
  } catch (error) {
    console.warn(`[letras] No se pudo buscar "${track.title}": ${error.message}`);
    // Sin conexión: la que ya teníamos guardada, si cabe en esta canción.
    const saved = await readCache(key, track.duration, { offline: true });
    if (turn === lookup) setLyrics(saved ? { key, ...saved } : { key, status: 'error' });
    return;
  }
  await writeCache(key, result, track.duration);
  if (turn === lookup) setLyrics({ key, ...result });
}

/** Botón "Reintentar" de la página (tras un error de conexión). */
function retryLyrics() {
  onTrackChange(music.getCurrentTrack(), { force: true });
}

/** Al guardar settings.json: si cambió "lyrics", se aplica al momento. */
function onSettingsChanged() {
  const shouldBeOff = !state.settings.lyrics;
  if (shouldBeOff !== (lyrics.status === 'off')) onTrackChange(music.getCurrentTrack(), { force: true });
}

// -----------------------------------------------------------------------------
// LRCLIB
// -----------------------------------------------------------------------------

/** Busca la letra: primero exacta (/api/get) y, si no, aproximada (/api/search). */
async function findLyrics({ title, artist, album, duration }) {
  // Sin artista (un vídeo cualquiera en el navegador...) no buscamos: con
  // solo el título saldría la letra de otra canción que se llame igual.
  if (!artist) return { status: 'none' };
  const cleanedTitle = cleanTitle(title);
  const track = { title, artist, duration };
  let exact = null;
  if (duration > 0) {
    const params = new URLSearchParams({ track_name: cleanedTitle, artist_name: artist });
    if (album) params.set('album_name', album);
    params.set('duration', String(Math.round(duration)));
    exact = await requestJson(`/api/get?${params}`);
    if (exact && (exact.instrumental || (exact.syncedLyrics && timingFits(exact, track) !== 'no'))) return recordToLyrics(exact, track);
  }

  const params = new URLSearchParams({ track_name: cleanedTitle, artist_name: artist });
  let results;
  try {
    results = await requestJson(`/api/search?${params}`);
  } catch (error) {
    if (!exact) throw error; // la exacta no traía tiempos, pero su texto sirve
  }
  const candidates = [exact, ...(Array.isArray(results) ? results : [])].filter(Boolean);
  return recordToLyrics(pickBest(candidates, track) || exact, { ...track, records: candidates });
}

/** Pide un JSON a LRCLIB. Devuelve null si no lo encuentra (404). */
async function requestJson(pathAndQuery) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    // net.fetch usa la red de Chromium: respeta el proxy que tengas configurado en Windows.
    const response = await net.fetch(`${LRCLIB_URL}${pathAndQuery}`, {
      headers: { 'User-Agent': getUserAgent(), Accept: 'application/json' },
      signal: controller.signal,
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`LRCLIB respondió ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// -----------------------------------------------------------------------------
// Caché (un archivo JSON por canción)
// -----------------------------------------------------------------------------

function cachePath(key) {
  const name = crypto.createHash('sha1').update(key).digest('hex');
  return path.join(getUserDataDir(), 'lyrics', `${name}.json`);
}

/** ¿La letra guardada se eligió para una canción de esta duración? */
function sameVersion(data, duration) {
  return !(duration > 0) || Math.abs((Number(data.trackDuration) || 0) - duration) <= SAME_VERSION_S;
}

async function readCache(key, duration = 0, { offline = false } = {}) {
  try {
    const data = JSON.parse(await fs.promises.readFile(cachePath(key), 'utf8'));
    if (data.key !== key) return null;
    if (offline) {
      const end = Array.isArray(data.lines) ? data.lines.at(-1)?.time || 0 : 0;
      if (!['synced', 'plain'].includes(data.status) || (duration > 0 && end > duration + 1)) return null;
    } else if (data.version !== CACHE_VERSION || !sameVersion(data, duration)) return null;
    if (data.status === 'none' && Date.now() - data.savedAt > NOT_FOUND_MAX_AGE) return null;
    if (!['synced', 'plain', 'instrumental', 'none'].includes(data.status)) return null;
    return { status: data.status, lines: data.lines, plain: data.plain };
  } catch {
    return null; // no está (o el archivo está mal): se busca de nuevo
  }
}

async function writeCache(key, result, trackDuration = 0) {
  const filePath = cachePath(key);
  try {
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(filePath, JSON.stringify({ version: CACHE_VERSION, key, savedAt: Date.now(), trackDuration, ...result }));
  } catch (error) {
    console.warn(`[letras] No se pudo guardar en la caché: ${error.message}`);
  }
}

/**
 * Borra la caché de letras (archivos JSON en %APPDATA%\Notch\lyrics).
 */
async function clearCache() {
  const dir = path.join(getUserDataDir(), 'lyrics');
  try {
    if (fs.existsSync(dir)) {
      const files = await fs.promises.readdir(dir);
      for (const file of files) {
        if (file.endsWith('.json')) {
          await fs.promises.unlink(path.join(dir, file)).catch(() => {});
        }
      }
    }
    // Si hay una canción sonando, volvemos a buscar
    onTrackChange(music.getCurrentTrack(), { force: true });
    return { ok: true };
  } catch (err) {
    console.warn(`[letras] Error borrando caché de letras: ${err.message}`);
    return { ok: false, error: err.message };
  }
}

// Nos enteramos de cada cambio de canción.
music.onTrackChange((track) => onTrackChange(track));

module.exports = { getLyricsState, retryLyrics, onSettingsChanged, clearCache };
