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

function electronClipboard() {
  try { return require('electron').clipboard; } catch { return null; }
}

/** Espera una lectura del portapapeles, sin quedarse colgado si el sistema no contesta. */
function settle(value, fallback) {
  return new Promise((resolve) => {
    const id = setTimeout(() => resolve(fallback), READ_TIMEOUT);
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

/** La imagen copiada como nativeImage, o null. */
async function readImage(cb = electronClipboard(), native = require('electron').nativeImage) {
  if (!cb) return null;
  try {
    if (typeof cb.readImage === 'function') {
      const img = cb.readImage();
      return img && !img.isEmpty() ? img : null;
    }
    if (typeof cb.read !== 'function') return null;
    const items = (await settle(cb.read(), [])) || [];
    for (const item of items) {
      const type = (item?.types || []).find((t) => /^image\//.test(t));
      if (!type) continue;
      const blob = await settle(item.getType(type), null);
      if (!blob?.arrayBuffer) continue;
      const img = native.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
      if (img && !img.isEmpty()) return img;
    }
  } catch { /* sin imagen */ }
  return null;
}

/** Vuelve a poner una imagen (nativeImage) en el portapapeles. */
async function writeImage(image, cb = electronClipboard()) {
  if (!cb || !image) return false;
  try {
    if (typeof cb.writeImage === 'function') { cb.writeImage(image); return true; }
    const { ClipboardItem } = require('electron');
    const png = image.toPNG();
    await settle(cb.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]), undefined);
    return true;
  } catch { return false; }
}

module.exports = { readText, writeText, readFormat, hasFormat, readImage, writeImage };
