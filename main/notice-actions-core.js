// =============================================================================
//  main/notice-actions-core.js — Botones de los avisos (lógica pura)
// -----------------------------------------------------------------------------
//  Un aviso puede llevar hasta 2 botones («Ahorro de energía», «Abrir»,
//  «Mostrar»). La página nunca recibe rutas ni órdenes: recibe una etiqueta y
//  un tipo (y, si hace falta, una ficha corta). Al pulsar, main busca la ficha
//  aquí y hace solo lo que permite este archivo.
//    • battery-saver: abre Configuración › Energía y batería de Windows.
//    • open-file: abre un archivo descargado, solo si es de un tipo que no se
//      ejecuta (imágenes, PDF, documentos, audio, vídeo, ZIP…).
//    • show-file: lo enseña en el Explorador sin abrirlo.
//    • show-window: trae al frente la terminal donde lanzaste un comando.
//    • weather-city: abre Ajustes en la ciudad del clima.
//    • tour-start y tour-later: el recorrido de Premium, ahora o nunca más.
//  Sin Electron: lo prueba test/ideas-tanda-a.test.js.
// =============================================================================

'use strict';

const TYPES = Object.freeze(['battery-saver', 'open-file', 'show-file', 'show-window', 'weather-city', 'tour-start', 'tour-later']);
const NEEDS_FILE = new Set(['open-file', 'show-file']);
const NEEDS_TOKEN = new Set([...NEEDS_FILE, 'show-window']);
const MAX_TOKENS = 40;
const MAX_LABEL = 24;

// Abrir con doble clic no debe ejecutar nada: .exe, .msi, .bat, .ps1, .lnk,
// .js… quedan fuera y solo se pueden «Mostrar».
const SAFE_OPEN = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'heic', 'svg', 'ico',
  'pdf', 'txt', 'md', 'csv', 'rtf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'epub',
  'mp3', 'wav', 'flac', 'm4a', 'ogg', 'aac', 'opus',
  'mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v',
  'zip', '7z', 'rar', 'tar', 'gz',
]);

function extensionOf(file) {
  const match = /\.([a-z0-9]{1,8})$/i.exec(String(file || ''));
  return match ? match[1].toLowerCase() : '';
}

/** ¿Se puede «Abrir» sin riesgo de ejecutar un programa? */
function canOpenSafely(file) {
  return SAFE_OPEN.has(extensionOf(file));
}

function cleanLabel(label) {
  return String(label || '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL);
}

/**
 * Las fichas viven en memoria. register() devuelve lo que viaja a la página:
 * { type, label, token }. run() recibe lo que vuelve y lo cumple con handlers.
 */
function createActionRegistry({ randomToken, now = () => Date.now(), ttlMs = 6 * 60 * 60 * 1000 } = {}) {
  const tokens = new Map(); // token → { type, file o window, at }

  function prune() {
    const limit = now() - ttlMs;
    for (const [token, entry] of tokens) if (entry.at < limit) tokens.delete(token);
    while (tokens.size > MAX_TOKENS) tokens.delete(tokens.keys().next().value);
  }

  function register({ type, label, file = '', window = null }) {
    if (!TYPES.includes(type)) return null;
    const text = cleanLabel(label);
    if (!text) return null;
    if (!NEEDS_TOKEN.has(type)) return { type, label: text };
    if (NEEDS_FILE.has(type) && (typeof file !== 'string' || !file)) return null;
    if (type === 'open-file' && !canOpenSafely(file)) return null;
    if (type === 'show-window' && !(Number.isSafeInteger(window?.hwnd) && window.hwnd > 0 && Number.isSafeInteger(window.pid) && window.pid > 0)) return null;
    const token = randomToken();
    tokens.set(token, type === 'show-window' ? { type, window: { hwnd: window.hwnd, pid: window.pid }, at: now() } : { type, file, at: now() });
    prune();
    return { type, label: text, token };
  }

  /** handlers: { batterySaver(), openFile(path), showFile(path), showWindow({ hwnd, pid }) } → resultado */
  async function run({ type, token } = {}, handlers) {
    if (!TYPES.includes(type)) return { ok: false, error: 'Acción no válida.' };
    if (type === 'battery-saver') return handlers.batterySaver();
    if (type === 'weather-city') return handlers.weatherCity();
    if (type === 'tour-start') return handlers.tourStart();
    if (type === 'tour-later') return handlers.tourLater();
    const entry = typeof token === 'string' ? tokens.get(token) : null;
    if (!entry || entry.type !== type) return { ok: false, error: 'Este aviso ya no tiene esa acción.' };
    if (type === 'open-file') {
      if (!canOpenSafely(entry.file)) return { ok: false, error: 'Ese archivo no se abre desde un aviso.' };
      return handlers.openFile(entry.file);
    }
    if (type === 'show-window') return handlers.showWindow(entry.window);
    return handlers.showFile(entry.file);
  }

  return { register, run, size: () => tokens.size };
}

/** Lo que guarda el aviso: como mucho 2 botones ya limpios. */
function cleanActions(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const action of list) {
    if (!action || !TYPES.includes(action.type)) continue;
    const label = cleanLabel(action.label);
    if (!label) continue;
    if (NEEDS_TOKEN.has(action.type) && !(typeof action.token === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(action.token))) continue;
    out.push(NEEDS_TOKEN.has(action.type) ? { type: action.type, label, token: action.token } : { type: action.type, label });
    if (out.length === 2) break;
  }
  return out;
}

module.exports = { TYPES, SAFE_OPEN, extensionOf, canOpenSafely, createActionRegistry, cleanActions };
