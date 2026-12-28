'use strict';

// El paso de Qwen3 a Qwen3.5: quien ya tenía el de antes no se queda sin IA, el nuevo se ofrece y nunca
// arranca solo, y nada borra el de antes sin que lo pidas. El motor de mentira es un servidor HTTP de verdad.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

const { createLocalAi, model, previousModel } = require('../main/local-ai');

const posix = { skip: process.platform === 'win32' && 'el motor de mentira es un script de Node con #!' };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, ms = 6000) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('no llegó a pasar'); await wait(10); }
}

const ENGINE = `#!${process.execPath}
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2), arg = name => args[args.indexOf(name) + 1];
const file = path.basename(arg('--model'));
const log = line => fs.appendFileSync(__dirname + '/log', JSON.stringify(line) + '\\n');
log({ open: file, args });
if (fs.existsSync(__dirname + '/no-abre-' + file)) process.exit(1);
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
  return { name, file, bytes: content.length, hash: createHash('sha256').update(content).digest('hex'), source, content, args: name === 'Nuevo 5 4B' ? model.args : undefined };
};

function setup(t, { previous = false, current = false, source } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-nuevo-'));
  const [directory, tests] = ['local-ai', 'prueba'].map(name => path.join(root, name));
  fs.mkdirSync(directory); fs.mkdirSync(tests);
  const executable = path.join(root, 'llama-server');
  fs.writeFileSync(executable, ENGINE, { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'log'), '');
  const packs = { model: small('Nuevo 5 4B', 'nuevo.gguf', source), previousModel: small('Viejo 4B', 'viejo.gguf') };
  const put = (folder, pack, content = pack.content) => fs.writeFileSync(path.join(folder, pack.file), content);
  if (previous) put(directory, packs.previousModel);
  if (current) put(directory, packs.model);
  const states = [];
  const ai = createLocalAi({ directory, executable, packs, reuse: [tests], onState: state => states.push(state) });
  t.after(() => { ai.stop(); fs.rmSync(root, { recursive: true, force: true }); });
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
  assert.match(model.source, /^https:\/\/huggingface\.co\/unsloth\/Qwen3\.5-4B-GGUF\/resolve\/[0-9a-f]{40}\/$/);
  assert.match(model.hash, /^[0-9a-f]{64}$/);
  assert.deepEqual([...model.args], ['--reasoning', 'off', '--ctx-checkpoints', '4']);
  assert.equal(previousModel.file, 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf', 'el archivo que ya tiene la gente');
});

test('Si ya lo bajaste para la prueba no se descarga: se comprueba, se prepara una vez y se cierra', posix, async t => {
  const { ai, packs, tests, directory, put, ask, log, states } = setup(t, { previous: true });
  put(tests, packs.model);
  assert.equal(ai.getState().upgrade.reuse, true);
  assert.deepEqual(await ai.download(), { ok: true }); // la dirección de descarga no existe: si la usara, fallaría
  assert.ok(states.some(state => state.phase === 'ready' && state.upgrade?.verifying), 'mientras tanto, el de antes sigue listo');
  assert.deepEqual([ai.getState().phase, ai.getState().name, ai.getState().old], ['ready', 'Nuevo 5 4B', { name: 'Viejo 4B', bytes: packs.previousModel.bytes }]);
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
  assert.deepEqual([say({ phase: 'missing' }).button, /2,7 GB/.test(say({ phase: 'missing' }).detail)], ['Cambiar a Qwen3.5', true]);
  assert.match(say({ phase: 'missing', reuse: true }).detail, /no hay que descargar nada/);
  assert.deepEqual(say({ phase: 'downloading', received: model.bytes / 2 }), { detail: 'Descargando Qwen3.5… 50 % de 2,7 GB. Mientras, responde Qwen3 4B.', button: 'Detener' });
  assert.equal(say({ phase: 'failed' }).button, 'Probar otra vez');
  assert.equal(describePack({ phase: 'ready', name: 'Qwen3.5 4B', old: { name: 'Qwen3 4B', bytes: 2.5e9 } }).button, 'Borrar Qwen3 4B');
  assert.equal(describePack({ phase: 'ready', name: 'Qwen3.5 4B' }).button, null);
});
