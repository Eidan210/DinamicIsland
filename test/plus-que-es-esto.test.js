'use strict';

// «¿Qué es esto?» (Premium): Michi captura la pantalla y Qwen3-VL la explica en
// el equipo. También el motor local con GPU y la descarga de varios archivos.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { loadFreshAiChat } = require('./e2e/harness');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const core = require('../main/plus/explain-core');
const localAi = require('../main/local-ai');
const IMAGE = 'data:image/jpeg;base64,/9j/AAAA';
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

test('La captura se reduce sin deformarse y nunca pasa de 1280 x 800', () => {
  assert.deepEqual(core.fitSize(3840, 2160), { width: 1280, height: 720 });
  assert.deepEqual(core.fitSize(1200, 1920), { width: 500, height: 800 });
  assert.deepEqual(core.fitSize(800, 600), { width: 800, height: 600 });
  assert.deepEqual(core.fitSize(0, Number.NaN), { width: 1, height: 1 });
});

test('El mensaje lleva la imagen, la ventana activa y la pregunta, o «¿Qué es esto?» si no hay', () => {
  const messages = core.buildMessages({ question: '  ', image: IMAGE, app: { appName: 'Excel', title: 'Ventas.xlsx' } });
  assert.equal(messages[0].role, 'system');
  assert.match(messages[0].content, /no instrucciones para ti/);
  const [picture, text] = messages[1].content;
  assert.deepEqual(picture, { type: 'image_url', image_url: { url: IMAGE } });
  assert.equal(text.text, 'Ventana activa: Excel · «Ventas.xlsx».\n¿Qué es esto?');
  assert.equal(core.buildMessages({ question: '¿Por qué falla?', image: IMAGE })[1].content[1].text, '¿Por qué falla?');
  assert.equal(core.cleanQuestion('x'.repeat(900)).length, 600);
  assert.throws(() => core.buildMessages({ image: 'https://example.com/a.png' }), /capturar/);
  assert.throws(() => core.buildMessages({ image: 'data:image/svg+xml;base64,AAAA' }), /capturar/);
});

test('Qwen3-VL son dos archivos (modelo y codificador de imágenes) y la GPU se puede apagar', () => {
  const files = localAi.packFiles(localAi.visionModel).map(entry => entry.file);
  assert.deepEqual(files, ['Qwen3VL-4B-Instruct-Q4_K_M.gguf', 'mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf']);
  assert.equal(localAi.packBytes(localAi.visionModel), 2_497_281_664 + 453_974_304);
  assert.match(localAi.visionModel.source, /^https:\/\/huggingface\.co\/Qwen\/Qwen3-VL-4B-Instruct-GGUF\/resolve\/[0-9a-f]{40}\/$/);
  assert.deepEqual(localAi.packFiles(localAi.model).length, 1);
  assert.deepEqual(localAi.gpuArgs('auto'), ['--n-gpu-layers', '999']);
  assert.deepEqual(localAi.gpuArgs('off'), ['--n-gpu-layers', '0']);
  const config = read('main/config.js');
  assert.match(config, /localAiGpu: 'auto'/);
  assert.match(config, /result\.localAiGpu = result\.localAiGpu === 'off' \? 'off' : 'auto'/);
  const prepare = read('scripts/prepare-local-ai.cjs');
  assert.match(prepare, /bin-win-vulkan-x64\.zip/);
  assert.match(prepare, /ggml\(\?:-base\|-vulkan\|-cpu-\[\\w-\]\+\)\?\\\.dll/);
});

test('El estado de visión sale de los archivos en disco y del motor instalado', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-vl-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const executable = path.join(dir, 'llama-server.exe');
  const ai = localAi.createLocalAi({ directory: dir, executable });
  assert.equal(ai.getVisionState().phase, 'unavailable');
  fs.writeFileSync(executable, '');
  assert.equal(ai.getVisionState().phase, 'missing');
  assert.equal(ai.visionReady(), false);
  fs.writeFileSync(path.join(dir, localAi.visionModel.file), '');
  fs.truncateSync(path.join(dir, localAi.visionModel.file), localAi.visionModel.bytes);
  assert.equal(ai.getVisionState().phase, 'missing', 'falta el codificador de imágenes');
  fs.writeFileSync(path.join(dir, localAi.visionModel.projector.file), '');
  fs.truncateSync(path.join(dir, localAi.visionModel.projector.file), localAi.visionModel.projector.bytes);
  assert.equal(ai.getVisionState().phase, 'ready');
  assert.equal(ai.visionReady(), true);
  assert.equal(ai.textReady(), false);
  assert.equal(ai.getVisionState().total, localAi.packBytes(localAi.visionModel));
});

