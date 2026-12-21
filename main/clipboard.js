// =============================================================================
//  main/clipboard.js — El historial del portapapeles (página Portapapeles)
// -----------------------------------------------------------------------------
//  El WinHelper nos avisa cada vez que copias TEXTO (Windows le avisa a él:
//  no se mira nada cada X segundos):
//    {"type":"clipboard","text":"...","source":"Google Chrome"}
//  y aquí guardamos los últimos 30 (clipboard-history.js), SOLO EN MEMORIA:
//  nunca se escriben en el disco ni salen de tu PC, y al cerrar Notch se
//  olvidan (también los fijados).
//
//  Lo que los programas marcan como privado (gestores de contraseñas) ni
//  llega: el helper no lo lee. Con el botón de pausa de la página, o con
//  "clipboard": false en settings.json, el helper deja de mirar el
//  portapapeles (y con false, además, se borra lo que había).
//
//  La página recibe solo el principio de cada texto, para dibujarlo. Al
//  pulsar uno, aquí se vuelve a copiar el texto entero.
//
//  Imágenes, capturas y archivos: el helper solo avisa
//    {"type":"clipboard-media","kind":"image"|"files","files":[...],"source":"..."}
//  y la imagen se lee aquí con Electron. La página recibe una miniatura (o los
//  nombres de los archivos); la imagen entera y las rutas se quedan aquí.
// =============================================================================

'use strict';

const { clipboard, shell } = require('electron');
const crypto = require('node:crypto');
const { state } = require('./state');
const { sendToRenderer } = require('./bridge');
const { getHelperStatus, onHelperMessage, onHelperStatus, sendToHelper } = require('./helper');
const { createHistory, isScreenshotSource, baseName } = require('./clipboard-history');
const { findLogos } = require('./link-logos');
const clipIo = require('./clip-io');

// Un helper antiguo (sin recompilar) no conoce la orden "clipboard on" y no
// contesta: si en 5 s no dice nada, la página te pide recompilarlo.
const STATUS_TIMEOUT = 5000;
const MAX_LOGO_CACHE = 64;

const history = createHistory();
const logoCache = new Map(); // dominio → logo de Simple Icons (o null)

const watch = {
  paused: false, // el botón de pausa de la página (no se guarda: al reiniciar, vuelve a escuchar)
  // 'starting' | 'on' | 'paused' | 'off' (apagado en settings.json) | 'error' (el
  // helper no pudo) | 'old-helper' (hay que recompilarlo) | 'no-helper' (no hay helper)
  status: 'starting',
  message: '',
  since: Date.now(),
  timer: null,
};

/** ¿Quieres que se guarde lo que copias ahora mismo? */
function isWanted() {
  return state.settings.clipboard !== false && !watch.paused;
}

/** Lo que ve la página. */
function getClipboardState() {
  return {
    status: watch.status,
    message: watch.message,
    paused: watch.paused,
    items: history.list((item) => (item.logo ? { logo: item.logo } : {})),
  };
}

function sendState() {
  sendToRenderer('clipboard:state', getClipboardState());
}

function setStatus(status, message = '') {
  clearTimeout(watch.timer);
  watch.timer = null;
  watch.status = status;
  watch.message = message;
  watch.since = Date.now();
  syncFallback();
  sendState();
}

// -----------------------------------------------------------------------------
// Respaldo: si el helper no está mirando el portapapeles (no está, es de una
// versión vieja, falló o no termina de arrancar), Michi lee el texto copiado
// por su cuenta cada poco, para que la página Portapapeles nunca se quede vacía.
// Se respetan las mismas marcas de privacidad que el helper (gestores de
// contraseñas): eso no se guarda.
// -----------------------------------------------------------------------------
const FALLBACK_MS = 900;
const STUCK_STARTING_MS = 6000;
const fallback = { timer: null, last: null, busy: false };

function fallbackWanted() {
  if (!isWanted()) return false;
  if (['no-helper', 'old-helper', 'error'].includes(watch.status)) return true;
  return watch.status === 'starting' && Date.now() - (watch.since || Date.now()) >= STUCK_STARTING_MS;
}

/** ¿El programa que copió pidió que nadie lo guarde? (las mismas marcas que mira el helper) */
async function isPrivateCopy(deps = { clipboard, platform: process.platform }) {
  if (deps.platform !== 'win32') return false;
  if (await clipIo.hasFormat('ExcludeClipboardContentFromMonitorProcessing', deps.clipboard)) return true;
  if (await clipIo.hasFormat('Clipboard Viewer Ignore', deps.clipboard)) return true;
  const flag = await clipIo.readFormat('CanIncludeInClipboardHistory', deps.clipboard);
  return flag.length >= 4 && flag.readUInt32LE(0) === 0;
}

