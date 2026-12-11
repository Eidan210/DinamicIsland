'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');

const model = Object.freeze({
  name: 'Qwen3 4B Instruct',
  file: 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
  bytes: 2_497_281_120,
  hash: '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597',
  source: 'https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/a06e946bb6b655725eafa393f4a9745d460374c9/',
});

// Visión local (Premium · «¿Qué es esto?»): Qwen3-VL 4B, Apache 2.0, de la cuenta
// oficial de Qwen. Son dos archivos: el modelo y el codificador de imágenes (mmproj).
const QWEN_VL = 'https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/resolve/1cd86afb9a95c410a6038ab3b40d8b578c892266/';
const visionModel = Object.freeze({
  name: 'Qwen3-VL 4B',
  file: 'Qwen3VL-4B-Instruct-Q4_K_M.gguf',
  bytes: 2_497_281_664,
  hash: '66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a',
  source: QWEN_VL,
  projector: Object.freeze({
    file: 'mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf',
    bytes: 453_974_304,
    hash: '30ba2c7dd3127a4561b6cba9d13d0f711c91bdb38742e2f56d73c8cb596bd06d',
    source: QWEN_VL,
  }),
});

/** Archivos de un paquete (el modelo y, si lo tiene, su codificador de imágenes). */
function packFiles(pack) {
  return [pack, ...(pack.projector ? [pack.projector] : [])].map(({ file, bytes, hash, source }) => ({ file, bytes, hash, source }));
}

function packBytes(pack) {
  return packFiles(pack).reduce((sum, entry) => sum + entry.bytes, 0);
}

/** GPU: «auto» deja que llama.cpp suba todas las capas que quepan; «off» usa solo el procesador. */
function gpuArgs(mode) {
  return mode === 'off' ? ['--n-gpu-layers', '0'] : ['--n-gpu-layers', '999'];
}

function portOnLoopback() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer().once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const { port } = listener.address();
      listener.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function streamReply(response, onText, signal) {
  let buffer = '';
  let ended = false;
  let hasText = false;
  const decoder = new TextDecoder();
  function readLine(line) {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (data === '[DONE]') { ended = true; return; }
    const packet = JSON.parse(data);
    if (packet.error) throw new Error('El motor local interrumpió la respuesta.');
    const text = packet.choices?.[0]?.delta?.content;
    if (typeof text === 'string' && text) {
      hasText = true;
      onText(text);
    }
  }
  for await (const chunk of response.body) {
    signal.throwIfAborted();
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) readLine(line);
  }
  readLine(buffer + decoder.decode());
  if (!ended || !hasText) throw new Error('El modelo local no devolvió una respuesta completa.');
}

function createDownloader({ directory, pack, onChange }) {
  const files = packFiles(pack);
  const total = packBytes(pack);
  let controller = null;
  let progress = null;

  function ready() {
    return files.every(({ file, bytes }) => fs.statSync(path.join(directory, file), { throwIfNoEntry: false })?.size === bytes);
  }

  function state() {
    if (progress) return { total, ...progress };
    return { total, phase: ready() ? 'ready' : 'missing' };
  }

  function publish(next) {
    progress = next;
    onChange();
  }

  async function fetchFile(entry, before, signal, resetTimeout) {
    const target = path.join(directory, entry.file);
    const partial = `${target}.part`;
    if (fs.statSync(target, { throwIfNoEntry: false })?.size === entry.bytes) return;
    let received = (await fs.promises.stat(partial).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }))?.size || 0;
    if (received > entry.bytes) {
      await fs.promises.rm(partial, { force: true });
      received = 0;
    }
    if (received < entry.bytes) {
      // The download host may cache signed redirects. A fresh query also keeps
      // the resumed byte range independent of a previous request.
      const url = `${entry.source}${entry.file}?download=true&request=${randomUUID()}`;
      resetTimeout();
      const response = await fetch(url, { signal, headers: received ? { Range: `bytes=${received}-` } : {} });
      const range = response.headers.get('content-range');
      if (response.status === 200) received = 0;
      else if (response.status !== 206 || range !== `bytes ${received}-${entry.bytes - 1}/${entry.bytes}`) {
        await response.body?.cancel();
        throw new Error(`El servidor de descarga devolvió una respuesta inesperada (${response.status}).`);
      }
      publish({ phase: 'downloading', received: before + received });
      let lastUpdate = 0;
      const counter = new Transform({
        transform(chunk, _encoding, callback) {
          received += chunk.length;
          if (received > entry.bytes) return callback(new Error('El archivo descargado supera el tamaño esperado.'));
          resetTimeout();
          if (Date.now() - lastUpdate > 240) {
            lastUpdate = Date.now();
            publish({ phase: 'downloading', received: before + received });
          }
          callback(null, chunk);
        },
      });
      await pipeline(response.body, counter, fs.createWriteStream(partial, { flags: received ? 'a' : 'w' }), { signal });
      if (received !== entry.bytes) throw new Error('La descarga quedó incompleta. Puedes reanudarla.');
    }
    publish({ phase: 'downloading', received: before + received, verifying: true });
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(partial, { signal })) hash.update(chunk);
    signal.throwIfAborted();
    if (hash.digest('hex') !== entry.hash) {
      await fs.promises.rm(partial, { force: true });
      throw new Error('La verificación falló. Puedes descargar el modelo de nuevo.');
    }
    await fs.promises.rename(partial, target);
  }

  async function download() {
    const { phase } = state();
    if (phase === 'ready' || phase === 'downloading') return { ok: true };
    const own = new AbortController();
    const { signal } = own;
    controller = own;
    let timer;
    const resetTimeout = () => {
      clearTimeout(timer);
      timer = setTimeout(() => own.abort(new Error('La descarga dejó de responder.')), 60_000);
    };
    publish({ phase: 'downloading', received: 0 });
    try {
      await fs.promises.mkdir(directory, { recursive: true });
      let before = 0;
      for (const entry of files) {
        await fetchFile(entry, before, signal, resetTimeout);
        clearTimeout(timer);
        before += entry.bytes;
      }
      publish(null);
      return { ok: true };
    } catch (error) {
      const reason = signal.aborted ? signal.reason : error;
      const retry = reason?.name === 'AbortError' ? null : {
        phase: 'error',
        error: error.code === 'ENOSPC' ? `Libera ${(total / 1e9).toFixed(1).replace('.', ',')} GB de espacio para descargar el modelo.`
          : reason?.message === 'fetch failed' ? 'Revisa tu conexión y reanuda la descarga.' : reason?.message || 'No se pudo completar la descarga.',
      };
      publish(retry);
      return { ok: false };
    } finally {
      clearTimeout(timer);
      controller = null;
    }
  }

  return { state, download, cancel() { controller?.abort(); }, ready };
}

