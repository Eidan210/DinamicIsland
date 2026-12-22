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
//  nombres de los archivos); la imagen entera y las rutas se quedan aquí. Una
//  foto copiada desde una carpeta llega como archivo: también lleva miniatura.
// =============================================================================

'use strict';

const { clipboard, shell } = require('electron');
const crypto = require('node:crypto');
const { state } = require('./state');
const { sendToRenderer } = require('./bridge');
const { getHelperStatus, onHelperMessage, onHelperStatus, sendToHelper } = require('./helper');
const { createHistory, copiesAgain, isScreenshotSource, baseName } = require('./clipboard-history');
const { findLogos } = require('./link-logos');
const clipIo = require('./clip-io');
const thumbs = require('./thumbs');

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
// versión vieja, falló o no termina de arrancar), Michi lee lo copiado (texto o
// imagen) por su cuenta cada poco, para que la página Portapapeles nunca se
// quede vacía.
// Se respetan las mismas marcas de privacidad que el helper (gestores de
// contraseñas): eso no se guarda.
// -----------------------------------------------------------------------------
const FALLBACK_MS = 900;
const STUCK_STARTING_MS = 6000;
const fallback = { timer: null, last: null, busy: false };
// Saber si hay una imagen es barato; leerla no. Se lee al aparecer una y al abrir el panel; después, a
// menudo un rato (se suelen copiar varias seguidas) y, si sigue la misma, cada vez más espaciado: dejar
// una captura copiada todo el día no puede costar nada.
const IMAGE_CHECK_MIN = 1800;
const IMAGE_CHECK_MAX = 60000;
const IMAGE_BURST = 12; // cuántas veces se mira a menudo antes de espaciar
const copied = { present: null, hash: '', at: 0, same: 0, open: false };

function imageCheckEvery() {
  return copied.open ? IMAGE_CHECK_MIN : Math.min(IMAGE_CHECK_MAX, IMAGE_CHECK_MIN * 2 ** Math.max(0, copied.same - IMAGE_BURST));
}

const sha1 = (bytes) => crypto.createHash('sha1').update(bytes).digest('hex');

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
    const isNew = fallback.last !== null && text !== fallback.last;
    fallback.last = text;
    if (!text.trim()) { await checkImage(); return; }
    copied.present = false;
    if (!isNew || !fallbackWanted() || (await isPrivateCopy())) return;
    const result = history.add(text, '');
    if (!result) return;
    if (result.isNew && result.item.kind === 'link') result.item.logo = logoFor(result.item);
    sendState();
  } finally {
    fallback.busy = false;
  }
}

/** El respaldo, con las imágenes: guarda la copiada si no es la de antes. */
async function checkImage() {
  const opened = state.isExpanded === true && !copied.open;
  copied.open = state.isExpanded === true;
  if (!(await clipIo.hasImage(clipboard))) { copied.present = false; return; }
  const first = copied.present === null;
  const appeared = copied.present === false;
  copied.present = true;
  if (!first && !appeared && !opened && Date.now() - copied.at < imageCheckEvery()) return;
  const picture = await clipIo.readPicture(clipboard);
  copied.at = Date.now();
  if (!picture) return;
  const hash = sha1(picture.png || picture.image.toPNG());
  if (hash === copied.hash) { copied.same++; return; }
  copied.hash = hash;
  copied.same = 0;
  if (first || !fallbackWanted() || (await isPrivateCopy())) return;
  if (addImage(picture.image, '', picture.png)) sendState();
}

