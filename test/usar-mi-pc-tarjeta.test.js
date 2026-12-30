'use strict';
// «Usar mi PC» en la isla: qué dice en cada momento, qué botones tiene y a dónde van.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { M, read, drawn } = require('./isla-ayuda.js');
const { stepLine } = require('../main/computer-protocol');

const pc = (over = {}) => ({ pc: { name: 'Claude', line: 'Moviendo el mouse', held: false, moving: 0, reason: '', at: {}, ...over } });
const words = (state, over) => drawn(state, pc(over)).words.filter((w) => w.length > 1);

describe('las tarjetas', () => {
  it('usándolo: quién, qué hace y «Terminar»', () => {
    assert.deepEqual(words('pcVivo'), ['Claude está usando tu PC', 'Moviendo el mouse', 'Terminar']);
    assert.deepEqual(words('pcVivo', { name: 'Gemini', line: 'Tienes el mouse: Gemini espera', held: true }), ['Gemini está usando tu PC', 'Tienes el mouse: Gemini espera', 'Terminar']);
    assert.deepEqual(drawn('pcVivo', pc()).hits.map((h) => h.id), ['pc:stop']);
  });
  it('cerrando y cerrado: sin botones; si no la cerraste tú, dice por qué', () => {
    assert.deepEqual(words('pcCierra'), ['Cerrando Claude…', 'Y lo que corre por detrás']);
    assert.deepEqual(words('pcListo'), ['Claude ya está cerrado', 'No sigue nada por detrás']);
    assert.deepEqual(words('pcListo', { reason: 'Equipo bloqueado' })[1], 'Equipo bloqueado');
    assert.equal(drawn('pcCierra', pc()).hits.length + drawn('pcListo', pc()).hits.length, 0);
  });
  it('sin responder y sin poder cerrarlo: dos salidas cada una', () => {
    assert.deepEqual(words('pcColgado'), ['Claude no responde', 'Lleva 30 segundos quieto. El mouse ya es tuyo.', 'Esperar', 'Cerrar Claude']);
    assert.deepEqual(drawn('pcColgado', pc()).hits.map((h) => h.id), ['pc:wait', 'pc:stop']);
    assert.deepEqual(words('pcFalla'), ['No pude cerrar Claude', 'Windows no me dejó. El mouse ya es tuyo.', 'Dejarlo así', 'Reintentar']);
    assert.deepEqual(drawn('pcFalla', pc()).hits.map((h) => h.id), ['pc:leave', 'pc:retry']);
  });
  it('los botones caben en su tarjeta', () => {
    for (const state of ['pcVivo', 'pcColgado', 'pcFalla']) for (const r of M.H.actButtons(state, M.SHAPES[state].w, M.SHAPES[state].h, pc())) {
      assert.ok(r.x > 0 && r.y > 0 && r.x + r.w <= M.SHAPES[state].w && r.y + r.h <= M.SHAPES[state].h, `${state} ${r.id}`);
    }
  });
});

it('main acepta justo los botones que dibuja la isla', () => {
  const ids = new Set(['pcVivo', 'pcColgado', 'pcFalla'].flatMap((state) => M.H.actButtons(state, M.SHAPES[state].w, M.SHAPES[state].h, pc()).map((r) => r.id.slice(3))));
  const accepted = /computer:press', \(id\) => \{ if \(\[([^\]]+)\]/.exec(read('main/ipc.js'))[1].match(/\w+/g);
  assert.deepEqual([...ids].sort(), accepted.sort());
});

it('el paso se lee como una acción, con el sitio si la IA lo dijo', () => {
  assert.equal(stepLine({ action: 'click', reason: 'Clic en Notas' }), 'Haciendo clic en Notas');
  assert.equal(stepLine({ action: 'click', reason: 'Haciendo clic en la nota.' }), 'Haciendo clic en la nota');
  assert.equal(stepLine({ action: 'double_click', reason: 'Doble clic en Chrome' }), 'Abriendo Chrome');
  assert.equal(stepLine({ action: 'click', reason: 'abrir el menú de archivo' }), 'Abrir el menú de archivo');
  assert.equal(stepLine({ action: 'click' }), 'Haciendo clic');
  assert.equal(stepLine({ action: 'type', reason: 'Escribir la clave', text: 'x' }), 'Escribiendo');
});
