'use strict';

// Que la IA de tu equipo no pierda tiempo: ni se cierra cuando estás preguntando, ni relee la charla entera.
// El motor es de mentira, pero reaprovecha lo leído con las mismas reglas que llama.cpp b12758 con un modelo como
// Qwen3.5 (server-context.cpp y server-slot-sched.cpp): no puede retroceder a mitad de un texto, solo volver a una
// copia de su estado, y deja copias al empezar tu última pregunta y 4 y 516 tokens antes del final.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLocalAi, model, plainModel, previousModel, timingLine, KEEP } = require('../main/local-ai');
const { localTurns, MAX_CHARS, STEP_CHARS } = require('../main/local-chat');
const speed = require('../scripts/medir-velocidad.cjs');

const ENGINE = `#!${process.execPath}
const http = require('node:http'), fs = require('node:fs');
const arg = name => process.argv[process.argv.indexOf(name) + 1];
if (process.argv.includes('--list-devices')) { console.log('Available devices:\\n  Vulkan0: NVIDIA GeForce RTX 3050 6GB Laptop GPU (6144 MiB, 5700 MiB free)'); process.exit(); }
const log = line => fs.appendFileSync(__dirname + '/log', JSON.stringify(line) + '\\n');
log({ start: Number(arg('--ctx-size')), args: process.argv.slice(2) });
const cut = text => text.match(/\\s?\\p{L}{1,5}|\\s?\\p{N}|[^\\p{L}\\p{N}]/gu) || [];
let held = [], copies = [];
function read(messages) {
  const tokens = []; let last = 0;
  for (const { role, content } of messages) {
    if (role === 'user') last = tokens.length;
    tokens.push('<s>', role, '\\n', ...cut(content), '<e>', '\\n');
  }
  tokens.push('<s>', 'assistant', '\\n', '<think>', '\\n\\n', '</think>', '\\n\\n');
  let same = 0; while (same < held.length && same < tokens.length && held[same] === tokens[same]) same++;
  let past = same === held.length && same < tokens.length ? same : Math.max(0, ...copies.filter(at => at <= same));
  copies = copies.filter(at => at <= past);
  for (const at of [last, tokens.length - 516, tokens.length - 4]) if (at > past && at < tokens.length) copies.push(at);
  copies = copies.sort((a, b) => a - b).slice(-4);
  held = tokens;
  return { prompt_n: tokens.length - past, cache_n: past };
}
http.createServer((req, res) => {
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: arg('--alias') }] }));
  let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => {
    const body = JSON.parse(raw), last = body.messages.at(-1).content;
    const timings = read(body.messages);
    log({ ask: last, stream: body.stream, max: body.max_tokens, ...timings });
    if (last.startsWith('lenta')) { const timer = setTimeout(() => res.end('data: [DONE]\\n\\n'), 5000); res.write(' '); return res.on('close', () => { clearTimeout(timer); log({ cut: last }); }); }
    const answer = body.max_tokens === 1 ? 'x' : 'Una clase es un molde para crear objetos con sus datos y sus acciones. '.repeat(12).trim();
    held = held.concat(cut(answer));
    if (!body.stream) return res.end(JSON.stringify({ choices: [{ message: { content: answer } }], timings }));
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: answer } }] }) + '\\n\\n');
    res.end('data: ' + JSON.stringify({ choices: [{ delta: {} }], timings: { ...timings, predicted_per_second: 37 } }) + '\\n\\ndata: [DONE]\\n\\n');
  });
}).listen(Number(arg('--port')), '127.0.0.1');
`;
const posix = { skip: process.platform === 'win32' && 'el motor de mentira es un script de Node con #!' };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async check => { const end = Date.now() + 4000; while (!check()) { if (Date.now() > end) throw new Error('no pasó'); await wait(10); } };
const user = content => ({ role: 'user', content });

function setup(t, pack = model, engine = ENGINE) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-velocidad-'));
  const executable = path.join(directory, 'llama-server');
  fs.writeFileSync(executable, engine, { mode: 0o755 });
  fs.writeFileSync(path.join(directory, 'log'), '');
  fs.closeSync(fs.openSync(path.join(directory, pack.file), 'w'));
  fs.truncateSync(path.join(directory, pack.file), pack.bytes); // archivo hueco: solo aparenta el tamaño
  const lines = [];
  const clock = { shift: 0 };
  const ai = createLocalAi({ directory, executable, log: line => lines.push(line), now: () => Date.now() + clock.shift });
  t.after(() => { ai.stop(); fs.rmSync(directory, { recursive: true, force: true }); });
  const events = () => fs.readFileSync(path.join(directory, 'log'), 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  return { ai, lines, clock, directory, executable, events, asks: () => events().filter(event => event.ask), starts: () => events().filter(event => event.start).map(event => event.start) };
}
const never = () => new AbortController().signal;

