// =============================================================================
//  main/claude-modelos.js — Los modelos de Claude, siempre los últimos
// -----------------------------------------------------------------------------
//  A Claude Code se le pasa el nombre corto («sonnet», «opus»…), que siempre
//  apunta al último: así no hay que cambiar Michi cada vez que sale uno.
//  https://code.claude.com/docs/en/model-config
//  La versión que se enseña es la que dijo Claude Code en su última respuesta; la
//  de aquí es solo para antes de la primera.
// =============================================================================

'use strict';

const { state } = require('./state');
const { saveSetting } = require('./config');

const NAMES = Object.freeze({ sonnet: 'Sonnet 5.6', opus: 'Opus 5.6', haiku: 'Haiku 5.5', fable: 'Fable 5.2' });

/** 'claude-sonnet-5-6' → 'Sonnet 5.6', solo si es de esa familia (Claude Code puede responder con otro). */
function nameOf(alias, id) {
  const match = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?(?:\[.*\])?$/.exec(String(id || ''));
  if (!match || match[1] !== alias || !Object.hasOwn(NAMES, alias)) return '';
  return `${NAMES[alias].split(' ')[0]} ${match[2]}${match[3] ? `.${match[3]}` : ''}`;
}

function getNames() {
  const seen = state.settings?.claudeSeen || {};
  return Object.fromEntries(Object.keys(NAMES).map((alias) => [alias, nameOf(alias, seen[alias]) || NAMES[alias]]));
}

/** Lo que contestó Claude Code: «sonnet» era este modelo. Devuelve si cambió. */
function learn(alias, id) {
  if (!nameOf(alias, id) || state.settings.claudeSeen?.[alias] === id) return false;
  state.settings.claudeSeen = { ...state.settings.claudeSeen, [alias]: id };
  saveSetting('claudeSeen', state.settings.claudeSeen);
  return true;
}

module.exports = { NAMES, nameOf, getNames, learn };
