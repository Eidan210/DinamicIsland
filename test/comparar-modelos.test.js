'use strict';

// scripts/comparar-modelos.cjs: la prueba que compara modelos en tu PC. El motor de mentira es un servidor
// HTTP de verdad; lo que aciertan los modelos reales solo se puede medir con ellos descargados.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

const compare = require('../scripts/comparar-modelos.cjs');
const groups = require('./modelos-casos.cjs');
const orders = require('../main/hey-michi-core');
const { createLocalAi, model, previousModel } = require('../main/local-ai');

const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'michi-modelos-'));
const quiet = { print: () => {}, note: () => {} };

test('Las reglas aceptan una buena respuesta y rechazan una mala', () => {
  for (const { cases } of groups) for (const item of cases.filter(entry => entry.good)) {
    assert.deepEqual([item.judge(item.good).ok, item.judge(item.good).why], [true, ''], item.name);
    assert.equal(item.judge(item.bad).ok, false, item.name);
  }
});

test('La memoria se corrige con los filtros de Michi: la buena respuesta cuenta y no contestar nada, no', () => {
  const cases = compare.memoryCases();
  for (const [index, phrase] of require('./memoria-ia-frases.cjs').entries()) {
    const answer = list => JSON.stringify({ recuerdos: list });
    const good = phrase.good && { mensaje: 1, sobre: 'usuario', dura: 'duradero', delicado: false, ...phrase.good };
    assert.equal(cases[index].judge(answer(good ? [good] : [])).ok, true, phrase.m);
    if (good) assert.equal(cases[index].judge(answer([])).ok, false, phrase.m);
  }
});

test('Las órdenes de la prueba son de las que Michi le pregunta al modelo, y se corrigen campo por campo', () => {
  const cases = groups.find(group => group.id === 'ordenes').cases;
  for (const item of cases) assert.equal(orders.parseCommand(item.heard, { now: item.now }), null, `${item.heard}: ya la entiende una regla fija`);
  const task = cases.find(item => item.heard.includes('internet'));
  const blank = { command: null, app: null, query: null, seconds: null };
  assert.equal(task.judge(JSON.stringify({ ...blank, action: 'task', text: 'Pagar el internet', date: '2026-12-15', time: '10:00' })).ok, true);
  assert.equal(task.judge(JSON.stringify({ ...blank, action: 'task', text: 'Pagar el internet', date: '2026-12-15', time: '22:00' })).ok, false);
  assert.equal(task.judge(JSON.stringify({ ...blank, action: 'task', text: 'Pagar el internet', date: '2026-12-14', time: '10:00' })).ok, true, 'el día lo cuenta Michi, como en la app');
  assert.equal(cases.find(item => item.heard.startsWith('borra')).judge('{"action":"borrar"}').ok, false, 'una acción inventada no vale');
});

test('Son 53 frases de memoria y 40 encargos más, y los de Michi son exactamente los de la app', () => {
  assert.deepEqual(compare.allTasks().map(task => [task.id, task.cases.length]), [['memoria', 53], ['ordenes', 19], ['traducir', 8], ['resumir', 5], ['dictado', 8]]);
  const [before, current] = compare.MODELS;
  for (const key of ['file', 'bytes', 'hash', 'source']) {
    assert.equal(before[key], previousModel[key]);
    assert.equal(current[key], model[key]);
  }
  for (const pack of compare.MODELS) {
    assert.match(pack.hash, /^[0-9a-f]{64}$/);
    assert.match(pack.source, /^https:\/\/huggingface\.co\/unsloth\/[\w.-]+\/resolve\/[0-9a-f]{40}\/$/, 'versión fijada, no «main»');
  }
});

test('Elegir modelos: Enter son todos; si se cierra la consola, ninguno', () => {
  const names = answer => compare.choose(answer).map(pack => pack.name);
  assert.equal(names('').length, 3);
  assert.deepEqual(names('1 2'), ['Qwen3 4B', 'Qwen3.5 4B']);
  assert.deepEqual(names('3'), ['Gemma 4 E4B']);
  assert.deepEqual(names('no'), []);
  assert.deepEqual(names(null), []);
});

test('Borrar quita solo los modelos de la prueba', () => {
  const folder = temporary();
  const [, second, third] = compare.MODELS;
  for (const name of [second.file, `${third.file}.part`, 'resultados-1.txt', 'mio.gguf']) fs.writeFileSync(path.join(folder, name), 'x');
  assert.deepEqual(compare.removeModels(folder).map(item => item.name), [second.file, `${third.file}.part`]);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['mio.gguf', 'resultados-1.txt']);
  fs.rmSync(folder, { recursive: true });
});

