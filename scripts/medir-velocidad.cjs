'use strict';

// =============================================================================
//  node scripts/medir-velocidad.cjs — ¿Cuánto tarda en contestar la IA de tu equipo?
// -----------------------------------------------------------------------------
//  Tiene la misma charla de ejemplo con cada modelo que ya tengas, dos veces: como
//  Michi la mandaba antes y como la manda ahora. Mide cuánto tarda en abrir, en
//  escribir la primera palabra y cuántas palabras escribe por segundo. No descarga
//  nada, no lee tus chats ni cambia nada de Michi. Ciérralo antes. Tarda unos 3 minutos.
//    node scripts/medir-velocidad.cjs --escritura   ¿cuánto acelera MTP al escribir? Mide Qwen3.5 sin MTP y con él.
//    Si falta alguno de los dos, lo descarga (pregunta antes) a la carpeta de la prueba. Se borra con: comparar-modelos.cjs borrar
//    node scripts/medir-velocidad.cjs --todo   lo que hace falta para afinarla: cómo abre, cómo escribe y si acierta
//    igual. Un solo comando, sin descargar nada. Deja un archivo con todo; de tu registro solo copia los tiempos.
//  Opciones: --carpeta=<donde están los modelos de la prueba>  --motor=<llama-server.exe>
// =============================================================================

const fs = require('node:fs');
const path = require('node:path');
const { findDedicatedCard, previousModel } = require('../main/local-ai');
const compare = require('./comparar-modelos.cjs');
const memory = require('./probar-memoria.cjs');
const { localTurns } = require('../main/local-chat');

const SYSTEM = 'Eres el asistente de chat de Michi, una app de escritorio. Responde en el idioma del usuario, de forma clara y breve (usa listas cortas cuando ayuden). '
  + 'No tienes herramientas: no puedes leer archivos, ejecutar comandos ni navegar por internet.';
const QUESTIONS = ['¿Qué es una clase en Java? Explícamelo con un ejemplo corto.', '¿Y en qué se diferencia de un objeto?', 'Dame un ejemplo con una tienda de mascotas.',
  '¿Qué hace el constructor en ese ejemplo?', 'Resume en tres líneas lo que me has explicado.'];

/** Así iba la charla antes: en un solo texto que terminaba distinto en cada turno. */
function before(history) {
  const turns = history.map(message => `${message.role === 'user' ? 'Usuario' : 'IA local'}: ${message.text}`);
  return [{ role: 'system', content: SYSTEM }, { role: 'user', content: turns.length <= 1 ? history.at(-1).text
    : `Esta es la conversación hasta ahora (tú eres IA local; puede que otro asistente también haya respondido):\n\n${turns.join('\n\n')}\n\nResponde al último mensaje del usuario.` }];
}
const now = (history, next) => [{ role: 'system', content: SYSTEM }, ...localTurns(history, { next })];

/** Una charla entera. `ahead`: lee lo anterior mientras escribes, como hace Michi ahora. */
async function talk(engine, build, ahead, note) {
  const history = [];
  const turns = [];
  for (const question of QUESTIONS) {
    const reading = ahead ? (await compare.ask(engine, { messages: now(history, question.slice(0, 6)), maxTokens: 1, temperature: 0 })).ms : 0;
    history.push({ role: 'user', text: question, status: 'done' });
    const answer = await compare.ask(engine, { messages: build(history), maxTokens: 300, temperature: 0.4 });
    history.push({ role: 'assistant', provider: 'local', text: answer.text.trim(), status: 'done' });
    turns.push({ ...answer, reading });
    note(`\n${question}\n  primera palabra ${secs(answer.first)} · leyó ${answer.read ?? '?'} tokens, ${answer.reused ?? '?'} ya leídos${ahead ? ` · mientras escribías ${secs(reading)}` : ''}\n${answer.text.trim()}\n`);
  }
  return turns;
}

const secs = ms => `${(ms / 1000).toFixed(2).replace('.', ',')} s`;
const middle = list => list.slice().sort((a, b) => a - b)[list.length >> 1] || 0;

