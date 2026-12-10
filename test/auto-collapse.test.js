'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

/** Reloj falso con un solo temporizador, como el módulo real. */
function fakeClock() {
  let time = 0;
  const timers = new Map();
  let nextId = 1;
  return {
    now: () => time,
    setTimer(fn, ms) {
      const id = nextId++;
      timers.set(id, { at: time + ms, fn });
      return id;
    },
    clearTimer(id) { timers.delete(id); },
    pending: () => timers.size,
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        time = due[1].at;
        due[1].fn();
      }
      time = end;
    },
  };
}

async function setup({ seconds = 60, busy = () => false } = {}) {
  const { createAutoCollapse, WARNING_MS } = await import('../renderer/modules/auto-collapse.js');
  const clock = fakeClock();
  const log = [];
  const controller = createAutoCollapse({
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    getSeconds: () => seconds,
    isBusy: busy,
    warn: remaining => log.push(['warn', remaining]),
    clearWarning: () => log.push(['clear']),
    collapse: () => log.push(['collapse']),
  });
  return { controller, clock, log, WARNING_MS };
}

test('el panel se cierra tras 60 s sin uso y avisa en los últimos 10 s', async () => {
  const { controller, clock, log, WARNING_MS } = await setup();
  controller.start();
  clock.advance(49_999);
  assert.deepEqual(log, []);
  clock.advance(1);
  assert.deepEqual(log, [['warn', WARNING_MS]]);
  assert.equal(controller.isWarning(), true);
  clock.advance(WARNING_MS);
  assert.deepEqual(log.at(-1), ['collapse']);
  assert.equal(clock.pending(), 0, 'no deja temporizadores vivos al cerrar');
});

test('cualquier uso reinicia la cuenta y quita el aviso', async () => {
  const { controller, clock, log } = await setup();
  controller.start();
  clock.advance(55_000);
  assert.equal(controller.isWarning(), true);
  controller.touch();
  assert.deepEqual(log.at(-1), ['clear']);
  clock.advance(49_000);
  assert.ok(!log.some(([kind]) => kind === 'collapse'));
  clock.advance(11_000);
  assert.deepEqual(log.at(-1), ['collapse']);
});

test('moverse sin aviso no arma temporizadores nuevos', async () => {
  const { controller, clock } = await setup();
  controller.start();
  for (let i = 0; i < 500; i++) { clock.advance(10); controller.touch(); }
  assert.equal(clock.pending(), 1);
});

test('una decisión, un diálogo o escribir mantienen el panel abierto', async () => {
  let busy = true;
  const { controller, clock, log } = await setup({ busy: () => busy });
  controller.start();
  clock.advance(5 * 60_000);
  assert.ok(!log.some(([kind]) => kind === 'collapse'));
  busy = false;
  clock.advance(60_000);
  assert.deepEqual(log.at(-1), ['collapse']);
});

test('0 segundos desactiva el cierre solo y cerrar el panel limpia todo', async () => {
  const off = await setup({ seconds: 0 });
  off.controller.start();
  off.clock.advance(10 * 60_000);
  assert.deepEqual(off.log, []);
  assert.equal(off.clock.pending(), 0);

  const on = await setup();
  on.controller.start();
  on.clock.advance(55_000);
  on.controller.stop();
  assert.equal(on.clock.pending(), 0);
  assert.equal(on.controller.isWarning(), false);
  on.clock.advance(60_000);
  assert.ok(!on.log.some(([kind]) => kind === 'collapse'));
});

test('los ajustes admiten solo los tiempos que ofrece la Casa', () => {
  const { validateSettings, DEFAULT_SETTINGS } = require('../main/config');
  assert.equal(DEFAULT_SETTINGS.autoCollapseSeconds, 60);
  assert.equal(validateSettings({ autoCollapseSeconds: '120' }).autoCollapseSeconds, 120);
  assert.equal(validateSettings({ autoCollapseSeconds: 0 }).autoCollapseSeconds, 0);
  assert.equal(validateSettings({ autoCollapseSeconds: 7 }).autoCollapseSeconds, 60);
  const html = fs.readFileSync(path.join(ROOT, 'renderer/casa-clawd.html'), 'utf8');
  const options = [...html.matchAll(/<select id="setting-autoCollapseSeconds"[\s\S]*?<\/select>/g)][0][0];
  assert.deepEqual([...options.matchAll(/value="(\d+)"/g)].map(m => Number(m[1])), [0, 30, 60, 120, 300]);
});

test('la línea de aviso respeta el movimiento reducido y el alto contraste', () => {
  const css = fs.readFileSync(path.join(ROOT, 'renderer/island-fusion.css'), 'utf8');
  assert.match(css, /data-reduce-motion="true"\][^{]*collapse-countdown\s*\{\s*animation:\s*none/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /forced-colors: active[\s\S]*collapse-countdown \{ background: CanvasText; \}/);
  assert.match(css, /@keyframes collapse-countdown[\s\S]*transform: scaleX\(0\)/);
});
