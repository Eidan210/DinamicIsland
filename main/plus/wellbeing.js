// =============================================================================
//  main/plus/wellbeing.js — Recordatorios de bienestar (Premium)
// -----------------------------------------------------------------------------
//  Vista (20-20-20) y postura, junto al recordatorio de agua que ya existe.
//  Un reloj por minuto (sin despertar al PC: se para en la suspensión) que le
//  pregunta a Windows cuánto llevas sin tocar nada; la lógica, en
//  wellbeing-core.js. Los avisos salen en la isla como los del agua.
// =============================================================================

'use strict';

const core = require('./wellbeing-core');

let deps = null;
function defaultDeps() {
  const { powerMonitor } = require('electron');
  const { state } = require('../state');
  return {
    now: () => Date.now(),
    hour: () => new Date().getHours(),
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    busy: () => Boolean(state.fullscreenHidden || state.isPaused),
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    addNotice: require('../notices').addNotice,
    setInterval, clearInterval,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let tracker = null;
let timer = null;

function step() {
  if (!d().premium()) return [];
  const due = core.tick(tracker, {
    now: d().now(), idleSeconds: d().idleSeconds(), busy: d().busy(), settings: d().settings(), hour: d().hour(),
  });
  for (const kind of due) {
    const { title, text } = core.message(kind);
    d().addNotice({ key: `wellbeing:${kind}`, kind: 'wellbeing', variant: 'notch-drop', tone: 'info', title, text, alert: true });
  }
  return due;
}

function startWellbeing() {
  if (timer) return;
  tracker = core.newTracker(d().now());
  timer = d().setInterval(step, 60 * 1000);
  timer.unref?.();
}

function stopWellbeing() {
  if (timer) d().clearInterval(timer);
  timer = null;
}

function configureForTests(next) {
  stopWellbeing();
  deps = next;
  tracker = core.newTracker(next.now());
}

module.exports = { startWellbeing, stopWellbeing, configureForTests, _internal: { step } };
