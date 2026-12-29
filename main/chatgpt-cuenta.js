// =============================================================================
//  main/chatgpt-cuenta.js — Tu cuenta de ChatGPT en Michi, sin instalar nada
// -----------------------------------------------------------------------------
//  • Conectar abre TU navegador en la página de OpenAI y espera la vuelta en
//    http://127.0.0.1:<puerto>/auth/callback. Michi no ve tu contraseña.
//  • Lo guardado va en chatgpt-cuenta.json cifrado con safeStorage (Windows). Si
//    Windows no puede cifrar, la conexión dura hasta que cierres Michi.
//  • Las preguntas van a la API de OpenAI y se descuentan de tu plan de ChatGPT.
//  • Desconectar avisa a OpenAI y borra lo guardado.
//
//  OJO, SOLO PARA PRUEBAS: para ofrecerlo en una app de pago, OpenAI tiene que
//  aprobar antes a Michi. Por eso `offered()` es false en lo que se compila, y
//  Ajustes no enseña el botón. Se enciende con `npm start`, con la variable
//  MICHI_CHATGPT_PRUEBA=1 o, el día que lo aprueben, con "michiChatGptSignIn": true
//  en package.json.
// =============================================================================

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const core = require('./chatgpt-cuenta-core');
const pkg = require('../package.json');

let electron = null;
try { electron = require('electron'); } catch {}

const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;
const FIRST_OUTPUT_TIMEOUT_MS = 60 * 1000;
const PORTS = [1455, 1457, 0]; // el de los ejemplos de OpenAI; si está ocupado, otro

let account = null; // { hostId, clientId, sub, email, tokens, introSeen, problem }
let loaded = false;
let login = null; // { server, cancel }
let refreshing = null;
let models = null;
const listeners = new Set();

/** ¿Se ofrece el botón? Mientras OpenAI no apruebe a Michi, solo al probar. */
function offered() {
  if (pkg.michiChatGptSignIn === true || process.env.MICHI_CHATGPT_PRUEBA === '1') return true;
  return Boolean(electron?.app && electron.app.isPackaged === false);
}

// ---------- Guardar (cifrado) ----------
const file = () => path.join(electron?.app?.getPath ? electron.app.getPath('userData') : path.join(os.tmpdir(), 'notch-dev'), 'chatgpt-cuenta.json');
const canEncrypt = () => Boolean(electron?.safeStorage?.isEncryptionAvailable?.());

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!canEncrypt() || typeof raw.enc !== 'string') return;
    const data = JSON.parse(electron.safeStorage.decryptString(Buffer.from(raw.enc, 'base64')));
    if (typeof data?.hostId === 'string') account = data;
  } catch {}
}

