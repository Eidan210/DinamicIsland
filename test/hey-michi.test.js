'use strict';

// Hey Michi: reglas, lista cerrada de acciones, IA de respaldo y el ciclo
// escuchar → oír la orden → responder, con dobles en lugar de Windows.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const core = require('../main/hey-michi-core');
const hey = require('../main/hey-michi');

// 11 de diciembre de 2026, 10:00 en Bogotá.
const NOW = new Date(2026, 11, 11, 10, 0, 0).getTime();

test('reglas: entiende las órdenes comunes sin IA', () => {
  assert.deepEqual(core.parseCommand('Hey Michi, pon la música', { now: NOW }), { action: 'media', command: 'play' });
  assert.deepEqual(core.parseCommand('oye michi pausa la música', { now: NOW }), { action: 'media', command: 'pause' });
  assert.deepEqual(core.parseCommand('siguiente canción', { now: NOW }), { action: 'media', command: 'next' });
  assert.equal(core.parseCommand('qué hora es', { now: NOW }).action, 'time');
  assert.deepEqual(core.parseCommand('Hey Michi, cancela', { now: NOW }), { action: 'none' });
  assert.equal(core.parseCommand('resume lo que copié', { now: NOW }).action, 'summarize');

  const task = core.parseCommand('Hey Michi, crea una tarea: pagar el arriendo del mes de diciembre mañana a las 9 y media de la mañana', { now: NOW });
  assert.equal(task.action, 'task');
  assert.equal(task.text, 'Pagar el arriendo del mes de diciembre');
  assert.equal(task.date, '2026-12-12');
  assert.equal(task.time, '09:30');

  const reminder = core.parseCommand('recuérdame llamar a mamá', { now: NOW });
  assert.equal(reminder.action, 'task');
  assert.equal(reminder.text, 'Llamar a mamá');

  const open = core.parseCommand('abre Teams', { now: NOW });
  assert.equal(open.action, 'open');
  assert.match(open.app, /teams/i);

  assert.equal(core.parseCommand('escríbele a Juan que llego tarde', { now: NOW }), null, 'lo que no encaja va a la IA, no se adivina');
});

test('lista cerrada: solo pasan acciones conocidas y datos limpios', () => {
  assert.equal(core.validateAction({ action: 'send_email', to: 'x@y.com' }), null);
  assert.equal(core.validateAction({ action: 'shell', command: 'del *' }), null);
  assert.equal(core.validateAction({ action: 'media', command: 'volume' }), null);
  assert.equal(core.validateAction({ action: 'task', text: 'x', date: 'mañana' }).date, null);
  const answer = core.validateAction({ action: 'answer', text: '<b>hola</b>\u0007' + 'a'.repeat(600) });
  assert.ok(answer.text.length <= 400);
  assert.doesNotMatch(answer.text, /[<>\u0007]/);
  assert.equal(core.validateAction({ action: 'open', app: 'x' }), null);
  assert.deepEqual(Object.keys(core.ACTIONS).sort(), ['media', 'task', 'focus', 'timer', 'open', 'summarize', 'time', 'answer', 'none', 'window', 'find'].sort());
});

test('IA rápida: el pedido trae la lista de acciones y la respuesta se valida', () => {
  const prompt = core.buildAiPrompt('escríbele a Juan', { now: NOW });
  assert.match(prompt, /JSON/);
  for (const action of ['media', 'task', 'open', 'none']) assert.match(prompt, new RegExp(action));
  assert.deepEqual(core.parseAiAction('Claro: {"action":"media","command":"next"} listo'), { action: 'media', command: 'next' });
  assert.equal(core.parseAiAction('{"action":"send_email","to":"juan@x.com"}'), null);
  assert.equal(core.parseAiAction('no sé'), null);
  assert.ok(core.buildSummaryPrompt('z'.repeat(9000)).length < 5000);
});

