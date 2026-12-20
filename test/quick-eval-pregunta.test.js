'use strict';
// «cuánto es 20 + 20 * 95» se resuelve con la calculadora (exacta), no con el modelo.
const { it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(`${pathToFileURL(path.join(__dirname, '..', 'renderer/modules/quick-eval.js')).href}?t=${Date.now()}`);

it('resuelve preguntas de cálculo sin «=» y respeta la precedencia', async () => {
  const { evaluateQuickExpression } = await load();
  assert.equal(evaluateQuickExpression('cuanto es 20 + 20 *95')?.value, 1920);
  assert.equal(evaluateQuickExpression('Cuánto es 20+20*95?')?.value, 1920);
  assert.equal(evaluateQuickExpression('calcula 12% de 300')?.value, 36);
});

it('no toca preguntas que no son cálculos ni el texto que se está escribiendo', async () => {
  const { evaluateQuickExpression } = await load();
  assert.equal(evaluateQuickExpression('cuánto es la capital de Francia'), null);
  assert.equal(evaluateQuickExpression('cuanto es 20'), null);
  assert.equal(evaluateQuickExpression('100 + 20'), null);
});
