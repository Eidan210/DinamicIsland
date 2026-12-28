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
//  Opciones: --carpeta=<donde están los modelos de la prueba>  --motor=<llama-server.exe>
// =============================================================================

const fs = require('node:fs');
const path = require('node:path');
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
  const all = (writing ? [compare.PLAIN, compare.MODELS[1]] : compare.MODELS.slice(0, 2)).map(pack => compare.locate(pack, folder));
  const places = writing ? all : all.filter(place => place.ready);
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
  const file = path.join(folder, `${writing ? 'escritura' : 'velocidad'}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`);
  const note = text => fs.appendFileSync(file, text);
  console.log('No uses la PC mientras tanto; Ctrl+C lo detiene.');
  const results = [];
  const tell = { print: text => console.log(text), note };
  if (writing) for (const variant of variants(...places)) results.push(await measureWriting(executable, variant, tell));
  else for (const place of places) results.push(await measure(executable, place, tell));
  const text = (writing ? writingSummary : summary)(results, card ? card.name : 'sin datos de la tarjeta');
  note(`\n${text}\n`);
  console.log(`\n${text}\n\n${writing ? 'Las respuestas completas están' : 'La charla completa está'} en:\n${file}`);
}

module.exports = { before, now, talk, measure, summary, QUESTIONS, variants, measureWriting, writingSummary };

if (require.main === module) {
  let stop = () => {};
  const open = compare.open;
  compare.open = async (...args) => { const engine = await open(...args); stop = () => engine.child.kill(); return engine; };
  process.on('exit', () => stop());
  process.on('SIGINT', () => process.exit(130));
  main(process.argv.slice(2)).catch(error => { console.error(`\n${error.message}`); process.exitCode = 1; });
}
