// =============================================================================
//  main/updater.js — Actualizaciones automáticas
// -----------------------------------------------------------------------------
//  Cada 6 horas (y 1 minuto después de abrir) la app lee
//  <michiServer>/updates/latest.yml. Si hay una versión más nueva:
//    1. comprueba la firma Ed25519 del manifiesto con la clave pública de la app
//       (la misma de las licencias), así solo acepta lo que firmaste al compilar;
//    2. descarga el instalador NSIS y verifica tamaño y sha512;
//    3. avisa en la isla y en la Casa. Al pulsar "Reiniciar y actualizar", lanza
//       el instalador en silencio (/S) y cierra Michi; el instalador la vuelve a abrir.
//  No reemplaza la firma de código de Windows: solo garantiza que el archivo
//  descargado es el que tú publicaste.
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const core = require('./updater-core');
const license = require('./license');
const { verifyUpdate } = require('./license-core');

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 60 * 1000;

let electron = null;
try { electron = require('electron'); } catch {}

const listeners = new Set();
let status = { state: 'idle', version: '', available: '', progress: 0, error: '', checkedAt: 0 };
let ready = null; // { file, version }
let running = null;
let timer = null;
let firstTimer = null;

const currentVersion = () => electron?.app?.getVersion?.() || require('../package.json').version;
const updatesBase = () => (license.serverUrl() ? license.serverUrl() + '/updates/' : '');
const cacheDir = () => path.join(electron?.app?.getPath ? electron.app.getPath('userData') : require('node:os').tmpdir(), 'updates');

function setStatus(change) {
  status = { ...status, ...change, version: currentVersion() };
  for (const listener of listeners) {
    try { listener(status); } catch {}
  }
}
function getStatus() {
  if (!updatesBase()) return { ...status, state: 'disabled', version: currentVersion(), reason: 'server' };
  if (!license.publicKey()) return { ...status, state: 'disabled', version: currentVersion(), reason: 'key' };
  return { ...status, version: currentVersion() };
}
function onChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function fetchText(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { 'Cache-Control': 'no-cache' } });
  if (!response.ok) throw new Error('El servidor de actualizaciones respondió ' + response.status + '.');
  return response.text();
}

async function download(manifest) {
  const dir = cacheDir();
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, manifest.path);
  // Reusar una descarga previa que ya sea correcta.
  if (fs.existsSync(target) && fs.statSync(target).size === manifest.size && await core.fileSha512(target) === manifest.sha512) return target;
  const temporary = target + '.part';
  const response = await fetch(core.assetUrl(updatesBase(), manifest.path), { redirect: 'error', signal: AbortSignal.timeout(30 * 60_000) });
  if (!response.ok || !response.body) throw new Error('No se pudo descargar la actualización (' + response.status + ').');
  let received = 0;
  const counter = async function* (source) {
    for await (const chunk of source) {
      received += chunk.length;
      if (received > manifest.size) throw new Error('La descarga es más grande de lo anunciado.');
      setStatus({ progress: Math.round((received / manifest.size) * 100) });
      yield chunk;
    }
  };
  try {
    await pipeline(Readable.fromWeb(response.body), counter, fs.createWriteStream(temporary));
    if (received !== manifest.size) throw new Error('La descarga quedó incompleta.');
    if (await core.fileSha512(temporary) !== manifest.sha512) throw new Error('El instalador descargado no coincide con el publicado.');
    fs.renameSync(temporary, target);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  // Borrar instaladores viejos.
  for (const name of fs.readdirSync(dir)) {
    if (name !== manifest.path && core.installerPattern.test(name)) fs.rmSync(path.join(dir, name), { force: true });
  }
  return target;
}

async function check({ manual = false } = {}) {
  if (running) return running;
  const disabled = getStatus();
  if (disabled.state === 'disabled') return disabled;
  running = (async () => {
    setStatus({ state: 'checking', error: '' });
    try {
      const manifest = core.parseManifest(await fetchText(core.assetUrl(updatesBase(), 'latest.yml')));
      if (!manifest) throw new Error('El manifiesto de actualización no es válido.');
      if (!verifyUpdate(manifest, manifest.signature, license.publicKey())) throw new Error('La firma de la actualización no es válida.');
      if (core.compareVersions(manifest.version, currentVersion()) <= 0) {
        setStatus({ state: 'current', available: '', progress: 0, checkedAt: Date.now() });
        return getStatus();
      }
      setStatus({ state: 'downloading', available: manifest.version, progress: 0 });
      const file = await download(manifest);
      ready = { file, version: manifest.version };
      setStatus({ state: 'ready', progress: 100, checkedAt: Date.now() });
      try {
        require('./notices').addNotice({
          key: 'update-ready', kind: 'update', tone: 'success', alert: !manual,
          title: 'Michi ' + manifest.version + ' está lista',
          text: 'Ábrela desde Ajustes › Funciones Premium para reiniciar y actualizar.',
        });
      } catch {}
    } catch (error) {
      setStatus({ state: 'error', error: error.message || 'No se pudo buscar actualizaciones.', checkedAt: Date.now() });
    }
    return getStatus();
  })().finally(() => { running = null; });
  return running;
}

/** Lanza el instalador descargado en silencio y cierra Michi. */
function installNow() {
  if (!ready || !fs.existsSync(ready.file)) return { ok: false, error: 'No hay una actualización descargada.' };
  if (process.platform !== 'win32' || !electron?.app?.isPackaged) return { ok: false, error: 'Solo se instala desde la app instalada en Windows.' };
  const child = spawn(ready.file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  setStatus({ state: 'installing' });
  setTimeout(() => electron.app.quit(), 300);
  return { ok: true };
}

function initUpdater({ enabled = () => true } = {}) {
  clearTimeout(firstTimer);
  clearInterval(timer);
  firstTimer = setTimeout(() => { if (enabled()) void check(); }, FIRST_CHECK_MS);
  timer = setInterval(() => { if (enabled()) void check(); }, CHECK_EVERY_MS);
  firstTimer.unref?.();
  timer.unref?.();
}

module.exports = { initUpdater, check, installNow, getStatus, onChange };
