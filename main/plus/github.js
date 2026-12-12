// =============================================================================
//  main/plus/github.js — Panel de GitHub (Premium)
// -----------------------------------------------------------------------------
//  Con un token personal de GitHub (lo creas tú en GitHub › Settings ›
//  Developer settings; basta con permisos de solo lectura), cada 5 minutos lee:
//    • los PR donde te piden revisión,
//    • tus PR abiertos y si sus pruebas pasan,
//    • cuántas notificaciones sin leer tienes.
//  El token se guarda cifrado con safeStorage de Windows en plus-github.json.
//  Si Windows no puede cifrar, solo vive mientras Michi está abierto.
// =============================================================================

'use strict';

const core = require('./github-core');

const API = 'https://api.github.com';
const EVERY_MS = 5 * 60 * 1000;

let deps = null;
function defaultDeps() {
  const fs = require('node:fs');
  const path = require('node:path');
  const electron = require('electron');
  const { state } = require('../state');
  const file = () => path.join(electron.app.getPath('userData'), 'plus-github.json');
  return {
    now: () => Date.now(),
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(12000) }),
    canEncrypt: () => Boolean(electron.safeStorage?.isEncryptionAvailable?.()),
    readToken: () => {
      try {
        const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
        return electron.safeStorage.decryptString(Buffer.from(raw.enc, 'base64'));
      } catch { return ''; }
    },
    writeToken: (token) => {
      try {
        if (!token) { fs.rmSync(file(), { force: true }); return true; }
        if (!electron.safeStorage?.isEncryptionAvailable?.()) return false;
        fs.writeFileSync(file(), JSON.stringify({ v: 1, enc: electron.safeStorage.encryptString(token).toString('base64') }));
        return true;
      } catch { return false; }
    },
    openExternal: (url) => electron.shell.openExternal(url),
    addNotice: require('../notices').addNotice,
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
    setInterval, clearInterval,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let token = null; // null = sin leer del disco todavía
let snapshot = { phase: 'off', user: null, reviews: [], mine: [], unread: 0, checkedAt: 0, error: '' };
let last = null;
let timer = null;
let running = null;

function getToken() {
  if (token === null) token = d().readToken() || '';
  return token;
}

async function api(pathname) {
  const response = await d().fetch(`${API}${pathname}`, {
    headers: {
      Authorization: `Bearer ${getToken()}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Michi-Notch',
    },
  });
  if (response.status === 401) throw Object.assign(new Error('GitHub no aceptó el token. Crea uno nuevo y pégalo en la Casa.'), { auth: true });
  if (response.status === 403 || response.status === 429) throw new Error('GitHub pidió esperar un poco. Lo intento en unos minutos.');
  if (!response.ok) throw new Error(`GitHub respondió ${response.status}.`);
  return response.json();
}

function publish() {
  d().send('plus:github', describe());
}

function describe() {
  return { premium: d().premium(), hasToken: Boolean(getToken()), canEncrypt: d().canEncrypt(), ...snapshot };
}

async function readAll() {
  const user = core.cleanUser(await api('/user'));
  if (!user) throw new Error('GitHub no devolvió tu usuario.');
  const q = (text) => encodeURIComponent(`${text} is:pr is:open archived:false`);
  const [reviewsBody, mineBody, notes] = await Promise.all([
    api(`/search/issues?per_page=10&sort=updated&q=${q(`review-requested:${user.login}`)}`),
    api(`/search/issues?per_page=6&sort=updated&q=${q(`author:${user.login}`)}`),
    api('/notifications?per_page=50').catch(() => null),
  ]);
  const reviews = core.cleanPulls(reviewsBody, 10);
  const mine = core.cleanPulls(mineBody, 6);
  await Promise.all(mine.map(async (pull) => {
    try {
      const detail = await api(`/repos/${pull.repo}/pulls/${pull.number}`);
      const sha = /^[0-9a-f]{40}$/.test(detail?.head?.sha || '') ? detail.head.sha : '';
      pull.checks = sha ? core.summarizeChecks(await api(`/repos/${pull.repo}/commits/${sha}/check-runs?per_page=50`)) : 'none';
    } catch { pull.checks = 'none'; }
  }));
  return { user, reviews, mine, unread: Array.isArray(notes) ? notes.length : null };
}

/** Lee GitHub ahora. Avisa de lo nuevo si `alerts` está activado. */
function refresh() {
  if (running) return running;
  running = (async () => {
    if (!d().premium() || !getToken()) {
      snapshot = { ...snapshot, phase: 'off', error: '' };
      publish();
      return describe();
    }
    snapshot = { ...snapshot, phase: 'loading', error: '' };
    publish();
    try {
      const next = await readAll();
      const events = core.diff(last, next);
      last = next;
      snapshot = { phase: 'ready', ...next, checkedAt: d().now(), error: '' };
      if (d().settings().githubAlerts !== false) {
        for (const event of events) {
          const { title, text, tone } = core.eventMessage(event);
          d().addNotice({ key: `github:${event.type}:${event.pull.id}`, kind: 'github', variant: 'notch-drop', tone, title, text, alert: true });
        }
      }
    } catch (err) {
      snapshot = { ...snapshot, phase: 'error', error: err.message || 'No se pudo leer GitHub.' };
    }
    publish();
    return describe();
  })().finally(() => { running = null; });
  return running;
}

function startGithub() {
  if (timer) return;
  timer = d().setInterval(() => { void refresh(); }, EVERY_MS);
  timer.unref?.();
  if (getToken()) void refresh();
}

function stopGithub() {
  if (timer) d().clearInterval(timer);
  timer = null;
}

/** Guardar (o quitar, con '') el token desde la Casa. */
async function setToken(value) {
  const next = typeof value === 'string' ? value.trim() : '';
  if (next && !core.looksLikeToken(next)) return { ok: false, error: 'Eso no parece un token de GitHub. Empieza por ghp_ o github_pat_.' };
  if (next && !d().premium()) return { ok: false, error: 'El panel de GitHub es parte de Michi Premium.' };
  const previous = token;
  token = next;
  if (next) {
    try { await api('/user'); } catch (err) { token = previous; return { ok: false, error: err.message }; }
  }
  const stored = d().writeToken(next);
  last = null;
  snapshot = { phase: 'off', user: null, reviews: [], mine: [], unread: 0, checkedAt: 0, error: '' };
  if (next) await refresh(); else publish();
  return { ok: true, stored: next ? stored : true, ...describe() };
}

/** Abre un enlace del panel, solo si es de github.com. */
function open(url) {
  const safe = core.githubUrl(url);
  if (!safe) return false;
  void d().openExternal(safe);
  return true;
}

function configureForTests(next) {
  stopGithub();
  deps = next;
  token = null;
  last = null;
  running = null;
  snapshot = { phase: 'off', user: null, reviews: [], mine: [], unread: 0, checkedAt: 0, error: '' };
}

module.exports = { startGithub, stopGithub, refresh, describe, setToken, open, configureForTests };
