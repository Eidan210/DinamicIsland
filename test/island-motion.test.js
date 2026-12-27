'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

test('el muelle conserva la velocidad inicial y se asienta sin salto en tres regímenes', async () => {
  const { springState, settledSpring, springEasing } = await import('../renderer/modules/spring.js');
  for (const damping of [.72, 1, 1.24]) {
    const args = { response: .4, damping, position: 20, target: 300, velocity: 120 };
    const start = springState(0, args);
    assert.equal(start.position, 20);
    assert.ok(Math.abs(start.velocity - 120) < .000001);
    const end = settledSpring(.4999, .5, args);
    assert.ok(Math.abs(end.position - 300) < .001);
    assert.ok(Math.abs(end.velocity) < .1);
    assert.deepEqual(settledSpring(.5, .5, args), { position: 300, velocity: 0 });
    assert.match(springEasing({ damping }), /^linear\(0, .+, 1\)$/);
  }
});

test('la apertura adelanta el ancho, el cierre se repliega y la inversión hereda la trayectoria', async () => {
  const { createMorphTrack } = await import('../renderer/modules/island-motion.js');
  const mini = [95, 28, 0, 0, 0, 0, 14, 14, 14, 14];
  const panel = [752, 348, 0, 0, 0, 0, 25, 25, 25, 25];
  const opening = createMorphTrack(mini, panel, mini.map(() => 0), 'opening');
  const start = opening.at(26);
  assert.ok(start.values[0] > mini[0] + 20);
  assert.equal(start.values[1], mini[1]);
  assert.match(opening.keyframes[0].borderRadius, /^0\.000px 0\.000px /);
  assert.deepEqual(opening.at(opening.duration).values, panel);
  const interrupted = opening.at(154);
  const closing = createMorphTrack(interrupted.values, mini, interrupted.speeds, 'closing');
  assert.deepEqual(closing.at(0).values, interrupted.values);
  assert.equal(Math.sign(closing.at(0).speeds[0]), Math.sign(interrupted.speeds[0]));
  assert.ok(closing.duration < opening.duration);
  assert.deepEqual(closing.at(closing.duration).values, mini);
});

test('con la isla dibujada, la animación de tamaño no toca el elemento (el panel se quedaba con el ancho del saludo)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../renderer/modules/island-motion.js'), 'utf8');
  assert.match(src, /const host = \(\) => \(element\.dataset\.michiCanvas === 'on' \? null : element\);/);
  assert.match(src, /new KeyframeEffect\(host\(\), track\.keyframes/);
  assert.match(src, /effect\.target = host\(\);/);
  assert.match(src, /'data-michi-canvas'/);
});
