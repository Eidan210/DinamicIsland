'use strict';

// Con el panel abierto la mascota tiene un hueco libre en la barra, entre las
// pestañas y ella. Ahí sale a pasear y da brincos, sin molestar al resto.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
const clawd = read('renderer/modules/clawd.js');
const kittenCss = read('renderer/kitten.css');
const fn = name => {
  const start = clawd.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `falta ${name}`);
  return clawd.slice(start, clawd.indexOf('\n}\n', start) + 2);
};

test('solo pasea en la barra, sin otra tarea y con movimiento permitido', () => {
  const can = fn('canStroll');
  assert.match(can, /isVisible\(\)/);
  assert.match(can, /!isMotionReduced\(\)/);
  assert.match(can, /clawdEl\.parentElement === panelStage/);
  assert.match(can, /clawdEl\.dataset\.mode === 'browsing'/);
  assert.match(fn('scheduleStroll'), /room >= STROLL_MIN_ROOM/);
});

test('el hueco se mide entre lo último de las pestañas y el botón de la mascota', () => {
  const room = fn('headerRoom');
  assert.match(room, /querySelector\('\.topbar-start'\)/);
  assert.match(room, /panelButton\.getBoundingClientRect\(\)\.left - edge/);
  assert.match(room, /Math\.max\(0,/);
});

test('el paseo y el brinco nunca salen del hueco', () => {
  assert.match(fn('stroll'), /room \* \(\.55 \+ Math\.random\(\) \* \.4\)/);
  assert.match(fn('pounce'), /Math\.min\(room \* \.6, 96\)/);
});

test('todo se cancela con los demás gestos y deja a la mascota mirando al frente', () => {
  assert.match(fn('strollAt'), /greetTimers\.push\(setTimeout\(fn, ms \* getMotionScale\(\)\)\)/);
  assert.match(fn('cancelGestures'), /'is-facing-left'/);
  assert.match(fn('stroll'), /trip\.finished\.then\(done, done\)/);
  assert.match(fn('pounce'), /hop\.finished\.then\(done, done\)/);
  assert.match(fn('updateClawd'), /scheduleWalk\(\);\n\s*scheduleStroll\(\);/);
  assert.match(fn('updateClawd'), /clearTimeout\(strollTimer\);/);
});

test('al ir a la izquierda se voltea con scale, sin pisar transform', () => {
  assert.match(kittenCss, /\.clawd\.is-facing-left \.clawd-svg \{ scale: -1 1; \}/);
  for (const name of ['stroll', 'pounce']) assert.doesNotMatch(fn(name), /blur|filter|left:|width:/);
});

test('usa animateClawd, que respeta movimiento reducido y la isla oculta', () => {
  assert.match(fn('animateClawd'), /if \(!isVisible\(\) \|\| isMotionReduced\(\)\) return null;/);
  assert.match(fn('stroll'), /animateClawd\(clawdEl,/);
  assert.match(fn('pounce'), /animateClawd\(clawdEl,/);
});
