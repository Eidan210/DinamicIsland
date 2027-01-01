'use strict';

// =============================================================================
//  node scripts/comparar-modelos.cjs — ¿Qué modelo le va mejor a Michi en tu PC?
// -----------------------------------------------------------------------------
//  Le pide lo mismo a cada modelo, con el motor y los ajustes de la app: las 53
//  frases de la memoria, órdenes de Hey Michi, traducir, resumir y repasar un
//  dictado. Se corrige con reglas fijas, no con otra IA. No cambia nada de Michi
//  ni lee lo tuyo: los textos son de ejemplo y los modelos nuevos van a su propia
//  carpeta. Antes de descargar dice cuánto pesa y pregunta.
//    node scripts/comparar-modelos.cjs            comparar
//    node scripts/comparar-modelos.cjs borrar     borrar los modelos de la prueba
//    node scripts/comparar-modelos.cjs --cambios  solo lo que cambió desde la última prueba y casos nuevos
//  Opciones: --cuales=1,2  --carpeta=<dónde guardarlos>  --motor=<llama-server.exe>
// =============================================================================

const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const readline = require('node:readline');
const { randomUUID } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { createDownloader, contextFor, gpuArgs, testFolder, findDedicatedCard, MAX_CONTEXT, model: current, plainModel, previousModel } = require('../main/local-ai');
const brain = require('../main/plus/know-me-ai-core');
const memory = require('./probar-memoria.cjs');

// Todos en 4 bits (Q4_K_M), de la misma cuenta que los de Michi, con la versión y el SHA-256 fijados. Licencia Apache 2.0.
// `args`: Qwen3.5 y Gemma 4 pueden «pensar» antes de contestar; se apaga para que respondan directo, como en la app.
const MODELS = Object.freeze([
  { ...previousModel, args: [] },
  { ...current, current: true },
  {
    name: 'Gemma 4 E4B', args: ['--reasoning', 'off'],
    file: 'gemma-4-E4B-it-Q4_K_M.gguf', bytes: 4_977_171_584,
    hash: '85a896a047553e842f25297ee5b031d64ff30147d9c4af17b1e4b394cd1fab87',
    source: 'https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF/resolve/bfc15c382204943c3a8fff0c750b94ae2364d7a3/',
  },
]);
// El Qwen3.5 4B de antes, sin la pieza (MTP) que propone palabras: solo lo usa medir-velocidad.cjs --escritura.
const PLAIN = Object.freeze({ ...plainModel, name: 'Qwen3.5 4B sin MTP' });
const SEED = 7; // con la misma semilla, repetir la prueba da casi lo mismo
const windows = process.platform === 'win32';

const comma = (value, digits = 1) => value.toFixed(digits).replace('.', ',');
const gb = bytes => `${comma(bytes / 1e9, bytes < 1e10 ? 2 : 0)} GB`;
const secs = ms => `${comma(ms / 1000)} s`;
const sizeOf = file => fs.statSync(file, { throwIfNoEntry: false })?.size || 0;
const defaultFolder = () => testFolder() || path.join(os.homedir(), '.cache', 'Michi-prueba-modelos');

function run(command, args) {
  return new Promise(resolve => execFile(command, args, { windowsHide: true, timeout: 10_000 }, (error, stdout, stderr) => resolve(error ? '' : `${stdout}\n${stderr}`.trim())));
}

/** Dónde está cada modelo: los que ya tiene Michi se usan desde su carpeta, sin copiarlos ni tocarlos. */
function locate(pack, folder) {
  const own = memory.folders.find(place => sizeOf(path.join(place, pack.file)) === pack.bytes);
  const directory = own || folder;
  const ready = sizeOf(path.join(directory, pack.file)) === pack.bytes;
  return { pack, directory, own: Boolean(own), ready, left: ready ? 0 : pack.bytes - Math.min(pack.bytes, sizeOf(path.join(directory, `${pack.file}.part`))) };
}

/** Borra solo los archivos de esta prueba, por su nombre exacto. Los que usa Michi están en otra carpeta. */
function removeModels(folder) {
  const gone = [];
  if (memory.folders.some(place => path.resolve(place) === path.resolve(folder))) throw new Error('Esa es la carpeta de Michi: ahí no borro nada.');
  for (const pack of [...MODELS, PLAIN]) {
    for (const name of [pack.file, `${pack.file}.part`]) {
      const file = path.join(folder, name);
      const bytes = sizeOf(file);
      if (!fs.existsSync(file)) continue;
      fs.rmSync(file);
      gone.push({ name, bytes });
    }
  }
  return gone;
}

