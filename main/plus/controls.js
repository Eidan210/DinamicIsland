// =============================================================================
//  main/plus/controls.js — Control rápido (Premium)
// -----------------------------------------------------------------------------
//  Lo que pide el panel «Control rápido»: el volumen de cada app que suena, el
//  Bluetooth (los dos por el WinHelper) y el brillo de la pantalla del
//  portátil (por PowerShell y WMI, como el control de Windows). La salida de
//  audio sigue usando lo que ya había (set-output).
// =============================================================================

'use strict';

const core = require('./controls-core');

let deps = null;
function defaultDeps() {
  const { execFile } = require('node:child_process');
  const helper = require('../helper');
  return {
    platform: process.platform,
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    helperReady: () => helper.getHelperStatus() === 'ok',
    sendToHelper: helper.sendToHelper,
    onHelperMessage: helper.onHelperMessage,
    powershell: script => new Promise(resolve => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
        { windowsHide: true, timeout: 6000 }, (error, stdout) => resolve(error ? null : String(stdout)));
    }),
    setTimeout, clearTimeout,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

const waiting = new Map(); // tipo de mensaje → [resolve]
let subscribed = false;

function subscribe() {
  if (subscribed) return;
  subscribed = true;
  for (const type of ['app-volumes', 'bluetooth']) {
    d().onHelperMessage(type, message => {
      const list = waiting.get(type) || [];
      waiting.delete(type);
      for (const resolve of list) resolve(message);
    });
  }
}

/** Manda una orden al helper y espera su respuesta (o null a los 4 s). */
function ask(command, type) {
  subscribe();
  if (d().platform !== 'win32' || !d().helperReady()) return Promise.resolve(null);
  return new Promise(resolve => {
    const timer = d().setTimeout(() => {
      const list = waiting.get(type) || [];
      const index = list.indexOf(done);
      if (index >= 0) list.splice(index, 1);
      resolve(null);
    }, 4000);
    function done(message) { d().clearTimeout(timer); resolve(message); }
    if (!waiting.has(type)) waiting.set(type, []);
    waiting.get(type).push(done);
    d().sendToHelper(command);
  });
}

async function getBrightness() {
  if (d().platform !== 'win32') return null;
  return core.parseBrightness(await d().powershell(core.BRIGHTNESS_GET));
}

async function describe() {
  if (!d().premium()) return { ok: false, error: 'premium' };
  const [apps, bluetooth, brightness] = await Promise.all([
    ask('app-volumes', 'app-volumes'), ask('bluetooth get', 'bluetooth'), getBrightness(),
  ]);
  return { ok: true, apps: core.cleanApps(apps), master: core.cleanMaster(apps), bluetooth: core.cleanBluetooth(bluetooth), brightness };
}

async function setAppVolume(pid, value) {
  if (!d().premium() || !Number.isInteger(pid) || pid < 0) return { ok: false };
  const reply = await ask(`app-volume ${pid} ${core.clampPercent(value)}`, 'app-volumes');
  return { ok: Boolean(reply), apps: core.cleanApps(reply) };
}

async function setAppMute(pid, muted) {
  if (!d().premium() || !Number.isInteger(pid) || pid < 0) return { ok: false };
  const reply = await ask(`app-mute ${pid} ${muted ? 'on' : 'off'}`, 'app-volumes');
  return { ok: Boolean(reply), apps: core.cleanApps(reply) };
}

async function setMasterVolume(value) {
  if (!d().premium() || !Number.isFinite(Number(value))) return { ok: false };
  const reply = await ask(`master-volume ${core.clampPercent(value)}`, 'app-volumes');
  return { ok: Boolean(reply), master: core.cleanMaster(reply) };
}

async function setMasterMute(muted) {
  if (!d().premium()) return { ok: false };
  const reply = await ask(`master-mute ${muted ? 'on' : 'off'}`, 'app-volumes');
  return { ok: Boolean(reply), master: core.cleanMaster(reply) };
}

async function setBluetooth(on) {
  if (!d().premium()) return { ok: false };
  const reply = await ask(`bluetooth ${on ? 'on' : 'off'}`, 'bluetooth');
  return { ok: Boolean(reply) && reply.ok !== false, bluetooth: core.cleanBluetooth(reply) };
}

async function setBrightness(value) {
  if (!d().premium() || d().platform !== 'win32') return { ok: false };
  const script = core.brightnessSetScript(value);
  if (!script) return { ok: false };
  const brightness = core.parseBrightness(await d().powershell(script));
  return { ok: brightness != null, brightness };
}

function configureForTests(next) {
  deps = next;
  subscribed = false;
  waiting.clear();
}

module.exports = { describe, setAppVolume, setAppMute, setMasterVolume, setMasterMute, setBluetooth, setBrightness, configureForTests };
