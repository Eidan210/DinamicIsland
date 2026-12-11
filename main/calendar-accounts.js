// =============================================================================
//  main/calendar-accounts.js — Agenda sincronizada con Outlook y Google (Premium)
// -----------------------------------------------------------------------------
//  • Conectar: abre el navegador con OAuth + PKCE y recibe el código en una
//    dirección local (http://127.0.0.1:<puerto>/callback). Sin contraseñas en Michi.
//  • Tokens: en calendar-accounts.json, cifrados con safeStorage. Si Windows no
//    puede cifrar, la cuenta funciona solo mientras Michi está abierto.
//  • Traer: Outlook con delta query (solo lo que cambió); Google relee la
//    ventana de -31 a +62 días.
//  • Llevar: crear, cambiar y borrar eventos desde la Agenda. Si el evento
//    cambió también en el calendario, gana el cambio más reciente y se avisa.
//  • Focus: si está activado, cada bloque terminado crea un evento «Concentración».
//
//  Los ids de cliente vienen de variables de entorno o de package.json
//  (michiOAuth): MICHI_MS_CLIENT_ID, MICHI_GOOGLE_CLIENT_ID y
//  MICHI_GOOGLE_CLIENT_SECRET (el de una app de escritorio de Google no es secreto).
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const core = require('./calendar-sync-core');
const pkg = require('../package.json');

let electron = null;
try { electron = require('electron'); } catch {}

const SYNC_EVERY_MS = 15 * 60 * 1000;
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;
const MAX_ACCOUNTS = 4;
const MAX_PAGES = 40;

const listeners = new Set();
let accounts = []; // [{ id, provider, email, tokens, deltaLink, windowStart, events: Map, lastSyncAt, lastError, persisted }]
let loaded = false;
let timer = null;
let pendingLogin = null;
const syncing = new Map();

function isPremium() {
  try { return require('./edition').isPremiumEdition() === true; } catch { return false; }
}

function oauthConfig(provider) {
  const fromPkg = pkg.michiOAuth && typeof pkg.michiOAuth === 'object' ? pkg.michiOAuth : {};
  if (provider === 'microsoft') {
    return { clientId: String(process.env.MICHI_MS_CLIENT_ID || fromPkg.microsoftClientId || '').trim() };
  }
  return {
    clientId: String(process.env.MICHI_GOOGLE_CLIENT_ID || fromPkg.googleClientId || '').trim(),
    clientSecret: String(process.env.MICHI_GOOGLE_CLIENT_SECRET || fromPkg.googleClientSecret || '').trim(),
  };
}

// -----------------------------------------------------------------------------
// Guardar en disco (cifrado)
// -----------------------------------------------------------------------------

function dataFile() {
  const base = electron?.app?.getPath ? electron.app.getPath('userData') : path.join(require('node:os').tmpdir(), 'notch-calendar');
  return path.join(base, 'calendar-accounts.json');
}

const canEncrypt = () => Boolean(electron?.safeStorage?.isEncryptionAvailable?.());

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
    if (!canEncrypt() || typeof raw.enc !== 'string') return;
    const data = JSON.parse(electron.safeStorage.decryptString(Buffer.from(raw.enc, 'base64')));
    accounts = (Array.isArray(data.accounts) ? data.accounts : []).slice(0, MAX_ACCOUNTS)
      .filter((item) => core.PROVIDERS[item?.provider] && typeof item.id === 'string' && item.tokens?.refreshToken)
      .map((item) => ({
        id: item.id,
        provider: item.provider,
        email: String(item.email || ''),
        tokens: item.tokens,
        deltaLink: typeof item.deltaLink === 'string' ? item.deltaLink : '',
        windowStart: Number(item.windowStart) || 0,
        events: new Map((Array.isArray(item.events) ? item.events : []).filter((ev) => ev?.remoteId).map((ev) => [ev.remoteId, ev])),
        lastSyncAt: Number(item.lastSyncAt) || 0,
        lastError: '',
        persisted: true,
        mail: item.mail === true,
      }));
  } catch {}
}

