// =============================================================================
//  main/plus/automations.js — Automatizaciones (Premium)
// -----------------------------------------------------------------------------
//  Escucha los disparadores (la app de delante, el reloj, el cargador, el modo
//  gamer y el arranque) y ejecuta las acciones de las reglas que guardaste en
//  Casa › Funciones Premium. Las reglas se guardan en settings.json
//  («automations») y se validan en automations-core.js.
// =============================================================================

'use strict';

const core = require('./automations-core');

let deps = null;
function defaultDeps() {
  const { powerMonitor, shell } = require('electron');
  const { state } = require('../state');
  const helper = require('../helper');
  return {
    now: () => Date.now(),
    clock: () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; },
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    onForeground: (fn) => {
      helper.onHelperMessage('foreground', fn);
      helper.onHelperStatus((status) => { if (status === 'ok') helper.sendToHelper('foreground on'); });
      if (helper.getHelperStatus() === 'ok') helper.sendToHelper('foreground on');
    },
    onPower: (fn) => {
      powerMonitor.on('on-ac', () => fn('on'));
      powerMonitor.on('on-battery', () => fn('off'));
    },
    onGameStart: (fn) => require('./gamer').onGameStart(fn),
    actions: {
      focus: () => { const p = require('../pomodoro'); if (!p.isPomodoroRunning()) p.startPomodoro(); },
      volume: (value) => require('./controls').setMasterVolume(value),
      mute: () => require('./controls').setMasterMute(true),
      music: (value) => require('../music').sendMediaCommand(value),
      notice: (value) => require('../notices').addNotice({ key: `auto:${value}`, kind: 'auto', variant: 'notch-drop', tone: 'info', title: 'Recordatorio', text: value, alert: true }),
      open: (value) => shell.openExternal(value),
    },
    saveSettings: (values) => require('../config').saveSettings(values),
    setInterval, clearInterval,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

const fired = new Map();
let timer = null;
let lastApp = '';
let lastMinute = '';
let listening = false;

function rules() {
  return core.normalizeRules(d().settings().automations);
}

/** Lanza las reglas que encajan con un evento. Devuelve las que corrieron. */
function trigger(type, value = '') {
  if (!d().premium()) return [];
  const due = core.match(rules(), { type, value }, { now: d().now(), fired });
  for (const rule of due) {
    try {
      const result = d().actions[rule.do.type]?.(rule.do.value);
      result?.catch?.(() => {});
    } catch (err) {
      console.warn(`[automatizaciones] «${core.describeRule(rule)}» falló: ${err.message}`);
    }
  }
  return due;
}

function onForeground(message) {
  const app = typeof message?.rawName === 'string' ? message.rawName.replace(/\.exe$/i, '').trim() : '';
  const friendly = typeof message?.appName === 'string' ? message.appName.trim() : '';
  if (!app || app === lastApp) return;
  lastApp = app;
  trigger('app', app);
  if (friendly && friendly.toLowerCase() !== app.toLowerCase()) trigger('app', friendly);
}

function everyMinute() {
  const minute = d().clock();
  if (minute === lastMinute) return;
  lastMinute = minute;
  trigger('time', minute);
}

function startAutomations() {
  if (timer) return;
  if (!listening) {
    listening = true;
    d().onForeground(onForeground);
    d().onPower((value) => trigger('charger', value));
    d().onGameStart(() => trigger('game'));
  }
  timer = d().setInterval(everyMinute, 20 * 1000);
  timer.unref?.();
  trigger('startup');
}

function stopAutomations() {
  if (timer) d().clearInterval(timer);
  timer = null;
}

function list() {
  return { premium: d().premium(), rules: rules().map((rule) => ({ ...rule, text: core.describeRule(rule) })) };
}

/** Guarda la lista entera (desde la Casa). */
function save(next) {
  const clean = core.normalizeRules(next);
  if (!d().saveSettings({ automations: clean })) return { ok: false, error: 'No se pudo guardar settings.json.' };
  return { ok: true, rules: clean.map((rule) => ({ ...rule, text: core.describeRule(rule) })) };
}

function configureForTests(next) {
  stopAutomations();
  deps = next;
  fired.clear();
  lastApp = '';
  lastMinute = '';
  listening = false;
}

module.exports = { startAutomations, stopAutomations, trigger, list, save, configureForTests, _internal: { onForeground, everyMinute } };