async function measure(executable, place, { print, note }) {
  print(`\n${place.pack.name}`);
  const result = { name: place.pack.name };
  for (const [key, title, build, ahead] of [['before', 'antes', before, false], ['now', 'ahora', now, true]]) {
    const engine = await compare.open(executable, place, 8192);
    if (engine.loadMs === undefined) { print('  El motor no pudo abrirlo.'); return { ...result, failed: true }; }
    note(`\n================ ${place.pack.name} · ${title}\n`);
    try {
      const turns = await talk(engine, build, ahead, note);
      const later = turns.slice(1);
      result[key] = { load: engine.loadMs, opening: turns[0].first, first: middle(later.map(turn => turn.first)), slowest: Math.max(...later.map(turn => turn.first)),
        read: later.reduce((sum, turn) => sum + (turn.read || 0), 0), speed: middle(turns.map(turn => turn.speed)), reading: middle(turns.map(turn => turn.reading)), gpu: engine.gpu };
    } finally { await compare.close(engine); }
    print(`  ${title}: primera palabra en ${secs(result[key].first)}`);
  }
  return result;
}

// --- ¿Escribe más rápido con MTP? --------------------------------------------

const WRITING = [
  ['Explicar', 'Explícame qué es la programación orientada a objetos, con ejemplos de la vida diaria.'],
  ['Código', 'Escribe en Java una clase CuentaBancaria con depositar, retirar y consultar saldo, y un main que la use.'],
  ['Lista', 'Dame diez ideas de hábitos para estudiar mejor, cada una con una frase que diga por qué sirve.'],
  ['Correo', 'Escribe un correo formal para pedirle a mi profesor dos días más de plazo para el proyecto final.'],
];
const DRAFTS = [1, 2, 3]; // cuántas palabras propone cada vez: más no siempre es mejor

/** Cada forma de abrirlo: sin MTP y con él, proponiendo 1, 2 o 3. Michi usa 2. */
const variants = (base, fast) => [{ name: 'Sin MTP', place: base },
  ...DRAFTS.map(count => ({ name: `Con MTP, ${count}`, place: { ...fast, pack: { ...fast.pack, fast: [...fast.pack.fast.slice(0, -1), String(count)] } } }))];

async function measureWriting(executable, { name, place }, { print, note }) {
  const card = await compare.graphics();
  const engine = await compare.open(executable, place, 4096);
  if (engine.loadMs === undefined) {
    note(`\n================ ${name}\nNo abrió:\n${engine.log.trim().split('\n').slice(-12).join('\n')}\n`);
    print(`  ${name}: el motor no pudo abrirlo`);
    return { name, failed: true };
  }
  note(`\n================ ${name}\n`);
  try {
    // una de calentamiento: la primera vez que la tarjeta ve un modelo prepara sus programas
    await compare.ask(engine, { messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: 'Cuéntame un dato curioso de los gatos.' }], maxTokens: 60, temperature: 0.4 });
    const speeds = [];
    const firsts = [];
    for (const [title, question] of WRITING) {
      const answer = await compare.ask(engine, { messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: question }], maxTokens: 400, temperature: 0.4 });
      speeds.push(answer.speed);
      firsts.push(answer.first);
      note(`\n${title}: ${Math.round(answer.speed)} tokens por segundo\n${answer.text.trim()}\n`);
    }
    const now = card && await compare.graphics();
    const result = { name, speed: speeds.reduce((sum, value) => sum + value, 0) / speeds.length, speeds, first: middle(firsts), gpu: engine.gpu,
      ram: await compare.peakRam(engine.child.pid), vram: now ? now.used - card.used : null, load: engine.loadMs };
    print(`  ${name}: ${Math.round(result.speed)} tokens por segundo`);
    return result;
  } finally { await compare.close(engine); }
}

function writingSummary(results, pc) {
  const base = results[0];
  const lines = ['----- copia desde aquí -----', `Escritura de Qwen3.5 4B · ${pc}`];
  for (const result of results) {
    if (result.failed) { lines.push('', `${result.name}: el motor no pudo abrirlo.`); continue; }
    const gain = !base.failed && result !== base ? ` (${result.speed >= base.speed ? '+' : '−'}${Math.abs(Math.round((result.speed / base.speed - 1) * 100))} %)` : '';
    lines.push('', `${result.name}: ${Math.round(result.speed)} tokens por segundo${gain}`,
      `  ${WRITING.map(([title], index) => `${title} ${Math.round(result.speeds[index])}`).join(' · ')}`,
      `  Primera palabra ${secs(result.first)} · abre en ${secs(result.load)} · RAM ${result.ram ? compare.gb(result.ram) : 'sin medir'} · tarjeta ${result.gpu === 'off' ? 'no cupo, usó el procesador' : result.vram === null ? 'sin medir' : compare.gb(Math.max(0, result.vram))}`);
  }
  lines.push('----- hasta aquí -----');
  return lines.join('\n');
}

// --- --todo: qué ajustes la aceleran sin que acierte menos --------------------

