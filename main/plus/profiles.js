'use strict';

// Perfiles (Premium): aplica Clase, Gaming o Noche y vuelve a lo normal.
// Guarda en settings.json; el vigilante de config/ aplica el resto como siempre.

const core = require('./profiles-core');

const defaultDeps = {
  premium: () => require('../edition').isPremiumEdition(),
  settings: () => require('../state').state.settings || {},
  save: values => require('../config').saveSettings(values),
  validate: values => require('../config').validateSettings(values),
  setSettings: next => { require('../state').state.settings = next; },
  broadcast: settings => require('../bridge').sendToRenderer('settings:changed', settings),
  startFocus: () => {
    const pomodoro = require('../pomodoro');
    if (!pomodoro.isPomodoroRunning()) pomodoro.togglePomodoro();
  },
};
let deps = { ...defaultDeps };
const d = () => deps;

function describe() {
  return { premium: d().premium(), ...core.describeProfiles(d().settings().activeProfile) };
}

function commit(changes) {
  if (!d().save(changes)) return false;
  const next = d().validate({ ...d().settings(), ...changes });
  d().setSettings(next);
  d().broadcast(next);
  return true;
}

function apply(id) {
  if (!d().premium()) return { ok: false, error: 'Los perfiles son de Premium.' };
  const settings = d().settings();
  const profileId = core.cleanProfile(String(id || ''));
  if (profileId === 'none') return restore();
  if (settings.activeProfile === profileId) return { ok: true, ...describe() };
  const plan = core.planApply(settings, profileId, settings.profileRestore);
  if (!plan || !commit(plan.changes)) return { ok: false, error: 'No se pudieron guardar los ajustes.' };
  if (plan.startFocus) { try { d().startFocus(); } catch {} }
  return { ok: true, ...describe() };
}

function restore() {
  const settings = d().settings();
  if (core.cleanProfile(settings.activeProfile) === 'none') return { ok: true, ...describe() };
  if (!commit(core.planRestore(settings.profileRestore).changes)) return { ok: false, error: 'No se pudieron guardar los ajustes.' };
  return { ok: true, ...describe() };
}

function configureForTests(overrides) {
  deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps };
}

module.exports = { describe, apply, restore, configureForTests };
