'use strict';

// =============================================================================
//  main/plus/screens.js — Isla por pantalla (Premium)
// -----------------------------------------------------------------------------
//  screenMode:
//   - fixed: como siempre, la pantalla elegida en Pantalla.
//   - follow: la isla pasa a la pantalla donde está el ratón (solo cerrada).
//   - all: la isla se queda en su pantalla y las demás llevan una mini isla con
//     la hora, la canción y el Focus. Al pulsar una mini isla, la isla
//     principal se muda a esa pantalla.
//  La mini isla no tiene preload ni puede enviar nada: recibe el texto ya
//  limpio como JSON, igual que los subtítulos.
// =============================================================================

const path = require('node:path');
const core = require('./screens-core');

const PAGE = path.join(__dirname, '..', '..', 'renderer', 'mini-island.html');

const defaultDeps = {
  premium: () => require('../edition').isPremiumEdition(),
  settings: () => require('../state').state.settings || {},
  expanded: () => require('../state').state.isExpanded === true,
  electron: () => require('electron'),
  window: () => require('../window'),
  music: () => { try { return require('../music').getMusicState(); } catch { return null; } },
  pomodoro: () => { try { return require('../pomodoro').getPomodoroState(); } catch { return null; } },
};
let deps = { ...defaultDeps };
const d = () => deps;

let followTimer = null;
let followMemo = null;
let miniTimer = null;
const minis = new Map(); // displayId -> { win, ready }
let listening = false;

function mode() {
  return d().premium() ? core.cleanScreenMode(d().settings().screenMode) : 'fixed';
}

function currentDisplayId() {
  try { return String(d().window().getTargetDisplay().id); } catch { return ''; }
}

function moveIslandTo(id) {
  try { return d().window().setDisplayOverride(id); } catch { return false; }
}

// --- Sigue al ratón ---
function followTick() {
  const { screen } = d().electron();
  const step = core.followStep(followMemo, {
    displays: screen.getAllDisplays(), point: screen.getCursorScreenPoint(), currentId: currentDisplayId(), expanded: d().expanded(),
  });
  followMemo = step.memo;
  if (step.moveTo) moveIslandTo(step.moveTo);
}

// --- Mini islas ---
function createMini(display) {
  const { BrowserWindow } = d().electron();
  const { protectNavigation } = require('../window-security');
  const win = new BrowserWindow({
    ...core.miniBounds(display), show: false, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, backgroundColor: '#00000000',
    title: 'Mini isla de Michi',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: true },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  protectNavigation(win.webContents);
  const id = String(display.id);
  const entry = { win, ready: win.loadFile(PAGE).then(() => true, () => false) };
  // Pulsar la mini isla trae aquí la isla principal.
  win.on('focus', () => {
    if (mode() !== 'all') return;
    moveIslandTo(id);
    syncMinis();
  });
  win.on('closed', () => minis.delete(id));
  minis.set(id, entry);
  void entry.ready.then(ok => { if (ok && !win.isDestroyed()) { pushState(entry); win.showInactive(); } });
  return entry;
}

function pushState(entry) {
  if (!entry || entry.win.isDestroyed()) return;
  const payload = core.miniState({ now: new Date(), hour12: d().settings().hour12 === true, music: d().music()?.status === 'none' ? null : d().music(), pomodoro: d().pomodoro() });
  void entry.win.webContents.executeJavaScript(`window.setMini(${JSON.stringify(payload)})`).catch(() => {});
}

function closeMinis() {
  for (const { win } of minis.values()) { if (!win.isDestroyed()) win.destroy(); }
  minis.clear();
}

function syncMinis() {
  if (mode() !== 'all') { closeMinis(); return; }
  const { screen } = d().electron();
  const wanted = core.miniDisplays(screen.getAllDisplays(), currentDisplayId());
  const wantedIds = new Set(wanted.map(display => String(display.id)));
  for (const [id, entry] of minis) {
    if (!wantedIds.has(id)) { if (!entry.win.isDestroyed()) entry.win.destroy(); minis.delete(id); }
  }
  for (const display of wanted) {
    const id = String(display.id);
    const entry = minis.get(id);
    if (!entry) createMini(display);
    else if (!entry.win.isDestroyed()) entry.win.setBounds(core.miniBounds(display));
  }
}

function tickMinis() {
  for (const entry of minis.values()) pushState(entry);
}

function onDisplaysChanged() {
  if (mode() === 'fixed') return;
  syncMinis();
}

let licenseHooked = false;
function start() {
  if (!licenseHooked) {
    licenseHooked = true;
    // La prueba o la licencia pueden empezar o terminar con Michi abierto.
    try { require('../license').onChange(() => start()); } catch {}
  }
  stop();
  const current = mode();
  if (current === 'fixed') { moveIslandTo(null); return; }
  if (!listening) {
    const { screen } = d().electron();
    screen.on('display-added', onDisplaysChanged);
    screen.on('display-removed', onDisplaysChanged);
    screen.on('display-metrics-changed', onDisplaysChanged);
    listening = true;
  }
  if (current === 'follow') {
    followTimer = setInterval(followTick, core.FOLLOW_POLL_MS);
    followTimer.unref?.();
  } else {
    moveIslandTo(null);
    syncMinis();
    miniTimer = setInterval(tickMinis, 1000);
    miniTimer.unref?.();
  }
}

function stop() {
  clearInterval(followTimer);
  clearInterval(miniTimer);
  followTimer = null;
  miniTimer = null;
  followMemo = null;
  closeMinis();
}

function describe() {
  let count = 1;
  try { count = d().electron().screen.getAllDisplays().length; } catch {}
  return { premium: d().premium(), mode: mode(), displays: count, minis: minis.size };
}

function configureForTests(overrides) {
  deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps };
}

module.exports = { startScreens: start, stopScreens: stop, syncScreens: start, describe, moveIslandTo, configureForTests };
