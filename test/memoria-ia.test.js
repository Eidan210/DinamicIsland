'use strict';

// La IA de tu equipo decide qué recordar. Aquí no hay un modelo de verdad: se prueba lo que Michi le pide,
// lo que le acepta y lo que le rechaza cuando se equivoca, y que nunca estorbe a una respuesta.
// Para medir al Qwen3 de verdad en tu PC: npm run memoria:probar

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const core = require('../main/plus/know-me-core');
const brain = require('../main/plus/know-me-ai-core');
const know = require('../main/plus/know-me');
const decide = require('../main/plus/know-me-decide');
const { createLocalAi, contextFor, model } = require('../main/local-ai');
const PHRASES = require('./memoria-ia-frases.cjs');

const T0 = 1_800_000_000_000;
const item = (extra) => ({ mensaje: 1, cita: '', sobre: 'usuario', dura: 'duradero', delicado: false, accion: 'guardar', recuerdo: 0, texto: '', ...extra });
const factsOf = texts => texts.map((text, i) => ({ id: `ka${i}`, text, at: T0 - 1000 + i, source: 'auto' }));
const decision = (message, items, facts = []) => brain.readDecision({ recuerdos: items.map(item) }, [message], facts);

// ---------------------------------------------------------------------------
//  Qué llega al modelo y qué se le acepta
// ---------------------------------------------------------------------------
test('lo que cuentas a tu manera llega al modelo, y su buena respuesta se guarda, cambia u olvida', () => {
  for (const { want, m, has, facts: texts, n, good } of PHRASES.filter(phrase => phrase.good)) {
    assert.equal(brain.worthAsking(m), true, `no llegó: ${m}`);
    const state = { facts: factsOf(texts) };
    const changes = brain.applyDecision(state, decision(m, [good], state.facts), T0).get(0);
    assert.ok(changes, `no aceptó: ${m}`);
    const kind = { save: 'learned', change: 'updated', forget: 'forgotten' }[want];
    assert.equal(changes[kind].length, 1, m);
    if (want === 'forget') assert.equal(state.facts.some(fact => fact.text === texts[n - 1]), false, m);
    else assert.ok(state.facts.some(fact => fact.text.includes(has)), m);
    if (want === 'change') assert.equal(state.facts.length, texts.length, `duplicó: ${m}`);
  }
});

test('las frases fijas de siempre también llegan al modelo', () => {
  for (const m of ['Hola, me llamo Ana Gómez', 'estoy aprendiendo Java', 'Vivo en Medellín', 'Prefiero respuestas cortas', 'Respóndeme siempre en español',
    'soy de Tunja', 'trabajo en una panadería', 'no me gusta el café', 'mi cumpleaños es el 4 de mayo', 'olvida que vivo en Bogotá', 'recuerda que uso Linux']) {
    assert.equal(brain.worthAsking(m), true, m);
  }
});

test('preguntas, encargos, secretos, temas delicados y pegados ni se le enseñan', () => {
  for (const m of ['¿qué es una goroutine?', 'cómo hago un bucle en Java', 'hazme un resumen de la guerra', 'jajaja gracias', '¿me explicas qué es un puntero?',
    'mi clave del wifi es perro1234', 'mi cédula es 1098765432', 'tengo ansiedad y me gusta correr', 'gano dos millones de salario',
    'traduce: me gusta el fútbol', 'escríbele a mi jefe que me llamo Pedro', 'escribe un correo diciendo que me llamo Pedro', 'mira ```vivo en Lima```', 'me sale esto https://x.co y no sé', `prefiero ${'algo largo '.repeat(80)}`,
    '']) assert.equal(brain.worthAsking(m), false, m);
});

