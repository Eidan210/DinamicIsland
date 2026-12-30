// =============================================================================
//  renderer/modules/michi-pc.js — «Usar mi PC» en la isla dibujada
// -----------------------------------------------------------------------------
//  Mientras una IA usa tu equipo, la isla es su tarjeta: qué hace, «Terminar» y,
//  si algo sale mal, qué puedes hacer. Aquí se elige la escena según cómo va
//  (main/computer-control.js) y se le pasan los datos; el dibujo está en
//  vendor/michi-isla.js («pcVivo», «pcCierra», «pcListo», «pcColgado», «pcFalla»).
// =============================================================================

import { state } from './state.js';

const SCENES = { live: 'pcVivo', closing: 'pcCierra', closed: 'pcListo', stuck: 'pcColgado', failed: 'pcFalla' };
const MOVES = new Set(['move', 'click', 'double_click', 'right_click', 'drag', 'scroll']);
const MOVE_MS = 1100; // cuánto mueve Michi su ratón tras cada paso con el mouse
// Terminarla es cosa tuya: no hace falta decir por qué. Lo demás sí se cuenta.
const YOURS = new Set(['Detenido por ti', 'Lo detuviste', 'Tarea finalizada', 'Control finalizado']);

let movedAt = 0;

/** La escena de ahora, o '' si no hay nada que enseñar. */
export const pcScene = (status = state.computer) => SCENES[status?.phase] || '';

/** Llegó un paso nuevo. */
export function pcStep(status, now = Date.now()) {
  if (status?.phase === 'live' && !status.held && MOVES.has(status.action)) movedAt = now;
}

/** Pasa los datos al dibujo. `t`: su reloj; `dt`: segundos desde el cuadro anterior. */
export function feedPc(d, t, dt = 1 / 60, now = Date.now()) {
  const status = state.computer;
  if (!pcScene(status)) return; // ya se está yendo: conserva lo suyo
  const scene = pcScene(status);
  const pc = d.pc || (d.pc = { moving: 0, at: {} });
  if (pc.scene !== scene) {
    pc.scene = scene;
    pc.at[scene] = t;
    if (scene === 'pcVivo') pc.step = null; // una tarea nueva no empieza con el último paso de la anterior
  }
  pc.name = status.provider === 'claude' ? 'Claude' : 'Gemini';
  if (status.active) { pc.line = status.detail || ''; pc.held = status.held === true; }
  const reason = status.active ? '' : String(status.endedReason || '').trim();
  pc.reason = YOURS.has(reason) ? '' : reason;
  const want = status.phase === 'live' && !status.held && now - movedAt < MOVE_MS ? 1 : 0;
  pc.moving += (want - pc.moving) * (1 - Math.exp(-dt * 7.6));
}

/** Un botón de la tarjeta. */
export function pressPc(id) {
  if (!id.startsWith('pc:')) return false;
  window.notch?.computer?.press?.(id.slice(3));
  return true;
}
