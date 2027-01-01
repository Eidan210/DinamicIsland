'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');

// El modelo de texto: Qwen3.5 4B, Apache 2.0. En un portátil con RTX 3050 acertó 77 de 93 encargos de Michi y
// Qwen3, 71 (scripts/comparar-modelos.cjs). `args` son sus ajustes del motor:
//   --reasoning off: puede «pensar» antes de contestar, y aquí tiene que responder directo.
//   --ctx-checkpoints 4: guarda copias de su estado para no releer la charla; el motor dejaría hasta 32, que en
//   una conversación larga suman cientos de MB de RAM. Con cuatro retoma igual desde el último mensaje.
// `fast`: este archivo trae además la pieza (MTP) que propone las palabras siguientes; el modelo las comprueba de un
// golpe y las que acierta salen gratis. En ese portátil escribe 51 tokens por segundo contra 37, y proponer dos ganó
// a una y a tres (scripts/medir-velocidad.cjs --escritura). Solo con tarjeta dedicada: el procesador iría más lento.
const model = Object.freeze({
  name: 'Qwen3.5 4B',
  file: 'Qwen3.5-4B-MTP-Q4_K_M.gguf',
  bytes: 2_834_975_040,
  hash: '3874209241c9a397e2f62cd3f70f80fd2dfbf0dfccb6838416bdb48a714e8630',
  source: 'https://huggingface.co/unsloth/Qwen3.5-4B-MTP-GGUF/resolve/86835bf9949e4d14d6860f7910b1340ad4f271a9/',
  remote: 'Qwen3.5-4B-Q4_K_M.gguf', // en el servidor se llama como el que no la trae
  fast: Object.freeze(['--spec-type', 'draft-mtp', '--spec-draft-n-max', '2']),
  // Con la tarjeta, el modelo entero vive en ella: la copia del archivo que quedaba en la RAM sobra. Medido en una
  // RTX 3050: de 3,29 a 0,98 GB, y abrir tarda lo mismo.
  onCard: Object.freeze(['--load-mode', 'none']),
  args: Object.freeze(['--reasoning', 'off', '--ctx-checkpoints', '4']),
  // El chat abre ya con sitio para una charla: crecer obliga a cerrar y abrir el modelo a mitad. Aquí cuesta poco,
  // porque solo 8 de sus 32 capas guardan algo por cada palabra (32 KB por token, contra unos 147 de Qwen3).
  chatContext: 4096,
  // En la tarjeta se abre de una vez con todo el sitio (unos 0,2 GB más allí): así nunca se cierra y se vuelve a abrir
  // a mitad de una charla, ni cuando el chat llega después de otra función.
  wholeOnCard: true,
});

