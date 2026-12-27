// =============================================================================
//  main/plus/summary.js — Resumen al encender (Premium)
// -----------------------------------------------------------------------------
//  La primera vez que Notch arranca cada día (o el PC despierta en un día
//  nuevo), espera a que pase el saludo y enseña en la isla el tiempo, la agenda
//  de hoy y las tareas pendientes. Guarda la fecha del último en resumen.json.
// =============================================================================

'use strict';

const core = require('./summary-core');

let deps = null;
function defaultDeps() {
  const { app, powerMonitor } = require('electron');
  const fs = require('node:fs');
  const path = require('node:path');
  const { state } = require('../state');
  const file = () => path.join(app.getPath('userData'), 'resumen.json');
  return {
    now: () => new Date(),
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    readLast: () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')).date || ''; } catch { return ''; } },
    writeLast: date => { try { fs.writeFileSync(file(), JSON.stringify({ date })); } catch {} },
    weather: () => require('../weather').getWeather().catch(() => null),
    events: () => { try { return require('../calendar').getCalendarState().events; } catch { return []; } },
    tasks: () => { try { return require('../tasks').getTasksState().tasks; } catch { return []; } },
    addNotice: require('../notices').addNotice,
    onResume: listener => powerMonitor.on('resume', listener),
    setTimeout,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let started = false;

async function showIfDue({ force = false } = {}) {
  if (!d().premium() || d().settings().startupSummary === false) return null;
  const now = d().now();
  if (!force && !core.shouldShow({ lastDate: d().readLast(), now })) return null;
  d().writeLast(core.localDate(now));
  const weather = await d().weather();
  const summary = core.buildSummary({ now, weather, events: d().events(), tasks: d().tasks() });
  d().addNotice({ key: 'summary:today', kind: 'summary', variant: 'notch-drop', tone: 'info', alert: true, title: summary.title, text: summary.text, detail: summary.detail });
  return summary;
}

function startSummary() {
  if (started) return;
  started = true;
  // Después del saludo de arranque y de que la agenda y las tareas se carguen.
  const timer = d().setTimeout(() => { void showIfDue(); }, 9000);
  timer?.unref?.();
  d().onResume(() => { const t = d().setTimeout(() => { void showIfDue(); }, 6000); t?.unref?.(); });
}

function configureForTests(next) {
  deps = next;
  started = false;
}

module.exports = { startSummary, showIfDue, configureForTests };
