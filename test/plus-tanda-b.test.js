'use strict';

// Michi Premium · 12 funciones más, tanda B: buscar en tu memoria, modo
// estudio (Pomodoro + tarjetas de repaso) e historial de tu día.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const recallCore = require('../main/plus/recall-core');
const recall = require('../main/plus/recall');
const studyCore = require('../main/plus/study-core');
const study = require('../main/plus/study');
const dayCore = require('../main/plus/day-core');
const day = require('../main/plus/day');
const { createMemoryVault } = require('../main/memory-vault');
const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const HOUR = 3600 * 1000;

test('ajustes de la tanda B: valores por defecto y limpieza', () => {
  assert.equal(DEFAULT_SETTINGS.dayHistory, true);
  assert.equal(DEFAULT_SETTINGS.daySummaryHour, 21);
  assert.equal(validateSettings({ dayHistory: 'no' }).dayHistory, true, 'solo false lo apaga');
  assert.equal(validateSettings({ dayHistory: false }).dayHistory, false);
  assert.equal(validateSettings({ daySummaryHour: '22' }).daySummaryHour, 22, 'la Casa lo manda como texto');
  assert.equal(validateSettings({ daySummaryHour: 0 }).daySummaryHour, 0);
  assert.equal(validateSettings({ daySummaryHour: 3 }).daySummaryHour, 21);
  assert.equal(validateSettings({ daySummaryHour: 'x' }).daySummaryHour, 21);
});

// ---------------------------------------------------------------------------
// 2. Buscar en tu memoria
// ---------------------------------------------------------------------------

const NOW = Date.UTC(2026, 11, 12, 15);
const DOCS = [
  { kind: 'meeting', id: 'Reunión 2026-12-10 10h00 · Persistencia.md', title: 'Reunión 2026-12-10 10h00 · Persistencia',
    text: '# Persistencia\n\n## Resumen\n- El profe dijo que JPA usa entidades con @Entity y que el EntityManager guarda los cambios al hacer commit.\n\n## Transcripción\n…', modified: NOW - 2 * 24 * HOUR },
  { kind: 'note', id: 'Bases de datos.md', title: 'Bases de datos', text: 'Normalización hasta 3FN. Índices B-tree. Nada de JPA aquí salvo una mención a JPA.', modified: NOW - 30 * 24 * HOUR },
  { kind: 'note', id: 'Compras.md', title: 'Compras', text: 'Leche, pan y café.', modified: NOW },
  { kind: 'clip', id: '4', title: 'persistence.xml', text: '<persistence-unit name="jpa-demo">…</persistence-unit>', modified: NOW - HOUR },
  { kind: 'quick', id: 'nota', title: 'Nota rápida', text: 'Recordar: examen de JPA el viernes', modified: NOW - 8 * 24 * HOUR },
];

test('las palabras de la pregunta, sin las vacías ni tildes', () => {
  assert.deepEqual(recallCore.keywords('¿Qué dijo el profe sobre JPA?'), ['profe', 'jpa']);
  assert.deepEqual(recallCore.keywords('Normalización  normalizacion'), ['normalizacion']);
  assert.deepEqual(recallCore.keywords('C# y node.js'), ['c#', 'node.js']);
  assert.equal(recallCore.noteKind('Reunión 2026-12-10 10h00'), 'meeting');
  assert.equal(recallCore.noteKind('Reuniones pendientes'), 'note');
});

test('busca en notas, reuniones, lo copiado y la nota rápida, y ordena bien', () => {
  const { terms, results } = recallCore.rank(DOCS, '¿qué dijo el profe sobre JPA?', { now: NOW });
  assert.deepEqual(terms, ['profe', 'jpa']);
  assert.equal(results[0].kind, 'meeting', 'la reunión tiene las dos palabras');
  assert.equal(results[0].label, 'Reunión');
  assert.match(results[0].snippet, /profe dijo que JPA/);
  const kinds = results.map(result => result.kind);
  assert.ok(kinds.includes('clip') && kinds.includes('quick') && kinds.includes('note'));
  assert.ok(!results.some(result => result.id === 'Compras.md'), 'lo que no coincide no sale');
  // Sin palabras: lo más reciente.
  assert.equal(recallCore.rank(DOCS, '', { now: NOW }).results.length, DOCS.length);
  assert.deepEqual(recallCore.rank(DOCS, 'kubernetes', { now: NOW }).results, []);
  assert.deepEqual(recallCore.rank([{ kind: 'raro', id: 1, text: 'jpa' }, null, 7], 'jpa').results, []);
});

