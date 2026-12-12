// =============================================================================
//  main/plus/plugins.js — Plugins de Michi (Premium)
// -----------------------------------------------------------------------------
//  Lee las carpetas de %APPDATA%\notch\plugins, enseña sus órdenes en Ctrl+K y
//  las ejecuta cuando las eliges. Las reglas de plugin.json están en
//  plugins-core.js. Seguridad:
//    • Un plugin nuevo está apagado; solo tú lo enciendes, desde la Casa.
//    • Si su plugin.json cambia, se apaga solo hasta que lo vuelvas a encender.
//    • La página solo pide «ejecuta la orden X del plugin Y»: el programa y sus
//      argumentos salen siempre del plugin.json, nunca de la página.
//    • «run» no pasa por una consola y se corta a los 30 minutos.
// =============================================================================

'use strict';

const core = require('./plugins-core');

const RUN_LIMIT_MS = 30 * 60 * 1000;
const MAX_RUNNING = 3;

let deps = null;
function defaultDeps() {
  const { app, shell } = require('electron');
  const fs = require('node:fs');
  const path = require('node:path');
  const { execFile } = require('node:child_process');
  const { state } = require('../state');
  return {
    platform: process.platform,
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    settings: () => state.settings || {},
    folder: () => path.join(app.getPath('userData'), 'plugins'),
    join: path.join,
    listDirs: (dir) => {
      try {
        return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
      } catch { return []; }
    },
    readText: (file) => {
      try {
        if (fs.statSync(file).size > core.MAX_MANIFEST_BYTES) return 'x'.repeat(core.MAX_MANIFEST_BYTES + 1);
        return fs.readFileSync(file, 'utf8');
      } catch { return null; }
    },
    exists: (file) => fs.existsSync(file),
    mkdir: (dir) => fs.mkdirSync(dir, { recursive: true }),
    writeText: (file, body) => fs.writeFileSync(file, body, 'utf8'),
    watch: (dir, listener) => fs.watch(dir, { persistent: false, recursive: true }, listener),
    openExternal: (url) => shell.openExternal(url),
    openPath: (dir) => shell.openPath(dir),
    execFile,
    saveSettings: (values) => require('../config').saveSettings(values),
    applySettings: (next) => {
      state.settings = require('../config').validateSettings({ ...state.settings, ...next });
    },
    report: (body) => require('./live').report(body),
    addNotice: require('../notices').addNotice,
    sendToRenderer: require('../bridge').sendToRenderer,
    setTimeout, clearTimeout,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let watcher = null;
let watchTimer = null;
let runCount = 0;
let runSeq = 0;

function enabledMap() {
  return core.cleanEnabled(d().settings().plugins);
}

/** Lee todas las carpetas de plugins. */
function scan() {
  const folder = d().folder();
  const entries = d().listDirs(folder).map((name) => {
    const raw = d().readText(d().join(folder, name, 'plugin.json'));
    if (raw == null) return { folder: name, error: 'no tiene plugin.json' };
    const result = core.parseManifest(raw, d().join(folder, name));
    return result.error ? { folder: name, error: result.error } : { folder: name, plugin: result.plugin };
  });
  return core.collect(entries, enabledMap());
}

function list() {
  const { plugins, errors } = scan();
  return { premium: d().premium(), plugins: plugins.map(core.publicView), errors };
}

function publish() {
  d().sendToRenderer('plus:plugins', list());
}

/** Enciende o apaga un plugin (desde la Casa). */
function setEnabled(id, on) {
  if (!d().premium()) return { ok: false, error: 'Los plugins son parte de Michi Premium.' };
  const plugin = scan().plugins.find((p) => p.id === id);
  if (!plugin) return { ok: false, error: 'No encontré ese plugin.' };
  const next = { ...enabledMap() };
  if (on) next[plugin.id] = plugin.hash;
  else delete next[plugin.id];
  if (d().saveSettings({ plugins: next }) === false) return { ok: false, error: 'No se pudo guardar el cambio.' };
  d().applySettings({ plugins: next });
  publish();
  return { ok: true, ...list() };
}

/** Lo cuenta como actividad en vivo; si están apagadas, con un aviso al terminar. */
function tell(body) {
  let shown = false;
  try { shown = d().report(body)?.ok === true; } catch {}
  if (shown || body.state === 'running') return;
  const ok = body.state === 'done';
  d().addNotice({
    key: `plugin:${body.id}`, kind: 'plugin', variant: 'notch-drop', alert: true,
    tone: ok ? 'success' : 'danger', title: ok ? 'Terminó' : 'Falló', text: body.title,
  });
}

function quoteForCmd(part) {
  return `"${part}"`;
}

/** Abre el programa de una orden «run» y avisa al terminar. */
function runProgram(plugin, command) {
  if (runCount >= MAX_RUNNING) return { ok: false, error: 'Ya hay 3 órdenes de plugins en marcha. Espera a que termine alguna.' };
  runSeq += 1;
  const id = `plugin-${plugin.id}-${command.id}-${runSeq}`.slice(0, 40);
  const title = `${plugin.name} · ${command.title}`;
  let file = command.program;
  let args = command.args;
  const options = { windowsHide: true, timeout: RUN_LIMIT_MS, maxBuffer: 2 * 1024 * 1024 };
  if (command.cwd) options.cwd = command.cwd;
  else options.cwd = plugin.folder;
  if (d().platform === 'win32' && core.isBatch(command.program)) {
    // Windows solo abre .cmd y .bat con cmd.exe. Los argumentos ya vienen sin
    // caracteres especiales de cmd (lo revisa plugins-core), y van entre comillas.
    file = 'cmd.exe';
    args = ['/d', '/s', '/c', `"${[command.program, ...command.args].map(quoteForCmd).join(' ')}"`];
    options.windowsVerbatimArguments = true;
  }
  runCount += 1;
  tell({ id, title, state: 'running', detail: 'En marcha' });
  try {
    d().execFile(file, args, options, (error, stdout, stderr) => {
      runCount = Math.max(0, runCount - 1);
      const code = error ? (Number.isInteger(error.code) ? error.code : 1) : 0;
      const line = core.lastLine(error ? (stderr || stdout) : stdout);
      const detail = error && error.killed ? 'Se cortó a los 30 minutos' : line;
      tell({ id, title, state: code === 0 && !error ? 'done' : 'error', code, ...(detail ? { detail } : {}) });
    });
  } catch (error) {
    runCount = Math.max(0, runCount - 1);
    tell({ id, title, state: 'error', detail: 'No se pudo abrir el programa' });
    return { ok: false, error: 'No se pudo abrir el programa de esa orden.' };
  }
  return { ok: true };
}

/** Ejecuta la orden `commandId` del plugin `pluginId` (Ctrl+K). */
function run(pluginId, commandId) {
  if (!d().premium()) return { ok: false, error: 'Los plugins son parte de Michi Premium.' };
  const plugin = scan().plugins.find((p) => p.id === pluginId);
  if (!plugin) return { ok: false, error: 'Ese plugin ya no está.' };
  if (plugin.status !== 'on') return { ok: false, error: 'Ese plugin está apagado. Enciéndelo en la Casa, en Funciones Premium.' };
  const command = plugin.commands.find((c) => c.id === commandId);
  if (!command) return { ok: false, error: 'Esa orden ya no está en el plugin.' };
  if (command.kind === 'open') {
    try { void d().openExternal(command.url); } catch { return { ok: false, error: 'No se pudo abrir la página.' }; }
    return { ok: true };
  }
  return runProgram(plugin, command);
}

function openFolder() {
  const folder = d().folder();
  try { d().mkdir(folder); void d().openPath(folder); } catch { return { ok: false }; }
  return { ok: true };
}

/** Crea plugins\ejemplo\plugin.json (solo si aún no existe). */
function createExample() {
  const dir = d().join(d().folder(), 'ejemplo');
  const file = d().join(dir, 'plugin.json');
  if (d().exists(file)) return { ok: true, existed: true, ...list() };
  try {
    d().mkdir(dir);
    d().writeText(file, `${JSON.stringify(core.EXAMPLE, null, 2)}\n`);
  } catch {
    return { ok: false, error: 'No se pudo crear el plugin de ejemplo.' };
  }
  publish();
  return { ok: true, ...list() };
}

function startPlugins() {
  if (watcher || !d().premium()) return;
  try {
    const folder = d().folder();
    d().mkdir(folder);
    watcher = d().watch(folder, () => {
      d().clearTimeout(watchTimer);
      watchTimer = d().setTimeout(() => { watchTimer = null; publish(); }, 600);
      watchTimer?.unref?.();
    });
    watcher?.on?.('error', () => { stopPlugins(); });
  } catch {
    watcher = null;
  }
}

function stopPlugins() {
  if (watchTimer) { d().clearTimeout(watchTimer); watchTimer = null; }
  try { watcher?.close(); } catch {}
  watcher = null;
}

function configureForTests(next) {
  stopPlugins();
  deps = next;
  runCount = 0;
  runSeq = 0;
}

module.exports = { startPlugins, stopPlugins, list, setEnabled, run, openFolder, createExample, configureForTests };
