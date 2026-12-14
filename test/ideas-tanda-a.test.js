// =============================================================================
//  test/ideas-tanda-a.test.js — Ideas de diciembre, tanda A
// -----------------------------------------------------------------------------
//  • Avisos con botones: Ahorro de energía (batería baja), Abrir y Mostrar
//    (descarga lista). La página nunca recibe rutas.
//  • El brillo de la pantalla en la isla, como el volumen.
//  • La regla de minutos del Focus.
// =============================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const core = require('../main/notice-actions-core');
const brightness = require('../main/brightness-watch');

function registry() {
  let n = 0;
  return core.createActionRegistry({ randomToken: () => `token_${String(++n).padStart(4, '0')}` });
}

test('botones de aviso: solo se abren archivos que no se ejecutan', () => {
  assert.equal(core.canOpenSafely('C:\\Users\\Eidan\\Downloads\\informe.PDF'), true);
  assert.equal(core.canOpenSafely('foto.jpeg'), true);
  for (const file of ['setup.exe', 'x.msi', 'run.bat', 'a.ps1', 'atajo.lnk', 'script.js', 'sin-extension']) {
    assert.equal(core.canOpenSafely(file), false, file);
  }
  const actions = registry();
  assert.equal(actions.register({ type: 'open-file', label: 'Abrir', file: 'setup.exe' }), null);
  assert.deepEqual(actions.register({ type: 'show-file', label: 'Mostrar', file: 'setup.exe' }), { type: 'show-file', label: 'Mostrar', token: 'token_0001' });
  assert.deepEqual(actions.register({ type: 'battery-saver', label: '  Ahorro   de energía ' }), { type: 'battery-saver', label: 'Ahorro de energía' });
  assert.equal(actions.register({ type: 'borrar-todo', label: 'x' }), null);
  assert.equal(actions.register({ type: 'open-file', label: '', file: 'a.pdf' }), null);
});

test('botones de aviso: la ficha manda, la página no puede pedir otra ruta ni otra acción', async () => {
  const actions = registry();
  const calls = [];
  const handlers = {
    batterySaver: () => { calls.push(['saver']); return { ok: true }; },
    openFile: (file) => { calls.push(['open', file]); return { ok: true }; },
    showFile: (file) => { calls.push(['show', file]); return { ok: true }; },
  };
  const open = actions.register({ type: 'open-file', label: 'Abrir', file: '/dl/informe.pdf' });
  const show = actions.register({ type: 'show-file', label: 'Mostrar', file: '/dl/informe.pdf' });
  assert.deepEqual(await actions.run({ type: 'open-file', token: open.token }, handlers), { ok: true });
  assert.deepEqual(await actions.run({ type: 'show-file', token: show.token }, handlers), { ok: true });
  assert.deepEqual(await actions.run({ type: 'battery-saver' }, handlers), { ok: true });
  // Una ficha de «Mostrar» no sirve para «Abrir», ni una inventada para nada.
  assert.equal((await actions.run({ type: 'open-file', token: show.token }, handlers)).ok, false);
  assert.equal((await actions.run({ type: 'open-file', token: 'token_9999' }, handlers)).ok, false);
  assert.equal((await actions.run({ type: 'rm', token: open.token }, handlers)).ok, false);
  assert.deepEqual(calls, [['open', '/dl/informe.pdf'], ['show', '/dl/informe.pdf'], ['saver']]);
});

test('botones de aviso: las fichas caducan y no crecen sin límite', async () => {
  let now = 0;
  let n = 0;
  const actions = core.createActionRegistry({ randomToken: () => `tok_${String(++n).padStart(5, '0')}`, now: () => now, ttlMs: 1000 });
  const first = actions.register({ type: 'show-file', label: 'Mostrar', file: '/dl/a.zip' });
  for (let i = 0; i < 60; i++) actions.register({ type: 'show-file', label: 'Mostrar', file: `/dl/${i}.zip` });
  assert.ok(actions.size() <= 40);
  assert.equal((await actions.run({ type: 'show-file', token: first.token }, { showFile: () => ({ ok: true }) })).ok, false);
  const fresh = actions.register({ type: 'show-file', label: 'Mostrar', file: '/dl/b.zip' });
  now = 5000;
  actions.register({ type: 'battery-saver', label: 'Ahorro' });
  actions.register({ type: 'show-file', label: 'Mostrar', file: '/dl/c.zip' });
  assert.equal((await actions.run({ type: 'show-file', token: fresh.token }, { showFile: () => ({ ok: true }) })).ok, false, 'caducó');
});