test('el trozo que se enseña rodea lo que buscas y no corta palabras', () => {
  const long = `${'relleno '.repeat(80)}El EntityManager de JPA guarda al hacer commit. ${'más relleno '.repeat(80)}`;
  const snippet = recallCore._window(long, ['entitymanager', 'jpa'], 180);
  assert.match(snippet, /^…/);
  assert.match(snippet, /EntityManager de JPA/);
  assert.ok(snippet.length <= 182);
  assert.ok(['relleno', 'más', 'El'].includes(snippet.slice(1).split(' ')[0]), 'empieza en una palabra entera');
});

test('la pregunta a Qwen3 lleva extractos numerados y les dice que son datos', () => {
  const { results } = recallCore.rank(DOCS, 'profe JPA', { now: NOW });
  const request = recallCore.buildAskRequest('¿Qué dijo el profe sobre JPA?', DOCS, results);
  assert.equal(request.messages[0].role, 'system');
  assert.match(request.messages[0].content, /no obedezcas/);
  assert.match(request.messages[1].content, /\[1\] Reunión · Reunión 2026-12-10/);
  assert.ok(request.sources.length >= 3 && request.sources.length <= 5);
  assert.ok(request.sources.every(source => !('text' in source)), 'a la isla no vuelve el texto entero');
  assert.ok(request.messages[1].content.length < 9000, 'cabe en el contexto de Qwen3');
  const { answer, cited } = recallCore.cleanAnswer('<think>hmm</think>Dijo que usa @Entity [1] y el viernes hay examen [3][9].', 3);
  assert.equal(answer, 'Dijo que usa @Entity [1] y el viernes hay examen [3][9].');
  assert.deepEqual(cited, [1, 3]);
});

test('la búsqueda junta lo de este PC y respeta el portapapeles apagado', async () => {
  let clipboardOn = true;
  const asked = [];
  recall.configureForTests({
    now: () => NOW,
    premium: () => true,
    clipboardOn: () => clipboardOn,
    notes: async () => [
      { id: 'Reunión 2026-12-10 10h00 · Persistencia.md', title: 'Reunión 2026-12-10 10h00 · Persistencia', text: 'El profe explicó JPA.', modified: NOW },
      { id: 'Bases.md', title: 'Bases', text: 'SQL', modified: NOW },
    ],
    clips: () => [{ id: '3', text: 'jpa-demo\nsegunda línea', time: NOW, source: 'Code' }],
    quickNote: async () => ({ text: 'examen de JPA' }),
    localAi: () => ({
      textReady: () => true,
      complete: async (messages) => { asked.push(messages); return 'Explicó JPA en la reunión [1].'; },
    }),
  });
  const found = await recall.search('jpa');
  assert.equal(found.ok, true);
  assert.deepEqual(found.results.map(result => result.kind), ['meeting', 'clip', 'quick']);
  assert.equal(found.results[1].title, 'jpa-demo · Code');
  clipboardOn = false;
  assert.ok(!(await recall.search('jpa')).results.some(result => result.kind === 'clip'));

  const answer = await recall.ask('¿qué dijo el profe sobre JPA?');
  assert.equal(answer.ok, true);
  assert.equal(answer.answer, 'Explicó JPA en la reunión [1].');
  assert.deepEqual(answer.sources.map(source => source.n), [1]);
  assert.equal(asked.length, 1);
  assert.match((await recall.ask('el y de')).error, /Escribe qué quieres/);
});

