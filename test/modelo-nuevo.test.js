'use strict';

// El paso a un modelo nuevo (de Qwen3 a Qwen3.5, y de Qwen3.5 a su versión con MTP): quien ya tenía uno de antes no se
// queda sin IA, el nuevo se ofrece y nunca arranca solo, y nada borra los de antes sin que lo pidas. El motor de mentira es un servidor HTTP de verdad.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

const { createLocalAi, dedicatedCard, model, plainModel, previousModel } = require('../main/local-ai');

const posix = { skip: process.platform === 'win32' && 'el motor de mentira es un script de Node con #!' };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, ms = 6000) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('no llegó a pasar'); await wait(10); }
}

const ENGINE = `#!${process.execPath}
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2), arg = name => args[args.indexOf(name) + 1];
if (args.includes('--list-devices')) {
  fs.appendFileSync(__dirname + '/miradas', 'x');
  const card = __dirname + '/tarjeta'; if (!fs.existsSync(card)) process.exit(1);
  console.log('Available devices:\\n  Vulkan0: ' + fs.readFileSync(card, 'utf8') + ' (6144 MiB, 5700 MiB free)'); process.exit();
}
const file = path.basename(arg('--model'));
const log = line => fs.appendFileSync(__dirname + '/log', JSON.stringify(line) + '\\n');
log({ open: file, args });
if (fs.existsSync(__dirname + '/no-abre-' + file)) process.exit(1);
if (fs.existsSync(__dirname + '/no-cabe-rapido') && args.includes('--spec-type')) process.exit(1);
http.createServer((req, res) => {
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: arg('--alias') }] }));
  let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => {
    const body = JSON.parse(raw), text = body.messages.at(-1).content, first = text.includes('listo');
    log({ ask: text, file, size: raw.length, max: body.max_tokens });
    setTimeout(() => {
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: file } }] }) + '\\n\\n');
      res.end('data: [DONE]\\n\\n');
    }, first ? 400 : 5);
  });
}).listen(Number(arg('--port')), '127.0.0.1');
`;

const small = (name, file, source = 'http://127.0.0.1:1/') => {
  const content = Buffer.from(`${file} `.repeat(500));
  return { name, file, bytes: content.length, hash: createHash('sha256').update(content).digest('hex'), source, content, ...(name === 'Nuevo 5 4B' ? { args: model.args, ...(file === 'nuevo.gguf' ? { fast: model.fast } : {}) } : {}) };
};

function setup(t, { previous = false, plain = false, current = false, source, card, gpu } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-nuevo-'));
  const [directory, tests] = ['local-ai', 'prueba'].map(name => path.join(root, name));
  fs.mkdirSync(directory); fs.mkdirSync(tests);
  const executable = path.join(root, 'llama-server');
  fs.writeFileSync(executable, ENGINE, { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'log'), '');
  if (card) fs.writeFileSync(path.join(root, 'tarjeta'), card);
  const list = [Object.assign(small('Nuevo 5 4B', 'normal.gguf'), { formerly: 'la versión anterior de Nuevo 5' }), small('Viejo 4B', 'viejo.gguf')];
  const packs = { model: small('Nuevo 5 4B', 'nuevo.gguf', source), previous: list, plainModel: list[0], previousModel: list[1] };
  const put = (folder, pack, content = pack.content) => fs.writeFileSync(path.join(folder, pack.file), content);
  if (previous) put(directory, packs.previousModel);
  if (plain) put(directory, packs.plainModel);
  if (current) put(directory, packs.model);
  const states = [];
  const ai = createLocalAi({ directory, executable, packs, reuse: [tests], gpu: () => gpu?.mode, onState: state => states.push(state) });
  t.after(() => { ai.stop(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 60 }); });
  const log = () => fs.readFileSync(path.join(root, 'log'), 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  const ask = text => ai.complete([{ role: 'user', content: text }], AbortSignal.timeout(20_000), {});
  return { ai, packs, root, directory, tests, put, states, log, ask, has: pack => fs.existsSync(path.join(directory, pack.file)) };
}

