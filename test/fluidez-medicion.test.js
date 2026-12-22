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
  assert.deepEqual(sample.cpuKinds, { Browser: 0.4, Tab: 1.1, GPU: 0.5 });
  assert.deepEqual(sample.kinds, { Browser: 90, Tab: 150, GPU: 60 });
  assert.deepEqual(perf.sampleFrom(null), { cpu: 0, memoryMb: 0, processes: 0, kinds: {}, cpuKinds: {} });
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

/** Un --perf-report con reloj falso: devuelve lo escrito, lo dicho y cómo avanzar. */
function fakeReport(t, options = {}) {
  const argv = process.argv;
  process.argv = [...argv, '--perf-report'];
  t.after(() => { process.argv = argv; });
  const seen = { written: [], logs: [], cleared: false, clock: 900 };
  let tick;
  const app = { getAppMetrics: () => [metric('Browser', 0.5, 100), metric('Tab', 0.5, 100)], getPath: () => '/datos', getVersion: () => '1.0.0' };
  const win = { once: (event) => { assert.equal(event, 'ready-to-show'); } };
  const report = perf.startPerfReport({ app, win, now: () => seen.clock, setTimer: (fn) => { tick = fn; return 1; }, clearTimer: () => { seen.cleared = true; },
    write: (file, text) => seen.written.push([file, JSON.parse(text)]), log: (line) => seen.logs.push(line), isResting: () => true, outside: () => ({}), readCpu: async () => ({}), ...options });
  seen.done = report.begin();
  seen.advance = (n) => { for (let i = 0; i < n; i++) { seen.clock += perf.SAMPLE_MS; tick(); } };
  return seen;
}

const SAMPLES = perf.DURATION_MS / perf.SAMPLE_MS;

test('con --perf-report mide 60 s en modo eficiencia y guarda el JSON', async (t) => {
  let resting = false;
  const seen = fakeReport(t, { isResting: () => resting });
  seen.advance(16); // 32 s sin hojita: todavía no mide
  assert.equal(seen.cleared, false);
  resting = true;
  seen.advance(SAMPLES);
  await seen.done;
  assert.equal(seen.cleared, true);
  assert.equal(seen.written.length, 1);
  const [file, summary] = seen.written[0];
  assert.match(file.replace(/\\/g, '/'), /\/datos\/perf-report\.json$/);
  assert.equal(summary.startupMs, 900);
  assert.equal(summary.resting, true);
  assert.equal(summary.cpuAvg, 1);
  assert.equal(summary.memoryAvgMb, 200);
  assert.deepEqual(summary.cpuByKind, { Browser: 0.5, Tab: 0.5 });
  assert.ok(seen.logs.some(line => line.includes('Resumen de 60 s en reposo')));
});

test('cuenta también el ayudante de Windows y el motor local', async (t) => {
  let reads = 0;
  const seen = fakeReport(t, { cores: 4, outside: () => ({ 'Ayudante de Windows': 7, 'Motor de la IA local': 8 }),
    readCpu: async () => (++reads === 1 ? { 7: 10, 8: 1 } : { 7: 11.16 }) }); // el motor se cerró a mitad: no se inventa
  seen.advance(SAMPLES);
  const summary = await seen.done;
  assert.equal(summary.cpuByKind['Ayudante de Windows'], 0.5);
  assert.equal('Motor de la IA local' in summary.cpuByKind, false);
  assert.ok(seen.logs.some(line => line.includes('Ayudante de Windows 0.5 %')));
});

test('si no llega el modo eficiencia, o se usa la isla mientras mide, lo dice', async (t) => {
  const never = fakeReport(t, { isResting: () => false });
  never.advance(perf.REST_WAIT_MS / perf.SAMPLE_MS + SAMPLES);
  assert.equal((await never.done).resting, false);
  assert.ok(never.logs.some(line => line.includes('SIN llegar al modo eficiencia')));
  let resting = true;
  const touched = fakeReport(t, { isResting: () => resting });
  touched.advance(5); resting = false; touched.advance(1); resting = true; touched.advance(SAMPLES);
  assert.equal((await touched.done).resting, false);
});