// --- Descargar ---------------------------------------------------------------

async function download(place, { retries = 5, wait = 3000, write = text => process.stdout.write(text) } = {}) {
  const { pack, directory } = place;
  let speed = null;
  const downloader = createDownloader({ directory, pack, onChange() {
    const { phase, received, verifying, total } = downloader.state();
    if (phase !== 'downloading') return;
    if (verifying) { write(`\r  ${pack.name}: comprobando que llegó bien (SHA-256)…            `); return; }
    if (!received) return;
    speed ||= { at: Date.now(), from: received };
    const rate = (received - speed.from) / Math.max(1, Date.now() - speed.at) / 1000;
    write(`\r  ${pack.name}: ${Math.floor(received / total * 100)} % · ${gb(received)} de ${gb(total)}${rate > 0 ? ` · ${comma(rate)} MB/s` : ''}      `);
  } });
  stopNow.download = () => downloader.cancel();
  try {
    for (let turn = 0; ; turn++) {
      speed = null;
      if ((await downloader.download()).ok) { write(`\r  ${pack.name}: descargado y comprobado.                                   \n`); return; }
      const { error = 'Se canceló la descarga.' } = downloader.state();
      write(`\n  ${error}\n`);
      if (stopNow.stopping || turn >= retries || /Libera/.test(error)) throw new Error(`${pack.name} no terminó de descargarse. Lo que bajó se queda guardado: vuelve a correr el comando y sigue desde ahí.`);
      write('  Lo intento otra vez desde donde iba…\n');
      await delay(wait);
    }
  } finally { stopNow.download = null; }
}

// --- El motor, abierto como lo abre main/local-ai.js -------------------------

const stopNow = { download: null, engine: null, stopping: false };

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer().once('error', reject);
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
}

/** Los mismos argumentos que serverArgs en main/local-ai.js (lo comprueba el test), más los de cada modelo. */
function engineArgs({ pack, directory }, { port, alias, context, gpu, fast, card }) {
  return ['--model', path.join(directory, pack.file), '--alias', alias, '--host', '127.0.0.1', '--port', String(port),
    '--ctx-size', String(context), '--parallel', '1', '--threads', String(Math.max(1, Math.min(6, os.availableParallelism() - 2))),
    '--no-webui', '--jinja', '--fit', 'off', '--cache-ram', '0', ...gpuArgs(gpu), ...(pack.args || []), ...(card ? pack.onCard || [] : []), ...(pack.extra || []), ...(fast ? pack.fast : [])];
}

async function openOnce(executable, place, context, gpu, { fast = false, card = false } = {}) {
  const started = Date.now();
  const port = await freePort();
  const key = randomUUID();
  const alias = `prueba-${randomUUID()}`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^LLAMA_/i.test(name)));
  const child = spawn(executable, engineArgs(place, { port, alias, context, gpu, fast, card }),
    { cwd: path.dirname(executable), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...env, LLAMA_API_KEY: key } });
  const engine = { child, gpu, fast, alive: true, log: '', url: `http://127.0.0.1:${port}`, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, alias };
  child.stderr.on('data', chunk => { engine.log = (engine.log + chunk).slice(-40_000); });
  const lost = () => { engine.alive = false; };
  child.once('error', lost);
  child.once('exit', lost);
  stopNow.engine = () => child.kill();
  while (engine.alive && Date.now() - started < 180_000) {
    try {
      const response = await fetch(`${engine.url}/v1/models`, { signal: AbortSignal.timeout(1000), headers: engine.headers });
      const data = await response.json();
      if (response.ok && data.data?.some(entry => entry.id === alias)) return Object.assign(engine, { loadMs: Date.now() - started });
    } catch { /* todavía está cargando */ }
    await delay(40);
  }
  await close(engine);
  return engine;
}

/** Como la app: con la tarjeta gráfica (y la escritura rápida, si la tarjeta es dedicada) y, si no cabe, solo con el procesador. */
async function open(executable, place, context) {
  const card = Boolean(place.pack.fast) && await findDedicatedCard(executable);
  const room = card && place.pack.wholeOnCard ? MAX_CONTEXT : context;
  if (card) {
    const quick = await openOnce(executable, place, room, 'auto', { fast: true, card });
    if (quick.loadMs !== undefined || stopNow.stopping) return quick;
  }
  const first = await openOnce(executable, place, room, 'auto', { card });
  if (first.loadMs !== undefined || stopNow.stopping) return first;
  const second = await openOnce(executable, place, context, 'off');
  return Object.assign(second, { gpuLog: first.log });
}

