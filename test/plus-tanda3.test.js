'use strict';

// Michi Premium · tanda 3: Focus con bloqueo (6), monitor del PC (7),
// control rápido (10), bienestar (13), resumen al encender (14) y
// actividades en vivo (15).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const wellCore = require('../main/plus/wellbeing-core');
const wellbeing = require('../main/plus/wellbeing');
const monCore = require('../main/plus/monitor-core');
const monitor = require('../main/plus/monitor');
const sumCore = require('../main/plus/summary-core');
const summary = require('../main/plus/summary');
const blockCore = require('../main/plus/focus-block-core');
const focusBlock = require('../main/plus/focus-block');
const ctlCore = require('../main/plus/controls-core');
const controls = require('../main/plus/controls');
const liveCore = require('../main/plus/live-core');
const live = require('../main/plus/live');
const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');

const MIN = 60 * 1000;
const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

// ---------------------------------------------------------------------------
// Ajustes
// ---------------------------------------------------------------------------

test('ajustes de la tanda 3: valores por defecto y limpieza', () => {
  for (const key of ['wellbeingEyes', 'wellbeingPosture', 'pcMonitorAlerts', 'startupSummary', 'liveActivities']) {
    assert.equal(DEFAULT_SETTINGS[key], true, key);
  }
  assert.equal(DEFAULT_SETTINGS.focusBlock, false, 'el bloqueo empieza apagado');
  assert.equal(DEFAULT_SETTINGS.focusBlockSites, blockCore.DEFAULT_SITES);
  const clean = validateSettings({ ...DEFAULT_SETTINGS, wellbeingEyes: 0, focusBlock: 'sí', focusBlockApps: 42, focusBlockSites: 'a\u0000b'.repeat(400) });
  assert.equal(clean.wellbeingEyes, true, 'solo false lo apaga');
  assert.equal(clean.focusBlock, false, 'solo true lo enciende');
  assert.equal(clean.focusBlockApps, '');
  assert.ok(clean.focusBlockSites.length <= 600 && !clean.focusBlockSites.includes('\u0000'));
});

// ---------------------------------------------------------------------------
// 13 · Bienestar
// ---------------------------------------------------------------------------

test('bienestar: solo cuenta el tiempo frente al PC y en horas de día', () => {
  const settings = { wellbeingEyes: true, wellbeingPosture: true };
  const t = wellCore.newTracker(0);
  const at = (minutes, extra = {}) => wellCore.tick(t, { now: minutes * MIN, idleSeconds: 0, busy: false, settings, hour: 10, ...extra });
  assert.deepEqual(at(19), []);
  assert.deepEqual(at(20), ['eyes']);
  assert.deepEqual(at(39), []);
  assert.deepEqual(at(40), ['eyes']);
  // A los 45 tocan las dos: sale solo la postura (y la vista se reinicia con ella).
  const both = wellCore.newTracker(0);
  assert.deepEqual(wellCore.tick(both, { now: 45 * MIN, idleSeconds: 0, busy: false, settings, hour: 10 }), ['posture']);
  // Levantarse 5 minutos reinicia la cuenta.
  assert.deepEqual(at(50, { idleSeconds: wellCore.AWAY_SECONDS }), []);
  assert.deepEqual(at(69), []);
  assert.deepEqual(at(70), ['eyes']);
  // De noche, en pantalla completa o con el ajuste apagado, nada.
  const night = wellCore.newTracker(0);
  assert.deepEqual(wellCore.tick(night, { now: 60 * MIN, idleSeconds: 0, busy: false, settings, hour: 23 }), []);
  const game = wellCore.newTracker(0);
  assert.deepEqual(wellCore.tick(game, { now: 60 * MIN, idleSeconds: 0, busy: true, settings, hour: 10 }), []);
  const off = wellCore.newTracker(0);
  assert.deepEqual(wellCore.tick(off, { now: 60 * MIN, idleSeconds: 0, busy: false, settings: { wellbeingEyes: false, wellbeingPosture: false }, hour: 10 }), []);
  assert.match(wellCore.message('eyes').text, /20 segundos/);
});