function createLocalAi({ directory, executable, onState = () => {}, onVisionState = () => {}, gpu = () => 'auto' }) {
  const engineMissing = () => !fs.existsSync(executable);
  const text = createDownloader({ directory, pack: model, onChange: () => onState(getState()) });
  const vision = createDownloader({ directory, pack: visionModel, onChange: () => onVisionState(getVisionState()) });
  let server;
  let idleTimer;
  let generation = Promise.resolve();

  function getState() {
    const metadata = { name: model.name };
    if (engineMissing()) return { ...metadata, total: model.bytes, phase: 'unavailable' };
    return { ...metadata, ...text.state() };
  }

  function getVisionState() {
    const metadata = { name: visionModel.name };
    if (engineMissing()) return { ...metadata, total: packBytes(visionModel), phase: 'unavailable' };
    return { ...metadata, ...vision.state() };
  }

  async function download() {
    if (engineMissing()) return { ok: false };
    return text.download();
  }

  async function downloadVision() {
    if (engineMissing()) return { ok: false };
    return vision.download();
  }

  function stopServer() {
    clearTimeout(idleTimer);
    const child = server?.child;
    server = null;
    child?.kill();
  }

  function serverArgs(pack, port, alias, gpuMode) {
    const threads = String(Math.max(1, Math.min(6, os.availableParallelism() - 2)));
    return [
      '--model', path.join(directory, pack.file),
      ...(pack.projector ? ['--mmproj', path.join(directory, pack.projector.file)] : []),
      '--alias', alias, '--host', '127.0.0.1', '--port', String(port),
      '--ctx-size', '8192', '--parallel', '1', '--threads', threads, '--no-webui', '--jinja',
      ...gpuArgs(gpuMode),
    ];
  }

  async function startServer(pack, gpuMode, signal) {
    const port = await portOnLoopback();
    signal.throwIfAborted();
    const key = randomUUID();
    const alias = `notch-${randomUUID()}`;
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^LLAMA_/i.test(name)));
    const child = spawn(executable, serverArgs(pack, port, alias, gpuMode),
      { cwd: path.dirname(executable), windowsHide: true, stdio: 'ignore', env: { ...env, LLAMA_API_KEY: key } });
    const instance = { child, pack: pack.file, gpu: gpuMode, url: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, alias };
    server = instance;
    const lost = () => { if (server === instance) server = null; };
    child.once('error', lost);
    child.once('exit', lost);
    const loading = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
    while (server === instance) {
      loading.throwIfAborted();
      try {
        const response = await fetch(`${instance.url}/v1/models`, {
          signal: AbortSignal.any([loading, AbortSignal.timeout(1000)]),
          redirect: 'error', headers: { Authorization: instance.authorization },
        });
        const data = await response.json();
        if (response.ok && data.data?.some(entry => entry.id === alias) && server === instance) return instance;
      } catch { /* El servidor puede tardar en abrir el puerto y cargar el modelo. */ }
      await delay(325, undefined, { signal: loading });
    }
    return null;
  }

  async function ensureServer(pack, signal) {
    const mode = gpu() === 'off' ? 'off' : 'auto';
    if (server?.pack === pack.file && server.requested === mode) return server;
    stopServer();
    const started = await startServer(pack, mode, signal);
    if (started) return Object.assign(started, { requested: mode });
    // Si la tarjeta gráfica no tiene memoria suficiente, el motor se cierra al
    // cargar: se intenta una vez más solo con el procesador.
    if (mode !== 'off') {
      const cpu = await startServer(pack, 'off', signal);
      if (cpu) return Object.assign(cpu, { requested: mode });
    }
    throw new Error('No se pudo iniciar el motor local de Notch.');
  }

  async function generateOnce(messages, onText, cancellation, options) {
    cancellation.throwIfAborted();
    const pack = options.vision ? visionModel : model;
    const downloader = options.vision ? vision : text;
    if (engineMissing() || downloader.state().phase !== 'ready') {
      throw new Error(options.vision ? 'Descarga Qwen3-VL en la Casa para que Michi vea tu pantalla.'
        : 'Descarga Qwen3 desde la opción Local para responder en tu equipo.');
    }
    clearTimeout(idleTimer);
    const signal = AbortSignal.any([cancellation, AbortSignal.timeout(300_000)]);
    try {
      const { url, authorization, alias } = await ensureServer(pack, signal);
      const body = {
        model: alias, messages, stream: true,
        max_tokens: options.maxTokens || 720,
        temperature: options.temperature ?? 0.4,
      };
      if (options.schema) body.response_format = { type: 'json_schema', json_schema: { name: 'respuesta', strict: true, schema: options.schema } };
      const response = await fetch(`${url}/v1/chat/completions`, {
        method: 'POST', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json', Authorization: authorization },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(response.status === 400 ? 'El mensaje supera el contexto local. Acórtalo e inténtalo de nuevo.' : 'El modelo local no pudo responder.');
      }
      await streamReply(response, onText, signal);
      idleTimer = setTimeout(stopServer, 90_000);
      idleTimer.unref?.();
    } catch (error) {
      stopServer();
      if (error.name === 'TimeoutError') throw new Error('El modelo local tardó demasiado en responder.');
      throw error;
    }
  }

  function generate(messages, onText, cancellation, options = {}) {
    const job = generation.then(() => generateOnce(messages, onText, cancellation, options));
    generation = job.catch(() => {});
    return job;
  }

  /** Respuesta completa (sin ir mostrando el texto). Con `schema`, el motor solo puede devolver ese JSON. */
  async function complete(messages, cancellation, options = {}) {
    let reply = '';
    await generate(messages, chunk => { reply += chunk; }, cancellation, options);
    if (!options.schema) return reply.trim();
    try { return JSON.parse(reply); } catch { throw new Error('El modelo local devolvió una respuesta que no se pudo leer.'); }
  }

  return {
    getState, download, cancelDownload: () => text.cancel(), generate, complete,
    getVisionState, downloadVision, cancelVisionDownload: () => vision.cancel(),
    visionReady: () => !engineMissing() && vision.state().phase === 'ready',
    textReady: () => !engineMissing() && text.state().phase === 'ready',
    stop() { text.cancel(); vision.cancel(); stopServer(); },
  };
}

