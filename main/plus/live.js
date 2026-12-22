// =============================================================================
//  main/plus/live.js — Actividades en vivo (Premium)
// -----------------------------------------------------------------------------
//  1. Descargas: vigila la carpeta Descargas (fs.watch, sin sondeos mientras no
//     hay nada). Mientras un archivo a medias crece, cuenta lo bajado y la
//     velocidad cada segundo; al terminar, avisa en la isla.
//  2. Tus tareas: «michi-actividad npm run build» (en %APPDATA%\Notch) avisa al
//     empezar y al terminar, con POST /activity al servidor local de Notch
//     (127.0.0.1 y con el token, como los hooks de Claude Code).
//  La página recibe la lista en plus:live: la isla dibuja el avance
//  (renderer/modules/plus-live.js y plus-terminal.js) y el panel la enseña entera.
//  La ✕ de la isla cancela un comando de verdad; una descarga solo la puede
//  cancelar su navegador, así que esa se quita de la isla y sigue bajando.
// =============================================================================

'use strict';

const core = require('./live-core');

let deps = null;
function defaultDeps() {
  const { app } = require('electron');
  const fs = require('node:fs');
  const path = require('node:path');
  const { state } = require('../state');
  return {
    now: () => Date.now(),
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    downloadsDir: () => app.getPath('downloads'),
    watch: (dir, listener) => fs.watch(dir, { persistent: false }, listener),
    list: dir => { try { return fs.readdirSync(dir); } catch { return []; } },
    size: file => { try { return fs.statSync(file).size; } catch { return null; } },
    exists: file => fs.existsSync(file),
    join: path.join,
    sendToRenderer: require('../bridge').sendToRenderer,
    addNotice: require('../notices').addNotice,
    registerAction: action => require('../notice-actions').registerAction(action),
    // El ayudante de Windows: de qué ventana salió un comando y cómo cancelarlo
    taskInfo: pid => require('./live-tasks').info(pid),
    stopTask: source => require('./live-tasks').stop(source),
    alive: pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } },
    setInterval, clearInterval, setTimeout,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

const ALIVE_MS = 5000; // cada cuánto se mira si un comando sigue abierto

const items = new Map(); // id → vista (lo que ve la página)
const downloads = new Map(); // archivo a medias → { id, size, at, speed, title, startedAt, movedAt, before }
const sources = new Map(); // id del comando → { pid, started, hwnd, window } (no sale de aquí)
const tracks = new Map(); // id del comando → desde cuándo y desde qué porcentaje se mide lo que falta
const cancelled = new Set(); // los que cancelaste: su proceso puede alcanzar a mandar una línea más
let watching = false; // ya se miró la carpeta una vez: lo que aparezca desde ahora es nuevo
let watcher = null;
let ticker = null;
let aliveTimer = null;
let soon = null;
let dir = '';

function enabled() {
  return d().premium() && d().settings().liveActivities !== false;
}

function broadcast() {
  d().sendToRenderer('plus:live', [...items.values()]);
}

function finish(view, file = '') {
  items.set(view.id, view);
  // Primero la lista: el aviso de la isla toma de aquí el nombre, el comando y lo que tardó.
  broadcast();
  const notice = core.finishNotice(view);
  const register = action => d().registerAction?.(action) || null;
  const source = sources.get(view.id);
  sources.delete(view.id);
  tracks.delete(view.id);
  // Descarga lista: «Abrir» (si no es un programa) y «Mostrar» en el Explorador.
  // Un comando: «Ver» trae su terminal al frente, con toda su salida.
  const actions = !notice ? []
    : file && view.state === 'done' ? [register({ type: 'open-file', label: 'Abrir', file }), register({ type: 'show-file', label: 'Mostrar', file })].filter(Boolean)
      : source?.hwnd ? [register({ type: 'show-window', label: 'Ver', window: { hwnd: source.hwnd, pid: source.window } })].filter(Boolean)
        : [];
  if (notice) d().addNotice({ key: `live:${view.id}`, kind: 'live', alert: true, ...notice, ...(actions.length ? { actions } : {}) });
  const t = d().setTimeout(() => { if (items.get(view.id) === view) { items.delete(view.id); broadcast(); } }, 10000);
  t?.unref?.();
}