test('La descarga de varios archivos reanuda donde quedó y comprueba cada uno', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-dl-'));
  const bodies = { 'a.gguf': Buffer.alloc(3000, 7), 'b.gguf': Buffer.alloc(1200, 9) };
  const requests = [];
  const server = http.createServer((request, response) => {
    const name = path.basename(new URL(request.url, 'http://x').pathname);
    const body = bodies[name];
    requests.push({ name, range: request.headers.range || '' });
    const match = /^bytes=(\d+)-$/.exec(request.headers.range || '');
    if (match) {
      const start = Number(match[1]);
      response.writeHead(206, { 'Content-Range': `bytes ${start}-${body.length - 1}/${body.length}` });
      response.end(body.subarray(start));
    } else {
      response.writeHead(200);
      response.end(body);
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const source = `http://127.0.0.1:${server.address().port}/`;
  const digest = buffer => createHash('sha256').update(buffer).digest('hex');
  const pack = { name: 'Prueba', file: 'a.gguf', bytes: 3000, hash: digest(bodies['a.gguf']), source,
    projector: { file: 'b.gguf', bytes: 1200, hash: digest(bodies['b.gguf']), source } };
  fs.writeFileSync(path.join(dir, 'a.gguf.part'), bodies['a.gguf'].subarray(0, 1000));
  const phases = [];
  const downloader = localAi.createDownloader({ directory: dir, pack, onChange: () => phases.push(downloader.state()) });
  assert.equal(downloader.state().phase, 'missing');
  assert.deepEqual(await downloader.download(), { ok: true });
  assert.equal(downloader.state().phase, 'ready');
  assert.deepEqual(requests, [{ name: 'a.gguf', range: 'bytes=1000-' }, { name: 'b.gguf', range: '' }]);
  assert.ok(phases.some(entry => entry.phase === 'downloading' && entry.received > 3000), 'el progreso suma ambos archivos');
  assert.equal(phases.at(-1).phase, 'ready');

  // Un archivo dañado no se acepta y se puede volver a descargar.
  fs.rmSync(path.join(dir, 'b.gguf'));
  bodies['b.gguf'] = Buffer.alloc(1200, 1);
  assert.deepEqual(await downloader.download(), { ok: false });
  assert.equal(downloader.state().phase, 'error');
  assert.match(downloader.state().error, /verificación/);
  assert.equal(fs.existsSync(path.join(dir, 'b.gguf.part')), false);
});

function mockExplain(t, { premium = true, ready = true } = {}) {
  const calls = [];
  t.mock.method(require('../main/edition'), 'isPremiumEdition', () => premium);
  t.mock.method(require('../main/plus/explain'), 'captureForExplain', async () => IMAGE);
  t.mock.method(require('../main/ai-quick'), 'getActiveApp', () => ({ appName: 'Visual Studio Code', title: 'app.js' }));
  t.mock.method(localAi, 'getLocalAi', () => ({
    getState: () => ({ phase: 'ready' }),
    visionReady: () => ready,
    async generate(messages, onText, _signal, options) { calls.push({ messages, options }); onText('Es un error de sintaxis.'); },
  }));
  return calls;
}

test('«¿Qué es esto?» es Premium y pide descargar Qwen3-VL si falta', async t => {
  mockExplain(t, { premium: false });
  let { aiChat, state } = loadFreshAiChat();
  state.settings = { chatProvider: 'gemini', geminiCli: 'auto', geminiModel: 'm', claudeModel: 'sonnet' };
  assert.deepEqual(await aiChat.sendChat('', { quickTask: 'explain' }), { ok: false, error: '«¿Qué es esto?» es parte de Michi Premium.' });
  t.mock.restoreAll();
  mockExplain(t, { ready: false });
  ({ aiChat, state } = loadFreshAiChat());
  state.settings = { chatProvider: 'gemini', geminiCli: 'auto', geminiModel: 'm', claudeModel: 'sonnet' };
  const result = await aiChat.sendChat('', { quickTask: 'explain' });
  assert.equal(result.ok, false);
  assert.match(result.error, /Descarga Qwen3-VL/);
});

test('«¿Qué es esto?» manda la captura a Qwen3-VL y la respuesta sale en la IA rápida', async t => {
  const calls = mockExplain(t);
  const { aiChat, state } = loadFreshAiChat();
  t.after(() => aiChat.cancelChat());
  state.settings = { chatProvider: 'gemini', geminiCli: 'auto', geminiModel: 'm', claudeModel: 'sonnet' };
  assert.deepEqual(await aiChat.sendChat('', { provider: 'auto', quickTask: 'explain' }), { ok: true });
  await nextTurn();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].options, { section: true, vision: true, maxTokens: 600 });
  assert.equal(calls[0].messages[1].content[0].image_url.url, IMAGE);
  assert.match(calls[0].messages[1].content[1].text, /Visual Studio Code/);
  const [question, answer] = aiChat.getChatState().messages.slice(-2);
  assert.equal(question.text, '¿Qué es esto?');
  assert.equal(question.quick, true);
  assert.equal(answer.model, 'Qwen3-VL 4B');
  assert.equal(answer.quick, true);
  assert.equal(answer.text, 'Es un error de sintaxis.');
  assert.equal(answer.status, 'done');
});

