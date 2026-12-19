// =============================================================================
//  main/license.js — Activar Premium con la clave del correo de compra
// -----------------------------------------------------------------------------
//  1. La persona pega su licencia (MICHI1-…) o el código corto del correo
//     (MICHI-XXXX-XXXX-XXXX), que el servidor cambia por su licencia. La app
//     comprueba la firma sin internet con la clave pública de package.json
//     (michiLicenseKey).
//  2. La app pide al servidor (michiServer) un permiso para este equipo. El
//     servidor acepta hasta 3 equipos por licencia.
//  3. El permiso dura 30 días; la app lo renueva cada 7. Sin internet, Premium
//     sigue activo hasta que el permiso vence.
//  Todo se guarda en license.json dentro de la carpeta de datos, cifrado con
//  safeStorage de Windows cuando está disponible.
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const core = require('./license-core');
const pkg = require('../package.json');

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const listeners = new Set();
let electron = null;
try { electron = require('electron'); } catch {}

let cache = null; // { key, lease, lastError }
let deviceId = null;
let timer = null;
let busy = null;

/**
 * MICHI_LICENSE_PUBLIC_KEY y MICHI_SERVER_URL sirven para probar en desarrollo.
 * En la app instalada no cuentan: si contaran, cualquiera podría poner su propia
 * clave pública (y firmarse una licencia o una actualización) con una variable de Windows.
 */
function devOverride(name) {
  if (electron?.app?.isPackaged) return '';
  return typeof process.env[name] === 'string' ? process.env[name] : '';
}

const publicKey = () => core.publicKeyFrom(devOverride('MICHI_LICENSE_PUBLIC_KEY') || pkg.michiLicenseKey);

function serverUrl() {
  const value = (devOverride('MICHI_SERVER_URL') || pkg.michiServer || '').trim();
  return value && require('./updater-core').validBaseUrl(value) ? value.replace(/\/+$/, '') : '';
}

let testDir = null;
function dataDir() {
  if (testDir) return testDir;
  return electron?.app?.getPath ? electron.app.getPath('userData') : path.join(require('node:os').tmpdir(), 'notch-license');
}
const licenseFile = () => path.join(dataDir(), 'license.json');
const trialFile = () => path.join(dataDir(), 'trial.json');
const trialCore = require('./trial-core');

function encrypt(text) {
  const storage = electron?.safeStorage;
  if (storage?.isEncryptionAvailable?.()) return { enc: storage.encryptString(text).toString('base64') };
  return { plain: text };
}
function decrypt(entry) {
  if (!entry) return null;
  if (typeof entry.plain === 'string') return entry.plain;
  if (typeof entry.enc === 'string' && electron?.safeStorage?.isEncryptionAvailable?.()) {
    try { return electron.safeStorage.decryptString(Buffer.from(entry.enc, 'base64')); } catch { return null; }
  }
  return null;
}

function load() {
  if (cache) return cache;
  cache = { key: '', lease: '', lastError: '' };
  try {
    const raw = JSON.parse(fs.readFileSync(licenseFile(), 'utf8'));
    const data = JSON.parse(decrypt(raw.data) || '{}');
    cache.key = typeof data.key === 'string' ? data.key : '';
    cache.lease = typeof data.lease === 'string' ? data.lease : '';
  } catch {}
  return cache;
}

function save() {
  const file = licenseFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify({ v: 1, data: encrypt(JSON.stringify({ key: cache.key, lease: cache.lease })) }));
  fs.renameSync(temporary, file);
}