function save() {
  if (!canEncrypt()) { try { fs.rmSync(file(), { force: true }); } catch {} return; } // sin cifrar no se guarda nada
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    const temporary = `${file()}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ v: 1, enc: electron.safeStorage.encryptString(JSON.stringify(account)).toString('base64') }), { mode: 0o600 });
    fs.renameSync(temporary, file());
  } catch (error) { console.warn(`[chatgpt] No se pudo guardar la conexión: ${error.code || error.message}`); }
}

const connected = () => { load(); return offered() && Boolean(account?.tokens?.refreshToken || account?.tokens?.accessToken); };

/** Lo que enseña Ajustes. Nunca lleva claves. */
function getStatus() {
  const on = connected();
  return { offered: offered(), on, waiting: Boolean(login), email: on ? account.email || '' : '', problem: on ? account.problem || '' : '', intro: on && !account.introSeen, kept: canEncrypt() };
}
const changed = () => listeners.forEach((listener) => { try { listener(getStatus()); } catch {} });
const onChange = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };

function setProblem(problem) {
  if (!account || (account.problem || '') === problem) return;
  account.problem = problem;
  save();
  changed();
}

// ---------- Red ----------
async function request(url, { form, token } = {}) {
  let response;
  try {
    response = await fetch(url, {
      method: form ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(form ? { body: form } : {}),
    });
  } catch { throw problem('net'); }
  const json = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, json };
}
const problem = (kind) => Object.assign(new Error(core.PROBLEM_TEXT[kind] || core.PROBLEM_TEXT.failed), { problem: kind });
const codeOf = (json) => (typeof json?.error === 'string' ? json.error : json?.error?.code) || '';

let discovery = null;
async function openIdConfig() {
  discovery ||= request(core.DISCOVERY_URL).then(({ ok, json }) => {
    if (!ok || json?.issuer !== core.ISSUER) throw problem('failed');
    return json;
  }).catch((error) => { discovery = null; throw error; });
  return discovery;
}
/** Solo direcciones de OpenAI, aunque el documento dijera otra cosa. */
const ofOpenAi = (value) => { const url = new URL(String(value)); if (url.protocol !== 'https:' || !/(^|\.)openai\.com$/.test(url.hostname)) throw problem('failed'); return url.href; };

async function accessToken() {
  if (!account?.tokens) throw problem('session');
  if (account.tokens.accessToken && account.tokens.expiresAt > Date.now()) return account.tokens.accessToken;
  // De una en una: OpenAI cambia la clave de renovar en cada uso
  refreshing ||= (async () => {
    const mine = account;
    const result = await request(core.TOKEN_URL, { form: core.refreshForm({ clientId: mine.clientId, refreshToken: mine.tokens.refreshToken }) });
    if (!result.ok) {
      const kind = core.problemOf(codeOf(result.json), result.status === 400 ? 401 : result.status);
      if (kind === 'session' && account === mine) { mine.tokens = { ...mine.tokens, accessToken: '', expiresAt: 0 }; setProblem('session'); }
      throw problem(kind);
    }
    mine.tokens = core.tokensFrom(result.json, Date.now(), mine.tokens);
    if (account !== mine) throw problem('session'); // se desconectó mientras tanto
    save();
    return mine.tokens.accessToken;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

// ---------- Conectar ----------
const page = (title, text) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>${title}</title><body style="margin:0;display:grid;place-content:center;min-height:100vh;background:#101014;color:#fff;font:16px/1.5 Inter,'Segoe UI',system-ui,sans-serif;text-align:center"><h1 style="margin:0 0 6px;font-size:24px">${title}</h1><p style="margin:0;color:#a9a9b2">${text}</p></body></html>`;

async function listen(server) {
  for (const port of PORTS) {
    const ok = await new Promise((resolve, reject) => {
      const fail = (error) => (error.code === 'EADDRINUSE' || error.code === 'EACCES') && port ? resolve(false) : reject(error);
      server.once('error', fail);
      server.listen(port, '127.0.0.1', () => { server.off('error', fail); resolve(true); });
    });
    if (ok) return `http://127.0.0.1:${server.address().port}${core.CALLBACK_PATH}`;
  }
  throw problem('failed');
}

/** Abre el navegador y espera. Devuelve { ok } o { ok: false, error }: 'cancelled' | 'denied' | 'timeout' | 'plan' | 'net' | 'failed' */
async function connect() {
  load();
  if (!offered()) return { ok: false, error: 'not-offered' };
  if (login) return { ok: false, error: 'busy' };
  const attempt = core.createAttempt();
  const server = http.createServer();
  let settle;
  const back = new Promise((resolve) => { settle = resolve; });
  const timer = setTimeout(() => settle({ error: 'timeout' }), LOGIN_TIMEOUT_MS);
  login = { cancel: () => settle({ error: 'cancelled' }) };
  const known = account; // al volver a entrar se conserva el identificador que nos dio OpenAI
  const hostId = known?.hostId || `urn:uuid:${randomUUID()}`;
  changed();
  try {
    server.on('request', (req, res) => {
      let answer = null;
      try { answer = core.readCallback(new URL(req.url, 'http://127.0.0.1'), attempt, known?.clientId); } catch {}
      res.writeHead(answer ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' });
      if (!answer) { res.end(); return; }
      res.end(answer.error ? page('No quedó conectado', 'Puedes cerrar esta pestaña y probar otra vez desde Michi.') : page('Listo, vuelve a Michi', 'Ya puedes cerrar esta pestaña.'));
      settle(answer);
    });
    const redirectUri = await listen(server);
    await electron.shell.openExternal(core.authorizeUrl({ clientId: known?.clientId, hostId, redirectUri, attempt, idToken: known?.tokens?.idToken }));
    const answer = await back;
    if (answer.error) return { ok: false, error: answer.error };
    const result = await request(core.TOKEN_URL, { form: core.codeForm({ clientId: answer.clientId, code: answer.code, verifier: attempt.verifier, redirectUri }) });
    if (!result.ok) return { ok: false, error: core.problemOf(codeOf(result.json), result.status) === 'plan' ? 'plan' : 'failed' };
    const tokens = core.tokensFrom(result.json);
    const keys = await request(ofOpenAi((await openIdConfig()).jwks_uri));
    const who = core.verifyIdToken(tokens.idToken, keys.json?.keys, { clientId: answer.clientId, nonce: attempt.nonce });
    if (!tokens.accessToken || !core.allowsPlan(tokens)) return { ok: false, error: 'plan' }; // entró, pero sin permiso para usar su plan
    const same = known?.sub === who.sub;
    account = { hostId, clientId: answer.clientId, sub: who.sub, email: who.email, tokens, introSeen: same && known.introSeen === true, problem: '' };
    models = null;
    save();
    return { ok: true };
  } catch (error) {
    console.warn(`[chatgpt] No se pudo conectar (${error.problem || error.code || 'fallo'})`); // sin direcciones ni claves
    return { ok: false, error: error.problem === 'net' ? 'net' : 'failed' };
  } finally {
    clearTimeout(timer);
    server.close();
    login = null;
    changed();
  }
}

const cancel = () => login?.cancel();

/** Avisa a OpenAI y borra lo guardado. `told`: si OpenAI confirmó. */
async function disconnect() {
  load();
  const old = account;
  if (!old) return { ok: true, told: true };
  // Se conserva quién es Michi para OpenAI (no es una clave); así, al volver, no se registra dos veces.
  account = { hostId: old.hostId, clientId: old.clientId, sub: '', email: '', tokens: null, introSeen: false, problem: '' };
  models = null;
  save();
  changed();
  let told = false;
  try {
    const url = ofOpenAi((await openIdConfig()).revocation_endpoint);
    if (old.tokens?.refreshToken) told = (await request(url, { form: new URLSearchParams({ token: old.tokens.refreshToken, token_type_hint: 'refresh_token', client_id: old.clientId }) })).ok;
  } catch {}
  return { ok: true, told };
}

function introSeen() { if (account && !account.introSeen) { account.introSeen = true; save(); changed(); } }
const openUsage = () => electron?.shell?.openExternal?.(core.USAGE_URL);

// ---------- Preguntar ----------
async function pickModel(token) {
  if (models) return models[0].id;
  const result = await request(`${core.RESOURCE}/models`, { token });
  if (!result.ok) throw problem(core.problemOf(codeOf(result.json), result.status));
  const list = core.modelsFrom(result.json);
  if (!list.length) throw problem('plan');
  models = list;
  return models[0].id;
}

/** Pregunta y va entregando el texto con onDelta. Lanza un error con `problem`. */
async function ask({ instructions, prompt, image = null, signal, onDelta = () => {}, onModel = () => {} }) {
  load();
  const quiet = new AbortController();
  const timer = setTimeout(() => quiet.abort(), FIRST_OUTPUT_TIMEOUT_MS);
  const stop = AbortSignal.any([quiet.signal, ...(signal ? [signal] : [])]);
  try {
    const token = await accessToken();
    const model = await pickModel(token);
    onModel(models.find((item) => item.id === model)?.name || model);
    const response = await fetch(`${core.RESOURCE}/responses`, {
      method: 'POST', signal: stop, redirect: 'error',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(core.responseBody({ model, instructions, prompt, image })),
    });
    if (!response.ok) throw problem(core.problemOf(codeOf(await response.json().catch(() => null)), response.status));
    let done = false;
    let failure = '';
    const reader = core.createEventReader((event) => {
      const read = core.readEvent(event);
      if (read?.delta) { clearTimeout(timer); onDelta(read.delta); }
      if (read?.done) done = true;
      if (read?.error) failure = read.error;
    });
    const decoder = new TextDecoder();
    for await (const chunk of response.body) reader.push(decoder.decode(chunk, { stream: true }));
    reader.end();
    if (failure) throw problem(failure === 'incomplete' ? 'incomplete' : core.problemOf(failure));
    if (!done) throw problem('net'); // se cortó antes del final
    setProblem('');
  } catch (error) {
    if (signal?.aborted) throw error;
    const known = error.problem ? error : problem('net');
    if (['limit', 'plan', 'session'].includes(known.problem)) setProblem(known.problem);
    throw known;
  } finally { clearTimeout(timer); }
}

module.exports = { offered, connected, getStatus, onChange, connect, cancel, disconnect, introSeen, openUsage, ask };