let notchLocalAi;
function getLocalAi() {
  if (!notchLocalAi) {
    const { app } = require('electron');
    const { sendToRenderer } = require('./bridge');
    const directory = path.join(app.getPath('userData'), 'local-ai');
    const runtime = app.isPackaged ? path.join(process.resourcesPath, 'local-ai')
      : path.join(__dirname, '..', 'out', 'installer-local-ai');
    notchLocalAi = createLocalAi({ directory, executable: path.join(runtime, 'llama-server.exe'),
      onState: status => { sendToRenderer('local-ai:status', status); sendToRenderer('plus:ai', aiSnapshot()); },
      onVisionState: () => sendToRenderer('plus:ai', aiSnapshot()),
      gpu: () => require('./state').state.settings?.localAiGpu });
  }
  return notchLocalAi;
}

/** Lo que la Casa › Funciones Premium muestra de la IA en el equipo. */
function aiSnapshot() {
  const ai = getLocalAi();
  return { text: ai.getState(), vision: ai.getVisionState(), gpu: require('./state').state.settings?.localAiGpu === 'off' ? 'off' : 'auto' };
}

function stopLocalAi() { notchLocalAi?.stop(); }

module.exports = { createLocalAi, createDownloader, getLocalAi, aiSnapshot, stopLocalAi, model, visionModel, packFiles, packBytes, gpuArgs };