// --- Prueba gratis de 7 días (una vez por equipo; se guarda aparte de la licencia) ---
let trialCache;
function loadTrial() {
  if (trialCache !== undefined) return trialCache;
  trialCache = null;
  try {
    const raw = JSON.parse(fs.readFileSync(trialFile(), 'utf8'));
    trialCache = JSON.parse(decrypt(raw.data) || 'null');
  } catch {}
  return trialCache;
}
function saveTrial(record) {
  trialCache = record;
  const file = trialFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify({ v: 1, data: encrypt(JSON.stringify(record)) }));
  fs.renameSync(temporary, file);
}
function trialStatus(now = Date.now()) {
  if (!deviceId) return { state: 'pending' };
  return trialCore.trialStatus(loadTrial(), deviceId, now);
}
function isTrialActive(now = Date.now()) {
  return trialStatus(now).state === 'active';
}
/** Empieza la prueba. Solo si nunca se usó y no hay ya Premium. */
async function startTrial(now = Date.now()) {
  await getDeviceId();
  const current = trialStatus(now);
  if (current.state !== 'available') return { ok: false, error: current.state === 'active' ? 'La prueba ya está en marcha.' : 'La prueba gratis ya se usó en este equipo.', status: describe(now) };
  if (describe(now).state === 'active' || pkg.michiEdition === 'premium') return { ok: false, error: 'Premium ya está activo.', status: describe(now) };
  saveTrial(trialCore.createRecord(deviceId, now));
  emit();
  return { ok: true, status: describe(now) };
}
/** Guarda la última vez que se vio la app (para notar si alguien atrasa el reloj). */
function touchTrial(now = Date.now()) {
  const record = loadTrial();
  if (!record || !deviceId || trialCore.trialStatus(record, deviceId, now).state !== 'active') return;
  if (now > (Number(record.lastSeen) || 0)) saveTrial({ ...record, lastSeen: now });
}

/** Id del equipo: el MachineGuid de Windows mezclado con el id de la app (nunca sale en claro). */
async function getDeviceId() {
  if (deviceId) return deviceId;
  let seed = '';
  if (process.platform === 'win32') {
    seed = await new Promise(resolve => {
      execFile('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { windowsHide: true, timeout: 4000 },
        (error, stdout) => resolve(error ? '' : (/MachineGuid\s+REG_SZ\s+([\w-]+)/i.exec(stdout)?.[1] || '')));
    });
  }
  if (!seed) {
    // Respaldo: un id aleatorio guardado junto a la licencia.
    const file = path.join(dataDir(), 'device-id');
    try { seed = fs.readFileSync(file, 'utf8').trim(); } catch {}
    if (!/^[a-f0-9]{32}$/.test(seed)) {
      seed = crypto.randomBytes(16).toString('hex');
      try { fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(file, seed); } catch {}
    }
  }
  deviceId = crypto.createHash('sha256').update('michi-device\n' + (pkg.build?.appId || 'notch') + '\n' + seed.toLowerCase()).digest('hex');
  return deviceId;
}

/** Estado para la Casa: sin datos privados, solo lo que hace falta mostrar. */
function describe(now = Date.now()) {
  const data = load();
  const key = publicKey();
  const trial = trialStatus(now);
  const base = {
    configured: Boolean(key), server: Boolean(serverUrl()), buildPremium: pkg.michiEdition === 'premium',
    maxDevices: core.MAX_DEVICES, error: data.lastError || '',
    trial: { state: trial.state, daysLeft: trial.daysLeft || 0, endsAt: trial.endsAt || null, label: trialCore.trialLabel(trial), days: trialCore.TRIAL_DAYS },
  };
  if (!data.key) return { ...base, state: 'none' };
  const license = core.verifyLicense(data.key, key);
  if (!license) return { ...base, state: 'invalid' };
  const masked = license.reference.slice(0, 10) + '…' + license.reference.slice(-4);
  if (!deviceId || !data.lease) return { ...base, state: 'pending', reference: masked };
  const lease = core.leaseStatus(data.lease, { reference: license.reference, device: deviceId, now, publicKey: key });
  const active = lease.state === 'valid' || lease.state === 'refresh';
  return { ...base, state: active ? 'active' : lease.state === 'expired' ? 'expired' : 'pending', reference: masked, expires: lease.expires || null };
}

/** La licencia guardada, ya verificada (solo para main: nunca se manda a una ventana). */
function currentLicense() {
  return core.verifyLicense(load().key, publicKey());
}

function isPremiumActive() {
  return describe().state === 'active' || isTrialActive();
}

