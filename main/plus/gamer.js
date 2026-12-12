// =============================================================================
//  main/plus/gamer.js — Modo gamer (Premium)
// -----------------------------------------------------------------------------
//  Sabe qué app está delante (el mismo aviso «foreground» del WinHelper que usa
//  Gaming) y si hay algo a pantalla completa. Mientras juegas guarda los avisos
//  sin bajarlos a la isla; al terminar enseña uno con el resumen. También cuenta
//  el tiempo de juego del día y, si lo pides, avisa al pasar tu límite.
//  Las reglas viven en gamer-core.js.
// =============================================================================

'use strict';

const core = require('./gamer-core');

let deps = null;
function defaultDeps() {
  const { state } = require('../state');
  const helper = require('../helper');
  const notices = require('../notices');
  return {
    now: () => Date.now(),
    day: () => require('./xp-core').dayKey(new Date()),
    settings: () => state.settings || {},
    fullscreen: () => Boolean(state.fullscreenHidden),
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    extraGames: () => { try { return require('../gaming').getGameNames(); } catch { return []; } },
    onForeground: (fn) => {
      helper.onHelperMessage('foreground', fn);
      helper.onHelperStatus((status) => { if (status === 'ok') helper.sendToHelper('foreground on'); });
      if (helper.getHelperStatus() === 'ok') helper.sendToHelper('foreground on');
    },
    setNoticeFilter: notices.setNoticeFilter,
    addNotice: notices.addNotice,
    setInterval, clearInterval,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let session = core.newSession();
let foreground = { raw: '', name: '' };
let totals = null;
let timer = null;
let lastTick = 0;
const startListeners = [];
let listening = false;

function enabled() {
  return d().premium() && d().settings().gamerMode !== false;
}

function currentGame() {
  return core.isGame(foreground.raw, d().extraGames()) ? (foreground.name || foreground.raw) : '';
}

function tick() {
  const now = d().now();
  const game = currentGame();
  const result = core.step(session, { now, enabled: enabled(), game, fullscreen: d().fullscreen() });
  if (result.started) for (const fn of startListeners) { try { fn(session.game || game); } catch { } }
  if (result.ended && result.summary) {
    d().addNotice({ key: 'gamer:summary', kind: 'gamer', variant: 'notch-drop', tone: 'info', ...result.summary, alert: true });
  }
  // Tiempo de juego: solo cuenta con un juego conocido delante.
  if (game && lastTick) {
    totals = core.addPlaytime(totals, d().day(), Math.min(1, (now - lastTick) / 60000));
    const limit = Number(d().settings().gamerLimitMinutes) || 0;
    if (enabled() && core.limitReached(totals, limit)) {
      totals.warned = true;
      d().addNotice({ key: 'gamer:limit', kind: 'gamer', variant: 'notch-drop', tone: 'warning', ...core.limitMessage(limit), alert: true });
    }
  }
  lastTick = now;
  return result;
}

function onForeground(message) {
  foreground = {
    raw: core.procName(message?.rawName),
    name: typeof message?.appName === 'string' ? message.appName.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60) : '',
  };
  tick();
}

function startGamer() {
  if (timer) return;
  if (!listening) {
    listening = true;
    d().onForeground(onForeground);
  }
  d().setNoticeFilter((notice) => {
    if (!core.shouldHold(notice, session)) return '';
    core.hold(session, notice);
    return 'hold';
  });
  timer = d().setInterval(tick, 15 * 1000);
  timer.unref?.();
}

function stopGamer() {
  if (timer) d().clearInterval(timer);
  timer = null;
  d().setNoticeFilter(null);
}

/** Automatizaciones: «al empezar a jugar…». */
function onGameStart(fn) {
  if (typeof fn === 'function') startListeners.push(fn);
}

function isPlaying() {
  return session.active;
}

function configureForTests(next) {
  stopGamer();
  deps = next;
  session = core.newSession();
  foreground = { raw: '', name: '' };
  totals = null;
  lastTick = 0;
  listening = false;
  startListeners.length = 0;
}

module.exports = { startGamer, stopGamer, onGameStart, isPlaying, configureForTests, _internal: { tick, onForeground, session: () => session } };
