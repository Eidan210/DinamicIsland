// =============================================================================
//  renderer/modules/glide.js — Una barra que avanza sola con la canción
// -----------------------------------------------------------------------------
//  La barra de progreso de la página Música y la línea de luz del borde de la
//  isla (light.js) hacen lo mismo: un elemento a todo lo ancho que se desplaza
//  (translate, de −100 % a 0) según por dónde va la canción.
//
//  En vez de recolocarlo cada segundo, lanzamos UNA animación de transform (la
//  lleva el compositor, sin tocar JS ni maquetar) desde la posición actual
//  hasta el final de la canción. Solo se recoloca cuando la posición real se
//  aparta de lo previsto (salto, pausa, otra canción), no en cada aviso. Con
//  las animaciones apagadas, queda quieta donde esté hasta el siguiente aviso.
//
//  Avanza a saltos (2 por segundo), no de forma continua: medido en una
//  pantalla de 240 Hz, la versión lineal obligaba a redibujar la ventana 240
//  veces por segundo durante toda la canción (más de un núcleo de CPU con la
//  isla cerrada). A este tamaño cada salto mueve menos de un píxel.
// =============================================================================

import { isMotionReduced } from './utils.js';

const DRIFT_S = 1.5; // diferencia tolerada (en segundos) antes de recolocar
const STEPS_PER_SECOND = 2; // dibujos por segundo mientras avanza

/** @param {HTMLElement|null} element el elemento que se desplaza */
export function createGlide(element) {
  let animation = null;
  let anchor = null; // { key, at, from }: dónde y cuándo empezó la animación actual

  function cancel() {
    animation?.cancel();
    animation = null;
    anchor = null;
  }

  /**
   * Sitúa el elemento según `media` (state.media) y lo deja avanzando solo.
   * playing: false → se queda quieto en su sitio (pausa).
   */
  function sync(media, { playing = true, now = Date.now() } = {}) {
    if (!element || typeof element.animate !== 'function') return;
    const clock = Number.isFinite(now) ? now : Date.now();
    const { duration, position, timestamp, title, artist } = media;
    if (!(duration > 0)) {
      cancel();
      element.style.translate = '-100% 0';
      return;
    }
    const speed = media.rate > 0 ? media.rate : 1;
    const elapsed = playing ? ((clock - timestamp) / 1000) * speed : 0;
    const current = Math.min(Math.max(position + elapsed, 0), duration);
    const key = `${title}|${artist}|${duration}|${speed}|${playing}`;

    if (animation && anchor.key === key) {
      const expected = anchor.from + ((clock - anchor.at) / 1000) * speed;
      if (Math.abs(expected - current) < DRIFT_S) return; // va bien: no la toques
    }

    const place = `${(current / duration - 1) * 100}% 0`;
    cancel();
    element.style.translate = place;
    if (!playing || isMotionReduced() || current >= duration) return;
    anchor = { key, at: clock, from: current };
    const seconds = (duration - current) / speed;
    animation = element.animate([{ translate: place }, { translate: '0% 0' }], {
      duration: seconds * 1000,
      easing: `steps(${Math.max(1, Math.round(seconds * STEPS_PER_SECOND))}, end)`,
      fill: 'forwards',
    });
  }

  return { sync, cancel };
}
