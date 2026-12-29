// =============================================================================
//  renderer/modules/michi-juego.js — «Juego detectado» en la isla dibujada
// -----------------------------------------------------------------------------
//  Una sola escena («avisoJuego», en vendor/michi-isla.js) que cambia de fase sin
//  cerrarse: pregunta por tu juego (offer), espera el permiso de Windows (permiso),
//  prepara Bestia (starting) y dice si quedó activo (active) o no (error).
//  Los datos los lleva main/gaming.js: `prompt` es la pregunta y `follow`, lo que
//  pasa después del sí. Los botones pulsan los de siempre (gaming.js).
// =============================================================================

import { state } from './state.js';

const OFFER_MS = 30000;
const BUTTONS = ['gaming-invitation-accept', 'gaming-invitation-decline'];

/** Lo que falta para que la pregunta se vaya sola: de 1 a 0. */
export const offerLeft = (prompt, now = Date.now()) => Math.max(0, Math.min(1, (prompt.expiresAt - now) / (prompt.lasts || OFFER_MS)));

/** Pasa la invitación al dibujo. Devuelve la de antes si llegó la de otro juego con esta aún a la vista. */
export function feedGame(isl, ctx, now = Date.now()) {
  const d = isl.data, { prompt, follow } = state.gaming || {};
  d.av = d.av || {};
  const cur = d.av.avisoJuego;
  if (prompt) {
    if (cur?.id === prompt.id) {
      cur.left = offerLeft(prompt, now);
      const at = BUTTONS.indexOf(document.activeElement?.id); // con el teclado: cuál tiene el foco
      cur.focus = at < 0 ? null : at;
      return null;
    }
    d.av.avisoJuego = { id: prompt.id, name: prompt.name || 'tu juego', phase: 'offer', left: offerLeft(prompt, now) };
    return cur || null;
  }
  if (!follow?.phase) return null; // ya se está yendo: conserva lo suyo
  if (cur?.id !== follow.id) d.av.avisoJuego = { id: follow.id, name: follow.name, phase: follow.phase, why: follow.why };
  else if (cur.phase !== follow.phase) isl.gamePhase(ctx, follow.phase, { why: follow.why });
  return null;
}

/** «Activar Bestia» o «Ahora no». */
export function pressGame(id) {
  document.getElementById(BUTTONS[id === 'game:yes' ? 0 : 1])?.click();
  return true;
}