test('bienestar: avisa en la isla solo con Premium', () => {
  let now = 0;
  const notices = [];
  let premium = false;
  wellbeing.configureForTests({
    now: () => now, hour: () => 11, idleSeconds: () => 3, busy: () => false,
    settings: () => ({}), premium: () => premium, addNotice: notice => notices.push(notice),
    setInterval: () => ({ unref() {} }), clearInterval() {},
  });
  now = 21 * MIN;
  assert.deepEqual(wellbeing._internal.step(), []);
  premium = true;
  assert.deepEqual(wellbeing._internal.step(), ['eyes']);
  assert.equal(notices[0].key, 'wellbeing:eyes');
  assert.equal(notices[0].variant, 'notch-drop');
  wellbeing.stopWellbeing();
});

// ---------------------------------------------------------------------------
// 7 · Monitor del PC
// ---------------------------------------------------------------------------

test('monitor: CPU, memoria y disco a partir de los datos del sistema', () => {
  const cpu = (idle, busy) => ({ times: { user: busy, nice: 0, sys: 0, idle, irq: 0 } });
  const a = monCore.cpuTimes([cpu(100, 100), cpu(100, 100)]);
  const b = monCore.cpuTimes([cpu(150, 250), cpu(150, 250)]);
  assert.equal(monCore.cpuPercent(a, b), 75);
  assert.equal(monCore.cpuPercent(null, b), null);
  assert.deepEqual(monCore.memory(16 * 2 ** 30, 4 * 2 ** 30), { usedGb: 12, totalGb: 16, percent: 75 });
  const disk = monCore.disk({ bsize: 4096, blocks: 1e6, bavail: 25e4 });
  assert.equal(disk.percent, 75);
  assert.equal(monCore.disk(null), null);
});

test('monitor: avisa tras un minuto al límite y luego espera', () => {
  const memo = {};
  const hot = { cpu: 97, ram: { percent: 50 } };
  let fired = [];
  for (let i = 0; i < monCore.HOT_SAMPLES; i++) fired.push(monCore.checkAlert(memo, hot, i * 15000));
  assert.deepEqual(fired, [null, null, null, 'cpu']);
  assert.equal(monCore.checkAlert(memo, hot, 5 * 15000), null, 'no repite enseguida');
  assert.equal(monCore.checkAlert(memo, hot, monCore.ALERT_PAUSE_MS + 4 * 15000), 'cpu');
  const ramMemo = {};
  fired = [];
  for (let i = 0; i < monCore.HOT_SAMPLES; i++) fired.push(monCore.checkAlert(ramMemo, { cpu: 99, ram: { percent: 95 } }, i));
  assert.equal(fired.at(-1), 'ram', 'la memoria va primero');
  assert.match(monCore.alertText('ram', { ram: { percent: 95 } }).title, /memoria/);
});

test('monitor: manda muestras a la isla solo mientras se ve', () => {
  const sent = [];
  let busy = 0;
  monitor.configureForTests({
    now: () => 1, cpus: () => [{ times: { user: busy += 10, nice: 0, sys: 0, idle: 10, irq: 0 } }],
    totalmem: () => 8 * 2 ** 30, freemem: () => 2 * 2 ** 30, statfs: () => null,
    settings: () => ({}), premium: () => true, sendToRenderer: (channel, value) => sent.push([channel, value]),
    addNotice() {}, setInterval: () => ({ unref() {} }), clearInterval() {},
  });
  assert.equal(monitor.setWanted(true), true);
  assert.equal(sent[0][0], 'plus:monitor');
  assert.equal(sent[0][1].ram.percent, 75);
  assert.equal(monitor.setWanted(false), false);
  monitor.stopMonitor();
});

// ---------------------------------------------------------------------------
// 14 · Resumen al encender
// ---------------------------------------------------------------------------