test('Una descarga que se corta sigue desde donde iba y se comprueba con su SHA-256', async () => {
  const folder = temporary();
  const content = Buffer.alloc(300_000, 'michi');
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.headers.range || 'todo');
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0);
    res.writeHead(from ? 206 : 200, { 'Content-Length': content.length - from, ...(from ? { 'Content-Range': `bytes ${from}-${content.length - 1}/${content.length}` } : {}) });
    if (asked.length > 1) return res.end(content.subarray(from));
    res.write(content.subarray(0, 120_000), () => setTimeout(() => res.destroy(), 50)); // se cae la conexión
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const pack = { name: 'De prueba', file: 'prueba.gguf', bytes: content.length, hash: createHash('sha256').update(content).digest('hex'), source: `http://127.0.0.1:${server.address().port}/` };
  try {
    await compare.download({ pack, directory: folder }, { wait: 1, write: () => {} });
    assert.equal(asked.length, 2);
    assert.match(asked[1], /^bytes=[1-9]\d*-$/);
    assert.deepEqual(fs.readFileSync(path.join(folder, pack.file)), content);
    await assert.rejects(compare.download({ pack: { ...pack, file: 'otro.gguf', hash: '0'.repeat(64) }, directory: folder }, { retries: 0, write: () => {} }), /no terminó de descargarse/);
    assert.equal(fs.existsSync(path.join(folder, 'otro.gguf')), false, 'un archivo alterado no se queda');
  } finally { server.close(); fs.rmSync(folder, { recursive: true }); }
});

// ---------------------------------------------------------------------------

const ENGINE = `#!${process.execPath}
const http = require('node:http'), fs = require('node:fs');
const args = process.argv.slice(2), arg = name => args[args.indexOf(name) + 1];
if (process.argv.includes('--list-devices')) { console.log('Available devices:\\n  Vulkan0: NVIDIA GeForce RTX 3050 6GB Laptop GPU (6144 MiB, 5700 MiB free)'); process.exit(); }
fs.appendFileSync(__dirname + '/log.jsonl', JSON.stringify({ args }) + '\\n');
if (fs.existsSync(__dirname + '/sin-tarjeta') && arg('--n-gpu-layers') !== '0') { console.error('ErrorOutOfDeviceMemory'); process.exit(1); }
if (fs.existsSync(__dirname + '/no-abre')) { console.error('unknown model architecture'); process.exit(1); }
http.createServer((req, res) => {
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: arg('--alias') }] }));
  let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => {
    const body = JSON.parse(raw);
    fs.appendFileSync(__dirname + '/log.jsonl', JSON.stringify({ body, key: req.headers.authorization === 'Bearer ' + process.env.LLAMA_API_KEY }) + '\\n');
    const text = body.messages.at(-1).content;
    if (text.includes('muere')) process.exit(1);
    const out = body.response_format ? '{"action":"media","command":"next"}' : 'eco ' + text;
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: out } }] }) + '\\n\\n');
    res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], timings: { predicted_per_second: 40 } }) + '\\n\\n');
    res.end('data: [DONE]\\n\\n');
  });
}).listen(Number(arg('--port')), '127.0.0.1');
`;