test('Preguntar o escribir mientras decide qué recordar no cierra el modelo', posix, async t => {
  const { ai, events, starts } = setup(t);
  ai.setSectionOpen(true);
  await ai.complete([user('hola')], never(), { section: true });
  const decision = new AbortController();
  const job = assert.rejects(ai.complete([user('lenta decisión')], AbortSignal.any([decision.signal, AbortSignal.timeout(20_000)]), { background: true }), { name: 'YieldError' });
  await until(() => events().some(event => event.ask?.startsWith('lenta')));
  const pid = ai.pid();
  decision.abort(); // lo que hace know-me-decide al ver que escribes
  assert.equal(ai.warm([user('hola'), { role: 'assistant', content: 'x' }, user('y')]), true);
  await job;
  await ai.complete([user('hola'), { role: 'assistant', content: 'x' }, user('y otra')], never(), { section: true });
  assert.equal(ai.pid(), pid);
  assert.equal(starts().length, 1, 'el modelo se abrió una sola vez');
  assert.ok(events().some(event => event.cut?.startsWith('lenta')), 'la decisión se cortó');
});

test('Si la decisión se queda colgada, el motor sí se cierra; y salir de Michi lo cierra siempre', posix, async t => {
  const { ai, events } = setup(t);
  ai.setSectionOpen(true);
  await ai.complete([user('hola')], never(), { section: true });
  await assert.rejects(ai.complete([user('lenta')], AbortSignal.timeout(200), { background: true }));
  assert.equal(ai.pid(), null);
  const job = assert.rejects(ai.complete([user('lenta otra')], never(), { background: true }));
  await until(() => events().some(event => event.ask === 'lenta otra'));
  ai.stop();
  await job;
  assert.equal(ai.pid(), null);
});

test('Mientras escribes lee la charla, y al enviar solo le queda la pregunta', posix, async t => {
  const { ai, asks, starts, lines } = setup(t);
  const history = [{ role: 'user', status: 'done', text: 'cuéntame qué es una clase' }, { role: 'assistant', provider: 'local', status: 'done', text: 'Es un molde. '.repeat(200) }];
  const messages = next => [{ role: 'system', content: 'Eres Michi.' }, ...localTurns(history, { next })];
  ai.setSectionOpen(true);
  assert.equal(ai.warm(messages('y')), true);
  await until(() => asks().length === 1);
  await wait(60);
  assert.deepEqual([asks()[0].stream, asks()[0].max], [false, 1]);
  assert.equal(ai.warm(messages('y un obj')), false, 'ya la leyó: no la repite con cada tecla');
  await ai.complete(messages('y un objeto?'), never(), { section: true });
  const [ahead, asked] = asks();
  assert.ok(ahead.prompt_n > 600, `${ahead.prompt_n}`);
  assert.ok(asked.prompt_n < 30, `al enviar leyó ${asked.prompt_n}`);
  assert.deepEqual(starts(), [8192]);
  assert.match(lines.at(-1), new RegExp(`\\(${asked.prompt_n} tokens, ${asked.cache_n} ya leídos\\)`));
  // otro encargo ocupa el sitio: al volver a escribir se lee otra vez
  await ai.complete([user('traduce esto')], never(), {});
  assert.equal(ai.warm(messages('y')), true);
});

test('Leer por adelantado no estorba: otro encargo lo corta sin cerrar el modelo, y cerrar la IA lo suelta', posix, async t => {
  const { ai, events, asks, starts } = setup(t);
  ai.setSectionOpen(true);
  assert.equal(ai.warm([user('charla'), { role: 'assistant', content: 'x' }, user('lenta de leer')]), true);
  await until(() => asks().length === 1);
  await ai.complete([user('traduce esto')], never(), {});
  assert.deepEqual([starts().length, events().some(event => event.cut === 'lenta de leer')], [1, true]);
  ai.warm([user('otra charla'), { role: 'assistant', content: 'x' }, user('lenta')]);
  await until(() => asks().length === 3);
  ai.setSectionOpen(false);
  await until(() => events().filter(event => event.cut).length === 2);
});

