'use strict';

// Premium · tanda I: Michi te conoce, línea de tiempo, olvidar con un toque y privacidad.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const knowCore = require('../main/plus/know-me-core');
const knowMe = require('../main/plus/know-me');
const lineCore = require('../main/plus/timeline-core');
const timeline = require('../main/plus/timeline');
const privacy = require('../main/plus/privacy');
const syncCore = require('../main/plus/sync-core');
const config = require('../main/config');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const MIN = 60 * 1000;
const T0 = new Date(2026, 11, 11, 9, 0, 0).getTime();

test('te conoce: guarda lo que escribes, sin secretos ni repetidos', () => {
  const state = knowCore.newState();
  assert.equal(knowCore.addFact(state, 'recuerda que prefiero respuestas cortas', T0).fact.text, 'Prefiero respuestas cortas');
  assert.equal(knowCore.addFact(state, 'PREFIERO respuestas  cortas', T0).ok, false);
  assert.equal(knowCore.addFact(state, 'Mi contraseña del correo es gato123', T0).ok, false);
  assert.equal(knowCore.addFact(state, 'mi tarjeta termina en 4242', T0).ok, false);
  assert.equal(knowCore.addFact(state, 'mi número es 300 123 4567', T0).ok, false);
  assert.equal(knowCore.addFact(state, '   ', T0).ok, false);
  const id = state.facts[0].id;
  assert.equal(knowCore.removeFact(state, id), true);
  assert.equal(state.facts.length, 0);
  const clean = knowCore.cleanStored({ facts: [{ id: 'kabc', text: 'Estudio Java' }, { id: 'malo', text: 'x' }, { id: 'kz', text: 'mi pin es 1234' }] });
  assert.deepEqual(clean.facts.map(f => f.text), ['Estudio Java']);
  assert.match(knowCore.promptNote(clean.facts), /- Estudio Java/);
  assert.equal(knowCore.promptNote([]), '');
});

test('te conoce: Qwen3 siempre; la nube solo si lo permites', () => {
  let settings = { knowMe: true, knowMeCloud: false };
  let written = null;
  knowMe.configureForTests({ premium: () => true, settings: () => settings, read: () => null, write: d => { written = d; }, remove: () => { written = null; }, send: () => {}, now: () => T0 });
  try {
    assert.equal(knowMe.add('Estudio en Campuslands').ok, true);
    assert.equal(written.facts.length, 1);
    assert.match(knowMe.promptFor('local'), /Campuslands/);
    assert.equal(knowMe.promptFor('claude'), '');
    settings = { knowMe: true, knowMeCloud: true };
    assert.match(knowMe.promptFor('gemini'), /Campuslands/);
    settings = { knowMe: false, knowMeCloud: true };
    assert.equal(knowMe.promptFor('local'), '');
    assert.equal(knowMe.forgetAll().ok, true);
    assert.equal(written, null);
    assert.equal(knowMe.count(), 0);
  } finally { knowMe.configureForTests(null); }
});

test('línea de tiempo: tramos por app, cortes y lo que se enseña', () => {
  const state = lineCore.newState();
  const code = { key: 'code', label: 'Visual Studio Code', kind: 'code' };
  for (let i = 0; i <= 10; i += 1) lineCore.noteApp(state, code, T0 + i * 30 * 1000, true);
  lineCore.noteApp(state, code, T0 + 6 * MIN, false); // sin tocar nada: corta
  lineCore.noteApp(state, code, T0 + 7 * MIN, true);
  lineCore.noteApp(state, { key: 'chrome', label: 'Chrome', kind: 'browse' }, T0 + 8 * MIN, true); // 0 min: no se enseña
  lineCore.addEvent(state, 'focus', 'Terminaste un Focus de 25 min', T0 + 30 * MIN);
  assert.equal(state.entries.filter(e => e.kind === 'app').length, 3);
  const day = lineCore.forDay(state, lineCore.localDate(T0));
  assert.deepEqual(day.map(e => e.kind), ['focus', 'app']);
  assert.equal(day[1].text, 'Visual Studio Code');
  assert.match(day[1].detail, /Programando · 5 min/);
  assert.equal(day[1].time, '9:00 – 9:05 a. m.');
  assert.equal(lineCore.range(T0 + 3 * 60 * MIN, T0 + 3 * 60 * MIN + 30 * MIN), '12:00 – 12:30 p. m.');
  assert.equal(lineCore.range(T0 + 2.5 * 60 * MIN, T0 + 3.5 * 60 * MIN), '11:30 a. m. – 12:30 p. m.');
  assert.equal(lineCore.days(state, T0)[0].label, 'Hoy');
});

