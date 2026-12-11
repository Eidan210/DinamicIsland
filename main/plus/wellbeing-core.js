// =============================================================================
//  main/plus/wellbeing-core.js — Recordatorios de bienestar (Premium), la lógica
// -----------------------------------------------------------------------------
//  Cada minuto se mira cuánto llevas seguido frente al PC. Si te alejaste
//  (5 min sin tocar teclado ni ratón), eso ya cuenta como descanso y se empieza
//  de cero. Cuando llevas 20 min seguidos, descansa la vista (regla 20-20-20);
//  a los 45, revisa la postura. Nunca con un juego o video a pantalla completa:
//  el aviso espera a que salgas.
//  Sin Electron: lo prueba test/plus-tanda3.test.js.
// =============================================================================

'use strict';

const AWAY_SECONDS = 5 * 60; // 5 min sin tocar nada = descanso
const KINDS = Object.freeze({
  eyes: { minutes: 20, setting: 'wellbeingEyes' },
  posture: { minutes: 45, setting: 'wellbeingPosture' },
});
const MESSAGES = Object.freeze({
  eyes: { title: 'Descansa la vista', text: 'Mira algo a unos 6 metros durante 20 segundos' },
  posture: { title: 'Revisa tu postura', text: 'Espalda recta, hombros sueltos y la pantalla a la altura de los ojos' },
});

function newTracker(now = Date.now()) {
  return { activeSince: now, last: { eyes: now, posture: now } };
}

/**
 * Un paso del reloj (cada minuto). Devuelve los avisos que tocan ahora.
 * @param {{activeSince:number,last:{eyes:number,posture:number}}} tracker  (se actualiza)
 * @param {{now:number, idleSeconds:number, busy:boolean, settings:object, hour:number}} input
 */
function tick(tracker, { now, idleSeconds, busy, settings = {}, hour }) {
  if (!Number.isFinite(idleSeconds) || idleSeconds >= AWAY_SECONDS) {
    // Te alejaste: cuenta como descanso para todo.
    tracker.activeSince = now;
    tracker.last.eyes = now;
    tracker.last.posture = now;
    return [];
  }
  if (busy || hour < 7 || hour >= 22) return [];
  const due = [];
  for (const [kind, { minutes, setting }] of Object.entries(KINDS)) {
    if (settings[setting] === false) { tracker.last[kind] = now; continue; }
    if (now - tracker.last[kind] >= minutes * 60 * 1000) {
      due.push(kind);
      tracker.last[kind] = now;
    }
  }
  // La postura incluye mirar lejos: no se juntan dos avisos.
  if (due.includes('posture') && due.includes('eyes')) return ['posture'];
  return due;
}

function message(kind) {
  return MESSAGES[kind] || null;
}

module.exports = { AWAY_SECONDS, KINDS, newTracker, tick, message };