const INTEGRATED = ENGINE.replace(/NVIDIA GeForce.*? GPU/, 'Intel(R) UHD Graphics');

test('En la tarjeta Qwen3.5 se abre una sola vez, entero y sin dejar el archivo en la RAM', posix, async t => {
  const { ai, events, starts, lines } = setup(t);
  await ai.complete([user('dictado')], never(), {});
  ai.setSectionOpen(true);
  const long = [user('cuéntame algo del mar y de los barcos. '.repeat(240)), { role: 'assistant', content: 'x' }, user('sigue')];
  await ai.complete(long, never(), { section: true });
  assert.deepEqual(starts(), [8192], 'otra función lo abrió, y una charla larga no lo reabre');
  const { args } = events()[0];
  assert.equal(args[args.indexOf('--load-mode') + 1], 'none');
  assert.match(lines[0], /abierto en \d+,\d s.* · tarjeta gráfica, escritura rápida · contexto 8192/);
  assert.match(lines.at(-1), /motor ya abierto.*tarjeta gráfica, escritura rápida · contexto 8192/);
});

test('Sin tarjeta dedicada, como siempre: el chat abre con sitio para una charla solo con Qwen3.5', posix, async t => {
  const now = setup(t, model, INTEGRATED);
  now.ai.setSectionOpen(true);
  await now.ai.complete([user('hola')], never(), { section: true });
  assert.deepEqual(now.starts(), [4096]);
  assert.equal(now.events()[0].args.includes('--load-mode'), false);
  const old = setup(t, previousModel);
  old.ai.setSectionOpen(true);
  await old.ai.complete([user('hola')], never(), { section: true });
  assert.deepEqual(old.starts(), [2048], 'en Qwen3 el sitio de más sí cuesta');
  const other = setup(t, model, INTEGRATED);
  await other.ai.complete([user('dictado')], never(), {});
  assert.deepEqual(other.starts(), [2048]);
  other.ai.setSectionOpen(true);
  await other.ai.complete([user('hola')], never(), { section: true });
  assert.deepEqual(other.starts(), [2048], 'si ya cabe, no se reabre');
  assert.equal(KEEP.open, 10_000, 'la RAM se suelta igual de pronto que antes');
});

test('Antes de abrir otro motor espera a que el anterior devuelva la tarjeta', posix, async t => {
  // El de mentira tarda 300 ms en morir y, mientras, tiene la tarjeta ocupada: otro con la escritura rápida no cabría.
  const greedy = ENGINE.replace("log({ start:", "const busy = __dirname + '/ocupada';\nif (process.argv.includes('--spec-type') && fs.existsSync(busy)) process.exit(1);\n"
    + "fs.writeFileSync(busy, ''); process.on('SIGTERM', () => setTimeout(() => { fs.rmSync(busy, { force: true }); process.exit(); }, 300));\nlog({ start:");
  const { ai, events, lines } = setup(t, model, greedy);
  await ai.complete([user('hola')], never(), {});
  ai.stop();
  await ai.complete([user('otra')], never(), {});
  assert.deepEqual(events().filter(event => event.start).map(event => event.args.includes('--spec-type')), [true, true]);
  assert.match(lines.at(-2), /en cerrar el anterior/);
  await wait(50);
});

test('Si la escritura rápida no cupo una vez, se prueba otra más tarde; a la segunda ya no', posix, async t => {
  const full = ENGINE.replace("log({ start:", "if (process.argv.includes('--spec-type') && fs.existsSync(__dirname + '/llena')) { log({ full: true }); process.exit(1); }\nlog({ start:");
  const { ai, directory, events, clock, lines } = setup(t, model, full);
  const mark = path.join(directory, 'llena');
  const ask = async () => { ai.stop(); await ai.complete([user('hola')], never(), {}); return [events().filter(event => event.full).length, events().filter(event => event.start).at(-1).args.includes('--spec-type')]; };
  fs.writeFileSync(mark, '');
  assert.deepEqual(await ask(), [1, false]);
  assert.ok(lines.some(line => line.includes('abrió sin la escritura rápida')));
  assert.deepEqual(await ask(), [1, false], 'enseguida no se vuelve a probar');
  clock.shift += 11 * 60_000;
  fs.rmSync(mark);
  assert.deepEqual(await ask(), [1, true], 'ya había sitio');
  fs.writeFileSync(mark, '');
  assert.deepEqual(await ask(), [2, false]);
  clock.shift += 60 * 60_000;
  assert.deepEqual(await ask(), [2, false], 'dos veces sin sitio: hasta cerrar Michi no se insiste');
});

