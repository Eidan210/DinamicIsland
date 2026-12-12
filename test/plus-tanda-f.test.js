'use strict';

// Premium · tanda F: comandos de voz propios, la terminal en la isla y los
// widgets del escritorio.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const routines = require('../main/plus/routines-core');
const widgets = require('../main/plus/widgets-core');
const live = require('../main/plus/live-core');
const config = require('../main/config');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('comandos de voz: frase exacta o dentro de una orden corta, gana la más larga', () => {
  const list = [
    { phrase: 'modo clase', steps: [{ type: 'profile', value: 'clase' }] },
    { phrase: 'modo clase larga', steps: [{ type: 'focus', value: 'start' }] },
  ];
  assert.equal(routines.matchRoutine('Hey Michi, modo clase', list).phrase, 'modo clase');
  assert.equal(routines.matchRoutine('pon el modo clase', list).phrase, 'modo clase');
  assert.equal(routines.matchRoutine('Modo clase larga', list).phrase, 'modo clase larga');
  assert.equal(routines.matchRoutine('modoclase', list), null);
  assert.equal(routines.matchRoutine('cuéntame algo largo sobre el modo clase y la historia', list), null, 'una frase larga no dispara el comando');
  assert.equal(routines.matchRoutine('', list), null);
  // Sin lista guardada valen los de serie.
  assert.equal(routines.matchRoutine('buenas noches', undefined).steps[0].value, 'noche');
});

test('comandos de voz: solo pasos de la lista cerrada, frases únicas y límites', () => {
  const cleaned = routines.cleanRoutines([
    { phrase: 'Modo Estudio', steps: [{ type: 'profile', value: 'clase' }, { type: 'run', value: 'rm -rf /' }, { type: 'open', value: 'Notion' }] },
    { phrase: 'modo estudio', steps: [{ type: 'focus', value: 'start' }] },
    { phrase: 'xy', steps: [{ type: 'focus', value: 'start' }] },
    { phrase: 'sin pasos', steps: [{ type: 'media', value: 'shutdown' }] },
    'basura',
  ]);
  assert.equal(cleaned.length, 1);
  assert.deepEqual(cleaned[0].steps, [{ type: 'profile', value: 'clase' }, { type: 'open', value: 'Notion' }]);
  const many = Array.from({ length: 20 }, (_, i) => ({ phrase: `frase ${i}`, steps: Array.from({ length: 9 }, () => ({ type: 'say', value: 'hola' })) }));
  const capped = routines.cleanRoutines(many);
  assert.equal(capped.length, routines.MAX_ROUTINES);
  assert.equal(capped[0].steps.length, routines.MAX_STEPS);
  assert.deepEqual(routines.cleanRoutines([]), [], 'si los borras todos, se quedan borrados');
  assert.equal(routines.describeStep({ type: 'profile', value: 'gaming' }), 'Perfil Juego');
  assert.equal(routines.replyFor(routines.DEFAULT_ROUTINES[1], [{ ok: true }]), 'Modo juego.');
  assert.match(routines.replyFor({ phrase: 'abre', steps: [{ type: 'open', value: 'X' }] }, [{ ok: false, reason: 'No encontré X en el menú Inicio.' }]), /No encontré X/);
});

test('comandos de voz: Hey Michi los cumple antes de preguntar a la IA', async (t) => {
  const hey = require('../main/hey-michi');
  const log = { profile: [], focus: [], media: [], notices: [], ai: [] };
  const settings = { heyMichiAi: true, voiceRoutines: [{ phrase: 'modo estudio', steps: [{ type: 'profile', value: 'clase' }, { type: 'focus', value: 'start' }, { type: 'say', value: 'A estudiar.' }] }] };
  hey.configureForTests({
    settings: () => settings,
    premium: () => true,
    profile: value => { log.profile.push(value); return { ok: true }; },
    focus: command => log.focus.push(command),
    media: command => log.media.push(command),
    addNotice: notice => log.notices.push(notice),
    askAi: async prompt => { log.ai.push(prompt); return { ok: false }; },
    localAi: () => null,
    listApps: async () => [],
    openApp: () => false,
    now: () => Date.UTC(2026, 11, 12, 10),
  });
  t.after(() => hey.configureForTests(null));
  const result = await hey.askMichi('Michi, modo estudio');
  assert.equal(result.reply, 'A estudiar.');
  assert.deepEqual(log.profile, ['clase']);
  assert.deepEqual(log.focus, ['start']);
  assert.equal(log.ai.length, 0);
  // Lo demás sigue igual.
  await hey.askMichi('siguiente canción');
  assert.deepEqual(log.media, ['next']);
});

