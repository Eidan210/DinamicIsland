'use strict';

// Premium · tanda G: racha de estudio y fondos según el clima.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const streak = require('../main/plus/streak-core');
const widgets = require('../main/plus/widgets-core');
const config = require('../main/config');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const key = (y, m, d) => streak.dayKey(new Date(y, m - 1, d));

test('racha: días seguidos cumpliendo la meta; hoy no la rompe hasta que acaba', () => {
  const history = { [key(2026, 12, 9)]: 30, [key(2026, 12, 10)]: 25, [key(2026, 12, 11)]: 60, [key(2026, 12, 12)]: 5 };
  const evening = new Date(2026, 11, 12, 20);
  const view = streak.computeStreak(history, evening, 25);
  assert.equal(view.current, 3, 'hoy aún no cuenta, pero no rompe');
  assert.equal(view.todayDone, false);
  assert.equal(view.left, 20);
  history[key(2026, 12, 12)] = 26;
  assert.equal(streak.computeStreak(history, evening, 25).current, 4);
  assert.equal(streak.computeStreak(history, new Date(2026, 11, 14, 9), 25).current, 0, 'un día sin Focus la rompe');
  assert.equal(streak.computeStreak({ [key(2026, 12, 11)]: 20 }, evening, 25).current, 0, 'menos de la meta no cuenta');
  assert.equal(streak.computeStreak({ [key(2026, 12, 11)]: 20 }, evening, 15).current, 1, 'la meta es tuya');
});

test('racha: la mejor, la cuadrícula y los límites', () => {
  const history = {};
  for (let d = 1; d <= 9; d += 1) history[key(2026, 10, d)] = 40;
  history[key(2026, 12, 11)] = 200;
  history['basura'] = 999;
  const view = streak.computeStreak(history, new Date(2026, 11, 12, 10), 25);
  assert.equal(view.best, 9);
  assert.equal(view.current, 1);
  assert.equal(view.studiedDays, 10);
  assert.equal(view.weeks.length, streak.WEEKS);
  assert.ok(view.weeks.every(week => week.length === 7));
  const flat = view.weeks.flat();
  assert.equal(flat.find(day => day.date === key(2026, 12, 11)).level, 4);
  assert.equal(flat.filter(day => day.today).length, 1);
  assert.ok(flat.find(day => day.date === key(2026, 12, 13)).future, 'el domingo aún no llega');
  assert.equal(streak.cleanGoal(1), 5);
  assert.equal(streak.cleanGoal('90'), 90);
  assert.equal(streak.cleanGoal('x'), 25);
  assert.equal(streak.cleanHour(-1), -1);
  assert.equal(streak.cleanHour(30), 19);
});

test('racha: el aviso de la tarde sale una vez y solo si hay algo que perder', () => {
  const now = new Date(2026, 11, 12, 19, 30);
  const view = { current: 4, todayDone: false, left: 10 };
  assert.equal(streak.reminderDue(view, now, 19, ''), true);
  assert.equal(streak.reminderDue(view, now, 19, streak.dayKey(now)), false, 'una vez al día');
  assert.equal(streak.reminderDue(view, new Date(2026, 11, 12, 18), 19, ''), false);
  assert.equal(streak.reminderDue({ ...view, current: 0 }, now, 19, ''), false);
  assert.equal(streak.reminderDue({ ...view, todayDone: true }, now, 19, ''), false);
  assert.equal(streak.reminderDue(view, now, -1, ''), false);
  assert.equal(streak.reminderNotice(view).title, 'Tu racha de 4 días sigue viva');
  assert.equal(streak.celebrateNotice({ current: 5, best: 5 }).title, 'Nuevo récord: 5 días');
  assert.equal(streak.celebrateNotice({ current: 3, best: 9 }).text, 'Hoy ya cuenta. Tu mejor racha: 9 días.');
});

test('racha: el módulo celebra al cumplir la meta y recuerda por la tarde', () => {
  const mod = require('../main/plus/streak');
  const history = { [key(2026, 12, 10)]: 30, [key(2026, 12, 11)]: 30, [key(2026, 12, 12)]: 0 };
  let now = new Date(2026, 11, 12, 15);
  const notices = [];
  let premium = true;
  mod.configureForTests({
    premium: () => premium, settings: () => ({ streakGoalMinutes: 25, streakReminderHour: 19 }), history: () => history,
    addNotice: notice => notices.push(notice), sendToRenderer: () => {}, now: () => now,
    setInterval: () => ({ unref() {} }), clearInterval: () => {},
  });
  try {
    mod.tick();
    assert.equal(notices.length, 0);
    now = new Date(2026, 11, 12, 19, 5);
    mod.tick();
    assert.equal(notices.at(-1).key, 'streak:reminder');
    mod.tick();
    assert.equal(notices.length, 1, 'el recordatorio no se repite');
    history[key(2026, 12, 12)] = 25;
    mod.tick();
    assert.equal(notices.at(-1).key, 'streak:today');
    assert.equal(notices.at(-1).title, 'Nuevo récord: 3 días');
    premium = false;
    assert.equal(mod.tick(), null, 'solo Premium');
  } finally {
    mod.configureForTests(null);
  }
});

