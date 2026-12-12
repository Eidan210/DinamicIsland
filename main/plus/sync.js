// =============================================================================
//  main/plus/sync.js — Sincronización entre PCs (Premium)
// -----------------------------------------------------------------------------
//  Eliges en la Casa una carpeta que ya se sincroniza sola (OneDrive, Google
//  Drive, Dropbox…). Michi deja ahí «Michi Sync» y, cada 45 s o cuando la
//  carpeta cambia, sube lo que cambiaste en este PC y baja lo que cambiaste en
//  otro. Las reglas están en sync-core.js.
//    • Nada sale a internet desde Michi: lo mueve tu servicio de nube.
//    • Antes de cambiar algo de este PC, se guarda una copia en
//      %APPDATA%\notch\sync-copias (las 10 últimas de cada cosa).
//    • Los plugins, la pantalla, las rutas y el calendario privado no viajan.
// =============================================================================

'use strict';

const core = require('./sync-core');

const TICK_MS = 45 * 1000;
const KEEP_COPIES = 10;

let deps = null;
function defaultDeps() {
  const { app } = require('electron');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const { state } = require('../state');
  const config = require('../config');
  const userData = () => app.getPath('userData');
  const readJson = (file) => {
    try { return JSON.parse(config.stripBom(fs.readFileSync(file, 'utf8'))); } catch { return undefined; }
  };
  const writeAtomic = (file, body) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, body, 'utf8');
    fs.renameSync(temp, file);
  };
  const { sendToRenderer } = require('../bridge');
  return {
    now: () => Date.now(),
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    settings: () => state.settings || {},
    deviceName: () => os.hostname(),
    randomId: () => crypto.randomBytes(8).toString('hex'),
    join: path.join,
    exists: (p) => fs.existsSync(p),
    isDir: (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } },
    readText: (file) => {
      try {
        if (fs.statSync(file).size > core.MAX_FILE_BYTES) return null;
        return fs.readFileSync(file, 'utf8');
      } catch { return null; }
    },
    writeText: writeAtomic,
    mkdir: (dir) => fs.mkdirSync(dir, { recursive: true }),
    listFiles: (dir) => { try { return fs.readdirSync(dir).sort(); } catch { return []; } },
    remove: (file) => { try { fs.rmSync(file, { force: true }); } catch {} },
    watch: (dir, listener) => fs.watch(dir, { persistent: false }, listener),
    statePath: () => path.join(userData(), 'plus-sync.json'),
    copiesDir: () => path.join(userData(), 'sync-copias'),
    saveSettings: (values) => config.saveSettings(values),
    applySettings: (next) => { state.settings = config.validateSettings({ ...state.settings, ...next }); },
    // Cada cosa: cómo se lee y cómo se escribe en este PC.
    local: {
      settings: {
        read: () => core.filterSettings(state.settings),
        write: (data) => {
          // settings.json se recarga solo al cambiar (config.watchConfigFolder).
          const clean = core.filterSettings(data);
          if (config.saveSettings(clean) === false) throw new Error('settings');
          // Al momento en memoria, para que la próxima vuelta no lo vea «cambiado aquí».
          state.settings = config.validateSettings({ ...state.settings, ...clean });
        },
      },
      tasks: {
        read: () => {
          const data = readJson(path.join(userData(), 'tareas.json'));
          return { tasks: Array.isArray(data?.tasks) ? data.tasks : [] };
        },
        write: async (data) => {
          const file = path.join(userData(), 'tareas.json');
          const current = readJson(file) || {};
          writeAtomic(file, `${JSON.stringify({ version: 1, lastPurgeDate: current.lastPurgeDate, tasks: data.tasks }, null, 2)}\n`);
          const tasks = require('../tasks');
          sendToRenderer('tasks:state', await tasks.loadTasks());
        },
      },
      schedule: {
        read: () => {
          const data = readJson(path.join(userData(), 'eventos.json'));
          return { events: Array.isArray(data?.events) ? data.events : [] };
        },
        write: async (data) => {
          writeAtomic(path.join(userData(), 'eventos.json'), `${JSON.stringify({ version: 1, events: data.events }, null, 2)}\n`);
          const schedule = require('../schedule');
          sendToRenderer('schedule:state', await schedule.loadSchedule());
        },
      },
      note: {
        read: () => {
          const raw = (() => { try { return fs.readFileSync(path.join(userData(), 'nota.md'), 'utf8'); } catch { return ''; } })();
          return { text: config.stripBom(raw) };
        },
        write: async (data) => {
          const result = await require('../note').saveNote(data.text);
          if (!result?.ok) throw new Error('note');
          sendToRenderer('note:external', { text: data.text });
        },
      },
      links: {
        read: () => {
          const data = config.readConfigJson('links.json');
          return Array.isArray(data) ? data : [];
        },
        write: (data) => {
          // links.json también se recarga solo al cambiar.
          const result = config.updateLinksConfig(() => data);
          if (!result.ok) throw new Error('links');
        },
      },
      xp: {
        read: () => readJson(path.join(userData(), 'plus-xp.json')) || {},
        write: (data) => {
          writeAtomic(path.join(userData(), 'plus-xp.json'), `${JSON.stringify(data)}\n`);
          try { require('./xp').reload(); } catch {}
        },
      },
    },
    pickFolder: async () => {
      const { dialog, BrowserWindow } = require('electron');
      const win = BrowserWindow.getFocusedWindow() || undefined;
      const result = await dialog.showOpenDialog(win, {
        title: 'Elige una carpeta que se sincronice sola (OneDrive, Google Drive, Dropbox…)',
        properties: ['openDirectory', 'createDirectory'],
      });
      return result.canceled ? '' : (result.filePaths[0] || '');
    },
    addNotice: require('../notices').addNotice,
    sendToRenderer,
    setInterval, clearInterval, setTimeout, clearTimeout,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let memory = null; // lo de plus-sync.json: { deviceId, sections: { key: { hash, changedAt } } }
