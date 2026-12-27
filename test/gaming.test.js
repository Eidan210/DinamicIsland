'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createGamingController, inspectSource, normalizeTelemetry, PROFILE } = require('../main/gaming');

const sourceText = `# fixture only; never changes Windows
param([switch]$DryRun)
$script:Version = '11.3'
function Start-GameSession { }
function Restore-GameSession { }
function Invoke-GameMonitor { }
function Get-GpuTelemetry { }
function Read-Config { }
if ($MyInvocation.InvocationName -ne '.') { }
`;
function fixture(t, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-gaming-'));
  const bat = path.join(dir, 'MODO_BESTIA_PRO.bat');
  fs.writeFileSync(bat, '@echo off');
  fs.writeFileSync(path.join(dir, 'MODO_BESTIA_PRO.ps1'), sourceText);
  fs.writeFileSync(path.join(dir, 'games_config.json'), JSON.stringify({ esports: ['cs2', 'CS2.exe', 'Valorant-Win64-Shipping'], aaa: ['eldenring'] }));
  const calls = []; const events = []; const ticks = new Set(); const delays = new Map();
  const manager = createGamingController({
    sourcePath: bat, dataDir: path.join(dir, 'control'), bridgePath: path.join(dir, 'GamingBridge.ps1'),
    emit: value => events.push(structuredClone(value)),
    timers: { setInterval: cb => { ticks.add(cb); return cb; }, clearInterval: cb => ticks.delete(cb), setTimeout: (cb, ms) => { delays.set(cb, ms); return cb; }, clearTimeout: cb => delays.delete(cb) },
    spawn(command, args, options) {
      const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
      child.killed = false; child.kill = () => { child.killed = true; child.emit('exit', 0); };
      calls.push({ command, args, options, child }); return child;
    },
    ...extra,
  });
  t.after(() => { manager.dispose(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { dir, bat, manager, calls, events, tick: () => [...ticks].forEach(cb => cb()), expire: () => [...delays.keys()].forEach(cb => cb()) };
}
function request(call) { return call.args[call.args.indexOf('-RequestPath') + 1]; }
function stateFor(file, data) {
  const token = JSON.parse(fs.readFileSync(file, 'utf8')).token;
  fs.writeFileSync(file + '.status', JSON.stringify({ token, at: Date.now(), phase: 'active', startedAt: Date.now(), events: [], ...data }));
}

test('Gaming is passive until visible and never starts optimization on load', t => {
  const f = fixture(t);
  assert.equal(f.calls.length, 0);
  assert.equal(f.manager.getState().phase, 'idle');
  assert.equal(f.manager.getState().source.configuredGames, 3);
  assert.deepEqual(f.manager.getState().profile, PROFILE);
  f.manager.setVisible(true); f.manager.setVisible(true);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].args[f.calls[0].args.indexOf('-Mode') + 1], 'Observe');
  assert.equal(f.calls[0].options.windowsHide, true);
  f.manager.setVisible(false);
  assert.equal(f.calls[0].child.killed, true);
});
test('explicit start passes only a fixed worker request and the reviewed script hash', t => {
  const f = fixture(t); f.manager.setVisible(true);
  f.manager.start(); f.manager.start();
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].child.killed, true);
  const req = JSON.parse(fs.readFileSync(request(f.calls[1]), 'utf8'));
  assert.equal(req.action, 'start');
  assert.equal(req.sourceHash, inspectSource(f.bat).hash);
  assert.equal(req.parentPid, process.pid);
  assert.match(req.token, /^[a-f0-9]{32}$/);
  assert.equal(f.manager.getState().profile.menu, 1);
  assert.equal(f.manager.getState().profile.cpuProfile, 3);
  assert.equal(f.calls[1].args.includes('-Command'), false);
});
test('stop signals the exact session token, waits for confirmation and never kills the worker', t => {
  const f = fixture(t); f.manager.start(); const call = f.calls[0], file = request(call);
  stateFor(file, { phase: 'active' }); f.tick();
  assert.equal(f.manager.getState().phase, 'active');
  f.manager.stop();
  assert.equal(fs.readFileSync(file + '.stop', 'utf8'), JSON.parse(fs.readFileSync(file)).token);
  assert.equal(f.manager.getState().phase, 'restoring');
  assert.equal(call.child.killed, false);
  stateFor(file, { phase: 'active', at: Date.now() + 1 }); f.tick();
  assert.equal(f.manager.getState().phase, 'restoring', 'late telemetry cannot undo a pending stop');
  stateFor(file, { phase: 'idle', at: Date.now() + 2, message: 'Restaurado' }); call.child.emit('exit', 0);
  assert.equal(f.manager.getState().phase, 'idle');
});
test('UAC cancellation recovers the controls and allows another attempt', t => {
  const f = fixture(t); f.manager.start(); f.calls[0].child.emit('exit', 1223);
  assert.equal(f.manager.getState().phase, 'error');
  assert.match(f.manager.getState().message, /cancelado/);
  f.manager.start(); assert.equal(f.calls.length, 2);
});
test('launch errors and unexpected worker exit do not report an active session', t => {
  const f = fixture(t); f.manager.start(); f.calls[0].child.emit('error', new Error('ENOENT'));
  assert.equal(f.manager.getState().phase, 'error');
  assert.match(f.manager.getState().message, /PowerShell/);
  f.manager.start(); f.calls[1].child.emit('exit', 1);
  assert.equal(f.manager.getState().phase, 'error');
});
test('stale and foreign status files cannot replace the current session', t => {
  const f = fixture(t); f.manager.start(); const file = request(f.calls[0]);
  stateFor(file, { token: 'wrong' }); f.tick(); assert.equal(f.manager.getState().phase, 'starting');
  stateFor(file, { at: 100 }); f.tick(); assert.equal(f.manager.getState().phase, 'active');
  stateFor(file, { at: 99, phase: 'idle' }); f.tick(); assert.equal(f.manager.getState().phase, 'active');
});
test('recovery uses the original restore entry and does not start a new gaming session', t => {
  const f = fixture(t); fs.mkdirSync(path.join(f.dir, 'state')); fs.writeFileSync(path.join(f.dir, 'state', 'session.json'), '{}');
  f.manager.setVisible(true); assert.equal(f.manager.getState().source.recoveryNeeded, true);
  f.manager.restore();
  assert.equal(JSON.parse(fs.readFileSync(request(f.calls[1]))).action, 'restore');
  assert.equal(f.manager.getState().phase, 'restoring');
});
test('shutdown signals restoration without terminating the elevated worker', t => {
  const f = fixture(t); f.manager.start(); const call = f.calls[0], file = request(call);
  f.manager.dispose();
  assert.equal(fs.existsSync(file + '.stop'), true); assert.equal(call.child.killed, false);
});
test('unavailable or unsupported sources cannot spawn a worker', t => {
  const f = fixture(t); fs.writeFileSync(path.join(f.dir, 'MODO_BESTIA_PRO.ps1'), sourceText.replace("'11.3'", "'12.0'"));
  f.manager.start(); assert.equal(f.calls.length, 0); assert.equal(f.manager.getState().source.available, false);
  assert.throws(() => f.manager.selectSource('C:\\invalid.ps1'));
});
test('changing script during an active session cannot redirect recovery', t => {
  const f = fixture(t); f.manager.start();
  f.manager.selectSource('C:\\invalid.bat');
  assert.equal(f.manager.getState().source.path, f.bat);
});
test('read-only telemetry tolerates chunked output and normalizes missing and invalid GPU values', t => {
  const f = fixture(t); f.manager.setVisible(true); const call = f.calls[0];
  const line = JSON.stringify({ gpu: { Name: 'RTX fixture', Util: 67, Temp: null, Power: 'N/A', VramTotal: 6144 }, games: [{ name: 'cs2', pid: 23, memory: 5000 }], acOnline: false }) + '\n';
  call.child.stdout.write(line.slice(0, 15)); call.child.stdout.write(line.slice(15));
  const s = f.manager.getState().telemetry;
  assert.equal(s.gpu.utilization, 67); assert.equal(s.gpu.temperature, null); assert.equal(s.gpu.power, null);
  assert.equal(s.acOnline, false); assert.equal(s.games[0].name, 'cs2'); assert.ok(s.ramTotalGB > 0);
  assert.equal(normalizeTelemetry({ gpu: { Util: -5, Temp: 1000 }, games: [{ name: 'fake', pid: -1 }] }).games.length, 0);
  f.manager.setVisible(false); call.child.stdout.write(line);
  assert.equal(f.manager.getState().telemetry, s);
});

