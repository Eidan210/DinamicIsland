// =============================================================================
//  main/plus/meeting.js — Calendario en la isla (Premium)
// -----------------------------------------------------------------------------
//  Unos minutos antes de cada evento de tu Agenda, la isla enseña su nombre
//  con una cuenta atrás y, si es una videollamada, el botón «Unirse». Mira la
//  Agenda cada 15 s; la cuenta atrás la lleva la isla. La lógica, en
//  meeting-core.js.
// =============================================================================

'use strict';

const core = require('./meeting-core');

const TICK_MS = 15 * 1000;

let deps = null;
function defaultDeps() {
  return {
    now: () => Date.now(),
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    settings: () => require('../state').state.settings || {},
    events: () => { try { return require('../calendar').getCalendarState().events || []; } catch { return []; } },
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
    open: (url) => require('electron').shell.openExternal(url),
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let timer = null;
let current = null;
let lastKey = '';

function enabled() {
  return d().premium() && d().settings().meetingIsland !== false;
}

/** El evento de ahora (con su descripción), o null. */
function find() {
  if (!enabled()) return null;
  return core.pickEvent(d().events(), d().now(), { lead: d().settings().meetingLeadMinutes });
}

function tick() {
  current = find();
  const next = core.view(current);
  const key = next ? `${next.id}|${next.startMs}|${next.endMs}|${next.provider}|${next.title}` : '';
  if (key === lastKey) return next;
  lastKey = key;
  d().send('plus:meeting', next);
  return next;
}

function describe() {
  return { premium: d().premium(), enabled: enabled(), lead: core.cleanLead(d().settings().meetingLeadMinutes), event: core.view(find()) };
}

/** Abre la videollamada del evento que se ve en la isla. */
async function join(id) {
  if (!d().premium()) return { ok: false, error: 'Unirse desde la isla es parte de Michi Premium.' };
  const event = find();
  if (!event || String(event.id) !== String(id || '')) return { ok: false, error: 'Ese evento ya no está en la isla.' };
  const link = core.findJoinLink(event.location, event.description, event.url);
  const url = link ? core.safeJoinUrl(link.url) : '';
  if (!url) return { ok: false, error: 'Este evento no tiene enlace de videollamada.' };
  await d().open(url);
  return { ok: true, provider: link.provider };
}

function startMeeting() {
  if (timer) return;
  tick();
  timer = setInterval(tick, TICK_MS);
  timer.unref?.();
}

function stopMeeting() {
  clearInterval(timer);
  timer = null;
  lastKey = '';
  current = null;
}

function configureForTests(overrides) {
  stopMeeting();
  deps = overrides ? { ...defaultDeps(), ...overrides } : null;
}

module.exports = { tick, describe, join, startMeeting, stopMeeting, configureForTests, _current: () => current };
