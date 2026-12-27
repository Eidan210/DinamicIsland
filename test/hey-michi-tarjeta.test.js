'use strict';

// La tarjeta con lo que hizo Hey Michi: cada respuesta en partes, la fecha en palabras y una isla del
// alto justo, para que nada quede cortado por el borde.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../main/hey-michi-card.js');
const hey = require('../main/hey-michi.js');
const core = require('../main/hey-michi-core.js');
const { M, read, fakeCtx, drawn } = require('./isla-ayuda.js');

const NOW = new Date(2026, 11, 27, 15, 42).getTime();
const when = (date, time, hour12) => cards.whenWords({ date, time }, NOW, hour12).text;

describe('cuándo, en palabras', () => {
  it('hoy, mañana, esta semana y más lejos', () => {
    assert.equal(when('2026-12-27', '17:00', true), 'hoy a las 5:00 p. m.');
    assert.equal(when('2026-12-28', '09:30', true), 'mañana a las 9:30 a. m.');
    assert.equal(when('2026-12-31', '13:05', true), 'el jueves 31 a la 1:05 p. m.');
    assert.equal(when('2027-01-05', null), 'el 5 de enero');
    assert.equal(when('2027-12-01', null), 'el 1 de diciembre de 2027');
    assert.equal(when(null, null), 'hoy', 'sin fecha se guarda para hoy');
  });
  it('sigue tu ajuste de hora', () => {
    assert.equal(when('2026-12-27', '17:00', false), 'hoy a las 17:00');
    assert.equal(when('2026-12-27', '00:15', true), 'hoy a las 12:15 a. m.');
  });
});

describe('la respuesta en partes', () => {
  it('una tarea: lo que hay que hacer y cuándo; nunca la fecha cruda', () => {
    const { reply, card } = cards.taskCard({ text: 'Estudiar', date: '2026-12-27', time: '17:00' }, NOW, true);
    assert.deepEqual(card, { kind: 'task', title: 'Estudiar', sub: ['Tarea para hoy a las 5:00 p. m.'], icon: 'dia', day: 27 });
    assert.equal(reply, 'Tarea creada: Estudiar, para hoy a las 5:00 p. m.');
  });
  it('lo que no salió: el motivo va aparte', () => {
    assert.deepEqual(cards.cardFor('No pude oírte: Windows no deja usar el micrófono.'), { kind: 'ok', title: 'No pude oírte', sub: ['Windows no deja usar el micrófono'] });
    assert.deepEqual(cards.cardFor('No pude crear la tarea.').sub, []);
  });
  it('una respuesta de la IA se deja entera, con sus puntos', () => {
    const text = 'No hace falta. Un JOIN une las filas de dos tablas.';
    assert.deepEqual(cards.cardFor(text, 'answer'), { kind: 'answer', title: text, sub: [] });
    assert.equal(cards.cardFor('Son las 3:42 p. m.').title, 'Son las 3:42 p. m.');
  });
  it('buscar: el archivo primero y los demás debajo', () => {
    const card = cards.findCard({ results: ['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf'].map((name) => ({ name, folder: 'Descargas' })) });
    assert.equal(card.title, 'a.pdf');
    assert.deepEqual(card.sub, ['En Descargas. Te lo enseño en el Explorador', 'También: b.pdf, c.pdf…']);
  });
  it('Hey Michi la manda a la isla con la tarea ya guardada', async (t) => {
    const added = [];
    t.after(() => hey.configureForTests(null));
    hey.configureForTests({ settings: () => ({ hour12: true }), now: () => NOW, addTask: (task) => { added.push(task); return { ok: true }; }, sendToHelper() {}, voice: {} });
    assert.equal(await hey.run({ action: 'task', text: 'estudiar', date: '2026-12-27', time: '17:00' }), 'Tarea creada: Estudiar, para hoy a las 5:00 p. m.');
    assert.deepEqual(added, [{ text: 'Estudiar', date: '2026-12-27', dueTime: '17:00' }]);
  });
  it('temporizador: las mismas dos partes que su aviso', () => {
    const said = { title: 'Temporizador de 10 min', sub: 'Te aviso a las 3:52', done: true };
    assert.deepEqual(cards.timerCard({ command: 'start' }, said, ''), { kind: 'timer', title: said.title, sub: [said.sub], icon: 'reloj' });
    assert.equal(cards.timerCard({ command: 'alarm' }, said, '').icon, 'campana');
    assert.equal(cards.timerCard({ command: 'done' }, null, 'Listo.').title, 'Listo');
    assert.match(read('main/timers.js'), /said: \(\) => lastNote/);
  });
});