test('resumen: saludo, clima, agenda y tareas en dos líneas', () => {
  const now = new Date(2026, 11, 11, 8, 15);
  const at = (h, m) => new Date(2026, 11, 11, h, m).getTime();
  const result = sumCore.buildSummary({
    now,
    weather: { enabled: true, temp: 23.6, label: 'Parcialmente nublado' },
    events: [
      { date: '2026-12-11', time: '10:00', title: 'Clase de cálculo', startMs: at(10, 0), allDay: false },
      { date: '2026-12-11', time: '07:00', title: 'Ya pasó', startMs: at(7, 0), endMs: at(7, 30), allDay: false },
      { date: '2026-12-12', time: '09:00', title: 'Mañana', startMs: at(33, 0), allDay: false },
    ],
    tasks: [{ completed: false, priority: 'urgent' }, { completed: false }, { completed: true }],
  });
  assert.equal(result.title, 'Buenos días');
  assert.match(result.text, /24 °C/);
  assert.match(result.text, /Clase de cálculo/);
  assert.match(result.text, /2 tareas pendientes \(1 urgente\)/);
  assert.equal(sumCore.greeting(20), 'Buenas noches');
  assert.equal(sumCore.shouldShow({ lastDate: '2026-12-11', now }), false);
  assert.equal(sumCore.shouldShow({ lastDate: '2026-12-10', now }), true);
  assert.equal(sumCore.shouldShow({ lastDate: '', now: new Date(2026, 11, 11, 3) }), false, 'de madrugada no');
});

test('resumen: una vez al día y respeta el ajuste', async () => {
  let last = '';
  const notices = [];
  let settings = {};
  summary.configureForTests({
    now: () => new Date(2026, 11, 11, 9), settings: () => settings, premium: () => true,
    readLast: () => last, writeLast: date => { last = date; },
    weather: async () => null, events: () => [], tasks: () => [],
    addNotice: notice => notices.push(notice), onResume() {}, setTimeout: () => ({ unref() {} }),
  });
  assert.ok(await summary.showIfDue());
  assert.equal(await summary.showIfDue(), null, 'ya salió hoy');
  assert.equal(notices.length, 1);
  assert.match(notices[0].text, /Agenda libre/);
  settings = { startupSummary: false };
  assert.equal(await summary.showIfDue({ force: true }), null);
});

// ---------------------------------------------------------------------------
// 6 · Focus con bloqueo
// ---------------------------------------------------------------------------

test('focus con bloqueo: reconoce apps y páginas del navegador', () => {
  const lists = { apps: blockCore.parseApps('Discord, steam.exe, x'), sites: blockCore.parseSites('https://www.YouTube.com/feed, x.com, bad') };
  assert.deepEqual(lists.apps, ['discord', 'steam']);
  assert.deepEqual(lists.sites, ['youtube.com', 'x.com']);
  assert.deepEqual(blockCore.matchBlocked({ rawName: 'Discord.exe', appName: 'Discord', title: '' }, lists), { kind: 'app', name: 'Discord' });
  assert.deepEqual(blockCore.matchBlocked({ rawName: 'chrome', title: 'Lofi beats - YouTube - Google Chrome' }, lists), { kind: 'site', name: 'youtube.com' });
  assert.deepEqual(blockCore.matchBlocked({ rawName: 'msedge', title: 'Inicio / X' }, lists), { kind: 'site', name: 'x.com' });
  assert.equal(blockCore.matchBlocked({ rawName: 'msedge', title: 'Excel - Microsoft Edge' }, lists), null, '«x» suelta, no dentro de otra palabra');
  assert.equal(blockCore.matchBlocked({ rawName: 'code', title: 'youtube.js - Visual Studio Code' }, lists), null, 'las páginas solo en navegadores');
  assert.equal(blockCore.focusActive({ status: 'running', phase: 'break' }), false);
});