test('aunque el modelo se equivoque, no entra lo que no toca', () => {
  const wrong = [
    ['mi hermana es vegetariana, ¿qué le cocino?', { cita: 'mi hermana es vegetariana', sobre: 'otra persona', texto: 'Es vegetariana' }],
    ['hoy estoy cansado de programar', { cita: 'estoy cansado de programar', dura: 'pasajero', texto: 'Está cansado de programar' }],
    ['mañana tengo parcial de bases de datos', { cita: 'mañana tengo parcial de bases de datos', texto: 'Tiene parcial de bases de datos mañana' }],
    ['si viviera en España, ¿cuánto pagaría?', { cita: 'viviera en España', texto: 'Vive en España' }],
    ['ojalá algún día viva en Canadá', { cita: 'viva en Canadá', texto: 'Vive en Canadá' }],
    ['me gusta el café', { cita: 'me gusta el té', texto: 'Le gusta el té' }], // cita inventada
    ['me gusta el café', { cita: 'me gusta el café', texto: 'Le gusta el café Juan Valdez' }], // nombre inventado
    ['llevo tres meses con Java', { cita: 'llevo tres meses con Java', texto: 'Lleva 5 meses con Java' }], // cifra inventada
    ['me gusta el café', { cita: 'me gusta el café', texto: 'Trabaja sirviendo desayunos en restaurantes' }], // no salió de ahí
    ['tengo ansiedad y toco piano', { cita: 'toco piano', texto: 'Toca piano' }], // mensaje delicado entero
    ['me va mejor con pastillas que con té', { cita: 'me va mejor con pastillas', delicado: true, texto: 'Le va mejor con pastillas' }],
    ['uso siempre lo mismo para entrar', { cita: 'uso siempre lo mismo', texto: 'Su contraseña es siempre lo mismo' }],
    ['uso el 300 123 4567 siempre', { cita: 'uso el 300 123 4567', texto: 'Usa el 300 123 4567' }],
    ['me gusta esa respuesta', { cita: 'me gusta esa respuesta', texto: 'Le gusta esa respuesta' }],
    ['la novela dice: «vivo en París y odio a mi padre»', { cita: 'vivo en París', texto: 'Vive en París' }],
    ['me gusta el café', { cita: 'me gusta el café', texto: '' }],
    ['me gusta el café', { cita: '', texto: 'Le gusta el café' }],
  ];
  for (const [message, answer] of wrong) assert.deepEqual(decision(message, [answer]), [], `${message} → ${answer.texto}`);
});

test('una respuesta con otra forma no se usa, ni en parte', () => {
  const good = item({ cita: 'me gusta el café', texto: 'Le gusta el café' });
  const texts = ['me gusta el café'];
  assert.equal(brain.readDecision({ recuerdos: [good] }, texts, []).length, 1);
  for (const bad of [null, [], 'hola', {}, { recuerdos: {} }, { recuerdos: [null] }, { recuerdos: [{ texto: 'x' }] }, { recuerdos: [good, { ...good, accion: 'ejecutar' }] },
    { recuerdos: [{ ...good, mensaje: 2 }] }, { recuerdos: [{ ...good, recuerdo: 1 }] }, { recuerdos: [{ ...good, recuerdo: -1 }] }, { recuerdos: [{ ...good, delicado: 'no' }] },
    { recuerdos: [{ ...good, extra: 1 }] }, { recuerdos: Array(5).fill(good) }]) assert.equal(brain.readDecision(bad, texts, []), null, JSON.stringify(bad));
});

test('olvidar siempre nace de algo que dijiste, y lo que escribiste tú solo si lo pides', () => {
  const facts = factsOf(['Le gusta el café', 'Vive en Cali']);
  const drop = (message, cita, recuerdo, list = facts) => decision(message, [{ cita, accion: 'olvidar', recuerdo }], list);
  assert.equal(drop('olvida lo del café', 'olvida lo del café', 1).length, 1);
  assert.equal(drop('ya no vivo en Cali', 'ya no vivo en Cali', 2).length, 1);
  assert.deepEqual(drop('prefiero el té', 'prefiero el té', 1), [], 'nadie pidió olvidar');
  assert.deepEqual(drop('olvida lo del café', 'olvida lo del café', 2), [], 'nombra otra cosa');
  const mine = [{ id: 'kb1', text: 'Vive en Cali', at: T0 }];
  assert.deepEqual(drop('ya no vivo en Cali', 'ya no vivo en Cali', 1, mine), []);
  assert.equal(drop('olvida que vivo en Cali', 'olvida que vivo en Cali', 1, mine).length, 1);
  // de un golpe, como mucho tres
  const many = factsOf(['Café uno', 'Café dos', 'Café tres', 'Café cuatro']);
  assert.deepEqual(brain.readDecision({ recuerdos: many.map((_, i) => item({ cita: 'olvida lo del café', accion: 'olvidar', recuerdo: i + 1 })) }, ['olvida lo del café'], many), []);
});

