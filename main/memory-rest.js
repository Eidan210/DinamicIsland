// =============================================================================
//  main/memory-rest.js — Modo reposo de la RAM
// -----------------------------------------------------------------------------
//  La isla avisa cuando lleva 30 s sin usarse. Entonces, en Windows, el helper
//  recorta la memoria de todos los procesos de Michi (EmptyWorkingSet): lo que
//  no se está tocando sale de la RAM y vuelve al instante cuando se usa. Como
//  mucho una vez por minuto.
// =============================================================================

'use strict';

const { app } = require('electron');
const { sendToHelper } = require('./helper');

const MIN_GAP_MS = 60 * 1000;
let lastRest = 0;

function restMemory(now = Date.now()) {
  if (now - lastRest < MIN_GAP_MS) return false;
  lastRest = now;
  if (process.platform !== 'win32') return false;
  let pids = [];
  try { pids = app.getAppMetrics().map((m) => m.pid).filter((pid) => Number.isInteger(pid) && pid > 0); } catch {}
  if (!pids.length) return false;
  sendToHelper(`trim-memory ${pids.join(',')}`);
  return true;
}

module.exports = { restMemory };
