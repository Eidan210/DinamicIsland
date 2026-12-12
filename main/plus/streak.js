'use strict';

// =============================================================================
//  main/plus/streak.js — Racha de estudio (Premium)
// -----------------------------------------------------------------------------
//  Cada minuto mira tus minutos de Focus de hoy: al cumplir la meta celebra la
//  racha en la isla y, si a la hora del recordatorio aún no la cumples y hay
//  racha que perder, te avisa una vez. Nada se manda fuera de tu PC.
// =============================================================================

const core = require('./streak-core');

const defaultDeps = {
  premium: () => require('../edition').isPremiumEdition(),
  settings: () => require('../state').state.settings || {},
  history: () => { try { return require('../focus-stats').getFocusStats().history || {}; } catch { return {}; } },
  addNotice: notice => require('../notices').addNotice(notice),
  sendToRenderer: (channel, data) => require('../bridge').sendToRenderer(channel, data),
  now: () => new Date(),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: id => clearInterval(id),
};
let deps = { ...defaultDeps };
const d = () => deps;

let timer = null;
let memo = { day: '', done: null, reminded: '' };

function enabled() {
  return d().premium() && d().settings().studyStreak !== false;
}

function describe() {
  const settings = d().settings();
  const view = core.computeStreak(d().history(), d().now(), settings.streakGoalMinutes);
  return { premium: d().premium(), enabled: enabled(), reminderHour: core.cleanHour(settings.streakReminderHour), ...view };
}

function tick() {
  if (!enabled()) return null;
  const now = d().now();
  const settings = d().settings();
  const view = core.computeStreak(d().history(), now, settings.streakGoalMinutes);
  const today = core.dayKey(now);
  if (memo.day !== today) memo = { day: today, done: view.todayDone, reminded: memo.reminded };
  else if (memo.done === false && view.todayDone) {
    memo.done = true;
    d().addNotice(core.celebrateNotice(view));
    d().sendToRenderer('plus:streak', describe());
  }
  if (core.reminderDue(view, now, settings.streakReminderHour, memo.reminded)) {
    memo.reminded = today;
    d().addNotice(core.reminderNotice(view));
  }
  return view;
}

function start() {
  stop();
  if (!enabled()) return;
  memo = { day: '', done: null, reminded: memo.reminded };
  tick();
  timer = d().setInterval(tick, 60_000);
  timer?.unref?.();
}

function stop() {
  if (timer) d().clearInterval(timer);
  timer = null;
}

function configureForTests(overrides) {
  stop();
  memo = { day: '', done: null, reminded: '' };
  deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps };
}

module.exports = { startStreak: start, stopStreak: stop, syncStreak: start, describe, tick, configureForTests };
