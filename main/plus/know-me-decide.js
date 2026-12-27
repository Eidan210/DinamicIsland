'use strict';

// =============================================================================
//  main/plus/know-me-decide.js — Michi te conoce: cuándo decide la IA
// -----------------------------------------------------------------------------
//  Tus mensajes del chat esperan aquí (solo en memoria) hasta que la IA de tu
//  equipo decide si hay algo que recordar. Reglas:
//    • Nunca antes ni durante una respuesta: siempre después, y si preguntas
//      otra cosa cede el paso y lo intenta más tarde.
//    • Si chateas con «Local», el modelo ya está abierto y decide enseguida. Con
//      las IAs en la nube espera a que haya una pausa y mira todo de una vez,
//      para abrir el modelo lo menos posible; al terminar se suelta.
//    • Con un juego, a pantalla completa, en reposo o con poca RAM, espera.
//    • Nada sale de tu PC: ni a Claude, ni a Gemini, ni a ChatGPT.
//    • Sin Qwen3, o si falla, valen las frases fijas de siempre.
// =============================================================================

const brain = require('./know-me-ai-core');

const LOCAL_PAUSE = 2_500; // el motor sigue abierto 10 s después de responder: da tiempo de sobra
const CLOUD_PAUSE = 12_000; // el reposo llega a los 30 s sin uso; antes de eso ya decidió
const RETRY_MS = 60_000; // juego, reposo, poca RAM: se vuelve a mirar más tarde
const MAX_PENDING = 6; // mensajes por decisión; los que no caben van con las frases fijas
const MAX_TRIES = 2;
const MIN_FREE_BYTES = 3.2e9; // lo que pide abrir el modelo sin ahogar al resto del equipo
const TIMEOUT_MS = 90_000;

function defaultDeps() {
  const { getLocalAi } = require('../local-ai');
  const quiet = fn => { try { return fn(); } catch { return false; } };
  return {
    know: () => require('./know-me'),
    ai: getLocalAi,
    answering: () => require('../ai-chat').isAnswering(),
    away: () => quiet(() => require('../state').state.fullscreenHidden === true)
      || quiet(() => ['starting', 'active', 'restoring'].includes(require('../gaming').getState()?.phase))
      || quiet(() => require('../memory-rest').isResting()),
    freeBytes: () => require('node:os').freemem(),
    log: line => { try { require('../diag-log').diag('memoria', line); } catch { } },
    now: () => Date.now(),
    setTimeout, clearTimeout,
  };
}

let deps = null;
const d = () => deps || (deps = defaultDeps());

let pending = []; // [{ text, onChange, tries }]
let timer = null;
let job = null; // { controller, batch }
let lastLocal = false;

/** ¿Puede decidir la IA? Si no, el chat usa las frases fijas en el momento. */
function available() {
  try { return d().ai().textReady() === true; } catch { return false; }
}

function plan(ms) {
  d().clearTimeout(timer);
  timer = pending.length ? d().setTimeout(run, ms) : null;
  timer?.unref?.();
}

const pause = () => (lastLocal ? LOCAL_PAUSE : CLOUD_PAUSE);

/** Las frases fijas para un mensaje (sin Qwen3, si falla o si la IA no sacó nada de un «recuerda que…»). */
function fallback(entry) {
  const change = d().know().learnFrom(entry.text);
  if (change) entry.onChange(change);
}

/**
 * Escribiste en el chat. Si la IA puede decidir, el mensaje espera su turno y `onChange` avisa
 * cuando haya algo; si no, se mira ya con las frases fijas.
 */
function consider(text, onChange, { local = false } = {}) {
  if (!d().know().learning()) return;
  const entry = { text: String(text || ''), onChange, tries: 0 };
  if (!available()) { fallback(entry); return; }
  hold();
  if (!brain.worthAsking(entry.text)) return;
  lastLocal = local;
  pending.push(entry);
  while (pending.length > MAX_PENDING) fallback(pending.shift());
  plan(pause());
}

