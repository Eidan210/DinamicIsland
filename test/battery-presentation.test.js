'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('battery presentation distinguishes charging, full, normal, low and critical states', async () => {
  const { batteryPresentation: view } = await import('../renderer/modules/battery-model.js');
  assert.equal(view({ level: .63, charging: true }).kind, 'charging');
  assert.equal(view({ level: 1, charging: true }).kind, 'full');
  assert.equal(view({ level: .63, charging: false }).kind, 'ok');
  assert.equal(view({ level: .2, charging: false }).kind, 'low');
  assert.equal(view({ level: .1, charging: false }).kind, 'critical');
  assert.equal(view({ level: 1, charging: true }).note, 'Carga completa');
});
test('unknown battery levels and estimates are not presented as full or infinite autonomy', async () => {
  const { batteryPresentation: view, formatBatteryDuration } = await import('../renderer/modules/battery-model.js');
  for (const level of [undefined, null, NaN, Infinity]) {
    const model = view({ level, charging: true });
    assert.equal(model.available, false); assert.equal(model.percent, null);
  }
  assert.equal(view({ level: 1, charging: true, available: false }).available, false);
  for (const dischargingTime of [0, -100, undefined, Infinity, NaN]) {
    const model = view({ level: .5, charging: false, dischargingTime });
    assert.equal(model.estimate, '—'); assert.equal(model.note, 'Con batería');
  }
  assert.equal(formatBatteryDuration(Infinity), null);
});
test('reported durations remain estimates and the level is clamped to the physical range', async () => {
  const { batteryPresentation: view } = await import('../renderer/modules/battery-model.js');
  const discharge = view({ level: .63, charging: false, dischargingTime: 8400 });
  assert.equal(discharge.note, 'Quedan 2 h 20 min'); assert.match(discharge.accessible, /estimado por Windows/);
  assert.equal(view({ level: .4, charging: true, chargingTime: 1800 }).note, 'Llena en 30 min');
  assert.equal(view({ level: 5, charging: true }).percent, 100);
  assert.equal(view({ level: -1, charging: false }).percent, 0);
});
