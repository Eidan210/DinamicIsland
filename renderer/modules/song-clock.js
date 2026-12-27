// =============================================================================
//  renderer/modules/song-clock.js — La posición de la canción, igual en todas partes
// -----------------------------------------------------------------------------
//  La página Música, la isla dibujada y el reproductor flotante preguntan aquí
//  por dónde va la canción y cuándo encender cada línea, para ir a la par.
//
//  main/media-clock.js corrige la posición cuando la app la cuenta mejor. Si la
//  corrección es pequeña, no saltamos: la posición que se ve se acerca a la
//  buena poco a poco (drift) y nunca va hacia atrás. Un salto de verdad (adelantar,
//  otra canción) se aplica al momento.
// =============================================================================

export const LYRIC_LEAD = 0.2; // s: la línea sube un poquito antes (tarda eso en llegar); sus palabras, a su hora
const JUMP_S = 1.5; // más que esto es un salto, no una corrección
const SETTLE_MS_PER_S = 1700; // lo que tarda en corregirse un segundo de diferencia

const rateOf = (media) => (media.rate > 0 ? media.rate : 1);

/** Lo que falta por corregir en `now` (segundos; positivo = se ve adelantada). */
function driftAt(media, now) {
  if (!media.drift || !(media.driftMs > 0)) return 0;
  const left = 1 - Math.max(0, now - media.driftFrom) / media.driftMs;
  return left > 0 ? media.drift * Math.min(1, left) : 0;
}

/** Posición en segundos, sin recortar a la duración. */
function rawPosition(media, now, status = media.status) {
  const elapsed = status === 'playing' ? ((now - media.timestamp) / 1000) * rateOf(media) : 0;
  return (Number(media.position) || 0) + elapsed + driftAt(media, now);
}

/** Por dónde va la canción (segundos), entre 0 y su duración. */
export function songPositionAt(media, now = Date.now()) {
  const position = Math.max(rawPosition(media, now), 0);
  return media.duration > 0 ? Math.min(position, media.duration) : position;
}

/** Los tres campos de la corrección en marcha al pasar de `previous` a `next` (la misma canción). */
export function settleDrift(previous, next, now = Date.now()) {
  const none = { drift: 0, driftMs: 0, driftFrom: 0 };
  if (!previous || previous.title !== next.title || previous.artist !== next.artist) return none;
  // Al pausar, la app ya se paró: la posición que manda es la buena.
  if (previous.status !== 'playing' || next.status !== 'playing') return none;
  const drift = rawPosition(previous, now) - rawPosition({ ...next, drift: 0 }, now);
  if (Math.abs(drift) < 0.02 || Math.abs(drift) >= JUMP_S) return none;
  return { drift, driftMs: (Math.abs(drift) * SETTLE_MS_PER_S) / rateOf(next), driftFrom: now };
}

/** Posición con la que se elige y se ilumina la letra (con el adelanto y tu ajuste). */
export function lyricPositionAt(media, offset = 0, now = Date.now()) {
  return songPositionAt(media, now) + LYRIC_LEAD + (Number(offset) || 0);
}

/** ms (reales) hasta que la canción llegue a `seconds`, contando la corrección en marcha. */
export function msUntil(media, seconds, now = Date.now()) {
  const rate = rateOf(media);
  const wait = ((seconds - rawPosition(media, now)) / rate) * 1000;
  const drift = driftAt(media, now);
  if (!drift) return wait;
  const left = media.driftMs - (now - media.driftFrom);
  // Mientras dura la corrección, la posición avanza a otro paso.
  const pace = rate - drift / (left / 1000);
  const during = ((seconds - rawPosition(media, now)) / pace) * 1000;
  return during <= left ? during : wait + (drift / rate) * 1000;
}