async function close(engine) {
  if (engine.alive) {
    const gone = new Promise(resolve => engine.child.once('exit', resolve));
    engine.child.kill();
    await Promise.race([gone, delay(5000)]);
  }
  stopNow.engine = null;
}

async function ask(engine, { messages, maxTokens, temperature, schema }) {
  const body = { model: engine.alias, messages, stream: true, max_tokens: maxTokens, temperature, seed: SEED };
  if (schema) body.response_format = { type: 'json_schema', json_schema: { name: 'respuesta', strict: true, schema } };
  const started = Date.now();
  const response = await fetch(`${engine.url}/v1/chat/completions`, { method: 'POST', headers: engine.headers, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw new Error(`el motor contestó ${response.status}: ${(await response.text()).slice(0, 300)}`);
  let text = '';
  let thought = '';
  let speed = 0;
  let first = 0;
  let timings = null;
  let buffer = '';
  const decoder = new TextDecoder();
  const read = line => {
    if (!line.startsWith('data:') || line.includes('[DONE]')) return;
    const packet = JSON.parse(line.slice(5));
    if (packet.error) throw new Error(`el motor falló: ${packet.error.message || ''}`);
    const piece = packet.choices?.[0]?.delta?.content || '';
    if (piece && !first) first = Date.now() - started;
    text += piece;
    thought += packet.choices?.[0]?.delta?.reasoning_content || '';
    timings = packet.timings || timings;
    speed = packet.timings?.predicted_per_second || speed;
  };
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    lines.forEach(read);
  }
  read(buffer);
  return { text, thought, speed, ms: Date.now() - started, first, read: timings?.prompt_n, reused: timings?.cache_n };
}

// --- Lo que gasta ------------------------------------------------------------

async function graphics() {
  const line = (await run('nvidia-smi', ['--query-gpu=name,memory.used,memory.total', '--format=csv,noheader,nounits'])).split('\n')[0];
  const [name, used, total] = line.split(',').map(part => part.trim());
  return Number(total) ? { name, used: Number(used) * 1048576, total: Number(total) * 1048576 } : null;
}

/** Lo más que llegó a ocupar el motor en la RAM. */
async function peakRam(pid) {
  if (windows) return Number(await run('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${Number(pid)}).PeakWorkingSet64`])) || 0;
  const status = await fs.promises.readFile(`/proc/${pid}/status`, 'utf8').catch(() => '');
  return Number(/VmHWM:\s+(\d+)/.exec(status)?.[1] || 0) * 1024;
}

/** Programas abiertos que falsearían la prueba. */
async function busy() {
  if (!windows) return [];
  const list = await run('tasklist', ['/FO', 'CSV', '/NH']);
  return [...new Set([...list.matchAll(/^"((?:Michi|Notch|llama-server)\.exe)"/gim)].map(match => match[1]))];
}

// --- Los casos ---------------------------------------------------------------

function memoryCases(phrases = require('../test/memoria-ia-frases.cjs')) {
  return phrases.map(phrase => {
    const facts = phrase.facts.map((text, index) => ({ id: `ka${index}`, text, at: index, source: 'auto' }));
    return { name: phrase.m, skip: !brain.worthAsking(phrase.m), // la app ni le pregunta al modelo
      messages: brain.buildMessages([phrase.m], facts), schema: brain.buildSchema(1, facts.length), maxTokens: 480, temperature: 0,
      judge(raw) {
        const answer = raw === null ? null : JSON.parse(raw);
        const { ok, said } = memory.verdict(phrase, answer ? brain.readDecision(answer, [phrase.m], facts) || [] : [], facts);
        const dropped = answer?.recuerdos?.map(item => item.texto || item.accion).join(' · ');
        return { ok, said: said === 'nada' && dropped ? `nada (Michi descartó: ${dropped})` : said, why: `debía ${{ save: 'guardar', change: 'corregir', forget: 'olvidar', none: 'no guardar nada' }[phrase.want]}` };
      } };
  });
}
const allTasks = () => [{ id: 'memoria', name: 'Memoria', changed: true, cases: memoryCases() }, ...require('../test/modelos-casos.cjs')];
/** `--cambios`: solo lo que el modelo recibe distinto desde la última prueba, y los casos nuevos, que no se usaron para ajustar nada. */
const changedTasks = () => [...allTasks().filter(task => task.changed),
  { id: 'nuevos', name: 'Casos nuevos', cases: [...memoryCases(require('../test/memoria-ia-frases.cjs').fresh), ...require('../test/modelos-casos.cjs').fresh] }];

const middle = list => list.slice().sort((a, b) => a - b)[list.length >> 1] || 0;

async function measure(executable, place, tasks, { print, note }) {
  const { pack } = place;
  const context = Math.max(...tasks.flatMap(task => task.cases.map(item => contextFor(item.messages, item))));
  const before = await graphics();
  print(`\n${pack.name}: abriendo el modelo…`);
  let engine = await open(executable, place, context);
  note(`\n================ ${pack.name} · ${pack.file}\n`);
  if (engine.loadMs === undefined) {
    const reason = engine.log.trim().split('\n').slice(-12).join('\n');
    note(`El motor no pudo abrirlo:\n${reason}\n`);
    print(`  No se pudo abrir. Lo último que dijo el motor:\n${reason}`);
    return { name: pack.name, failed: true };
  }
  const report = { name: pack.name, loadMs: engine.loadMs, gpu: engine.gpu, context, tasks: [], ram: 0, vram: null, thought: 0, errors: 0, first: 0, times: [], speeds: [] };
  if (engine.gpuLog !== undefined) note(`No cupo en la tarjeta gráfica:\n${engine.gpuLog.trim().split('\n').slice(-12).join('\n')}\n`);
  print(`  Abierto en ${secs(engine.loadMs)}${engine.gpu === 'off' ? ', solo con el procesador (en la tarjeta no cupo)' : ''}.`);
  try {
    for (const task of tasks) {
      const score = { id: task.id, name: task.name, ok: 0, all: task.cases.length, times: [], failed: [] };
      report.tasks.push(score);
      note(`\n--- ${task.name}\n`);
      for (const [index, item] of task.cases.entries()) {
        if (process.stdout.isTTY) process.stdout.write(`\r  ${task.name}: ${index + 1} de ${task.cases.length}   `);
        let verdict;
        let took = '';
        let raw = '';
        try {
          if (item.skip) verdict = item.judge(null);
          else {
            if (!engine.alive) engine = await open(executable, place, context);
            if (engine.loadMs === undefined) throw Object.assign(new Error('El motor se cerró y no volvió a abrir.'), { fatal: true });
            let answer = await ask(engine, item);
            const again = item.again?.(answer.text); // la app también lo pide otra vez
            if (again) { const second = await ask(engine, again); answer = { ...second, ms: answer.ms + second.ms, thought: answer.thought || second.thought }; }
            if (item.schema) raw = answer.text;
            took = ` [${secs(answer.ms)}]`;
            if (!report.first) report.first = answer.ms; // la primera calienta el motor: va aparte
            else { score.times.push(answer.ms); report.times.push(answer.ms); }
            if (answer.speed) report.speeds.push(answer.speed);
            if (answer.thought) report.thought += 1;
            verdict = answer.text.trim() ? item.judge(answer.text) : { ok: false, said: '', why: 'no contestó nada' };
            if (verdict.ok && item.limitMs && answer.ms > item.limitMs) verdict = { ...verdict, ok: false, why: `tardó más de ${item.limitMs / 1000} s y Michi no lo espera tanto` };
          }
        } catch (error) {
          if (error.fatal || stopNow.stopping) throw error;
          report.errors += 1;
          await delay(300); // si el motor se cerró, que dé tiempo a enterarse
          verdict = { ok: false, said: '', why: error instanceof SyntaxError ? 'la respuesta quedó cortada' : error.message };
        }
        if (verdict.ok) score.ok += 1; else score.failed.push({ name: item.name, said: verdict.said, why: verdict.why });
        note(`${verdict.ok ? '✅' : '❌'}${took} ${item.name}\n     → ${verdict.said.replace(/\n/g, '\n       ')}${verdict.ok ? '' : `\n     (${verdict.why})`}${raw ? `\n     = ${raw.replace(/\s+/g, ' ').trim()}` : ''}\n`);
      }
      print(`${process.stdout.isTTY ? '\r' : ''}  ${task.name}: ${score.ok} de ${score.all}${score.times.length ? ` · ${secs(middle(score.times))} cada una` : ''}          `);
      const now = before && await graphics();
      if (now) report.vram = Math.max(report.vram || 0, now.used - before.used);
    }
    if (engine.alive) report.ram = await peakRam(engine.child.pid);
  } catch (error) {
    if (!error.fatal) throw error;
    note(`\n${error.message}\n${engine.log.trim().split('\n').slice(-12).join('\n')}\n`);
    print(`  ${error.message}`);
    report.cut = true;
  } finally { await close(engine); }
  return report;
}

function summary(reports, pc) {
  const lines = ['----- copia desde aquí -----', `Prueba de modelos de Michi · ${pc}`];
  for (const report of reports) {
    if (report.failed) { lines.push('', `${report.name}: el motor no pudo abrirlo.`); continue; }
    const ok = report.tasks.reduce((sum, task) => sum + task.ok, 0);
    const all = report.tasks.reduce((sum, task) => sum + task.all, 0);
    lines.push('', `${report.name}: ${ok} de ${all} aciertos${report.cut ? ' (se cortó: el motor se cerró)' : ''}`,
      `  ${report.tasks.map(task => `${task.name} ${task.ok}/${task.all}`).join(' · ')}`,
      `  Cada respuesta ${secs(middle(report.times))}, la más lenta ${secs(Math.max(0, ...report.times))}, la primera ${secs(report.first)}${report.speeds.length ? `, ${Math.round(middle(report.speeds))} tokens por segundo` : ''}`,
      `  Abre en ${secs(report.loadMs)} · RAM ${report.ram ? gb(report.ram) : 'sin medir'} · tarjeta ${report.gpu === 'off' ? 'no cupo, usó el procesador' : report.vram === null ? 'sin medir' : gb(Math.max(0, report.vram))}`);
    if (report.vram !== null && report.gpu !== 'off' && report.vram < 5e8) lines.push('  Ojo: la tarjeta casi no subió; puede que haya contestado el procesador.');
    if (report.thought) lines.push(`  Ojo: pensó antes de contestar en ${report.thought} respuestas, y eso no debía pasar.`);
    if (report.errors) lines.push(`  Ojo: ${report.errors} respuestas fallaron por un error del motor.`);
  }
  lines.push('----- hasta aquí -----');
  return lines.join('\n');
}

// --- Consola -----------------------------------------------------------------

/** Pregunta en la consola. Si no hay quien conteste (o se cierra), vale como no contestar. */
function question(text) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.on('SIGINT', () => { rl.close(); process.emit('SIGINT'); });
    rl.once('close', () => resolve(null));
    rl.question(text, answer => { resolve(answer.trim()); rl.close(); });
  });
}
const yes = answer => /^(?:s|si|sí|y|yes)$/i.test(answer || '');