async function tickFallback() {
  if (fallback.busy) return;
  if (!fallbackWanted()) { syncFallback(); return; }
  fallback.busy = true;
  try {
    const text = await clipIo.readText(clipboard); // async y con su límite de tiempo (Electron 44)
    // la primera lectura solo marca lo que ya estaba copiado (igual que el helper: se guarda lo nuevo)
    if (fallback.last === null || text === fallback.last) { fallback.last = text; return; }
    fallback.last = text;
    if (!text.trim() || !fallbackWanted() || (await isPrivateCopy())) return;
    const result = history.add(text, '');
    if (!result) return;
    if (result.isNew && result.item.kind === 'link') result.item.logo = logoFor(result.item);
    sendState();
  } finally {
    fallback.busy = false;
  }
}

function syncFallback() {
  const want = isWanted() && watch.status !== 'on' && watch.status !== 'off' && watch.status !== 'paused';
  if (want && !fallback.timer) {
    fallback.last = null;
    fallback.timer = setInterval(tickFallback, FALLBACK_MS);
    fallback.timer.unref?.();
    tickFallback();
  } else if (!want && fallback.timer) {
    clearInterval(fallback.timer);
    fallback.timer = null;
  }
}

/** Le dice al helper si debe mirar el portapapeles o no (al arrancar, al pausar...). */
function applyWatching() {
  const helperStatus = getHelperStatus();
  if (state.settings.clipboard === false) {
    if (helperStatus === 'ok') sendToHelper('clipboard off');
    setStatus('off');
    return;
  }
  if (helperStatus !== 'ok') {
    // 'starting' o 'error' (se está reiniciando): cuando arranque, onHelperStatus vuelve aquí.
    setStatus(helperStatus === 'missing' || helperStatus === 'unsupported' ? 'no-helper' : 'starting');
    return;
  }
  if (watch.paused) {
    sendToHelper('clipboard off');
    setStatus('paused');
    return;
  }
  sendToHelper('clipboard on');
  setStatus('starting');
  watch.timer = setTimeout(() => setStatus('old-helper'), STATUS_TIMEOUT);
}

/** El logo de la web de un link (de Simple Icons, sin conexión), o null. */
function logoFor(item) {
  if (item.kind !== 'link') return null;
  let host;
  try {
    host = new URL(item.text.trim()).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!logoCache.has(host)) {
    const [logo] = findLogos([{ name: '', url: `https://${host}/` }]);
    if (logoCache.size >= MAX_LOGO_CACHE) logoCache.delete(logoCache.keys().next().value);
    logoCache.set(host, logo ? { path: logo.path, hex: logo.hex, title: logo.title } : null);
  }
  return logoCache.get(host);
}

// -----------------------------------------------------------------------------
// Lo que manda el helper
// -----------------------------------------------------------------------------

onHelperMessage('clipboard', (message) => {
  if (!isWanted()) return; // llegó justo al pausar
  const result = history.add(message.text, message.source);
  if (!result) return;
  if (result.isNew && result.item.kind === 'link') {
    // Los links de webs conocidas (YouTube, GitHub...) llevan su logo, como
    // los de Focus. Sale de Simple Icons, sin conexión: el link nunca se visita.
    result.item.logo = logoFor(result.item);
  }
  sendState();
});

const MAX_IMAGE_PIXELS = 40_000_000; // unas 8K: más grande no se guarda
const THUMB_HEIGHT = 140;

/** Lo que llega del helper cuando copias una imagen o unos archivos. */
function addMediaFromHelper(message, deps = { clipboard }) {
  const source = typeof message?.source === 'string' ? message.source : '';
  if (message?.kind === 'image') {
    // Electron 44 ya no tiene readImage(): la imagen se lee con la API nueva (async)
    if (typeof deps.clipboard?.readImage !== 'function') {
      return clipIo.readImage(deps.clipboard).then((image) => (image ? addImage(image, source) : null));
    }
    const image = deps.clipboard.readImage();
    if (!image || image.isEmpty()) return null;
    return addImage(image, source);
  }
  return addFiles(message, source);
}

function addImage(image, source) {
  const { width, height } = image.getSize();
  if (!width || !height || width * height > MAX_IMAGE_PIXELS) return null;
  const key = `img:${crypto.createHash('sha1').update(image.toBitmap()).digest('hex')}`;
  const small = height > THUMB_HEIGHT ? image.resize({ height: THUMB_HEIGHT, quality: 'good' }) : image;
  const thumb = `data:image/jpeg;base64,${small.toJPEG(78).toString('base64')}`;
  const kind = isScreenshotSource(source) ? 'screenshot' : 'image';
  const label = `${kind === 'screenshot' ? 'Captura' : 'Imagen'} ${width}×${height}`;
  return history.addMedia({ kind, key, source, label, thumb, width, height, image });
}

