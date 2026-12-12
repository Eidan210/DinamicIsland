'use strict';

// =============================================================================
//  main/plus/know-me.js — Michi te conoce (Premium)
// -----------------------------------------------------------------------------
//  Guarda en conoce.json lo que le pides a Michi que recuerde de ti y lo que
//  aprende sola de lo que le cuentas en el chat («knowMeAuto», encendido de
//  serie), y se lo recuerda al chat. Con la IA de tu equipo (Qwen3) siempre; con las IAs en la
//  nube solo si lo permites («knowMeCloud», apagado de serie), porque ahí el
//  texto sale de tu PC con tu mensaje.
// =============================================================================

const core = require('./know-me-core');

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
    now: () => Date.now(),
  };
}

let deps = null;
let state = null;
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

/**
 * Memoria automática: mira tu mensaje del chat (solo tus palabras) y guarda lo
 * que cuentas de ti, u olvida lo que le pides olvidar. Devuelve
 * { learned: [{ id, text }], forgotten: [{ text }] } o null si no cambió nada.
 */
function learnFrom(text) {
  if (!enabled() || d().settings().knowMeAuto === false) return null;
  const before = load().facts.slice();
  const result = core.learn(state, String(text || ''), d().now());
  if (!result.learned.length && !result.forgotten.length) return null;
  try { persist(); } catch { state.facts = before; return null; }
  changed();
  return {
    learned: result.learned.map(fact => ({ id: fact.id, text: fact.text })),
    forgotten: result.forgotten.map(fact => ({ text: fact.text })),
  };
}

function forget(id) {
  if (!core.removeFact(load(), String(id || ''))) return { ok: false };
  try { persist(); } catch { }
  return { ok: true, view: changed() };
}

function forgetAll() {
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
}

module.exports = { describe, add, learnFrom, forget, forgetAll, promptFor, count, configureForTests };
