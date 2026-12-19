'use strict';

// =============================================================================
//  main/perf-report.js — Medir cuánto gasta Michi en tu PC (npm run perf)
// -----------------------------------------------------------------------------
//  Arranca Michi con --perf-report: apunta cuánto tardó en mostrarse la isla y,
//  durante 60 s, cada 2 s mira la CPU y la memoria de TODOS sus procesos
//  (el principal, la isla, la Casa, la GPU…). Al terminar escribe el resumen en
//  la consola y en perf-report.json (carpeta de datos de Michi), para comparar
//  el antes y el después de un cambio en el mismo equipo.
//  Consejo: no toques nada mientras mide (así se mide Michi en reposo).
// =============================================================================

const fs = require('node:fs');
const path = require('node:path');

const SAMPLE_MS = 2000;
const DURATION_MS = 60_000;

const enabled = (argv = process.argv) => argv.includes('--perf-report');

/** Una muestra: CPU total (%) y memoria total (MB) sumando todos los procesos. */
function sampleFrom(metrics) {
  let cpu = 0;
  let memoryKb = 0;
  const kinds = {};
  for (const item of Array.isArray(metrics) ? metrics : []) {
    const percent = Number(item?.cpu?.percentCPUUsage) || 0;
    const kb = Number(item?.memory?.workingSetSize) || 0;
    cpu += percent;
    memoryKb += kb;
    const kind = typeof item?.type === 'string' ? item.type : 'Otro';
    kinds[kind] = (kinds[kind] || 0) + kb / 1024;
  }
  return { cpu, memoryMb: memoryKb / 1024, processes: Array.isArray(metrics) ? metrics.length : 0, kinds };
}

const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

/** Resumen de las muestras (la primera se descarta: Electron aún calcula la CPU desde cero). */
function summarize(samples, { startupMs = null } = {}) {
  const list = samples.slice(1);
  const cpu = list.map(s => s.cpu);
  const memory = list.map(s => s.memoryMb);
  const last = list.at(-1) || samples.at(-1) || { kinds: {}, processes: 0 };
  const average = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  return {
    startupMs: Number.isFinite(startupMs) ? Math.round(startupMs) : null,
    samples: list.length,
    cpuAvg: round(average(cpu)), cpuP95: round(percentile(cpu, 95)), cpuMax: round(Math.max(0, ...cpu)),
    memoryAvgMb: round(average(memory), 0), memoryMaxMb: round(Math.max(0, ...memory), 0),
    processes: last.processes,
    memoryByKindMb: Object.fromEntries(Object.entries(last.kinds || {}).map(([kind, mb]) => [kind, round(mb, 0)])),
  };
}

function describe(summary) {
  return [
    '[perf] Resumen de 60 s en reposo:',
    `[perf]   Arranque hasta ver la isla: ${summary.startupMs ?? '?'} ms`,
    `[perf]   CPU (todos los procesos): media ${summary.cpuAvg} %, p95 ${summary.cpuP95} %, máx ${summary.cpuMax} %`,
    `[perf]   Memoria: media ${summary.memoryAvgMb} MB, máx ${summary.memoryMaxMb} MB en ${summary.processes} procesos`,
    `[perf]   Por tipo: ${Object.entries(summary.memoryByKindMb).map(([kind, mb]) => `${kind} ${mb} MB`).join(', ')}`,
  ].join('\n');
}

/** Empieza a medir cuando la isla ya se ve. Solo con --perf-report. */
function startPerfReport({ app, win, now = () => process.uptime() * 1000, setTimer = setInterval, clearTimer = clearInterval, write = fs.writeFileSync, log = console.log } = {}) {
  if (!enabled() || !app || !win) return null;
  let startupMs = null;
  const samples = [];
  const begin = () => {
    if (startupMs !== null) return;
    startupMs = now();
    log(`[perf] La isla se vio a los ${Math.round(startupMs)} ms. Mido 60 s; no toques nada.`);
    const timer = setTimer(() => {
      try { samples.push(sampleFrom(app.getAppMetrics())); } catch {}
      if (samples.length * SAMPLE_MS < DURATION_MS) return;
      clearTimer(timer);
      const summary = { ...summarize(samples, { startupMs }), version: app.getVersion?.() || '', at: new Date().toISOString() };
      log(describe(summary));
      try {
        const file = path.join(app.getPath('userData'), 'perf-report.json');
        write(file, JSON.stringify(summary, null, 2));
        log(`[perf] Guardado en ${file}`);
      } catch {}
    }, SAMPLE_MS);
  };
  win.once('ready-to-show', begin);
  return { begin };
}

module.exports = { enabled, sampleFrom, summarize, describe, startPerfReport, SAMPLE_MS, DURATION_MS };
