'use strict';

// =============================================================================
//  main/perf-report.js — Medir cuánto gasta Michi en tu PC (npm run perf)
// -----------------------------------------------------------------------------
//  Arranca Michi con --perf-report: apunta cuánto tardó en mostrarse la isla,
//  espera a que salga la hojita del modo eficiencia (unos 35 s) y, durante 60 s,
//  cada 2 s mira la CPU y la memoria de TODOS sus procesos (el principal, la
//  isla, la GPU…), más los que Electron no cuenta: el ayudante de Windows y el
//  motor de la IA local. Al terminar escribe el resumen, con la CPU de cada uno,
//  en la consola y en perf-report.json (carpeta de datos de Michi), para comparar
//  el antes y el después de un cambio en el mismo equipo.
//  Consejo: no toques la isla mientras mide (así se mide Michi en reposo).
// =============================================================================

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SAMPLE_MS = 2000;
const DURATION_MS = 60_000;
const REST_WAIT_MS = 90_000; // si en este rato no llega el modo eficiencia, se mide igual (y se dice)

const enabled = (argv = process.argv) => argv.includes('--perf-report');

/** Una muestra: CPU total (%) y memoria total (MB) sumando todos los procesos. */
function sampleFrom(metrics) {
  let cpu = 0;
  let memoryKb = 0;
  const kinds = {};
  const cpuKinds = {};
  for (const item of Array.isArray(metrics) ? metrics : []) {
    const percent = Number(item?.cpu?.percentCPUUsage) || 0;
    const kb = Number(item?.memory?.workingSetSize) || 0;
    cpu += percent;
    memoryKb += kb;
    const kind = typeof item?.type === 'string' ? item.type : 'Otro';
    kinds[kind] = (kinds[kind] || 0) + kb / 1024;
    cpuKinds[kind] = (cpuKinds[kind] || 0) + percent;
  }
  return { cpu, memoryMb: memoryKb / 1024, processes: Array.isArray(metrics) ? metrics.length : 0, kinds, cpuKinds };
}

const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

/** Segundos de procesador gastados por estos procesos: { pid: segundos }. Los que ya no existen no salen. */
function cpuSeconds(pids) {
  const list = pids.filter(pid => Number.isInteger(pid) && pid > 0);
  if (!list.length || process.platform !== 'win32') return Promise.resolve({});
  const script = `Get-Process -Id ${list.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $([long]$_.TotalProcessorTime.TotalMilliseconds)" }`;
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15_000 }, (_error, out) => {
      const found = {};
      for (const [, pid, ms] of String(out || '').matchAll(/^(\d+) (\d+)\s*$/gm)) found[pid] = Number(ms) / 1000;
      resolve(found);
    });
  });
}

/** Los procesos de Michi que Electron no cuenta: { nombre: pid }. */
function outsidePids() {
  const found = {};
  try { found['Ayudante de Windows'] = require('./helper').getHelperPid(); } catch {}
  try { found['Motor de la IA local'] = require('./local-ai').localAiPid(); } catch {}
  return Object.fromEntries(Object.entries(found).filter(([, pid]) => Number.isInteger(pid) && pid > 0));
}

/** CPU media (%, sobre todo el procesador, como el Administrador de tareas) entre dos lecturas de cpuSeconds. */
function outsideCpu(pids, before, after, seconds, cores) {
  const found = {};
  for (const [name, pid] of Object.entries(pids)) {
    if (before[pid] == null || after[pid] == null || !(seconds > 0)) continue;
    found[name] = round(Math.max(0, after[pid] - before[pid]) / seconds / Math.max(1, cores) * 100, 2);
  }
  return found;
}