/** El archivo que dejó una descarga sin nombre: uno que no estaba al empezar y pesa lo que llevaba. */
function nameless(entry, names) {
  if (!entry.before) return null;
  const taken = new Set([...items.values()].map(item => item.title));
  const fresh = names.filter(name => !core.isPartial(name) && !entry.before.has(name) && !taken.has(name)).slice(0, 40);
  return core.finishedFile(entry.size, fresh.map(name => ({ name, size: d().size(d().join(dir, name)) })));
}

function scanDownloads() {
  if (!dir) return;
  const now = d().now();
  const names = d().list(dir);
  const present = new Set(names.filter(core.isPartial));
  for (const name of present) {
    const size = d().size(d().join(dir, name));
    if (size == null) continue;
    const entry = downloads.get(name);
    if (!entry) {
      const id = `download:${name}`;
      const title = core.finalName(name) || 'Descarga';
      // Lo que ya estaba al arrancar puede ser una sobra: cuenta como descarga cuando crezca.
      downloads.set(name, { id, name, size, at: now, speed: 0, title, startedAt: now, movedAt: watching ? now : undefined, before: title === 'Descarga' ? new Set(names) : null });
      continue;
    }
    if (size !== entry.size) entry.movedAt = now;
    entry.speed = core.nextSpeed(entry.speed, entry.size, size, now - entry.at);
    entry.size = size;
    entry.at = now;
  }
  for (const [name, entry] of downloads) {
    if (present.has(name)) {
      if (core.isDownloading(entry, now)) items.set(entry.id, core.downloadView({ ...entry, state: 'running' }));
      else items.delete(entry.id);
      continue;
    }
    downloads.delete(name);
    items.delete(entry.id);
    // Chrome renombra «Unconfirmed 123.crdownload» a «informe.pdf.crdownload»: no es un final (sigue
    // con su nombre nuevo). A un programa le pone el nombre solo al acabar: se busca el archivo nuevo.
    const renamed = entry.title === 'Descarga' ? [...present].find(other => core.finalName(other) && downloads.get(other)?.startedAt === now) : null;
    if (renamed) { Object.assign(downloads.get(renamed), { startedAt: entry.startedAt, movedAt: entry.movedAt, hidden: entry.hidden, speed: entry.speed }); continue; }
    const title = entry.title === 'Descarga' ? nameless(entry, names)?.name
      : [entry.title, core.plainName(name)].find(candidate => d().exists(d().join(dir, candidate)));
    if (!title) continue;
    const finalPath = d().join(dir, title);
    const size = d().size(finalPath);
    // Al cancelar, Firefox deja un instante el archivo final vacío: eso no es una descarga lista
    if (size != null && size < entry.size) continue;
    finish(core.downloadView({ ...entry, title, size: size ?? entry.size, hidden: false, state: 'done' }), finalPath);
  }
  watching = true;
  const busy = [...downloads.values()].some(entry => core.isDownloading(entry, now));
  if (busy && !ticker) {
    ticker = d().setInterval(scanDownloads, 1000);
    ticker.unref?.();
  } else if (!busy && ticker) {
    d().clearInterval(ticker);
    ticker = null;
  }
  broadcast();
}

/**
 * Cambió algo en Descargas. Un navegador escribe muchas veces por segundo: mientras baja basta con
 * la mirada de cada segundo, y lo demás se junta en una sola.
 */
function onFolderChange(event) {
  if (soon || (event === 'change' && ticker)) return;
  soon = d().setTimeout(() => { soon = null; scanDownloads(); }, 120);
  soon?.unref?.();
}

/** POST /activity (servidor local). */
function report(body) {
  if (!enabled()) return { ok: false, error: 'premium' };
  const view = core.cleanReport(body);
  if (!view) return { ok: false, error: 'invalid' };
  const now = d().now();
  const before = items.get(view.id);
  // Ya se canceló desde la isla: la última línea que mandó su terminal no lo resucita.
  if (cancelled.has(view.id)) return { ok: true };
  // Cuándo empezó: para el cronómetro de la isla y el «Terminó · 2 min 05 s».
  const startedAt = Number.isFinite(before?.startedAt) ? before.startedAt : now;
  view.startedAt = startedAt;
  if (!view.command && before?.command) view.command = before.command;
  if (before?.hidden) view.hidden = true;
  if (view.state !== 'running') view.elapsedMs = Math.max(0, now - startedAt);
  if (view.state === 'running') {
    const track = core.trackProgress(tracks.get(view.id), view.progress, now);
    if (track) tracks.set(view.id, track);
    const left = core.remainingText(core.remainingMs(track, now));
    if (left) view.left = left;
    items.set(view.id, view);
    broadcast();
    if (!before) {
      follow(view.id, body);
      d().addNotice({ key: `live:${view.id}`, kind: 'live', tone: 'info', alert: true, title: 'En marcha', text: view.title });
    }
  } else {
    finish(view);
  }
  return { ok: true };
}

