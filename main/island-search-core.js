// =============================================================================
//  main/island-search-core.js — Buscar apps, carpetas y archivos (lógica pura)
// -----------------------------------------------------------------------------
//  La paleta de la isla (Ctrl+K) busca también fuera de Michi:
//    • Apps del menú Inicio (lo que da Get-StartApps).
//    • Tus carpetas personales (Escritorio, Documentos, Descargas…).
//    • Archivos por nombre (main/plus/find-files.js).
//  Y las apps que fijas aparecen en el widget «Accesos» de Inicio.
//  Sin Electron: lo prueba test/ideas-tanda-b.test.js.
// =============================================================================

'use strict';

const FOLDERS = Object.freeze([
  ['desktop', 'Escritorio'], ['documents', 'Documentos'], ['downloads', 'Descargas'],
  ['pictures', 'Imágenes'], ['music', 'Música'], ['videos', 'Vídeos'],
]);
const FOLDER_IDS = new Set(FOLDERS.map(([id]) => id));
const MAX_PINNED = 8;
const APP_ID = /^[A-Za-z0-9{][A-Za-z0-9 ._\-!{}\\]{0,199}$/;
const HIDDEN_APP = /\b(?:uninstall|uninstaller|desinstalar|installer|instalador|setup|readme|documentation|documentacion|ayuda|help)\b/;

function fold(text) {
  return String(text || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

function words(query) {
  return fold(query).split(/\s+/).filter(Boolean);
}

function validAppId(appId) {
  return typeof appId === 'string' && APP_ID.test(appId) && !appId.includes('..');
}

/** Apps cuyo nombre tiene todas las palabras; primero las que empiezan igual. */
function rankApps(query, apps, limit = 5) {
  const wanted = words(query);
  if (!wanted.length || !Array.isArray(apps)) return [];
  const full = wanted.join(' ');
  const scored = [];
  for (const app of apps) {
    if (!app || typeof app.name !== 'string' || !validAppId(app.appId)) continue;
    const name = fold(app.name);
    if (HIDDEN_APP.test(name) || !wanted.every((word) => name.includes(word))) continue;
    const score = name === full ? 3 : name.startsWith(full) ? 2 : name.split(/\s+/).some((part) => part.startsWith(wanted[0])) ? 1 : 0;
    scored.push({ app, score, length: name.length });
  }
  scored.sort((a, b) => b.score - a.score || a.length - b.length || a.app.name.localeCompare(b.app.name));
  const seen = new Set();
  const out = [];
  for (const { app } of scored) {
    if (seen.has(app.appId)) continue;
    seen.add(app.appId);
    out.push({ name: app.name.slice(0, 80), appId: app.appId });
    if (out.length === limit) break;
  }
  return out;
}

/** Carpetas personales que encajan con lo que escribes («desc» → Descargas). */
function matchFolders(query) {
  const wanted = words(query);
  if (!wanted.length) return [];
  return FOLDERS
    .filter(([id, label]) => wanted.every((word) => fold(label).includes(word) || id.includes(word)))
    .map(([id, label]) => ({ id, label }));
}

/** Lo que se guarda en settings.json: como mucho 8 apps, sin repetir. */
function cleanPinned(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (!item || !validAppId(item.appId) || seen.has(item.appId)) continue;
    const name = String(item.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name) continue;
    seen.add(item.appId);
    out.push({ name, appId: item.appId });
    if (out.length === MAX_PINNED) break;
  }
  return out;
}

function pin(list, app) {
  const current = cleanPinned(list);
  if (!app || !validAppId(app.appId) || current.some((item) => item.appId === app.appId)) return current;
  return cleanPinned([...current, app]);
}

function unpin(list, appId) {
  return cleanPinned(list).filter((item) => item.appId !== appId);
}

module.exports = { FOLDERS, FOLDER_IDS, MAX_PINNED, fold, validAppId, rankApps, matchFolders, cleanPinned, pin, unpin };
