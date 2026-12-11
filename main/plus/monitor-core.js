// =============================================================================
//  main/plus/monitor-core.js — Monitor del PC (Premium), la lógica
// -----------------------------------------------------------------------------
//  CPU (comparando dos lecturas de os.cpus()), RAM y disco del sistema, y
//  cuándo avisar de que el PC va al límite (un minuto seguido, con pausa de
//  15 min entre avisos). Sin Electron: lo prueba test/plus-tanda3.test.js.
// =============================================================================

'use strict';

const GB = 1024 ** 3;

/** Suma los tiempos de todos los núcleos: { idle, total }. */
function cpuTimes(cpus) {
  let idle = 0, total = 0;
  for (const cpu of Array.isArray(cpus) ? cpus : []) {
    const t = cpu?.times || {};
    for (const key of ['user', 'nice', 'sys', 'idle', 'irq']) {
      const value = Number(t[key]) || 0;
      total += value;
      if (key === 'idle') idle += value;
    }
  }
  return { idle, total };
}

/** Uso de CPU entre dos lecturas, de 0 a 100 (null si no hay datos). */
function cpuPercent(before, after) {
  if (!before || !after) return null;
  const total = after.total - before.total;
  const idle = after.idle - before.idle;
  if (!(total > 0) || idle < 0) return null;
  return Math.max(0, Math.min(100, Math.round((1 - idle / total) * 100)));
}

const round1 = value => Math.round(value * 10) / 10;

function memory(total, free) {
  if (!(total > 0) || !(free >= 0)) return null;
  const used = Math.max(0, total - free);
  return { usedGb: round1(used / GB), totalGb: round1(total / GB), percent: Math.round((used / total) * 100) };
}

/** fs.statfsSync → disco usado. */
function disk(statfs) {
  const size = Number(statfs?.bsize) * Number(statfs?.blocks);
  const free = Number(statfs?.bsize) * Number(statfs?.bavail);
  if (!(size > 0) || !(free >= 0)) return null;
  const used = size - free;
  return { freeGb: Math.round(free / GB), totalGb: Math.round(size / GB), percent: Math.round((used / size) * 100) };
}

const CPU_LIMIT = 90;
const RAM_LIMIT = 92;
const HOT_SAMPLES = 4; // 4 lecturas de 15 s = un minuto seguido
const ALERT_PAUSE_MS = 15 * 60 * 1000;

/**
 * ¿Toca avisar? Lleva la cuenta de lecturas seguidas al límite.
 * @returns {null|'cpu'|'ram'}
 */
function checkAlert(memo, sample, now) {
  const cpuHot = sample?.cpu != null && sample.cpu >= CPU_LIMIT;
  const ramHot = sample?.ram != null && sample.ram.percent >= RAM_LIMIT;
  memo.cpu = cpuHot ? (memo.cpu || 0) + 1 : 0;
  memo.ram = ramHot ? (memo.ram || 0) + 1 : 0;
  if (memo.lastAlert && now - memo.lastAlert < ALERT_PAUSE_MS) return null;
  const kind = memo.ram >= HOT_SAMPLES ? 'ram' : memo.cpu >= HOT_SAMPLES ? 'cpu' : null;
  if (kind) memo.lastAlert = now;
  return kind;
}

function alertText(kind, sample) {
  const gb = value => String(value).replace('.', ',');
  if (kind === 'ram') return { title: 'La memoria va casi llena', text: `${gb(sample.ram.usedGb)} de ${gb(sample.ram.totalGb)} GB en uso. Cierra pestañas o apps que no uses` };
  if (kind === 'cpu') return { title: 'El procesador va al límite', text: `${sample.cpu} % desde hace un minuto` };
  return null;
}

module.exports = { cpuTimes, cpuPercent, memory, disk, checkAlert, alertText, CPU_LIMIT, RAM_LIMIT, HOT_SAMPLES, ALERT_PAUSE_MS };
