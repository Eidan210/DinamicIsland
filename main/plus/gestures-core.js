// =============================================================================
//  main/plus/gestures-core.js — Atajos con gestos sobre la isla (lógica pura)
// -----------------------------------------------------------------------------
//  Premium · 12 funciones más, tanda D. A los lados sigue siendo cambiar de
//  canción (swipe.js). Esto añade:
//    • Deslizar hacia abajo (dos dedos en el touchpad, la rueda o arrastrar):
//      abrir Ctrl+K o abrir la isla.
//    • Mantener pulsada la isla: dictar mientras la sujetas, o abrir Ctrl+K.
//  Los umbrales viven aquí para que las pruebas y renderer/modules/plus-gestures.js
//  digan lo mismo.
// =============================================================================

'use strict';

const DOWN_ACTIONS = ['palette', 'expand', 'off'];
const HOLD_ACTIONS = ['dictate', 'palette', 'off'];

const WHEEL_THRESHOLD = 60; // px de desplazamiento vertical acumulado hacia abajo
const WHEEL_GAP_MS = 250; // ms sin rueda = otro gesto
const DRAG_START = 6; // px antes de que cuente como arrastre
const DRAG_THRESHOLD = 22; // px hacia abajo para que cuente
const HOLD_MS = 550; // cuánto hay que mantener pulsado
const HOLD_SLOP = 6; // px que se puede mover el ratón sin cancelar la pulsación

function cleanGestureDown(value) {
  return DOWN_ACTIONS.includes(value) ? value : 'palette';
}

function cleanGestureHold(value) {
  return HOLD_ACTIONS.includes(value) ? value : 'off';
}

/** ¿Este arrastre es «hacia abajo»? (más vertical que horizontal y suficiente). */
function isDownDrag(dx, dy) {
  return dy >= DRAG_THRESHOLD && Math.abs(dy) > Math.abs(dx) * 1.5;
}

module.exports = {
  DOWN_ACTIONS, HOLD_ACTIONS, WHEEL_THRESHOLD, WHEEL_GAP_MS, DRAG_START, DRAG_THRESHOLD, HOLD_MS, HOLD_SLOP,
  cleanGestureDown, cleanGestureHold, isDownDrag,
};
