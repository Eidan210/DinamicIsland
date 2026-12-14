// =============================================================================
//  main/island-search.js — Apps, carpetas y archivos desde la isla (Premium)
// -----------------------------------------------------------------------------
//  La paleta (Ctrl+K) pide resultados aquí. A la página solo llegan nombres:
//    • una app viaja con su AppID del menú Inicio, y al abrirla se comprueba
//      que ese AppID sigue en el menú Inicio (no se abre cualquier cosa);
//    • una carpeta viaja con su nombre corto (downloads, documents…);
//    • un archivo viaja con fichas (main/notice-actions-core.js): «Abrir»
//      solo si no se ejecuta y «Mostrar» en el Explorador. La ruta no sale.
//  Las apps fijadas se guardan en settings.json (pinnedApps) y se ven en el
//  widget «Carpetas y apps» de Inicio. Buscar y fijar son de Premium; abrir
//  una carpeta personal o una app ya fijada, no.
// =============================================================================

'use strict';

const core = require('./island-search-core');

let deps = null;

function defaultDeps() {
  const { app, shell } = require('electron');
  const { state } = require('./state');
  const finder = require('./plus/find-files');
  const hey = require('./hey-michi');
  return {
    premium: () => { try { return require('./edition').isPremiumEdition(); } catch { return false; } },
    settings: () => state.settings || {},
    saveSettings: (values) => require('./config').saveSettings(values),
    listApps: () => hey.listApps(),
    openApp: (appId) => hey.openApp(appId),
    folderPath: (id) => app.getPath(id),
    openPath: (dir) => shell.openPath(dir),
    findFiles: (query) => finder.findFiles(query, { roots: finder.userRoots(app), limit: 5, timeMs: 1500 }),
    registerAction: (action) => require('./notice-actions').registerAction(action),
  };
}

function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

function configureForTests(next) {
  deps = next;
}

function cleanQuery(query) {
  return String(query || '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** Lo que la paleta enseña para lo que escribes. */
async function search(query) {
  const text = cleanQuery(query);
  if (!d().premium()) return { ok: false, error: 'premium' };
  if (text.length < 2) return { ok: true, apps: [], folders: [], files: [] };
  const pinned = new Set(core.cleanPinned(d().settings().pinnedApps).map((item) => item.appId));
  let apps = [];
  try { apps = core.rankApps(text, await d().listApps(), 5).map((app) => ({ ...app, pinned: pinned.has(app.appId) })); } catch { apps = []; }
  const folders = core.matchFolders(text);
  let files = [];
  if (text.length >= 3) {
    try {
      const found = await d().findFiles(text);
      files = (found?.results || []).slice(0, 5).map((file) => ({
        name: String(file.name).slice(0, 120),
        folder: String(file.folder || ''),
        actions: [
          d().registerAction({ type: 'open-file', label: 'Abrir', file: file.path }),
          d().registerAction({ type: 'show-file', label: 'Mostrar', file: file.path }),
        ].filter(Boolean),
      }));
    } catch { files = []; }
  }
  return { ok: true, apps, folders, files };
}

/** Abre una app solo si su AppID está en el menú Inicio ahora mismo. */
async function openApp(appId) {
  if (!core.validAppId(appId)) return { ok: false, error: 'App no válida.' };
  let apps = [];
  try { apps = await d().listApps(); } catch { apps = []; }
  if (!apps.some((app) => app?.appId === appId)) return { ok: false, error: 'Esa app ya no está en el menú Inicio.' };
  return d().openApp(appId) ? { ok: true } : { ok: false, error: 'No se pudo abrir.' };
}

async function openFolder(id) {
  if (!core.FOLDER_IDS.has(id)) return { ok: false, error: 'Carpeta no válida.' };
  try {
    const error = await d().openPath(d().folderPath(id));
    return error ? { ok: false, error: 'No se pudo abrir la carpeta.' } : { ok: true };
  } catch {
    return { ok: false, error: 'No se pudo abrir la carpeta.' };
  }
}

function getPinned() {
  return core.cleanPinned(d().settings().pinnedApps);
}

/** Fijar o quitar una app de «Accesos». Solo apps que siguen en el menú Inicio. */
async function setPinned(appId, pinned) {
  if (!d().premium()) return { ok: false, error: 'premium' };
  if (!core.validAppId(appId)) return { ok: false, error: 'App no válida.' };
  const current = d().settings().pinnedApps;
  let next;
  if (pinned) {
    let apps = [];
    try { apps = await d().listApps(); } catch { apps = []; }
    const app = apps.find((item) => item?.appId === appId);
    if (!app) return { ok: false, error: 'Esa app ya no está en el menú Inicio.' };
    if (core.cleanPinned(current).length >= core.MAX_PINNED) return { ok: false, error: `Caben ${core.MAX_PINNED} apps en Accesos.` };
    next = core.pin(current, app);
  } else {
    next = core.unpin(current, appId);
  }
  if (d().saveSettings({ pinnedApps: next }) === false) return { ok: false, error: 'No se pudo guardar.' };
  return { ok: true, pinned: next };
}

module.exports = { search, openApp, openFolder, getPinned, setPinned, configureForTests };
