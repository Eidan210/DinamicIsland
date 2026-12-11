// =============================================================================
//  main/plus/monitor.js — Monitor del PC (Premium)
// -----------------------------------------------------------------------------
//  Mientras el widget «PC» se ve, la página recibe una lectura cada 2 s
//  (plus:monitor). Aparte, con «Avisar si el PC va al límite» encendido, una
//  lectura cada 15 s y un aviso en la isla si la CPU o la RAM siguen al tope un
//  minuto. Todo con lo que Node ya sabe (os, fs): no lanza programas.
// =============================================================================

'use strict';

const core = require('./monitor-core');

let deps = null;
function defaultDeps() {
  const os = require('node:os');
  const fs = require('node:fs');
  const { state } = require('../state');
  const root = process.platform === 'win32' ? `${process.env.SystemDrive || 'C:'}\\` : '/';
  return {
    now: () => Date.now(),
    cpus: () => os.cpus(),
    totalmem: () => os.totalmem(),
    freemem: () => os.freemem(),
    statfs: () => { try { return fs.statfsSync(root); } catch { return null; } },
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    sendToRenderer: require('../bridge').sendToRenderer,
    addNotice: require('../notices').addNotice,
    setInterval, clearInterval,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let lastTimes = null;
let liveTimer = null;
let watchTimer = null;
const memo = {};

function sample() {
  const times = core.cpuTimes(d().cpus());
  const cpu = core.cpuPercent(lastTimes, times);
  lastTimes = times;
  return { cpu, ram: core.memory(d().totalmem(), d().freemem()), disk: core.disk(d().statfs()), at: d().now() };
}

function pushLive() {
  d().sendToRenderer('plus:monitor', sample());
}

/** La página dice si el widget se ve. */
function setWanted(value) {
  const want = value === true && d().premium();
  if (want && !liveTimer) {
    sample(); // primera lectura de referencia para la CPU
    pushLive();
    liveTimer = d().setInterval(pushLive, 2000);
    liveTimer.unref?.();
  } else if (!want && liveTimer) {
    d().clearInterval(liveTimer);
    liveTimer = null;
  }
  return Boolean(liveTimer);
}

function watchStep() {
  if (!d().premium() || d().settings().pcMonitorAlerts === false) { memo.cpu = memo.ram = 0; return null; }
  const now = sample();
  const kind = core.checkAlert(memo, now, now.at);
  if (kind) d().addNotice({ key: 'monitor:limit', kind: 'monitor', variant: 'notch-drop', tone: 'warning', alert: true, ...core.alertText(kind, now) });
  return kind;
}

function startMonitor() {
  if (watchTimer) return;
  watchTimer = d().setInterval(watchStep, 15000);
  watchTimer.unref?.();
}

function stopMonitor() {
  setWanted(false);
  if (watchTimer) d().clearInterval(watchTimer);
  watchTimer = null;
}

function configureForTests(next) {
  stopMonitor();
  deps = next;
  lastTimes = null;
  for (const key of Object.keys(memo)) delete memo[key];
}

module.exports = { setWanted, startMonitor, stopMonitor, configureForTests, _internal: { sample, watchStep } };