test('La charla va turno por turno y cada pregunta solo añade al final', () => {
  const labels = { claude: 'Claude' };
  const history = [
    { role: 'user', status: 'done', text: 'uno' }, { role: 'assistant', provider: 'local', status: 'done', text: 'r1' },
    { role: 'user', status: 'done', text: 'dos' }, { role: 'assistant', provider: 'claude', status: 'done', text: 'r2' },
    { role: 'user', status: 'done', text: 'tres' }, { role: 'assistant', provider: 'local', status: 'error', text: 'a medias' },
    { role: 'user', status: 'done', text: 'rápida', quick: true }, { role: 'user', status: 'done', text: 'cuatro' },
  ];
  assert.deepEqual(localTurns(history, { labels }), [user('uno'), { role: 'assistant', content: 'r1' },
    user('dos\n\n(Claude respondió: r2)\n\ntres\n\ncuatro')]);
  assert.deepEqual(localTurns([], { next: 'hola' }), [user('hola')]);
  assert.deepEqual(localTurns(history.slice(0, 2), { next: 'y' }).at(-1), user('y'));

  // una charla larga: nunca menos de lo que se mandaba, siempre empieza por ti y el principio casi nunca cambia
  const long = [];
  let changes = 0;
  let head = '';
  for (let i = 0; i < 120; i++) {
    long.push({ role: 'user', status: 'done', text: `pregunta ${i} ${'x'.repeat(100)}` });
    const turns = localTurns(long);
    const size = turns.reduce((sum, turn) => sum + turn.content.length, 0);
    const total = long.reduce((sum, message) => sum + message.text.length, 0);
    assert.equal(turns[0].role, 'user');
    assert.equal(turns.at(-1).content, long.at(-1).text);
    assert.ok(size <= MAX_CHARS + STEP_CHARS && size >= Math.min(total, MAX_CHARS - 600), `${size}`);
    if (i && turns[0].content !== head) changes += 1;
    head = turns[0].content;
    long.push({ role: 'assistant', provider: 'local', status: 'done', text: 'r'.repeat(300) });
  }
  assert.ok(changes <= 13 && changes >= 8, `${changes}`);
});

test('Medición: antes releía la charla en cada turno; ahora, casi nada', posix, async t => {
  const { directory, executable } = setup(t);
  const said = [];
  const result = await speed.measure(executable, { pack: model, directory }, { print: () => {}, note: text => said.push(text) });
  assert.ok(result.before.read > result.now.read * 10, `${result.before.read} → ${result.now.read}`);
  const text = speed.summary([result, { name: 'Otro', failed: true }], 'PC de prueba');
  t.diagnostic(`tokens leídos tras enviar, 4 turnos: antes ${result.before.read}, ahora ${result.now.read}`);
  assert.match(text, /Qwen3\.5 4B \(abre en .*37 tokens por segundo\)[\s\S]*Primera palabra en la charla: antes .* ahora/);
  assert.match(text, /Otro: el motor no pudo abrirlo/);
  assert.match(said.join(''), /mientras escribías/);
});

test('El registro dice cuánto leyó, y sin ese dato queda como antes', () => {
  const base = { asked: 0, ready: 0, first: 1000, end: 2000, pieces: 11, warm: true, gpu: 'auto', context: 4096 };
  assert.match(timingLine({ ...base, read: 20, reused: 700 }), /leer la pregunta 1,0 s \(20 tokens, 700 ya leídos\)/);
  assert.match(timingLine(base), /leer la pregunta 1,0 s · escribir/);
});