let timer = null;
let watcher = null;
let watchTimer = null;
let running = null;
let last = { at: 0, error: '', pulled: [] };

function loadMemory() {
  if (memory) return memory;
  let saved = null;
  try { saved = JSON.parse(d().readText(d().statePath()) || 'null'); } catch {}
  const deviceId = typeof saved?.deviceId === 'string' && /^[a-f0-9]{16}$/.test(saved.deviceId) ? saved.deviceId : d().randomId();
  const sections = {};
  for (const key of core.SECTION_KEYS) {
    const entry = saved?.sections?.[key];
    if (entry && typeof entry.hash === 'string') {
      sections[key] = { hash: entry.hash, changedAt: Number(entry.changedAt) || 0 };
      if (typeof entry.localSeen === 'string') sections[key].localSeen = entry.localSeen;
    }
  }
  memory = { deviceId, sections, folder: typeof saved?.folder === 'string' ? saved.folder : '' };
  return memory;
}

function saveMemory() {
  try { d().writeText(d().statePath(), `${JSON.stringify(memory)}\n`); } catch {}
}

function options() {
  const s = d().settings();
  return { enabled: s.syncEnabled === true, folder: typeof s.syncFolder === 'string' ? s.syncFolder : '', sections: core.cleanSections(s.syncSections) };
}

function active() {
  const o = options();
  return d().premium() && o.enabled && Boolean(o.folder);
}

function shareDir(folder) {
  return d().join(folder, core.FOLDER_NAME);
}

/** Copia de lo de este PC antes de cambiarlo. Guarda las 10 últimas. */
function backup(section, data) {
  const dir = d().copiesDir();
  try {
    d().mkdir(dir);
    const stamp = new Date(d().now()).toISOString().replace(/[:.]/g, '-');
    d().writeText(d().join(dir, `${section}-${stamp}.json`), `${JSON.stringify(data, null, 2)}\n`);
    const mine = d().listFiles(dir).filter((name) => name.startsWith(`${section}-`));
    for (const old of mine.slice(0, Math.max(0, mine.length - KEEP_COPIES))) d().remove(d().join(dir, old));
  } catch {}
}

async function syncSection(section, dir, me, device, pulled) {
  const meta = core.SECTIONS.find((s) => s.key === section);
  const handler = d().local[section];
  const local = handler.read();
  const localHash = core.hash(local);
  const known = memory.sections[section];
  // Si este PC cambió algo desde la última vez, apuntamos cuándo lo vimos.
  if (known && known.hash !== localHash && !known.localSeen) {
    known.changedAt = d().now();
    known.localSeen = localHash;
  } else if (known && known.localSeen && known.localSeen !== localHash) {
    known.localSeen = localHash;
  }
  const file = d().join(dir, meta.file);
  const remote = core.readEnvelope(d().readText(file), section);
  const action = core.decide({ localHash, remote, known, me });
  if (action === 'none') {
    memory.sections[section] = { hash: localHash, changedAt: known?.changedAt || 0 };
    return;
  }
  if (action === 'push') {
    d().writeText(file, `${JSON.stringify(core.makeEnvelope(section, device, local, d().now()))}\n`);
    memory.sections[section] = { hash: localHash, changedAt: d().now() };
    return;
  }
  backup(section, local);
  await handler.write(remote.data);
  memory.sections[section] = { hash: remote.hash, changedAt: remote.updatedAt };
  pulled.push({ section, device: remote.device });
}