test('focus con bloqueo: minimiza solo durante Focus y con el ajuste encendido', () => {
  const sent = [];
  const notices = [];
  let settings = { focusBlock: true, focusBlockApps: 'Discord' };
  let pomodoro = { status: 'running', phase: 'focus', endsAt: new Date(2026, 11, 11, 10, 25).getTime() };
  let now = 10000;
  focusBlock.configureForTests({
    now: () => now, settings: () => settings, premium: () => true, pomodoro: () => pomodoro,
    sendToHelper: command => sent.push(command), onHelperMessage() {}, onHelperStatus() {},
    addNotice: notice => notices.push(notice),
  });
  const discord = { type: 'foreground', rawName: 'Discord', appName: 'Discord', title: 'General' };
  assert.ok(focusBlock._internal.onForeground(discord));
  assert.deepEqual(sent, ['window minimize']);
  assert.match(notices[0].text, /10:25/);
  focusBlock._internal.onForeground(discord); // repetido enseguida: no vuelve a minimizar
  assert.equal(sent.length, 1);
  now += 2000;
  focusBlock._internal.onForeground({ rawName: 'chrome', title: 'Reels • Instagram' });
  assert.equal(sent.length, 2, 'las páginas por defecto también cuentan');
  assert.equal(focusBlock.blockedThisSession(), 2);
  now += 2000;
  pomodoro = { ...pomodoro, phase: 'break' };
  assert.equal(focusBlock._internal.onForeground(discord), null);
  pomodoro = { ...pomodoro, phase: 'focus' };
  settings = { focusBlock: false };
  assert.equal(focusBlock._internal.onForeground(discord), null);
  assert.equal(sent.length, 2);
});

// ---------------------------------------------------------------------------
// 10 · Control rápido
// ---------------------------------------------------------------------------

test('control rápido: limpia la lista de apps y el brillo', () => {
  const apps = ctlCore.cleanApps({ apps: [
    { pid: 10, name: 'Spotify', volume: 80, muted: false, active: false },
    { pid: 20, name: 'Chrome', volume: 140, muted: true, active: true },
    { pid: 20, name: 'Duplicado', volume: 1 },
    { pid: -1, name: 'Mal' },
  ] });
  assert.deepEqual(apps.map(app => app.pid), [20, 10], 'las que suenan primero');
  assert.equal(apps[0].volume, 100);
  assert.deepEqual(ctlCore.cleanMaster({ master: { volume: 58.4, muted: true, name: 'Altavoces' } }), { volume: 58, muted: true, name: 'Altavoces' });
  assert.equal(ctlCore.cleanMaster({ apps: [] }), null);
  assert.equal(ctlCore.parseBrightness('\r\n70\r\n'), 70);
  assert.equal(ctlCore.parseBrightness('Get-CimInstance : Not supported'), null);
  assert.match(ctlCore.brightnessSetScript(42.4), /Brightness=42/);
  assert.equal(ctlCore.brightnessSetScript('x'), null);
});

test('control rápido: pregunta al WinHelper y espera su respuesta', async () => {
  const handlers = {};
  const sent = [];
  controls.configureForTests({
    platform: 'win32', premium: () => true, helperReady: () => true,
    sendToHelper: command => {
      sent.push(command);
      if (command === 'app-volumes' || command.startsWith('master-')) handlers['app-volumes']({ type: 'app-volumes', apps: [{ pid: 4, name: 'Discord', volume: 30, active: true }], master: { volume: command === 'master-volume 40' ? 40 : 70, muted: false } });
      if (command === 'bluetooth get') handlers.bluetooth({ type: 'bluetooth', available: true, on: true });
    },
    onHelperMessage: (type, handler) => { handlers[type] = handler; },
    powershell: async () => '55',
    setTimeout: () => 0, clearTimeout() {},
  });
  const state = await controls.describe();
  assert.equal(state.ok, true);
  assert.equal(state.apps[0].name, 'Discord');
  assert.equal(state.bluetooth.on, true);
  assert.equal(state.brightness, 55);
  assert.deepEqual(sent, ['app-volumes', 'bluetooth get']);
  assert.equal(state.master.volume, 70);
  assert.equal((await controls.setMasterVolume(40)).master.volume, 40);
  assert.deepEqual(await controls.setAppVolume(-3, 10), { ok: false });
});

test('control rápido: el WinHelper entiende las órdenes nuevas', () => {
  const program = read('helpers/WinHelper/Program.cs');
  const module = read('helpers/WinHelper/QuickControlsModule.cs');
  assert.match(program, /QuickControlsModule\.TryRunCommandAsync/);
  for (const command of ['"app-volumes"', '"app-volume"', '"app-mute"', '"master-volume"', '"master-mute"', '"bluetooth"']) assert.ok(module.includes(command), command);
});

// ---------------------------------------------------------------------------
// 15 · Actividades en vivo
// ---------------------------------------------------------------------------

