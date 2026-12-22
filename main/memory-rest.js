// =============================================================================
//  main/memory-rest.js — Modo reposo (modo eficiencia) de la RAM
// -----------------------------------------------------------------------------
//  La isla avisa cuando lleva 30 s sin usarse. Entonces, en Windows:
//    • los procesos de Michi pasan a «modo eficiencia» (EcoQoS + prioridad
//      baja), lo mismo que el botón del Administrador de tareas;
//    • y el helper recorta UNA vez su memoria (EmptyWorkingSet): lo que no se
//      toca sale de la RAM.
//  Antes el recorte se repetía cada minuto. Cada vez Windows vaciaba la memoria
//  y Michi la volvía a cargar en los segundos siguientes: en el Administrador de
//  tareas la RAM bajaba y subía sin motivo, y recargarla costaba procesador.
//  Ahora se mira cada minuto cuánto ocupa y solo se recorta otra vez si de verdad
//  creció (needsTrim). En cuanto usas la isla todo vuelve a lo normal.
//  En michi.log queda cuánto ocupaba cada proceso (principal, GPU, isla…) al
//  recortar, para saber cuál gasta si algún día sube mucho.
// =============================================================================

'use strict';

const { app } = require('electron');
const { sendToHelper } = require('./helper');
const { state } = require('./state');

const CHECK_MS = 60 * 1000; // en reposo, cada cuánto se mira cuánto ocupa
const SETTLE_MS = 2 * 60 * 1000; // tras un recorte, lo que tarda en volver lo que Michi sí usa
const REST_GAP_MS = 10 * 60 * 1000; // dentro del mismo reposo, entre un recorte y otro
const GROWTH = 1.35;
const GROWTH_MB = 80;

let lastTrimAt = 0;
let baseMb = 0; // lo que ocupa Michi ya asentado tras el último recorte (0 = aún no se sabe)
let watch = null;
let resting = false;
let efficient = new Set(); // los procesos que ya están en modo eficiencia

/**
 * ¿Merece la pena recortar? Al entrar en reposo, si nunca se hizo o Michi creció desde la última
 * vez; dentro del reposo, solo si creció mucho y ya pasó un buen rato.
 */
function needsTrim({ now, lastTrimAt: last, baseMb: base, nowMb, entering }) {
  if (!last) return true;
  if (now - last < (entering ? SETTLE_MS : REST_GAP_MS)) return false;
  if (!base) return entering === true;
  return nowMb > Math.max(base * GROWTH, base + GROWTH_MB);
}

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

/** Lo que ocupan ahora todos los procesos de Michi (MB). */
function totalMb() {
  try { return Math.round(app.getAppMetrics().reduce((sum, m) => sum + (m.memory?.workingSetSize || 0), 0) / 1024); } catch { return 0; }
}

/** Pone en modo eficiencia los procesos que aún no lo estén (puede haber nacido alguno nuevo). */
function goEfficient(pids) {
  const fresh = pids.filter((pid) => !efficient.has(pid));
  efficient = new Set(pids);
  if (fresh.length) sendToHelper(`efficiency-on ${fresh.join(',')}`);
}

function trimIfNeeded(now, entering) {
  const nowMb = totalMb();
  if (!entering && !baseMb && now - lastTrimAt >= SETTLE_MS) baseMb = nowMb;
  if (!needsTrim({ now, lastTrimAt, baseMb, nowMb, entering })) return false;
  const pids = michiPids();
  if (!pids.length) return false;
  try { require('./diag-log').diag('memoria', `reposo: ${memoryLine()}`); } catch {}
  sendToHelper(`trim-memory ${pids.join(',')}`);
  lastTrimAt = now;
  baseMb = 0;
  return true;
}

function restMemory(now = Date.now()) {
  resting = true;
  if (process.platform !== 'win32') return false;
  goEfficient(michiPids());
  require('./window').setPointerResting(true);
  const trimmed = trimIfNeeded(now, true);
  clearInterval(watch);
  watch = setInterval(() => { goEfficient(michiPids()); trimIfNeeded(Date.now(), false); }, CHECK_MS);
  watch.unref?.();
  return trimmed;
}

/** El motor local acaba de cerrarse: si la isla también lo está, se suelta lo que creció al responder. */
function trimAfterWork(now = Date.now()) {
  if (process.platform !== 'win32' || state.isExpanded || state.aiQuickOpen) return false;
  return trimIfNeeded(now, true);
}

/** Usaste la isla: fuera el modo eficiencia (la memoria vuelve sola cuando hace falta). */
function endRest() {
  resting = false;
  clearInterval(watch);
  watch = null;
  if (process.platform === 'win32') require('./window').setPointerResting(false);
  if (!efficient.size) return false;
  efficient = new Set();
  if (process.platform !== 'win32') return false;
  const pids = michiPids();
  if (pids.length) sendToHelper(`efficiency-off ${pids.join(',')}`);
  return true;
}

module.exports = { isResting: () => resting, restMemory, endRest, trimAfterWork, memoryLine, needsTrim };