const withArgs = (place, extra, fast) => ({ ...place, pack: { ...place.pack, extra, ...(fast ? { fast } : {}) } });
/** Formas de abrir el mismo modelo. Ninguna cambia lo que contesta: solo cómo llega el archivo a la tarjeta. */
const OPENINGS = [
  ['Como la que tienes', []],
  ['Como antes, con el archivo también en la RAM', ['--load-mode', 'mmap']],
];
/** Cuántas palabras propone, y desde qué confianza: con dudas se calla antes y no pierde la jugada. */
const DRAFTING = [['2 palabras (hoy)', 2, 0], ['3 si está segura', 3, 0.6], ['4 si está muy segura', 4, 0.8]];
const draftArgs = (count, sure) => ['--spec-type', 'draft-mtp', '--spec-draft-n-max', String(count), ...(sure ? ['--spec-draft-p-min', String(sure)] : [])];
const DIRECT = `${SYSTEM} Empieza directamente por la respuesta: sin saludo, sin repetir la pregunta y sin despedida ni ofrecer más ayuda.`;

/** Lo que ocupa el motor en la RAM: ahora y lo más que llegó a ocupar. */
async function ram(pid) {
  if (process.platform !== 'win32') return { now: 0, peak: await compare.peakRam(pid) };
  const [now, peak] = (await compare.run('powershell.exe', ['-NoProfile', '-Command', `$p = Get-Process -Id ${Number(pid)}; "$($p.WorkingSet64) $($p.PeakWorkingSet64)"`])).split(/\s+/).map(Number);
  return { now: now || 0, peak: peak || 0 };
}

/** Los últimos tiempos de verdad que apuntó Michi. El registro no guarda lo que escribes, y aquí solo salen esas líneas. */
function realTimes(folders, count = 20) {
  for (const folder of folders) {
    const file = path.join(folder, '..', 'logs', 'michi.log');
    const lines = [`${file}.old`, file].flatMap(name => { try { return fs.readFileSync(name, 'utf8').split(/\r?\n/); } catch { return []; } })
      .filter(line => /\[ia local\] (?:motor ya abierto|abrir el motor|abierto en|.+ (?:no )?abrió)/.test(line));
    if (lines.length) return lines.slice(-count);
  }
  return [];
}

const average = list => list.reduce((sum, value) => sum + value, 0) / (list.length || 1);
const question = (system, content) => [{ role: 'system', content: system }, { role: 'user', content }];

async function measureAll(executable, place, { print, note }) {
  const failed = (name, engine) => { note(`\n${name} no abrió:\n${engine.log.trim().split('\n').slice(-12).join('\n')}\n`); print(`  ${name}: el motor no pudo abrirlo`); return { name, failed: true }; };
  const asked = Date.now();
  const result = { card: await findDedicatedCard(executable), cardMs: Date.now() - asked };

  print('\n1 de 3 · Cómo abre');
  const openings = OPENINGS.map(([name, extra]) => ({ name, place: withArgs(place, extra), loads: [], firsts: [], ram: null }));
  const warmUp = await compare.open(executable, openings[0].place, 4096); // la primera vez el archivo viene del disco: no cuenta
  if (warmUp.loadMs === undefined) throw new Error(`El motor no pudo abrir ${place.pack.name}:\n${warmUp.log.trim().split('\n').slice(-12).join('\n')}`);
  result.coldMs = warmUp.loadMs;
  await compare.close(warmUp);
  for (let round = 0; round < 2; round++) {
    for (const item of openings) {
      if (item.failed) continue;
      const engine = await compare.open(executable, item.place, 4096);
      if (engine.loadMs === undefined) { Object.assign(item, failed(item.name, engine)); continue; }
      try {
        const answer = await compare.ask(engine, { messages: question(SYSTEM, 'Di hola.'), maxTokens: 12, temperature: 0 });
        item.loads.push(engine.loadMs); item.firsts.push(answer.first); item.gpu = engine.gpu; item.fast = engine.fast;
        if (round) item.ram = await ram(engine.child.pid);
      } finally { await compare.close(engine); }
    }
  }
  result.openings = openings.map(({ place: _place, loads, firsts, ...item }) => ({ ...item, load: average(loads), first: average(firsts) }));
  for (const item of result.openings) if (!item.failed) print(`  ${item.name}: ${secs(item.load + item.first)} hasta la primera palabra`);

  print('\n2 de 3 · Cómo escribe');
  result.writing = [];
  for (const [index, [name, count, sure]] of DRAFTING.entries()) {
    const engine = await compare.open(executable, withArgs(place, [], draftArgs(count, sure)), 4096);
    if (engine.loadMs === undefined) { result.writing.push(failed(name, engine)); continue; }
    try {
      await compare.ask(engine, { messages: question(SYSTEM, 'Cuéntame un dato curioso de los gatos.'), maxTokens: 60, temperature: 0.4 });
      const run = async (system, title) => {
        const speeds = []; const sizes = []; const times = [];
        for (const [topic, content] of WRITING) {
          const answer = await compare.ask(engine, { messages: question(system, content), maxTokens: 720, temperature: 0.4 });
          speeds.push(answer.speed); times.push(answer.ms); sizes.push(answer.text.trim().split(/\s+/).length);
          note(`\n${title} · ${topic}: ${Math.round(answer.speed)} tokens por segundo, ${secs(answer.ms)}\n${answer.text.trim()}\n`);
        }
        return { speed: average(speeds), speeds, words: average(sizes), ms: average(times) };
      };
      result.writing.push({ name, ...await run(SYSTEM, name) });
      if (!index) result.direct = await run(DIRECT, 'Directo al grano');
      print(`  ${name}: ${Math.round(result.writing.at(-1).speed)} tokens por segundo`);
    } finally { await compare.close(engine); }
  }
  return result;
}

