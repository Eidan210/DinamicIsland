// =============================================================================
//  main/plus/backup-core.js — Copia de seguridad de ajustes (Premium): formato
// -----------------------------------------------------------------------------
//  Un solo archivo .json con lo mismo que viaja en la sincronización entre PCs
//  (ajustes, tareas, horario, nota, enlaces y nivel del Michi), con la huella
//  de cada parte para saber si el archivo llegó entero. Lo que es de un PC
//  (pantalla, rutas, plugins, cuentas) no se guarda, igual que en sync-core.
// =============================================================================

'use strict';

const sync = require('./sync-core');

const FORMAT = 1;
const MAX_BYTES = 8 * 1024 * 1024;

function fileName(now) {
  const d = new Date(now);
  return `Michi-ajustes-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
}

/** Arma el archivo. `parts` = { settings: {...}, tasks: {...}, … } (lo que haya). */
function makeBackup(parts, { device = '', version = '', now = Date.now() } = {}) {
  const sections = {};
  for (const key of sync.SECTION_KEYS) {
    if (parts?.[key] === undefined) continue;
    const data = key === 'settings' ? sync.filterSettings(parts[key]) : parts[key];
    if (!sync.validData(key, data)) continue;
    sections[key] = { hash: sync.hash(data), data };
  }
  return {
    format: FORMAT,
    app: 'michi-backup',
    createdAt: now,
    device: String(device || '').replace(/[\u0000-\u001f]/g, '').slice(0, 40),
    version: String(version || '').slice(0, 30),
    sections,
  };
}

/**
 * Lee un archivo de copia. Devuelve { ok, backup?, error? }. Una parte con la
 * huella cambiada o una forma rara se descarta y se informa.
 */
function readBackup(text) {
  if (typeof text !== 'string' || !text) return { ok: false, error: 'El archivo está vacío.' };
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) return { ok: false, error: 'El archivo es demasiado grande para ser una copia de Michi.' };
  let raw;
  try { raw = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text); } catch { return { ok: false, error: 'El archivo no es un JSON válido.' }; }
  if (!raw || raw.app !== 'michi-backup' || raw.format !== FORMAT || typeof raw.sections !== 'object' || !raw.sections) {
    return { ok: false, error: 'Ese archivo no es una copia de ajustes de Michi.' };
  }
  const sections = {};
  const skipped = [];
  for (const key of sync.SECTION_KEYS) {
    const part = raw.sections[key];
    if (part === undefined) continue;
    const data = key === 'settings' ? sync.filterSettings(part?.data) : part?.data;
    if (!sync.validData(key, part?.data) || part.hash !== sync.hash(part.data)) { skipped.push(sync.labelOf(key)); continue; }
    sections[key] = data;
  }
  if (!Object.keys(sections).length) return { ok: false, error: 'La copia no trae nada que se pueda restaurar.' };
  return {
    ok: true,
    backup: {
      createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
      device: typeof raw.device === 'string' ? raw.device.replace(/[\u0000-\u001f]/g, '').slice(0, 40) : '',
      sections,
      skipped,
    },
  };
}

/** Lo que la Casa enseña antes de restaurar. */
function summary(backup) {
  return {
    createdAt: backup.createdAt,
    device: backup.device,
    sections: Object.keys(backup.sections).map((key) => ({ key, label: sync.labelOf(key) })),
    skipped: backup.skipped,
  };
}

module.exports = { FORMAT, MAX_BYTES, fileName, makeBackup, readBackup, summary };