test('the existing Windows helper takes read-only samples and discards results after Gaming closes', async t => {
  const requests = [];
  const f = fixture(t, { native: {
    supported: () => true,
    request: (command, names) => new Promise(resolve => requests.push({ command, names, resolve })),
  } });
  f.manager.setVisible(true);
  assert.equal(f.calls.length, 0);
  assert.equal(requests[0].command, 'gaming-sample');
  assert.ok(requests[0].names.includes('cs2'));
  f.tick();
  assert.equal(requests.length, 1);
  f.manager.setVisible(false);
  requests[0].resolve({ gpu: { name: 'RTX', util: 55 } });
  await Promise.resolve();
  assert.equal(f.manager.getState().telemetry.gpu, null, 'lo que llega tarde se descarta');
  f.manager.setVisible(true);
  requests[1].resolve({ gpu: { name: 'RTX', util: 62, temp: 75 }, acOnline: false });
  await Promise.resolve();
  assert.equal(f.manager.getState().telemetry.gpu.utilization, 62);
  assert.equal(f.manager.getState().telemetry.acOnline, false);
});

test('foreground game discovery offers Bestia without starting an observer or optimization', async t => {
  const queried = [];
  const f = fixture(t, { probeGame: async name => { queried.push(name); return [{ name: 'cs2', pid: 42, startedAt: 1000, memory: 400 }]; } });
  await f.manager.handleForeground({ rawName: 'chrome', title: 'Browser' });
  assert.equal(queried.length, 0);
  await f.manager.handleForeground({ rawName: 'CS2.exe', title: 'Counter-Strike 2' });
  assert.equal(queried.length, 1); assert.equal(f.calls.length, 0);
  assert.equal(f.manager.getState().prompt.name, 'Counter-Strike 2');
  assert.equal(f.manager.getState().phase, 'idle');
});
test('declining or timing out never activates Bestia or repeats for the same launch', async t => {
  let pid = 42;
  const f = fixture(t, { probeGame: async () => [{ name: 'cs2', pid, startedAt: pid * 1000 }] });
  await f.manager.handleForeground({ rawName: 'cs2' });
  f.manager.declineOffer(f.manager.getState().prompt.id);
  assert.equal(f.manager.getState().prompt, null); assert.equal(f.calls.length, 0);
  await f.manager.handleForeground({ rawName: 'cs2' }); assert.equal(f.manager.getState().prompt, null);
  pid = 43; await f.manager.handleForeground({ rawName: 'cs2' }); assert.ok(f.manager.getState().prompt);
  f.expire(); assert.equal(f.manager.getState().prompt, null); assert.equal(f.calls.length, 0);
});
test('only the current unexpired invitation can explicitly activate Bestia', async t => {
  let now = 1000;
  const f = fixture(t, { now: () => now, probeGame: async () => [{ name: 'cs2', pid: 42, startedAt: 100 }] });
  await f.manager.handleForeground({ rawName: 'cs2' }); const offer = f.manager.getState().prompt;
  f.manager.acceptOffer('old'); assert.equal(f.calls.length, 0);
  f.manager.acceptOffer(offer.id); assert.equal(f.calls.length, 1);
  assert.equal(f.manager.getState().prompt, null); assert.equal(f.manager.getState().phase, 'starting');
  const expired = fixture(t, { now: () => now, probeGame: async () => [{ name: 'cs2', pid: 43, startedAt: 100 }] });
  await expired.manager.handleForeground({ rawName: 'cs2' }); const id = expired.manager.getState().prompt.id;
  now += 30001; expired.manager.acceptOffer(id); assert.equal(expired.calls.length, 0);
  assert.equal(expired.manager.getState().prompt, null);
});
test('games do not generate invitations during an active session or while the island is paused', async t => {
  let allowed = false, queries = 0;
  const f = fixture(t, { canOffer: () => allowed, probeGame: async () => { queries++; return [{ name: 'cs2', pid: 42 }]; } });
  await f.manager.handleForeground({ rawName: 'cs2' }); assert.equal(queries, 0);
  allowed = true; f.manager.start(); await f.manager.handleForeground({ rawName: 'cs2' });
  assert.equal(queries, 0); assert.equal(f.manager.getState().prompt, null);
});
test('a game lookup that finishes after switching applications cannot display an obsolete invitation', async t => {
  let resolve;
  const f = fixture(t, { probeGame: () => new Promise(done => { resolve = done; }) });
  const pending = f.manager.handleForeground({ rawName: 'cs2' });
  await f.manager.handleForeground({ rawName: 'chrome' });
  resolve([{ name: 'cs2', pid: 42 }]); await pending;
  assert.equal(f.manager.getState().prompt, null);
});
test('game detection picks up changes to the configured list without restarting Notch', async t => {
  const f = fixture(t, { probeGame: async () => [{ name: 'NewGame', pid: 99, startedAt: 7000 }] });
  await f.manager.handleForeground({ rawName: 'NewGame' }); assert.equal(f.manager.getState().prompt, null);
  const file = path.join(f.dir, 'games_config.json');
  fs.writeFileSync(file, JSON.stringify({ esports: ['NewGame'], aaa: [] }));
  const later = new Date(Date.now() + 2000); fs.utimesSync(file, later, later);
  await f.manager.handleForeground({ rawName: 'NewGame' });
  assert.equal(f.manager.getState().prompt.processName, 'NewGame'); assert.equal(f.calls.length, 0);
});