test('terminal en la isla: última línea limpia, porcentaje y duración', () => {
  const view = live.cleanReport({ id: 'abc123', title: 'Compilar', state: 'running', line: '\u001b[32m  Bundling… 42%\u001b[0m' });
  assert.equal(view.line, 'Bundling… 42%');
  assert.equal(view.detail, 'Bundling… 42%');
  assert.equal(view.progress, 0.42);
  assert.equal(live.cleanReport({ id: 'a', title: 'x', line: 'sin porcentaje' }).progress, null);
  assert.equal(live.cleanReport({ id: 'a', title: 'x', line: '10% … 250%' }).progress, 0.1, 'un % imposible no cuenta');
  assert.equal(live.cleanReport({ id: 'a', title: 'x', progress: 0.5, line: '90%' }).progress, 0.5, 'el progreso que manda el script manda');
  assert.equal(live.formatDuration(45_000), '45 s');
  assert.equal(live.formatDuration(125_000), '2 min 05 s');
  assert.equal(live.formatDuration(3_780_000), '1 h 03 min');
  const done = { ...live.cleanReport({ id: 'a', title: 'Compilar', state: 'done', code: 0 }), elapsedMs: 125_000 };
  assert.equal(live.finishNotice(done).text, 'Compilar · 2 min 05 s');
  const failed = { ...live.cleanReport({ id: 'a', title: 'Tests', state: 'error', code: 1, line: '3 failing' }), elapsedMs: 9000 };
  assert.equal(live.finishNotice(failed).text, 'Tests · 9 s · 3 failing');
});

test('terminal en la isla: el módulo recuerda cuándo empezó cada comando', () => {
  const liveModule = require('../main/plus/live');
  let now = 1000;
  const sent = [];
  liveModule.configureForTests({
    premium: () => true, settings: () => ({}), now: () => now, addNotice: () => {}, sendToRenderer: (channel, items) => sent.push(items),
    setTimeout: () => ({ unref() {} }), setInterval: () => ({ unref() {} }), clearInterval: () => {},
  });
  try {
    liveModule.report({ id: 'build1', title: 'Compilar', state: 'running' });
    now = 6000;
    liveModule.report({ id: 'build1', title: 'Compilar', state: 'running', line: '50%' });
    assert.equal(sent.at(-1)[0].startedAt, 1000);
    now = 9000;
    liveModule.report({ id: 'build1', title: 'Compilar', state: 'done', code: 0 });
    assert.equal(sent.at(-1)[0].elapsedMs, 8000);
  } finally {
    liveModule.configureForTests(null);
  }
});

test('terminal en la isla: la isla elige qué comando enseña', async () => {
  const { pickTerminal, elapsedText } = await import('../renderer/modules/plus-terminal.js').catch(() => ({}));
  if (!pickTerminal) {
    // El módulo importa utilidades del navegador: comprobamos el código a mano.
    const code = read('renderer/modules/plus-terminal.js');
    assert.match(code, /export function pickTerminal/);
    return;
  }
  assert.equal(elapsedText(65_000), '1:05');
  const now = 50_000;
  const items = [
    { id: 'task:a', kind: 'task', state: 'running', title: 'Viejo', startedAt: 1 },
    { id: 'task:b', kind: 'task', state: 'running', title: 'Nuevo', startedAt: 2 },
    { id: 'download:x', kind: 'download', state: 'running', title: 'x' },
  ];
  const picked = pickTerminal(items, null, now);
  assert.equal(picked.title, 'Nuevo');
  assert.equal(picked.others, 1);
  const finished = pickTerminal([{ id: 'task:b', kind: 'task', state: 'done', title: 'Nuevo' }], picked, now);
  assert.equal(finished.state, 'done');
  assert.equal(finished.until, now + 6000);
  assert.equal(pickTerminal([], finished, now + 7000), null);
});