/** Hay algo más importante (una respuesta, o estás escribiendo): lo que se estaba decidiendo se deja para luego. */
function hold() {
  job?.controller.abort();
  if (pending.length) plan(pause());
}

/** Terminó una respuesta: ahora sí, tras una pausa. */
function answered() {
  if (!job) plan(pause());
}

async function run() {
  timer = null;
  if (job || !pending.length) return;
  const know = d().know();
  if (!know.learning()) { pending = []; return; } // lo apagaste mientras esperaba
  if (!available()) { for (const entry of pending.splice(0)) fallback(entry); return; }
  if (d().answering()) return; // answered() vuelve a llamar
  if (d().away() || (!d().ai().isWarm() && d().freeBytes() < MIN_FREE_BYTES)) { plan(RETRY_MS); return; }

  const own = { controller: new AbortController(), batch: pending.splice(0) };
  job = own;
  const texts = own.batch.map(entry => entry.text);
  const facts = know.facts();
  const started = d().now();
  let ops = null;
  let failed = '';
  try {
    const answer = await d().ai().complete(brain.buildMessages(texts, facts),
      AbortSignal.any([own.controller.signal, AbortSignal.timeout(TIMEOUT_MS)]),
      { background: true, temperature: 0, maxTokens: 480, schema: brain.buildSchema(texts.length, facts.length) });
    ops = brain.readDecision(answer, texts, facts);
    if (!ops) failed = 'formato';
  } catch (error) {
    failed = error?.name === 'YieldError' || own.controller.signal.aborted ? 'cedió' : 'motor';
  }
  if (job === own) job = null;
  if (own.dropped) return; // «Olvidar todo» o salir de Michi: esos mensajes ya no cuentan

  if (failed) {
    const again = [];
    for (const entry of own.batch) {
      if (failed !== 'cedió') entry.tries += 1;
      if (entry.tries < MAX_TRIES) again.push(entry);
      else fallback(entry);
    }
    pending = [...again, ...pending];
    while (pending.length > MAX_PENDING) fallback(pending.shift());
    if (failed !== 'cedió') d().log(`no se pudo decidir (${failed})`);
    if (!d().answering()) plan(failed === 'cedió' ? pause() : RETRY_MS);
    return;
  }

  // Van por id: si mientras tanto borraste algo a mano, ese cambio no se aplica.
  const changes = know.learning() ? know.applyOps(ops) : new Map();
  own.batch.forEach((entry, index) => {
    if (changes.has(index)) entry.onChange(changes.get(index));
    else if (brain.isOrder(entry.text) && !ops.some(op => op.message === index)) fallback(entry); // lo pediste: no se pierde
  });
  const total = kind => [...changes.values()].reduce((sum, change) => sum + change[kind].length, 0);
  d().log(`decidió la IA en ${((d().now() - started) / 1000).toFixed(1)} s · ${texts.length} mensajes · `
    + `${total('learned')} nuevos, ${total('updated')} cambiados, ${total('forgotten')} olvidados`);
  if (pending.length) plan(pause());
}

/** «Olvidar todo»: lo que esperaba tampoco se aprende. */
function drop() {
  d().clearTimeout(timer);
  timer = null;
  pending = [];
  if (job) { job.dropped = true; job.controller.abort(); }
}

/** Al salir de Michi: lo que quedó sin decidir pasa por las frases fijas para no perderlo. */
function flush() {
  const left = [...(job?.batch || []), ...pending];
  drop();
  if (d().know().learning()) for (const entry of left) { entry.onChange = () => {}; fallback(entry); }
}

function configureForTests(overrides) {
  if (timer) d().clearTimeout(timer);
  deps = overrides ? { ...defaultDeps(), ...overrides } : null;
  pending = []; timer = null; job = null; lastLocal = false;
}

module.exports = { consider, hold, answered, drop, flush, available, waiting: () => pending.length + (job ? job.batch.length : 0), configureForTests,
  LOCAL_PAUSE, CLOUD_PAUSE, RETRY_MS, MIN_FREE_BYTES };