test('línea de tiempo: olvidar una cosa, la última hora o un día', () => {
  const state = lineCore.newState();
  const a = lineCore.addEvent(state, 'task', 'Terminaste «Taller»', T0);
  lineCore.addEvent(state, 'chat', 'Le preguntaste a Michi: «JPA»', T0 + 50 * MIN);
  for (let i = 0; i <= 8; i += 1) lineCore.noteApp(state, { key: 'code', label: 'Code' }, T0 + 40 * MIN + i * 30 * 1000, true);
  assert.equal(lineCore.forget(state, { id: a.id }).length, 1);
  const removed = lineCore.forget(state, { since: T0 + 60 * MIN - 60 * MIN + 30 * MIN });
  assert.equal(removed.length, 2);
  assert.deepEqual(lineCore.appTimeOf(removed), [{ date: lineCore.localDate(T0), key: 'code', ms: 4 * MIN }]);
  lineCore.addEvent(state, 'focus', 'Focus', T0);
  assert.equal(lineCore.forget(state, { date: lineCore.localDate(T0) }).length, 1);
  assert.equal(state.entries.length, 0);
  const old = lineCore.cleanStored({ entries: [{ id: 'ta', kind: 'task', text: 'viejo', start: T0 - 9 * 24 * 60 * MIN }, { id: 'tb', kind: 'raro', text: 'x', start: T0 }] }, T0);
  assert.equal(old.entries.length, 0);
});

test('línea de tiempo: «Olvidar la última hora» también quita tiempo por app y lo copiado', () => {
  let now = T0;
  let subtracted = null;
  let clipsSince = null;
  timeline.configureForTests({
    premium: () => true, settings: () => ({ timeline: true }), read: () => null, write: () => {}, remove: () => {}, send: () => {},
    subtractDay: items => { subtracted = items; }, forgetClipsSince: since => { clipsSince = since; return 2; }, now: () => now,
  });
  try {
    for (let i = 0; i <= 6; i += 1) { now = T0 + i * 30 * 1000; timeline.noteApp({ key: 'code', label: 'Code', kind: 'code' }, true); }
    timeline.note('focus', 'Terminaste un Focus de 25 min');
    now = T0 + 10 * MIN;
    const result = timeline.forgetLastHour();
    assert.equal(result.entries, 2);
    assert.equal(result.clips, 2);
    assert.equal(clipsSince, now - 60 * MIN);
    assert.deepEqual(subtracted, [{ date: lineCore.localDate(T0), key: 'code', ms: 3 * MIN }]);
    assert.equal(timeline.count(), 0);
  } finally { timeline.configureForTests(null); }
});

test('privacidad: cuenta todo y olvida solo lo que es de Michi', async () => {
  const cleared = [];
  privacy.configureForTests({
    premium: () => true,
    settings: () => ({ knowMe: true, timeline: true, dayHistory: false, formProfile: { name: 'Eidan', email: '' } }),
    knowMe: () => ({ count: () => 3, forgetAll: () => cleared.push('knowMe') }),
    timeline: () => ({ count: () => 12, forgetAll: () => cleared.push('timeline') }),
    day: () => ({ describe: () => ({ week: [{ ms: 5 }, { ms: 0 }] }), clearHistory: () => cleared.push('day') }),
    clipboard: () => ({ countClips: () => 4, clearClips: () => cleared.push('clips') }),
    chats: async () => 5, notes: async () => 9, clearForms: () => { cleared.push('forms'); return true; },
  });
  try {
    const view = await privacy.describe();
    const byId = Object.fromEntries(view.items.map(item => [item.id, item]));
    assert.equal(byId.knowMe.count, 3);
    assert.equal(byId.forms.count, 1);
    assert.equal(byId.day.on, false);
    assert.equal(byId.chats.clear, '');
    assert.equal(byId.notes.clear, '');
    for (const id of ['knowMe', 'timeline', 'day', 'clips', 'forms']) assert.equal((await privacy.clear(id)).ok, true, id);
    assert.equal((await privacy.clear('notes')).ok, false);
    assert.equal((await privacy.clear('chats')).ok, false);
    assert.deepEqual(cleared, ['knowMe', 'timeline', 'day', 'clips', 'forms']);
  } finally { privacy.configureForTests(null); }
});

