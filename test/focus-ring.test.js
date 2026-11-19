'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(reducedMotion = false) {
  const effects = [];
  const context = vm.createContext({
    $: () => ({}), state: {}, SPRING: 'ease-out',
    animate: () => {
      if (reducedMotion) return null;
      const effect = { cancelled: false, cancel() { this.cancelled = true; this.oncancel?.(); } };
      effects.push(effect);return effect;
    },
  });
  const source = fs.readFileSync(require.resolve('../renderer/modules/pomodoro.js'), 'utf8')
    .replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  vm.runInContext(source, context);
  const circle = () => {
    const classes = new Set();
    return { dataset: {}, style: {}, classList: {
      contains: name => classes.has(name),
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
    } };
  };
  return { setRing: context.setRing, effects, circle };
}

test('reiniciar durante una animación oculta el arco vacío de inmediato y cancela la anterior', () => {
  const env = setup(), ring = env.circle();
  env.setRing(ring, .6, true);
  const old = env.effects[0];
  env.setRing(ring, 0, true);
  assert.equal(old.cancelled, true);
  assert.equal(ring.classList.contains('is-empty'), true);
  assert.equal(ring.style.strokeDashoffset, '100');
  assert.equal(env.effects.length, 1, 'no se anima un trazo vacío que dejaría un punto');
  old.onfinish?.();
  assert.equal(ring.classList.contains('is-empty'), true);
});

test('una actualización cancela solo el anillo correspondiente y conserva el nuevo progreso', () => {
  const env = setup(), large = env.circle(), small = env.circle();
  env.setRing(large, .25, true);env.setRing(small, .25, true);
  env.setRing(large, .5, false);
  assert.equal(env.effects[0].cancelled, true);
  assert.equal(env.effects[1].cancelled, false);
  assert.equal(large.style.strokeDashoffset, '50');
  assert.equal(large.classList.contains('is-empty'), false);
});

test('el progreso vacío o inválido no deja un punto, también sin animaciones', () => {
  const env = setup(true), ring = env.circle();
  for (const value of [0, -.5, NaN, Infinity, undefined]) {
    env.setRing(ring, value, true);
    assert.equal(ring.classList.contains('is-empty'), true);
    assert.equal(ring.style.strokeDashoffset, '100');
  }
  env.setRing(ring, 2, true);
  assert.equal(ring.style.strokeDashoffset, '0');
  assert.equal(ring.classList.contains('is-empty'), false);
});