function save() {
  const file = dataFile();
  if (!canEncrypt()) {
    // Sin cifrado no dejamos tokens en el disco; borramos lo que hubiera.
    try { fs.rmSync(file, { force: true }); } catch {}
    accounts.forEach((account) => { account.persisted = false; });
    return;
  }
  const data = {
    v: 1,
    accounts: accounts.map((account) => ({
      id: account.id,
      provider: account.provider,
      email: account.email,
      tokens: account.tokens,
      deltaLink: account.deltaLink,
      windowStart: account.windowStart,
      events: [...account.events.values()],
      lastSyncAt: account.lastSyncAt,
      mail: account.mail === true,
    })),
  };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ v: 1, enc: electron.safeStorage.encryptString(JSON.stringify(data)).toString('base64') }));
    fs.renameSync(temporary, file);
    accounts.forEach((account) => { account.persisted = true; });
  } catch (err) {
    console.warn(`[calendar-accounts] No se pudo guardar: ${err.message}`);
  }
}

// -----------------------------------------------------------------------------
// Estado para la Casa y la Agenda
// -----------------------------------------------------------------------------

function describe() {
  load();
  return {
    premium: isPremium(),
    providers: Object.fromEntries(Object.entries(core.PROVIDERS).map(([key, info]) => [key, {
      label: info.label,
      configured: Boolean(oauthConfig(key).clientId),
    }])),
    connecting: pendingLogin?.provider || '',
    focusEvents: Boolean(require('./state').state.settings?.focusCalendarEvents),
    accounts: accounts.map((account) => ({
      id: account.id,
      provider: account.provider,
      label: core.PROVIDERS[account.provider].label,
      email: account.email,
      lastSyncAt: account.lastSyncAt,
      lastError: account.lastError,
      syncing: syncing.has(account.id),
      persisted: account.persisted,
      count: account.events.size,
      mail: account.mail === true,
    })),
  };
}

function emit() {
  const status = describe();
  listeners.forEach((listener) => { try { listener(status); } catch {} });
  try { require('./calendar').refreshCombined?.(); } catch {}
}

function onChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Ocurrencias de todas las cuentas para la Agenda (solo con Premium). */
function getAccountEvents() {
  load();
  if (!isPremium()) return [];
  return accounts.flatMap((account) => [...account.events.values()]);
}

// -----------------------------------------------------------------------------
// HTTP
// -----------------------------------------------------------------------------

async function request(url, { method = 'GET', token, body, form, headers = {} } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : form ? form.toString() : undefined,
    });
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch {}
    return { status: response.status, ok: response.ok, json };
  } finally {
    clearTimeout(timeout);
  }
}

function apiError(result, fallback) {
  const message = result?.json?.error?.message || result?.json?.error_description || result?.json?.error;
  const error = new Error(typeof message === 'string' ? message : fallback);
  error.status = result?.status || 0;
  return error;
}

async function accessToken(account) {
  if (account.tokens.accessToken && account.tokens.expiresAt > Date.now()) return account.tokens.accessToken;
  const config = oauthConfig(account.provider);
  if (!config.clientId) throw new Error('Esta versión no trae el id de cliente para conectar el calendario.');
  const result = await request(core.PROVIDERS[account.provider].tokenUrl, {
    method: 'POST',
    form: core.tokenRequestBody(account.provider, { ...config, refreshToken: account.tokens.refreshToken, mail: account.mail === true }),
  });
  if (!result.ok) {
    const error = apiError(result, 'La sesión del calendario venció. Conéctalo otra vez.');
    if (result.status === 400 || result.status === 401) error.relogin = true;
    throw error;
  }
  account.tokens = core.tokensFrom(result.json, account.tokens);
  save();
  return account.tokens.accessToken;
}

async function api(account, url, options = {}) {
  const token = await accessToken(account);
  const headers = account.provider === 'microsoft' ? { Prefer: 'outlook.timezone="UTC", odata.maxpagesize=50', ...options.headers } : options.headers;
  return request(url, { ...options, token, headers });
}

// -----------------------------------------------------------------------------
// Conectar (OAuth con PKCE y dirección local)
// -----------------------------------------------------------------------------

function page(title, text) {
  return `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;margin:48px;color:#222"><h1 style="font-size:20px">${title}</h1><p>${text}</p></body>`;
}

function waitForCode(server, expectedState) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Pasó demasiado tiempo sin terminar el inicio de sesión.')), LOGIN_TIMEOUT_MS);
    server.on('request', (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== '/callback') { res.writeHead(404).end(); return; }
      const finish = (ok, title, text) => {
        res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(page(title, text));
      };
      if (url.searchParams.get('state') !== expectedState) {
        finish(false, 'No se pudo conectar', 'La respuesta no corresponde a este inicio de sesión. Vuelve a intentarlo desde Michi.');
        return;
      }
      clearTimeout(timeout);
      const code = url.searchParams.get('code');
      if (!code) {
        finish(false, 'Conexión cancelada', 'No se dio permiso al calendario. Puedes cerrar esta pestaña.');
        reject(new Error('No se dio permiso al calendario.'));
        return;
      }
      finish(true, 'Calendario conectado', 'Ya puedes cerrar esta pestaña y volver a Michi.');
      resolve(code);
    });
  });
}

