'use strict';

// =============================================================================
//  node scripts/medir-velocidad.cjs — ¿Cuánto tarda en contestar la IA de tu equipo?
// -----------------------------------------------------------------------------
//  Tiene la misma charla de ejemplo con cada modelo que ya tengas, dos veces: como
//  Michi la mandaba antes y como la manda ahora. Mide cuánto tarda en abrir, en
//  escribir la primera palabra y cuántas palabras escribe por segundo. No descarga
//  nada, no lee tus chats ni cambia nada de Michi. Ciérralo antes. Tarda unos 3 minutos.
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
  const places = compare.MODELS.slice(0, 2).map(pack => compare.locate(pack, folder)).filter(place => place.ready);
  if (!places.length) throw new Error(`No encuentro Qwen3 ni Qwen3.5 en Michi ni en ${folder}`);
  const open = await compare.busy();
  if (open.length) throw new Error(`Está abierto: ${open.join(', ')}. Cierra Michi desde su icono junto al reloj y vuelve a correrlo.`);
  const card = await compare.graphics();
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `velocidad-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`);
  const note = text => fs.appendFileSync(file, text);
  console.log('No uses la PC mientras tanto; Ctrl+C lo detiene.');
  const results = [];
  for (const place of places) results.push(await measure(executable, place, { print: text => console.log(text), note }));
  const text = summary(results, card ? card.name : 'sin datos de la tarjeta');
  note(`\n${text}\n`);
  console.log(`\n${text}\n\nLa charla completa está en:\n${file}`);
}

module.exports = { before, now, talk, measure, summary, QUESTIONS };

if (require.main === module) {
  let stop = () => {};
  const open = compare.open;
  compare.open = async (...args) => { const engine = await open(...args); stop = () => engine.child.kill(); return engine; };
  process.on('exit', () => stop());
  process.on('SIGINT', () => process.exit(130));
  main(process.argv.slice(2)).catch(error => { console.error(`\n${error.message}`); process.exitCode = 1; });
}
