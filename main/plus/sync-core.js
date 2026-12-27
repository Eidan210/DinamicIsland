// =============================================================================
//  main/plus/sync-core.js — Sincronización entre PCs: reglas puras
// -----------------------------------------------------------------------------
//  Michi no tiene servidor ni cuentas: usa una carpeta que ya se sincroniza sola
//  (OneDrive, Google Drive, Dropbox…). Dentro crea «Michi Sync» con un archivo
//  por cosa (ajustes, tareas, horario, nota, enlaces, nivel). Cada archivo dice
//  qué PC lo escribió, cuándo, y la huella de su contenido.
//
//  En cada vuelta, por cada cosa, decide si SUBIR lo de este PC, BAJAR lo de la
//  carpeta o no hacer nada. Si cambió en los dos PCs a la vez, gana lo más nuevo
//  (y lo de este PC queda en una copia, ver sync.js).
// =============================================================================

'use strict';

const crypto = require('node:crypto');

const FORMAT = 1;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const FOLDER_NAME = 'Michi Sync';

/** Lo que se sincroniza, en orden. `file` es el nombre en la carpeta compartida. */
const SECTIONS = [
  { key: 'settings', file: 'ajustes.json', label: 'Ajustes' },
  { key: 'tasks', file: 'tareas.json', label: 'Tareas' },
  { key: 'schedule', file: 'horario.json', label: 'Horario' },
  { key: 'note', file: 'nota.json', label: 'Nota rápida' },
  { key: 'links', file: 'enlaces.json', label: 'Enlaces' },
  { key: 'xp', file: 'nivel.json', label: 'Nivel del Michi' },
];
const SECTION_KEYS = SECTIONS.map((s) => s.key);

/**
 * Ajustes que son de ESTE PC y no viajan: pantalla y posición, rutas y
 * dispositivos, el puerto local, plugins (pueden abrir programas), la propia
 * sincronización y la dirección privada del calendario.
 */
const SETTINGS_SKIP = new Set([
  'monitor', 'topGap', 'scale', 'startWithWindows', 'ai', 'aiPort', 'geminiCli', 'aiUseComputer',
  'voiceModelPath', 'voiceMicDevice', 'heyMichiModelDir', 'localAiGpu', 'liveCaptionsTarget',
  'calendarIcsUrl', 'plugins', 'syncEnabled', 'syncFolder', 'syncSections', 'personalityRepos',
  'formProfile', // tus datos para formularios: solo en este PC, nunca en la carpeta compartida ni en la copia
]);

/** JSON con las claves siempre en el mismo orden: misma información, misma huella. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

function hash(value) {
  return crypto.createHash('sha256').update(canonical(value)).digest('hex').slice(0, 24);
}

function filterSettings(settings) {
  const out = {};
  if (!settings || typeof settings !== 'object') return out;
  for (const [key, value] of Object.entries(settings)) if (!SETTINGS_SKIP.has(key)) out[key] = value;
  return out;
}

/** ¿El contenido de una cosa tiene la forma esperada? (lo de la carpeta puede venir roto) */
function validData(section, data) {
  switch (section) {
    case 'settings': return Boolean(data) && typeof data === 'object' && !Array.isArray(data);
    case 'tasks': return Boolean(data) && Array.isArray(data.tasks) && data.tasks.length <= 200;
    case 'schedule': return Boolean(data) && Array.isArray(data.events) && data.events.length <= 200;
    case 'note': return Boolean(data) && typeof data.text === 'string' && data.text.length <= 200000;
    case 'links': return Array.isArray(data) && data.length <= 200;
    case 'xp': return Boolean(data) && typeof data === 'object' && !Array.isArray(data);
    default: return false;
  }
}

function cleanSections(value) {
  if (!Array.isArray(value)) return [...SECTION_KEYS];
  return SECTION_KEYS.filter((key) => value.includes(key));
}

function cleanDevice(device) {
  const id = typeof device?.id === 'string' && /^[a-f0-9]{16}$/.test(device.id) ? device.id : '';
  const name = typeof device?.name === 'string' ? device.name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) : '';
  return id ? { id, name: name || 'Otro PC' } : null;
}

function makeEnvelope(section, device, data, now) {
  return { format: FORMAT, app: 'michi', section, device, updatedAt: now, hash: hash(data), data };
}

/** Lee un archivo de la carpeta. Devuelve el sobre o null si no sirve. */
function readEnvelope(raw, section) {
  if (typeof raw !== 'string' || !raw || Buffer.byteLength(raw, 'utf8') > MAX_FILE_BYTES) return null;
  let env;
  try { env = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw); } catch { return null; }
  if (!env || env.format !== FORMAT || env.app !== 'michi' || env.section !== section) return null;
  const device = cleanDevice(env.device);
  if (!device || !Number.isFinite(env.updatedAt)) return null;
  if (!validData(section, env.data)) return null;
  // Si la huella no cuadra, el archivo se copió a medias o lo tocó otra cosa.
  if (env.hash !== hash(env.data)) return null;
  return { device, updatedAt: env.updatedAt, hash: env.hash, data: env.data };
}

/**
 * Qué hacer con una cosa.
 *   localHash: huella de lo que hay ahora en este PC.
 *   remote:    sobre de la carpeta (o null si aún no existe).
 *   known:     { hash, changedAt } — lo último que este PC y la carpeta compartían,
 *              y cuándo vio este PC su propio cambio (para desempatar).
 *   me:        id de este PC.
 * Devuelve 'push' (subir), 'pull' (bajar) o 'none'.
 */
function decide({ localHash, remote, known, me }) {
  const base = known && typeof known.hash === 'string' ? known.hash : '';
  if (!remote) return 'push';
  if (remote.hash === localHash) return 'none';
  if (remote.device.id === me) return 'push';
  const remoteChanged = remote.hash !== base;
  const localChanged = localHash !== base;
  if (!base) return 'pull'; // PC nuevo en la carpeta: se usa lo que ya hay (lo de aquí queda en copia)
  if (remoteChanged && !localChanged) return 'pull';
  if (!remoteChanged && localChanged) return 'push';
  // Cambió en los dos: gana lo más nuevo.
  const localAt = Number(known?.changedAt) || 0;
  return remote.updatedAt >= localAt ? 'pull' : 'push';
}

/** Texto para la Casa: «Tareas de PORTATIL hace 3 min». */
function ago(ms, now) {
  const minutes = Math.max(0, Math.round((now - ms) / 60000));
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return `hace ${days} ${days === 1 ? 'día' : 'días'}`;
}

function labelOf(section) {
  return SECTIONS.find((s) => s.key === section)?.label || section;
}

/** Aviso cuando llega algo de otro PC («Cambios de PORTATIL»). `pulled` = [{ section, device }]. */
function pullMessage(pulled) {
  if (!pulled.length) return null;
  const names = [...new Set(pulled.map((p) => p.device.name))];
  const labels = pulled.map((p) => labelOf(p.section).toLowerCase());
  const list = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} y ${labels[labels.length - 1]}`;
  return { title: `Cambios de ${names.join(' y ')}`, text: list.charAt(0).toUpperCase() + list.slice(1) };
}

module.exports = {
  FORMAT, FOLDER_NAME, MAX_FILE_BYTES, SECTIONS, SECTION_KEYS, SETTINGS_SKIP,
  canonical, hash, filterSettings, validData, cleanSections, cleanDevice, makeEnvelope, readEnvelope, decide, ago, labelOf, pullMessage,
};