test('botones de aviso: el aviso guarda como mucho 2 botones limpios', () => {
  const clean = core.cleanActions([
    { type: 'open-file', label: 'Abrir', token: 'abcDEF12_-' },
    { type: 'show-file', label: 'Mostrar', token: 'mal token con espacios' },
    { type: 'battery-saver', label: 'Ahorro de energía', token: 'ignorado', extra: 'fuera' },
    { type: 'show-file', label: 'Mostrar', token: 'abcDEF12_-x' },
  ]);
  assert.deepEqual(clean, [
    { type: 'open-file', label: 'Abrir', token: 'abcDEF12_-' },
    { type: 'battery-saver', label: 'Ahorro de energía' },
  ]);
  assert.deepEqual(core.cleanActions('no'), []);
  // main/notices.js las pasa por cleanActions; la página por cleanNoticeActions.
  assert.match(read('main/notices.js'), /cleanActions\(actions\)/);
  const page = read('renderer/modules/notices.js');
  const source = page.match(/const ACTION_TYPES = [^\n]+\n[\s\S]*?\n}\n/)[0].replace('export function', 'function');
  const context = {};
  vm.runInNewContext(`${source}\nthis.cleanNoticeActions = cleanNoticeActions;`, context);
  const fromPage = context.cleanNoticeActions([{ type: 'show-file', label: ' Mostrar ', token: 'x'.repeat(90) }, { type: 'evil', label: 'x' }, null]);
  assert.equal(fromPage.length, 1);
  assert.equal(fromPage[0].label, 'Mostrar');
  assert.equal(fromPage[0].token.length, 64);
});

