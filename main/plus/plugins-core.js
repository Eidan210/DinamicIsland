// =============================================================================
//  main/plus/plugins-core.js — Plugins de Michi: leer y revisar plugin.json
// -----------------------------------------------------------------------------
//  Un plugin es una carpeta dentro de %APPDATA%\notch\plugins con un plugin.json:
//
//    {
//      "id": "moodle",
//      "name": "Moodle",
//      "description": "Atajos de mis clases",
//      "version": "1.0.0",
//      "commands": [
//        { "id": "abrir", "title": "Abrir Moodle", "open": "https://moodle.ejemplo.edu" },
//        { "id": "build", "title": "Compilar", "run": ["npm.cmd", "run", "build"], "cwd": "C:\\proyectos\\web" }
//      ]
//    }
//
//  Cada orden sale en Ctrl+K. «open» abre una página (solo http y https).
//  «run» abre un programa SIN pasar por una consola (no hay | ni & ni %VAR%).
//  Un plugin nuevo empieza apagado: lo enciendes tú en la Casa. Si su plugin.json
//  cambia después, se apaga solo hasta que lo vuelvas a encender.
//  Aquí no hay Electron ni archivos: solo funciones puras que se pueden probar.
// =============================================================================

'use strict';

const crypto = require('node:crypto');

const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_PLUGINS = 30;
const MAX_COMMANDS = 12;
const MAX_ARGS = 20;
const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
// Para .cmd y .bat Windows usa cmd.exe: ahí estos caracteres tienen otro significado.
const CMD_UNSAFE = /["&|<>^%!\r\n]/;

function text(value, max) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** Solo http y https, sin usuario ni contraseña en la dirección. */
function cleanUrl(value) {
  if (typeof value !== 'string' || value.length > 2000) return '';
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    if (url.username || url.password) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function isBatch(program) {
  return /\.(cmd|bat)$/i.test(program);
}

/** Lo que ejecuta «run»: el programa y sus argumentos, cada uno tal cual. */
function cleanRun(run, cwd) {
  if (!Array.isArray(run) || !run.length || run.length > MAX_ARGS + 1) return null;
  const parts = run.map((part) => (typeof part === 'string' ? part : ''));
  if (parts.some((part) => !part || part.length > 400 || /[\u0000\r\n]/.test(part))) return null;
  if (isBatch(parts[0]) && parts.some((part) => CMD_UNSAFE.test(part))) return null;
  let folder = '';
  if (cwd != null) {
    folder = typeof cwd === 'string' ? cwd.trim() : '';
    // Una carpeta completa (C:\… o /…); nada de rutas de red.
    if (!folder || folder.length > 260 || !/^([a-zA-Z]:[\\/]|\/)/.test(folder) || /^[\\/]{2}/.test(folder)) return null;
  }
  return { program: parts[0], args: parts.slice(1), cwd: folder };
}

function cleanCommand(raw, seen) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'una orden no es un objeto' };
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!ID_RE.test(id)) return { error: `la orden «${text(raw.id, 30) || '?'}» necesita un id con letras minúsculas, números y guiones` };
  if (seen.has(id)) return { error: `la orden «${id}» está repetida` };
  const title = text(raw.title, 48);
  if (!title) return { error: `la orden «${id}» no tiene título` };
  const subtitle = text(raw.subtitle, 80);
  const hasOpen = raw.open != null;
  const hasRun = raw.run != null;
  if (hasOpen === hasRun) return { error: `la orden «${id}» necesita «open» o «run» (solo uno)` };
  if (hasOpen) {
    const url = cleanUrl(raw.open);
    if (!url) return { error: `la orden «${id}» solo puede abrir direcciones http o https` };
    return { command: { id, title, subtitle, kind: 'open', url } };
  }
  const run = cleanRun(raw.run, raw.cwd);
  if (!run) return { error: `la orden «${id}» tiene un «run» o un «cwd» que no es válido` };
  return { command: { id, title, subtitle, kind: 'run', ...run } };
}

/**
 * Revisa un plugin.json ya leído. Devuelve { plugin } o { error } con una frase
 * corta en español para mostrar en la Casa.
 */
