'use strict';

// La Agenda del panel: anotar con «+», marcar y bajar por la lista (punto 15).
const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./isla-ayuda');

function agenda(extra = {}) {
  const calls = [], input = { value: '', addEventListener() {}, focus() {}, blur() {} };
  const given = {
    state: { settings: {} }, document: { getElementById: () => input, activeElement: null }, askRepaint() {}, drawLineField() {},
    addAgendaTask: async (draft) => { calls.push(['add', draft]); return true; }, toggleAgendaTask: (id) => calls.push(['toggle', id]), editAgendaTask: (id) => calls.push(['edit', id]),
    setTimeout: (fn) => fn(), window: {}, performance, ...extra,
  };
  const clean = (file) => read(file).replace(/^import .*$/gm, '').replace(/^export \{.*$/gm, '').replace(/^export /gm, '');
  const grid = `const { createGrid, pull } = (() => { ${clean('renderer/modules/michi-rejilla.js')}\nreturn { createGrid, pull }; })();`;
  const api = new Function(...Object.keys(given), `${grid}\n${clean('renderer/modules/michi-agenda.js')}\nreturn { readQuickTask, agendaList, agendaHits, agendaWheel, agendaField, openQuick, closeQuick, save };`)(...Object.values(given));
  return { ...api, calls, input };
}
const day = (items) => ({ year: 2026, month: 11, selectedDay: 26, selectedIsToday: true, items });
const task = (id) => ({ kind: 'task', id, title: id, time: '', at: 1440, done: false });
const box = { w: 640, h: 300 };

test('lo que escribes se entiende: hora y urgente', () => {
  const { readQuickTask: r } = agenda();
  assert.deepEqual(r('Llamar al banco a las 5'), { text: 'Llamar al banco', dueTime: '17:00', priority: 'normal' });
  assert.deepEqual(r('Repasar Spring Boot 19:30'), { text: 'Repasar Spring Boot', dueTime: '19:30', priority: 'normal' });
  assert.deepEqual(r('Enviar el informe a las 9 y media de la mañana'), { text: 'Enviar el informe', dueTime: '09:30', priority: 'normal' });
  assert.deepEqual(r('Cita a las 3 pm con Ana!'), { text: 'Cita con Ana', dueTime: '15:00', priority: 'urgent' });
  assert.equal(r('Clase a las 12 de la noche').dueTime, '00:00');
  assert.deepEqual(r('Leer 20 páginas'), { text: 'Leer 20 páginas', dueTime: null, priority: 'normal' });
  assert.deepEqual(r('a las 5'), { text: 'a las 5', dueTime: null, priority: 'normal' }, 'solo una hora no es una tarea');
  assert.equal(r('   ').text, '');
});

test('el círculo marca, la fila abre su editor y el «+» el renglón', async () => {
  const a = agenda();
  a.agendaList(day([task('pan'), { kind: 'event', title: 'Clase', time: '08:00', at: 480 }]), { still: true }, 1, 0.016);
  let full = 0;
  const hits = a.agendaHits(box, () => { full++; }), hit = (key) => hits.find((h) => h.key === key);
  assert.ok(hits.indexOf(hit('ag:check:pan')) < hits.indexOf(hit('ag:row:pan')), 'el círculo va antes que la fila');
  hit('ag:check:pan').fn(); hit('ag:row:pan').fn();
  assert.deepEqual(a.calls, [['toggle', 'pan'], ['edit', 'pan']]);
  hits.find((h) => h.key?.startsWith('ag:row:event')).fn();
  assert.equal(full, 1, 'un evento abre la vista completa');
  assert.equal(a.agendaField(box).length, 0);
  hit('ag:add').fn();
  assert.equal(a.agendaField(box)[0].id, 'agenda-quick');
  a.input.value = 'Pan a las 7';
  await a.save();
  assert.deepEqual(a.calls.at(-1), ['add', { text: 'Pan', dueTime: '07:00', priority: 'normal' }]);
  assert.equal(a.input.value, '');
  assert.equal(a.agendaField(box).length, 1, 'sigue abierto para anotar otra');
});

test('con muchas tareas la rueda llega hasta la última y no hay clics fuera de la lista', () => {
  const a = agenda(), items = Array.from({ length: 9 }, (_, i) => task(`t${i}`));
  const run = () => a.agendaList(day(items), { still: true }, 1, 0.016);
  run();
  assert.ok(!a.agendaHits(box, () => {}).some((h) => h.key === 'ag:row:t8'));
  for (let i = 0; i < 12; i++) { a.agendaWheel(100); run(); }
  const hits = a.agendaHits(box, () => {}), last = hits.find((h) => h.key === 'ag:row:t8');
  assert.equal(last.h, 48, 'la última se ve entera');
  for (const h of hits.filter((x) => /check|row/.test(x.key || ''))) assert.ok(h.y >= 96 && h.y + h.h <= box.h - 18 + 0.01);
});