/** Apunta de qué proceso y de qué ventana viene un comando, y vigila que siga abierto. */
function follow(id, body) {
  const source = core.cleanSource(body);
  if (!source) return;
  sources.set(id, source);
  source.ready = Promise.resolve(d().taskInfo?.(source.pid)).then(info => { if (info) Object.assign(source, info); }).catch(() => {});
  if (aliveTimer || !d().setInterval || !d().alive) return;
  aliveTimer = d().setInterval(checkAlive, ALIVE_MS);
  aliveTimer?.unref?.();
}

/** Si cierras la terminal a medias, nadie avisa de que acabó: la actividad se quita sola. */
function checkAlive() {
  let gone = false;
  let left = 0;
  for (const [id, source] of sources) {
    if (items.get(id)?.state !== 'running') { sources.delete(id); continue; }
    if (d().alive(source.pid)) { left += 1; continue; }
    forget(id);
    gone = true;
  }
  if (!left && aliveTimer) { d().clearInterval?.(aliveTimer); aliveTimer = null; }
  if (gone) broadcast();
}

function forget(id) {
  items.delete(id);
  sources.delete(id);
  tracks.delete(id);
}

function hide(view, hidden = true) {
  const entry = [...downloads.values()].find(item => item.id === view.id);
  if (entry) entry.hidden = hidden;
  const next = { ...items.get(view.id) };
  if (hidden) next.hidden = true; else delete next.hidden;
  items.set(view.id, next);
  broadcast();
}

/**
 * La ✕ de la isla. Un comando de «michi-actividad» se cancela de verdad, con todo lo que abrió.
 * Una descarga (o un script que no dice su proceso) solo se quita de la isla.
 */
async function cancel(id) {
  const view = items.get(String(id || ''));
  if (!enabled() || !view || view.state !== 'running') return { ok: false };
  hide(view); // la isla se cierra ya; el resto se arregla por detrás
  const source = sources.get(view.id);
  await source?.ready;
  if (view.kind !== 'task' || !source?.started || !d().stopTask) return { ok: true, stopped: false };
  cancelled.add(view.id);
  let stopped = false;
  try { stopped = (await d().stopTask(source)) === true; } catch { stopped = false; }
  if (stopped) {
    forget(view.id);
    d().addNotice({ key: `live:${view.id}`, kind: 'live', tone: 'info', title: 'Cancelado', text: `${view.title} · ${core.formatDuration(d().now() - view.startedAt)}` });
    broadcast();
    return { ok: true, stopped: true };
  }
  cancelled.delete(view.id);
  if (items.get(view.id)?.state === 'running') hide(view, false);
  d().addNotice({ key: `live:${view.id}`, kind: 'live', tone: 'warning', alert: true, title: 'No se pudo cancelar', text: `${view.title} · páralo en su terminal` });
  return { ok: false, stopped: false };
}

function list() {
  return [...items.values()];
}

function startLive() {
  if (watcher || !enabled()) return;
  try {
    dir = d().downloadsDir();
    watcher = d().watch(dir, event => onFolderChange(event));
    watcher?.on?.('error', () => {});
    scanDownloads();
  } catch {
    watcher = null;
  }
}

function stopLive() {
  try { watcher?.close?.(); } catch {}
  watcher = null;
  if (ticker) d().clearInterval(ticker);
  if (aliveTimer) d().clearInterval?.(aliveTimer);
  ticker = aliveTimer = soon = null;
  watching = false;
}

function configureForTests(next) {
  stopLive();
  deps = next;
  items.clear();
  downloads.clear();
  sources.clear();
  tracks.clear();
  cancelled.clear();
  dir = '';
}

module.exports = { startLive, stopLive, report, cancel, list, configureForTests, _internal: { scanDownloads, checkAlive, onFolderChange } };
