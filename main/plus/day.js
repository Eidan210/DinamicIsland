// =============================================================================
//  main/plus/day.js — Historial de tu día (Premium)
// -----------------------------------------------------------------------------
//  Escucha el aviso «foreground» del WinHelper (solo el nombre de la app), suma
//  el tiempo cada 30 s si estás usando el PC y guarda el día en dia.json cada
//  5 min. A la hora elegida en la Casa, deja el resumen en la isla. La lógica,
//  en day-core.js. Nada sale del PC.
// =============================================================================

'use strict';

const core = require('./day-core');

let deps = null;
function defaultDeps() {
  const fs = require('node:fs');
  const path = require('node:path');
  const { app, powerMonitor } = require('electron');
  const { state } = require('../state');
  const helper = require('../helper');
  const file = () => path.join(app.getPath('userData'), 'dia.json');
  return {
    now: () => Date.now(),
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    locked: () => { try { return powerMonitor.getSystemIdleState(1) === 'locked'; } catch { return false; } },
    isGame: (name) => { try { return require('./gamer-core').isGame(name, require('../gaming').getGameNames()); } catch { return false; } },
    onForeground: (fn) => {
      helper.onHelperMessage('foreground', fn);
      helper.onHelperStatus((status) => { if (status === 'ok') { helper.sendToHelper('foreground on'); helper.sendToHelper('get-foreground'); } });
      if (helper.getHelperStatus() === 'ok') { helper.sendToHelper('foreground on'); helper.sendToHelper('get-foreground'); }
    },
    read: () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; } },
    write: (data) => {
      const target = file();
      fs.writeFileSync(`${target}.tmp`, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(`${target}.tmp`, target);
    },
    remove: () => { try { fs.rmSync(file(), { force: true }); } catch { } },
    addNotice: require('../notices').addNotice,
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
    timeline: () => require('./timeline'),
    setInterval, clearInterval,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

const TICK_MS = 30 * 1000;
const SAVE_EVERY = 10; // tics: 5 min

let state = null;
let timer = null;
let listening = false;
let ticks = 0;
let dirty = false;

function load() {
  if (!state) state = core.cleanStored(d().read(), d().now());
  return state;
}

function enabled() {
  return d().premium() && d().settings().dayHistory !== false;
}

function save() {
  if (!state || !dirty) return;
  dirty = false;
  try { d().write({ days: state.days, lastSummary: state.lastSummary }); } catch { }
}

function onForeground(message) {
  if (!timer) return;
  load().current = core.appOf(message);
}

function tick() {
  if (!enabled()) return;
  const now = d().now();
  const idle = d().locked() ? Infinity : d().idleSeconds();
  if (core.tick(load(), now, idle, { isGame: d().isGame }) > 0) dirty = true;
  noteTimeline(now, idle);
  const hour = Number(d().settings().daySummaryHour);
  if (core.shouldSummarize(state, now, hour)) {
    state.lastSummary = core.localDate(now);
    dirty = true;
    const summary = core.summarize(state.days[state.lastSummary]);
    d().addNotice({ key: 'plus:day', kind: 'summary', tone: 'info', variant: 'notch-drop', alert: true, title: 'Tu día', text: core.nightText(summary), detail: core.nightDetail(summary) });
  }
  if (++ticks % SAVE_EVERY === 0) {
    core.prune(state, now);
    save();
  }
}

/** Premium · línea de tiempo: la misma app de delante, con su tipo, en tramos. */
function noteTimeline(now, idle) {
  const current = state.current;
  const kind = current ? state.days[core.localDate(now)]?.apps?.[current.key]?.kind || '' : '';
  try { d().timeline()?.noteApp(current ? { ...current, kind } : null, idle < core.IDLE_LIMIT_S); } catch { }
}

/** Olvidar con un toque: quita de los totales el tiempo de los tramos olvidados. */
function subtract(items) {
  if (!Array.isArray(items) || !items.length) return;
  const days = load().days;
  for (const item of items) {
    const entry = days[item?.date]?.apps?.[item?.key];
    if (!entry) continue;
    entry.ms = Math.max(0, (Number(entry.ms) || 0) - Math.max(0, Number(item.ms) || 0));
    dirty = true;
  }
  save();
  d().send('plus:day', describe());
}

/** Lo que enseñan la isla y la Casa. */
function describe() {
  const now = d().now();
  const today = core.summarize(load().days[core.localDate(now)]);
  return {
    premium: d().premium(),
    enabled: d().settings().dayHistory !== false,
    hour: Number(d().settings().daySummaryHour) || 0,
    total: today.total,
    totalText: core.formatDuration(today.total),
    apps: today.apps.slice(0, 8).map(app => ({ ...app, text: core.formatDuration(app.ms) })),
    kinds: today.kinds.map(kind => ({ ...kind, text: core.formatDuration(kind.ms) })),
    week: core.week(state, now),
  };
}

function clearHistory() {
  const current = load().current;
  state = core.newState();
  state.current = current;
  state.lastTick = d().now();
  dirty = false;
  d().remove();
  d().send('plus:day', describe());
  return { ok: true };
}

function startDay() {
  if (timer) return;
  if (!listening) {
    listening = true;
    d().onForeground(onForeground);
  }
  load().lastTick = d().now();
  timer = d().setInterval(tick, TICK_MS);
  timer?.unref?.();
}

function stopDay() {
  if (timer) d().clearInterval(timer);
  timer = null;
  save();
}

function configureForTests(next) {
  deps = next;
  state = null;
  timer = null;
  listening = false;
  ticks = 0;
  dirty = false;
}

module.exports = { startDay, stopDay, describe, clearHistory, subtract, configureForTests, _internal: { tick, onForeground, save } };
