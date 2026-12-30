'use strict';

// Audífonos, la conversación de la IA y las sesiones, dibujadas en el panel (sin las páginas de antes).
const test = require('node:test');
const assert = require('node:assert/strict');
const { M, read, pageModule, fakeCtx } = require('./isla-ayuda');
const logic = require('../main/ai-logic.js');

globalThis.window ||= { MichiIsla: M };
const loaded = window.MichiIsla;
test.before(() => { window.MichiIsla = M; });
test.after(() => { window.MichiIsla = loaded; });

const pull = (s, to) => { s.x = to; s.v = 0; };
const md = pageModule('renderer/modules/chat-markdown.js', {}, ['INLINE', 'FENCE', 'HEADING', 'LIST_ITEM', 'QUOTE', 'tableCells', 'tableHeaders']);
const NAMES = ['ICONS', 'clamp', 'easeOut', 'lerp', 'over', 'down', 'pill', 'pressed', 'rgbs', 'round', 'shimmer', 'smooth', 'spin', 'stateDot', 'widthOf'];
const makePieces = () => { window.MichiIsla = M; return pageModule('renderer/modules/michi-piezas.js', {}, NAMES); };
const pieces = makePieces();

// ---------- El texto de las respuestas ----------
const T = pageModule('renderer/modules/michi-texto.js', md, ['layout', 'inline', 'textBetween', 'heightAt', 'charAt']);
const long = 'Un **índice** ayuda a `buscar` rápido.\n\n```sql\nCREATE INDEX a\nON b (c);\n```\n\n- uno\n- dos\n\n| Campo | Tipo |\n|---|---|\n| id | INT |\n\n> Ojo con los INSERT';