const short = text => { const line = String(text || '').replace(/\s+/g, ' ').trim(); return line.length > 110 ? `${line.slice(0, 109)}…` : line; };

function allSummary(result, { pc, model, real, score, missed = [] }) {
  const size = bytes => (bytes ? compare.gb(bytes) : 'sin medir');
  const lines = ['----- copia desde aquí -----', `Afinar la IA local · ${pc}`, `Michi responde hoy con: ${model}`,
    `Tarjeta dedicada: ${result.card ? 'sí' : 'no la vio el motor'} (tardó ${secs(result.cardMs)} en decirlo)`, '', `Abrir (la primera vez, ${secs(result.coldMs)})`];
  for (const item of result.openings) {
    lines.push(item.failed ? `  ${item.name}: no abrió` : `  ${item.name}: ${secs(item.load)} + ${secs(item.first)} hasta la primera palabra · RAM ${size(item.ram?.now)} (pico ${size(item.ram?.peak)})${item.gpu === 'off' ? ' · solo procesador' : ''}`);
  }
  lines.push('', 'Escribir');
  for (const item of result.writing) lines.push(item.failed ? `  ${item.name}: no abrió` : `  ${item.name}: ${Math.round(item.speed)} tokens por segundo (${WRITING.map(([title], index) => `${title} ${Math.round(item.speeds[index])}`).join(' · ')})`);
  const today = result.writing[0];
  if (result.direct && !today.failed) lines.push(`  Respuesta entera: hoy ${secs(today.ms)} y ${Math.round(today.words)} palabras; directa al grano ${secs(result.direct.ms)} y ${Math.round(result.direct.words)}`);
  if (score) lines.push('', `Aciertos: ${score}`);
  for (const { task, name, said, why } of missed) lines.push(`  ${task} · ${short(name)}`, `    contestó: ${short(said) || 'nada'}`, `    ${short(why)}`);
  lines.push('', real.length ? 'Tus últimas respuestas en Michi' : 'Michi aún no ha apuntado respuestas de la IA local.', ...real.map(line => `  ${line.trim()}`), '----- hasta aquí -----');
  return lines.join('\n');
}

function summary(results, pc) {
  const lines = ['----- copia desde aquí -----', `Velocidad de la IA local · ${pc}`];
  for (const { name, failed, before: old, now: fresh } of results) {
    lines.push('');
    if (failed) { lines.push(`${name}: el motor no pudo abrirlo.`); continue; }
    lines.push(`${name} (abre en ${secs(old.load)}, ${Math.round(fresh.speed)} tokens por segundo${old.gpu === 'off' ? ', solo con el procesador' : ''})`,
      `  Primera palabra al empezar: antes ${secs(old.opening)}, ahora ${secs(fresh.opening)}`,
      `  Primera palabra en la charla: antes ${secs(old.first)} (la peor ${secs(old.slowest)}), ahora ${secs(fresh.first)} (la peor ${secs(fresh.slowest)})`,
      `  Tokens que leyó después de enviar: antes ${old.read}, ahora ${fresh.read}`,
      `  Lo que lee mientras escribes: ${secs(fresh.reading)}`);
  }
  lines.push('----- hasta aquí -----');
  return lines.join('\n');
}

