'use strict';

// El cursor y la selección de los campos dibujados caen en la letra que ves (puntos 3 y 4).
const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { read } = require('./isla-ayuda');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'renderer', 'modules', 'campo-dibujado.js')).href);
const measure = (s) => s.length * 7;
const rowsOf = async (value, room = 140) => (await load()).noteRows(value, { title: (s) => s.length * 10, body: measure, room });

test('una nota se parte sin perder ninguna letra ni su sitio', async () => {
  const { rowAt } = await load();
  const value = '\n# Compras\nuna línea bastante larga que no cabe entera\n- [ ] leche\n- [x] pan\n\npalabrasinespaciosquetampococabe\nfin';
  const rows = await rowsOf(value);
  assert.equal(rows[0].kind, 'title');
  assert.equal(rows[0].text, 'Compras');
  for (const row of rows) assert.equal(value.slice(row.s, row.e), row.text, 'cada fila sabe qué letras lleva');
  assert.deepEqual(rows.filter((row) => row.mark).map((row) => [row.mark, row.text]), [['todo', 'leche'], ['done', 'pan']]);
  assert.ok(rows.every((row) => row.kind === 'title' || row.indent + measure(row.text.trimEnd()) <= 140));
  // de principio a fin, cada posición cae en alguna fila y el cursor no salta atrás
  let last = 0;
  for (let i = 0; i <= value.length; i++) { const n = rowAt(rows, i); assert.ok(n >= last); last = n; }
  assert.equal(last, rows.length - 1);
});

test('un clic cae entre las dos letras más cercanas y nunca parte un emoji', async () => {
  const { indexIn } = await load();
  const [, row] = await rowsOf('t\nhola 🐱 michi');
  assert.equal(indexIn(row, -20), row.s);
  assert.equal(indexIn(row, 7 * 2 + 2), row.s + 2);
  assert.equal(indexIn(row, 7 * 2 + 5), row.s + 3);
  assert.notEqual(indexIn(row, 7 * 6), row.s + 6);
  assert.equal(indexIn(row, 900), row.e);
});

test('doble clic elige la palabra, con tildes y eñes', async () => {
  const { wordAt } = await load();
  assert.deepEqual(wordAt('el año próximo', 4), [3, 6]);
  assert.deepEqual(wordAt('el año próximo', 14), [7, 14]);
});

test('todos los campos dibujados pasan por el mismo sitio, y ninguno pinta el cursor al final por su cuenta', () => {
  const panel = read('renderer/modules/michi-panel.js');
  assert.match(panel, /drawLineField\(ctx, el, t/);
  assert.match(panel, /drawNoteField\(ctx, el, t/);
  assert.match(panel, /if \(proto === 'panelNotas'\) return noteWheel/, 'la rueda desplaza la nota');
  assert.match(read('renderer/modules/michi-portapapeles.js'), /drawLineField\(ctx, field, t/);
  assert.match(read('renderer/modules/michi-lienzo.js'), /drawLineField\(ctx, input, at/);
  assert.doesNotMatch(panel, /v = v\.slice\(1\)/);
});
