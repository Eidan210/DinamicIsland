'use strict';

// =============================================================================
//  main/plus/timeline.js — Línea de tiempo de tu día (Premium)
// -----------------------------------------------------------------------------
//  La alimentan el historial del día (la app de delante, cada 30 s), Focus,
//  tus tareas y el chat. Se guarda en linea.json, en este PC. «Olvidar la
//  última hora» también la quita del historial del día y de lo copiado.
// =============================================================================

const core = require('./timeline-core');

const SAVE_MS = 5 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function defaultDeps() {
  const fs = require('node:fs');
  const path = require('node:path');
  const file = () => path.join(require('electron').app.getPath('userData'), 'linea.json');
  return {
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    settings: () => require('../state').state.settings || {},
    read: () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; } },
    write: (data) => {
      const target = file();
      const temporary = `${target}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temporary, target);
    },
    remove: () => { try { fs.rmSync(file(), { force: true }); } catch { } },
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
    subtractDay: (items) => { try { require('./day').subtract(items); } catch { } },
    forgetClipsSince: (since) => { try { return require('../clipboard').forgetClipsSince(since); } catch { return 0; } },
    now: () => Date.now(),
  };
}

let deps = null;
let state = null;
let dirty = false;
let lastSave = 0;
const d = () => deps || (deps = defaultDeps());

function load() {
  if (!state) state = core.cleanStored(d().read(), d().now());
  return state;
}

function enabled() {
  return d().premium() && d().settings().timeline !== false;
}

function save(force = false) {
  if (!state || !dirty) return;
  const now = d().now();
  if (!force && now - lastSave < SAVE_MS) return;
  dirty = false;
  lastSave = now;
  core.prune(state, now);
  try {
    if (state.entries.length) d().write({ entries: state.entries });
    else d().remove();
  } catch { }
}

function describe(date) {
  const now = d().now();
  const list = core.days(load(), now);
  const today = core.localDate(now);
  const day = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : today;
  return {
    premium: d().premium(),
    enabled: d().settings().timeline !== false,
    date: day,
    days: list.some(item => item.date === today) ? list : [{ date: today, count: 0, label: 'Hoy' }, ...list],
    entries: core.forDay(state, day),
    total: state.entries.length,
  };
}

function changed() {
  d().send('plus:timeline', describe());
}

/** Lo llama el historial del día en cada tic. */
function noteApp(app, active) {
  if (!enabled()) return;
  if (core.noteApp(load(), app, d().now(), active)) { dirty = true; save(); }
}

/** Focus, tareas y chat. */
function note(kind, text) {
  if (!enabled()) return;
  if (!core.addEvent(load(), kind, text, d().now())) return;
  dirty = true;
  save(true);
  changed();
}

function apply(removed) {
  if (!removed.length) return 0;
  d().subtractDay(core.appTimeOf(removed));
  dirty = true;
  save(true);
  if (!state.entries.length) d().remove();
  changed();
  return removed.length;
}

function forget(id) {
  const removed = core.forget(load(), { id: String(id || '') });
  return { ok: removed.length > 0, view: removed.length ? (apply(removed), describe()) : describe() };
}

function forgetDay(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false };
  apply(core.forget(load(), { date }));
  return { ok: true, view: describe() };
}

/** Olvidar la última hora: línea de tiempo, tiempo por app de esa hora y lo que copiaste (menos lo fijado). */
function forgetLastHour() {
  const since = d().now() - HOUR_MS;
  const entries = apply(core.forget(load(), { since }));
  const clips = d().forgetClipsSince(since) || 0;
  return { ok: true, entries, clips, view: describe() };
}

function forgetAll() {
  const removed = core.forget(load(), { all: true });
  d().subtractDay(core.appTimeOf(removed));
  dirty = false;
  d().remove();
  changed();
  return { ok: true, view: describe() };
}

/** Lo que se ve en la línea de tiempo (los ratos de menos de 2 min en una app no cuentan). */
function count() {
  return load().entries.filter(entry => entry.kind !== 'app' || entry.end - entry.start >= core.MIN_APP_MS).length;
}

function stopTimeline() {
  save(true);
}

function configureForTests(overrides) {
  deps = overrides ? { ...defaultDeps(), ...overrides } : null;
  state = null;
  dirty = false;
  lastSave = 0;
}

module.exports = { describe, noteApp, note, forget, forgetDay, forgetLastHour, forgetAll, count, stopTimeline, configureForTests };
