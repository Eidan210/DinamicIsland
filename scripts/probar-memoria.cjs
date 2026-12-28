'use strict';

// =============================================================================
//  npm run memoria:probar — ¿Qué tal decide el Qwen de tu equipo qué recordar?
// -----------------------------------------------------------------------------
//  Pasa las frases de test/memoria-ia-frases.cjs por el modelo que ya descargó
//  Michi y por los mismos filtros de la app, y dice cuántas acierta y cuánto
//  tarda. No lee ni cambia lo que Michi sabe de ti: son frases de ejemplo.
//  Cierra Michi antes, para que no haya dos modelos abiertos a la vez.
//  Otras rutas: --motor=<llama-server.exe> --modelos=<carpeta con el .gguf>
// =============================================================================

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLocalAi, model, plainModel, previousModel } = require('../main/local-ai');
const brain = require('../main/plus/know-me-ai-core');
const phrases = require('../test/memoria-ia-frases.cjs');

const option = name => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const data = process.env.APPDATA || path.join(os.homedir(), '.config');
const programs = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : '';
const engines = [option('motor'), path.join(__dirname, '..', 'out', 'installer-local-ai', 'llama-server.exe'),
  ...['Michi', 'Notch', 'notch'].map(name => programs && path.join(programs, name, 'resources', 'local-ai', 'llama-server.exe'))].filter(Boolean);
const folders = [option('modelos'), ...['Notch', 'notch', 'Michi'].map(name => path.join(data, name, 'local-ai'))].filter(Boolean);

function verdict(phrase, ops, facts) {
  const changes = brain.applyDecision({ facts: facts.slice() }, ops, Date.now()).get(0) || { learned: [], updated: [], forgotten: [] };
  const wrote = [...changes.learned, ...changes.updated.map(item => item.fact)].map(fact => fact.text);
  const gone = [...changes.forgotten, ...changes.updated.map(item => item.before)].map(fact => fact.text);
  const said = [...wrote, ...changes.forgotten.map(fact => `olvida: ${fact.text}`)].join(' · ') || 'nada';
  const has = wrote.some(text => text.toLowerCase().includes(String(phrase.has).toLowerCase()));
  const ok = phrase.want === 'none' ? said === 'nada'
    : phrase.want === 'save' ? has
      : phrase.want === 'change' ? has && gone.includes(phrase.facts[phrase.n - 1])
        : gone.includes(phrase.facts[phrase.n - 1]) && !wrote.length; // «Vendió su guitarra» no es olvidar, es guardar otra cosa
  return { ok, said };
}

async function main() {
  const executable = engines.find(file => fs.existsSync(file));
  const directory = folders.find(folder => [model, plainModel, previousModel].some(({ file }) => fs.existsSync(path.join(folder, file))));
  if (!executable) throw new Error(`No encuentro el motor. Corre antes «npm run prepare:local-ai» o usa --motor=…\n${engines.join('\n')}`);
  if (!directory) throw new Error(`No encuentro ${model.file}. Descarga Qwen en Michi (Chat › Local) o usa --modelos=…`);
  const ai = createLocalAi({ directory, executable, log: () => {} });
  console.log(`Modelo: ${ai.textName()}`);
  const score = {};
  const times = [];
  let asked = 0;
  try {
    for (const phrase of phrases) {
      const facts = phrase.facts.map((text, index) => ({ id: `ka${index}`, text, at: index, source: 'auto' }));
      let ops = [];
      let note = '';
      if (brain.worthAsking(phrase.m)) {
        const started = Date.now();
        const answer = await ai.complete(brain.buildMessages([phrase.m], facts), AbortSignal.timeout(120_000),
          { temperature: 0, maxTokens: 480, schema: brain.buildSchema(1, facts.length), keepWarmMs: 60_000 });
        if (asked) times.push(Date.now() - started);
        else console.log(`Abrir el modelo y decidir la primera: ${((Date.now() - started) / 1000).toFixed(1)} s\n`);
        asked += 1;
        ops = brain.readDecision(answer, [phrase.m], facts) || [];
        note = ops.length || !answer.recuerdos?.length ? '' : `  (Michi descartó: ${answer.recuerdos.map(item => item.texto || item.accion).join(' · ')})`;
      } else note = '  (ni se le pregunta)';
      const { ok, said } = verdict(phrase, ops, facts);
      const group = score[phrase.want] ||= { ok: 0, all: 0 };
      group.all += 1;
      if (ok) group.ok += 1;
      console.log(`${ok ? '✅' : '❌'} ${phrase.m}\n     → ${said}${note}`);
    }
  } finally { ai.stop(); }
  const names = { save: 'Debe guardar', change: 'Debe corregir', forget: 'Debe olvidar', none: 'No debe guardar nada' };
  console.log('');
  for (const [want, { ok, all }] of Object.entries(score)) console.log(`${names[want]}: ${ok} de ${all}`);
  times.sort((a, b) => a - b);
  if (times.length) console.log(`Cada decisión, con el modelo ya abierto: ${(times[times.length >> 1] / 1000).toFixed(1)} s (la más lenta, ${(times.at(-1) / 1000).toFixed(1)} s)`);
}

module.exports = { verdict, engines, folders };

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
