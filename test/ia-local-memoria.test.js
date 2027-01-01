'use strict';

// La memoria del motor local: se reserva la justa para cada pregunta y se suelta al terminar.
// El motor de mentira es un servidor HTTP de verdad que se comporta como llama-server.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createLocalAi, contextFor, estimateTokens, KEEP, model } = require('../main/local-ai');

const user = content => [{ role: 'system', content: 'Eres Michi.' }, { role: 'user', content }];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, ms = 4000) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('no llegó a pasar'); await wait(10); }
}

test('Se reserva el contexto más pequeño en el que cabe la pregunta y su respuesta', () => {
  assert.equal(contextFor(user('¿Por qué el cielo es azul?')), 2048);
  const history = 'Usuario: cuéntame algo del mar. Asistente: el mar cubre casi toda la Tierra.\n\n';
  assert.equal(contextFor(user(history.repeat(60))), 4096);
  assert.equal(contextFor(user(history.repeat(150))), 8192); // 12 000 caracteres: lo más largo que manda el chat
  assert.equal(contextFor(user('x'.repeat(200_000))), 8192, 'nunca pide más que antes');
  assert.equal(contextFor(user('corta'), { maxTokens: 1400 }), 2048);
  assert.equal(contextFor(user('corta'), { maxTokens: 2000 }), 4096);
  assert.equal(contextFor([{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:' } }, { type: 'text', text: '¿Qué es esto?' }] }], { vision: true, maxTokens: 600 }), 4096);
});

test('El cálculo de tokens nunca se queda corto con los textos medidos en el propio modelo', () => {
  // letras por token que dio Qwen3 4B (llama-server b12758) con cada tipo de texto
  const measured = [
    ['La isla de Michi muestra la hora, la música y los avisos. '.repeat(20), 3.14],
    [Array.from({ length: 300 }, (_, i) => (i * 7919) % 100003).join(' '), 1.0],
    ['天空为什么是蓝色的因为空气中的分子散射蓝光多于红光'.repeat(10), 1.39],
    ['आसमान नीला क्यों है? क्योंकि हवा के अणु नीली रोशनी बिखेरते हैं। '.repeat(10), 1.07],
    ['{}[]();=>!==&&||<>/\\"\'`~@#$%^*+-_.,:?'.repeat(10), 1.76],
    [Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 7919 + (i >> 3) * 31) & 255)).toString('base64'), 1.36],
    ['😀🎧🐱🔥✨'.repeat(20), 1.62],
  ];
  for (const [text, lettersPerToken] of measured) {
    const real = text.length / lettersPerToken;
    assert.ok(estimateTokens(text) * 1.1 >= real, `${text.slice(0, 20)}…: ${estimateTokens(text)} frente a ${Math.round(real)}`);
  }
});

// ---------------------------------------------------------------------------

// Sin tarjeta dedicada, donde el sitio sale de la RAM. Con ella se abre entero (test/velocidad-ia-local.test.js).
const ENGINE = `#!/usr/bin/env node
const http = require('node:http'), fs = require('node:fs');
const arg = name => process.argv[process.argv.indexOf(name) + 1];
const log = line => fs.appendFileSync(process.env.MICHI_ENGINE_LOG, JSON.stringify(line) + '\\n');
if (process.argv.includes('--list-devices')) { console.log('Available devices:\\n  Vulkan0: Intel(R) UHD Graphics (16000 MiB, 15000 MiB free)'); process.exit(); }
const context = Number(arg('--ctx-size'));
log({ start: context, cacheRam: arg('--cache-ram'), pid: process.pid });
http.createServer((req, res) => {
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: arg('--alias') }] }));
  let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
    const { messages } = JSON.parse(body); const text = messages.at(-1).content;
    log({ ask: text.slice(0, 20), context });
    if (text.startsWith('NO CABE') && context < 8192) { res.statusCode = 400; return res.end('{}'); }
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hola ' + context } }] }) + '\\n\\n');
    setTimeout(() => res.end('data: [DONE]\\n\\n'), text.startsWith('lenta') ? 250 : 5);
  });
}).listen(Number(arg('--port')), '127.0.0.1');
`;

function setup(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-motor-'));
  const executable = path.join(directory, 'llama-server');
  const log = path.join(directory, 'log');
  fs.writeFileSync(executable, ENGINE, { mode: 0o755 });
  fs.writeFileSync(log, '');
  fs.closeSync(fs.openSync(path.join(directory, model.file), 'w'));
  fs.truncateSync(path.join(directory, model.file), model.bytes); // hueco: no ocupa disco
  process.env.MICHI_ENGINE_LOG = log;
  const clock = { shift: 0 };
  let released = 0;
  const ai = createLocalAi({ directory, executable, onRelease: () => { released += 1; }, now: () => Date.now() + clock.shift });
  t.after(() => { ai.stop(); fs.rmSync(directory, { recursive: true, force: true }); });
  const events = () => fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  const ask = async (content, options) => { let reply = ''; await ai.generate(user(content), chunk => { reply += chunk; }, new AbortController().signal, options); return reply; };
  return { ai, ask, events, starts: () => events().filter(e => e.start).map(e => e.start), released: () => released };
}
const posix = { skip: process.platform === 'win32' };

test('El motor arranca con lo justo, crece solo si hace falta y no guarda copias en la RAM', posix, async t => {
  const { ai, ask, events, starts } = setup(t);
  ai.setSectionOpen(true);
  assert.equal(await ask('hola'), 'Hola 2048');
  assert.equal(await ask('otra corta', { section: true }), 'Hola 2048');
  assert.deepEqual(starts(), [2048], 'la segunda pregunta usa el mismo motor');
  assert.equal(await ask('Usuario: cuéntame algo del mar y de los barcos. '.repeat(100), { section: true }), 'Hola 4096');
  assert.equal(await ask('corta de nuevo', { section: true }), 'Hola 4096', 'no se cierra por preguntar algo más corto');
  assert.deepEqual(starts(), [2048, 4096]);
  assert.equal(events()[0].cacheRam, '0');
});

test('Si el motor dice que no cabe, se reabre una vez con todo el contexto antes de dar error', posix, async t => {
  const { ask, starts } = setup(t);
  assert.equal(await ask('NO CABE pese al margen'), 'Hola 8192');
  assert.deepEqual(starts(), [2048, 8192]);
});

test('Con la IA cerrada el motor se suelta al terminar; si la cierras después, también', posix, async t => {
  const { ai, ask, released } = setup(t);
  await ask('hola', { section: true });
  assert.ok(ai.pid());
  await until(() => !ai.pid(), KEEP.closed + 1500);
  assert.equal(released(), 1);

  ai.setSectionOpen(true);
  await ask('hola', { section: true });
  await wait(KEEP.closed + 300);
  assert.ok(ai.pid(), 'con la IA abierta espera por si preguntas otra vez');
  ai.setSectionOpen(false);
  await until(() => !ai.pid(), KEEP.closed + 1500);
});

test('Los usos seguidos lo mantienen abierto aunque cierres la IA', posix, async t => {
  const { ai, ask } = setup(t);
  ai.setSectionOpen(true);
  await ask('traduce esto', { keepWarmMs: 90_000 });
  await ask('hola', { section: true });
  ai.setSectionOpen(false);
  await wait(KEEP.closed + 400);
  assert.ok(ai.pid());
});

test('Al escribir, el motor se abre antes de enviar y la pregunta usa ese mismo', posix, async t => {
  const { ai, ask, starts } = setup(t);
  assert.equal(ai.warm(user('hola')), false, 'con la IA cerrada no se abre nada');
  ai.setSectionOpen(true);
  assert.equal(ai.warm(user('hol')), true);
  assert.equal(ai.warm(user('hola')), false, 'mientras se abre no se abre otro');
  assert.equal(await ask('hola', { section: true }), 'Hola 4096');
  assert.deepEqual(starts(), [4096], 'el chat abre con sitio para una charla');

  // escribir algo largo lo prepara ya con más contexto
  assert.equal(ai.warm(user('Usuario: cuéntame algo del mar y de los barcos. '.repeat(240))), true);
  await until(() => starts().length === 2);
  ai.setSectionOpen(false); // cerraste sin enviar
  await until(() => !ai.pid(), KEEP.closed + 1500);
});

test('Mientras responde, cerrar la IA no corta la respuesta ni deja el motor abierto', posix, async t => {
  const { ai, ask } = setup(t);
  ai.setSectionOpen(true);
  const reply = ask('lenta por favor', { section: true });
  await until(() => ai.pid());
  ai.setSectionOpen(false);
  assert.equal(await reply, 'Hola 4096');
  await until(() => !ai.pid(), KEEP.closed + 1500);
});

test('Una pregunta que falla antes de empezar no deja el motor abierto para siempre', posix, async t => {
  const { ai, ask } = setup(t);
  await ask('hola', { section: true });
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(ai.generate(user('x'), () => {}, cancelled.signal, { section: true }));
  await until(() => !ai.pid(), KEEP.closed + 1500);
});