// Los de antes. Quien ya tiene uno sigue con él hasta que quiera cambiar, y solo se borran si lo pide.
const plainModel = Object.freeze({
  name: model.name,
  formerly: 'la versión anterior de Qwen3.5',
  file: 'Qwen3.5-4B-Q4_K_M.gguf',
  bytes: 2_740_937_888,
  hash: '00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4',
  source: 'https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/',
  args: model.args,
  chatContext: model.chatContext,
});
const previousModel = Object.freeze({
  name: 'Qwen3 4B',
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
  return [pack, ...(pack.projector ? [pack.projector] : [])].map(({ file, bytes, hash, source, remote }) => ({ file, bytes, hash, source, remote }));
}

function packBytes(pack) {
  return packFiles(pack).reduce((sum, entry) => sum + entry.bytes, 0);
}

/** Dónde se fue el tiempo de una respuesta, para el registro: solo tiempos y tamaños, nunca lo que se escribió. */
function timingLine({ asked, ready, first, end, pieces, warm, gpu, fast, context, read, reused }) {
  const secs = ms => `${(Math.max(0, ms) / 1000).toFixed(1).replace('.', ',')} s`;
  const speed = pieces > 1 && end > first ? Math.round((pieces - 1) / ((end - first) / 1000)) : 0;
  return `[ia local] ${warm ? 'motor ya abierto' : `abrir el motor ${secs(ready - asked)}`} · leer la pregunta ${secs(first - ready)}`
    + (read === undefined ? '' : ` (${read} tokens, ${reused || 0} ya leídos)`)
    + ` · escribir ${secs(end - first)}${speed ? ` (${speed} trozos por segundo)` : ''} · ${gpu === 'off' ? 'procesador' : `tarjeta gráfica${fast ? ', escritura rápida' : ''}`} · contexto ${context}`;
}

/** ¿Hay una tarjeta dedicada en la lista del motor (--list-devices)? Una integrada comparte la RAM, y ahí no está medido. */
const dedicatedCard = devices => /nvidia|geforce|quadro|\bRTX\b|radeon(?:\(tm\))? (?:rx|pro)|\barc(?:\(tm\))? (?:pro )?[ab]\d/i.test(devices);

// Preguntarle al motor por la tarjeta es abrirlo una vez de más. Lo que dijo se guarda junto a los modelos y vale una
// semana, mientras el motor sea el mismo: así la primera pregunta tras abrir Michi no lo espera.
const CARD_FILE = 'tarjeta.json';
const CARD_LASTS = 7 * 24 * 3600_000;
const engineMark = executable => { const { size, mtimeMs } = fs.statSync(executable); return `${size}-${Math.round(mtimeMs)}`; };
async function rememberedCard(directory, executable) {
  const file = path.join(directory, CARD_FILE);
  try {
    const { engine, dedicated, at } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const age = Date.now() - at;
    if (typeof dedicated === 'boolean' && engine === engineMark(executable) && age >= 0 && age < CARD_LASTS) return dedicated;
  } catch { /* aún no se sabe */ }
  const dedicated = await findDedicatedCard(executable);
  // Un «no» puede ser que el motor no contestó: ese no se guarda.
  try { if (dedicated) fs.writeFileSync(file, JSON.stringify({ engine: engineMark(executable), dedicated, at: Date.now() })); } catch { /* se pregunta otra vez */ }
  return dedicated;
}

/** Se le pregunta al propio motor. Si no contesta, se abre sin la escritura rápida: funciona igual. */
function findDedicatedCard(executable) {
  return new Promise(resolve => {
    execFile(executable, ['--list-devices'], { cwd: path.dirname(executable), windowsHide: true, timeout: 8000 },
      (error, stdout) => resolve(!error && dedicatedCard(String(stdout))));
  });
}

/** GPU: «auto» deja que llama.cpp suba todas las capas que quepan; «off» usa solo el procesador. */
function gpuArgs(mode) {
  return mode === 'off' ? ['--n-gpu-layers', '0'] : ['--n-gpu-layers', '999'];
}

// La memoria del motor crece con los tokens que se le reservan (unos 147 KB por token, más de 1 GB con
// 8192). Se reserva solo lo que cabe en cada pregunta: las respuestas son idénticas, porque el modelo
// es el mismo y lo que sobra nunca se usa.
const CONTEXT_SIZES = [2048, 4096, 8192];
const MAX_CONTEXT = CONTEXT_SIZES.at(-1);
const IMAGE_TOKENS = 1200; // una captura de 1280 × 800, lo más grande que se manda

/** Cuántos tokens puede ocupar un texto, contando por arriba (medido con el propio modelo). */
function estimateTokens(text) {
  let total = 0;
  let run = 0; // letras seguidas sin un espacio: las claves y el base64 se parten mucho más que las palabras
  for (const char of String(text ?? '')) {
    const code = char.codePointAt(0);
    if (code <= 32) { total += 0.35; run = 0; continue; }
    run += 1;
    if (code >= 48 && code <= 57) total += run === 1 ? 1.65 : 1; // cada cifra es un token, y el espacio de delante otro
    else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 0xc0 && code < 0x250)) total += run > 24 ? 0.85 : 0.42;
    else if (code < 128) total += 0.7; // signos y código
    else total += char.length > 1 ? 3 : 1.1; // otros alfabetos y emojis
  }
  return Math.ceil(total);
}

/** El contexto más pequeño en el que caben los mensajes y la respuesta más larga permitida. */
function contextFor(messages, { maxTokens = 720, vision = false } = {}) {
  let tokens = 0;
  for (const { content } of messages || []) {
    tokens += 12; // lo que añade la plantilla del chat a cada mensaje
    for (const part of Array.isArray(content) ? content : [{ text: content }]) {
      tokens += part?.type === 'image_url' ? IMAGE_TOKENS : estimateTokens(part?.text);
    }
  }
  const needed = tokens * 1.1 + maxTokens + 64;
  const sizes = vision ? CONTEXT_SIZES.slice(1) : CONTEXT_SIZES;
  return sizes.find(size => needed <= size) || MAX_CONTEXT;
}

