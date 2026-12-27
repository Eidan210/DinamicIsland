'use strict';

// «Hey Michi» oía la orden, la isla la enseñaba un instante y volvía a la de siempre: la respuesta
// («Focus en marcha.», «No entendí…») solo iba al centro de avisos. Ahora la isla se queda con lo que
// dijiste mientras Michi lo entiende y luego enseña lo que hizo o por qué no pudo.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const hey = require('../main/hey-michi');

const NOW = new Date('2026-12-26T21:00:00-05:00').getTime();
const tick = () => new Promise(resolve => setImmediate(resolve));

function fakeDeps(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hey-respuesta-'));
  const modelDir = path.join(dir, 'models', 'kws', hey.MODEL_NAME);
  fs.mkdirSync(modelDir, { recursive: true });
  for (const name of ['encoder.int8.onnx', 'decoder.onnx', 'joiner.int8.onnx']) fs.writeFileSync(path.join(modelDir, name), '');
  fs.writeFileSync(path.join(modelDir, 'tokens.txt'), 'a 1');
  fs.writeFileSync(path.join(modelDir, 'hey-michi-keywords.txt'), 'hey michi');
  const log = { shown: [], ended: 0, notices: [], focus: [] };
  let capture = null;
  const deps = {
    settings: () => ({ heyMichi: true, heyMichiAi: true }),
    rootDir: dir, userData: () => dir, resourcesPath: () => '',
    sendToHelper: () => {}, onHelperMessage: () => {}, onHelperStatus: () => {}, helperReady: () => true,
    voice: {
      captureCommand: handlers => { capture = handlers; return { ok: true }; },
      finishCommand: () => true,
      cancelCommand: () => false,
      isCapturingCommand: () => Boolean(capture),
      getVoiceState: () => 'idle',
      onVoiceState: () => {},
      showCommandResult: (result) => { log.shown.push(result); return true; },
      endCommand: () => { log.ended += 1; return true; },
    },
    premium: () => true, gamingBusy: () => false,
    sendToRenderer: () => {}, addNotice: n => log.notices.push(n),
    media: () => {}, addTask: () => ({ ok: true }), focus: c => log.focus.push(c),
    askAi: async () => ({ ok: false }),
    readClipboard: () => '', listApps: async () => [], openApp: () => true,
    now: () => NOW, platform: 'win32',
    ...overrides,
  };
  const start = () => { hey._internal.onWake({ event: 'status', listening: true }); hey._internal.onWake({ event: 'detected' }); };
  return { deps, log, dir, start, capture: () => capture };
}

function setup(t, overrides) {
  const fake = fakeDeps(overrides);
  t.after(() => { hey.configureForTests(null); fs.rmSync(fake.dir, { recursive: true, force: true }); });
  hey.configureForTests(fake.deps);
  hey.sync();
  fake.start();
  return fake;
}

test('la isla enseña lo que hizo Michi y lo que dijiste', async (t) => {
  const fake = setup(t);
  fake.capture().onTranscript('Hey Michi pon un focus de 25 minutos');
  await tick();
  assert.deepEqual(fake.log.focus, ['start']);
  assert.deepEqual(fake.log.shown.at(-1), { heard: 'pon un focus de 25 minutos', reply: 'Focus en marcha.', tone: 'ok', card: { kind: 'timer', title: 'Focus en marcha', sub: [] } });
  assert.equal(hey.describe().state, 'reply');
  assert.equal(fake.log.notices.at(-1).text, 'Focus en marcha.', 'también queda en los avisos');
});

test('si no entiende, lo dice en ámbar', async (t) => {
  const fake = setup(t);
  fake.capture().onTranscript('Hey Michi cómprame unas zapatillas rojas');
  await tick(); await tick();
  assert.equal(fake.log.shown.at(-1).tone, 'warn');
  assert.equal(fake.log.shown.at(-1).reply, "No entendí lo que pediste.");
  assert.equal(fake.log.shown.at(-1).heard, "cómprame unas zapatillas rojas", "lo que dijiste va debajo");
});

