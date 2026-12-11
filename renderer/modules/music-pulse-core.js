// =============================================================================
//  renderer/modules/music-pulse-core.js — Cálculos de la isla al ritmo (sin DOM)
// -----------------------------------------------------------------------------
//  Guarda el último cuadro que mandó el WinHelper (cuatro bandas, nivel y golpe
//  de graves) y suaviza el nivel y el golpe para que el brillo y la carátula
//  respiren sin parpadear. eq.js lee de aquí las bandas reales.
// =============================================================================

const FRESH_MS = 280; // un cuadro más viejo que esto ya no cuenta (el helper manda 24 por segundo)
const ATTACK_MS = 45; // sube deprisa con el golpe…
const RELEASE_MS = 240; // …y baja despacio
const BEAT_MS = 150; // lo que tarda en apagarse un golpe

let last = null; // { bands, level, beat, at }

const clamp01 = value => Math.min(1, Math.max(0, Number(value) || 0));

/** Guarda un cuadro del helper (at: performance.now()). Devuelve si trae golpe. */
export function setPulseFrame(frame, at) {
  if (!frame || !Array.isArray(frame.bands)) return false;
  last = { bands: [0, 1, 2, 3].map(i => clamp01(frame.bands[i])), level: clamp01(frame.level), beat: frame.beat === true, at };
  return last.beat;
}

export function clearPulse() {
  last = null;
}

/** Las bandas si el cuadro es reciente y suena algo; si no, null (eq.js vuelve a su paseo). */
export function liveBands(now) {
  if (!last || now - last.at > FRESH_MS) return null;
  return last.level > 0 || last.bands.some(Boolean) ? last.bands : null;
}

/** El nivel que trae el último cuadro (0 si es viejo). */
export function liveLevel(now) {
  return last && now - last.at <= FRESH_MS ? last.level : 0;
}

/** Altura objetivo de una barra a partir de su banda (0–1) dentro de [min, peak]. */
export function bandTarget(band, peak = 1, min = 0.25) {
  return min + clamp01(band) * (peak - min);
}

/** Acerca `current` a `target`: rápido al subir, despacio al bajar. */
export function smoothLevel(current, target, dtMs) {
  const tau = target > current ? ATTACK_MS : RELEASE_MS;
  const blend = 1 - Math.exp(-Math.max(0, dtMs) / tau);
  return current + (target - current) * blend;
}

/** El golpe se apaga solo. */
export function decayBeat(beat, dtMs) {
  return beat * Math.exp(-Math.max(0, dtMs) / BEAT_MS);
}

/** Lo que se pinta: intensidad del brillo y tamaño de la carátula. */
export function pulseLook(level, beat) {
  const l = clamp01(level);
  const b = clamp01(beat);
  return {
    near: Math.round(30 + l * 65),
    far: Math.round(20 + l * 70),
    size: Math.round(9 + b * 9 + l * 4),
    cover: Number((1 + b * 0.07).toFixed(3)),
  };
}

/** Segundos que lleva la canción ahora mismo (como song-progress.js). */
export function songPosition(media, now = Date.now()) {
  const duration = Number(media.duration) || 0;
  const rate = media.rate > 0 ? media.rate : 1;
  const elapsed = media.status === 'playing' ? Math.max(0, (now - (media.timestamp || now)) / 1000) * rate : 0;
  return Math.max(0, Math.min(duration, (Number(media.position) || 0) + elapsed));
}

