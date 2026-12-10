// =============================================================================
//  main/idle.js — ¿Estás delante del PC? (para que Clawd se duerma)
// -----------------------------------------------------------------------------
//  Clawd se duerme cuando llevas un rato sin tocar el ratón ni el teclado
//  ("clawdSleepMinutes", 5 min por defecto) o cuando bloqueas el PC, y se
//  despierta (contento) al volver.
//
//  Windows no avisa de "el usuario volvió", así que preguntamos cuánto llevas
//  sin tocar nada (powerMonitor.getSystemIdleTime): cada 30 s mientras está
//  despierto y cada 3 s mientras duerme (para despertarse en cuanto vuelves).
//  Bloquear y suspender detienen el sondeo. Desbloquear y reanudar llegan
//  como eventos del sistema y lo reinician.
// =============================================================================

'use strict';

const { powerMonitor } = require('electron');
const { state } = require('./state');
const { sendToRenderer } = require('./bridge');

// NOTCH_IDLE_CHECK_MS solo sirve para las pruebas (comprobar más a menudo).
const AWAKE_CHECK_MS = Number(process.env.NOTCH_IDLE_CHECK_MS) || 30 * 1000;
const ASLEEP_CHECK_MS = 3 * 1000;

let sleeping = false;
let locked = false; // el PC está bloqueado
let suspended = false; // el PC está suspendido
let timer = null;
let stopped = false;
let listenersRegistered = false;

function isSleeping() {
  return sleeping;
}

function setSleeping(next) {
  if (next === sleeping) return;
  sleeping = next;
  sendToRenderer('clawd:sleep', sleeping);
}

function check() {
  clearTimeout(timer);
  timer = null;
  if (stopped) return;
  if (!state.settings.clawd) {
    setSleeping(false);
    return; // sin Clawd no hace falta mirar nada
  }
  if (locked || suspended) {
    setSleeping(true);
    return;
  }
  const idleSeconds = powerMonitor.getSystemIdleTime();
  setSleeping(idleSeconds >= state.settings.clawdSleepMinutes * 60);
  if (!stopped) {
    timer = setTimeout(check, sleeping ? ASLEEP_CHECK_MS : AWAKE_CHECK_MS);
  }
}

function onLockScreen() {
  locked = true;
  check();
}

function onUnlockScreen() {
  locked = false;
  check();
}

function onSuspend() {
  suspended = true; // al suspender, a dormir
  check();
}

function onResume() {
  suspended = false; // (si sigue bloqueado, sigue durmiendo hasta que desbloquees)
  check();
}

function startIdleWatch() {
  stopped = false;
  if (!listenersRegistered && powerMonitor && typeof powerMonitor.on === 'function') {
    powerMonitor.on('lock-screen', onLockScreen);
    powerMonitor.on('unlock-screen', onUnlockScreen);
    powerMonitor.on('suspend', onSuspend);
    powerMonitor.on('resume', onResume);
    listenersRegistered = true;
  }
  check();
}

function stopIdleWatch() {
  stopped = true;
  clearTimeout(timer);
  timer = null;
  if (listenersRegistered && powerMonitor && typeof powerMonitor.removeListener === 'function') {
    powerMonitor.removeListener('lock-screen', onLockScreen);
    powerMonitor.removeListener('unlock-screen', onUnlockScreen);
    powerMonitor.removeListener('suspend', onSuspend);
    powerMonitor.removeListener('resume', onResume);
  }
  listenersRegistered = false;
}

/** Al guardar settings.json ("clawd", "clawdSleepMinutes"): se aplica al momento. */
function onSettingsChanged() {
  check();
}

module.exports = { startIdleWatch, stopIdleWatch, isSleeping, onSettingsChanged };