test('fin de la orden: para al callar, se rinde si nadie habla', () => {
  const quiet = core.createEndpointer({ noSpeechMs: 1000 });
  assert.equal(quiet.push(0, 0), 'listen');
  assert.equal(quiet.push(0, 1000), 'timeout');

  const talk = core.createEndpointer({ silenceMs: 500 });
  talk.push(0.3, 0);
  assert.equal(talk.push(0.3, 300), 'listen');
  assert.equal(talk.push(0, 600), 'listen');
  assert.equal(talk.push(0, 801), 'stop');
});

test('fin de la orden: funciona con el micrófono bajito y con música de fondo', () => {
  const bajito = core.createEndpointer();
  let at = 0;
  const feed = (endpointer, level, ms) => { let verdict = 'listen'; for (const end = at + ms; at < end && verdict === 'listen'; at += 50) verdict = endpointer.push(level, at); return verdict; };
  assert.equal(feed(bajito, 0.002, 500), 'listen');
  assert.equal(feed(bajito, 0.03, 900), 'listen', 'antes 0,03 no llegaba al umbral y se rendía');
  assert.equal(bajito.spoke, true);
  assert.equal(feed(bajito, 0.002, 1500), 'stop');

  const conMusica = core.createEndpointer();
  at = 0;
  feed(conMusica, 0.06, 1200);
  assert.equal(feed(conMusica, 0.5, 1000), 'listen');
  const stopped = at;
  assert.equal(feed(conMusica, 0.06, 3000), 'stop', 'la música que sigue sonando no cuenta como hablar');
  assert.ok(at - stopped <= 1400);
});

test('la orden llega entera aunque se diga de corrido: se quita «Hey Michi» como lo escriba el modelo', () => {
  // Lo que de verdad escribió Parakeet con cinco voces en español.
  const cases = {
    'Eimichi, pon música.': 'pon música.', 'Hey Mittie, ¿qué hora es?': 'qué hora es?', 'Keimichi abre el navegador.': 'abre el navegador.',
    'Kane Michi abre el navegador.': 'abre el navegador.', 'Key miksi, qué hora es.': 'qué hora es.', '¿Qué mixi que hora es?': 'que hora es?',
    'Emitzi pausa la canción.': 'pausa la canción.', 'Em Miki pausa la canción.': 'pausa la canción.', 'ahora, Eimchi siguiente canción.': 'siguiente canción.',
    'Estoy ocupado ahora. E Imichi pausa la canción.': 'pausa la canción.', 'Hey Michi.': '', 'Hey, abre Spotify': 'abre Spotify',
    'crea una tarea: llamar a Mónica': 'crea una tarea: llamar a Mónica',
  };
  for (const [heard, order] of Object.entries(cases)) assert.equal(core.trimWake(heard).replace(/^¿/, ''), order, heard);
  assert.deepEqual(core.parseCommand(core.trimWake('Ei mixi con música.'), { now: NOW }), { action: 'media', command: 'play' });
});

test('palabras clave con fonemas: más formas y umbral más bajo cuanto más sensible', () => {
  const tokens = ['AH0', 'EY1', 'M', 'IY1', 'IH1', 'IY0', 'T', 'CH', 'JH', 'K', 'D', 'h', 'ēi', 'm', 'ǐ', 'q'].map((t, i) => `${t} ${i}`).join('\n');
  assert.equal(core.isPhonetic(tokens), true);
  assert.equal(core.isPhonetic('▁HE 1\nY 2'), false);
  const [low, normal, high] = ['low', 'normal', 'high'].map(level => core.phoneticLines(tokens, level));
  assert.ok(low.length < normal.length && normal.length < high.length);
  assert.ok(normal.includes('AH0 M IY1 T IY0 :2 #0.12 @HEY_MICHI'));
  assert.ok(normal.includes('h ēi m ǐ q ǐ :2 #0.12 @HEY_MICHI'));
  assert.ok(!normal.some(line => line.startsWith('g ')), 'sin el fonema en el modelo no se escribe');
  assert.deepEqual(core.phoneticLines(tokens, 'rara'), normal);
});