test('widgets: tarjetas limpias, esquinas y tamaño', () => {
  assert.deepEqual(widgets.cleanItems(['music', 'nope', 'music', 'clock']), ['music', 'clock']);
  assert.deepEqual(widgets.cleanItems(undefined), widgets.ITEMS);
  assert.equal(widgets.cleanCorner('middle'), 'top-right');
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const right = widgets.widgetBounds(area, 'top-right', ['clock']);
  assert.equal(right.x + right.width + 24, 1920);
  assert.ok(right.y >= 48, 'deja sitio para la isla arriba');
  const bottomLeft = widgets.widgetBounds(area, 'bottom-left', ['clock', 'music']);
  assert.equal(bottomLeft.x, 24);
  assert.equal(bottomLeft.y + bottomLeft.height + 24, 1040);
  assert.ok(widgets.widgetBounds({ x: 0, y: 0, width: 800, height: 300 }, 'top-right', widgets.ITEMS).height <= 252, 'no se sale de una pantalla baja');

  const view = widgets.widgetsView({
    items: ['clock', 'weather', 'tasks', 'music', 'focus'],
    now: new Date(2026, 11, 12, 9, 5), hour12: true,
    weather: { enabled: true, temp: 23.6, label: 'Soleado', city: 'Bucaramanga', min: 17, max: 27, icon: 'sun' },
    tasks: { tasks: [{ text: 'a' }, { text: 'b', priority: 'urgent' }, { text: 'c', completed: true }, { text: 'd' }, { text: 'e' }] },
    music: { status: 'paused', title: 'Canción', artist: 'Artista' },
    pomodoro: { status: 'running', remainingMs: 600_000, durationMs: 1_500_000, phase: 'focus' },
  });
  const [clock, weather, tasks, music, focus] = view.cards;
  assert.equal(clock.time, '9:05');
  assert.equal(clock.suffix, 'a. m.');
  assert.equal(weather.temp, '24°');
  assert.equal(weather.range, 'Máx. 27° · Mín. 17°');
  assert.equal(tasks.items.length, 3);
  assert.equal(tasks.more, 1);
  assert.equal(music.playing, false);
  assert.equal(focus.time, '10:00');
  assert.equal(focus.progress, 0.6);
  const empty = widgets.widgetsView({ items: ['weather', 'tasks', 'music', 'focus'], weather: { enabled: false } }).cards;
  assert.equal(empty[0].empty, 'Activa el clima en Ajustes');
  assert.equal(empty[1].empty, 'Nada pendiente');
  assert.equal(empty[2].empty, 'Nada sonando');
  assert.equal(empty[3].empty, 'Sin Focus todavía hoy');
});

test('widgets: la ventana solo con Premium y el ajuste encendido', () => {
  const mod = require('../main/plus/widgets');
  let settings = { desktopWidgets: true, desktopWidgetItems: ['clock'] };
  let premium = false;
  const created = [];
  class FakeWin {
    constructor(options) { this.options = options; created.push(this); this.destroyed = false; this.webContents = { executeJavaScript: async () => {}, on() {}, setWindowOpenHandler() {} }; }
    loadFile() { return new Promise(() => {}); }
    on() {}
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
    setBounds() {}
    showInactive() {}
  }
  mod.configureForTests({
    premium: () => premium, settings: () => settings,
    electron: () => ({ BrowserWindow: FakeWin }), display: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
    music: () => null, pomodoro: () => null, tasks: () => null, weather: async () => null,
  });
  try {
    mod.syncWidgets();
    assert.equal(created.length, 0, 'sin Premium no hay widgets');
    premium = true;
    mod.syncWidgets();
    assert.equal(created.length, 1);
    const options = created[0].options;
    assert.equal(options.alwaysOnTop, false, 'tus ventanas los tapan');
    assert.equal(options.focusable, false);
    assert.equal(options.skipTaskbar, true);
    assert.equal(options.webPreferences.preload, undefined);
    assert.equal(options.webPreferences.sandbox, true);
    settings = { ...settings, desktopWidgets: false };
    mod.syncWidgets();
    assert.equal(created[0].destroyed, true);
  } finally {
    mod.configureForTests(null);
  }
});

