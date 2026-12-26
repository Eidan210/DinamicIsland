'use strict';

// Hey Michi tiene su propia tarjeta mientras te escucha (heyEscucha) y otra para lo que hizo (heyRespuesta).
// El dictado normal sigue con la suya. Diseño elegido por Eidan: Michi arriba, tu frase debajo.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const isla = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'vendor', 'michi-isla.js'), 'utf8');
const lienzo = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'modules', 'michi-lienzo.js'), 'utf8');

test('una orden de Hey Michi usa su tarjeta; el dictado normal, la de siempre', () => {
  assert.match(lienzo, /state\.voice\?\.mode === 'command' && \(vs === 'recording' \|\| vs === 'transcribing'\)\) return \['lienzo', 'heyEscucha'\]/);
  assert.match(lienzo, /\['lienzo', 'dictado'\]/);
});

test('mientras escucha se puede cancelar y terminar ya (también tocando a Michi)', () => {
  const hits = lienzo.slice(lienzo.indexOf('heyEscucha: (w)'), lienzo.indexOf('heyRespuesta: (w)'));
  assert.match(hits, /id: 'voice-cancel'/);
  assert.equal((hits.match(/voice-stop/g) || []).length, 2);
});

test('queda un solo diseño, sin interruptor de prueba', () => {
  assert.doesNotMatch(lienzo + isla, /__heyStyle|setHeyStyle|HEY_SHAPES/);
});

test('los textos se leen sobre negro (nada en el gris más oscuro)', () => {
  const block = isla.slice(isla.indexOf('// ---------- piezas de Hey Michi'), isla.indexOf('function draftGlow'));
  const content = isla.slice(isla.indexOf('    heyEscucha(ctx, b, t, d) {'), isla.indexOf('    iaRapida(ctx, b, t, d) {'));
  assert.doesNotMatch(block + content, /C\.text3/);
});
