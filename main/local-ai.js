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

function createLocalAi({ directory, executable, onState = () => {} }) {
  const weights = path.join(directory, model.file);
  const partial = `${weights}.part`;
  let downloadController;
  let downloadState;
  let server;
  let idleTimer;
  let generation = Promise.resolve();

  function getState() {
    const metadata = { name: model.name, total: model.bytes };
    if (!fs.existsSync(executable)) return { ...metadata, phase: 'unavailable' };
    if (downloadState) return { ...metadata, ...downloadState };
    const ready = fs.statSync(weights, { throwIfNoEntry: false })?.size === model.bytes;
    return { ...metadata, phase: ready ? 'ready' : 'missing' };
  }

  function publish(next) {
    downloadState = next;
    onState(getState());
  }

  async function download() {
    const { phase } = getState();
    if (phase === 'ready' || phase === 'downloading') return { ok: true };
    if (phase === 'unavailable') return { ok: false };

    const controller = new AbortController();
    const { signal } = controller;
    downloadController = controller;
    let remainingTimer;
    const resetTimeout = () => {
      clearTimeout(remainingTimer);
      remainingTimer = setTimeout(() => controller.abort(new Error('La descarga dejó de responder.')), 60_000);
    };
    publish({ phase: 'downloading', received: 0 });
    try {
      await fs.promises.mkdir(directory, { recursive: true });
      let received = (await fs.promises.stat(partial).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      }))?.size || 0;
      if (received > model.bytes) {
        await fs.promises.rm(partial, { force: true });
        received = 0;
      }
      if (received < model.bytes) {
        // The download host may cache signed redirects. A fresh query also keeps
        // the resumed byte range independent of a previous request.
        const url = `${model.source}${model.file}?download=true&request=${randomUUID()}`;
        resetTimeout();
        const response = await fetch(url, {
          signal,
          headers: received ? { Range: `bytes=${received}-` } : {},
        });
        const range = response.headers.get('content-range');
        if (response.status === 200) received = 0;
        else if (response.status !== 206 || range !== `bytes ${received}-${model.bytes - 1}/${model.bytes}`) {
          await response.body?.cancel();
          throw new Error(`El servidor de descarga devolvió una respuesta inesperada (${response.status}).`);
        }
        publish({ phase: 'downloading', received });
        let lastUpdate = 0;
        const progress = new Transform({
          transform(chunk, _encoding, callback) {
            received += chunk.length;
            if (received > model.bytes) return callback(new Error('El archivo descargado supera el tamaño esperado.'));
            resetTimeout();
            if (Date.now() - lastUpdate > 240) {
              lastUpdate = Date.now();
              publish({ phase: 'downloading', received });
            }
            callback(null, chunk);
          },
        });
        await pipeline(response.body, progress, fs.createWriteStream(partial, { flags: received ? 'a' : 'w' }), { signal });
        clearTimeout(remainingTimer);
        if (received !== model.bytes) throw new Error('La descarga quedó incompleta. Puedes reanudarla.');
      }

      publish({ phase: 'downloading', received, verifying: true });
      const hash = createHash('sha256');
      for await (const chunk of fs.createReadStream(partial, { signal })) hash.update(chunk);
      signal.throwIfAborted();
      if (hash.digest('hex') !== model.hash) {
        await fs.promises.rm(partial, { force: true });
        throw new Error('La verificación falló. Puedes descargar el modelo de nuevo.');
      }
      await fs.promises.rename(partial, weights);
      publish(null);
      return { ok: true };
    } catch (error) {
      const reason = signal.aborted ? signal.reason : error;
      const retry = reason.name === 'AbortError' ? null : {
        phase: 'error',
        error: error.code === 'ENOSPC' ? 'Libera 2,5 GB de espacio para descargar el modelo.'
          : reason.message === 'fetch failed' ? 'Revisa tu conexión y reanuda la descarga.' : reason.message,
      };
      publish(retry);
      return { ok: false };
    } finally {
      clearTimeout(remainingTimer);
      downloadController = null;
    }
  }

  function cancelDownload() { downloadController?.abort(); }

  function stopServer() {
    clearTimeout(idleTimer);
    const child = server?.child;
    server = null;
    child?.kill();
  }

  async function ensureServer(signal) {
    if (server) return server;
    const port = await portOnLoopback();
    signal.throwIfAborted();
    const key = randomUUID();
    const alias = `notch-${randomUUID()}`;
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^LLAMA_/i.test(key)));
    const threads = String(Math.max(1, Math.min(6, os.availableParallelism() - 2)));
    const child = spawn(executable, [
      '--model', weights, '--alias', alias, '--host', '127.0.0.1', '--port', String(port),
      '--ctx-size', '8192', '--parallel', '1', '--threads', threads, '--no-webui',
    ], { cwd: path.dirname(executable), windowsHide: true, stdio: 'ignore', env: { ...env, LLAMA_API_KEY: key } });
    const instance = { child, url: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, alias };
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
    throw new Error('No se pudo iniciar el motor local de Notch.');
  }

  async function generateOnce(messages, onText, cancellation) {
    cancellation.throwIfAborted();
    if (getState().phase !== 'ready') throw new Error('Descarga Qwen3 desde la opción Local para responder en tu equipo.');
    clearTimeout(idleTimer);
    const signal = AbortSignal.any([cancellation, AbortSignal.timeout(300_000)]);
    try {
      const { url, authorization, alias } = await ensureServer(signal);
      const response = await fetch(`${url}/v1/chat/completions`, {
        method: 'POST', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json', Authorization: authorization },
        body: JSON.stringify({ model: alias, messages, stream: true, max_tokens: 720, temperature: 0.4 }),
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

  function generate(messages, onText, cancellation) {
    const job = generation.then(() => generateOnce(messages, onText, cancellation));
    generation = job.catch(() => {});
    return job;
  }

  return { getState, download, cancelDownload, generate, stop() { cancelDownload(); stopServer(); } };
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
      onState: status => sendToRenderer('local-ai:status', status) });
  }
  return notchLocalAi;
}

function stopLocalAi() { notchLocalAi?.stop(); }

module.exports = { createLocalAi, getLocalAi, stopLocalAi, model };
