'use strict';

// Ajustes, etapa 4: la isla de verdad (21), todo alineado (24), Premium por grupos y Tareas con ajustes (25), y elegir en vez de escribir (26).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('renderer/casa-clawd.html');
globalThis.document ||= { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null };
const Module = require('node:module');
const loadModule = Module._load;
Module._load = function (id, ...rest) { return id === 'electron' ? { app: { isPackaged: false, getPath: () => root, commandLine: { hasSwitch: () => false } } } : loadModule.call(this, id, ...rest); };
const listas = import('../renderer/casa-listas.js');

test('el atajo se graba con lo que pulsas, por su sitio en el teclado', async () => {
  const { acceleratorOf, keyNames } = await listas;
  const press = (over) => acceleratorOf({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, code: '', key: '', ...over }).value;
  assert.equal(press({ ctrlKey: true, altKey: true, code: 'KeyT', key: 't' }), 'Control+Alt+T');
  assert.equal(press({ ctrlKey: true, altKey: true, code: 'KeyQ', key: '@' }), 'Control+Alt+Q', 'AltGr+Q en el teclado latino');
  assert.equal(press({ ctrlKey: true, shiftKey: true, code: 'Digit1', key: '!' }), 'Control+Shift+1');
  assert.equal(press({ metaKey: true, code: 'ArrowUp', key: 'ArrowUp' }), 'Super+Up');
  assert.equal(press({ code: 'F9', key: 'F9' }), 'F9');
  assert.equal(press({ ctrlKey: true, altKey: true, code: 'ControlLeft', key: 'Control' }), '', 'solo modificadores: aún no');
  assert.deepEqual(keyNames('Control+Alt+T'), ['Ctrl', 'Alt', 'T']);
  assert.deepEqual(keyNames(''), []);
});

test('mientras grabas, los atajos globales descansan y siempre vuelven', () => {
  const ipc = read('main/ipc.js');
  const at = ipc.indexOf("onRendererRequest('casa:record-shortcut'");
  const body = ipc.slice(ipc.indexOf('(on) => {', at), ipc.indexOf('}, { casa: true });', at) + 1);
  const log = [];
  let later = null;
  const run = new Function('require', 'setTimeout', 'clearTimeout', `let recordingTimer = null; return ${body};`)(
    () => ({ registerShortcuts: () => log.push('sí'), unregisterShortcuts: () => log.push('no') }),
    (fn) => { later = fn; return { unref() {} }; }, () => { later = null; });
  run(true);
  assert.deepEqual(log, ['no']);
  later(); // la ventana se cerró a medias
  run(true); run(false);
  assert.deepEqual(log, ['no', 'sí', 'no', 'sí']);
  assert.equal(later, null);
});

test('las ciudades se buscan por su nombre, con o sin tildes', async () => {
  const { findCities, cityName } = await listas;
  assert.deepEqual(findCities('bogota')[0], ['Bogotá', 'America/Bogota']);
  assert.deepEqual(findCities('tok')[0], ['Tokio', 'Asia/Tokyo']);
  assert.deepEqual(findCities('reyk', ['Atlantic/Reykjavik']), [['Reykjavik', 'Atlantic/Reykjavik']]);
  assert.deepEqual(findCities('  '), []);
  assert.ok(findCities('a', Intl.supportedValuesOf('timeZone')).length <= 6);
  assert.equal(cityName('America/New_York'), 'Nueva York');
  assert.equal(cityName('Atlantic/Reykjavik'), 'Reykjavik');
});

test('cada valor de las listas lo aceptan los ajustes', async () => {
  const { LISTS } = await listas;
  const { validateSettings } = require('../main/config');
  for (const [id, key] of [['setting-geminiModel', 'geminiModel'], ['setting-ocrLanguage', 'ocrLanguage'], ['setting-voiceLanguage', 'voiceLanguage'], ['setting-locale', 'locale']]) {
    assert.ok(html.includes(`id="${id}" data-key="${key}"`), id);
    for (const [value] of LISTS[id]()) assert.equal(validateSettings({ michiCleanDefaults: 1, [key]: value })[key], value, `${key} ${value}`);
  }
  assert.equal(validateSettings({ clawdByeTime: '9:05' }).clawdByeTime, '09:05', 'el campo de hora pide dos cifras');
});