// Cuánto sigue el motor en memoria al terminar. Antes eran 90 s siempre, con más de 1 GB ocupado.
const KEEP = Object.freeze({
  closed: 1_000, // la sección de IA ya está cerrada
  open: 25_000, // sigue abierta, por si preguntas otra vez: lees la respuesta y la siguiente no espera a abrirlo
  typing: 20_000, // estás escribiendo: cuenta desde la última tecla
  other: 30_000, // otras funciones (mejorar un texto, resumir…); las seguidas piden más con keepWarmMs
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

// Un motor que se cierra tarda un poco en devolver la memoria de la tarjeta. Abrir otro antes lo deja sin sitio: se
// espera a que termine, con un tope por si Windows no avisa.
const CLOSING_MAX = 3000;
// Si la escritura rápida no cupo, puede que otra app llenara la tarjeta un momento: se prueba una vez más, pasado un rato.
const FAST_RETRY = 10 * 60_000;

const yielded = () => Object.assign(new Error('Cedió el paso.'), { name: 'YieldError' });

async function streamReply(response, onText, signal) {
  let buffer = '';
  let ended = false;
  let hasText = false;
  let timings = null;
  const decoder = new TextDecoder();
  function readLine(line) {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (data === '[DONE]') { ended = true; return; }
    const packet = JSON.parse(data);
    if (packet.error) throw new Error('El motor local interrumpió la respuesta.');
    timings = packet.timings || timings;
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
  return timings;
}

/** Donde scripts/comparar-modelos.cjs deja los modelos: si ya lo bajaste para la prueba, no hay que bajarlo otra vez. */
function testFolder() { return process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Michi-prueba-modelos') : ''; }

/** `reuse`: carpetas donde mirar si el archivo ya está en el equipo antes de descargarlo. */
function createDownloader({ directory, pack, onChange, reuse = [] }) {
  const files = packFiles(pack);
  const total = packBytes(pack);
  let controller = null;
  let progress = null;
  const rejected = new Set(); // copias que no pasaron la comprobación: la próxima vez se descarga

  function copyOf(entry) {
    return reuse.map(folder => path.join(folder, entry.file))
      .find(file => !rejected.has(file) && fs.statSync(file, { throwIfNoEntry: false })?.size === entry.bytes);
  }

  function ready() {
    return files.every(({ file, bytes }) => fs.statSync(path.join(directory, file), { throwIfNoEntry: false })?.size === bytes);
  }

  function state() {
    if (progress) return { total, ...progress };
    if (ready()) return { total, phase: 'ready' };
    return { total, phase: 'missing', ...(files.every(entry => copyOf(entry)) ? { reuse: true } : {}) };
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
    const copy = received < entry.bytes && copyOf(entry);
    if (copy) {
      // Un enlace al mismo archivo: no ocupa más disco y el de la prueba sigue en su sitio. En otro disco, se copia.
      await fs.promises.rm(partial, { force: true });
      publish({ phase: 'downloading', received: before + entry.bytes, verifying: true });
      await fs.promises.link(copy, partial).catch(() => fs.promises.copyFile(copy, partial));
      received = entry.bytes;
      resetTimeout();
    }
    if (received < entry.bytes) {
      // The download host may cache signed redirects. A fresh query also keeps
      // the resumed byte range independent of a previous request.
      const url = `${entry.source}${entry.remote || entry.file}?download=true&request=${randomUUID()}`;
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
    for await (const chunk of fs.createReadStream(partial, { signal })) { hash.update(chunk); resetTimeout(); }
    signal.throwIfAborted();
    if (hash.digest('hex') !== entry.hash) {
      if (copy) rejected.add(copy);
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

// Lo primero que lee un modelo recién descargado, solo para prepararlo (ver prepare). Tan largo como una orden de
// verdad: la tarjeta usa programas distintos para leer textos largos y para escribir.
const PREPARE = Object.freeze([
  { role: 'system', content: 'Eres Michi. ' + 'Lee estas líneas y contesta solo con el objeto que se te pide, sin nada más alrededor. '.repeat(36) },
  { role: 'user', content: 'Di que estás listo.' },
]);
const PREPARE_SCHEMA = Object.freeze({ type: 'object', additionalProperties: false, required: ['listo'], properties: { listo: { type: 'boolean' } } });

const TEXT_PACKS = Object.freeze({ model, previous: Object.freeze([plainModel, previousModel]) }); // del mejor al más viejo

function createLocalAi({ directory, executable, packs: { model, previous } = TEXT_PACKS, reuse = [], onState = () => {}, onVisionState = () => {}, onRelease = () => {}, gpu = () => 'auto', now = Date.now, log = () => {} }) {
  const engineMissing = () => !fs.existsSync(executable);
  const text = createDownloader({ directory, pack: model, reuse, onChange: () => onState(getState()) });
  const filesOf = pack => [pack.file, `${pack.file}.part`].map(file => path.join(directory, file));
  const sizeOf = file => fs.statSync(file, { throwIfNoEntry: false })?.size || 0;
  const bytesOf = pack => filesOf(pack).reduce((sum, file) => sum + sizeOf(file), 0);
  /** Los que están completos en el disco, del mejor al más viejo. */
  const installed = () => [model, ...previous].filter(pack => sizeOf(filesOf(pack)[0]) === pack.bytes);
  const broken = new Set(); // los que no abren en este PC: se sigue con uno de antes hasta cerrar Michi o volver a probar
  let card = null; // ¿hay tarjeta dedicada? Se averigua una vez, la primera que hace falta
  let slowUntil = 0; // la escritura rápida no cupo en la tarjeta: hasta cuándo se abre sin ella
  let slowTimes = 0; // a la segunda ya no se prueba más, hasta cerrar Michi o volver a probar
  let closing = null; // el motor que se está cerrando
  let preparing = null;
  const vision = createDownloader({ directory, pack: visionModel, onChange: () => onVisionState(getVisionState()) });
  let server;
  let idleTimer;
  let generation = Promise.resolve();
  let jobs = 0; // respuestas en marcha o en cola
  let warming = null;
  let sectionOpen = false;
  let background = null; // un trabajo de fondo en marcha: cede en cuanto alguien pregunta algo
  const until = { section: 0, other: 0 }; // hasta cuándo lo necesita la sección de IA y hasta cuándo las demás funciones

  /** El modelo que responde: el mejor de los que están y abren. */
  function inUse() {
    const there = installed();
    return there.find(pack => !broken.has(pack.file)) || there[0] || model;
  }
  const textReady = () => !engineMissing() && installed().length > 0;
  /** Los más viejos que el que responde y que siguen ocupando sitio. */
  const leftovers = () => (textReady() ? previous.slice(previous.indexOf(inUse()) + 1).filter(pack => bytesOf(pack)) : []);

  /**
   * `upgrade`: respondes con un modelo de antes y así va el nuevo (sin bajar, bajando, no abrió…). Con `faster`, es el
   * mismo modelo y solo escribe más rápido: no se ofrece si elegiste usar el procesador, donde no gana nada.
   * `old`: los de antes que ya no se usan y siguen ocupando sitio.
   */
  function getState() {
    if (engineMissing()) return { name: model.name, total: model.bytes, phase: 'unavailable' };
    const next = text.state();
    const used = inUse();
    const left = leftovers();
    const old = left.length ? { old: { names: left.map(pack => pack.formerly || pack.name), bytes: left.reduce((sum, pack) => sum + bytesOf(pack), 0) } } : {};
    if (used === model) return { name: model.name, ...next, ...old };
    const faster = used.name === model.name;
    const state = { name: used.name, total: used.bytes, phase: 'ready' };
    if (faster && next.phase === 'missing' && gpu() === 'off') return { ...state, ...old };
    return { ...state, ...old, upgrade: { name: model.name, faster, ...next, ...(next.phase === 'ready' ? { phase: 'failed' } : {}) } };
  }

  function getVisionState() {
    const metadata = { name: visionModel.name };
    if (engineMissing()) return { ...metadata, total: packBytes(visionModel), phase: 'unavailable' };
    return { ...metadata, ...vision.state() };
  }

  async function download() {
    if (engineMissing()) return { ok: false };
    if (text.ready()) { // ya está: es «probar otra vez» con uno que no abrió
      if (broken.size) { broken.clear(); slowUntil = slowTimes = 0; onState(getState()); prepare(); }
      return { ok: true };
    }
    const result = await text.download();
    if (result.ok && text.ready()) prepare();
    return result;
  }

  /**
   * La primera vez que la tarjeta gráfica ve un modelo tiene que compilar los programas que usa, y eso puede tardar
   * más de 10 s; el controlador los guarda para las siguientes. Se hace al terminar la descarga, con una pregunta de
   * mentira que cede el paso a las tuyas, y el motor se cierra al acabar.
   */
  function prepare() {
    preparing?.abort();
    const own = preparing = new AbortController();
    void generate(PREPARE, () => {}, own.signal, { background: true, maxTokens: 8, temperature: 0, schema: PREPARE_SCHEMA })
      .catch(() => {}).finally(() => { if (preparing === own) preparing = null; });
  }

  /** Borra los modelos de antes, solo cuando lo pides y nunca el que está respondiendo. */
  async function removePrevious() {
    const left = leftovers();
    if (!left.length) return { ok: false, error: `${inUse().name} es el que Michi está usando.` };
    if (left.some(pack => server?.pack === pack.file)) stopServer();
    try {
      for (const file of left.flatMap(filesOf)) await fs.promises.rm(file, { force: true, maxRetries: 10, retryDelay: 200 });
      return { ok: true };
    } catch {
      return { ok: false, error: `No se pudo borrar ${left.map(pack => pack.formerly || pack.name).join(' ni ')}. Reinicia Michi e inténtalo otra vez.` };
    } finally { onState(getState()); }
  }

  async function downloadVision() {
    if (engineMissing()) return { ok: false };
    return vision.download();
  }

  function stopServer() {
    clearTimeout(idleTimer);
    until.section = until.other = 0;
    const child = server?.child;
    server = null;
    if (!child) return;
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const gone = closing = new Promise(resolve => child.once('exit', resolve)).then(() => { if (closing === gone) closing = null; });
    }
    child.kill();
  }

  /** Suelta el motor (y su memoria) cuando vence el plazo más largo de los dos. */
  function planRelease() {
    clearTimeout(idleTimer);
    if (!server || jobs) return; // al terminar la última respuesta se vuelve a contar
    idleTimer = setTimeout(() => { stopServer(); onRelease(); }, Math.max(0, until.section - now(), until.other - now()));
    idleTimer.unref?.();
  }

  /** La isla avisa al abrir y cerrar la IA: al cerrarla no hay por qué esperar. */
  function setSectionOpen(open) {
    if (sectionOpen === (open === true)) return;
    sectionOpen = open === true;
    if (sectionOpen) return;
    until.section = Math.min(until.section, now() + KEEP.closed);
    if (!jobs) warming?.abort();
    planRelease();
  }

  /** El contexto que hace falta. Si hay que abrir el motor para el chat, con sitio para seguir la charla. */
  function contextNeeded(pack, messages, options) {
    const least = contextFor(messages, options);
    if (!options.section || (server?.pack === pack.file && server.context >= least)) return least;
    return Math.max(least, pack.chatContext || 0);
  }

  // Lo que va antes de tu última pregunta: si el motor ya lo leyó, al enviarla solo le queda leer la pregunta.
  const prefixOf = messages => JSON.stringify(messages.slice(0, -1));

  /** Lee la charla mientras escribes. Nunca falla hacia fuera: si no se pudo, se lee al preguntar, como siempre. */
  async function readAhead(engine, messages, signal) {
    if (!engine || engine.read === prefixOf(messages)) return;
    try {
      const response = await fetch(`${engine.url}/v1/chat/completions`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
        headers: { 'Content-Type': 'application/json', Authorization: engine.authorization },
        body: JSON.stringify({ model: engine.alias, messages, stream: false, max_tokens: 1, temperature: 0 }),
      });
      await response.text();
      if (response.ok) engine.read = prefixOf(messages);
    } catch { /* cerraste la IA, llegó otro encargo o el motor se cerró */ }
  }

  /** Estás escribiendo una pregunta: el motor se va abriendo y leyendo la charla, y así soltarlo pronto no se nota. */
  function warm(messages, options = {}) {
    if (background && sectionOpen) until.section = Math.max(until.section, now() + KEEP.typing); // ya está abierto: que no se suelte
    if (jobs > (background ? 1 : 0) || warming || !sectionOpen) return false;
    const pack = inUse();
    const context = contextNeeded(pack, messages, { ...options, section: true });
    until.section = Math.max(until.section, now() + KEEP.typing);
    if (server?.pack === pack.file && server.context >= context && server.read === prefixOf(messages)) { planRelease(); return false; }
    if (!textReady()) return false;
    const own = Object.assign(new AbortController(), { reading: new AbortController() });
    warming = own;
    clearTimeout(idleTimer);
    background?.pass.abort(); // decidir qué recordar puede esperar; el motor sigue abierto
    generation = generation.then(() => ensureServer(pack, context, own.signal))
      .then(engine => readAhead(engine, messages, AbortSignal.any([own.signal, own.reading.signal])))
      .then(() => { until.section = Math.max(until.section, now() + (sectionOpen ? KEEP.typing : KEEP.closed)); }, stopServer)
      .finally(() => { warming = null; planRelease(); });
    return true;
  }

  function hasCard() { return card ??= rememberedCard(directory, executable); }

  function serverArgs(pack, port, alias, gpuMode, context, { fast, card: onCard } = {}) {
    const threads = String(Math.max(1, Math.min(6, os.availableParallelism() - 2)));
    return [
      '--model', path.join(directory, pack.file),
      ...(pack.projector ? ['--mmproj', path.join(directory, pack.projector.file)] : []),
      '--alias', alias, '--host', '127.0.0.1', '--port', String(port),
      '--ctx-size', String(context), '--parallel', '1', '--threads', threads, '--no-webui', '--jinja',
      '--fit', 'off', // las capas y el contexto ya van puestos: sin esto carga el modelo una vez de más solo para calcularlos, y no cambia nada
      '--cache-ram', '0', // sin copias de las conversaciones anteriores en la RAM (guardaba hasta 8 GB)
      ...gpuArgs(gpuMode), ...(pack.args || []), ...(onCard ? pack.onCard || [] : []), ...(fast ? pack.fast : []),
    ];
  }

  async function startServer(pack, gpuMode, context, signal, how = {}) {
    const port = await portOnLoopback();
    signal.throwIfAborted();
    const key = randomUUID();
    const alias = `notch-${randomUUID()}`;
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^LLAMA_/i.test(name)));
    const child = spawn(executable, serverArgs(pack, port, alias, gpuMode, context, how),
      { cwd: path.dirname(executable), windowsHide: true, stdio: 'ignore', env: { ...env, LLAMA_API_KEY: key } });
    // En reposo, Michi va con prioridad baja y Windows se la pasa a lo que abre: el motor escribiría más lento hasta cerrarse.
    if (child.pid) { try { os.setPriority(child.pid, os.constants.priority.PRIORITY_NORMAL); } catch { /* ya se cerró, o ya la tenía */ } }
    const instance = { child, pack: pack.file, gpu: gpuMode, fast: how.fast === true, context, url: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, alias };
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
      await delay(40, undefined, { signal: loading });
    }
    return null;
  }

  async function ensureServer(pack, context, signal) {
    const mode = gpu() === 'off' ? 'off' : 'auto';
    if (server?.pack === pack.file && server.requested === mode && server.context >= context) return server;
    const asked = Date.now();
    stopServer();
    if (closing) await Promise.race([closing, delay(CLOSING_MAX, undefined, { ref: false })]);
    const closed = Date.now();
    const card = mode !== 'off' && Boolean(pack.fast) && await hasCard();
    signal.throwIfAborted();
    const known = Date.now();
    const least = context;
    if (card && pack.wholeOnCard) context = MAX_CONTEXT;
    // En qué se fue la espera: se apunta siempre, también cuando se abre mientras escribes.
    const opened = engine => {
      const secs = ms => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
      const parts = [[closed - asked, 'cerrar el anterior'], [known - closed, 'mirar la tarjeta']].filter(([ms]) => ms >= 50).map(([ms, what]) => `${secs(ms)} en ${what}`);
      log(`[ia local] abierto en ${secs(Date.now() - asked)}${parts.length ? ` (${parts.join(', ')})` : ''} · ${engine.gpu === 'off' ? 'procesador' : 'tarjeta gráfica'}${engine.fast ? ', escritura rápida' : ''} · contexto ${context}`);
      return Object.assign(engine, { requested: mode });
    };
    const tryFast = card && slowTimes < 2 && now() >= slowUntil;
    if (tryFast) {
      const quick = await startServer(pack, mode, context, signal, { fast: true, card });
      if (quick) return opened(quick);
    }
    const started = await startServer(pack, mode, context, signal, { card });
    if (started) {
      if (tryFast) { // sin la pieza rápida sí cabe en la tarjeta
        slowTimes += 1;
        slowUntil = now() + FAST_RETRY;
        log(`[ia local] ${pack.name} abrió sin la escritura rápida`);
      }
      return opened(started);
    }
    // Si la tarjeta gráfica no tiene memoria suficiente, el motor se cierra al
    // cargar: se intenta una vez más solo con el procesador.
    if (mode !== 'off') {
      context = least; // en la RAM sí pesa: lo justo
      const cpu = await startServer(pack, 'off', context, signal);
      if (cpu) return opened(cpu);
    }
    signal.throwIfAborted();
    throw Object.assign(new Error('No se pudo iniciar el motor local de Michi.'), { pack: pack.file });
  }

  async function generateOnce(messages, onText, cancellation, options) {
    cancellation.throwIfAborted();
    const pack = options.vision ? visionModel : inUse();
    if (options.vision ? engineMissing() || vision.state().phase !== 'ready' : !textReady()) {
      throw new Error(options.vision ? 'Descarga Qwen3-VL en Ajustes para que Michi vea tu pantalla.'
        : 'Descarga Qwen desde la opción Local para responder en tu equipo.');
    }
    const giveWay = options.background?.pass.signal;
    if (giveWay?.aborted) throw yielded(); // ya había otra pregunta esperando: ni se abre
    clearTimeout(idleTimer);
    const signal = AbortSignal.any([cancellation, AbortSignal.timeout(300_000), ...(giveWay ? [options.background.close.signal] : [])]);
    const times = { asked: Date.now(), ready: 0, first: 0, end: 0, pieces: 0, warm: false };
    try {
      const maxTokens = options.maxTokens || 720;
      const ask = async (context) => {
        const before = server;
        const engine = await ensureServer(pack, context, signal);
        const { url, authorization, alias } = engine;
        Object.assign(times, { ready: Date.now(), warm: before === engine, gpu: engine.gpu, fast: engine.fast, context: engine.context });
        giveWay?.throwIfAborted(); // el motor ya quedó abierto para quien pidió paso
        engine.read = options.section ? prefixOf(messages) : null; // otro encargo ocupa el sitio de la charla
        const body = {
          model: alias, messages, stream: true,
          max_tokens: maxTokens,
          temperature: options.temperature ?? 0.4,
        };
        if (options.schema) body.response_format = { type: 'json_schema', json_schema: { name: 'respuesta', strict: true, schema: options.schema } };
        const response = await fetch(`${url}/v1/chat/completions`, {
          method: 'POST', redirect: 'error', signal: giveWay ? AbortSignal.any([signal, giveWay]) : signal,
          headers: { 'Content-Type': 'application/json', Authorization: authorization },
          body: JSON.stringify(body),
        });
        if (!response.ok) await response.body?.cancel();
        return response;
      };
      let response = await ask(contextNeeded(pack, messages, { maxTokens, vision: options.vision === true, section: options.section && !options.vision }));
      // No cupo pese al margen: se reabre con el contexto entero, el de siempre, antes de darlo por perdido.
      if (response.status === 400 && server && server.context < MAX_CONTEXT) response = await ask(MAX_CONTEXT);
      if (!response.ok) {
        throw new Error(response.status === 400 ? 'El mensaje supera el contexto local. Acórtalo e inténtalo de nuevo.' : 'El modelo local no pudo responder.');
      }
      const timings = await streamReply(response, text => {
        if (!times.pieces) times.first = Date.now();
        times.pieces += 1;
        onText(text);
      }, signal);
      times.end = Date.now();
      if (timings) Object.assign(times, { read: timings.prompt_n, reused: timings.cache_n });
      log(timingLine(times));
      if (options.section) until.section = now() + (sectionOpen ? KEEP.open : KEEP.closed);
      else until.other = Math.max(until.other, now() + (options.keepWarmMs ?? KEEP.other));
    } catch (error) {
      // Cedió el paso: el motor sigue abierto para la pregunta que llega, sin volver a cargar.
      if (giveWay?.aborted && !signal.aborted && server) throw yielded();
      stopServer();
      if (giveWay?.aborted) throw yielded();
      if (error.name === 'TimeoutError') throw new Error('El modelo local tardó demasiado en responder.');
      throw error;
    }
  }

  /** Si un modelo no abre en este PC y hay otro más viejo, contesta ese. */
  async function generateOrFallBack(messages, onText, cancellation, options) {
    try { return await generateOnce(messages, onText, cancellation, options); } catch (error) {
      const failed = error.pack && installed().find(pack => pack.file === error.pack);
      if (!failed || !installed().some(pack => pack !== failed && !broken.has(pack.file))) throw error;
      broken.add(failed.file);
      log(`[ia local] ${failed.file} no abrió: sigue ${inUse().file}`);
      onState(getState());
      return generateOrFallBack(messages, onText, cancellation, options);
    }
  }

  /**
   * Con `background: true` es un trabajo que nadie espera (decidir qué recordar): si llega otra pregunta,
   * se corta con un YieldError y no alarga lo que el motor sigue en memoria.
   */
  function generate(messages, onText, cancellation, options = {}) {
    if (background) {
      if (options.vision) background.close.abort(); // le toca al otro modelo: no hay nada que aprovechar
      background.pass.abort();
    }
    if (options.vision) warming?.abort(); // se estaba abriendo el de texto y hace falta el otro: que no se espere
    else if (!options.section) warming?.reading.abort(); // no va a seguir la charla: que no espere a que se lea
    const own = options.background ? { pass: new AbortController(), close: new AbortController() } : null;
    if (own) {
      background = own;
      options = { ...options, background: own, keepWarmMs: 0 };
      // Quien lo pidió lo deja para luego: se corta la respuesta, pero el motor sigue abierto. Cerrarlo obligaba a
      // cargar el modelo otra vez justo cuando estás preguntando. Si se quedó colgado (tiempo agotado), sí se cierra.
      const asked = cancellation;
      const leave = () => (asked.reason?.name === 'TimeoutError' ? own.close : own.pass).abort();
      if (asked.aborted) leave(); else asked.addEventListener('abort', leave, { once: true });
      cancellation = own.close.signal;
    }
    jobs += 1;
    const job = generation.then(() => generateOrFallBack(messages, onText, cancellation, options))
      .finally(() => { jobs -= 1; if (background === own) background = null; planRelease(); });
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
    textReady, removePrevious, hasCard,
    /** El nombre del modelo de texto que responde ahora. */
    textName: () => inUse().name,
    warm, setSectionOpen,
    /** El proceso del motor, si está abierto (para medir cuánto gasta). */
    pid: () => server?.child?.pid || null,
    /** ¿El modelo de texto ya está en memoria? Entonces decidir algo de fondo no cuesta abrirlo. */
    isWarm: () => Boolean(server) && server.pack === inUse().file,
    stop() { text.cancel(); vision.cancel(); warming?.abort(); preparing?.abort(); background?.close.abort(); stopServer(); },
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
    notchLocalAi = createLocalAi({ directory, executable: path.join(runtime, 'llama-server.exe'), reuse: [testFolder()].filter(Boolean),
      onState: status => { sendToRenderer('local-ai:status', status); sendToRenderer('plus:ai', aiSnapshot()); },
      onVisionState: () => sendToRenderer('plus:ai', aiSnapshot()),
      onRelease: () => { try { require('./memory-rest').trimAfterWork(); } catch {} },
      gpu: () => require('./state').state.settings?.localAiGpu,
      // Al registro también: solo tiempos y tamaños, y es lo que dice en qué se va la espera en un PC de verdad.
      log: line => { console.log(line); require('./diag-log').diag('ia local', line.replace(/^\[ia local\] /, '')); } });
  }
  return notchLocalAi;
}

/** Lo que la Casa › Funciones Premium muestra de la IA en el equipo. */
function aiSnapshot() {
  const ai = getLocalAi();
  return { text: ai.getState(), vision: ai.getVisionState(), gpu: require('./state').state.settings?.localAiGpu === 'off' ? 'off' : 'auto' };
}

function stopLocalAi() { notchLocalAi?.stop(); }

let sectionTimer = null;
/** Se abrió o se cerró el panel o la IA rápida. Un instante después, porque pasar de uno a otro cierra y abre. */
function syncLocalAiSection() {
  if (!sectionTimer) {
    sectionTimer = setTimeout(() => {
      sectionTimer = null;
      const { state } = require('./state');
      const open = Boolean(state.isExpanded || state.aiQuickOpen);
      if (open || notchLocalAi) getLocalAi().setSectionOpen(open);
    }, 0);
    sectionTimer.unref?.();
  }
}

module.exports = { createLocalAi, timingLine, estimateTokens, contextFor, KEEP, createDownloader, getLocalAi, aiSnapshot, stopLocalAi, syncLocalAiSection,
  localAiPid: () => notchLocalAi?.pid() || null, testFolder, model, plainModel, previousModel, visionModel, findDedicatedCard, dedicatedCard, packFiles, packBytes, gpuArgs, MAX_CONTEXT };