/** «1 3», «1,3»… → los modelos elegidos. Vacío: todos. */
function choose(answer, models = MODELS) {
  if (answer === null) return [];
  const numbers = (answer.match(/\d+/g) || []).map(Number);
  if (!answer.trim()) return [...models];
  return models.filter((_, index) => numbers.includes(index + 1));
}

async function main(argv) {
  const option = name => argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const folder = path.resolve(option('carpeta') || defaultFolder());
  const say = text => console.log(text);

  if (argv.includes('borrar')) {
    const there = [...MODELS, PLAIN].flatMap(({ file }) => [file, `${file}.part`]).map(name => path.join(folder, name)).filter(file => fs.existsSync(file));
    if (!there.length) return say(`No hay modelos de la prueba en ${folder}`);
    there.forEach(file => say(`  ${path.basename(file)}  ${gb(sizeOf(file))}`));
    if (!yes(await question(`¿Borro estos archivos de ${folder}? Los que usa Michi no se tocan. (s/N) `))) return say('No borré nada.');
    const gone = removeModels(folder);
    return say(`Borrado: ${gone.length} ${gone.length === 1 ? 'archivo' : 'archivos'}, ${gb(gone.reduce((sum, item) => sum + item.bytes, 0))} libres.`);
  }

  const executable = memory.engines.find(file => fs.existsSync(file)); // --motor=… va el primero
  if (!executable) throw new Error(`No encuentro el motor. Corre antes «npm run prepare:local-ai» o usa --motor=…\n${memory.engines.join('\n')}`);

  const places = MODELS.map(pack => locate(pack, folder));
  say('Modelos que puedo comparar:');
  places.forEach(({ pack, own, ready, left }, index) => say(`  ${index + 1}. ${pack.name}${pack.current ? ' (el de hoy)' : ''}  ${gb(pack.bytes)}  ${own ? 'ya lo tienes en Michi' : ready ? 'ya descargado' : left < pack.bytes ? `faltan ${gb(left)}` : 'por descargar'}`));
  const picked = choose(option('cuales') ?? await question('¿Cuáles comparo? Enter para los tres, o sus números (por ejemplo 1 2): ')).map(pack => places.find(place => place.pack === pack));
  if (!picked.length) return say('No elegiste ninguno. No hice nada.');

  const open = await busy();
  if (open.length) {
    say(`\nEstá abierto: ${open.join(', ')}. Ciérralo (Michi, desde su icono junto al reloj), porque dos modelos a la vez falsean los tiempos y la memoria.`);
    if (!yes(await question('¿Sigo de todas formas? (s/N) '))) return say('No hice nada.');
  }

  const left = picked.reduce((sum, place) => sum + place.left, 0);
  if (left) {
    fs.mkdirSync(folder, { recursive: true });
    const disk = fs.statfsSync(folder);
    const free = disk.bavail * disk.bsize;
    say(`\nVoy a descargar ${gb(left)} de huggingface.co en ${folder}\nTe quedan ${gb(free)} libres en ese disco.`);
    if (free < left + 2e9) throw new Error(`No alcanza: libera espacio hasta tener ${gb(left + 2e9)}, o elige menos modelos.`);
    if (!yes(await question('¿Los descargo? (s/N) '))) return say('No descargué nada.');
    for (const place of picked) if (!place.ready) await download(place);
  }

  const card = await graphics();
  if (os.freemem() < 3e9) say(`\nOjo: solo quedan ${gb(os.freemem())} de RAM libres. Cierra el navegador y otros programas para que el resultado sea justo.`);
  for (const { pack } of picked) if (card && card.total - card.used < pack.bytes * 0.9) say(`Ojo: ${pack.name} va muy justo en tu tarjeta (${gb(card.total - card.used)} libres): puede salir más lento.`);

  const stamp = new Date();
  const two = value => String(value).padStart(2, '0');
  const file = path.join(folder, `resultados-${stamp.getFullYear()}-${two(stamp.getMonth() + 1)}-${two(stamp.getDate())}-${two(stamp.getHours())}${two(stamp.getMinutes())}.txt`);
  fs.mkdirSync(folder, { recursive: true });
  const note = text => fs.appendFileSync(file, text);
  const version = /build (\d+)/.exec(await run(executable, ['--version']))?.[1];
  const pc = [`${os.cpus()[0]?.model.trim()}`, `${Math.round(os.totalmem() / 2 ** 30)} GB de RAM`, card ? `${card.name} de ${Math.round(card.total / 2 ** 30)} GB` : 'sin datos de la tarjeta', version && `motor b${version}`].filter(Boolean).join(' · ');
  note(`Prueba de modelos de Michi · ${pc}\n`);

  const tasks = argv.includes('--cambios') ? changedTasks() : allTasks();
  say(`\nCada modelo hace ${tasks.reduce((sum, task) => sum + task.cases.length, 0)} pruebas. No uses la PC mientras tanto; Ctrl+C lo detiene.`);
  const reports = [];
  for (const place of picked) reports.push(await measure(executable, place, tasks, { print: say, note }));
  const text = summary(reports, pc);
  note(`\n${text}\n`);
  say(`\n${text}\n\nCada respuesta, con lo que falló y por qué, está en:\n${file}`);
  if (picked.some(place => !place.own)) say('Para borrar los modelos de la prueba: node scripts/comparar-modelos.cjs borrar');
}

module.exports = { MODELS, PLAIN, run, yes, question, gb, defaultFolder, busy, graphics, peakRam, locate, removeModels, download, engineArgs, open, close, ask, measure, summary, choose, allTasks, changedTasks, memoryCases };

if (require.main === module) {
  process.on('exit', () => stopNow.engine?.());
  process.on('SIGINT', () => {
    stopNow.stopping = true;
    console.log('\nDetenido. Lo que se descargó se queda guardado; el modelo ya se cerró.');
    stopNow.download?.();
    process.exit(130);
  });
  main(process.argv.slice(2)).catch(error => { console.error(`\n${error.message}`); process.exitCode = 1; });
}