test('ajustes: encendido de serie, la nube apagada y los formularios no viajan', () => {
  assert.equal(config.DEFAULT_SETTINGS.knowMe, true);
  assert.equal(config.DEFAULT_SETTINGS.knowMeCloud, false);
  assert.equal(config.DEFAULT_SETTINGS.timeline, true);
  const clean = config.validateSettings({ knowMe: 'no', knowMeCloud: 'sí', timeline: false });
  assert.equal(clean.knowMe, true);
  assert.equal(clean.knowMeCloud, false);
  assert.equal(clean.timeline, false);
  assert.ok(syncCore.SETTINGS_SKIP.has('formProfile'));
  assert.equal('formProfile' in syncCore.filterSettings({ formProfile: { name: 'x' }, theme: 'auto' }), false);
});

test('conexiones: chat, Focus, tareas, isla y Casa', () => {
  const chat = read('main/ai-chat.js');
  assert.match(chat, /withKnowMe\(buildPrompt\(target\), target\)/);
  assert.match(chat, /plus\/timeline'\)\.note\('chat'/);
  assert.match(read('main/focus-stats.js'), /plus\/timeline'\)\.note\('focus'/);
  assert.match(read('main/tasks.js'), /plus\/timeline'\)\.note\('task'/);
  assert.match(read('main/plus/day.js'), /noteApp\(/);
  assert.match(read('main/clipboard.js'), /function forgetClipsSince/);
  const html = read('renderer/index.html');
  for (const id of ['know-panel', 'know-list', 'timeline-list', 'timeline-forget-hour', 'day-mode-timeline']) assert.match(html, new RegExp(`id="${id}"`));
  const casa = read('renderer/casa-clawd.html');
  for (const id of ['setting-knowMe', 'setting-knowMeCloud', 'setting-timeline', 'privacy-list', 'know-me-form']) assert.match(casa, new RegExp(`id="${id}"`));
  for (const file of ['renderer/modules/plus-memory.js', 'renderer/casa-plus.js']) assert.doesNotMatch(read(file), /\.inner[H]TML/);
  assert.doesNotMatch(read('renderer/plus-tools.css').split('Tanda I ·')[1] || '', /animation|infinite/);
});

// ---------------------------------------------------------------------------
//  Memoria automática: aprende de lo que cuentas en el chat (solo tus palabras)
// ---------------------------------------------------------------------------
test('te conoce · automática: aprende de lo que cuentas de ti', () => {
  const state = knowCore.newState();
  const first = knowCore.learn(state, 'Hola, me llamo Ana Gómez y estoy aprendiendo Java en Campuslands', T0);
  assert.deepEqual(first.learned.map(f => f.text), ['Se llama Ana Gómez', 'Está aprendiendo Java en Campuslands']);
  assert.ok(first.learned.every(f => f.source === 'auto'));
  assert.equal(knowCore.learn(state, 'Prefiero respuestas cortas y con ejemplos.', T0).learned[0].text, 'Prefiere respuestas cortas y con ejemplos');
  assert.equal(knowCore.learn(state, 'Respóndeme siempre en español', T0).learned[0].text, 'Quiere que le respondas en español');
  // Repetir no duplica; lo nuevo con la misma clave reemplaza a lo viejo.
  assert.equal(knowCore.learn(state, 'me llamo Ana Gómez', T0).learned.length, 0);
  knowCore.learn(state, 'Vivo en Medellín', T0);
  knowCore.learn(state, 'vivo en Bogotá', T0 + 1);
  assert.deepEqual(state.facts.filter(f => f.key === 'city').map(f => f.text), ['Vive en Bogotá']);
});

test('te conoce · automática: no aprende lo que no es sobre ti ni temas delicados', () => {
  const state = knowCore.newState();
  for (const message of [
    '¿me gusta el café?',
    'Escribe un correo diciendo que me llamo Pedro',
    'Traduce: I live in Paris',
    'tengo 17 años',
    'tengo ansiedad y me gusta correr',
    'me gusta esta respuesta',
    'estudio para el examen de mañana',
    'mi contraseña es gato123',
    'si vivo en Cali, ¿qué me recomiendas?',
    'mira este código ```vivo en Lima```',
    `prefiero ${'algo largo '.repeat(80)}`,
  ]) assert.deepEqual(knowCore.learn(state, message, T0).learned, [], message);
  assert.equal(state.facts.length, 0);
});

test('te conoce · automática: «olvida que…» y lo que escribiste tú no se borra solo', () => {
  const state = knowCore.newState();
  knowCore.learn(state, 'vivo en Bogotá', T0);
  const result = knowCore.learn(state, 'Olvida que vivo en Bogotá', T0);
  assert.deepEqual(result.forgotten.map(f => f.text), ['Vive en Bogotá']);
  assert.equal(state.facts.length, 0);
  assert.equal(knowCore.learn(state, 'olvida eso', T0).forgotten.length, 0);
  // Lleno: lo aprendido más viejo deja sitio; lo tuyo nunca.
  for (let i = 0; i < knowCore.MAX_FACTS; i++) knowCore.addFact(state, `Cosa mía ${i}`, T0);
  assert.equal(knowCore.learn(state, 'me gusta el café', T0).learned.length, 0);
  state.facts.pop();
  knowCore.learn(state, 'me gusta el café', T0);
  knowCore.learn(state, 'me gusta el té', T0 + 5);
  assert.equal(state.facts.length, knowCore.MAX_FACTS);
  assert.ok(state.facts.some(f => f.text === 'Le gusta el té'));
  assert.ok(!state.facts.some(f => f.text === 'Le gusta el café'));
  // Se guarda con su origen y se limpia al leer.
  const stored = knowCore.cleanStored({ facts: [{ id: 'ka1', text: 'Le gusta el té', source: 'auto', key: 'BAD KEY' }, { id: 'ka2', text: 'Tiene ansiedad', source: 'auto' }] });
  assert.deepEqual(stored.facts, [{ id: 'ka1', text: 'Le gusta el té', at: 0, source: 'auto' }]);
});

test('te conoce · automática: respeta los ajustes y avisa al chat', () => {
  let settings = { knowMe: true, knowMeAuto: true };
  let written = null;
  const sent = [];
  knowMe.configureForTests({ premium: () => true, settings: () => settings, read: () => null, write: d => { written = d; }, remove: () => { written = null; }, send: (c, v) => sent.push(c), now: () => T0 });
  try {
    const learned = knowMe.learnFrom('Estoy aprendiendo Python');
    assert.deepEqual(learned.learned.map(f => f.text), ['Está aprendiendo Python']);
    assert.equal(written.facts[0].source, 'auto');
    assert.ok(sent.includes('plus:know-me'));
    assert.equal(knowMe.describe().facts[0].source, 'auto');
    assert.equal(knowMe.describe().auto, true);
    assert.equal(knowMe.learnFrom('hola, ¿qué tal?'), null);
    settings = { knowMe: true, knowMeAuto: false };
    assert.equal(knowMe.learnFrom('Vivo en Cali'), null);
    settings = { knowMe: false, knowMeAuto: true };
    assert.equal(knowMe.learnFrom('Vivo en Cali'), null);
    assert.equal(knowMe.count(), 1);
  } finally { knowMe.configureForTests(null); }
  knowMe.configureForTests({ premium: () => false, settings: () => ({}), read: () => null, write: () => {}, remove: () => {}, send: () => {}, now: () => T0 });
  try { assert.equal(knowMe.learnFrom('Vivo en Cali'), null); } finally { knowMe.configureForTests(null); }
  assert.equal(config.DEFAULT_SETTINGS.knowMeAuto, true);
  assert.equal(config.validateSettings({ knowMeAuto: 'no' }).knowMeAuto, true);
  assert.equal(config.validateSettings({ knowMeAuto: false }).knowMeAuto, false);
});

test('te conoce · automática: el chat la llama y enseña «Memoria actualizada»', () => {
  assert.match(read('main/ai-chat.js'), /memoryDecision\(\)\.consider\(message/); // la IA decide después de responder (memoria-ia.test.js)
  assert.match(read('renderer/modules/chat.js'), /learnedNode\(message\.learned\)/);
  const learned = read('renderer/modules/plus-learned.js');
  assert.match(learned, /Memoria actualizada/);
  assert.match(learned, /Deshacer/);
  assert.doesNotMatch(learned, /innerHTML/);
  const html = read('renderer/index.html');
  for (const id of ['know-auto', 'know-clear', 'know-list', 'know-form', 'i-sparkles']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(read('renderer/casa-clawd.html'), /id="setting-knowMeAuto"/);
});

test('te conoce · automática: la línea del chat dice qué recordó y qué olvidó', async () => {
  const { learnedSummary } = await import('../renderer/modules/plus-learned.js');
  assert.deepEqual(learnedSummary({ learned: [{ id: 'k1', text: 'Se llama Ana' }], forgotten: [] }), { title: 'Memoria actualizada', detail: 'Se llama Ana' });
  assert.deepEqual(learnedSummary({ learned: [], forgotten: [{ text: 'Vive en Cali' }] }), { title: 'Michi lo olvidó', detail: 'Olvidó: Vive en Cali' });
  assert.equal(learnedSummary(null).detail, '');
});