test('palabras clave: se escriben con los tokens del modelo', () => {
  const tokensText = ['<blk> 0', '▁HE 1', 'Y 2', '▁MI 3', 'CHI 4', '▁HI 5', 'M 6', 'I 7', 'T 8', 'E 9', '▁ 10', 'C 11', 'H 12'].join('\n');
  assert.deepEqual(core.tokenizePhrase('HEY MICHI', core.readTokens(tokensText)), ['▁HE', 'Y', '▁MI', 'CHI']);
  const lines = core.keywordLines(tokensText, { score: 1.5, threshold: 0.25 });
  assert.ok(lines.some(line => line.startsWith('▁HE Y ▁MI CHI :1.5 #0.25 @')));
});

test('abrir apps: elige la app del menú Inicio y no un instalador', () => {
  const apps = [
    { name: 'Microsoft Teams', appId: 'MSTeams_8wekyb3d8bbwe!MSTeams' },
    { name: 'Teams Setup', appId: 'Setup.Teams' },
    { name: 'Spotify', appId: 'Spotify.exe' },
  ];
  assert.equal(core.matchApp('teams', apps).name, 'Microsoft Teams');
  assert.equal(core.matchApp('spotify', apps).name, 'Spotify');
  assert.equal(core.matchApp('photoshop', apps), null);
});

function fakeDeps(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hey-michi-'));
  const modelDir = path.join(dir, 'models', 'kws', hey.MODEL_NAME);
  fs.mkdirSync(modelDir, { recursive: true });
  for (const name of ['encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx', 'decoder-epoch-12-avg-2-chunk-16-left-64.onnx', 'joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx']) {
    fs.writeFileSync(path.join(modelDir, name), '');
  }
  fs.writeFileSync(path.join(modelDir, 'tokens.txt'), ['▁HE 1', 'Y 2', '▁MI 3', 'CHI 4', '▁HI 5', '▁ 6', 'M 7', 'I 8', 'T 9', 'E 10', 'C 11', 'H 12'].join('\n'));
  const log = { helper: [], notices: [], media: [], tasks: [], focus: [], renderer: [], ai: [] };
  let capture = null;
  const settings = { heyMichi: true, heyMichiAi: true, heyMichiSensitivity: 'normal', heyMichiModelDir: '' };
  const deps = {
    settings: () => settings,
    rootDir: dir,
    userData: () => dir,
    resourcesPath: () => '',
    sendToHelper: line => log.helper.push(line),
    onHelperMessage: () => {},
    onHelperStatus: () => {},
    helperReady: () => true,
    voice: {
      captureCommand: handlers => { capture = handlers; return { ok: true }; },
      finishCommand: () => true,
      cancelCommand: () => { const c = capture; capture = null; c?.onError('cancelled'); return Boolean(c); },
      isCapturingCommand: () => Boolean(capture),
      getVoiceState: () => 'idle',
      onVoiceState: () => {},
    },
    premium: () => true,
    gamingBusy: () => false,
    sendToRenderer: (channel, data) => log.renderer.push([channel, data]),
    addNotice: notice => log.notices.push(notice),
    media: command => log.media.push(command),
    addTask: task => { log.tasks.push(task); return { ok: true }; },
    focus: command => log.focus.push(command),
    askAi: async prompt => { log.ai.push(prompt); return { ok: false }; },
    readClipboard: () => '',
    listApps: async () => [{ name: 'Spotify', appId: 'Spotify.exe' }],
    openApp: () => true,
    now: () => NOW,
    platform: 'win32',
    ...overrides,
  };
  return { deps, log, settings, dir, transcript: text => capture.onTranscript(text), level: (value, at) => capture.onLevel(value, at) };
}