test('la respuesta conserva los espacios alrededor de la negrita y el código', () => {
  assert.deepEqual(T.inline('un **hola** `x` y').map((r) => r.s).join(''), 'un hola x y');
  const { ctx } = fakeCtx(), doc = T.layout(ctx, long, 560);
  const all = T.textBetween(doc, 0, 1e6);
  assert.match(all, /Un índice ayuda a buscar rápido\./);
  assert.match(all, /CREATE INDEX a\nON b \(c\);/, 'el código, renglón por renglón');
  assert.match(all, /Campo\tTipo/, 'las tablas se copian por columnas');
  assert.ok(!/\*\*|```|\|/.test(all), 'sin signos de Markdown');
});

test('nada de la respuesta se pisa ni se sale, y crece mientras se escribe', () => {
  const { ctx } = fakeCtx();
  const doc = T.layout(ctx, `${long}\n\n${'palabra '.repeat(80)}`, 560);
  doc.items.forEach((it, i) => {
    const next = doc.items[i + 1];
    if (next && next.table === undefined) assert.ok(next.y >= it.y + it.h - 0.01, `renglón ${i}`);
    for (const r of it.runs || []) { ctx.font = r.font; assert.ok(it.x + r.x + ctx.measureText(r.s).width <= 561, r.s); }
  });
  let last = 0;
  for (let n = 0; n <= 400; n += 20) { const h = T.heightAt(doc, n); assert.ok(h >= last - 0.01); last = h; }
});

test('el código dentro de una frase no se pega a las palabras de al lado', () => {
  const { ctx } = fakeCtx(), [line] = T.layout(ctx, 'los `INSERT` y', 560).items;
  const at = line.runs.findIndex((r) => r.f === 'c'), code = line.runs[at], before = line.runs[at - 1], after = line.runs[at + 1];
  assert.ok(code.x - 3 >= before.x + before.w - 0.01 && after.x >= code.x + code.w + 3 - 0.01);
});

test('la vista corta de la IA enseña las palabras; el código queda para la conversación', () => {
  const panel = read('renderer/modules/michi-panel.js');
  const at = panel.indexOf('function cleanAnswer');
  const clean = new Function(`${panel.slice(at, panel.indexOf('\n}', at) + 2)}; return cleanAnswer;`)();
  assert.equal(clean('Va el ejemplo:\n\n```sql\nSELECT 1;\n```\n\n- con **uno**'), 'Va el ejemplo: con uno');
  assert.equal(clean('Va:\n```js\nconst a'), 'Va:', 'mientras el código se escribe tampoco');
  assert.equal(clean('```js\nconst a = 1;\n```'), 'const a = 1;', 'si solo hay código, el código');
  assert.equal(clean('| A | B |\n|---|---|\n| 1 | 2 |\n> cita'), 'A · B 1 · 2 cita');
});

// ---------- Audífonos ----------
const base = { connected: true, canControl: false, status: 'ready', output: '', battery: {} };
const { budsHelp } = pageModule('renderer/modules/michi-audifonos.js', { ...pieces, getAirPodsView: () => base, pull }, ['budsHelp']);

test('Audífonos dice qué falta y trae el botón que lo arregla', () => {
  const cases = [
    [{ connected: false }, 'lejos', ['refresh']],
    [{ needsSetup: true }, 'falta', ['refresh', 'setup']],
    [{ status: 'permission-denied' }, 'permiso', ['refresh', 'setup']],
    [{ status: 'stale' }, 'enlace', ['repair']],
    [{ status: 'connecting' }, 'enlazando', []],
    [{ otherOutput: true, output: 'Altavoces (Realtek)', canControl: true }, 'otro', ['use']],
    [{ failure: 'No respondió', canRepair: true }, 'fallo', ['repair']],
    [{ failure: 'No respondió' }, 'fallo', ['refresh']],
  ];
  for (const [state, id, keys] of cases) {
    const help = budsHelp({ ...base, ...state });
    assert.equal(help.id, id);
    assert.deepEqual(help.btns.map((b) => b[0]), keys, id);
    assert.ok(help.title && help.sub);
  }
  assert.equal(budsHelp({ ...base, canControl: true }), null, 'si todo va bien no hay tarjeta');
});

// ---------- Sesiones ----------
const question = (id, questions) => ({ id, sessionId: 'b', kind: 'question', questions });
const opts = (...labels) => labels.map((label) => ({ label, description: `${label}.` }));
const work = { id: 'a', source: 'claude', project: 'tienda', cwd: 'C:/tienda', status: 'working', task: 'Arregla el login', steps: { read: true, edit: true }, step: 'test', startedAt: Date.now() - 60000,
  diffs: [{ file: 'login.ts', path: 'src/login.ts', added: 1, removed: 1, lines: [{ kind: 'ctx', text: 'f {', n: 18 }, { kind: 'del', text: ' viejo', n: 19 }, { kind: 'add', text: ' nuevo', n: 19 }] }],
  events: [{ at: Date.now(), kind: 'read', verb: 'Leyó', target: 'src/login.ts', status: 'done' }] };

/** Las sesiones con su detalle, en un lienzo falso. */
function sessions(all, pending = [], first = all[0].id) {
  window.MichiIsla = M;
  const sentTo = [], state = { ai: { pending } }, fake = fakeCtx();
  window.notch = { ai: { decide: async (...args) => { sentTo.push(args); return true; } } };
  globalThis.document ||= { getElementById: () => null, activeElement: null };
  const ai = { SESSION_GROUP: { working: 'working', waiting: 'waiting', done: 'finished', error: 'finished' }, STEPS: [], elapsedText: () => '1:00', shortModelName: (s) => s || '' };
  const S = pageModule('renderer/modules/michi-sesiones.js', { ...makePieces(), ...ai, state, pull, drawLineField() {}, askRepaint() {} }, ['openDetail', 'closeDetail', 'detailOpen', 'feedSessions', 'filtered', 'sessionsHits', 'sessionsKey', 'resetSessions']);
  let selId = first, t = 10, d;
  const hits = () => S.sessionsHits({ plan() { sentTo.push(['plan']); } });
  const frame = (seconds = 0.9) => { let words; for (let i = 0; i < 12; i++) words = step(seconds / 12); return words; };
  const step = (seconds) => {
    t += seconds;
    d = { hov: {}, prs: {}, still: false };
    const perm = pending.find((p) => p.kind === 'permission' && p.sessionId === selId);
    const detail = { path: 'C:/x', steps: [], empty: '', note: '', perm: perm ? { id: perm.id, rows: [{ t: 'npm test' }], scroll: 0, onMax() {}, cut: perm.cut === true } : null };
    const items = new Map(all.map((s) => [s.id, { ag: 'Claude', proj: s.project, st: 'trabaja', txt: '', time: '1 min' }]));
    S.feedSessions(d, t, seconds, { still: false, ctx: fake.ctx, ss: { detail, items }, all, list: S.filtered(all), selId, choose: (id) => { selId = id; }, pendingOf: (s) => state.ai.pending.find((p) => p.sessionId === s.id) });
    fake.texts.length = 0;
    d.s2.draw(fake.ctx, { x: 0, y: 0, w: 640, h: 456 }, t, d);
    return fake.texts.filter((w) => w.alpha > 0.3).map((w) => w.s);
  };
  const click = (key) => { const hit = hits().find((h) => h.key === key); assert.ok(hit, `se ve ${key}`); hit.fn(); };
  S.openDetail();
  return { S, state, frame, hits, click, sentTo, sel: () => selId };
}

test('el detalle de una sesión enseña los cambios con sus números de línea, y la actividad', () => {
  const v = sessions([work, { ...work, id: 'b', project: 'api' }]);
  let words = v.frame();
  for (const w of ['Arregla el login', 'Cambios', 'Actividad', 'login.ts', '18', '19']) assert.ok(words.includes(w), w);
  v.click('sd:tab:act');
  words = v.frame();
  assert.ok(words.includes('Leyó'));
  v.click('sd:less');
  assert.equal(v.S.detailOpen(), false, '«Ver menos» vuelve a la lista');
});

test('los filtros enseñan solo lo que dicen', () => {
  const v = sessions([work, { ...work, id: 'c', project: 'viejo', status: 'done' }]);
  v.frame();
  v.click('sd:filter:finished');
  v.frame();
  assert.deepEqual(v.S.filtered([work, { id: 'c', status: 'done' }]).map((s) => s.id), ['c']);
  v.S.closeDetail();
  assert.equal(v.S.filtered([work, { id: 'c', status: 'done' }]).length, 2, 'al cerrar, todas');
});

test('responder manda lo elegido y vuelve a la sesión que mirabas', async () => {
  const asks = { ...work, id: 'b', project: 'api', status: 'waiting' };
  const v = sessions([work, asks], [question('p1', [{ question: '¿Cómo pagino?', options: opts('Pageable', 'LIMIT') }])]);
  v.frame();
  v.click('sd:item:b');
  assert.ok(v.frame().includes('¿Cómo pagino?'));
  assert.ok(!v.hits().some((h) => h.key === 'sd:reply'), 'sin elegir no se puede responder');
  v.click('sd:opt:0');
  v.frame();
  v.click('sd:reply');
  await new Promise(setImmediate);
  assert.deepEqual(v.sentTo, [['p1', 'answer', { answers: { 0: 'Pageable', '¿Cómo pagino?': 'Pageable' } }]]);
  v.state.ai.pending = [];
  asks.status = 'working';
  assert.ok(v.frame().includes('Respuesta enviada'));
  v.frame(2);
  assert.equal(v.sel(), 'a');
});

test('varias preguntas van una por una y se mandan juntas; con varias opciones se pueden marcar varias', async () => {
  const v = sessions([{ ...work, id: 'b', status: 'waiting' }], [question('p2', [{ question: '¿Base?', options: opts('MySQL', 'Postgres') }, { question: '¿Extras?', multiSelect: true, options: opts('Docker', 'Swagger', 'Tests') }])]);
  v.frame(); v.click('sd:opt:1'); v.frame(); v.click('sd:reply');
  assert.equal(v.sentTo.length, 0);
  assert.ok(v.frame().includes('¿Extras?'));
  v.click('sd:opt:0'); v.click('sd:opt:2'); v.frame(); v.click('sd:reply');
  await new Promise(setImmediate);
  assert.deepEqual(v.sentTo[0][2].answers, { 0: 'Postgres', '¿Base?': 'Postgres', 1: 'Docker, Tests', '¿Extras?': 'Docker, Tests' });
});

test('un permiso se contesta con sus botones o con Y y N, y si no se ve entero no se puede permitir', async () => {
  const permission = { id: 'p3', sessionId: 'b', kind: 'permission', tool: 'Bash', command: 'npm test' };
  const v = sessions([{ ...work, id: 'b', status: 'waiting' }], [permission]);
  v.frame();
  const press = (key) => v.S.sessionsKey({ key });
  assert.equal(press('x'), false);
  assert.equal(press('n'), true);
  await new Promise(setImmediate);
  assert.equal(press('Y'), true);
  await new Promise(setImmediate);
  assert.deepEqual(v.sentTo.map((a) => a.slice(0, 2)), [['p3', 'deny'], ['p3', 'allow']]);
  permission.cut = true;
  v.frame();
  assert.equal(press('y'), false, 'cortado: se aprueba en la terminal');
});

test('los números de línea salen de lo que cuenta Claude Code; sin ellos, el cambio se ve igual', () => {
  const diff = () => logic.extractDiff('Edit', { file_path: 'src/a.ts', old_string: 'f {\n a\n b\n}', new_string: 'f {\n x\n}' }, '');
  const patch = [{ oldStart: 17, newStart: 17, lines: [' z', ' f {', '- a', '- b', '+ x', ' }'] }];
  assert.deepEqual(logic.numberLines(diff(), patch).lines.map((l) => l.n), [18, 19, 20, 19]);
  for (const bad of [undefined, null, 'x', [null], [{ lines: 'x' }]]) assert.deepEqual(logic.numberLines(diff(), bad), diff());
  assert.equal(logic.numberLines(null, patch), null);
});

// ---------- El panel ----------
test('«Ver detalles» y la conversación crecen en el panel, sin abrir la página de antes', () => {
  const panel = read('renderer/modules/michi-panel.js');
  assert.match(panel, /openDetail\(\)/);
  assert.match(panel, /openCharla\(\)/);
  assert.doesNotMatch(panel, /fullView === 'airpods'|fullView = 'airpods'/, 'Audífonos ya no tiene la página de antes');
  assert.match(read('renderer/vendor/michi-isla.js'), /d\.s2|d\.cv|d\.au/);
});
