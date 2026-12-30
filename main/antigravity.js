// =============================================================================
//  main/antigravity.js — Conectar Antigravity (y con él, Gemini) con un botón
// -----------------------------------------------------------------------------
//  Michi no toca tu cuenta de Google: le pide a Antigravity (`agy`) que abra su
//  propia página, y tu sesión la guarda él en Windows. Tres pasos, siempre tras
//  un clic tuyo:
//    • ¿está y con sesión? → `agy login --status` (0 = sí)
//    • instalar → el instalador oficial de Google, solo si pulsas «Instalar»
//    • entrar → `agy login`, que abre tu navegador
//  Lo que escriben esos programas no se guarda ni sale en el registro: puede
//  llevar enlaces de tu inicio de sesión.
// =============================================================================

'use strict';

const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseModels } = require('./agy-modelos');

const INSTALLER_URL = 'https://antigravity.google/cli/install.ps1';
const STATUS_TIMEOUT_MS = 12 * 1000;
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
const POLL_MS = 4000; // por si `agy login` se queda abierto después de entrar
const MAX_INSTALLER_BYTES = 1024 * 1024;

const find = (fresh) => require('./ai-chat').findInstalled('agy', { fresh }); // require tardío: se necesitan mutuamente

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, (error) => { if (error) child.kill(); });
  else child.kill('SIGTERM');
}

/** Lanza un programa oculto. { code } al salir; null si se cortó (tiempo o cancelar). */
function run(file, args, { signal, timeout, cwd = os.tmpdir(), keep: limit = 4000 }) {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve({ code: null, output: '' }); return; }
    let output = '';
    let child;
    try { child = spawn(file, args, { cwd, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { resolve({ code: -1, output: '' }); return; }
    const done = (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve({ code, output });
    };
    const stop = () => { killTree(child); done(null); };
    const timer = setTimeout(stop, timeout);
    signal?.addEventListener('abort', stop, { once: true });
    const keep = (chunk) => { output = (output + chunk.toString('utf8')).slice(-limit); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', () => done(-1));
    child.on('close', (code) => done(code));
  });
}

const LOGIN_SINCE = [1, 5, 28]; // la primera versión con `agy login`
const isOld = (text) => {
  const version = /(\d+)\.(\d+)\.(\d+)/.exec(text)?.slice(1).map(Number);
  if (!version) return false;
  const i = version.findIndex((part, k) => part !== LOGIN_SINCE[k]);
  return i >= 0 && version[i] < LOGIN_SINCE[i];
};

/** Los modelos de tu Antigravity ([] si no hay sesión o no contesta). */
async function listModels() {
  const agy = await find(false);
  if (!agy || agy.isCmd) return [];
  const { code, output } = await run(agy.file, ['models'], { timeout: STATUS_TIMEOUT_MS, keep: 20000 });
  return code === 0 ? parseModels(output) : [];
}

/** 'on' | 'off' (falta entrar) | 'old' (no conoce `login`) | 'missing' | 'unknown' (no contestó) */
async function getStatus(options) {
  const status = await readStatus(options);
  if (status !== lastStatus) console.info(`[antigravity] ${lastStatus = status}`); // sin rutas ni cuentas
  return status;
}
let lastStatus = '';

async function readStatus({ fresh = false } = {}) {
  const agy = await find(fresh);
  if (!agy || agy.isCmd) return 'missing';
  const { code, output } = await run(agy.file, ['login', '--status'], { timeout: STATUS_TIMEOUT_MS });
  if (code === 0) return 'on';
  // Las versiones anteriores a la 1.5.28 no tienen `login`: si enseñan sus modelos, hay sesión.
  const models = await listModels();
  if (models.length) { require('./agy-modelos').learn(models); return 'on'; }
  if (code === null || code < 0) return 'unknown';
  if (/unknown (?:command|option|flag)|unrecognized|unexpected argument/i.test(output)) return 'old';
  return isOld((await run(agy.file, ['--version'], { timeout: STATUS_TIMEOUT_MS })).output) ? 'old' : 'off';
}

/** Abre la página de Google con el propio Antigravity y espera. */
async function login(signal) {
  const agy = await find(false);
  if (!agy || agy.isCmd) return { ok: false, error: 'missing' };
  const finished = new AbortController();
  const stop = AbortSignal.any([finished.signal, ...(signal ? [signal] : [])]);
  let entered = false;
  let checking = false;
  const poll = setInterval(async () => {
    if (checking) return;
    checking = true;
    if (await getStatus() === 'on' && !stop.aborted) { entered = true; finished.abort(); }
    checking = false;
  }, POLL_MS);
  const { code } = await run(agy.file, ['login'], { signal: stop, timeout: LOGIN_TIMEOUT_MS });
  clearInterval(poll);
  finished.abort();
  if (entered) return { ok: true };
  if (signal?.aborted) return { ok: false, error: 'cancelled' };
  if (await getStatus() === 'on') return { ok: true };
  return { ok: false, error: code === null || code === 0 ? 'closed' : 'failed' };
}

async function download(signal) {
  const response = await fetch(INSTALLER_URL, { signal: AbortSignal.any([AbortSignal.timeout(30000), ...(signal ? [signal] : [])]) });
  if (!response.ok || !response.url.startsWith('https://')) throw new Error('download');
  const script = Buffer.from(await response.arrayBuffer());
  // una página de aviso (hotel, empresa) no es un instalador
  if (!script.length || script.length > MAX_INSTALLER_BYTES || /^\uFEFF?\s*</.test(script.toString('utf8', 0, 200))) throw new Error('download');
  return script;
}

/** Baja el instalador oficial de Google y lo abre. Solo se llama tras pulsar «Instalar». */
async function install(signal) {
  if (process.platform !== 'win32') return { ok: false, error: 'install' };
  let dir = '';
  try {
    const script = await download(signal);
    dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'michi-antigravity-'));
    const file = path.join(dir, 'install.ps1');
    await fs.promises.writeFile(file, script);
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const { code } = await run(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, '--skip-path'], { signal, timeout: INSTALL_TIMEOUT_MS, cwd: dir });
    if (signal?.aborted) return { ok: false, error: 'cancelled' };
    const agy = await find(true);
    if (code === 0 && agy && !agy.isCmd) return { ok: true };
    console.warn(`[antigravity] El instalador terminó con el código ${code}`);
  } catch (error) {
    if (signal?.aborted) return { ok: false, error: 'cancelled' };
    console.warn(`[antigravity] No se pudo instalar: ${error.code || error.message}`);
  } finally {
    if (dir) await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
  return { ok: false, error: 'install' };
}

module.exports = { INSTALLER_URL, listModels, getStatus, login, install };