describe('lo que dices, con su día', () => {
  const ask = (text) => { const { text: title, date, time } = core.parseCommand(text, { now: NOW }); return [title, date, time]; };
  it('el 5 de enero, el jueves, el lunes', () => {
    assert.deepEqual(ask('recuérdame pagar el arriendo el 5 de enero'), ['Pagar el arriendo', '2027-01-05', null]);
    assert.deepEqual(ask('recuérdame llamar a mamá el jueves a las 6 de la tarde'), ['Llamar a mamá', '2026-12-31', '18:00']);
    assert.deepEqual(ask('crea una tarea entregar el informe para el lunes'), ['Entregar el informe', '2026-12-28', null]);
    assert.deepEqual(ask('recuérdame leer el correo del domingo'), ['Leer el correo del domingo', null, null], 'eso es parte de la tarea');
    assert.equal(ask('crea una tarea para el 31 de febrero')[1], null);
  });
  it('a las 5, dicho por la tarde, es de la tarde; si dices cuándo, se respeta', () => {
    assert.deepEqual(ask('recuérdame que tengo que estudiar a las 5'), ['Estudiar', null, '17:00']);
    assert.equal(ask('recuérdame estudiar mañana a las 5')[2], '05:00');
    assert.equal(ask('recuérdame estudiar a las 5 de la mañana')[2], '05:00');
  });
  it('un temporizador no se confirma dos veces', () => {
    assert.match(read('renderer/modules/timers.js'), /state\.voice\?\.card\?\.title === next\.title\) return;/);
  });
});

describe('la isla toma el alto de lo que hay que leer', () => {
  const measure = (card) => { const d = { hey: { tone: 'ok', ...card } }, w = M.H.fitWidth(fakeCtx().ctx, 'heyRespuesta', d); return { w, h: M.SHAPES.heyRespuesta.h, lay: d.hey.lay.L }; };
  const long = 'Entregar el informe final de bases de datos avanzadas con los diagramas corregidos y la presentación para el profesor';
  const CASES = {
    corta: { title: 'Siguiente canción', heard: 'pon la siguiente' },
    tarea: { title: 'Estudiar', sub: ['Tarea para hoy a las 5:00 p. m.'], icon: 'dia', heard: 'recuérdame estudiar a las 5' },
    larga: { title: long, sub: ['Tarea para el jueves 31'], icon: 'dia', heard: long },
    buscar: { title: 'a.pdf', sub: ['En Descargas', 'También: b.pdf'], heard: 'busca a' },
    respuesta: { kind: 'answer', title: `${long}. ${long}. ${long}.`, sub: [], heard: 'explícame' },
    pegada: { title: 'x'.repeat(200), heard: 'z'.repeat(200) },
  };
  for (const [name, card] of Object.entries(CASES)) {
    it(name, () => {
      const { w, h, lay } = measure(card), all = [...lay.T, ...lay.S, ...(lay.heard ? [lay.heard] : [])];
      assert.ok(w >= 300 && w <= 420, `ancho ${w}`);
      assert.ok(all.at(-1).y + 16 <= h, 'la última línea no toca el borde de abajo');
      all.forEach((line, i) => { if (i) assert.ok(line.y - all[i - 1].y >= 16, 'dos líneas no se pisan'); });
      if (card.heard) assert.match(lay.heard.l, /^«.+(»|…)$/, 'lo que oyó sigue ahí');
    });
  }
  it('se dibuja con lo importante, los datos y lo que oyó', () => {
    const { words } = drawn('heyRespuesta', { hey: { tone: 'ok', kind: 'task', ...CASES.tarea, day: 27 } });
    for (const text of ['Estudiar', 'Tarea para hoy a las 5:00 p. m.', '27', '«recuérdame estudiar a las 5»']) assert.ok(words.includes(text), text);
  });
  it('de un aviso a escucharte, Michi va a su sitio y no a la esquina', (t) => {
    globalThis.document = { createElement: () => ({ getContext: () => fakeCtx().ctx }) };
    t.after(() => { delete globalThis.document; });
    const isl = new M.Island({ cx: 380, top: 12 });
    const run = (n) => { for (let i = 0; i < n; i++) { isl.step(1 / 60); isl.draw(fakeCtx().ctx); } };
    isl.set('heyRespuesta'); run(90);
    isl.set('heyEscucha'); run(90);
    assert.ok(Math.abs(isl.catLast.x - 380) < 1 && isl.catLast.y > 40, JSON.stringify(isl.catLast));
  });
  it('la app cambia el alto aunque la tarjeta ya esté puesta', () => {
    assert.match(read('renderer/modules/michi-lienzo.js'), /isScene\(proto\) \|\| proto === 'heyRespuesta'/);
  });
});
