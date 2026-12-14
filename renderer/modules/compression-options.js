// Opciones de «Convertir» en la bandeja: calidad y tamaño máximo de la copia.
// Sin DOM, para poder probarlo (test/ideas-tanda-d.test.js).

export const QUALITY = { alta: 0.92, media: 0.8, pequena: 0.65 };
export const MAX_SIDES = [0, 2560, 1920, 1280];
export const LOSSY = new Set(['jpg', 'webp', 'pdf']);

/** Lo que recibe el conversor: { quality, maxSide } siempre válidos. */
export function compressionOptions(qualityKey, sizeValue) {
  const quality = Object.hasOwn(QUALITY, qualityKey) ? QUALITY[qualityKey] : QUALITY.alta;
  const side = Number(sizeValue);
  return { quality, maxSide: MAX_SIDES.includes(side) ? side : 0 };
}

/** Tamaño final en píxeles: nunca agranda y conserva la proporción. */
export function scaledSize(width, height, maxSide) {
  const longest = Math.max(width, height);
  if (!maxSide || longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