/** Resumen de las muestras (la primera se descarta: Electron aún calcula la CPU desde cero). */
function summarize(samples, { startupMs = null, resting = null, outside = {} } = {}) {
  const list = samples.slice(1);
  const cpu = list.map(s => s.cpu);
  const memory = list.map(s => s.memoryMb);
  const last = list.at(-1) || samples.at(-1) || { kinds: {}, processes: 0 };
  const average = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const kinds = [...new Set(list.flatMap(s => Object.keys(s.cpuKinds || {})))];
  const cpuByKind = Object.fromEntries(kinds.map(kind => [kind, round(average(list.map(s => s.cpuKinds?.[kind] || 0)), 2)]));
  return {
    resting,
    cpuByKind: { ...cpuByKind, ...outside },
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
    `[perf] Resumen de 60 s ${summary.resting === false ? 'SIN llegar al modo eficiencia' : 'en reposo'}:`,
    `[perf]   Arranque hasta ver la isla: ${summary.startupMs ?? '?'} ms`,
    `[perf]   CPU (Electron, sobre todo el procesador): media ${summary.cpuAvg} %, p95 ${summary.cpuP95} %, máx ${summary.cpuMax} %`,
    `[perf]   CPU de cada parte: ${Object.entries(summary.cpuByKind || {}).map(([kind, cpu]) => `${kind} ${cpu} %`).join(', ') || 'sin datos'}`,
    `[perf]   Memoria: media ${summary.memoryAvgMb} MB, máx ${summary.memoryMaxMb} MB en ${summary.processes} procesos`,
    `[perf]   Por tipo: ${Object.entries(summary.memoryByKindMb).map(([kind, mb]) => `${kind} ${mb} MB`).join(', ')}`,
  ].join('\n');
}

/** Empieza a medir cuando la isla ya se ve y entró en modo eficiencia. Solo con --perf-report. */
function startPerfReport({ app, win, now = () => process.uptime() * 1000, setTimer = setInterval, clearTimer = clearInterval, write = fs.writeFileSync, log = console.log,
  isResting = () => require('./memory-rest').isResting(), outside = outsidePids, readCpu = cpuSeconds, cores = os.cpus().length } = {}) {
  if (!enabled() || !app || !win) return null;
  let startupMs = null;
  const samples = [];

  const finish = async (resting, pids, before, startedAt) => {
    const seconds = (now() - startedAt) / 1000;
    let extra = {};
    try { extra = outsideCpu(pids, await before, await readCpu(Object.values(pids)), seconds, cores); } catch {}
    const summary = { ...summarize(samples, { startupMs, resting, outside: extra }), version: app.getVersion?.() || '', at: new Date().toISOString() };
    log(describe(summary));
    try {
      const file = path.join(app.getPath('userData'), 'perf-report.json');
      write(file, JSON.stringify(summary, null, 2));
      log(`[perf] Guardado en ${file}`);
    } catch {}
    return summary;
  };

  const begin = () => {
    if (startupMs !== null) return null;
    startupMs = now();
    log(`[perf] La isla se vio a los ${Math.round(startupMs)} ms. Espero al modo eficiencia (unos 35 s) y mido 60 s; no toques la isla.`);
    return new Promise(resolve => {
      let waited = 0;
      let measuring = null;
      const timer = setTimer(() => {
        if (!measuring) {
          const resting = isResting();
          if (!resting && (waited += SAMPLE_MS) < REST_WAIT_MS) return;
          log(resting ? '[perf] Modo eficiencia: midiendo…' : '[perf] No llegó el modo eficiencia (¿se usó la isla?); mido igual…');
          const pids = outside();
          measuring = { resting, pids, startedAt: now(), before: Promise.resolve(readCpu(Object.values(pids))).catch(() => ({})) };
        }
        if (!isResting()) measuring.resting = false; // alguien usó la isla mientras medía
        try { samples.push(sampleFrom(app.getAppMetrics())); } catch {}
        if (samples.length * SAMPLE_MS < DURATION_MS) return;
        clearTimer(timer);
        resolve(finish(measuring.resting, measuring.pids, measuring.before, measuring.startedAt));
      }, SAMPLE_MS);
    });
  };
  win.once('ready-to-show', begin);
  return { begin };
}

module.exports = { enabled, sampleFrom, summarize, describe, outsideCpu, startPerfReport, SAMPLE_MS, DURATION_MS, REST_WAIT_MS };
