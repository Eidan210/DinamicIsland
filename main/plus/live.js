// =============================================================================
//  main/plus/live.js — Actividades en vivo (Premium)
// -----------------------------------------------------------------------------
//  1. Descargas: vigila la carpeta Descargas (fs.watch, sin sondeos mientras no
//     hay nada). Mientras un archivo a medias crece, cuenta lo bajado y la
//     velocidad cada segundo; al terminar, avisa en la isla.
//  2. Tus tareas: «michi-actividad npm run build» (en %APPDATA%\Notch) avisa al
//     empezar y al terminar, con POST /activity al servidor local de Notch
//     (127.0.0.1 y con el token, como los hooks de Claude Code).
//  La página recibe la lista en plus:live y la pinta en el widget Actividades.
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
    setInterval, clearInterval, setTimeout,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

const items = new Map(); // id → vista (lo que ve la página)
const downloads = new Map(); // archivo a medias → { id, size, at, speed, title }
let watcher = null;
let ticker = null;
let dir = '';

function enabled() {
  return d().premium() && d().settings().liveActivities !== false;
}

function broadcast() {
  d().sendToRenderer('plus:live', [...items.values()]);
}

function finish(view, file = '') {
  items.set(view.id, view);
  const notice = core.finishNotice(view);
  // Descarga lista: «Abrir» (si no es un programa) y «Mostrar» en el Explorador.
  const actions = notice && file && view.state === 'done' && d().registerAction
    ? [d().registerAction({ type: 'open-file', label: 'Abrir', file }), d().registerAction({ type: 'show-file', label: 'Mostrar', file })].filter(Boolean)
    : [];
  if (notice) d().addNotice({ key: `live:${view.id}`, kind: 'live', alert: true, ...notice, ...(actions.length ? { actions } : {}) });
  const t = d().setTimeout(() => { if (items.get(view.id) === view) { items.delete(view.id); broadcast(); } }, 10000);
  t?.unref?.();
}

function scanDownloads() {
  if (!dir) return;
  const now = d().now();
  const present = new Set(d().list(dir).filter(core.isPartial));
  for (const name of present) {
    const size = d().size(d().join(dir, name));
    if (size == null) continue;
    const entry = downloads.get(name);
    if (!entry) {
      const id = `download:${name}`;
      downloads.set(name, { id, name, size, at: now, speed: 0, title: core.finalName(name) || 'Descarga' });
      continue;
    }
    entry.speed = core.nextSpeed(entry.speed, entry.size, size, now - entry.at);
    entry.size = size;
    entry.at = now;
  }
  for (const [name, entry] of downloads) {
    if (present.has(name)) {
      items.set(entry.id, core.downloadView({ ...entry, state: 'running' }));
      continue;
    }
    downloads.delete(name);
    // Chrome renombra «Unconfirmed 123.crdownload» a «informe.pdf.crdownload»: no es un final.
    const finalPath = entry.title !== 'Descarga' ? d().join(dir, entry.title) : '';
    items.delete(entry.id);
    if (finalPath && d().exists(finalPath)) finish(core.downloadView({ ...entry, size: d().size(finalPath) ?? entry.size, state: 'done' }), finalPath);
  }
  if (downloads.size && !ticker) {
    ticker = d().setInterval(scanDownloads, 1000);
    ticker.unref?.();
  } else if (!downloads.size && ticker) {
    d().clearInterval(ticker);
    ticker = null;
  }
  broadcast();
}

/** POST /activity (servidor local). */
function report(body) {
  if (!enabled()) return { ok: false, error: 'premium' };
  const view = core.cleanReport(body);
  if (!view) return { ok: false, error: 'invalid' };
  const known = items.has(view.id);
  // Cuándo empezó: para el cronómetro de la isla y el «Terminó · 2 min 05 s».
  const startedAt = known && Number.isFinite(items.get(view.id).startedAt) ? items.get(view.id).startedAt : d().now();
  view.startedAt = startedAt;
  if (view.state !== 'running') view.elapsedMs = Math.max(0, d().now() - startedAt);
  if (view.state === 'running') {
    items.set(view.id, view);
    if (!known) d().addNotice({ key: `live:${view.id}`, kind: 'live', tone: 'info', alert: true, title: 'En marcha', text: view.title });
  } else {
    finish(view);
  }
  broadcast();
  return { ok: true };
}

function list() {
  return [...items.values()];
}

function startLive() {
  if (watcher || !enabled()) return;
  try {
    dir = d().downloadsDir();
    watcher = d().watch(dir, () => scanDownloads());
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
  ticker = null;
}

function configureForTests(next) {
  stopLive();
  deps = next;
  items.clear();
  downloads.clear();
  dir = '';
}

module.exports = { startLive, stopLive, report, list, configureForTests, _internal: { scanDownloads } };