test('ciclo: escucha, oye la orden, la cumple y vuelve a escuchar', async (t) => {
  const fake = fakeDeps();
  t.after(() => { hey.configureForTests(null); fs.rmSync(fake.dir, { recursive: true, force: true }); });
  hey.configureForTests(fake.deps);

  hey.sync();
  assert.match(fake.log.helper.at(-1), /^wake start \{/);
  const options = JSON.parse(fake.log.helper.at(-1).slice('wake start '.length));
  assert.match(options.encoder, /int8\.onnx$/);
  assert.ok(fs.readFileSync(options.keywords, 'utf8').includes('▁HE Y ▁MI CHI'));
  assert.equal(hey.describe().state, 'starting');

  hey._internal.onWake({ event: 'status', listening: true });
  assert.equal(hey.describe().state, 'listening');

  hey._internal.onWake({ event: 'detected', keyword: 'HEY_MICHI' });
  assert.equal(hey.describe().state, 'hearing');

  fake.transcript('Hey Michi, siguiente canción');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(fake.log.media, ['next']);
  assert.equal(hey.describe().state, 'reply');
  assert.equal(fake.log.notices.at(-1).key, 'hey-michi');
  assert.equal(fake.log.ai.length, 0, 'una orden con regla no pasa por la IA');
});

test('ciclo: la IA solo puede elegir acciones de la lista', async (t) => {
  const fake = fakeDeps({ askAi: async () => ({ ok: true, text: '{"action":"send_email","to":"jefe@empresa.com"}' }) });
  t.after(() => { hey.configureForTests(null); fs.rmSync(fake.dir, { recursive: true, force: true }); });
  hey.configureForTests(fake.deps);
  hey._internal.startCommand();
  fake.transcript('mándale un correo a mi jefe');
  await new Promise(resolve => setImmediate(resolve));
  assert.match(hey.describe().reply, /No entendí/);
  assert.equal(fake.log.media.length + fake.log.tasks.length, 0);
});

test('ciclo: sin IA activada no se consulta a ninguna IA', async (t) => {
  const fake = fakeDeps();
  fake.settings.heyMichiAi = false;
  t.after(() => { hey.configureForTests(null); fs.rmSync(fake.dir, { recursive: true, force: true }); });
  hey.configureForTests(fake.deps);
  hey._internal.startCommand();
  fake.transcript('cuéntame un chiste');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fake.log.ai.length, 0);
});

test('ciclo: crear tarea, Focus y abrir apps', async (t) => {
  const fake = fakeDeps();
  t.after(() => { hey.configureForTests(null); fs.rmSync(fake.dir, { recursive: true, force: true }); });
  hey.configureForTests(fake.deps);
  assert.match(await hey.run({ action: 'task', text: 'Comprar pan', date: '2026-12-12', time: '08:00' }), /Tarea creada: Comprar pan/);
  assert.deepEqual(fake.log.tasks[0], { text: 'Comprar pan', date: '2026-12-12', dueTime: '08:00' });
  assert.equal(await hey.run({ action: 'focus', command: 'start' }), 'Focus en marcha.');
  assert.deepEqual(fake.log.focus, ['start']);
  assert.equal(await hey.run({ action: 'open', app: 'spotify' }), 'Abriendo Spotify.');
  assert.match(await hey.run({ action: 'open', app: 'photoshop' }), /No encontré/);
  assert.equal(await hey.run({ action: 'borrar_todo' }), 'Eso no lo puedo hacer por voz.');
  assert.equal(await hey.run({ action: 'summarize' }), 'No tienes texto copiado.');
});

test('ciclo: Esc descarta la orden y vuelve a escuchar', async (t) => {
  const fake = fakeDeps();
  t.after(() => { hey.configureForTests(null); fs.rmSync(fake.dir, { recursive: true, force: true }); });
  hey.configureForTests(fake.deps);
  hey._internal.startCommand();
  fake.deps.voice.cancelCommand();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(['idle', 'starting'].includes(hey.describe().state));
  assert.equal(fake.log.notices.length, 0);
});

