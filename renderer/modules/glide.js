// =============================================================================
//  renderer/modules/glide.js — Una barra que avanza sola con la canción
// -----------------------------------------------------------------------------
//  La barra de progreso de la página Música y la línea de luz del borde de la
//  isla (light.js) hacen lo mismo: un elemento a todo lo ancho que se desplaza
//  (translate, de −100 % a 0) según por dónde va la canción.
//
//  En vez de recolocarlo cada segundo, lanzamos UNA animación lineal de
//  transform (la lleva el compositor, sin tocar JS ni maquetar) desde la
//  posición actual hasta el final de la canción. Solo se recoloca cuando la
//  posición real se aparta de lo previsto (salto, pausa, otra canción), no en
//  cada aviso. Con las animaciones apagadas, queda quieta donde esté hasta el
//  siguiente aviso.
// =============================================================================

import { isMotionReduced } from './utils.js';

const DRIFT_S = 1.5; // diferencia tolerada (en segundos) antes de recolocar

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
  function sync(media, { playing = true } = {}) {
    if (!element || typeof element.animate !== 'function') return;
    const { duration, position, timestamp, title, artist } = media;
    if (!(duration > 0)) {
      cancel();
      element.style.translate = '-100% 0';
      return;
    }
    const speed = media.rate > 0 ? media.rate : 1;
    const elapsed = playing ? ((Date.now() - timestamp) / 1000) * speed : 0;
    const now = Math.min(Math.max(position + elapsed, 0), duration);
    const key = `${title}|${artist}|${duration}|${speed}|${playing}`;

    if (animation && anchor.key === key) {
      const expected = anchor.from + ((Date.now() - anchor.at) / 1000) * speed;
      if (Math.abs(expected - now) < DRIFT_S) return; // va bien: no la toques
    }

    const place = `${(now / duration - 1) * 100}% 0`;
    cancel();
    element.style.translate = place;
    if (!playing || isMotionReduced() || now >= duration) return;
    anchor = { key, at: Date.now(), from: now };
    animation = element.animate([{ translate: place }, { translate: '0% 0' }], {
      duration: ((duration - now) / speed) * 1000,
      easing: 'linear',
      fill: 'forwards',
    });
  }

  return { sync, cancel };
}
