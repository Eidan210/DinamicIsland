'use strict';

// =============================================================================
//  main/plus/widgets.js — Widgets en el escritorio (Premium)
// -----------------------------------------------------------------------------
//  Una ventana sin marco, transparente y sin icono en la barra de tareas, en
//  una esquina de la pantalla de la isla. No está siempre encima: tus
//  ventanas la tapan, como un widget del escritorio. No tiene preload ni
//  puede mandar nada: recibe el texto ya limpio como JSON (igual que la mini
//  isla y los subtítulos).
// =============================================================================

const path = require('node:path');
const core = require('./widgets-core');

const PAGE = path.join(__dirname, '..', '..', 'renderer', 'desktop-widgets.html');
const WEATHER_MS = 10 * 60_000;

const defaultDeps = {
  premium: () => require('../edition').isPremiumEdition(),
  settings: () => require('../state').state.settings || {},
  electron: () => require('electron'),
  display: () => { try { return require('../window').getTargetDisplay(); } catch { return require('electron').screen.getPrimaryDisplay(); } },
  music: () => { try { return require('../music').getMusicState(); } catch { return null; } },
  pomodoro: () => { try { return require('../pomodoro').getPomodoroState(); } catch { return null; } },
  tasks: () => { try { return require('../tasks').getTasksState(); } catch { return null; } },
  weather: () => require('../weather').getWeather().catch(() => null),
};
let deps = { ...defaultDeps };
const d = () => deps;

let win = null;
let ready = null;
let timer = null;
let weather = null;
let weatherAt = 0;
let hooked = false;

function wanted() {
  const settings = d().settings();
  return d().premium() && settings.desktopWidgets === true && core.cleanItems(settings.desktopWidgetItems).length > 0;
}

function bounds() {
  const settings = d().settings();
  return core.widgetBounds(d().display()?.workArea, settings.desktopWidgetCorner, settings.desktopWidgetItems);
}

function view() {
  const settings = d().settings();
  return core.widgetsView({
    items: settings.desktopWidgetItems, now: new Date(), hour12: settings.hour12 === true,
    weather, tasks: d().tasks(), music: d().music(), pomodoro: d().pomodoro(), scenes: settings.weatherScenes !== false,
  });
}

async function refreshWeather(force = false) {
  if (!force && Date.now() - weatherAt < WEATHER_MS) return;
  weatherAt = Date.now();
  try { weather = await d().weather(); } catch { weather = null; }
}

/** El clima cambió (otra ciudad, o uno más nuevo): se pinta ya. */
function onWeather(next) {
  if (!win) return;
  weather = next;
  weatherAt = Date.now();
  push();
}

// Lo último que se pintó: el temporizador pasa cada 5 s, pero casi siempre nada cambió
// (la hora va por minutos). Así la ventana no vuelve a pintar lo mismo 12 veces por minuto.
let lastSent = '';

function push() {
  if (!win || win.isDestroyed()) return;
  const json = JSON.stringify(view());
  if (json === lastSent) return;
  lastSent = json;
  void win.webContents.executeJavaScript(`window.setWidgets(${json})`).catch(() => { lastSent = ''; });
}

function create() {
  const { BrowserWindow } = d().electron();
  const { protectNavigation } = require('../window-security');
  win = new BrowserWindow({
    ...bounds(), show: false, frame: false, transparent: true, resizable: false, movable: false, focusable: false,
    minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: false, hasShadow: false, backgroundColor: '#00000000',
    title: 'Widgets de Michi',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: true },
  });
  protectNavigation(win.webContents);
  lastSent = '';
  win.on('closed', () => { win = null; ready = null; lastSent = ''; });
  ready = win.loadFile(PAGE).then(() => true, () => false);
  void ready.then(async (ok) => {
    if (!ok || !win || win.isDestroyed()) return;
    await refreshWeather(true);
    push();
    win.showInactive();
  });
}

function sync() {
  if (!hooked) {
    hooked = true;
    try { require('../license').onChange(() => sync()); } catch {}
  }
  if (!wanted()) return stop();
  if (!win || win.isDestroyed()) create();
  else { win.setBounds(bounds()); push(); }
  if (!timer) {
    // Cada 5 s basta: la hora cambia por minutos y el Focus no necesita más.
    timer = setInterval(() => { void refreshWeather().then(push); }, 5000);
    timer.unref?.();
  }
}

function stop() {
  clearInterval(timer);
  timer = null;
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
  ready = null;
}

function describe() {
  return { premium: d().premium(), on: Boolean(win && !win.isDestroyed()), items: core.cleanItems(d().settings().desktopWidgetItems) };
}

function configureForTests(overrides) {
  stop();
  weather = null;
  weatherAt = 0;
  deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps };
}

module.exports = { startWidgets: sync, stopWidgets: stop, syncWidgets: sync, onWeather, describe, configureForTests, _internal: { view, bounds } };