/**
 * Conecta una cuenta. Con { mail: true } pide además leer y enviar correo, para
 * responder desde los avisos de la isla; si la cuenta ya estaba, la sustituye.
 */
async function connect(provider, { mail = false } = {}) {
  load();
  if (!isPremium()) return { ok: false, error: 'La sincronización de calendarios es parte de Michi Premium.' };
  if (!core.PROVIDERS[provider]) return { ok: false, error: 'Proveedor desconocido.' };
  const config = oauthConfig(provider);
  if (!config.clientId) return { ok: false, error: 'Esta versión no trae el id de cliente para conectar este calendario.' };
  if (pendingLogin) return { ok: false, error: 'Ya hay un inicio de sesión abierto en el navegador.' };
  if (!mail && accounts.length >= MAX_ACCOUNTS) return { ok: false, error: `Puedes conectar hasta ${MAX_ACCOUNTS} calendarios.` };

  const server = http.createServer();
  pendingLogin = { provider, server };
  emit();
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const redirectUri = `http://127.0.0.1:${server.address().port}/callback`;
    const pkce = core.createPkce();
    const codePromise = waitForCode(server, pkce.state);
    await electron.shell.openExternal(core.buildAuthUrl(provider, { clientId: config.clientId, redirectUri, mail, ...pkce }));
    const code = await codePromise;

    const result = await request(core.PROVIDERS[provider].tokenUrl, {
      method: 'POST',
      form: core.tokenRequestBody(provider, { ...config, code, verifier: pkce.verifier, redirectUri, mail }),
    });
    if (!result.ok) throw apiError(result, 'No se pudo terminar el inicio de sesión.');
    const account = {
      id: require('node:crypto').randomUUID(),
      provider,
      email: '',
      tokens: core.tokensFrom(result.json),
      deltaLink: '',
      windowStart: 0,
      events: new Map(),
      lastSyncAt: 0,
      lastError: '',
      persisted: false,
      mail: mail === true,
    };
    if (!account.tokens.refreshToken) throw new Error('El calendario no dio permiso para seguir conectado.');
    account.email = await fetchEmail(account).catch(() => '');
    const duplicate = accounts.find((item) => item.provider === provider && item.email && item.email === account.email);
    if (duplicate) accounts = accounts.filter((item) => item !== duplicate);
    else if (accounts.length >= MAX_ACCOUNTS) throw new Error(`Puedes conectar hasta ${MAX_ACCOUNTS} calendarios.`);
    accounts.push(account);
    save();
    pendingLogin = null;
    emit();
    void syncAccount(account);
    return { ok: true, status: describe() };
  } catch (err) {
    return { ok: false, error: err.message || 'No se pudo conectar el calendario.', status: describe() };
  } finally {
    pendingLogin = null;
    server.close();
    emit();
  }
}

async function fetchEmail(account) {
  if (account.provider === 'microsoft') {
    const result = await api(account, `${core.PROVIDERS.microsoft.api}/me?$select=mail,userPrincipalName`);
    return String(result.json?.mail || result.json?.userPrincipalName || '');
  }
  const result = await api(account, core.PROVIDERS.google.userInfo);
  return String(result.json?.email || '');
}

function disconnect(id) {
  load();
  const before = accounts.length;
  accounts = accounts.filter((account) => account.id !== id);
  if (accounts.length !== before) {
    save();
    emit();
  }
  return describe();
}

// -----------------------------------------------------------------------------
// Traer cambios
// -----------------------------------------------------------------------------

async function syncMicrosoft(account, now) {
  // La ventana se mueve cada semana: entonces se pide de nuevo todo.
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  let url = account.deltaLink && now.getTime() - account.windowStart < weekMs ? account.deltaLink : '';
  const events = url ? new Map(account.events) : new Map();
  if (!url) {
    url = core.graphDeltaUrl(now);
    account.windowStart = now.getTime();
  }
  for (let pageCount = 0; url && pageCount < MAX_PAGES; pageCount++) {
    const result = await api(account, url);
    if (result.status === 410) { // el delta caducó: empezar de cero
      account.deltaLink = '';
      return syncMicrosoft(account, now);
    }
    if (!result.ok) throw apiError(result, 'Outlook no respondió.');
    core.applyGraphDelta(events, result.json?.value, account.id);
    if (result.json?.['@odata.deltaLink']) {
      account.deltaLink = result.json['@odata.deltaLink'];
      url = '';
    } else {
      url = result.json?.['@odata.nextLink'] || '';
    }
  }
  account.events = events;
}