test('sin tu script ni el ayudante de Windows, Gaming mide el equipo igual y no lanza nada', t => {
  const f = fixture(t, { sourcePath: path.join(os.tmpdir(), 'no-existe', 'MODO_BESTIA_PRO.bat') });
  f.manager.setVisible(true);
  const seen = f.events.at(-1);
  assert.equal(f.calls.length, 0, 'sin PowerShell');
  assert.equal(seen.source.available, false);
  assert.ok(seen.telemetry.ramTotalGB > 0 && seen.telemetry.ramUsedGB > 0);
  assert.equal(seen.telemetry.cores, os.cpus().length);
  assert.ok(seen.telemetry.disk.usedGB <= seen.telemetry.disk.totalGB);
  assert.equal(seen.telemetry.gpu, null);
  const count = f.events.length;
  f.tick();
  assert.equal(f.events.length, count + 1);
  f.manager.setVisible(false);
  f.tick();
  assert.equal(f.events.length, count + 1, 'al salir de Gaming deja de medir');
});

test('Gaming dibujado: sin script enseña el equipo, y tu script queda como un extra', () => {
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/michi-panel.js'), 'utf8');
  const code = source.slice(source.indexOf('function gamingTools('), source.indexOf('function gamingData(')).replace('export ', '');
  const view = new Function(`${code}\nreturn gamingView;`)();
  const telemetry = { at: 1, cpu: 42, cores: 12, ramUsedGB: 8, ramTotalGB: 16, disk: { usedGB: 210, totalGB: 420 }, gpu: null, games: [] };
  const plain = view({ phase: 'idle', source: { available: false }, telemetry });
  assert.equal(plain.title, 'Tu equipo');
  assert.equal(plain.status, 'Todo tranquilo');
  assert.deepEqual([plain.gauge, plain.gaugeLabel], [42, 'Procesador']);
  assert.deepEqual(plain.rows.map(([name, use]) => [name, use]), [['CPU', 42], ['RAM', 50], ['Disco', 50]]);
  assert.deepEqual(plain.tools.map(([name]) => name), ['Biblioteca', 'Gráficos', 'Procesos', 'Bestia']);
  const card = view({ phase: 'idle', source: { available: true }, telemetry: { ...telemetry, gpu: { name: 'NVIDIA GeForce RTX 3050 Laptop GPU', utilization: 61, temperature: 64, power: 40, vramUsedMB: 2048 } } });
  assert.equal(card.gaugeLabel, 'GPU · RTX 3050');
  assert.deepEqual(card.rows.map(([name]) => name), ['GPU', 'CPU', 'RAM']);
  assert.deepEqual(card.tools.map(([name]) => name), ['Bestia', 'Biblioteca', 'Gráficos', 'Mis juegos']);
  assert.equal(view({ source: {}, telemetry: { ...telemetry, cpu: 95 } }).status, 'El procesador va al límite');
  assert.equal(view({ source: {}, telemetry: null }).status, 'Midiendo tu equipo…');
});
