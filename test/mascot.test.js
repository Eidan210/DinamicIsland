'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');

test('los perfiles anteriores conservan a Clawd y la selección solo acepta mascotas instaladas', () => {
  assert.equal(DEFAULT_SETTINGS.mascot, 'clawd');
  assert.equal(validateSettings({}).mascot, 'clawd');
  assert.equal(validateSettings({ mascot: 'kitten' }).mascot, 'kitten');
  for (const mascot of ['../../../file', '<script>', '', null, 42, {}]) assert.equal(validateSettings({ mascot }).mascot, 'clawd');
});

test('cambiar de mascota conserva los ajustes de disfraces, sueño y visibilidad', () => {
  const settings = validateSettings({ mascot: 'kitten', clawd: false, clawdCostume: 'christmas', clawdSleepMinutes: 12, clawdByeTime: '22:30' });
  assert.equal(settings.clawd, false);
  assert.equal(settings.clawdCostume, 'christmas');
  assert.equal(settings.clawdSleepMinutes, 12);
  assert.equal(settings.clawdByeTime, '22:30');
  assert.equal(validateSettings({ ...settings, mascot: 'clawd' }).mascot, 'clawd');
});

test('la decoración navideña se guarda de forma independiente de la mascota y el disfraz', () => {
  assert.equal(DEFAULT_SETTINGS.christmasDecor, false);
  assert.equal(validateSettings({}).christmasDecor, false);
  const settings = validateSettings({ mascot: 'kitten', clawdCostume: 'none', christmasDecor: true });
  assert.equal(settings.christmasDecor, true);
  assert.equal(settings.clawdCostume, 'none');
  assert.equal(validateSettings({ ...settings, mascot: 'clawd' }).christmasDecor, true);
  for (const christmasDecor of ['true', 1, null, {}]) assert.equal(validateSettings({ christmasDecor }).christmasDecor, false);
});

test('el dibujo contiene las cinco poses originales y los cuatro fotogramas completos de caminata', async () => {
  const { KITTEN_POSES, KITTEN_PALETTE } = await import('../renderer/mascots/kitten-data.js');
  assert.equal(Object.keys(KITTEN_POSES).length, 8);
  for (const name of ['sentado', 'saludando', 'acostado', 'durmiendo', 'caminando_1', 'caminando_2', 'caminando_3', 'caminando_4']) {
    const rows = KITTEN_POSES[name];
    assert.equal(rows.length, 20, name);
    for (const row of rows) {
      assert.ok(row.length >= 29 && row.length <= 30, name);
      for (const token of row) assert.ok(token === '.' || token === 'E' || Object.hasOwn(KITTEN_PALETTE, token), token);
    }
  }
  assert.equal(KITTEN_PALETTE.B, '#f6f2ec');
  assert.equal(KITTEN_PALETTE.S, '#ec9248');
  assert.equal(new Set([1,2,3,4].map(i => KITTEN_POSES['caminando_'+i].join(''))).size, 4);
});