function engine(...marks) {
  const folder = temporary();
  const executable = path.join(folder, 'llama-server.exe');
  fs.writeFileSync(executable, ENGINE, { mode: 0o755 });
  for (const mark of marks) fs.writeFileSync(path.join(folder, mark), '');
  return { folder, executable, log: () => fs.readFileSync(path.join(folder, 'log.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)) };
}
const say = (content, judge = raw => ({ ok: raw === `eco ${content}`, said: raw, why: 'x' })) => ({ name: content, messages: [{ role: 'user', content }], maxTokens: 50, temperature: 0.2, judge });
const unix = { skip: process.platform === 'win32' && 'el motor de mentira es un script de Node con #!' };

test('El motor se abre y se le pregunta igual que en la app', unix, async () => {
  const { folder, executable, log } = engine();
  const messages = [{ role: 'user', content: 'hola' }];
  const schema = orders.aiSchema();
  fs.closeSync(fs.openSync(path.join(folder, model.file), 'w'));
  fs.truncateSync(path.join(folder, model.file), model.bytes); // archivo hueco: solo aparenta el tamaño
  const app = createLocalAi({ directory: folder, executable });
  await app.complete(messages, AbortSignal.timeout(20_000), { schema, maxTokens: 220, temperature: 0 });
  app.stop();
  const mine = await compare.open(executable, { pack: compare.MODELS[1], directory: folder }, 2048);
  await compare.ask(mine, { messages, schema, maxTokens: 220, temperature: 0 });
  await compare.close(mine);
  const [appStart, appAsk, myStart, myAsk] = log();
  const clean = args => args.map((value, index) => (['--port', '--alias'].includes(args[index - 1]) ? '*' : value));
  assert.deepEqual(clean(myStart.args), clean(appStart.args));
  delete myAsk.body.seed; // lo único de más: la semilla, para que repetir la prueba dé lo mismo
  assert.deepEqual({ ...myAsk.body, model: '*' }, { ...appAsk.body, model: '*' });
  assert.equal(myAsk.key, true);
  assert.deepEqual(compare.engineArgs({ pack: compare.MODELS[1], directory: folder }, { port: 1, alias: 'a', context: 2048, gpu: 'auto', fast: true, card: true }).slice(-10), ['--reasoning', 'off', '--ctx-checkpoints', '4', '--load-mode', 'none', '--spec-type', 'draft-mtp', '--spec-draft-n-max', '2']);
  fs.rmSync(folder, { recursive: true });
});

test('Mide, cuenta los aciertos y deja un resumen para copiar', unix, async () => {
  const { folder, executable } = engine();
  const notes = [];
  const place = { pack: compare.MODELS[1], directory: folder };
  const tasks = [{ id: 'a', name: 'Eco', cases: [say('uno'), say('dos'), say('tres', () => ({ ok: false, said: 'tres', why: 'por probar' })), { ...say('cuatro'), limitMs: 0.0001 }, { ...say('cinco'), skip: true, judge: raw => ({ ok: raw === null, said: 'nada', why: '' }) }] }];
  const report = await compare.measure(executable, place, tasks, { print: () => {}, note: text => notes.push(text) });
  assert.deepEqual([report.tasks[0].ok, report.tasks[0].all, report.errors, report.gpu], [3, 5, 0, 'auto']);
  assert.deepEqual(report.tasks[0].failed[0], { name: 'tres', said: 'tres', why: 'por probar' });
  assert.equal(report.times.length, 3, 'la primera va aparte y la que Michi no pregunta no cuenta');
  assert.ok(report.ram > 0);
  assert.match(notes.join(''), /❌ .*tres[\s\S]*por probar/);
  const text = compare.summary([report, { name: 'Otro', failed: true }], 'PC de prueba');
  assert.match(text, /Qwen3\.5 4B: 3 de 5 aciertos\n {2}Eco 3\/5\n.*40 tokens por segundo/);
  assert.match(text, /Otro: el motor no pudo abrirlo\./);
  fs.rmSync(folder, { recursive: true });
});

test('Pide otra vez cuando la app lo haría y apunta la respuesta cruda del modelo', unix, async () => {
  const { folder, executable, log } = engine();
  const notes = [];
  const again = raw => (raw === 'eco uno' ? say('dos') : null);
  const tasks = [{ id: 'a', name: 'Eco', cases: [{ ...say('uno'), again, judge: raw => ({ ok: raw === 'eco dos', said: raw, why: '' }) },
    { ...say('tres'), schema: orders.aiSchema(), judge: raw => ({ ok: true, said: 'siguiente', why: '', raw }) }] }];
  const report = await compare.measure(executable, { pack: compare.MODELS[1], directory: folder }, tasks, { print: () => {}, note: text => notes.push(text) });
  assert.equal(report.tasks[0].ok, 2);
  assert.equal(log().filter(entry => entry.body).length, 3);
  assert.match(notes.join(''), /→ siguiente\n {5}= \{"action":"media","command":"next"\}/);
  fs.rmSync(folder, { recursive: true });
});

test('Si no cabe en la tarjeta usa el procesador, y si no abre lo dice y sigue', unix, async () => {
  const tasks = [{ id: 'a', name: 'Eco', cases: [say('uno')] }];
  const small = engine('sin-tarjeta');
  const report = await compare.measure(small.executable, { pack: compare.MODELS[2], directory: small.folder }, tasks, quiet);
  assert.deepEqual([report.gpu, report.tasks[0].ok], ['off', 1]);
  assert.match(compare.summary([report], ''), /no cupo, usó el procesador/);
  const broken = engine('no-abre');
  const said = [];
  const failed = await compare.measure(broken.executable, { pack: compare.MODELS[2], directory: broken.folder }, tasks, { ...quiet, print: text => said.push(text) });
  assert.equal(failed.failed, true);
  assert.match(said.join('\n'), /unknown model architecture/);
  for (const { folder } of [small, broken]) fs.rmSync(folder, { recursive: true });
});

test('Si el motor se cae a mitad, cuenta el fallo y lo vuelve a abrir', unix, async () => {
  const { folder, executable } = engine();
  const report = await compare.measure(executable, { pack: compare.MODELS[1], directory: folder }, [{ id: 'a', name: 'Eco', cases: [say('uno'), say('muere'), say('dos')] }], quiet);
  assert.deepEqual([report.tasks[0].ok, report.errors, report.cut], [2, 1, undefined]);
  fs.rmSync(folder, { recursive: true });
});