test('Tareas tiene sus ajustes y los valores de siempre', () => {
  const { validateSettings, DEFAULT_SETTINGS } = require('../main/config');
  assert.deepEqual([DEFAULT_SETTINGS.taskAlerts, DEFAULT_SETTINGS.taskOrder, DEFAULT_SETTINGS.taskPurge], ['urgent', 'new', true]);
  const odd = validateSettings({ taskAlerts: 'x', taskOrder: 3 });
  assert.deepEqual([odd.taskAlerts, odd.taskOrder, odd.taskPurge], ['urgent', 'new', true]);
  for (const key of ['taskAlerts', 'taskOrder', 'taskPurge']) assert.ok(html.includes(`data-key="${key}"`), key);
});

test('la foto es de la isla de verdad: centrada, desde el borde y más grande si está abierta', () => {
  const { pictureRect } = require('../main/island-picture');
  assert.deepEqual(pictureRect(880, 556, false), { x: 220, y: 0, width: 440, height: 96 });
  assert.deepEqual(pictureRect(880, 556, true), { x: 40, y: 0, width: 800, height: 520 });
  const src = read('renderer/casa-michi.js');
  assert.match(src, /if \(!document\.hidden && r\.width && canvas\.closest\('\.casa-section\.is-active'\)\) \{[\s\S]{0,200}askPicture\(\)/, 'solo mientras se mira');
  assert.doesNotMatch(src, /7:11/);
});

test('todos los apartados Premium quedan en un grupo, y uno nuevo no se pierde', () => {
  const src = read('renderer/casa-michi.js');
  const groups = new Function(`${src.slice(src.indexOf('const PLUS_GROUPS'), src.indexOf('];', src.indexOf('const PLUS_GROUPS')) + 2)} return PLUS_GROUPS;`)();
  const names = groups.flatMap((g) => g[3]);
  assert.equal(new Set(names).size, names.length, 'ninguno repetido');
  const plus = html.slice(html.indexOf('id="sec-plus"'), html.indexOf('id="sec-premium"') > html.indexOf('id="sec-plus"') ? html.indexOf('id="sec-premium"') : undefined);
  const real = [...plus.slice(0, plus.indexOf('</section>')).matchAll(/<h4 class="settings-heading"[^>]*>([^<]+)<\/h4>/g)].map((m) => m[1].trim());
  assert.ok(real.length > 35);
  assert.deepEqual(real.filter((n) => !names.includes(n)), []);
  assert.deepEqual(names.filter((n) => !real.includes(n)), []);
  assert.match(src, /if \(left\.size\) make\(\['Más funciones'/);
});

test('las tareas avisan según lo que elijas y se ordenan por hora', async (t) => {
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-tareas-'));
  const notices = [];
  const load = Module._load;
  const { state } = require('../main/state');
  const before = state.settings;
  t.after(() => { Module._load = load; state.settings = before; fs.rmSync(dir, { recursive: true, force: true }); });
  Module._load = function (id, ...rest) {
    if (id === 'electron') return { app: { getPath: () => dir } };
    if (id === './bridge') return { sendToRenderer() {} };
    if (id === './notices') return { addNotice: (n) => notices.push(n) };
    return load.call(this, id, ...rest);
  };
  delete require.cache[require.resolve('../main/tasks')];
  const tasks = require('../main/tasks');
  const at = (min) => { const d = new Date(Date.now() + min * 60000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  state.settings = { taskAlerts: 'urgent', taskOrder: 'new', taskPurge: true };
  tasks.addTask({ text: 'Con hora', dueTime: at(0) });
  tasks.addTask({ text: 'Sin hora' });
  assert.equal(notices.length, 0, 'solo las urgentes');
  assert.deepEqual(tasks.getTasksState().tasks.map((x) => x.text), ['Sin hora', 'Con hora']);
  state.settings = { taskAlerts: 'all', taskOrder: 'time', taskPurge: true };
  tasks.onSettingsChanged();
  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Es la hora de tu tarea');
  assert.deepEqual(tasks.getTasksState().tasks.map((x) => x.text), ['Con hora', 'Sin hora']);
  state.settings = { taskAlerts: 'off' };
  tasks.addTask({ text: 'Urgente', priority: 'urgent', dueTime: at(0) });
  assert.equal(notices.length, 1);
  tasks.stopTasks();
  await new Promise((r) => setTimeout(r, 60));
});