test('Medir la escritura: el mismo modelo sin MTP y con él, proponiendo una, dos o tres palabras', posix, async t => {
  const { PLAIN, MODELS } = require('../scripts/comparar-modelos.cjs');
  assert.deepEqual([PLAIN.file, MODELS[1].file], [plainModel.file, model.file]);
  assert.ok(!MODELS.includes(PLAIN), 'la otra prueba no lo ofrece');
  const { directory, executable } = setup(t);
  fs.closeSync(fs.openSync(path.join(directory, PLAIN.file), 'w'));
  const list = speed.variants({ pack: PLAIN, directory }, { pack: model, directory });
  assert.deepEqual(list.map(item => item.place.pack.fast || []), [[], ...['1', '2', '3'].map(n => ['--spec-type', 'draft-mtp', '--spec-draft-n-max', n])]);
  const results = [];
  for (const item of list.slice(0, 2)) results.push(await speed.measureWriting(executable, item, { print: () => {}, note: () => {} }));
  results[1].speed = 50;
  const text = speed.writingSummary([...results, { name: 'Con MTP, 3', failed: true }], 'PC de prueba');
  assert.match(text, /Sin MTP: 37 tokens por segundo\n/);
  assert.match(text, /Con MTP, 1: 50 tokens por segundo \(\+35 %\)/);
  assert.match(text, /Con MTP, 3: el motor no pudo abrirlo/);
});

test('La descarga puede llamarse distinto en el servidor y en tu disco', posix, async t => {
  const http = require('node:http');
  const { createHash } = require('node:crypto');
  const { createDownloader } = require('../main/local-ai');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-nombre-'));
  const asked = [];
  const server = http.createServer((req, res) => { asked.push(req.url.split('?')[0]); res.end('modelo'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); fs.rmSync(directory, { recursive: true }); });
  const pack = { name: 'x', file: 'aqui.gguf', remote: 'alla.gguf', bytes: 6, hash: createHash('sha256').update('modelo').digest('hex'), source: `http://127.0.0.1:${server.address().port}/` };
  assert.equal((await createDownloader({ directory, pack, onChange() {} }).download()).ok, true);
  assert.deepEqual([asked, fs.readdirSync(directory)], [['/alla.gguf'], ['aqui.gguf']]);
});

// --- Más rápida (30 dic): abrir antes, abrir en menos pasos y medirlo todo con un comando ---

const list = root => { try { return fs.readFileSync(path.join(root, 'miradas'), 'utf8').length; } catch { return 0; } };
const counting = ENGINE.replace("if (process.argv.includes('--list-devices')) {", "if (process.argv.includes('--list-devices')) { fs.appendFileSync(__dirname + '/miradas', 'x');");

test('Lo que dijo el motor de la tarjeta se guarda: al volver a abrir Michi no se le pregunta otra vez', posix, async t => {
  const first = setup(t);
  fs.writeFileSync(first.executable, counting, { mode: 0o755 });
  await first.ai.complete([user('hola')], never(), {});
  first.ai.stop();
  const again = () => { const ai = createLocalAi({ directory: first.directory, executable: first.executable }); t.after(() => ai.stop()); return ai; };
  assert.equal(await again().hasCard(), true);
  assert.equal(list(first.directory), 1);
  const file = path.join(first.directory, 'tarjeta.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const old of [{ ...saved, at: saved.at - 8 * 24 * 3600_000 }, { ...saved, engine: 'otro motor' }, 'roto']) {
    fs.writeFileSync(file, typeof old === 'string' ? old : JSON.stringify(old));
    const before = list(first.directory);
    assert.equal(await again().hasCard(), true);
    assert.equal(list(first.directory), before + 1, 'con otro motor, tras una semana o si no se lee, se pregunta');
  }
});