async function syncGoogle(account, now) {
  const events = new Map();
  let pageToken = '';
  for (let pageCount = 0; pageCount < MAX_PAGES; pageCount++) {
    const result = await api(account, core.googleListUrl(now, pageToken));
    if (!result.ok) throw apiError(result, 'Google Calendar no respondió.');
    for (const item of Array.isArray(result.json?.items) ? result.json.items : []) {
      const occurrence = core.fromGoogle(item, account.id);
      if (occurrence) events.set(occurrence.remoteId, occurrence);
    }
    pageToken = typeof result.json?.nextPageToken === 'string' ? result.json.nextPageToken : '';
    if (!pageToken) break;
  }
  account.events = events;
}

async function syncAccount(account, now = new Date()) {
  if (syncing.has(account.id)) return syncing.get(account.id);
  const job = (async () => {
    await null; // ya está en «syncing» cuando la Casa recibe el aviso
    emit();
    try {
      if (account.provider === 'microsoft') await syncMicrosoft(account, now);
      else await syncGoogle(account, now);
      account.lastSyncAt = Date.now();
      account.lastError = '';
    } catch (err) {
      account.lastError = err.relogin ? 'La sesión venció. Desconecta y vuelve a conectar este calendario.' : (err.message || 'No se pudo sincronizar.');
    } finally {
      syncing.delete(account.id);
      save();
      emit();
    }
  })();
  syncing.set(account.id, job);
  return job;
}

async function syncAll() {
  load();
  if (!isPremium()) return describe();
  await Promise.all(accounts.map((account) => syncAccount(account)));
  return describe();
}

// -----------------------------------------------------------------------------
// Llevar cambios desde la Agenda
// -----------------------------------------------------------------------------

function findAccount(id) {
  load();
  return accounts.find((account) => account.id === id) || null;
}

function eventUrl(account, remoteId = '') {
  const id = remoteId ? `/${encodeURIComponent(remoteId)}` : '';
  return account.provider === 'microsoft'
    ? `${core.PROVIDERS.microsoft.api}/me/events${id}`
    : `${core.PROVIDERS.google.api}/calendars/primary/events${id}`;
}

function toRemote(account, draft, { patch = false } = {}) {
  if (account.provider === 'microsoft') return core.toGraph(draft);
  const body = core.toGoogle(draft);
  // PATCH de Google mezcla objetos: se anula el campo que ya no aplica (date ↔ dateTime).
  if (patch) {
    for (const key of ['start', 'end']) body[key] = draft.allDay ? { ...body[key], dateTime: null } : { ...body[key], date: null };
  }
  return body;
}

function fromRemote(account, json) {
  return account.provider === 'microsoft' ? core.fromGraph(json, account.id) : core.fromGoogle(json, account.id);
}

function remember(account, json) {
  const occurrence = fromRemote(account, json);
  if (occurrence) account.events.set(occurrence.remoteId, occurrence);
  save();
  emit();
  return occurrence;
}

