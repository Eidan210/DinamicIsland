// =============================================================================
//  main/clip-io.js — Leer y escribir el portapapeles con cualquier Electron
// -----------------------------------------------------------------------------
//  Desde Electron 44 el portapapeles del proceso principal es como el de la web:
//  readText() devuelve una promesa y ya no existen readImage(), writeImage() ni
//  readBuffer(). Antes se usaban de forma síncrona y fallaban sin avisar (las
//  imágenes copiadas, el respaldo del portapapeles, el texto seleccionado de la
//  IA rápida y «resume lo copiado» de Hey Michi). Aquí todo es async y sirve con
//  la API vieja y con la nueva.
// =============================================================================

'use strict';

const OS_FORMAT = (name) => `electron application/osclipboard;format="${name}"`;
const READ_TIMEOUT = 2000;
const IMAGE_TIMEOUT = 8000; // una captura de varias pantallas tarda más en llegar

function electronClipboard() {
  try { return require('electron').clipboard; } catch { return null; }
}

/** Espera una lectura del portapapeles, sin quedarse colgado si el sistema no contesta. */
function settle(value, fallback, ms = READ_TIMEOUT) {
  return new Promise((resolve) => {
    const id = setTimeout(() => resolve(fallback), ms);
    id.unref?.();
    Promise.resolve(value).then((v) => { clearTimeout(id); resolve(v); }, () => { clearTimeout(id); resolve(fallback); });
  });
}

/** El texto copiado ('' si no hay o no se pudo leer). */
async function readText(cb = electronClipboard()) {
  if (!cb?.readText) return '';
  try { return String((await settle(cb.readText(), '')) || ''); } catch { return ''; }
}

async function writeText(text, cb = electronClipboard()) {
  try { await settle(cb?.writeText?.(String(text ?? '')), undefined); return true; } catch { return false; }
}

/** Los bytes de un formato de Windows por su nombre (vacío si no está). */
async function readFormat(name, cb = electronClipboard()) {
  if (!cb) return Buffer.alloc(0);
  try {
    if (typeof cb.readBuffer === 'function') return Buffer.from(cb.readBuffer(name) || []);
    if (typeof cb.read !== 'function') return Buffer.alloc(0);
    const type = OS_FORMAT(name);
    const items = (await settle(cb.read(), [])) || [];
    for (const item of items) {
      if (!item?.types?.includes(type)) continue;
      const blob = await settle(item.getType(type), null);
      if (blob?.arrayBuffer) return Buffer.from(await blob.arrayBuffer());
      if (typeof blob === 'string') return Buffer.from(blob);
    }
  } catch { /* sin ese formato */ }
  return Buffer.alloc(0);
}

/** ¿Está ese formato de Windows en lo copiado? */
async function hasFormat(name, cb = electronClipboard()) {
  if (!cb) return false;
  try {
    if (typeof cb.readBuffer === 'function') return (cb.readBuffer(name) || []).length > 0;
    if (typeof cb.has === 'function') return Boolean(await settle(cb.has(OS_FORMAT(name)), false));
  } catch { /* no está */ }
  return false;
}

/** ¿Hay una imagen copiada? (barato: no la lee) */
async function hasImage(cb = electronClipboard()) {
  if (!cb) return false;
  try {
    if (typeof cb.has === 'function') return Boolean(await settle(cb.has('image/png'), false));
    return Boolean(cb.availableFormats?.().some((type) => /^image\//.test(type)));
  } catch { return false; }
}

/** La imagen copiada: { image: nativeImage, png: sus bytes o null }, o null si no hay. */
async function readPicture(cb = electronClipboard(), native = require('electron').nativeImage) {
  if (!cb) return null;
  try {
    if (typeof cb.readImage === 'function') {
      const image = cb.readImage();
      return image && !image.isEmpty() ? { image, png: null } : null;
    }
    if (typeof cb.read !== 'function') return null;
    const items = (await settle(cb.read(), [], IMAGE_TIMEOUT)) || [];
    for (const item of items) {
      // un dibujo puede venir también como SVG, que no se puede abrir aquí: primero el PNG
      const types = (item?.types || []).filter((type) => /^image\//.test(type)).sort((a, b) => (b === 'image/png') - (a === 'image/png'));
      for (const type of types) {
        const blob = await settle(item.getType(type), null, IMAGE_TIMEOUT);
        if (!blob?.arrayBuffer) continue;
        const bytes = Buffer.from(await blob.arrayBuffer());
        const image = native.createFromBuffer(bytes);
        if (image && !image.isEmpty()) return { image, png: type === 'image/png' ? bytes : null };
      }
    }
  } catch { /* sin imagen */ }
  return null;
}

/** La imagen copiada como nativeImage, o null. */
async function readImage(cb = electronClipboard(), native = require('electron').nativeImage) {
  return (await readPicture(cb, native))?.image || null;
}

/** Vuelve a poner una imagen (nativeImage, o los bytes de un PNG) en el portapapeles. */
async function writeImage(image, cb = electronClipboard()) {
  if (!cb || !image) return false;
  const isPng = Buffer.isBuffer(image);
  try {
    if (typeof cb.writeImage === 'function') { cb.writeImage(isPng ? require('electron').nativeImage.createFromBuffer(image) : image); return true; }
    const { ClipboardItem } = require('electron');
    const png = isPng ? image : image.toPNG();
    const done = Promise.resolve(cb.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })])).then(() => true);
    return await settle(done, false, IMAGE_TIMEOUT);
  } catch { return false; }
}

/** Lo copiado ahora, sea texto o imagen, para reponerlo luego con restore(). */
async function snapshot(cb = electronClipboard()) {
  const text = await readText(cb);
  if (text || !(await hasImage(cb))) return { text, image: null };
  const picture = await readPicture(cb);
  return { text: '', image: picture?.png || picture?.image || null };
}

/** Deja el portapapeles como estaba en snapshot(). */
async function restore(saved, cb = electronClipboard()) {
  return saved?.image ? writeImage(saved.image, cb) : writeText(saved?.text || '', cb);
}

module.exports = { snapshot, restore, readText, writeText, readFormat, hasFormat, hasImage, readPicture, readImage, writeImage };
