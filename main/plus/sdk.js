// =============================================================================
//  main/plus/sdk.js — Avisos de tus scripts y plugins (Premium)
// -----------------------------------------------------------------------------
//  El servidor local (main/ai-server.js) llama a notice() con lo que llega a
//  POST /notice. Aquí se comprueba Premium, se revisa y se limita.
// =============================================================================

'use strict';

const core = require('./sdk-core');

let deps = null;
function defaultDeps() {
  return {
    now: () => Date.now(),
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    addNotice: require('../notices').addNotice,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

const times = [];

function notice(body) {
  if (!d().premium()) return { ok: false, error: 'premium' };
  const clean = core.cleanNotice(body);
  if (!clean) return { ok: false, error: 'invalid' };
  if (!core.allow(times, d().now())) return { ok: false, error: 'too-many' };
  d().addNotice({ key: clean.key, kind: 'plugin', variant: 'notch-drop', tone: clean.tone, alert: true, title: clean.title, text: clean.text });
  return { ok: true };
}

function configureForTests(next) {
  deps = next;
  times.length = 0;
}

module.exports = { notice, configureForTests };