test('se pausa en modo juego, sin Premium y con el interruptor apagado', (t) => {
  let gaming = false;
  let premium = true;
  const fake = fakeDeps({ gamingBusy: () => gaming, premium: () => premium });
  t.after(() => { hey.configureForTests(null); fs.rmSync(fake.dir, { recursive: true, force: true }); });
  hey.configureForTests(fake.deps);
  hey.sync();
  hey._internal.onWake({ event: 'status', listening: true });
  assert.equal(hey.describe().state, 'listening');

  gaming = true;
  hey.sync();
  assert.equal(fake.log.helper.at(-1), 'wake stop');
  assert.deepEqual([hey.describe().state, hey.describe().reason], ['paused', 'gaming']);

  gaming = false;
  premium = false;
  hey.sync();
  assert.equal(hey.describe().reason, 'premium');

  premium = true;
  fake.settings.heyMichi = false;
  hey.sync();
  assert.deepEqual([hey.describe().state, hey.describe().reason], ['off', 'disabled']);
});

test('sin modelo no abre el micrófono y lo dice', (t) => {
  const fake = fakeDeps();
  t.after(() => { hey.configureForTests(null); fs.rmSync(fake.dir, { recursive: true, force: true }); });
  fs.rmSync(path.join(fake.dir, 'models'), { recursive: true, force: true });
  hey.configureForTests(fake.deps);
  hey.sync();
  assert.equal(fake.log.helper.length, 0);
  assert.equal(hey.describe().reason, 'model');
  assert.equal(hey.describe().modelReady, false);
});

test('quien tenía el modelo antiguo recibe el nuevo solo, una vez y con Hey Michi encendido', async (t) => {
  const asked = [];
  const fake = fakeDeps({ installModel: async (base) => { asked.push(base); throw new Error('sin red'); } });
  t.after(() => { hey.configureForTests(null); fs.rmSync(fake.dir, { recursive: true, force: true }); });
  const kws = path.join(fake.dir, 'models', 'kws');
  const old = path.join(kws, 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01');
  fs.rmSync(path.join(kws, hey.MODEL_NAME), { recursive: true });
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'tokens.txt'), 'A 1');
  hey.configureForTests(fake.deps);
  fake.settings.heyMichi = false;
  hey.sync();
  assert.deepEqual(asked, []);
  fake.settings.heyMichi = true;
  hey.sync();
  hey.sync();
  await new Promise(resolve => setTimeout(resolve, 5));
  hey.sync();
  assert.deepEqual(asked, [kws], 'si falla no insiste en bucle');
});

test('conexiones: ajustes, canales, ayudante y isla', () => {
  const config = read('main/config.js');
  for (const key of ['heyMichi:', 'heyMichiAi:', 'heyMichiSpeak:', 'heyMichiSensitivity:', 'heyMichiModelDir:']) assert.ok(config.includes(key), key);
  assert.match(config, /heyMichi: false/, 'Hey Michi viene apagado');
  const ipc = read('main/ipc.js');
  assert.match(ipc, /onRendererRequest\('hey:status'[\s\S]*?\{ casa: true \}/);
  assert.match(ipc, /onRendererRequest\('hey:download-model'[\s\S]*?\{ casa: true \}/);
  assert.match(read('main/bridge.js'), /'hey:state'/);
  assert.match(read('preload.js'), /heyMichi: \{[\s\S]*?hey:status[\s\S]*?hey:download-model[\s\S]*?hey:state/);
  assert.match(read('main.js'), /initHeyMichi\(\)/);
  assert.match(read('helpers/WinHelper/Program.cs'), /WakeModule\.TryRunCommand/);
  assert.match(read('helpers/WinHelper/WinHelper.csproj'), /org\.k2fsa\.sherpa\.onnx/);
  const wake = read('helpers/WinHelper/WakeModule.cs');
  assert.match(wake, /IsMicrophoneAllowed/);
  assert.match(wake, /KeywordSpotter/);
  assert.match(read('renderer/index.html'), /id="status-hey"/);
  assert.match(read('renderer/index.html'), /hey-michi\.css/);
  assert.match(read('renderer/modules/main.js'), /initHeyMichi\(\)/);
  const casa = read('renderer/casa-clawd.html');
  for (const key of ['heyMichi', 'heyMichiAi', 'heyMichiSpeak', 'heyMichiSensitivity', 'heyMichiModelDir']) assert.match(casa, new RegExp(`data-key="${key}"`));
  assert.match(read('THIRD_PARTY_NOTICES.md'), /sherpa-onnx/);
});
