// =============================================================================
//  renderer/modules/michi-fotos.js — Las fotos que se dibujan en el panel
// -----------------------------------------------------------------------------
//  Miniaturas del Portapapeles y de la Bandeja. Cada una se abre una sola vez y
//  fuera del dibujo (abrirla a mitad de un cuadro se notaba como un tirón). Al
//  terminar pide otro cuadro: con «reducir movimiento» la isla no pinta sola, y
//  sin ese aviso la foto no aparecía hasta que movías el puntero.
// =============================================================================

const MAX_OPEN = 40;
const FADE_MS = 170;
const open = new Map(); // clave → { img, src, ready, failed, at }
let repaint = () => {};

/** Quién pinta: se le llama cuando hay algo nuevo que enseñar. */
export function setRepaint(fn) {
  repaint = fn;
}

/** Pide un cuadro (ahora o dentro de `ms`). */
export function askRepaint(ms = 0) {
  if (ms > 0) setTimeout(() => repaint(), ms);
  else repaint();
}

/** La foto de esa clave: { img, ready, failed, k } (k: 0..1 mientras aparece). */
export function picture(key, src, still = false) {
  let photo = open.get(key);
  if (photo && photo.src !== src) photo = null;
  if (!photo) {
    const img = new Image();
    photo = { img, src, ready: false, failed: false, at: 0, k: 0 };
    const mine = photo;
    const done = () => {
      if (mine.ready) return;
      mine.ready = true;
      mine.at = performance.now();
      repaint();
    };
    img.onload = () => {
      if (typeof img.decode !== 'function') { done(); return; }
      img.decode().then(done, done);
      setTimeout(done, 400); // con la ventana tapada puede no contestar
    };
    img.onerror = () => { mine.failed = true; repaint(); };
    img.src = src;
  }
  // la última usada, al final: al pasar del límite se van las que hace más que no se ven
  open.delete(key);
  open.set(key, photo);
  while (open.size > MAX_OPEN) open.delete(open.keys().next().value);
  photo.k = photo.ready ? (still ? 1 : Math.min(1, (performance.now() - photo.at) / FADE_MS)) : 0;
  return photo;
}

/** Suelta todas (la isla lleva un rato sin usarse); se vuelven a abrir al enseñarlas. */
export function dropPictures() {
  open.clear();
}

/** Dibuja la foto llenando el recuadro (sobra por los lados) o entera dentro de él. */
export function drawPicture(ctx, img, x, y, w, h, { whole = false, zoom = 1 } = {}) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = (whole ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih)) * zoom;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, x + (w - iw * scale) / 2, y + (h - ih * scale) / 2, iw * scale, ih * scale);
}