async function main(argv) {
  const folder = path.resolve(argv.find(arg => arg.startsWith('--carpeta='))?.slice(10) || compare.defaultFolder());
  const executable = memory.engines.find(file => fs.existsSync(file));
  if (!executable) throw new Error(`No encuentro el motor. Corre antes «npm run prepare:local-ai» o usa --motor=…\n${memory.engines.join('\n')}`);
  const writing = argv.includes('--escritura');
  const everything = argv.includes('--todo');
  const all = (writing ? [compare.PLAIN, compare.MODELS[1]] : compare.MODELS.slice(0, 2)).map(pack => compare.locate(pack, folder));
  const places = writing ? all : all.filter(place => place.ready && (!everything || place.pack === compare.MODELS[1]));
  if (everything && !places.length) throw new Error(`No encuentro Qwen3.5 con MTP en Michi ni en ${folder}. Actívalo en Ajustes › Funciones Premium › IA en tu equipo y vuelve a correrlo.`);
  if (!places.length) throw new Error(`No encuentro Qwen3 ni Qwen3.5 en Michi ni en ${folder}`);
  const open = await compare.busy();
  if (open.length) throw new Error(`Está abierto: ${open.join(', ')}. Cierra Michi desde su icono junto al reloj y vuelve a correrlo.`);
  fs.mkdirSync(folder, { recursive: true });
  const left = writing ? places.reduce((sum, place) => sum + place.left, 0) : 0;
  if (left) {
    const disk = fs.statfsSync(folder);
    const free = disk.bavail * disk.bsize;
    console.log(`Voy a descargar ${compare.gb(left)} de huggingface.co en ${folder}\nTe quedan ${compare.gb(free)} libres en ese disco. Es solo para medir: no cambia nada de Michi.`);
    if (free < left + 2e9) throw new Error(`No alcanza: libera espacio hasta tener ${compare.gb(left + 2e9)}.`);
    if (!compare.yes(await compare.question('¿Lo descargo? (s/N) '))) { console.log('No descargué nada.'); return; }
    for (const place of places) if (!place.ready) await compare.download(place);
  }
  const card = await compare.graphics();
  const file = path.join(folder, `${everything ? 'afinar' : writing ? 'escritura' : 'velocidad'}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`);
  const note = text => fs.appendFileSync(file, text);
  console.log('No uses la PC mientras tanto; Ctrl+C lo detiene.');
  const results = [];
  const tell = { print: text => console.log(text), note };
  if (everything) {
    const result = await measureAll(executable, places[0], tell);
    console.log('\n3 de 3 · Si acierta igual');
    const report = await compare.measure(executable, places[0], compare.changedTasks(), tell);
    const score = report.failed ? 'el motor no pudo abrirlo' : `${report.tasks.reduce((sum, task) => sum + task.ok, 0)} de ${report.tasks.reduce((sum, task) => sum + task.all, 0)} (${report.tasks.map(task => `${task.name} ${task.ok}/${task.all}`).join(' · ')})`;
    const own = [[compare.MODELS[1], 'Qwen3.5 4B, versión rápida'], [compare.PLAIN, 'Qwen3.5 4B, la normal'], [previousModel, 'Qwen3 4B']].find(([pack]) => compare.locate(pack, folder).own);
    const text = allSummary(result, { pc: card ? card.name : 'sin datos de la tarjeta', model: own ? own[1] : 'ninguno', real: realTimes(memory.folders), score,
      missed: (report.tasks || []).flatMap(task => task.failed.map(item => ({ task: task.name, ...item }))) });
    note(`\n${text}\n`);
    console.log(`\n${text}\n\nTodo está en:\n${file}`);
    return;
  }
  if (writing) for (const variant of variants(...places)) results.push(await measureWriting(executable, variant, tell));
  else for (const place of places) results.push(await measure(executable, place, tell));
  const text = (writing ? writingSummary : summary)(results, card ? card.name : 'sin datos de la tarjeta');
  note(`\n${text}\n`);
  console.log(`\n${text}\n\n${writing ? 'Las respuestas completas están' : 'La charla completa está'} en:\n${file}`);
}

module.exports = { before, now, talk, measure, summary, QUESTIONS, variants, measureWriting, writingSummary, measureAll, allSummary, realTimes, OPENINGS, DRAFTING };

if (require.main === module) {
  let stop = () => {};
  const open = compare.open;
  compare.open = async (...args) => { const engine = await open(...args); stop = () => engine.child.kill(); return engine; };
  process.on('exit', () => stop());
  process.on('SIGINT', () => process.exit(130));
  main(process.argv.slice(2)).catch(error => { console.error(`\n${error.message}`); process.exitCode = 1; });
}