test('botones de aviso: IPC, preload y la isla están conectados', () => {
  assert.match(read('main/ipc.js'), /onRendererRequest\('notices:action'/);
  assert.match(read('preload.js'), /ipcRenderer\.invoke\('notices:action'/);
  const html = read('renderer/index.html');
  assert.match(html, /id="alert-actions"[^>]*hidden/);
  const handlers = read('main/notice-actions.js');
  assert.match(handlers, /ms-settings:batterysaver/);
  assert.match(handlers, /showItemInFolder/);
  // La batería baja y la muy baja ofrecen el botón de Ahorro de energía.
  const battery = read('renderer/modules/battery.js');
  assert.match(battery, /type: 'battery-saver'/);
  assert.equal((battery.match(/actions: SAVER_ACTION/g) || []).length, 2);
});

test('descarga lista: el aviso trae Abrir y Mostrar (y un programa solo Mostrar)', () => {
  const live = require('../main/plus/live');
  const actions = registry();
  const notices = [];
  let files = [];
  live.configureForTests({
    now: () => 1000,
    settings: () => ({}),
    premium: () => true,
    downloadsDir: () => '/dl',
    watch: () => ({ on() {}, close() {} }),
    list: () => files,
    size: () => 2048,
    exists: () => true,
    join: path.posix.join,
    sendToRenderer: () => {},
    addNotice: (notice) => notices.push(notice),
    registerAction: (action) => actions.register(action),
    setInterval: () => ({ unref() {} }), clearInterval() {}, setTimeout: () => ({ unref() {} }),
  });
  try {
    live.startLive();
    files = ['informe.pdf.crdownload', 'setup.exe.crdownload'];
    live._internal.scanDownloads();
    files = ['informe.pdf', 'setup.exe'];
    live._internal.scanDownloads();
    const pdf = notices.find((notice) => notice.key === 'live:download:informe.pdf.crdownload');
    const exe = notices.find((notice) => notice.key === 'live:download:setup.exe.crdownload');
    assert.deepEqual(pdf.actions.map((action) => action.type), ['open-file', 'show-file']);
    assert.deepEqual(exe.actions.map((action) => action.type), ['show-file']);
    assert.ok(pdf.actions.every((action) => !JSON.stringify(action).includes('/dl')), 'la ruta no viaja a la página');
  } finally {
    live.configureForTests(null);
  }
});

test('brillo: lee el PowerShell y solo avisa cuando cambia de verdad', () => {
  assert.deepEqual(brightness.parseLine('I:40'), { kind: 'initial', level: 0.4 });
  assert.deepEqual(brightness.parseLine('B:100\r'), { kind: 'change', level: 1 });
  assert.deepEqual(brightness.parseLine('N'), { kind: 'none' });
  assert.equal(brightness.parseLine('B:abc'), null);
  assert.equal(brightness.parseLine('Get-Help'), null);

  const sent = [];
  let kills = 0;
  let stdout;
  const child = { stdout: { on: (event, cb) => { stdout = cb; } }, on() {}, kill: () => { kills++; } };
  let enabled = true;
  const watch = brightness.createBrightnessWatch({ platform: 'win32', enabled: () => enabled, send: (value) => sent.push(value), spawn: () => child });
  assert.equal(watch.start(), true);
  assert.equal(watch.start(), false, 'un solo PowerShell');
  stdout('I:50\nB:5');
  stdout('0\nB:60\n');
  assert.deepEqual(sent, [{ level: 0.6 }], 'el inicial y el mismo valor no salen en la isla');
  enabled = false;
  watch.sync();
  assert.equal(watch.running(), false);
  assert.equal(kills, 1);

  const off = brightness.createBrightnessWatch({ platform: 'linux', enabled: () => true, send() {}, spawn: () => child });
  assert.equal(off.start(), false, 'solo en Windows');

  const desk = brightness.createBrightnessWatch({ platform: 'win32', enabled: () => true, send: (value) => sent.push(value), spawn: () => ({ stdout: { on: (e, cb) => cb('N\n') }, on() {}, kill() {} }) });
  desk.start();
  assert.equal(desk.unsupported(), true, 'sin pantalla con brillo (sobremesa): se para y no lo vuelve a intentar');
  assert.equal(desk.start(), false);
});

test('brillo: ajuste, preload, isla y Casa', () => {
  const { normalizeSettings, DEFAULT_SETTINGS } = require('../main/config');
  assert.equal(DEFAULT_SETTINGS.brightnessIndicator, true);
  if (typeof normalizeSettings === 'function') {
    assert.equal(normalizeSettings({ brightnessIndicator: false }).brightnessIndicator, false);
    assert.equal(normalizeSettings({}).brightnessIndicator, true);
  }
  assert.match(read('preload.js'), /subscribe\('brightness:change'/);
  const volume = read('renderer/modules/volume.js');
  assert.match(volume, /export function showBrightness/);
  assert.match(volume, /brightness\?\.onChange\?\.\(showBrightness\)/);
  assert.match(read('renderer/casa-clawd.html'), /data-key="brightnessIndicator"/);
  const main = read('main.js');
  for (const name of ['startBrightnessWatch', 'stopBrightnessWatch', 'syncBrightnessWatch']) assert.match(main, new RegExp(name));
  assert.match(brightness.SCRIPT, /WmiMonitorBrightnessEvent/);
});

test('Focus: la regla elige minutos de 5 en 5 y se bloquea a mitad de sesión', () => {
  const html = read('renderer/index.html');
  assert.match(html, /<input class="pomo-ruler-input" id="pomo-ruler" type="range" min="5" max="180" step="5"/);
  const page = read('renderer/modules/pomodoro.js');
  assert.match(page, /syncRuler\(pomodoro\.minutes, locked\)/);
  assert.match(page, /addEventListener\('change'/);
  const source = page.match(/export function rulerMinutes[\s\S]*?\n}\n/)[0].replace('export function', 'function');
  const context = {};
  vm.runInNewContext(`const STEP_MINUTES = 5; const MAX_MINUTES = 180;\n${source}\nthis.rulerMinutes = rulerMinutes;`, context);
  assert.equal(context.rulerMinutes('23'), 25);
  assert.equal(context.rulerMinutes(0), 5);
  assert.equal(context.rulerMinutes(999), 180);
  assert.equal(context.rulerMinutes('nada'), 5);
});

test('estilos nuevos: antes de michi-pro y con las mismas reglas', () => {
  const html = read('renderer/index.html');
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(links.at(-2), 'michi-ideas.css');
  const css = read('renderer/michi-ideas.css');
  for (const banned of ['blur(', 'radial-gradient', '!important', 'filter:']) assert.ok(!css.includes(banned), banned);
  // Lo que no termina (el fondo de Música) va a saltos, como pide motion.css.
  for (const [, value] of css.matchAll(/animation:\s*([^;]+);/g)) {
    if (/\binfinite\b/.test(value)) assert.match(value, /steps\(\d+\)/, value);
  }
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /\.alert-action/);
  assert.match(css, /\.pomo-ruler-input/);
});
