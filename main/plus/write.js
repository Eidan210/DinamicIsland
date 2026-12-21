'use strict';

// =============================================================================
//  main/plus/write.js — «Escribe por ti» (Premium)
// -----------------------------------------------------------------------------
//  Le dices qué quieres escribir (o le das un texto tuyo para mejorarlo) y
//  Qwen3, en este PC, te deja un borrador. Tú lo editas y «Copiar» lo pone en
//  el portapapeles. Michi nunca lo pega ni lo envía por ti.
// =============================================================================

const core = require('./write-core');

const TIMEOUT_MS = 25000;

const defaultDeps = {
  premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
  settings: () => require('../state').state.settings || {},
  localAi: () => require('../local-ai').getLocalAi(),
  readClipboard: () => require('../clip-io').readText(), // async en Electron 44
  writeClipboard: text => require('electron').clipboard.writeText(String(text)),
};
let deps = { ...defaultDeps };
const d = () => deps;

let runId = 0;
let controller = null;

function aiReady() {
  try { return d().localAi().textReady() === true; } catch { return false; }
}

function notReady() {
  if (!d().premium()) return { ok: false, error: 'Escribe por ti es parte de Michi Premium.' };
  if (d().settings().writeForYou === false) return { ok: false, error: 'Activa «Escribe por ti» en la Casa (Funciones Premium).' };
  if (!aiReady()) return { ok: false, error: 'Para que Michi escriba, descarga Qwen3 en la Casa (Funciones Premium).' };
  return null;
}

async function ask(messages, maxTokens) {
  const mine = ++runId;
  controller?.abort();
  controller = new AbortController();
  const timer = setTimeout(() => controller?.abort(), TIMEOUT_MS);
  try {
    const output = await d().localAi().complete(messages, controller.signal, { maxTokens, temperature: 0.6 });
    if (mine !== runId) return { ok: false, cancelled: true };
    const text = core.cleanOutput(output);
    if (!text) return { ok: false, error: 'Michi no supo qué escribir. Prueba a contarlo con otras palabras.' };
    return { ok: true, text, missing: core.placeholders(text) };
  } catch {
    if (mine !== runId) return { ok: false, cancelled: true };
    return { ok: false, error: 'Qwen3 tardó demasiado. Inténtalo otra vez.' };
  } finally {
    clearTimeout(timer);
    if (mine === runId) controller = null;
  }
}

/** Un texto nuevo. */
async function write({ ask: what, tone, variant } = {}) {
  const blocked = notReady();
  if (blocked) return blocked;
  if (!String(what || '').trim()) return { ok: false, error: 'Cuéntale a Michi qué quieres escribir.' };
  const name = d().settings().formProfile?.name || '';
  return ask(core.buildWriteRequest({ ask: what, tone, name, variant: Number(variant) || 0 }), 420);
}

/** Mejorar un texto tuyo. */
async function rewrite({ text, action } = {}) {
  const blocked = notReady();
  if (blocked) return blocked;
  if (!String(text || '').trim()) return { ok: false, error: 'Pega o copia el texto que quieres mejorar.' };
  return ask(core.buildRewriteRequest({ text, action }), 520);
}

function cancel() {
  runId++;
  controller?.abort();
  controller = null;
  return { ok: true };
}

/** Lo último que copiaste, para mejorarlo. */
function fromClipboard() {
  if (!d().premium()) return { ok: false };
  const finish = (raw) => ({ ok: true, text: String(raw || '').trim().slice(0, core.MAX_TEXT) });
  const raw = d().readClipboard();
  // el portapapeles de Electron 44 contesta con una promesa
  return raw && typeof raw.then === 'function' ? raw.then(finish, () => finish('')) : finish(raw);
}

/** «Copiar»: el texto va a tu portapapeles; tú decides dónde pegarlo. */
function copy(text) {
  if (!d().premium()) return { ok: false };
  const value = String(text || '').slice(0, core.MAX_TEXT);
  if (!value.trim()) return { ok: false };
  d().writeClipboard(value);
  return { ok: true };
}

function describe() {
  return { premium: d().premium(), enabled: d().settings().writeForYou !== false, ai: aiReady(), tones: core.TONES };
}

function configureForTests(overrides) {
  deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps };
  runId = 0;
  controller = null;
}

module.exports = { write, rewrite, cancel, fromClipboard, copy, describe, configureForTests };