async function createEvent(accountId, input) {
  if (!isPremium()) return { ok: false, error: 'La sincronización de calendarios es parte de Michi Premium.' };
  const account = findAccount(accountId);
  if (!account) return { ok: false, error: 'Ese calendario ya no está conectado.' };
  const { draft, error } = core.validateDraft(input);
  if (error) return { ok: false, error };
  try {
    const result = await api(account, eventUrl(account), { method: 'POST', body: toRemote(account, draft) });
    if (!result.ok) throw apiError(result, 'No se pudo crear el evento.');
    return { ok: true, event: remember(account, result.json) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/** Cambia un evento; si también cambió en el calendario, gana el más reciente y se avisa. */
async function updateEvent(accountId, remoteId, input, { editedAt = Date.now() } = {}) {
  if (!isPremium()) return { ok: false, error: 'La sincronización de calendarios es parte de Michi Premium.' };
  const account = findAccount(accountId);
  const known = account?.events.get(remoteId);
  if (!account || !known) return { ok: false, error: 'Ese evento ya no está en el calendario.' };
  const { draft, error } = core.validateDraft(input);
  if (error) return { ok: false, error };
  try {
    const body = toRemote(account, draft, { patch: true });
    let result = await api(account, eventUrl(account, remoteId), {
      method: 'PATCH',
      body,
      headers: known.etag ? { 'If-Match': known.etag } : {},
    });
    let conflict = false;
    if (result.status === 412) {
      const remote = await api(account, eventUrl(account, remoteId));
      if (remote.status === 404 || remote.status === 410) {
        account.events.delete(remoteId);
        save();
        emit();
        return { ok: false, error: 'El evento se borró en el calendario.' };
      }
      const current = remote.ok ? fromRemote(account, remote.json) : null;
      if (current && core.resolveConflict({ remoteChangedAt: current.changedAt, localEditedAt: editedAt }) === 'remote') {
        remember(account, remote.json);
        notifyConflict(account, current.title, false);
        return { ok: false, conflict: 'remote', error: 'El evento cambió en el calendario después de tu edición; se dejó esa versión.' };
      }
      conflict = true;
      result = await api(account, eventUrl(account, remoteId), { method: 'PATCH', body });
    }
    if (!result.ok) throw apiError(result, 'No se pudo guardar el evento.');
    const event = remember(account, result.json);
    if (conflict) notifyConflict(account, draft.title, true);
    return { ok: true, event, conflict: conflict ? 'local' : '' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function notifyConflict(account, title, localWon) {
  try {
    require('./notices').addNotice({
      key: `calendar-conflict:${account.id}`,
      kind: 'calendar',
      tone: 'warning',
      title: 'Evento cambiado en dos sitios',
      text: localWon
        ? `«${title}» también cambió en ${core.PROVIDERS[account.provider].label}. Se guardó tu edición de la Agenda, que es la más reciente.`
        : `«${title}» cambió en ${core.PROVIDERS[account.provider].label} después de tu edición. Se dejó esa versión.`,
    });
  } catch {}
}

async function deleteEvent(accountId, remoteId) {
  if (!isPremium()) return { ok: false, error: 'La sincronización de calendarios es parte de Michi Premium.' };
  const account = findAccount(accountId);
  if (!account || !account.events.has(remoteId)) return { ok: false, error: 'Ese evento ya no está en el calendario.' };
  try {
    const result = await api(account, eventUrl(account, remoteId), { method: 'DELETE' });
    if (!result.ok && result.status !== 404 && result.status !== 410) throw apiError(result, 'No se pudo borrar el evento.');
    account.events.delete(remoteId);
    save();
    emit();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/** Focus terminado → evento «Concentración» en el primer calendario conectado (si está activado). */
function onFocusBlock(minutes, now = new Date()) {
  if (!isPremium() || require('./state').state.settings?.focusCalendarEvents !== true) return null;
  load();
  const account = accounts[0];
  if (!account) return null;
  const start = new Date(now.getTime() - Math.max(1, Math.round(Number(minutes) || 25)) * 60000);
  const sameDay = core.localDate(start) === core.localDate(now);
  if (!sameDay) return null; // un bloque que cruza la medianoche no se anota
  return createEvent(account.id, {
    title: 'Concentración',
    date: core.localDate(start),
    time: core.localTime(start),
    endTime: core.localTime(now) > core.localTime(start) ? core.localTime(now) : '',
  });
}

// -----------------------------------------------------------------------------
// Arranque
// -----------------------------------------------------------------------------

function initCalendarAccounts() {
  load();
  clearInterval(timer);
  timer = setInterval(() => { void syncAll(); }, SYNC_EVERY_MS);
  timer.unref?.();
  setTimeout(() => { void syncAll(); }, 20000).unref?.();
}

function stopCalendarAccounts() {
  clearInterval(timer);
  timer = null;
}

// -----------------------------------------------------------------------------
// Para main/mail-reply.js: cuentas con permiso de correo y llamadas firmadas
// -----------------------------------------------------------------------------

function mailAccounts() {
  load();
  if (!isPremium()) return [];
  return accounts.filter((account) => account.mail === true).map((account) => ({ id: account.id, provider: account.provider, email: account.email }));
}

async function mailRequest(accountId, url, options = {}) {
  load();
  const account = accounts.find((item) => item.id === accountId && item.mail === true);
  if (!account || !isPremium()) throw new Error('Esa cuenta ya no tiene permiso para el correo.');
  const result = await api(account, url, options);
  if (!result.ok) throw apiError(result, 'El correo no respondió.');
  return result.json;
}

module.exports = {
  mailAccounts,
  mailRequest,
  initCalendarAccounts,
  stopCalendarAccounts,
  describe,
  onChange,
  connect,
  disconnect,
  syncAll,
  getAccountEvents,
  createEvent,
  updateEvent,
  deleteEvent,
  onFocusBlock,
};
