// =============================================================================
//  main/plus/xp.js — Niveles del Michi (Premium)
// -----------------------------------------------------------------------------
//  Guarda la experiencia en plus-xp.json y avisa en la isla al subir de nivel.
//  La cuenta vive en xp-core.js; aquí solo se lee, se guarda y se avisa.
//  Quien suma: focus-stats (minutos), tasks (tarea terminada) y water (vaso).
// =============================================================================

'use strict';

const core = require('./xp-core');

let deps = null;
function defaultDeps() {
  const fs = require('node:fs');
  const path = require('node:path');
  const { app } = require('electron');
  const { state } = require('../state');
  const file = () => path.join(app.getPath('userData'), 'plus-xp.json');
  return {
    now: () => Date.now(),
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    read: () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; } },
    write: (data) => {
      try {
        const target = file();
        fs.writeFileSync(`${target}.tmp`, JSON.stringify(data));
        fs.renameSync(`${target}.tmp`, target);
      } catch (err) { console.warn(`[xp] No se pudo guardar: ${err.message}`); }
    },
    addNotice: require('../notices').addNotice,
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let cache = null;
function load() {
  if (!cache) cache = core.normalize(d().read());
  return cache;
}

function enabled() {
  return d().premium() && d().settings().michiLevels !== false;
}

/** Suma experiencia por algo que hiciste. Nunca lanza: los niveles no deben romper nada. */
function award(reason, amount = 1, key = '') {
  try {
    if (!enabled()) return null;
    const result = core.award(load(), { reason, amount, key, now: d().now() });
    if (!result.gained) return result;
    cache = result.state;
    d().write(cache);
    const view = core.describe(cache);
    d().send('plus:xp', view);
    if (result.leveledUp) {
      const { title, text } = core.levelUpMessage(result.level);
      d().addNotice({ key: 'xp:level', kind: 'xp', variant: 'notch-drop', tone: 'success', title, text, alert: true });
    }
    return result;
  } catch {
    return null;
  }
}

function getXp() {
  return { enabled: enabled(), ...core.describe(load()) };
}

/** Vuelve a leer plus-xp.json (lo cambió la sincronización entre PCs). */
function reload() {
  cache = null;
  try { d().send('plus:xp', getXp()); } catch { }
}

function configureForTests(next) {
  deps = next;
  cache = null;
}

module.exports = { award, getXp, reload, configureForTests };