function addFiles(message, source) {
  if (message?.kind === 'files' && Array.isArray(message.files)) {
    const files = message.files.filter((file) => typeof file === 'string' && file.length < 32_000 && /^([a-z]:\\|\\\\)/i.test(file)).slice(0, 20);
    if (!files.length) return null;
    const first = baseName(files[0]);
    const label = files.length > 1 ? `${first} y ${files.length - 1} más` : first;
    return history.addMedia({ kind: 'files', key: `files:${files.join('\n')}`, source, label, files });
  }
  return null;
}

onHelperMessage('clipboard-media', (message) => {
  if (!isWanted()) return;
  let result = null;
  try { result = addMediaFromHelper(message); } catch { result = null; }
  Promise.resolve(result).then((r) => { if (r && isWanted()) sendState(); }, () => {});
});

onHelperMessage('clipboard-status', (message) => {
  if (message.state === 'on') setStatus(isWanted() ? 'on' : 'paused');
  else if (message.state === 'off') setStatus(state.settings.clipboard === false ? 'off' : 'paused');
  else if (message.state === 'error') setStatus('error', String(message.message || '').slice(0, 200));
});

// El helper arrancó (o se reinició): hay que volver a decirle que mire.
onHelperStatus(() => applyWatching());

// -----------------------------------------------------------------------------
// Lo que pide la página
// -----------------------------------------------------------------------------

/** Vuelve a copiar un elemento (el texto entero) y lo sube arriba. */
function copyClip(id) {
  const item = history.use(String(id));
  if (!item) return false;
  if (item.media) {
    // Una imagen vuelve al portapapeles; unos archivos se enseñan en el Explorador.
    if (item.media.image) clipIo.writeImage(item.media.image, clipboard);
    else if (item.media.files[0]) shell.showItemInFolder(item.media.files[0]);
    sendState();
    return true;
  }
  // El helper verá este cambio y nos lo mandará: como el texto ya está en la
  // lista, no se repite (solo sube arriba).
  clipboard.writeText(item.text);
  sendState();
  return true;
}

function readClip(id) {
  const item = history.get(String(id));
  return item && !item.media ? { id: item.id, text: item.text } : null;
}

/** Textos completos de lo copiado, del más nuevo al más viejo (búsqueda en tu memoria). */
function listClipTexts() {
  return history.list().map(entry => {
    const item = history.get(entry.id);
    return item && !item.media ? { id: item.id, text: item.text, time: item.time, source: item.source } : null;
  }).filter(Boolean);
}

/** Fijar (true) o soltar (false). Devuelve { ok, error? }. */
function pinClip(id, pinned) {
  const result = history.setPinned(String(id), pinned === true);
  if (result.ok) sendState();
  return result;
}

function removeClip(id) {
  if (history.remove(String(id))) sendState();
}

/** Premium · olvidar la última hora: lo copiado desde `since`, menos lo fijado. Devuelve cuántos. */
function forgetClipsSince(since) {
  let removed = 0;
  for (const entry of history.list()) {
    if (!entry.pinned && Number(entry.time) >= since && history.remove(entry.id)) removed += 1;
  }
  if (removed) sendState();
  return removed;
}

/** Cuántas cosas copiadas recuerda ahora (panel de privacidad). */
function countClips() {
  return history.list().length;
}

/** "Borrar": todo menos lo fijado. */
function clearClips() {
  if (history.clear()) sendState();
}

/** Pausar (true) o volver a escuchar (false). */
function setClipboardPaused(paused) {
  watch.paused = paused === true;
  applyWatching();
}

/** settings.json cambió: "clipboard": false lo apaga (y olvida lo que había). */
function onSettingsChanged(previous) {
  if (previous.clipboard === state.settings.clipboard) return;
  if (state.settings.clipboard === false) history.clear({ keepPinned: false });
  applyWatching();
}

// por si el helper nunca llega a contestar: el respaldo arranca solo
setTimeout(() => syncFallback(), 1000).unref?.();

module.exports = {
  getClipboardState,
  isPrivateCopy,
  addMediaFromHelper,
  copyClip,
  readClip,
  listClipTexts,
  forgetClipsSince,
  countClips,
  pinClip,
  removeClip,
  clearClips,
  setClipboardPaused,
  onSettingsChanged,
};