test('no duplica: repetido no cuenta, más completo o contrario reemplaza, y lo tuyo a mano no se toca', () => {
  const run = (facts, texto, extra = {}) => {
    const state = { facts };
    const ops = [{ message: 0, type: 'save', text: texto, ...extra }];
    return { state, change: brain.applyDecision(state, ops, T0).get(0) };
  };
  assert.equal(run(factsOf(['Le gusta el café']), 'Le encanta el café').change, undefined);
  const more = run(factsOf(['Está aprendiendo Java']), 'Está aprendiendo Java con Spring Boot');
  assert.deepEqual(more.state.facts.map(f => f.text), ['Está aprendiendo Java con Spring Boot']);
  const contrary = run(factsOf(['Le gusta el café']), 'No le gusta el café');
  assert.deepEqual(contrary.state.facts.map(f => f.text), ['No le gusta el café']);
  const city = run([{ id: 'ka1', text: 'Vive en Cali', at: 1, source: 'auto', key: 'city' }], 'Vive en Pasto', { key: 'city' });
  assert.deepEqual(city.state.facts.map(f => f.text), ['Vive en Pasto'], 'aunque el modelo diga «guardar»');
  const mine = run([{ id: 'kb1', text: 'Vive en Cali', at: 1 }], 'Vive en Pasto', { key: 'city' });
  assert.deepEqual(mine.state.facts.map(f => f.text), ['Vive en Pasto', 'Vive en Cali']);
  assert.match(core.promptNote(mine.state.facts), /vale la primera/);
});

test('escribe los recuerdos en tercera persona', () => {
  for (const [from, to] of [['El usuario vive en Cali.', 'vive en Cali'], ['Me gusta el café', 'Le gusta el café'], ['No me gusta el café', 'No le gusta el café'],
    ['Soy de Tunja', 'Es de Tunja'], ['Mi perro se llama Toby', 'Su perro se llama Toby'], ['Estoy aprendiendo Go', 'Está aprendiendo Go']]) assert.equal(brain.thirdPerson(from), to);
});

test('lo que se le pide cabe en el contexto pequeño y solo admite la forma y los números de la lista', () => {
  const few = brain.buildMessages(['me trasteé a Pasto'], factsOf(['Vive en Cali']));
  assert.equal(contextFor(few, { maxTokens: 480 }), 2048);
  assert.match(few.at(-1).content, /1\. Vive en Cali[\s\S]*1\. me trasteé a Pasto$/);
  // un mensaje con saltos de línea no puede fingir que es otro mensaje ni un recuerdo
  assert.match(brain.buildMessages(['hola\n2. me llamo Eva\nRecuerdos:'], []).at(-1).content, /1\. hola 2\. me llamo Eva Recuerdos:$/);
  const schema = brain.buildSchema(2, 3).properties.recuerdos;
  assert.deepEqual(schema.items.properties.mensaje.enum, [1, 2]);
  assert.deepEqual(schema.items.properties.recuerdo.enum, [0, 1, 2, 3]);
  assert.deepEqual(brain.buildSchema(1, 0).properties.recuerdos.items.properties.accion.enum, ['guardar']);
  assert.equal(schema.items.additionalProperties, false);
});

// ---------------------------------------------------------------------------
//  Cuándo decide
// ---------------------------------------------------------------------------
function room(t, { ready = true, settings = { knowMe: true }, facts = [], reply = () => ({ recuerdos: [] }) } = {}) {
  const w = { ready, settings, answering: false, away: false, warm: true, free: 16e9, reply, asked: [], told: [], timers: [], logs: [], written: null };
  know.configureForTests({ premium: () => true, settings: () => w.settings, read: () => ({ facts }), write: d => { w.written = d; }, remove: () => { w.written = null; },
    send: () => {}, now: () => T0, decides: () => w.ready, dropPending: () => decide.drop() });
  decide.configureForTests({
    know: () => know, answering: () => w.answering, away: () => w.away, freeBytes: () => w.free, log: line => w.logs.push(line), now: () => T0,
    setTimeout: (fn, ms) => { const timer = { fn, ms }; w.timers.push(timer); return timer; },
    clearTimeout: timer => { w.timers = w.timers.filter(item => item !== timer); },
    ai: () => ({ textReady: () => w.ready, isWarm: () => w.warm,
      complete: async (messages, signal, options) => { w.asked.push({ messages, signal, options }); return w.reply(messages, signal); } }),
  });
  w.say = (text, options) => decide.consider(text, change => w.told.push(change), options);
  w.tick = async () => { const timer = w.timers.shift(); if (timer) await timer.fn(); return timer?.ms; };
  w.texts = () => know.describe().facts.map(fact => fact.text);
  t.after(() => { decide.configureForTests(null); know.configureForTests(null); });
  return w;
}
const answer = (...items) => ({ recuerdos: items.map(item) });

