// =============================================================================
//  main/memory-rest.js — Modo reposo (modo eficiencia) de la RAM
// -----------------------------------------------------------------------------
//  La isla avisa cuando lleva 30 s sin usarse. Entonces, en Windows:
//    • el helper recorta la memoria de todos los procesos de Michi
//      (EmptyWorkingSet): lo que no se toca sale de la RAM;
//    • y los pone en «modo eficiencia» (EcoQoS + prioridad baja), lo mismo que
//      el botón del Administrador de tareas. Se repite cada minuto mientras
//      siga en reposo, y en cuanto usas la isla todo vuelve a lo normal.
//  En michi.log queda cuánto ocupaba cada proceso (principal, GPU, isla…) al
//  entrar en reposo, para saber cuál gasta si algún día sube mucho.
// =============================================================================

'use strict';

const { app } = require('electron');
const { sendToHelper } = require('./helper');

const MIN_GAP_MS = 60 * 1000;
let lastRest = 0;
let efficient = false;

function michiPids() {
  try { return app.getAppMetrics().map((m) => m.pid).filter((pid) => Number.isInteger(pid) && pid > 0); } catch { return []; }
}

/** Cuánto ocupa cada clase de proceso (MB), para el registro. */
function memoryLine() {
  try {
    const parts = app.getAppMetrics().map((m) => {
      const mb = Math.round(((m.memory?.privateBytes || m.memory?.workingSetSize || 0) / 1024));
      return `${m.type}${m.name ? `(${m.name})` : ''}=${mb}MB`;
    });
    return parts.join(' ');
  } catch { return ''; }
}

function restMemory(now = Date.now()) {
  if (now - lastRest < MIN_GAP_MS) return false;
  lastRest = now;
  if (process.platform !== 'win32') return false;
  const pids = michiPids();
  if (!pids.length) return false;
  try { require('./diag-log').diag('memoria', `reposo: ${memoryLine()}`); } catch {}
  sendToHelper(`trim-memory ${pids.join(',')}`);
  if (!efficient) { efficient = true; sendToHelper(`efficiency-on ${pids.join(',')}`); }
  return true;
}

/** Usaste la isla: fuera el modo eficiencia (la memoria vuelve sola cuando hace falta). */
function endRest() {
  if (!efficient) return false;
  efficient = false;
  if (process.platform !== 'win32') return false;
  const pids = michiPids();
  if (pids.length) sendToHelper(`efficiency-off ${pids.join(',')}`);
  return true;
}

module.exports = { restMemory, endRest, memoryLine };