function emit() {
  const status = describe();
  for (const listener of listeners) {
    try { listener(status); } catch {}
  }
}
function onChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function post(route, body) {
  const base = serverUrl();
  if (!base) throw Object.assign(new Error('Falta la dirección del servidor de Michi.'), { code: 'no-server' });
  const response = await fetch(base + route, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  let data = null;
  try { data = await response.json(); } catch {}
  if (!response.ok) throw Object.assign(new Error(data?.error || 'El servidor no aceptó la licencia.'), { status: response.status });
  return data;
}

/** Pide (o renueva) el permiso de este equipo. */
async function refreshLease() {
  const data = load();
  const key = publicKey();
  const license = core.verifyLicense(data.key, key);
  if (!license) return describe();
  const device = await getDeviceId();
  try {
    const result = await post('/api/licenses/activate', { license: license.key, device });
    const lease = core.leaseStatus(result?.lease, { reference: license.reference, device, publicKey: key });
    if (lease.state === 'invalid' || lease.state === 'expired') throw new Error('El servidor devolvió un permiso que no es válido.');
    data.lease = result.lease;
    data.lastError = '';
    save();
  } catch (error) {
    // 403/404: la licencia ya no sirve (reembolso, límite de equipos). Lo demás: seguir con el permiso que haya.
    if (error.status === 403 || error.status === 404) { data.lease = ''; save(); }
    data.lastError = error.message || 'No se pudo contactar el servidor.';
  }
  emit();
  return describe();
}

/** Código corto del correo: MICHI-XXXX-XXXX-XXXX (acepta minúsculas, espacios, O por 0 e I o L por 1). */
function accessCode(text) {
  if (typeof text !== 'string' || text.length > 64 || /^\s*MICHI1-/i.test(text)) return '';
  const letters = text.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^MICHI/, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(letters)
    ? 'MICHI-' + letters.slice(0, 4) + '-' + letters.slice(4, 8) + '-' + letters.slice(8) : '';
}

async function activate(text) {
  const key = publicKey();
  if (!key) return { ok: false, error: 'Esta versión de Michi aún no puede activar licencias.' };
  const code = accessCode(text);
  if (code) {
    try {
      const result = await post('/api/codes/license', { code });
      text = result?.license || '';
    } catch (error) {
      return { ok: false, error: error.code === 'no-server' ? 'Esta versión de Michi aún no puede canjear códigos.' : error.message };
    }
  }
  const license = core.verifyLicense(text, key);
  if (!license) return { ok: false, error: 'Ese código o esa clave no son válidos. Cópialos completos desde el correo.' };
  const data = load();
  data.key = license.key;
  data.lease = '';
  data.lastError = '';
  save();
  const status = await refreshLease();
  return { ok: status.state === 'active', status, error: status.state === 'active' ? '' : status.error };
}

async function deactivate() {
  const data = load();
  const license = core.verifyLicense(data.key, publicKey());
  if (license && serverUrl()) {
    try { await post('/api/licenses/release', { license: license.key, device: await getDeviceId() }); } catch {}
  }
  data.key = '';
  data.lease = '';
  data.lastError = '';
  save();
  emit();
  return describe();
}

function initLicense() {
  void getDeviceId().then(() => {
    emit();
    const status = describe();
    // Renovar si toca (vence, o pasaron 7 días); sin bloquear el arranque.
    const data = load();
    const license = core.verifyLicense(data.key, publicKey());
    if (license) {
      const lease = core.leaseStatus(data.lease, { reference: license.reference, device: deviceId, publicKey: publicKey() });
      if (lease.state !== 'valid' && status.server) busy ??= refreshLease().finally(() => { busy = null; });
    }
  });
  clearInterval(timer);
  let trialWasActive = null;
  let lastLicenseCheck = Date.now();
  timer = setInterval(() => {
    // La prueba vence sola: avisar a la Casa y a las funciones para volver a la versión básica.
    touchTrial();
    const active = isTrialActive();
    if (trialWasActive !== null && trialWasActive !== active) emit();
    trialWasActive = active;
    if (Date.now() - lastLicenseCheck < CHECK_EVERY_MS) return;
    lastLicenseCheck = Date.now();

    const data = load();
    const license = core.verifyLicense(data.key, publicKey());
    if (!license || !serverUrl() || !deviceId) return;
    const lease = core.leaseStatus(data.lease, { reference: license.reference, device: deviceId, publicKey: publicKey() });
    if (lease.state !== 'valid') busy ??= refreshLease().finally(() => { busy = null; });
  }, Math.min(CHECK_EVERY_MS, 30 * 60 * 1000));
  timer.unref?.();
}

function configureForTests({ device, dir } = {}) {
  deviceId = device ?? deviceId;
  if (dir !== undefined) { testDir = dir; cache = null; trialCache = undefined; }
}

module.exports = { devOverride, initLicense, activate, deactivate, refreshLease, describe, isPremiumActive, onChange, getDeviceId, serverUrl, publicKey, currentLicense, startTrial, isTrialActive, trialStatus, configureForTests };