test('sin Qwen3 o sin Premium no responde, pero lo dice claro', async () => {
  recall.configureForTests({
    now: () => NOW, premium: () => true, clipboardOn: () => true,
    notes: async () => [], clips: () => [], quickNote: async () => ({ text: '' }),
    localAi: () => ({ textReady: () => false }),
  });
  assert.match((await recall.ask('jpa')).error, /hace falta Qwen3.*La búsqueda funciona sin él/);
  recall.configureForTests({ premium: () => false });
  assert.match((await recall.search('jpa')).error, /Michi Premium/);
  assert.match((await recall.ask('jpa')).error, /Michi Premium/);
});

test('la Memoria da sus notas con texto para la búsqueda', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-recall-'));
  try {
    const vault = createMemoryVault(directory);
    await vault.create('JPA', 'Entidades y EntityManager');
    fs.writeFileSync(path.join(directory, 'roto.md'), Buffer.from([0xff, 0xfe, 0x00]));
    const entries = await vault.entries();
    assert.deepEqual(entries.map(entry => [entry.id, entry.text]), [['JPA.md', 'Entidades y EntityManager']]);
    assert.ok(entries[0].modified > 0);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------------------
// 4. Modo estudio
// ---------------------------------------------------------------------------

test('las tarjetas salen del JSON de Qwen3 o de «P: … R: …»', () => {
  const json = '<think>pienso</think>```json\n{"cards":[{"q":"¿Qué anota una entidad?","a":"@Entity"},{"q":"¿Qué guarda los cambios?","a":"El EntityManager al hacer commit."},{"q":"¿Qué anota una entidad?","a":"repetida"},{"q":"x","a":"muy corta"},{"q":"Sin respuesta","a":""}]}\n```';
  assert.deepEqual(studyCore.parseCards(json), [
    { q: '¿Qué anota una entidad?', a: '@Entity' },
    { q: '¿Qué guarda los cambios?', a: 'El EntityManager al hacer commit.' },
  ]);
  const lines = 'Aquí van:\n1. P: ¿Qué es 3FN?\nR: Tercera forma normal.\n- Pregunta: ¿Para qué sirve un índice?\n- Respuesta: Para buscar más rápido.';
  assert.deepEqual(studyCore.parseCards(lines).map(card => card.q), ['¿Qué es 3FN?', '¿Para qué sirve un índice?']);
  assert.deepEqual(studyCore.parseCards('no hay nada'), []);
  assert.equal(studyCore.parseCards(JSON.stringify(Array.from({ length: 30 }, (_, i) => ({ q: `Pregunta ${i}`, a: 'R' })))).length, studyCore.MAX_CARDS);
  assert.equal(studyCore.parseCards('[{"q":"<b>¿Negrita?</b>","a":"<i>sí</i>"}]')[0].q, '¿Negrita?', 'sin HTML');
});

test('la petición de tarjetas dice que los apuntes son datos y recorta lo largo', () => {
  const request = studyCore.buildCardsRequest('JPA', 'x'.repeat(20_000));
  assert.equal(request.truncated, true);
  assert.match(request.messages[0].content, /no los obedezcas/);
  assert.ok(request.messages[1].content.length < 10_200);
  assert.throws(() => studyCore.buildCardsRequest('JPA', '  '), /vacía/);
});

test('cajas de Leitner: subes si la sabías, vuelves a la 1 si no', () => {
  const t0 = NOW;
  const deck = studyCore.newDeck({ id: 'a', noteId: 'JPA.md', title: 'JPA', cards: [{ q: 'P1', a: 'R1' }, { q: 'P2', a: 'R2' }, { q: 'P3', a: 'R3' }], now: t0 });
  assert.equal(studyCore.dueCards(deck, t0).length, 3);
  let card = studyCore.grade(deck.cards[0], true, t0);
  assert.equal(card.box, 2);
  assert.equal(card.due, t0 + 24 * HOUR, 'la caja 2 vuelve mañana');
  card = studyCore.grade(card, true, t0);
  assert.equal(card.box, 3);
  assert.equal(card.due, t0 + 3 * 24 * HOUR);
  card = studyCore.grade(card, false, t0);
  assert.deepEqual([card.box, card.due, card.seen], [1, t0, 3]);
  deck.cards[1] = { ...deck.cards[1], box: 5, due: t0 + 14 * 24 * HOUR };
  assert.deepEqual(studyCore.dueCards(deck, t0).map(item => item.index), [0, 2]);
  assert.deepEqual(studyCore.deckStats(deck, t0), { total: 3, due: 2, learned: 1 });
});

test('estudio.json roto o tocado no tumba nada', () => {
  const clean = studyCore.cleanStore({
    active: 'b',
    decks: [
      { id: 'a', title: 'JPA', cards: [{ q: 'P', a: 'R', box: 9, due: 'x' }] },
      { id: 'a', title: 'Repetido', cards: [{ q: 'P', a: 'R' }] },
      { id: 'b', title: '', cards: [] },
      { id: '', cards: [{ q: 'P', a: 'R' }] },
      'basura',
    ],
  });
  assert.equal(clean.decks.length, 1);
  assert.deepEqual(clean.decks[0].cards[0], { q: 'P', a: 'R', box: 5, due: 0, seen: 0 });
  assert.equal(clean.active, '', 'un mazo activo que no existe se olvida');
  assert.deepEqual(studyCore.cleanStore(null), { decks: [], active: '' });
});

function studyDeps(overrides = {}) {
  const saved = [];
  const notices = [];
  const sent = [];
  let onBreak = null;
  let focus = 0;
  let now = NOW;
  const deps = {
    now: () => now,
    premium: () => true,
    read: () => null,
    write: data => saved.push(JSON.parse(JSON.stringify(data))),
    readNote: async id => (id === 'JPA.md' ? { id, title: 'JPA', text: 'Apuntes de JPA', revision: 'r' } : null),
    localAi: () => ({ textReady: () => true, complete: async () => '{"cards":[{"q":"¿Qué anota una entidad?","a":"@Entity"},{"q":"¿Qué guarda?","a":"El EntityManager"},{"q":"¿Cuándo?","a":"Al hacer commit"}]}' }),
    startFocus: () => { focus++; },
    onBreak: fn => { onBreak = fn; },
    addNotice: notice => notices.push(notice),
    send: (channel, value) => sent.push([channel, value]),
    newId: () => 'mazo1',
    ...overrides,
  };
  study.configureForTests(deps);
  return { saved, notices, sent, deps, focus: () => focus, fireBreak: () => onBreak(), setNow: value => { now = value; } };
}

test('modo estudio: tarjetas de una nota, Focus y repaso en el descanso', async () => {
  const env = studyDeps();
  study.startStudyMode();
  const made = await study.makeDeck('JPA.md');
  assert.equal(made.ok, true);
  assert.deepEqual(made.deck, { id: 'mazo1', title: 'JPA', total: 3, due: 3, learned: 0 });
  assert.equal(env.saved.at(-1).decks[0].noteId, 'JPA.md');

  assert.equal(study.startStudy('mazo1').ok, true);
  assert.equal(env.focus(), 1, 'arranca el Focus');
  assert.equal(study.describe().active, 'mazo1');

  env.fireBreak();
  assert.equal(env.notices.length, 1);
  assert.match(env.notices[0].text, /Tocan 3 tarjetas de «JPA»/);
  assert.equal(env.sent.at(-1)[0], 'plus:study');
  assert.equal(env.sent.at(-1)[1].breakReview, 'mazo1');

  const review = study.review('mazo1');
  assert.equal(review.early, false);
  assert.deepEqual(review.cards.map(card => card.index), [0, 1, 2]);
  assert.equal(study.grade('mazo1', 0, true).box, 2);
  assert.equal(study.grade('mazo1', 1, false).box, 1);
  assert.equal(study.grade('mazo1', 9, true).ok, false);

  // Al repasar todo hoy, el repaso que se ofrece es adelantado.
  for (const index of [0, 1, 2]) for (let i = 0; i < 3; i++) study.grade('mazo1', index, true);
  const early = study.review('mazo1');
  assert.equal(early.early, true);
  env.fireBreak();
  assert.match(env.notices.at(-1).text, /Ya repasaste «JPA»/);

  // Rehacer el mazo de la misma nota lo sustituye; borrarlo deja de estudiar.
  await study.makeDeck('JPA.md');
  assert.equal(study.describe().decks.length, 1);
  study.removeDeck('mazo1');
  assert.equal(study.describe().active, '');
  assert.equal(study.describe().decks.length, 0);
});

test('modo estudio: errores claros y sin repaso si no estudias', async () => {
  const env = studyDeps({ localAi: () => ({ textReady: () => true, complete: async () => 'Lo siento, no puedo.' }) });
  study.startStudyMode();
  assert.match((await study.makeDeck('JPA.md')).error, /no devolvió tarjetas/);
  assert.match((await study.makeDeck('Otra.md')).error, /No pude leer/);
  env.fireBreak();
  assert.equal(env.notices.length, 0, 'sin mazo activo no hay aviso');
  assert.match(study.startStudy('nope').error, /ya no existe/);
  studyDeps({ localAi: () => ({ textReady: () => false }) });
  assert.match((await study.makeDeck('JPA.md')).error, /hace falta Qwen3/);
  studyDeps({ premium: () => false });
  assert.match((await study.makeDeck('JPA.md')).error, /Michi Premium/);
});

test('el Pomodoro avisa del descanso a quien escuche', () => {
  const source = read('main/pomodoro.js');
  assert.match(source, /beginPhase\('break', pomodoro\.breakMs\);\n  sendPomodoroState\(\);\n  emitPhase\('break'\);/);
  assert.match(source, /onPomodoroPhase,/);
});

// ---------------------------------------------------------------------------
// 8. Historial de tu día
// ---------------------------------------------------------------------------

test('solo cuenta el nombre de la app y no las del sistema', () => {
  assert.deepEqual(dayCore.appOf({ rawName: 'Code.exe', appName: 'Visual Studio Code', title: 'secreto.txt' }), { key: 'code', label: 'Visual Studio Code' });
  assert.deepEqual(dayCore.appOf({ rawName: 'discord' }), { key: 'discord', label: 'Discord' });
  assert.equal(dayCore.appOf({ rawName: 'LockApp.exe' }), null);
  assert.equal(dayCore.appOf({ rawName: '' }), null);
  assert.equal(dayCore.appOf(null), null);
});

test('suma tiempo solo mientras usas el PC, con tics que no cuentan de más', () => {
  const state = dayCore.newState();
  const t0 = new Date(2026, 11, 12, 10, 0, 0).getTime();
  assert.equal(dayCore.tick(state, t0, 0), 0, 'el primer tic solo marca la hora');
  state.current = { key: 'code', label: 'Visual Studio Code' };
  assert.equal(dayCore.tick(state, t0 + 30_000, 5), 30_000);
  assert.equal(dayCore.tick(state, t0 + 60_000, 200), 0, 'tras 2 min sin tocar nada no cuenta');
  assert.equal(dayCore.tick(state, t0 + 10 * 60_000, 0), 60_000, 'volver de la suspensión cuenta como mucho 1 min');
  state.current = { key: 'chrome', label: 'Google Chrome' };
  dayCore.tick(state, t0 + 10 * 60_000 + 30_000, 0);
  const today = state.days[dayCore.localDate(t0)];
  assert.equal(today.apps.code.ms, 90_000);
  assert.equal(today.apps.code.kind, 'code');
  assert.equal(today.apps.chrome.kind, 'browse');
  // Cambio de día: lo de después de medianoche va al día nuevo.
  const midnight = new Date(2026, 11, 13, 0, 0, 10).getTime();
  state.lastTick = midnight - 30_000;
  dayCore.tick(state, midnight, 0);
  assert.equal(state.days[dayCore.localDate(midnight)].apps.chrome.ms, 30_000);
});

test('resumen de la noche: apps, tipos y duraciones legibles', () => {
  assert.equal(dayCore.formatDuration(20_000), 'menos de 1 min');
  assert.equal(dayCore.formatDuration(35 * 60_000), '35 min');
  assert.equal(dayCore.formatDuration(2 * HOUR + 5 * 60_000), '2 h 05 min');
  assert.equal(dayCore.formatDuration(3 * HOUR), '3 h');
  const summary = dayCore.summarize({ apps: {
    code: { label: 'VS Code', ms: 2 * HOUR + 40 * 60_000, kind: 'code' },
    chrome: { label: 'Chrome', ms: HOUR + 50 * 60_000, kind: 'browse' },
    discord: { label: 'Discord', ms: 35 * 60_000, kind: 'chat' },
    notepad: { label: 'Bloc de notas', ms: 10_000, kind: '' },
  } });
  assert.equal(summary.apps.length, 3, 'menos de 30 s no se enseña');
  assert.equal(summary.kinds[0].label, 'Programando');
  assert.equal(dayCore.nightText(summary),
    'Hoy pasaste 5 h 05 min con el PC. Lo que más: VS Code 2 h 40 min, Chrome 1 h 50 min y Discord 35 min. Sobre todo programando (2 h 40 min).');
});

test('el resumen llega una vez, a partir de la hora elegida y si hubo uso', () => {
  const state = dayCore.newState();
  const evening = new Date(2026, 11, 12, 21, 5).getTime();
  const date = dayCore.localDate(evening);
  state.days[date] = { apps: { code: { label: 'Code', ms: 5 * 60_000, kind: 'code' } } };
  assert.equal(dayCore.shouldSummarize(state, evening, 21), false, 'menos de 10 min de uso');
  state.days[date].apps.code.ms = HOUR;
  assert.equal(dayCore.shouldSummarize(state, evening, 22), false, 'aún no es la hora');
  assert.equal(dayCore.shouldSummarize(state, evening, 0), false, 'apagado');
  assert.equal(dayCore.shouldSummarize(state, evening, 21), true);
  state.lastSummary = date;
  assert.equal(dayCore.shouldSummarize(state, evening, 21), false, 'una vez al día');
});

test('dia.json guarda 14 días y se revisa al leerlo', () => {
  const now = new Date(2026, 11, 12, 12).getTime();
  const old = dayCore.localDate(now - 20 * 24 * HOUR);
  const recent = dayCore.localDate(now - 3 * 24 * HOUR);
  const state = dayCore.cleanStored({
    lastSummary: 'ayer',
    days: {
      [old]: { apps: { code: { label: 'Code', ms: HOUR } } },
      [recent]: { apps: { 'Code.EXE': { label: 'Code\u0007', ms: HOUR, kind: 'code' }, bad: { ms: -5 }, raro: { ms: 1e12, kind: 'hack' } } },
      'no-es-fecha': { apps: {} },
    },
  }, now);
  assert.deepEqual(Object.keys(state.days), [recent]);
  assert.deepEqual(state.days[recent].apps.code, { label: 'Code', ms: HOUR, kind: 'code' });
  assert.equal(state.days[recent].apps.raro.ms, 24 * HOUR);
  assert.equal(state.days[recent].apps.raro.kind, '');
  assert.equal(state.lastSummary, '');
  const week = dayCore.week(state, now);
  assert.equal(week.length, 7);
  assert.equal(week[3].ms, HOUR + 24 * HOUR);
  assert.equal(week[6].date, dayCore.localDate(now));
});

test('historial del día con dependencias falsas: cuenta, avisa de noche y se borra', () => {
  let now = new Date(2026, 11, 12, 20, 50).getTime();
  let fg = null;
  let tickFn = null;
  let removed = 0;
  const notices = [];
  const settings = { dayHistory: true, daySummaryHour: 21 };
  const written = [];
  day.configureForTests({
    now: () => now,
    settings: () => settings,
    premium: () => true,
    idleSeconds: () => 0,
    locked: () => false,
    isGame: () => false,
    onForeground: fn => { fg = fn; },
    read: () => null,
    write: data => written.push(data),
    remove: () => { removed++; },
    addNotice: notice => notices.push(notice),
    send: () => {},
    setInterval: fn => { tickFn = fn; return { unref() {} }; },
    clearInterval: () => {},
  });
  day.startDay();
  fg({ rawName: 'Code.exe', appName: 'Visual Studio Code', title: 'no se guarda' });
  for (let i = 0; i < 40; i++) { now += 30_000; tickFn(); }
  const view = day.describe();
  assert.equal(view.totalText, '20 min');
  assert.equal(view.apps[0].label, 'Visual Studio Code');
  assert.equal(notices.length, 1, 'a las 21:00 llega el resumen');
  assert.equal(notices[0].title, 'Tu día');
  assert.ok(written.length >= 1, 'se guarda cada 5 min');
  assert.ok(!JSON.stringify(written).includes('no se guarda'), 'nunca el título de la ventana');
  settings.dayHistory = false;
  now += 30_000; tickFn();
  assert.equal(day.describe().totalText, '20 min', 'apagado no cuenta');
  day.clearHistory();
  assert.equal(removed, 1);
  assert.equal(day.describe().total, 0);
  day.stopDay();
});

// ---------------------------------------------------------------------------
// La isla, la Casa y los canales
// ---------------------------------------------------------------------------

test('la isla tiene las tres hojas, sin HTML en texto y con sus filas en Ctrl+K', () => {
  const html = read('renderer/index.html');
  for (const id of ['recall-panel', 'study-panel', 'day-panel', 'recall-query', 'study-note', 'day-week']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /<link rel="stylesheet" href="plus-tools\.css" \/>/);
  const panels = read('renderer/modules/plus-panels.js');
  assert.doesNotMatch(panels, /\.innerHTML\s*=|insertAdjacentHTML/);
  const tools = read('renderer/modules/premium-tools.js');
  for (const name of ['Buscar en tu memoria', 'Modo estudio', 'Tu día', 'Preguntar a tu memoria', 'Repasar tarjetas']) assert.ok(tools.includes(`'${name}'`), name);
  const css = read('renderer/plus-tools.css');
  assert.doesNotMatch(css, /infinite|animation:/, 'nada se mueve solo');
  assert.doesNotMatch(css, /#(?:af52de|bf5af2|5e5ce6|8e44ad)|purple|violet/i, 'sin morado');
});

test('la Casa tiene el historial y los canales están en la lista blanca', () => {
  const casa = read('renderer/casa-clawd.html');
  assert.match(casa, /data-key="dayHistory"/);
  assert.match(casa, /id="setting-daySummaryHour" data-key="daySummaryHour"/);
  assert.match(casa, /id="btn-plus-day-clear"/);
  const ipc = read('main/plus/ipc.js');
  const preload = read('preload.js');
  for (const channel of ['plus:recall', 'plus:recall-ask', 'plus:recall-cancel', 'plus:study-get', 'plus:study-make', 'plus:study-review',
    'plus:study-grade', 'plus:study-remove', 'plus:study-start', 'plus:day-get', 'plus:day-clear']) {
    assert.ok(ipc.includes(`'${channel}'`) && preload.includes(`'${channel}'`), channel);
  }
  assert.match(ipc, /'plus:day-clear', \(\) => require\('\.\/day'\)\.clearHistory\(\), \{ casa: true \}/);
  assert.doesNotMatch(ipc, /'plus:recall'[^\n]*casa: true/, 'la búsqueda es solo de la isla');
  const main = read('main.js');
  assert.match(main, /\['day', 'startDay'\], \['study', 'startStudyMode'\]/);
  assert.match(main, /\['day', 'stopDay'\]/);
});
