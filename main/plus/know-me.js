'use strict';

// =============================================================================
//  main/plus/know-me.js — Michi te conoce (Premium)
// -----------------------------------------------------------------------------
//  Guarda en conoce.json lo que le pides a Michi que recuerde de ti y lo que
//  aprende sola de lo que le cuentas en el chat («knowMeAuto», encendido de
//  serie), y se lo recuerda al chat. Qué vale la pena recordar lo decide la IA
//  de tu equipo (know-me-decide.js); si no está descargada, unas frases fijas. Con la IA de tu equipo (Qwen3) siempre; con las IAs en la
//  nube solo si lo permites («knowMeCloud», apagado de serie), porque ahí el
//  texto sale de tu PC con tu mensaje.
// =============================================================================

const core = require('./know-me-core');
const brain = require('./know-me-ai-core');

const MAX_UNDO = 20; // los últimos cambios que «Deshacer» puede devolver (solo mientras Michi está abierto)

function defaultDeps() {
  const fs = require('node:fs');
  const path = require('node:path');
  const file = () => path.join(require('electron').app.getPath('userData'), 'conoce.json');
  return {
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    settings: () => require('../state').state.settings || {},
    read: () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; } },
    write: (data) => {
      const target = file();
      const temporary = `${target}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temporary, target);
    },
    remove: () => { try { fs.rmSync(file(), { force: true }); } catch { } },
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
    decides: () => { try { return require('./know-me-decide').available(); } catch { return false; } },
    dropPending: () => { try { require('./know-me-decide').drop(); } catch { } },
    now: () => Date.now(),
  };
}

let deps = null;
let state = null;
let undos = new Map(); // id del cambio → lo que cambió
let serial = 0;
const d = () => deps || (deps = defaultDeps());

function load() {
  if (!state) state = core.cleanStored(d().read());
  return state;
}

function enabled() {
  return d().premium() && d().settings().knowMe !== false;
}

function describe() {
  const settings = d().settings();
  return {
    premium: d().premium(),
    enabled: settings.knowMe !== false,
    cloud: settings.knowMeCloud === true,
    auto: settings.knowMeAuto !== false,
    decides: d().decides() ? 'ai' : 'phrases',
    max: core.MAX_FACTS,
    facts: load().facts.map(fact => ({ id: fact.id, text: fact.text, at: fact.at, source: fact.source === 'auto' ? 'auto' : 'manual' })),
  };
}

function changed() {
  const view = describe();
  d().send('plus:know-me', view);
  return view;
}

function persist() {
  if (state.facts.length) d().write({ facts: state.facts });
  else d().remove();
}

function add(text) {
  if (!d().premium()) return { ok: false, error: 'Michi te conoce es parte de Michi Premium.' };
  const result = core.addFact(load(), text, d().now());
  if (!result.ok) return result;
  try { persist(); } catch { return { ok: false, error: 'No se pudo guardar en este PC.' }; }
  return { ok: true, view: changed() };
}

/** ¿Puede aprender del chat ahora mismo? (Premium y con los dos ajustes encendidos) */
function learning() {
  return enabled() && d().settings().knowMeAuto !== false;
}

/** Guarda un cambio para poder deshacerlo y lo deja como lo enseña el chat. */
function record(change) {
  const id = `u${(serial += 1)}`;
  undos.set(id, change);
  if (undos.size > MAX_UNDO) undos.delete(undos.keys().next().value);
  return {
    undo: id,
    learned: change.learned.map(fact => ({ id: fact.id, text: fact.text })),
    updated: change.updated.map(({ fact, before }) => ({ id: fact.id, text: fact.text, before: before.text })),
    forgotten: change.forgotten.map(fact => ({ text: fact.text })),
  };
}

/** Aplica un cambio a la memoria y lo guarda; si el disco falla, todo queda como estaba. */
function commit(change) {
  const before = load().facts.slice();
  const result = change();
  if (!result) return null;
  try { persist(); } catch { state.facts = before; return null; }
  changed();
  return result;
}

/**
 * Las frases fijas: mira tu mensaje del chat (solo tus palabras) y guarda lo que cuentas de ti,
 * u olvida lo que le pides olvidar. Devuelve { learned, updated, forgotten, undo } o null si nada cambió.
 */
function learnFrom(text) {
  if (!learning()) return null;
  return commit(() => {
    const result = core.learn(state, String(text || ''), d().now());
    return result.learned.length || result.forgotten.length ? record({ ...result, updated: [] }) : null;
  });
}

/** Lo que decidió la IA, ya comprobado: Map(número de mensaje → { learned, updated, forgotten, undo }). */
function applyOps(ops) {
  if (!learning()) return new Map();
  return commit(() => {
    const changes = brain.applyDecision(state, ops, d().now());
    return changes.size ? new Map([...changes].map(([index, change]) => [index, record(change)])) : null;
  }) || new Map();
}

/** «Deshacer» en el chat: devuelve lo que guardó, cambió u olvidó ese mensaje. */
function undo(id) {
  const change = undos.get(String(id || ''));
  if (!change) return { ok: false };
  undos.delete(String(id));
  return { ok: commit(() => brain.undoChange(state, change)) === true };
}

function forget(id) {
  if (!core.removeFact(load(), String(id || ''))) return { ok: false };
  try { persist(); } catch { }
  return { ok: true, view: changed() };
}

function forgetAll() {
  d().dropPending();
  undos.clear();
  state = core.newState();
  d().remove();
  return { ok: true, view: changed() };
}

/** Nota para el chat según adónde va el mensaje ('' si no toca). */
function promptFor(provider) {
  if (!enabled()) return '';
  if (provider !== 'local' && d().settings().knowMeCloud !== true) return '';
  return core.promptNote(load().facts);
}

function count() {
  return load().facts.length;
}

function configureForTests(overrides) {
  deps = overrides ? { ...defaultDeps(), ...overrides } : null;
  state = null;
  undos = new Map();
}

module.exports = { describe, add, learning, learnFrom, applyOps, undo, facts: () => load().facts.map(fact => ({ ...fact })), forget, forgetAll, promptFor, count, configureForTests };
