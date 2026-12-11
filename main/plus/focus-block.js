// =============================================================================
//  main/plus/focus-block.js — Focus con bloqueo (Premium)
// -----------------------------------------------------------------------------
//  Escucha la ventana en primer plano que ya manda el WinHelper ("foreground")
//  y, si hay un bloque de Focus en marcha y la app o la página están en tu
//  lista, la minimiza ("window minimize") y avisa en la isla. No cierra nada:
//  lo que tenías abierto sigue ahí cuando termina el bloque.
// =============================================================================

'use strict';

const core = require('./focus-block-core');

let deps = null;
function defaultDeps() {
  const { state } = require('../state');
  const helper = require('../helper');
  return {
    now: () => Date.now(),
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    pomodoro: () => { try { return require('../pomodoro').getPomodoroState(); } catch { return null; } },
    sendToHelper: helper.sendToHelper,
    onHelperMessage: helper.onHelperMessage,
    onHelperStatus: helper.onHelperStatus,
    addNotice: require('../notices').addNotice,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let started = false;
let lastAction = 0;
let blockedCount = 0;
let sessionEndsAt = null;

function lists() {
  const settings = d().settings();
  return {
    apps: core.parseApps(settings.focusBlockApps),
    sites: core.parseSites(settings.focusBlockSites ?? core.DEFAULT_SITES),
  };
}

function onForeground(message) {
  if (!message || typeof message !== 'object') return null;
  if (!d().premium() || d().settings().focusBlock !== true) return null;
  const pomodoro = d().pomodoro();
  if (!core.focusActive(pomodoro)) return null;
  const hit = core.matchBlocked(message, lists());
  if (!hit) return null;
  const now = d().now();
  if (now - lastAction < 1500) return hit; // la misma ventana avisa varias veces seguidas
  lastAction = now;
  if (pomodoro.endsAt !== sessionEndsAt) { sessionEndsAt = pomodoro.endsAt; blockedCount = 0; }
  blockedCount++;
  d().sendToHelper('window minimize');
  const until = pomodoro.endsAt ? new Date(pomodoro.endsAt).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) : '';
  d().addNotice({
    key: 'focus:block', kind: 'pomodoro', tone: 'warning', alert: true,
    title: `${hit.name} está en pausa`,
    text: until ? `Sigue en Focus hasta las ${until}` : 'Sigue en Focus',
  });
  return hit;
}

function startFocusBlock() {
  if (started) return;
  started = true;
  d().onHelperMessage('foreground', onForeground);
  d().sendToHelper('foreground on');
  d().onHelperStatus?.(status => { if (status === 'ok') d().sendToHelper('foreground on'); });
}

function blockedThisSession() {
  return blockedCount;
}

function configureForTests(next) {
  deps = next;
  started = false;
  lastAction = 0;
  blockedCount = 0;
  sessionEndsAt = null;
}

module.exports = { startFocusBlock, blockedThisSession, configureForTests, _internal: { onForeground } };
