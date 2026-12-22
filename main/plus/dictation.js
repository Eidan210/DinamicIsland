// =============================================================================
//  main/plus/dictation.js — Dictado con puntuación (Premium)
// -----------------------------------------------------------------------------
//  main/voice.js le pasa cada dictado antes de enseñarlo o pegarlo en la app
//  donde estabas. Las órdenes habladas y los arreglos son al instante; el
//  repaso con Qwen3 es opcional y, si tarda más de 8 s, se pega el texto sin
//  repasar. La lógica, en dictation-core.js.
// =============================================================================

'use strict';

const core = require('./dictation-core');

const POLISH_TIMEOUT_MS = 8000;

let deps = null;
function defaultDeps() {
  return {
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    settings: () => require('../state').state.settings || {},
    localAi: () => require('../local-ai').getLocalAi(),
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

/** ¿Arreglamos este dictado? (Premium y la opción encendida). */
function active() {
  return d().premium() && d().settings().dictationSmart !== false;
}

/** ¿Además lo repasa Qwen3? (opción apagada por defecto y modelo listo). */
function wantsPolish() {
  if (!active() || d().settings().dictationPolish !== true) return false;
  try { return d().localAi().textReady() === true; } catch { return false; }
}

/** Órdenes habladas, muletillas, espacios y mayúsculas. */
function format(raw) {
  if (!active()) return String(raw || '').trim();
  const settings = d().settings();
  return core.formatDictation(raw, { language: settings.voiceLanguage || 'es', commands: settings.dictationCommands !== false });
}

/** Repaso con Qwen3; si falla o tarda, devuelve el texto tal cual. */
async function polish(text) {
  if (!text || !wantsPolish()) return text;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), POLISH_TIMEOUT_MS);
  try {
    const request = core.buildPolishRequest(text);
    const output = await d().localAi().complete(request.messages, controller.signal, { maxTokens: request.maxTokens, temperature: 0.1, keepWarmMs: 90_000 });
    return core.cleanPolish(output, text);
  } catch {
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function configureForTests(overrides) {
  deps = overrides ? { ...defaultDeps(), ...overrides } : null;
}

module.exports = { active, wantsPolish, format, polish, configureForTests, POLISH_TIMEOUT_MS };