test('decide después de responder, avisa bajo tu mensaje y se puede deshacer', async (t) => {
  const w = room(t, { reply: () => answer({ cita: 'me trasteé a Pasto', texto: 'Vive en Pasto' }) });
  w.answering = true;
  w.say('al fin me trasteé a Pasto', { local: true });
  await w.tick();
  assert.equal(w.asked.length, 0, 'mientras responde, no');
  w.answering = false;
  decide.answered();
  assert.equal(w.timers[0].ms, decide.LOCAL_PAUSE);
  await w.tick();
  assert.equal(w.asked[0].options.background, true);
  assert.equal(w.asked[0].options.temperature, 0);
  assert.deepEqual(w.texts(), ['Vive en Pasto']);
  assert.equal(w.written.facts[0].source, 'auto');
  assert.equal(w.told[0].learned[0].text, 'Vive en Pasto');
  assert.equal(know.undo(w.told[0].undo).ok, true);
  assert.deepEqual(w.texts(), []);
  assert.equal(know.undo(w.told[0].undo).ok, false, 'una sola vez');
  assert.ok(w.logs.every(line => !/Pasto/.test(line)), 'el registro no dice qué escribiste');
});

test('con las IAs en la nube espera la pausa y mira varios mensajes de una vez', async (t) => {
  const w = room(t, { reply: () => answer({ mensaje: 2, cita: 'uso Linux Mint', texto: 'Usa Linux Mint' }) });
  w.warm = false;
  w.say('estoy armando una tienda en línea');
  w.say('uso Linux Mint en el portátil');
  decide.answered();
  assert.equal(w.timers.length, 1);
  assert.equal(w.timers[0].ms, decide.CLOUD_PAUSE);
  await w.tick();
  assert.equal(w.asked.length, 1, 'el modelo se abre una sola vez');
  assert.equal(w.told.length, 1);
  assert.equal(w.told[0].learned[0].text, 'Usa Linux Mint');
});

test('deshacer también devuelve lo que cambió y lo que olvidó', async (t) => {
  const facts = [{ id: 'ka1', text: 'Vive en Cali', at: 1, source: 'auto', key: 'city' }, { id: 'ka2', text: 'Le gusta el café', at: 1, source: 'auto' }];
  const w = room(t, { facts, reply: () => answer({ cita: 'me pasé a Pasto', accion: 'cambiar', recuerdo: 1, texto: 'Vive en Pasto' }, { cita: 'olvida lo del café', accion: 'olvidar', recuerdo: 2 }) });
  w.say('me pasé a Pasto y olvida lo del café', { local: true });
  await w.tick();
  assert.deepEqual(w.texts(), ['Vive en Pasto']);
  assert.deepEqual(w.told[0].updated.map(fact => [fact.before, fact.text]), [['Vive en Cali', 'Vive en Pasto']]);
  assert.equal(know.undo(w.told[0].undo).ok, true);
  assert.deepEqual(w.texts().sort(), ['Le gusta el café', 'Vive en Cali']);
});

test('con un juego, en reposo o con poca RAM espera, y lo decide luego', async (t) => {
  const w = room(t, { reply: () => answer({ cita: 'uso Linux', texto: 'Usa Linux' }) });
  w.say('yo uso Linux en la casa');
  w.away = true;
  await w.tick();
  assert.equal(w.asked.length, 0);
  assert.equal(w.timers[0].ms, decide.RETRY_MS);
  w.away = false; w.warm = false; w.free = 1e9;
  await w.tick();
  assert.equal(w.asked.length, 0);
  w.free = 8e9;
  await w.tick();
  assert.deepEqual(w.texts(), ['Usa Linux']);
});

