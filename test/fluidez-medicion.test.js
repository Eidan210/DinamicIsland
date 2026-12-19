'use strict';

// npm run perf: la medición suma todos los procesos y resume bien las muestras.

const test = require('node:test');
const assert = require('node:assert/strict');
const perf = require('../main/perf-report');

const metric = (type, cpu, mb) => ({ type, cpu: { percentCPUUsage: cpu }, memory: { workingSetSize: mb * 1024 } });

test('una muestra suma la CPU y la memoria de todos los procesos', () => {
  const sample = perf.sampleFrom([metric('Browser', 0.4, 90), metric('Tab', 1.1, 150), metric('GPU', 0.5, 60)]);
  assert.equal(Math.round(sample.cpu * 10) / 10, 2);
  assert.equal(sample.memoryMb, 300);
  assert.equal(sample.processes, 3);
  assert.deepEqual(sample.kinds, { Browser: 90, Tab: 150, GPU: 60 });
  assert.deepEqual(perf.sampleFrom(null), { cpu: 0, memoryMb: 0, processes: 0, kinds: {} });
});

test('el resumen descarta la primera muestra y da media, p95 y máximo', () => {
  const samples = [{ cpu: 40, memoryMb: 999, processes: 3, kinds: {} }];
  for (const cpu of [1, 1, 2, 1, 6]) samples.push({ cpu, memoryMb: 300, processes: 3, kinds: { Tab: 150 } });
  const summary = perf.summarize(samples, { startupMs: 1234.4 });
  assert.equal(summary.samples, 5);
  assert.equal(summary.cpuAvg, 2.2);
  assert.equal(summary.cpuP95, 6);
  assert.equal(summary.cpuMax, 6);
  assert.equal(summary.memoryAvgMb, 300);
  assert.equal(summary.memoryMaxMb, 300);
  assert.equal(summary.startupMs, 1234);
  assert.match(perf.describe(summary), /media 2\.2 %/);
});

test('sin --perf-report no mide nada', () => {
  assert.equal(perf.enabled(['electron', '.']), false);
  assert.equal(perf.enabled(['electron', '.', '--perf-report']), true);
  assert.equal(perf.startPerfReport({ app: {}, win: { once() { throw new Error('no debería escuchar'); } } }), null);
});

test('con --perf-report mide 60 s desde que se ve la isla y guarda el JSON', (t) => {
  t.after(() => { process.argv = argv; });
  const argv = process.argv;
  process.argv = [...argv, '--perf-report'];
  let onReady; let tick; let cleared = false; const written = []; const logs = [];
  const app = { getAppMetrics: () => [metric('Browser', 0.5, 100), metric('Tab', 0.5, 100)], getPath: () => '/datos', getVersion: () => '1.0.0' };
  const win = { once: (event, fn) => { assert.equal(event, 'ready-to-show'); onReady = fn; } };
  perf.startPerfReport({ app, win, now: () => 900, setTimer: (fn) => { tick = fn; return 1; }, clearTimer: () => { cleared = true; }, write: (file, text) => written.push([file, JSON.parse(text)]), log: (line) => logs.push(line) });
  onReady();
  for (let i = 0; i < perf.DURATION_MS / perf.SAMPLE_MS; i++) tick();
  assert.equal(cleared, true);
  assert.equal(written.length, 1);
  assert.match(written[0][0].replace(/\\/g, '/'), /\/datos\/perf-report\.json$/);
  assert.equal(written[0][1].startupMs, 900);
  assert.equal(written[0][1].cpuAvg, 1);
  assert.equal(written[0][1].memoryAvgMb, 200);
  assert.ok(logs.some(line => line.includes('Resumen de 60 s')));
});
