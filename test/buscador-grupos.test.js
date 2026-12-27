'use strict';

// El buscador (Ctrl+K): grupos, lo último usado arriba y la isla crece hasta donde llegan sus resultados (punto 27).
const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./isla-ayuda');

const source = read('renderer/modules/premium-tools.js');
const from = source.indexOf('const RECENT_KEY'), to = source.indexOf('function groupRow(');
const { nextRecent, recentEntries } = new Function(`${source.slice(from, to).replace(/^export /gm, '')}\nreturn { nextRecent, recentEntries };`)();
const entry = (name, key, group = 'Ir a') => [name, 'detalle', 'i-x', () => name, group, key];

test('lo último que usas sube y no se repite', () => {
  let list = [];
  for (const key of ['a', 'b', 'a', 'c']) list = nextRecent(list, entry(key.toUpperCase(), key));
  assert.deepEqual(list.map((r) => r.key), ['c', 'a', 'b']);
  assert.deepEqual(nextRecent(list, entry('Fijar en Inicio')), list, 'lo que no tiene clave no se recuerda');
  for (let i = 0; i < 20; i++) list = nextRecent(list, entry(`n${i}`, `k${i}`));
  assert.ok(list.length <= 6);
});

test('Recientes usa el nombre de hoy y vuelve a abrir apps', () => {
  const opened = [];
  const base = [entry('Pausar Focus', 'focus', 'Hacer ahora'), entry('Música', 'pagina:music')];
  const list = [{ key: 'focus', name: 'Iniciar Focus' }, { key: 'app:Spotify', name: 'Spotify' }, { key: 'pagina:gaming', name: 'Gaming' }];
  const out = recentEntries(list, base, (id) => opened.push(id));
  assert.deepEqual(out.map(([name, , , , group]) => [name, group]), [['Pausar Focus', 'Recientes'], ['Spotify', 'Recientes']], 'una página que ocultaste no sale');
  out[1][3]();
  assert.deepEqual(opened, ['Spotify']);
  assert.equal(recentEntries(list, base, null).length, 1);
});

test('cada acción lleva grupo y la isla crece justo lo que ocupan', () => {
  const block = source.slice(source.indexOf('function paletteActions('), source.indexOf('/**\n * Resultados de fuera de Michi'));
  assert.doesNotMatch(block, /actions\.push\(\[(?!name)/, 'todas pasan por add(grupo, …)');
  for (const group of ['Hacer ahora', 'Ir a', 'Escribir y estudiar', 'Tu memoria y tu día', 'Modos', 'Tu equipo']) assert.ok(block.includes(`add('${group}'`), group);
  const lienzo = read('renderer/modules/michi-lienzo.js');
  const at = lienzo.indexOf('function heightNow()');
  const make = (proto, dialog) => new Function('M', 'proto', 'document', `const SEARCH_H = 470;\n${lienzo.slice(at, lienzo.indexOf('\n}\n', at) + 2)}\nreturn heightNow();`)({ SHAPES: { panelInicio: { h: 300 }, iaRapida: { h: 200 } } }, proto, { getElementById: () => dialog });
  assert.equal(make('panelInicio', { open: false, dataset: {} }), 300);
  assert.equal(make('panelInicio', { open: true, dataset: { alto: '1400' } }), 470);
  assert.equal(make('panelInicio', { open: true, dataset: { alto: '260' } }), 260);
  assert.equal(make('iaRapida', { open: true, dataset: { alto: '400' } }), 200);
});

test('la altura de cada cuadro no se escribe en la isla: recalcularía el panel entero', () => {
  const lienzo = read('renderer/modules/michi-lienzo.js');
  assert.doesNotMatch(lienzo, /island\.style\.setProperty\('--michi-lienzo-ahora'/);
  assert.match(lienzo, /if \(search\?\.open\) search\.style\.setProperty\('--michi-lienzo-ahora'/);
});