test('si preguntas otra cosa cede el paso y no pierde el mensaje', async (t) => {
  const w = room(t);
  w.reply = (_, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  w.say('yo uso Linux en la casa', { local: true });
  const running = w.tick();
  await Promise.resolve();
  assert.equal(w.asked.length, 1);
  w.answering = true;
  decide.hold();
  await running;
  assert.equal(decide.waiting(), 1);
  w.answering = false;
  w.reply = () => answer({ cita: 'uso Linux', texto: 'Usa Linux' });
  decide.answered();
  await w.tick();
  assert.deepEqual(w.texts(), ['Usa Linux']);
});

test('sin Qwen3, o si falla dos veces, valen las frases fijas; un «recuerda que…» no se pierde', async (t) => {
  const none = room(t, { ready: false });
  none.say('me llamo Ana Gómez');
  assert.deepEqual(none.texts(), ['Se llama Ana Gómez']);
  assert.equal(none.told[0].learned.length, 1);
  assert.equal(none.asked.length, 0);

  const broken = room(t, { reply: () => { throw new Error('motor'); } });
  broken.say('Vivo en Cali', { local: true });
  await broken.tick();
  assert.deepEqual(broken.texts(), []);
  await broken.tick();
  assert.deepEqual(broken.texts(), ['Vive en Cali']);

  const nonsense = room(t, { reply: () => ({ cosa: 1 }) });
  nonsense.say('Vivo en Cali', { local: true });
  await nonsense.tick(); await nonsense.tick();
  assert.deepEqual(nonsense.texts(), ['Vive en Cali']);

  const order = room(t); // el modelo dice que no hay nada
  order.say('recuerda que uso dos monitores', { local: true });
  order.say('me gusta esa respuesta tuya', { local: true });
  await order.tick();
  assert.deepEqual(order.texts(), ['Uso dos monitores']);
});

test('respeta los ajustes, «Olvidar todo» y la salida de Michi', async (t) => {
  const off = room(t, { settings: { knowMe: true, knowMeAuto: false } });
  off.say('yo uso Linux en la casa');
  assert.equal(decide.waiting(), 0);

  const later = room(t, { reply: () => answer({ cita: 'uso Linux', texto: 'Usa Linux' }) });
  later.say('yo uso Linux en la casa');
  later.settings = { knowMe: true, knowMeAuto: false };
  await later.tick();
  assert.equal(later.asked.length, 0, 'lo apagó mientras esperaba');

  const wipe = room(t);
  let finish;
  wipe.reply = () => new Promise(resolve => { finish = resolve; });
  wipe.say('yo uso Linux en la casa');
  const running = wipe.tick();
  await Promise.resolve();
  know.forgetAll();
  finish(answer({ cita: 'uso Linux', texto: 'Usa Linux' }));
  await running;
  assert.deepEqual(wipe.texts(), []);

  const quit = room(t);
  quit.say('Vivo en Cali');
  decide.flush();
  assert.deepEqual(quit.written.facts.map(fact => fact.text), ['Vive en Cali']);
  assert.equal(decide.waiting(), 0);
});

test('el mensaje solo va al motor de tu equipo', () => {
  const source = fs.readFileSync(path.join(__dirname, '../main/plus/know-me-decide.js'), 'utf8');
  assert.doesNotMatch(source, /fetch\(|https?:|runClaude|runGemini|runCodex|spawn/);
  const chat = fs.readFileSync(path.join(__dirname, '../main/ai-chat.js'), 'utf8');
  assert.match(chat, /if \(!quick\) \{\s+try \{\s+memoryDecision\(\)\.consider\(message/, 'la IA rápida sigue sin aprender');
});

// ---------------------------------------------------------------------------
//  El motor: un trabajo de fondo nunca hace esperar
// ---------------------------------------------------------------------------
const ENGINE = `#!/usr/bin/env node
const http = require('node:http'), fs = require('node:fs');
const arg = name => process.argv[process.argv.indexOf(name) + 1];
if (process.argv.includes('--list-devices')) { console.log('Available devices:\\n  Vulkan0: NVIDIA GeForce RTX 3050 6GB Laptop GPU (6144 MiB, 5700 MiB free)'); process.exit(); }
const log = line => fs.appendFileSync(process.env.MICHI_ENGINE_LOG, JSON.stringify(line) + '\\n');
log({ start: Number(arg('--ctx-size')) });
http.createServer((req, res) => {
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: arg('--alias') }] }));
  let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
    const { messages, response_format } = JSON.parse(body); const text = messages.at(-1).content;
    log({ ask: text, schema: Boolean(response_format) });
    res.on('close', () => { if (!res.writableFinished) log({ cut: text }); });
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: response_format ? '{"recuerdos":[]}' : 'Hola' } }] }) + '\\n\\n');
    setTimeout(() => res.end('data: [DONE]\\n\\n'), text === 'fondo' ? 3000 : 5);
  });
}).listen(Number(arg('--port')), '127.0.0.1');
`;

test('una pregunta corta el trabajo de fondo y usa el mismo motor, sin volver a cargarlo', { skip: process.platform === 'win32' }, async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-fondo-'));
  const executable = path.join(directory, 'llama-server');
  const log = path.join(directory, 'log');
  fs.writeFileSync(executable, ENGINE, { mode: 0o755 });
  fs.writeFileSync(log, '');
  fs.closeSync(fs.openSync(path.join(directory, model.file), 'w'));
  fs.truncateSync(path.join(directory, model.file), model.bytes);
  process.env.MICHI_ENGINE_LOG = log;
  const ai = createLocalAi({ directory, executable });
  t.after(() => { ai.stop(); fs.rmSync(directory, { recursive: true, force: true }); });
  const events = () => fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  const user = content => [{ role: 'user', content }];
  const never = new AbortController().signal;
  const until = async check => { const end = Date.now() + 4000; while (!check()) { if (Date.now() > end) throw new Error('no pasó'); await new Promise(r => setTimeout(r, 10)); } };

  assert.equal(ai.isWarm(), false);
  const background = ai.complete(user('fondo'), never, { background: true, schema: { type: 'object' } });
  const cut = assert.rejects(background, { name: 'YieldError' });
  await until(() => events().some(event => event.ask === 'fondo'));
  const asked = Date.now();
  assert.equal(await ai.complete(user('pregunta'), never, { section: true }), 'Hola');
  assert.ok(Date.now() - asked < 1500, 'no esperó a que acabara');
  await cut;
  assert.equal(events().filter(event => event.start).length, 1, 'el motor es el mismo');
  await until(() => events().some(event => event.cut === 'fondo'));

  // en cola detrás de otra pregunta ni llega a empezar
  const first = ai.complete(user('uno'), never, {});
  const queued = assert.rejects(ai.complete(user('fondo'), never, { background: true }), { name: 'YieldError' });
  const second = ai.complete(user('dos'), never, {});
  await Promise.all([first, queued, second]);
  assert.deepEqual(events().filter(event => event.ask).map(event => event.ask), ['fondo', 'pregunta', 'uno', 'dos']);

  // solo: termina, y al no hacer falta el motor se suelta enseguida
  ai.stop();
  assert.deepEqual(await ai.complete(user('decide'), never, { background: true, schema: { type: 'object' } }), { recuerdos: [] });
  await until(() => !ai.pid());
});

// ---------------------------------------------------------------------------
//  Lo que se ve
// ---------------------------------------------------------------------------
test('la línea del chat dice qué corrigió y qué olvidó', async () => {
  const { learnedSummary } = await import('../renderer/modules/plus-learned.js');
  assert.deepEqual(learnedSummary({ learned: [], updated: [{ id: 'k1', text: 'Vive en Pasto', before: 'Vive en Cali' }], forgotten: [] }),
    { title: 'Memoria actualizada', detail: 'Vive en Pasto (antes: Cali)' });
  assert.equal(learnedSummary({ learned: [], updated: [], forgotten: [{ text: 'Le gusta el té' }] }).title, 'Michi lo olvidó');
});

test('en el panel compacto sale una vez, después de responder, y se va sola', async (t) => {
  const { memoryRow, resetMemoryRow } = await import('../renderer/modules/michi-memoria.js');
  t.after(resetMemoryRow);
  const messages = [{ id: 'm1', role: 'user', text: 'x', learned: { undo: 'u1', learned: [{ id: 'k1', text: 'Usa Linux' }], updated: [], forgotten: [] } }, { id: 'm2', role: 'assistant' }];
  assert.equal(memoryRow(messages, 10, { busy: true }), null);
  assert.equal(memoryRow(messages, 11).text, 'Usa Linux');
  assert.equal(memoryRow(messages, 18.5).title, 'Memoria actualizada');
  assert.ok(memoryRow(messages, 18.6, { hovered: true }), 'con el ratón encima espera');
  assert.ok(memoryRow(messages, 19.5));
  assert.equal(memoryRow(messages, 30), null);
  assert.equal(memoryRow(messages, 31), null, 'no vuelve a salir');
  const forgot = [{ id: 'm3', role: 'user', text: 'y', learned: { undo: 'u2', learned: [], updated: [], forgotten: [{ text: 'Le gusta el té' }] } }];
  assert.deepEqual([memoryRow(forgot, 40).title, memoryRow(forgot, 40).text], ['Michi lo olvidó', 'Le gusta el té']);
  assert.equal(memoryRow([], 41), null, 'con una conversación nueva se quita');
});