test('Un «no hay tarjeta» no se guarda: pudo ser que el motor no contestó', posix, async t => {
  const { directory, executable, ai } = setup(t);
  fs.writeFileSync(executable, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  assert.equal(await ai.hasCard(), false);
  assert.equal(fs.existsSync(path.join(directory, 'tarjeta.json')), false);
});

test('Tocar el campo ya abre el motor, y la pregunta lo encuentra abierto y con la charla leída', posix, async t => {
  const { ai, events, starts, asks } = setup(t);
  ai.setSectionOpen(true);
  const system = { role: 'system', content: 'Eres Michi. '.repeat(40) };
  assert.equal(ai.warm([system, user('…')]), true);
  await until(() => asks().length === 1);
  await wait(50);
  assert.equal(ai.warm([system, user('hola')]), false, 'al escribir no hace falta nada más');
  await ai.complete([system, user('hola, ¿qué es una clase?')], never(), { section: true });
  assert.deepEqual([starts().length, asks().at(-1).cache_n > 100], [1, true]);
  assert.ok(events().length);
});

test('Si estaba abriendo el de texto y pides mirar la pantalla, no se espera a que termine', posix, async t => {
  const { ai, directory, starts } = setup(t);
  const { visionModel, packFiles } = require('../main/local-ai');
  for (const { file, bytes } of packFiles(visionModel)) { fs.closeSync(fs.openSync(path.join(directory, file), 'w')); fs.truncateSync(path.join(directory, file), bytes); }
  fs.writeFileSync(path.join(directory, 'llama-server'), ENGINE.replace("}).listen(", "}); const open = () => server.listen(").replace('http.createServer((req, res)', 'const server = http.createServer((req, res)')
    .replace("'127.0.0.1');", "'127.0.0.1'); setTimeout(open, arg('--model').includes('VL') ? 0 : 2500);"), { mode: 0o755 });
  ai.setSectionOpen(true);
  ai.warm([user('…')]);
  await until(() => starts().length === 1);
  const asked = Date.now();
  await ai.complete([user('¿qué es esto?')], never(), { vision: true });
  assert.ok(Date.now() - asked < 1500, `esperó ${Date.now() - asked} ms`);
});

test('El motor se abre sin cargar el modelo una vez de más', posix, async t => {
  const { ai, directory } = setup(t);
  await ai.complete([user('hola')], never(), {});
  const { args } = JSON.parse(fs.readFileSync(path.join(directory, 'log'), 'utf8').split('\n')[0]);
  assert.equal(args[args.indexOf('--fit') + 1], 'off');
});

test('--todo mide cómo abre y cómo escribe, y lo resume', posix, async t => {
  const { directory, executable } = setup(t);
  const result = await speed.measureAll(executable, { pack: model, directory }, { print: () => {}, note: () => {} });
  assert.equal(result.card, true);
  assert.deepEqual(result.openings.map(item => [item.failed, item.load > 0, item.fast]), speed.OPENINGS.map(() => [undefined, true, true]));
  assert.deepEqual(result.writing.map(item => Math.round(item.speed)), [37, 37, 37]);
  const log = path.join(directory, '..', 'logs');
  fs.mkdirSync(log, { recursive: true });
  t.after(() => fs.rmSync(log, { recursive: true, force: true }));
  fs.writeFileSync(path.join(log, 'michi.log'), `2026-12-30T05:00:00.000Z [voz] algo privado\n2026-12-30T05:00:01.000Z [ia local] ${timingLine({ asked: 0, ready: 3000, first: 3200, end: 5000, pieces: 90, warm: false, gpu: 'auto', context: 4096 }).slice(11)}\n2026-12-30T05:00:02.000Z [ia local] Qwen3.5 4B abrió sin la escritura rápida\n`);
  const real = speed.realTimes([directory]);
  assert.equal(real.length, 2, 'un nombre con espacios también cuenta');
  const text = speed.allSummary(result, { pc: 'PC de prueba', model: 'Qwen3.5 4B', real, score: '80 de 88', missed: [{ task: 'Traducir', name: 'Bonjour', said: 'Hello', why: 'falta hola' }] });
  assert.match(text, /3 si está segura: 37 tokens por segundo/);
  assert.match(text, /abrir el motor 3,0 s/);
  assert.match(text, /Traducir · Bonjour\n    contestó: Hello\n    falta hola/);
  assert.doesNotMatch(text, /privado/);
});

test('La isla avisa que vas a preguntar: una vez, solo con el modelo listo, y sin estorbar a lo que escribes', async t => {
  const sent = [];
  let tell;
  const node = { querySelector: () => ({ addEventListener() {} }), addEventListener() {} };
  Object.assign(globalThis, { window: { notch: { chat: { typing: (...args) => sent.push(args) }, localAi: { onStatus: callback => { tell = callback; }, getState: async () => null } } }, document: { getElementById: () => node } });
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const page = await import('../renderer/modules/local-ai.js');
  page.announceOpening(true);
  assert.deepEqual(sent, [], 'sin modelo no hay nada que abrir');
  page.bindLocalSetup('x', () => false);
  tell({ phase: 'ready', name: 'Qwen3.5 4B' });
  page.announceOpening(true);
  page.announceOpening(true);
  assert.deepEqual(sent, [['', true]]);
  page.announceTyping('hola', true);
  await wait(1700);
  assert.deepEqual(sent.at(-1), ['hola', true]);
});