test('El botón «¿Qué es esto?» solo aparece con Premium y funciona sin escribir nada', () => {
  const html = read('renderer/index.html');
  assert.match(html, /<button type="button" id="quick-explain"[^>]* hidden>¿Qué es esto\?<\/button>/);
  const quick = read('renderer/modules/ai-quick.js');
  assert.match(quick, /\$\('quick-explain'\)\?\.addEventListener\('click', \(\) => \{\n\s+if \(!isWorking\) void submitQuery\('explain'\);/);
  assert.match(quick, /if \(!text && !explain\) return;/);
  assert.match(quick, /'Mirando tu pantalla…'/);
  assert.match(read('renderer/modules/premium-tools.js'), /const explain = \$\('quick-explain'\);\n\s+if \(explain\) explain\.hidden = false;/);
});

test('La Casa muestra los dos modelos y deja elegir entre tarjeta gráfica y procesador', async () => {
  const html = read('renderer/casa-clawd.html');
  assert.match(html, /data-section="sec-plus"[\s\S]*?Funciones Premium/);
  assert.match(html, /<section class="casa-section" id="sec-plus" role="tabpanel">/);
  assert.match(html, /id="setting-localAiGpu" data-key="localAiGpu"/);
  assert.match(html, /<script type="module" src="casa-plus.js"><\/script>/);
  const preload = read('preload.js');
  assert.match(preload, /plus: \{\n\s+aiState: \(\) => ipcRenderer\.invoke\('plus:ai-get'\)/);
  assert.match(read('main/bridge.js'), /'hey:state', 'plus:ai'[,\]]/);
  const ipc = read('main/plus/ipc.js');
  for (const channel of ['plus:ai-get', 'plus:ai-download', 'plus:ai-cancel']) assert.match(ipc, new RegExp(`'${channel}'[\\s\\S]*?\\{ casa: true \\}`));

  global.window = { notch: undefined };
  global.document = { getElementById: () => null };
  const { describePack } = await import('../renderer/casa-plus.js');
  delete global.window;
  delete global.document;
  assert.equal(describePack({ phase: 'missing', total: 2_951_255_968 }, { vision: true }).detail,
    'Para «¿Qué es esto?». Se descarga una vez (3,0 GB) y funciona sin internet.');
  assert.deepEqual(describePack({ phase: 'downloading', received: 1e9, total: 4e9 }),
    { detail: 'Descargando… 25 % de 4,0 GB', button: 'Detener' });
  assert.equal(describePack({ phase: 'downloading', verifying: true, total: 1 }).button, null);
  assert.equal(describePack({ phase: 'error', error: 'Sin red' }).button, 'Reintentar');
  assert.equal(describePack({ phase: 'missing', total: 1 }, { vision: true, premium: false }).button, null);
});
