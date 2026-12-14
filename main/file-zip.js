// =============================================================================
//  main/file-zip.js — «Comprimir en ZIP» en la bandeja de archivos
// -----------------------------------------------------------------------------
//  Junta los archivos elegidos de la bandeja en un .zip (main/zip-core.js) y
//  te pregunta dónde guardarlo. Solo archivos (no carpetas), hasta 200 MB en
//  total, y nunca sobrescribe uno de los archivos que estás comprimiendo.
// =============================================================================

'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { buildZip } = require('./zip-core');

const MAX_TOTAL = 200 * 1024 * 1024;

let deps = null;
function d() {
  if (deps) return deps;
  const { dialog } = require('electron');
  const { state } = require('./state');
  deps = {
    state,
    showSaveDialog: (win, options) => dialog.showSaveDialog(win, options),
  };
  return deps;
}

function configureForTests(next) {
  deps = next;
}

function samePath(a, b) {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/** files: lo que devuelve tray.getFiles (solo archivos que existen). */
async function saveZip(files) {
  if (!Array.isArray(files) || !files.length) return { ok: false, error: 'missing' };
  const { state } = d();
  const win = state.win;
  if (!win || win.isDestroyed?.() || state.dialogOpen) return { ok: false, error: 'busy' };

  const entries = [];
  let total = 0;
  try {
    for (const file of files) {
      const stat = await fs.stat(file.path);
      if (!stat.isFile()) return { ok: false, error: 'missing' };
      total += stat.size;
      if (total > MAX_TOTAL) return { ok: false, error: 'zip-size' };
      entries.push({ name: path.basename(file.path), data: await fs.readFile(file.path), mtime: stat.mtime });
    }
  } catch {
    return { ok: false, error: 'read' };
  }

  let temporary;
  state.dialogOpen = true;
  try {
    const first = files[0];
    const stem = files.length === 1 ? path.basename(first.name || first.path, path.extname(first.name || first.path)) : 'Archivos';
    const { canceled, filePath } = await d().showSaveDialog(win, {
      title: 'Guardar ZIP',
      defaultPath: path.join(path.dirname(first.path), `${stem}.zip`),
      buttonLabel: 'Guardar',
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    if (path.extname(filePath).toLowerCase() !== '.zip') return { ok: false, error: 'extension' };
    if (files.some((file) => samePath(file.path, filePath))) return { ok: false, error: 'original' };
    const zip = buildZip(entries);
    temporary = path.join(path.dirname(filePath), `.notch-${randomUUID()}.tmp`);
    await fs.writeFile(temporary, zip, { flag: 'wx' });
    await fs.rename(temporary, filePath);
    temporary = null;
    return { ok: true, name: path.basename(filePath), count: entries.length };
  } catch {
    return { ok: false, error: 'write' };
  } finally {
    if (temporary) await fs.unlink(temporary).catch(() => {});
    state.dialogOpen = false;
    if (!win.isDestroyed?.() && state.isExpanded) win.focus?.();
  }
}

module.exports = { saveZip, configureForTests, MAX_TOTAL };