function parseManifest(raw, folder) {
  if (typeof raw !== 'string') return { error: 'no se pudo leer plugin.json' };
  if (Buffer.byteLength(raw, 'utf8') > MAX_MANIFEST_BYTES) return { error: 'plugin.json pesa más de 64 KB' };
  let data;
  try {
    data = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
  } catch {
    return { error: 'plugin.json no es un JSON válido' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: 'plugin.json debe ser un objeto { … }' };
  const id = typeof data.id === 'string' ? data.id.trim() : '';
  if (!ID_RE.test(id)) return { error: 'falta un «id» con letras minúsculas, números y guiones' };
  const name = text(data.name, 40) || id;
  const commandsRaw = Array.isArray(data.commands) ? data.commands : [];
  if (!commandsRaw.length) return { error: 'no tiene ninguna orden en «commands»' };
  if (commandsRaw.length > MAX_COMMANDS) return { error: `tiene más de ${MAX_COMMANDS} órdenes` };
  const seen = new Set();
  const commands = [];
  for (const entry of commandsRaw) {
    const result = cleanCommand(entry, seen);
    if (result.error) return { error: result.error };
    seen.add(result.command.id);
    commands.push(result.command);
  }
  const plugin = {
    id,
    name,
    description: text(data.description, 120),
    version: text(data.version, 20),
    folder: text(folder, 260),
    commands,
  };
  plugin.hash = hashPlugin(plugin);
  return { plugin };
}

/** Huella del plugin: si cambia una orden, cambia la huella y se apaga. */
function hashPlugin(plugin) {
  const stable = JSON.stringify([plugin.id, plugin.commands.map((c) => [c.id, c.kind, c.url || '', c.program || '', c.args || [], c.cwd || ''])]);
  return crypto.createHash('sha256').update(stable).digest('hex').slice(0, 16);
}

/** settings.plugins = { id: huella } con los plugins que encendiste. */
function cleanEnabled(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [id, hash] of Object.entries(value).slice(0, MAX_PLUGINS)) {
    if (ID_RE.test(id) && typeof hash === 'string' && /^[a-f0-9]{16}$/.test(hash)) out[id] = hash;
  }
  return out;
}

/** El estado de cada plugin según lo que encendiste. */
function status(plugin, enabled) {
  const saved = enabled[plugin.id];
  if (!saved) return 'off';
  return saved === plugin.hash ? 'on' : 'changed';
}

/**
 * Junta lo leído de cada carpeta. Si dos carpetas usan el mismo id, gana la
 * primera (por orden alfabético) y la otra sale como error.
 */
function collect(entries, enabled) {
  const plugins = [];
  const errors = [];
  const ids = new Set();
  for (const entry of entries.slice(0, MAX_PLUGINS)) {
    if (entry.error) { errors.push({ folder: entry.folder, error: entry.error }); continue; }
    const { plugin } = entry;
    if (ids.has(plugin.id)) { errors.push({ folder: entry.folder, error: `el id «${plugin.id}» ya lo usa otro plugin` }); continue; }
    ids.add(plugin.id);
    plugins.push({ ...plugin, status: status(plugin, enabled) });
  }
  return { plugins, errors };
}

/** Lo que ve la página: sin rutas ni programas, solo lo que se muestra. */
function publicView(plugin) {
  return {
    id: plugin.id,
    name: plugin.name,
    description: plugin.description,
    version: plugin.version,
    status: plugin.status,
    commands: plugin.commands.map((c) => ({
      id: c.id,
      title: c.title,
      subtitle: c.subtitle,
      kind: c.kind,
      // En la Casa se ve qué abre cada orden, para que sepas qué enciendes.
      target: c.kind === 'open' ? c.url : [c.program, ...c.args].join(' '),
    })),
  };
}

/** El último renglón que escribió el programa, para el aviso al terminar. */
function lastLine(output) {
  const lines = String(output || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return text(lines[lines.length - 1] || '', 120);
}

/** Un plugin de ejemplo que solo abre páginas (no ejecuta nada). */
const EXAMPLE = {
  id: 'ejemplo',
  name: 'Ejemplo',
  description: 'Un plugin de muestra: abre páginas desde Ctrl+K. Cámbialo a tu gusto.',
  version: '1.0.0',
  commands: [
    { id: 'github', title: 'Abrir mi GitHub', subtitle: 'github.com', open: 'https://github.com' },
    { id: 'clima', title: 'Clima de hoy', subtitle: 'Pronóstico en el navegador', open: 'https://www.google.com/search?q=clima' },
  ],
};

module.exports = {
  MAX_MANIFEST_BYTES, ID_RE, cleanUrl, cleanRun, cleanCommand, parseManifest, hashPlugin, cleanEnabled,
  status, collect, publicView, lastLine, isBatch, EXAMPLE,
};