function syncFallback() {
  const want = isWanted() && watch.status !== 'on' && watch.status !== 'off' && watch.status !== 'paused';
  if (want && !fallback.timer) {
    fallback.last = null;
    copied.present = null;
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
// La imagen que Michi acaba de volver a copiar: Windows avisa de ella como de cualquier otra, y no es nueva.
const OWN_MS = 3000;
const own = { id: '', at: 0, width: 0, height: 0 };
// Al avisar el helper, otro programa (o el propio Win+V) puede tener abierto el portapapeles: se insiste.
const IMAGE_RETRIES = [150, 400, 900];

/** Lo que llega del helper cuando copias una imagen o unos archivos. */
function addMediaFromHelper(message, deps = { clipboard }) {
  const source = typeof message?.source === 'string' ? message.source : '';
  if (message?.kind === 'image') {
    // Electron 44 ya no tiene readImage(): la imagen se lee con la API nueva (async)
    if (typeof deps.clipboard?.readImage !== 'function') {
      return readCopied(deps.clipboard).then((picture) => (picture ? addImage(picture.image, source, picture.png) : null));
    }
    const image = deps.clipboard.readImage();
    if (!image || image.isEmpty()) return null;
    return addImage(image, source);
  }
  return addFiles(message, source);
}

async function readCopied(cb) {
  let picture = await clipIo.readPicture(cb);
  for (const ms of IMAGE_RETRIES) {
    if (picture) break;
    await new Promise((resolve) => setTimeout(resolve, ms));
    picture = await clipIo.readPicture(cb);
  }
  return picture;
}

function addImage(image, source, png = null) {
  const { width, height } = image.getSize();
  if (!width || !height || width * height > MAX_IMAGE_PIXELS) return null;
  if (own.id && Date.now() - own.at < OWN_MS && own.width === width && own.height === height) {
    const item = history.use(own.id);
    own.id = '';
    if (item) return { item, isNew: false };
  }
  // por sus píxeles: la misma imagen vuelta a copiar llega como otro PNG y no debe repetirse
  const key = `img:${sha1(image.toBitmap())}`;
  const thumb = thumbs.thumbOf(image);
  const kind = isScreenshotSource(source) ? 'screenshot' : 'image';
  const label = `${kind === 'screenshot' ? 'Captura' : 'Imagen'} ${width}×${height}`;
  // Se guarda el PNG y no la imagen abierta: una captura 4K abierta ocupa 33 MB; en PNG, unos pocos.
  return history.addMedia({ kind, key, source, label, thumb, width, height, image: png || image });
}

function addFiles(message, source) {
  if (message?.kind === 'files' && Array.isArray(message.files)) {
    const files = message.files.filter((file) => typeof file === 'string' && file.length < 32_000 && /^([a-z]:\\|\\\\)/i.test(file)).slice(0, 20);
    if (!files.length) return null;
    const first = baseName(files[0]);
    const label = files.length > 1 ? `${first} y ${files.length - 1} más` : first;
    const picture = files.every((file) => thumbs.isImageFile(file));
    const result = history.addMedia({ kind: 'files', key: `files:${files.join('\n')}`, source, label, files, picture });
    // Solo se abren solas las de un disco del equipo: una ruta de red la pudo escribir cualquier programa.
    if (result && picture && !result.item.media.thumb && /^[a-z]:\\/i.test(files[0])) void addPicture(result.item);
    return result;
  }
  return null;
}

/** La foto de un archivo copiado: llega un momento después que su tarjeta. */
async function addPicture(item) {
  try {
    const image = await thumbs.openPicture(item.media.files[0]);
    if (!image || history.get(item.id) !== item) return;
    item.media.thumb = thumbs.thumbOf(image);
    sendState();
  } catch { /* se queda con su icono */ }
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
    if (item.media.image) putImage(item, item.media.image, item.media);
    else if (copiesAgain(item)) void copyPictureFile(item);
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

function putImage(item, image, { width, height }) {
  Object.assign(own, { id: item.id, at: Date.now(), width, height });
  copied.at = 0; // el respaldo la mira en la próxima vuelta (y ve que es la misma)
  return clipIo.writeImage(image, clipboard);
}

/** Copia una foto del disco como imagen (para pegarla en un chat o un documento). */
async function copyPictureFile(item) {
  const [file] = item.media.files;
  const image = await thumbs.openFull(file).catch(() => null);
  if (!image || !(await putImage(item, image, image.getSize()))) shell.showItemInFolder(file);
}

/** El archivo copiado, marcado en el Explorador. */
function showClipInFolder(id) {
  const file = history.get(String(id))?.media?.files[0];
  if (file) shell.showItemInFolder(file);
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
  showClipInFolder,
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
