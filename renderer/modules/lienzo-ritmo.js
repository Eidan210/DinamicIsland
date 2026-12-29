// =============================================================================
//  renderer/modules/lienzo-ritmo.js — A qué ritmo se pinta la isla
// -----------------------------------------------------------------------------
//  La isla cerrada siempre tiene algo vivo (Michi respira, las barritas de la
//  música suben y bajan), y por eso el lienzo se pintaba en CADA refresco de la
//  pantalla: 60, 144 o 240 veces por segundo todo el día, aunque nadie la mirara.
//  Eso era casi todo el consumo de Michi en reposo.
//
//  Aquí se decide cuántos cuadros hacen falta de verdad en cada momento:
//    • algo cambia, se abre, se cierra o la tocas → el ritmo de la pantalla
//      (los muelles y las transiciones van a 144 o 240 Hz si el monitor los da);
//    • en uso, sin nada que cambie (paneles abiertos, barritas, Michi) → 90;
//    • isla cerrada en reposo (modo eficiencia: 30 s sin usarla) → 45 lo que se
//      mueve rápido y 15 cuando Michi solo respira (menos de un píxel por cuadro).
//      Las animaciones se diseñaron a 24 y 8 por segundo: sigue muy por encima.
//  En un monitor más lento que eso manda el monitor (60 Hz → 60).
//  Sin DOM: se prueba en test/lienzo-ritmo.test.js.
// =============================================================================

/** Tras un cambio, cuánto se sigue pintando al ritmo completo (cubre la transición más larga). */
export const FULL_AFTER_MS = 1600;

export const SMOOTH = 90; // en uso
const LIVELY = 45; // en reposo: barritas, paseos, el ruedo de «Trabajando»
const BREATHING = 15; // en reposo: Michi dormido o quieto

// Las formas cerradas que pueden quedarse horas en pantalla. En ellas el lienzo además se encoge a la isla.
const LASTING = new Set(['reposo', 'musica', 'temporizador', 'claude', 'hecho', 'llamadaActiva', 'actividad', 'reunion', 'cuenta', 'cuentaFin', 'pensando']);

export function canShrink(proto) {
  return LASTING.has(proto);
}

/** Cuadros por segundo que bastan cuando hace rato que nada cambia. `lively`: la actividad tiene algo que se mueve deprisa. */
export function calmFps(proto, { paused = false, onBreak = false, awake = false, lively = true, resting = false } = {}) {
  if (!resting || !LASTING.has(proto)) return SMOOTH;
  if (proto === 'hecho') return BREATHING;
  if (proto === 'reposo') return awake ? LIVELY : BREATHING;
  if (proto === 'musica') return paused ? BREATHING : LIVELY;
  if (proto === 'temporizador') return onBreak ? LIVELY : BREATHING;
  if (['actividad', 'reunion', 'cuenta', 'cuentaFin', 'pensando'].includes(proto)) return lively ? LIVELY : BREATHING;
  return LIVELY;
}

// Lo que se lee aquí cambia cada segundo (lo que queda, lo que lleva, por dónde va la canción)
const COUNTING = new Set(['temporizador', 'focoVivo', 'musicaAbierta', 'claude', 'llamadaActiva', 'dictado', 'heyEscucha', 'heyRespuesta', 'avisoJuego', 'actividad', 'actividadAbierta', 'reunion', 'reunionAbierta', 'cuenta', 'cuentaAbierta', 'pensandoAbierta']);

/**
 * Con «reducir movimiento» no hay bucle: solo se pinta cuando algo cambia, y los tiempos se quedaban
 * parados. Cuánto falta (ms) para que cambie lo que se lee: el segundo siguiente o, si no, el minuto.
 */
export function untilTick(proto, now = Date.now()) {
  const every = COUNTING.has(proto) || proto.startsWith('panel') ? 1000 : 60000;
  return every - (now % every) + 15;
}

/** Cada cuánto refresca la pantalla (ms), contando el hueco entre cuadros seguidos. */
export function learnRefresh(refreshMs, gapMs) {
  if (!(gapMs > 2 && gapMs < 40)) return refreshMs;
  return gapMs < refreshMs ? gapMs : refreshMs + (Math.min(gapMs, 17) - refreshMs) * 0.02;
}

/**
 * Cuándo toca el cuadro siguiente. Se cuenta desde el que tocaba y no desde el que se pintó: así
 * 90 por segundo son 90 de media también en monitores de 144 o 240 Hz, que no son múltiplos.
 */
export function nextDue(due, paintedAt, fps) {
  const period = 1000 / fps;
  return due > 0 && Math.abs(paintedAt - due) < period ? due + period : paintedAt + period;
}

/** ¿Ya toca? (el refresco más cercano al momento previsto) */
export function isDue(ms, due, refreshMs) {
  return ms >= due - refreshMs / 2;
}

/** Espera (ms) antes de pedir el cuadro, o 0 si falta tan poco que se pide ya. */
export function waitFor(due, now, refreshMs) {
  const wait = Math.floor(due - now - refreshMs / 2);
  return wait >= 4 ? wait : 0;
}

/** El recuadro del dibujo, en píxeles enteros y sin salirse de la ventana. */
export function calmBox(box, width, height) {
  const x = Math.max(0, Math.floor(box.x)), y = Math.max(0, Math.floor(box.y));
  return { x, y, w: Math.min(width, Math.ceil(box.x + box.w)) - x, h: Math.min(height, Math.ceil(box.y + box.h)) - y };
}
