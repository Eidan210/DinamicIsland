'use strict';

// Cosas del panel que se veían mal: el nombre largo de una llamada, los audífonos sin conectar y Notas.
const test = require('node:test');
const assert = require('node:assert/strict');
const { M, read, drawn } = require('./isla-ayuda');

test('un nombre largo no se mete debajo de los botones de la llamada', () => {
  const words = drawn('llamada', { call: { name: 'María Fernanda Rodríguez del Castillo', app: 'Microsoft Teams' } }).words;
  const name = words.find((w) => w.startsWith('María'));
  assert.match(name, /…$/);
  assert.ok(name.length * 16 * 0.55 <= 384 - 214 + 9, name);
  assert.ok(words.includes('MF'), 'las iniciales siguen siendo las suyas');
  assert.ok(drawn('llamada', { call: { name: 'Mamá', app: 'WhatsApp' } }).words.includes('Mamá'));
});

test('sin audífonos conectados no hay ningún modo de ruido elegido', () => {
  const L = M.H.audLayout(640, -1);
  assert.deepEqual(L.segs.map((s) => s.on), [0, 0, 0, 0]);
  assert.equal(new Set(L.segs.map((s) => Math.round(s.w))).size, 1, 'los cuatro miden igual');
  const words = drawn('panelAudifonos', { anc: -1, ancK: -1, ancHint: 'Conecta tus audífonos para cambiar el modo', budsText: 'Sin conexión' }).words;
  assert.ok(!words.includes('Cancelación') && !words.includes('Bloquea el ruido de afuera'));
  assert.ok(words.includes('Conecta tus audífonos para cambiar el modo'));
  assert.doesNotMatch(read('renderer/modules/michi-panel.js'), /\|\| 'cancellation'/);
});

test('Notas: la última parte no toca «Copiar nota» y lo que se marca es lo que se ve', () => {
  const { step, h } = M.H.NOTE_ROW;
  const bottom = 2 * step + h;
  const button = M.SHAPES.panelNotas.h - 66 - 18 - 36;
  assert.ok(button - bottom >= 12, `quedan ${button - bottom} px`);
  const panel = read('renderer/modules/michi-panel.js');
  assert.match(panel, /tab === 'note' && notePart\(\) !== 'note'\) fullView = 'note'/, 'Tareas y Memoria se ven con su página, no con la nota rápida');
});