test('Con Qwen3 ya descargado todo sigue igual, y el nuevo solo se ofrece', posix, async t => {
  const { ai, ask, states, log } = setup(t, { previous: true });
  const state = ai.getState();
  assert.deepEqual([state.phase, state.name, state.upgrade.name, state.upgrade.phase], ['ready', 'Viejo 4B', 'Nuevo 5 4B', 'missing']);
  assert.equal(ai.textReady(), true);
  assert.equal(ai.textName(), 'Viejo 4B');
  assert.equal(await ask('hola'), 'viejo.gguf');
  assert.equal(ai.isWarm(), true);
  assert.equal(states.length, 0, 'nadie empezó a descargar');
  assert.equal(log()[0].args.includes('--reasoning'), false, 'el de antes se abre como siempre');
});

test('Quien empieza de cero descarga el nuevo, y sin ninguno lo dice', posix, async t => {
  const { ai, ask } = setup(t);
  assert.deepEqual([ai.getState().phase, ai.getState().name, ai.textReady()], ['missing', 'Nuevo 5 4B', false]);
  await assert.rejects(ask('hola'), /Descarga Qwen/);
});

test('El modelo de verdad: versión fijada, sin pensar y con pocas copias de su estado en la RAM', () => {
  assert.match(model.source, /^https:\/\/huggingface\.co\/unsloth\/Qwen3\.5-4B-MTP-GGUF\/resolve\/[0-9a-f]{40}\/$/);
  for (const { hash } of [model, plainModel, previousModel]) assert.match(hash, /^[0-9a-f]{64}$/);
  assert.deepEqual([...model.args], ['--reasoning', 'off', '--ctx-checkpoints', '4']);
  assert.deepEqual([...model.fast], ['--spec-type', 'draft-mtp', '--spec-draft-n-max', '2']);
  assert.equal(plainModel.fast, undefined, 'su archivo no trae la pieza: con esos ajustes no abriría');
  assert.equal(model.file, 'Qwen3.5-4B-MTP-Q4_K_M.gguf', 'el nombre con el que lo dejó medir-velocidad.cjs --escritura');
  assert.equal(plainModel.file, 'Qwen3.5-4B-Q4_K_M.gguf');
  assert.equal(new Set([model, plainModel, previousModel].map(pack => pack.file)).size, 3);
  assert.equal(previousModel.file, 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf', 'el archivo que ya tiene la gente');
});

test('Si ya lo bajaste para la prueba no se descarga: se comprueba, se prepara una vez y se cierra', posix, async t => {
  const { ai, packs, tests, directory, put, ask, log, states } = setup(t, { previous: true });
  put(tests, packs.model);
  assert.equal(ai.getState().upgrade.reuse, true);
  assert.deepEqual(await ai.download(), { ok: true }); // la dirección de descarga no existe: si la usara, fallaría
  assert.ok(states.some(state => state.phase === 'ready' && state.upgrade?.verifying), 'mientras tanto, el de antes sigue listo');
  assert.deepEqual([ai.getState().phase, ai.getState().name, ai.getState().old], ['ready', 'Nuevo 5 4B', { names: ['Viejo 4B'], bytes: packs.previousModel.bytes }]);
  assert.equal(fs.statSync(path.join(tests, 'nuevo.gguf')).ino, fs.statSync(path.join(directory, 'nuevo.gguf')).ino, 'no ocupa el doble');

  await until(() => log().some(line => line.ask));
  const [opened, first] = log();
  assert.deepEqual([opened.open, first.max], ['nuevo.gguf', 8]);
  assert.deepEqual(opened.args.slice(-4), [...model.args]);
  assert.ok(first.size > 3000, 'tan larga como una orden de verdad');
  await until(() => !ai.pid(), 2500); // no se queda en memoria
  assert.equal(await ask('hola'), 'nuevo.gguf');
});

test('Una pregunta tuya pasa por delante de la preparación', posix, async t => {
  const { ai, packs, tests, put, ask, log } = setup(t);
  put(tests, packs.model);
  await ai.download();
  await until(() => log().some(line => line.ask));
  const started = Date.now();
  assert.equal(await ask('hola'), 'nuevo.gguf');
  assert.ok(Date.now() - started < 350, 'no esperó a que terminara');
  assert.equal(log().filter(line => line.open).length, 1, 'y usa el motor que ya estaba abierto');
});

test('Una copia dañada no se usa ni se toca, y la siguiente vez se descarga', posix, async t => {
  let served = 0;
  const server = http.createServer((req, res) => { served += 1; res.end(small('Nuevo 5 4B', 'nuevo.gguf').content); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { ai, packs, tests, put, has } = setup(t, { previous: true, source: `http://127.0.0.1:${server.address().port}/` });
  put(tests, packs.model, Buffer.alloc(packs.model.bytes, 'x'));
  assert.deepEqual(await ai.download(), { ok: false });
  assert.deepEqual([has(packs.model), ai.getState().phase, ai.getState().upgrade.phase, served], [false, 'ready', 'error', 0]);
  assert.equal(fs.statSync(path.join(tests, 'nuevo.gguf')).size, packs.model.bytes);
  assert.deepEqual(await ai.download(), { ok: true });
  assert.equal(served, 1);
});

test('Si el nuevo no abre en este PC, contesta el de antes y se puede volver a probar', posix, async t => {
  const { ai, root, ask, log } = setup(t, { previous: true, current: true });
  fs.writeFileSync(path.join(root, 'no-abre-nuevo.gguf'), '');
  assert.equal(await ask('hola'), 'viejo.gguf');
  assert.deepEqual([ai.getState().phase, ai.getState().name, ai.getState().upgrade.phase], ['ready', 'Viejo 4B', 'failed']);
  assert.equal((await ai.removePrevious()).ok, false, 'el que responde no se borra');
  await ask('otra');
  assert.equal(log().filter(line => line.open === 'nuevo.gguf').length, 2, 'tarjeta y procesador, una sola vez');
  fs.rmSync(path.join(root, 'no-abre-nuevo.gguf'));
  assert.deepEqual(await ai.download(), { ok: true });
  assert.equal(await ask('hola'), 'nuevo.gguf');
});

test('El de antes solo se borra si lo pides y con el nuevo funcionando', posix, async t => {
  const { ai, packs, directory, put, has } = setup(t, { previous: true });
  assert.equal((await ai.removePrevious()).ok, false);
  assert.equal(has(packs.previousModel), true);
  put(directory, packs.model);
  fs.writeFileSync(path.join(directory, 'otro.gguf'), 'x');
  assert.deepEqual(await ai.removePrevious(), { ok: true });
  assert.deepEqual(fs.readdirSync(directory).sort(), ['nuevo.gguf', 'otro.gguf']);
  assert.equal(ai.getState().old, undefined);
});

test('Cerrar Michi a mitad de la preparación no deja el motor abierto', posix, async t => {
  const { ai, packs, tests, put, log } = setup(t);
  put(tests, packs.model);
  await ai.download();
  await until(() => log().length);
  ai.stop();
  await wait(500);
  assert.equal(ai.pid(), null);
  assert.equal(log().filter(line => line.open).length, 1);
});

test('Ajustes explica cada paso y ofrece un solo botón', async t => {
  Object.assign(globalThis, { window: {}, document: { readyState: 'loading', addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] } });
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const { describePack } = await import('../renderer/casa-plus.js');
  const say = extra => describePack({ phase: 'ready', name: 'Qwen3 4B', upgrade: { name: 'Qwen3.5 4B', total: model.bytes, ...extra } });
  assert.deepEqual([say({ phase: 'missing' }).button, /2,8 GB/.test(say({ phase: 'missing' }).detail)], ['Cambiar a Qwen3.5', true]);
  assert.match(say({ phase: 'missing', reuse: true }).detail, /no hay que descargar nada/);
  assert.deepEqual(say({ phase: 'downloading', received: model.bytes / 2 }), { detail: 'Descargando Qwen3.5… 50 % de 2,8 GB. Mientras, responde Qwen3 4B.', button: 'Detener' });
  assert.equal(say({ phase: 'failed' }).button, 'Probar otra vez');
  assert.equal(describePack({ phase: 'ready', name: 'Qwen3.5 4B', old: { names: ['Qwen3 4B'], bytes: 2.5e9 } }).button, 'Borrar Qwen3 4B');
  assert.equal(describePack({ phase: 'ready', name: 'Qwen3.5 4B' }).button, null);
});

// --- El mismo modelo, en la versión que escribe más rápido (MTP) -------------

const NVIDIA = 'NVIDIA GeForce RTX 3050 6GB Laptop GPU';
const opened = log => log().filter(line => line.open).map(({ open, args }) => [open, args.includes('--spec-type') ? 'rápida' : args[args.indexOf('--n-gpu-layers') + 1] === '0' ? 'procesador' : 'tarjeta']);

test('Con tarjeta dedicada escribe con MTP; con una integrada o sin ninguna, se abre como siempre', posix, async t => {
  for (const [card, how] of [[NVIDIA, 'rápida'], ['Intel(R) UHD Graphics', 'tarjeta'], [undefined, 'tarjeta']]) {
    const { ai, ask, log, root } = setup(t, { current: true, card });
    assert.equal(await ask('hola'), 'nuevo.gguf');
    assert.deepEqual(opened(log), [['nuevo.gguf', how]], card);
    ai.stop();
    await ask('otra');
    assert.equal(fs.readFileSync(path.join(root, 'miradas'), 'utf8'), 'x', 'la tarjeta se mira una sola vez');
  }
  const gpu = { mode: 'off' };
  const { ask, log, root } = setup(t, { current: true, card: NVIDIA, gpu });
  await ask('hola');
  assert.deepEqual([opened(log), fs.existsSync(path.join(root, 'miradas'))], [[['nuevo.gguf', 'procesador']], false]);
  gpu.mode = 'auto';
  await ask('hola');
  assert.deepEqual(opened(log).at(-1), ['nuevo.gguf', 'rápida']);
});

test('Qué tarjetas cuentan como dedicadas', () => {
  for (const name of [NVIDIA, 'NVIDIA RTX A2000', 'Quadro P1000', 'AMD Radeon RX 6600', 'AMD Radeon(TM) RX 7600S', 'AMD Radeon Pro W5500', 'Intel(R) Arc(TM) A770 Graphics', 'Intel(R) Arc(TM) B580 Graphics']) assert.equal(dedicatedCard(`  Vulkan0: ${name} (1 MiB, 1 MiB free)`), true, name);
  for (const name of ['Intel(R) UHD Graphics 620', 'Intel(R) Iris(R) Xe Graphics', 'Intel(R) Arc(TM) Graphics', 'AMD Radeon(TM) Graphics', 'AMD Radeon Vega 8 Graphics', 'AMD Radeon 780M Graphics', '(none)', '']) assert.equal(dedicatedCard(`  Vulkan0: ${name}`), false, name);
});

test('Si MTP no cabe en la tarjeta, el mismo archivo se abre sin él y no se vuelve a probar', posix, async t => {
  const { ai, ask, log, root } = setup(t, { current: true, plain: true, card: NVIDIA });
  fs.writeFileSync(path.join(root, 'no-cabe-rapido'), '');
  assert.equal(await ask('hola'), 'nuevo.gguf');
  ai.stop();
  assert.equal(await ask('otra'), 'nuevo.gguf');
  assert.deepEqual(opened(log), [['nuevo.gguf', 'rápida'], ['nuevo.gguf', 'tarjeta'], ['nuevo.gguf', 'tarjeta']]);
  assert.equal(ai.getState().upgrade, undefined, 'no se da por roto');
});

test('Quien ya usa Qwen3.5 sigue con él: la versión rápida se ofrece y usa el archivo de la prueba', posix, async t => {
  const { ai, packs, tests, put, ask, log, has, states } = setup(t, { plain: true, previous: true, card: NVIDIA });
  assert.equal(await ask('hola'), 'normal.gguf');
  assert.deepEqual(opened(log), [['normal.gguf', 'tarjeta']], 'su archivo no trae MTP');
  assert.deepEqual([ai.getState().upgrade.faster, ai.getState().upgrade.phase, states.length], [true, 'missing', 0]);
  put(tests, packs.model);
  assert.equal(ai.getState().upgrade.reuse, true);
  assert.deepEqual(await ai.download(), { ok: true });
  assert.equal(await ask('hola'), 'nuevo.gguf');
  assert.deepEqual(ai.getState().old, { names: ['la versión anterior de Nuevo 5', 'Viejo 4B'], bytes: packs.plainModel.bytes + packs.previousModel.bytes });
  assert.deepEqual([has(packs.plainModel), has(packs.previousModel)], [true, true], 'nada se borra solo');
  assert.deepEqual(await ai.removePrevious(), { ok: true });
  assert.deepEqual([has(packs.model), has(packs.plainModel), has(packs.previousModel), ai.getState().old], [true, false, false, undefined]);
  assert.equal(fs.existsSync(path.join(tests, 'nuevo.gguf')), true, 'el de la prueba sigue en su sitio');
});

test('Con «solo el procesador» la versión rápida no se ofrece, y Qwen3 se puede borrar', posix, async t => {
  const gpu = { mode: 'off' };
  const { ai, packs, has } = setup(t, { plain: true, previous: true, gpu });
  assert.deepEqual([ai.getState().upgrade, ai.getState().old.names], [undefined, ['Viejo 4B']]);
  assert.deepEqual(await ai.removePrevious(), { ok: true });
  assert.deepEqual([has(packs.plainModel), has(packs.previousModel)], [true, false], 'el que responde no se borra');
  assert.equal((await ai.removePrevious()).ok, false);
  gpu.mode = 'auto';
  assert.equal(ai.getState().upgrade.faster, true);
  const old = setup(t, { previous: true, gpu: { mode: 'off' } });
  assert.equal(old.ai.getState().upgrade.faster, false, 'a quien tiene Qwen3 sí se le ofrece: acierta más');
});

test('Si no abre la versión rápida responde la de antes, y si tampoco, Qwen3', posix, async t => {
  const { ai, packs, root, ask, has } = setup(t, { current: true, plain: true, previous: true, card: NVIDIA });
  fs.writeFileSync(path.join(root, 'no-abre-nuevo.gguf'), '');
  assert.equal(await ask('hola'), 'normal.gguf');
  assert.deepEqual([ai.getState().upgrade.phase, ai.getState().upgrade.faster, ai.getState().old.names], ['failed', true, ['Viejo 4B']]);
  ai.stop();
  fs.writeFileSync(path.join(root, 'no-abre-normal.gguf'), '');
  assert.equal(await ask('hola'), 'viejo.gguf');
  assert.deepEqual([ai.getState().name, ai.getState().upgrade.faster, (await ai.removePrevious()).ok], ['Viejo 4B', false, false]);
  ai.stop();
  fs.writeFileSync(path.join(root, 'no-abre-viejo.gguf'), '');
  await assert.rejects(ask('hola'), /No se pudo iniciar/);
  for (const name of ['nuevo', 'normal', 'viejo']) fs.rmSync(path.join(root, `no-abre-${name}.gguf`));
  assert.deepEqual(await ai.download(), { ok: true });
  assert.equal(await ask('hola'), 'nuevo.gguf');
  assert.deepEqual([packs.model, packs.plainModel, packs.previousModel].map(has), [true, true, true]);
});

test('Ajustes: la versión rápida, sus fallos y borrar los de antes', async t => {
  Object.assign(globalThis, { window: {}, document: { readyState: 'loading', addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] } });
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const { describePack } = await import('../renderer/casa-plus.js');
  const say = extra => describePack({ phase: 'ready', name: 'Qwen3.5 4B', upgrade: { name: 'Qwen3.5 4B', faster: true, total: model.bytes, ...extra } });
  assert.equal(say({ phase: 'missing', reuse: true }).button, 'Cambiar a la versión rápida');
  assert.match(say({ phase: 'missing', reuse: true }).detail, /más rápido.*dedicada: un 40 % más.*Ya la bajaste/);
  assert.equal(say({ phase: 'downloading', received: 0 }).detail, 'Descargando la versión rápida… 0 % de 2,8 GB. Mientras, responde la de ahora.');
  assert.equal(say({ phase: 'downloading', verifying: true }).detail, 'Comprobando que la versión rápida está completa… Mientras, responde la de ahora.');
  assert.equal(say({ phase: 'failed' }).detail, 'La versión rápida de Qwen3.5 no pudo abrirse en este PC, así que responde la de antes.');
  const old = (...names) => describePack({ phase: 'ready', name: 'Qwen3.5 4B', old: { names, bytes: 5.2e9 } });
  assert.equal(old(plainModel.formerly).button, 'Borrar la anterior');
  assert.deepEqual([old(plainModel.formerly, 'Qwen3 4B').button, /La versión anterior de Qwen3\.5 y Qwen3 4B ya no se usan y ocupan 5,2 GB\.$/.test(old(plainModel.formerly, 'Qwen3 4B').detail)], ['Borrar los dos', true]);
});
