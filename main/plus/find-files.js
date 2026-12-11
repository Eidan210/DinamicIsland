// =============================================================================
//  main/plus/find-files.js — Buscar archivos por nombre (agente Michi, Premium)
// -----------------------------------------------------------------------------
//  Recorre solo tus carpetas personales (Escritorio, Documentos, Descargas,
//  Imágenes, Música y Videos), con un límite de tiempo y de archivos, y nunca
//  lee el contenido: solo compara los nombres. Michi enseña el archivo en el
//  Explorador; no lo abre ni lo ejecuta.
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const FOLDERS = Object.freeze([['desktop', 'Escritorio'], ['documents', 'Documentos'], ['downloads', 'Descargas'],
  ['pictures', 'Imágenes'], ['music', 'Música'], ['videos', 'Videos']]);
const SKIP = new Set(['node_modules', '.git', '$recycle.bin', 'appdata', '.cache', '__pycache__']);
const STOP_WORDS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'mi', 'mis', 'y', 'en', 'con', 'que', 'se', 'llama']);

function fold(text) {
  return String(text || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/** Palabras que deben aparecer en el nombre (sin «de», «la»…). */
function queryWords(query) {
  const words = fold(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const useful = words.filter(word => !STOP_WORDS.has(word));
  return useful.length ? useful : words;
}

/**
 * Busca archivos cuyo nombre tenga todas las palabras. roots: [{ dir, label }].
 * Devuelve { results: [{ path, name, folder, modified }], complete }.
 */
async function findFiles(query, { roots, limit = 5, maxEntries = 40_000, maxDepth = 6, timeMs = 2500, now = Date.now } = {}) {
  const words = queryWords(query);
  if (!words.length) return { results: [], complete: true };
  const started = now();
  const found = [];
  let seen = 0;
  let complete = true;
  const queue = roots.filter(root => root?.dir).map(root => ({ dir: root.dir, label: root.label, depth: 0 }));
  while (queue.length) {
    if (seen >= maxEntries || now() - started > timeMs) { complete = false; break; }
    const { dir, label, depth } = queue.shift();
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      seen++;
      const name = entry.name;
      if (name.startsWith('.') || name.startsWith('~$')) continue;
      const full = path.join(dir, name);
      if (entry.isDirectory()) {
        if (depth < maxDepth && !SKIP.has(name.toLowerCase())) queue.push({ dir: full, label, depth: depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      const plain = fold(name);
      if (!words.every(word => plain.includes(word))) continue;
      let modified = 0;
      try { modified = (await fs.promises.stat(full)).mtimeMs; } catch { continue; }
      found.push({ path: full, name, folder: label, modified });
    }
  }
  found.sort((a, b) => b.modified - a.modified);
  return { results: found.slice(0, limit), complete };
}

/** Carpetas personales de Windows (desde Electron). */
function userRoots(app) {
  const roots = [];
  for (const [key, label] of FOLDERS) {
    try { roots.push({ dir: app.getPath(key), label }); } catch { /* esa carpeta no existe en este equipo */ }
  }
  return roots.filter((root, index) => roots.findIndex(other => other.dir === root.dir) === index);
}

/** Respuesta corta para la isla. */
function describeResults(query, { results, complete }) {
  if (!results.length) return complete ? `No encontré archivos con «${query}» en tus carpetas.` : `No encontré «${query}» en lo que alcancé a revisar.`;
  const [first, ...rest] = results;
  const others = rest.length ? ` También: ${rest.slice(0, 2).map(item => item.name).join(', ')}${rest.length > 2 ? '…' : ''}.` : '';
  return `Encontré ${first.name} en ${first.folder}. Te lo enseño en el Explorador.${others}`;
}

module.exports = { FOLDERS, queryWords, findFiles, userRoots, describeResults };