/** Una vuelta: revisa cada cosa elegida. Nunca lanza. */
async function syncNow({ quiet = false } = {}) {
  if (running) return running;
  running = (async () => {
    if (!active()) return describe();
    const { folder, sections } = options();
    loadMemory();
    if (!d().isDir(folder)) {
      last = { at: d().now(), error: 'No encuentro la carpeta elegida. ¿La moviste o se desconectó la nube?', pulled: [] };
      return describe();
    }
    const dir = shareDir(folder);
    const pulled = [];
    let error = '';
    try {
      d().mkdir(dir);
      const device = { id: memory.deviceId, name: core.cleanDevice({ id: memory.deviceId, name: d().deviceName() }).name };
      // Otra carpeta que la de la última vez: se empieza de cero (sin borrar nada).
      if (memory.folder !== folder) { memory.sections = {}; memory.folder = folder; }
      for (const section of sections) {
        try { await syncSection(section, dir, memory.deviceId, device, pulled); } catch { error = `No se pudo sincronizar ${core.labelOf(section).toLowerCase()}.`; }
      }
    } catch {
      error = 'No se pudo escribir en la carpeta elegida.';
    }
    saveMemory();
    last = { at: d().now(), error, pulled: pulled.length ? pulled : last.pulled };
    const message = core.pullMessage(pulled);
    if (message && !quiet) d().addNotice({ key: 'sync:pulled', kind: 'sync', variant: 'notch-drop', tone: 'info', alert: true, ...message });
    const view = describe();
    d().sendToRenderer('plus:sync', view);
    return view;
  })().finally(() => { running = null; });
  return running;
}

function describe() {
  const o = options();
  const now = d().now();
  const lastPull = last.pulled[0];
  let status = '';
  if (!d().premium()) status = 'La sincronización es parte de Michi Premium.';
  else if (!o.folder) status = 'Elige una carpeta de OneDrive, Google Drive o Dropbox.';
  else if (!o.enabled) status = 'Apagada.';
  else if (last.error) status = last.error;
  else if (last.at) status = `Al día · revisado ${core.ago(last.at, now)}${lastPull ? ` · último cambio de ${lastPull.device.name}` : ''}`;
  else status = 'Esperando la primera vuelta…';
  return {
    premium: d().premium(),
    enabled: o.enabled,
    folder: o.folder,
    sections: o.sections,
    all: core.SECTIONS.map(({ key, label }) => ({ key, label })),
    device: d().deviceName(),
    status,
    error: Boolean(last.error),
  };
}

function watchFolder() {
  stopWatch();
  if (!active()) return;
  const dir = shareDir(options().folder);
  try {
    d().mkdir(dir);
    watcher = d().watch(dir, () => {
      d().clearTimeout(watchTimer);
      watchTimer = d().setTimeout(() => { watchTimer = null; void syncNow(); }, 2500);
      watchTimer?.unref?.();
    });
    watcher?.on?.('error', () => stopWatch());
  } catch {
    watcher = null;
  }
}

function stopWatch() {
  if (watchTimer) { d().clearTimeout(watchTimer); watchTimer = null; }
  try { watcher?.close(); } catch {}
  watcher = null;
}

/** Abre el selector de carpetas de Windows (desde la Casa). */
async function chooseFolder() {
  if (!d().premium()) return { ok: false, error: 'La sincronización es parte de Michi Premium.' };
  const picked = await d().pickFolder();
  if (!picked) return { ok: false, cancelled: true, ...describe() };
  return configure({ folder: picked, enabled: true });
}

/** Guarda la carpeta y lo que se sincroniza (desde la Casa). */
function configure(next = {}) {
  if (!d().premium()) return { ok: false, error: 'La sincronización es parte de Michi Premium.' };
  const values = {};
  if (typeof next.folder === 'string') {
    const folder = next.folder.trim();
    if (folder && (!d().isDir(folder) || folder.length > 400)) return { ok: false, error: 'Esa carpeta no existe.' };
    values.syncFolder = folder;
  }
  if (typeof next.enabled === 'boolean') values.syncEnabled = next.enabled;
  if (Array.isArray(next.sections)) values.syncSections = core.cleanSections(next.sections);
  if (values.syncEnabled && !(values.syncFolder ?? options().folder)) return { ok: false, error: 'Primero elige una carpeta.' };
  if (d().saveSettings(values) === false) return { ok: false, error: 'No se pudo guardar.' };
  d().applySettings(values);
  restart();
  return { ok: true, ...describe() };
}

function restart() {
  stopSync();
  startSync();
}

function startSync() {
  if (timer || !active()) return;
  watchFolder();
  void syncNow({ quiet: true });
  timer = d().setInterval(() => { void syncNow(); }, TICK_MS);
  timer?.unref?.();
}

function stopSync() {
  if (timer) { d().clearInterval(timer); timer = null; }
  stopWatch();
}

/** Al recargar settings.json (p. ej. al cambiar algo a mano): encender o apagar. */
function onSettingsChanged() {
  if (active() && !timer) startSync();
  else if (!active() && timer) stopSync();
}

function configureForTests(next) {
  stopSync();
  deps = next;
  memory = null;
  running = null;
  last = { at: 0, error: '', pulled: [] };
}

/** Para la copia de seguridad de ajustes (backup.js): leer y escribir cada cosa de este PC. */
function readLocal(section) {
  return d().local[section].read();
}
async function writeLocal(section, data) {
  backup(section, d().local[section].read());
  await d().local[section].write(data);
}

module.exports = { startSync, stopSync, syncNow, describe, configure, chooseFolder, onSettingsChanged, readLocal, writeLocal, configureForTests, _internal: { loadMemory, backup } };
