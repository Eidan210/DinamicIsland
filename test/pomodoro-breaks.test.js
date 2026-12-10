const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { FOCUS_PRESETS } = require('../main/config');
const MIN = 60000;

function setup(minutes = 25) {
  let now = Date.parse('2026-11-08T14:00:00Z'), next = 0;
  const timers = new Map(), records = [], notices = [], writes = [];
  const state = { settings: { pomodoroMinutes: minutes } };
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
  const context = {
    module: { exports: {} }, Date: Clock,
    setTimeout(fn, ms) { const id = ++next;timers.set(id, { fn, at: now + ms });return id; },
    clearTimeout(id) { timers.delete(id); },
    require(name) {
      if (name === 'electron') return { Notification: { isSupported: () => false } };
      if (name === 'node:path') return require('node:path');
      if (name === './state') return { ROOT_DIR: '.', state };
      if (name === './bridge') return { sendToRenderer() {} };
      if (name === './config') return {
        FOCUS_PRESETS,
        clampMinutes: value => Math.max(5, Math.min(180, Math.round(Number(value) || 25))),
        saveSettings: values => writes.push({ ...values }),
      };
      if (name === './notices') return { addNotice: notice => notices.push(notice) };
      if (name === './focus-stats') return { recordFocusBlock: (value, options) => records.push({ minutes: value, notifyLongBreak: options.notifyLongBreak }) };
      throw new Error(name);
    },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../main/pomodoro'), 'utf8'), context);
  const api = context.module.exports;api.onSettingsChanged();
  function advance(ms) {
    const target = now + ms;
    for (;;) {
      const entry = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!entry || entry[1].at > target) break;
      now = entry[1].at;timers.delete(entry[0]);entry[1].fn();
    }
    now = target;
  }
  return { api, advance, state, records, timers, notices, writes, get: () => api.getPomodoroState() };
}

test('25 minutos de foco asignan un descanso real de cinco minutos antes de terminar', () => {
  const env = setup();env.api.startPomodoro();env.advance(25 * MIN);
  assert.equal(env.get().phase, 'break');assert.equal(env.get().status, 'running');assert.equal(env.get().remainingMs, 5 * MIN);
  assert.equal(env.get().completedToday, 1);assert.deepEqual(env.records, [{ minutes: 25, notifyLongBreak: false }]);
  env.advance(5 * MIN);assert.equal(env.get().status, 'finished');assert.equal(env.timers.size, 0);assert.equal(env.records.length, 1);
});

test('50 minutos completan dos bloques y dos descansos sin registrar descanso como trabajo', () => {
  const env = setup(50);env.api.startPomodoro();
  assert.equal(env.get().durationMs, 25 * MIN);assert.equal(env.get().blocksTotal, 2);
  env.advance(30 * MIN);assert.equal(env.get().phase, 'focus');assert.equal(env.get().blockIndex, 2);
  env.advance(25 * MIN);assert.equal(env.get().phase, 'break');assert.equal(env.get().completedToday, 2);
  env.advance(5 * MIN);assert.equal(env.get().status, 'finished');assert.equal(env.get().completedFocusMs, 50 * MIN);
  assert.deepEqual(env.records.map(record => record.minutes), [25, 25]);
});

test('un presupuesto de 60 minutos deja un último bloque de 10 y conserva descansos de cinco', () => {
  const env = setup(60);env.api.startPomodoro();env.advance(60 * MIN);
  assert.equal(env.get().phase, 'focus');assert.equal(env.get().durationMs, 10 * MIN);
  env.advance(10 * MIN);assert.equal(env.get().durationMs, 5 * MIN);assert.equal(env.get().phase, 'break');
  env.advance(5 * MIN);assert.equal(env.get().status, 'finished');assert.deepEqual(env.records.map(record => record.minutes), [25, 25, 10]);
});

test('pausar y reanudar funciona tanto en concentración como en descanso', () => {
  const env = setup();env.api.startPomodoro();env.advance(10 * MIN);env.api.pausePomodoro();env.advance(120 * MIN);
  assert.equal(env.get().remainingMs, 15 * MIN);assert.equal(env.records.length, 0);
  env.api.startPomodoro();env.advance(15 * MIN);env.advance(2 * MIN);env.api.pausePomodoro();
  assert.equal(env.get().phase, 'break');assert.equal(env.get().remainingMs, 3 * MIN);
  env.advance(30 * MIN);assert.equal(env.get().status, 'paused');env.api.startPomodoro();env.advance(3 * MIN);
  assert.equal(env.get().status, 'finished');assert.equal(env.records.length, 1);
});

test('reiniciar invalida callbacks antiguos y una nueva duración solo afecta al próximo plan', () => {
  const env = setup();env.api.startPomodoro();const old = [...env.timers.values()][0].fn;
  env.api.resetPomodoro();env.api.setPomodoroMinutes(50);env.api.startPomodoro();old();
  assert.equal(env.get().phase, 'focus');assert.equal(env.records.length, 0);
  env.state.settings.pomodoroMinutes = 15;env.api.onSettingsChanged();assert.equal(env.get().minutes, 50);
  env.api.resetPomodoro();assert.equal(env.get().minutes, 15);assert.equal(env.get().durationMs, 15 * MIN);
});

test('los límites de cinco y 180 minutos completan el plan con descansos siempre de cinco', () => {
  for (const minutes of [5, 180]) {
    const env = setup(minutes), blocks = Math.ceil(minutes / 25);
    env.api.startPomodoro();env.advance((minutes + blocks * 5) * MIN);
    assert.equal(env.get().status, 'finished');assert.equal(env.get().breaksCompleted, blocks);
    assert.equal(env.records.reduce((sum, record) => sum + record.minutes, 0), minutes);
    assert.equal(env.timers.size, 0);
  }
});

test('los presets ejecutan un bloque y su descanso, y el plan personalizado conserva su duración', () => {
  for (const [id, { minutes, breakMinutes }] of Object.entries(FOCUS_PRESETS)) {
    const env = setup(60);
    env.api.setFocusPreset(id);
    assert.equal(env.get().preset, id);
    assert.equal(env.get().durationMs, minutes * MIN);
    assert.equal(env.get().blocksTotal, 1);
    assert.equal(env.get().customMinutes, 60);
    env.api.startPomodoro();
    env.api.setFocusPreset('custom');
    env.advance(minutes * MIN);
    assert.equal(env.get().remainingMs, breakMinutes * MIN);
    assert.match(env.notices.at(-1).text, new RegExp(`descansa ${breakMinutes} min`));
    env.api.pausePomodoro();
    env.api.setPomodoroMinutes(5);
    assert.equal(env.get().preset, id);
    env.api.startPomodoro();
    env.advance(breakMinutes * MIN);
    assert.equal(env.get().status, 'finished');
    env.api.setFocusPreset('custom');
    assert.equal(env.get().minutes, 60);
    assert.equal(env.get().durationMs, 25 * MIN);
    assert.deepEqual(env.writes, [{ focusPreset: id }, { focusPreset: 'custom' }]);
  }
});

test('editar los minutos cambia al plan personalizado en una sola actualización', () => {
  const env = setup();
  env.api.setFocusPreset('deep');
  env.api.setFocusPreset('constructor');
  assert.equal(env.get().preset, 'deep');
  env.api.setPomodoroMinutes(40);
  assert.equal(env.get().preset, 'custom');
  assert.equal(env.get().minutes, 40);
  assert.deepEqual(env.writes.at(-1), { focusPreset: 'custom', pomodoroMinutes: 40 });
});