test('si la IA dice que no hay nada que hacer, Michi dice que eso no lo hace', async (t) => {
  const fake = setup(t, { askAi: async () => ({ ok: true, text: '{"action":"none"}' }) });
  fake.capture().onTranscript('Hey Michi cómprame unas zapatillas rojas');
  await tick(); await tick();
  assert.deepEqual(fake.log.shown.at(-1), { heard: 'cómprame unas zapatillas rojas', reply: 'Eso no lo puedo hacer por voz.', tone: 'warn', card: { kind: 'ok', title: 'Eso no lo puedo hacer por voz', sub: [] } });
});

test('«olvídalo» sí cierra en silencio; «Hey Michi» a secas pide repetir', async (t) => {
  const fake = setup(t);
  fake.capture().onTranscript('Hey Michi olvídalo');
  await tick();
  assert.equal(fake.log.shown.length, 0);
  fake.start();
  fake.capture().onTranscript('Hey Michi.');
  await tick();
  assert.equal(fake.log.shown.at(-1).reply, 'No te oí. Di «Hey Michi» y repite la orden.');
});

test('sin texto no se cierra en silencio', async (t) => {
  const fake = setup(t);
  fake.capture().onTranscript('');
  await tick();
  assert.deepEqual(fake.log.shown.at(-1), { heard: '', reply: 'No te oí. Di «Hey Michi» y repite la orden.', tone: 'warn', card: { kind: 'ok', title: 'No te oí', sub: ['Di «Hey Michi» y repite la orden'] } });
});

test('si la IA falla o no contesta a tiempo, lo dice y vuelve a escuchar', async (t) => {
  const fake = setup(t, { askAi: () => new Promise(() => {}), thinkMaxMs: 30 });
  fake.capture().onTranscript('Hey Michi cuéntame algo del clima');
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(fake.log.shown.at(-1).tone, 'warn');
  assert.match(fake.log.shown.at(-1).reply, /la IA no contestó/);
  assert.equal(hey.describe().state, 'reply', 'antes se quedaba «pensando» para siempre');
});

test('si la IA lanza un error tampoco se queda colgado', async (t) => {
  const fake = setup(t, { askAi: async () => { throw new Error('sin red'); } });
  fake.capture().onTranscript('Hey Michi cuéntame algo del clima');
  await tick(); await tick(); await tick();
  assert.match(fake.log.shown.at(-1).reply, /la IA no contestó/);
});

test('si el micrófono falla a mitad, la isla lo dice', async (t) => {
  const fake = setup(t);
  fake.capture().onError('mic_lost');
  assert.equal(fake.log.shown.at(-1).tone, 'warn');
  assert.match(fake.log.shown.at(-1).reply, /^No pude oírte/);
});

test('con la × se cierra ya y lo que estaba pensando se descarta', async (t) => {
  let answer;
  const fake = setup(t, { askAi: () => new Promise(resolve => { answer = resolve; }) });
  fake.capture().onTranscript('Hey Michi cuéntame algo del clima');
  await tick();
  fake.capture().onDismiss();
  answer({ ok: true, text: '{"action":"answer","text":"Mañana llueve."}' });
  await tick(); await tick();
  assert.equal(fake.log.shown.length, 0, 'no aparece después de cerrarla');
  assert.notEqual(hey.describe().state, 'reply');
});

test('la tarjeta de voz sigue abierta tras la orden y se cierra al terminar', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main', 'voice.js'), 'utf8');
  assert.match(src, /commandHold = \{ heard: shown/);
  assert.match(src, /function showCommandResult/);
  assert.match(src, /setVoiceState\('answer'/);
  const lienzo = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'modules', 'michi-lienzo.js'), 'utf8');
  assert.match(lienzo, /vs === 'answer'\) return \['lienzo', 'heyRespuesta'\]/);
  const M = require('../renderer/vendor/michi-isla.js');
  assert.ok(M.SHAPES.heyRespuesta, 'la isla tiene la tarjeta de la respuesta');
});
