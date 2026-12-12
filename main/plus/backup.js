// =============================================================================
//  main/plus/backup.js — Copia de seguridad de ajustes (Premium)
// -----------------------------------------------------------------------------
//  Casa › Premium › Copia de seguridad:
//    • Exportar: eliges dónde guardar un .json con tus ajustes, tareas,
//      horario, nota, enlaces y nivel del Michi.
//    • Importar: eliges el archivo, la Casa te enseña qué trae y de cuándo es,
//      y solo al pulsar «Restaurar» se cambia algo. Antes de cambiar cada parte
//      se guarda una copia de lo de este PC en %APPDATA%\notch\sync-copias.
//  Leer y escribir cada parte lo hace sync.js (las mismas reglas que la
//  sincronización entre PCs). Nada sale de tu PC.
// =============================================================================

'use strict';

const core = require('./backup-core');
const syncCore = require('./sync-core');

let deps = null;
function defaultDeps() {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { app, dialog, BrowserWindow } = require('electron');
  const sync = require('./sync');
  const win = () => BrowserWindow.getFocusedWindow() || undefined;
  return {
    now: () => Date.now(),
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    device: () => os.hostname(),
    version: () => app.getVersion(),
    read: (section) => sync.readLocal(section),
    write: (section, data) => sync.writeLocal(section, data),
    pickSave: async (name) => {
      const result = await dialog.showSaveDialog(win(), {
        title: 'Guardar copia de seguridad de Michi',
        defaultPath: path.join(app.getPath('documents'), name),
        filters: [{ name: 'Copia de Michi', extensions: ['json'] }],
      });
      return result.canceled ? '' : (result.filePath || '');
    },
    pickOpen: async () => {
      const result = await dialog.showOpenDialog(win(), {
        title: 'Elige una copia de seguridad de Michi',
        properties: ['openFile'],
        filters: [{ name: 'Copia de Michi', extensions: ['json'] }],
      });
      return result.canceled ? '' : (result.filePaths[0] || '');
    },
    writeFile: (file, body) => {
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, body, 'utf8');
      fs.renameSync(temp, file);
    },
    readFile: (file) => {
      if (fs.statSync(file).size > core.MAX_BYTES) return null;
      return fs.readFileSync(file, 'utf8');
    },
    basename: (p) => path.basename(p),
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let pending = null; // copia leída que espera «Restaurar»

async function exportBackup() {
  if (!d().premium()) return { ok: false, error: 'La copia de seguridad es parte de Michi Premium.' };
  const file = await d().pickSave(core.fileName(d().now()));
  if (!file) return { ok: false, cancelled: true };
  const parts = {};
  for (const key of syncCore.SECTION_KEYS) {
    try { parts[key] = await d().read(key); } catch { }
  }
  const backup = core.makeBackup(parts, { device: d().device(), version: d().version(), now: d().now() });
  try {
    d().writeFile(file, `${JSON.stringify(backup, null, 2)}\n`);
  } catch (error) {
    return { ok: false, error: `No se pudo guardar: ${error.message}` };
  }
  return { ok: true, file: d().basename(file), sections: Object.keys(backup.sections).map(syncCore.labelOf) };
}

/** Abre una copia y la deja lista; no cambia nada todavía. */
async function openBackup() {
  if (!d().premium()) return { ok: false, error: 'La copia de seguridad es parte de Michi Premium.' };
  const file = await d().pickOpen();
  if (!file) return { ok: false, cancelled: true };
  let text = null;
  try { text = d().readFile(file); } catch { }
  const result = core.readBackup(text);
  if (!result.ok) { pending = null; return result; }
  pending = result.backup;
  return { ok: true, file: d().basename(file), ...core.summary(pending) };
}

/** Restaura las partes elegidas de la copia abierta. */
async function restoreBackup(keys) {
  if (!pending) return { ok: false, error: 'Primero abre una copia.' };
  const wanted = syncCore.SECTION_KEYS.filter((key) => (Array.isArray(keys) ? keys.includes(key) : true) && pending.sections[key] !== undefined);
  if (!wanted.length) return { ok: false, error: 'Elige al menos una parte para restaurar.' };
  const restored = [];
  const failed = [];
  for (const key of wanted) {
    try {
      await d().write(key, pending.sections[key]);
      restored.push(syncCore.labelOf(key));
    } catch { failed.push(syncCore.labelOf(key)); }
  }
  pending = null;
  return { ok: failed.length === 0, restored, failed };
}

function cancelRestore() {
  pending = null;
  return { ok: true };
}

function configureForTests(next) {
  deps = next;
  pending = null;
}

module.exports = { exportBackup, openBackup, restoreBackup, cancelRestore, configureForTests };