test('ajustes de la tanda F: valores por defecto y limpieza', () => {
  const defaults = config.validateSettings({});
  assert.equal(defaults.terminalIsland, true);
  assert.equal(defaults.desktopWidgets, false);
  assert.deepEqual(defaults.desktopWidgetItems, widgets.ITEMS);
  assert.equal(defaults.desktopWidgetCorner, 'top-right');
  assert.equal(defaults.voiceRoutines.length, routines.DEFAULT_ROUTINES.length);
  const dirty = config.validateSettings({ terminalIsland: 0, desktopWidgets: 'sí', desktopWidgetItems: ['x', 'focus'], desktopWidgetCorner: 'centro', voiceRoutines: 'nope' });
  assert.equal(dirty.terminalIsland, true);
  assert.equal(dirty.desktopWidgets, false);
  assert.deepEqual(dirty.desktopWidgetItems, ['focus']);
  assert.equal(dirty.desktopWidgetCorner, 'top-right');
  assert.equal(dirty.voiceRoutines.length, routines.DEFAULT_ROUTINES.length);
});

test('Casa, isla y ventanas de la tanda F', () => {
  const html = read('renderer/casa-clawd.html');
  for (const id of ['plus-routines', 'routine-phrase', 'btn-routine-save', 'setting-terminalIsland', 'setting-desktopWidgets', 'plus-widget-items', 'setting-desktopWidgetCorner']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  const island = read('renderer/index.html');
  for (const id of ['activity-term', 'activity-term-title', 'activity-term-time']) assert.match(island, new RegExp(`id="${id}"`), id);
  assert.match(read('renderer/modules/island.js'), /activities\.push\('terminal'\)/);
  assert.match(read('main/ai-server.js'), /\$body\.line = "\$linea"/, 'michi-actividad manda la última línea');
  const page = read('renderer/desktop-widgets.html');
  assert.match(page, /default-src 'none'/, 'los widgets no cargan nada de fuera');
  for (const file of ['renderer/desktop-widgets.js', 'renderer/modules/plus-terminal.js']) assert.doesNotMatch(read(file), /innerHTML/);
  assert.doesNotMatch(read('main/plus/widgets.js'), /preload\s*:/);
  for (const file of ['renderer/desktop-widgets.css', 'renderer/casa-clawd.css', 'renderer/plus-tools.css']) {
    const css = read(file);
    for (const [, size] of css.matchAll(/font-size:\s*([\d.]+)px/g)) assert.ok(Number(size) >= 10, `${file}: ${size}px`);
    assert.doesNotMatch(css, /#(?:af52de|bf5af2|8b5cf6|a855f7|7c3aed)/i, 'sin morado');
  }
  assert.match(read('main.js'), /\['widgets', 'startWidgets'\]/);
});

test('terminal en la isla: listo, porcentaje y tiempo como una actividad en vivo', async () => {
  const mod = await import('../renderer/modules/plus-terminal.js').catch(() => ({}));
  const code = read('renderer/modules/plus-terminal.js');
  for (const name of ['meterOf', 'lineOf']) assert.match(code, new RegExp(`export function ${name}`));
  assert.match(read('renderer/index.html'), /id="activity-term-meter"/);
  if (!mod.meterOf) return; // el módulo usa utilidades del navegador
  assert.deepEqual(mod.meterOf({ state: 'done' }, 0), { text: 'Listo', fill: 1, mode: 'done' });
  assert.equal(mod.meterOf({ state: 'error' }, 0).text, 'Falló');
  assert.equal(mod.meterOf({ state: 'running', progress: 0.42 }, 0).text, '42%');
  assert.equal(mod.meterOf({ state: 'running', startedAt: 0 }, 65_000).mode, 'clock');
});