test('actividades: nombres de descargas, velocidad y lo que manda michi-actividad', () => {
  assert.equal(liveCore.isPartial('video.mp4.crdownload'), true);
  assert.equal(liveCore.isPartial('video.mp4'), false);
  assert.equal(liveCore.finalName('informe.pdf.part'), 'informe.pdf');
  assert.equal(liveCore.finalName('Unconfirmed 81234.crdownload'), '');
  assert.equal(liveCore.formatBytes(1536 * 1024), '1,5 MB');
  const report = liveCore.cleanReport({ id: 'abc123', title: 'Compilar', state: 'error', code: 2 });
  assert.equal(report.id, 'task:abc123');
  assert.match(report.detail, /código 2/);
  assert.equal(liveCore.cleanReport({ id: '../x', title: 'Mal' }), null);
  assert.equal(liveCore.cleanReport({ id: 'a', title: '' }), null);
});

test('actividades: sigue una descarga hasta que termina', () => {
  let files = ['juego.zip.crdownload'];
  let now = 0;
  const sizes = { '/dl/juego.zip.crdownload': 1000, '/dl/juego.zip': 5000 };
  const notices = [];
  const broadcasts = [];
  live.configureForTests({
    now: () => now, settings: () => ({}), premium: () => true,
    downloadsDir: () => '/dl', watch: () => ({ on() {}, close() {} }),
    list: () => files, size: file => sizes[file] ?? null, exists: file => file in sizes, join: (a, b) => `${a}/${b}`,
    sendToRenderer: (channel, value) => broadcasts.push(value), addNotice: notice => notices.push(notice),
    setInterval: () => ({ unref() {} }), clearInterval() {}, setTimeout: () => ({ unref() {} }),
  });
  live.startLive();
  assert.equal(live.list()[0].title, 'juego.zip');
  assert.equal(live.list()[0].state, 'running');
  now = 1000;
  files = ['juego.zip'];
  live._internal.scanDownloads();
  assert.equal(live.list()[0].state, 'done');
  assert.equal(notices[0].title, 'Descarga lista');
  assert.ok(broadcasts.length >= 2);
  live.stopLive();
});

test('actividades: POST /activity con el token y solo con Premium', () => {
  let premium = false;
  const notices = [];
  live.configureForTests({
    now: () => 0, settings: () => ({}), premium: () => premium,
    sendToRenderer() {}, addNotice: notice => notices.push(notice), setTimeout: () => ({ unref() {} }),
  });
  assert.deepEqual(live.report({ id: 'a1', title: 'Copia' }), { ok: false, error: 'premium' });
  premium = true;
  assert.deepEqual(live.report({ id: 'a1', title: 'Copia' }), { ok: true });
  assert.deepEqual(live.report({ id: 'a1', title: 'Copia', state: 'done' }), { ok: true });
  assert.deepEqual(notices.map(n => n.title), ['En marcha', 'Terminó']);
  const server = read('main/ai-server.js');
  assert.match(server, /pathname === '\/activity'/);
  assert.match(server, /michi-actividad\.cmd/);
});

// ---------------------------------------------------------------------------
// La isla
// ---------------------------------------------------------------------------

test('la isla: Control rápido, ajustes en la Casa y arranque', () => {
  const html = read('renderer/index.html');
  assert.match(html, /id="quick-controls"/);
  assert.match(html, /id="quick-controls-open"[^>]*hidden/, 'el botón solo aparece con Premium');
  const casa = read('renderer/casa-clawd.html');
  for (const key of ['focusBlock', 'focusBlockApps', 'focusBlockSites', 'wellbeingEyes', 'wellbeingPosture', 'pcMonitorAlerts', 'startupSummary', 'liveActivities']) {
    assert.ok(casa.includes(`data-key="${key}"`), key);
  }
  const main = read('main.js');
  for (const file of ['wellbeing', 'monitor', 'summary', 'focus-block', 'live']) assert.ok(main.includes(`'${file}'`), file);
  const preload = read('preload.js');
  for (const method of ['wantMonitor', 'onMonitor', 'controls', 'setAppVolume', 'setMasterVolume', 'setMasterMute', 'setBluetooth', 'setBrightness', 'liveList', 'onLive']) assert.ok(preload.includes(`${method}:`), method);
});
