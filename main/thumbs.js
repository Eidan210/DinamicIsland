// =============================================================================
//  main/thumbs.js — Miniaturas de las fotos (Portapapeles y Bandeja)
// -----------------------------------------------------------------------------
//  La página nunca recibe la foto entera: solo una miniatura en JPG que se ve
//  nítida en las tarjetas también con la pantalla al 200 %. Una foto con fondo
//  transparente (un logo, un sticker) se pone sobre un color que la deje ver:
//  en JPG lo transparente sale negro, y un logo negro no se veía.
// =============================================================================

'use strict';

const fs = require('node:fs');

// Las tarjetas miden unos 180×66 px y la vista previa de la bandeja 190×96: al 200 % es esto.
const COVER_W = 360;
const COVER_H = 140;
const MAX_SIDE = 640; // una captura larguísima se corta aquí (de arriba, que es lo que se reconoce)
const JPEG_QUALITY = 82;
const MAX_FILE_BYTES = 40 * 1024 * 1024;

const IMAGE_FILE = /\.(png|jpe?g|jfif|webp|gif|bmp|avif|heic|heif|tiff?|ico)$/i;

/** ¿El nombre es de una foto o un dibujo? */
function isImageFile(name) {
  return IMAGE_FILE.test(String(name || ''));
}

/**
 * Pone lo transparente sobre un color liso, en el mismo buffer: claro si el dibujo es oscuro y
 * oscuro si es claro. Los píxeles vienen en BGRA y ya multiplicados por su transparencia.
 * @returns {boolean} true si había algo transparente
 */
function flatten(pixels) {
  let alpha = 0;
  let light = 0;
  let clear = false;
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 255) clear = true;
    alpha += a;
    light += pixels[i] * 0.11 + pixels[i + 1] * 0.59 + pixels[i + 2] * 0.3;
  }
  if (!clear) return false;
  const dark = alpha === 0 || light / alpha < 0.55;
  const back = dark ? [247, 242, 242] : [46, 44, 44];
  for (let i = 0; i < pixels.length; i += 4) {
    const rest = 1 - pixels[i + 3] / 255;
    if (rest === 0) continue;
    for (let c = 0; c < 3; c++) pixels[i + c] = Math.min(255, Math.round(pixels[i + c] + back[c] * rest));
    pixels[i + 3] = 255;
  }
  return true;
}

function nativeImages() {
  return require('electron').nativeImage;
}

/** La miniatura de una foto (nativeImage), como data: para la página. '' si no se puede. */
function thumbOf(image, native) {
  const { width, height } = image.getSize();
  if (!width || !height) return '';
  const scale = Math.min(1, Math.max(COVER_W / width, COVER_H / height));
  let w = Math.max(1, Math.round(width * scale));
  let h = Math.max(1, Math.round(height * scale));
  let small = scale < 1 ? image.resize({ width: w, height: h, quality: 'good' }) : image;
  if (w > MAX_SIDE || h > MAX_SIDE) {
    const x = Math.max(0, Math.round((w - MAX_SIDE) / 2));
    w = Math.min(w, MAX_SIDE);
    h = Math.min(h, MAX_SIDE);
    small = small.crop({ x, y: 0, width: w, height: h });
  }
  const pixels = Buffer.from(small.toBitmap());
  if (pixels.length === w * h * 4 && flatten(pixels)) {
    small = (native || nativeImages()).createFromBitmap(pixels, { width: w, height: h });
  }
  return `data:image/jpeg;base64,${small.toJPEG(JPEG_QUALITY).toString('base64')}`;
}

/** Abre una foto PNG o JPG del disco, entera. null si no se puede. */
async function openFull(filePath, native = nativeImages()) {
  try {
    const { size } = await fs.promises.stat(filePath);
    if (size > MAX_FILE_BYTES) return null;
    const image = native.createFromBuffer(await fs.promises.readFile(filePath));
    return image && !image.isEmpty() ? image : null;
  } catch {
    return null;
  }
}

/** Una foto del disco para su miniatura: la del Explorador o, si no hay, la foto entera. */
async function openPicture(filePath, native = nativeImages()) {
  if (typeof native.createThumbnailFromPath === 'function') {
    try {
      // Windows ajusta el alto a este ancho; conoce también WebP, GIF, HEIC…
      const image = await native.createThumbnailFromPath(filePath, { width: COVER_W, height: COVER_W });
      if (image && !image.isEmpty()) return image;
    } catch {
      // sin miniatura: se intenta abrir la foto
    }
  }
  return isImageFile(filePath) ? openFull(filePath, native) : null;
}

module.exports = { isImageFile, flatten, thumbOf, openPicture, openFull, COVER_W, COVER_H, MAX_SIDE };