test('fondos según el clima: el cielo sale del clima y de la hora', async () => {
  const { skyFor, iconFor } = await import('../renderer/modules/plus-weather-scene.js').catch(() => ({}));
  const cases = [
    [{ temp: 20, icon: 'sun', label: 'Despejado' }, 12, 'clear', false],
    [{ temp: 20, icon: 'sun', label: 'Despejado' }, 22, 'clear', true],
    [{ temp: 20, icon: 'cloud-sun', label: 'Parcialmente nublado' }, 9, 'partly', false],
    [{ temp: 20, icon: 'cloud', label: 'Niebla' }, 9, 'fog', false],
    [{ temp: 20, icon: 'cloud', label: 'Nublado' }, 9, 'cloudy', false],
    [{ temp: 20, icon: 'rain', label: 'Lluvia leve' }, 9, 'rain', false],
    [{ temp: 20, icon: 'thunder', label: 'Tormenta' }, 9, 'storm', false],
    [{ temp: -2, icon: 'snow', label: 'Nieve' }, 9, 'snow', false],
  ];
  for (const [weather, hour, sky, night] of cases) {
    assert.deepEqual(widgets.skyFor(weather, hour), { sky, night }, `${weather.label} a las ${hour}`);
    if (skyFor) assert.deepEqual(skyFor(weather, hour), { sky, night }, 'la isla y el escritorio dicen lo mismo');
  }
  if (iconFor) {
    assert.equal(iconFor({ sky: 'rain', night: true }), 'i-w-rain');
    assert.equal(iconFor({ sky: 'clear', night: true }), 'i-w-moon');
    assert.equal(iconFor(null), 'i-w-weather', 'sin cielo vuelve el icono de siempre');
  }
  assert.equal(widgets.skyFor({ enabled: false }, 9), null);
  assert.equal(widgets.skyFor({ temp: '--' }, 9), null);
  assert.equal(widgets.widgetsView({ items: ['weather'], weather: { temp: 1, icon: 'sun' }, scenes: false }).cards[0].scene, undefined);
});

test('fondos según el clima: solo animaciones por pasos y quietas con movimiento reducido', () => {
  const css = read('renderer/weather-scenes.css');
  for (const [, value] of css.matchAll(/animation:\s*([^;]+);/g)) {
    if (/infinite/.test(value)) assert.match(value, /steps\(\d+,\s*end\)/, value);
  }
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/);
  assert.match(css, /forced-colors: active/);
  assert.doesNotMatch(css, /blur\(|backdrop-filter/);
  assert.doesNotMatch(css, /#(?:af52de|bf5af2|8b5cf6|a855f7|7c3aed)/i, 'sin morado');
  assert.match(read('renderer/index.html'), /href="weather-scenes\.css"/);
  assert.match(read('renderer/desktop-widgets.html'), /href="weather-scenes\.css"/);
  assert.doesNotMatch(read('renderer/modules/plus-weather-scene.js'), /innerHTML/);
});

test('ajustes, Casa e IPC de la tanda G', () => {
  const defaults = config.validateSettings({});
  assert.equal(defaults.studyStreak, true);
  assert.equal(defaults.streakGoalMinutes, 25);
  assert.equal(defaults.streakReminderHour, 19);
  assert.equal(defaults.weatherScenes, true);
  const dirty = config.validateSettings({ studyStreak: 0, streakGoalMinutes: '1000', streakReminderHour: 'x', weatherScenes: 0 });
  assert.equal(dirty.studyStreak, true);
  assert.equal(dirty.streakGoalMinutes, 240);
  assert.equal(dirty.streakReminderHour, 19);
  assert.equal(dirty.weatherScenes, true);
  const html = read('renderer/casa-clawd.html');
  for (const id of ['plus-streak', 'streak-current', 'streak-grid', 'setting-studyStreak', 'setting-streakGoalMinutes', 'setting-streakReminderHour', 'setting-weatherScenes']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(read('main/plus/ipc.js'), /'plus:streak-get'/);
  assert.match(read('preload.js'), /streakGet: \(\) => ipcRenderer\.invoke\('plus:streak-get'\)/);
  assert.match(read('main.js'), /\['streak', 'startStreak'\]/);
});
