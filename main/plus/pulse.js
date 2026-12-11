// =============================================================================
//  main/plus/pulse.js — La isla al ritmo de la música (Premium)
// -----------------------------------------------------------------------------
//  La isla avisa cuándo se ve la música (setWanted). Si toca, le pedimos al
//  WinHelper que escuche lo que suena ("pulse on") y le pasamos a la isla sus
//  cuadros (24 por segundo, solo mientras hay sonido). En cuanto deja de verse
//  la música, el ajuste se apaga o Notch se cierra: "pulse off".
//  El audio no sale del helper: aquí solo llegan seis números por cuadro.
// =============================================================================

'use strict';

const core = require('./pulse-core');

let deps = null;
function defaultDeps() {
  const { state } = require('../state');
  const helper = require('../helper');
  return {
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    platform: process.platform,
    helperReady: () => helper.getHelperStatus() === 'ok',
    sendToHelper: helper.sendToHelper,
    onHelperMessage: helper.onHelperMessage,
    onHelperStatus: helper.onHelperStatus,
    sendToRenderer: require('../bridge').sendToRenderer,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let wanted = false;
let listening = false;
let subscribed = false;

function subscribe() {
  if (subscribed) return;
  subscribed = true;
  d().onHelperMessage('pulse', onPulse);
  // El helper se reinició (se cuelga, se actualiza…): vuelve a empezar sin escuchar.
  d().onHelperStatus?.(status => {
    if (status !== 'ok') listening = false;
    sync();
  });
}

function sync() {
  const settings = d().settings();
  const next = core.shouldListen({
    wanted,
    premium: d().premium(),
    enabled: settings.musicPulse !== false,
    platform: d().platform,
    helperReady: d().helperReady(),
  });
  if (next === listening) return listening;
  listening = next;
  d().sendToHelper(next ? 'pulse on' : 'pulse off');
  if (!next) d().sendToRenderer('plus:pulse', { bands: [0, 0, 0, 0], level: 0, beat: false });
  return listening;
}

/** La isla dice si se ve la música (y por tanto si tiene sentido escuchar). */
function setWanted(value) {
  subscribe();
  wanted = value === true;
  return sync();
}

function onPulse(message) {
  if (!listening) return;
  if (message?.event === 'error') {
    listening = false;
    wanted = false;
    return;
  }
  const frame = core.cleanFrame(message);
  if (frame) d().sendToRenderer('plus:pulse', frame);
}

/** Al salir de Notch o al cambiar el ajuste. */
function stopPulse() {
  wanted = false;
  if (listening) {
    listening = false;
    try { d().sendToHelper('pulse off'); } catch { /* el helper ya se cerró */ }
  }
}

function configureForTests(fake) {
  deps = fake ? { ...fake } : null;
  wanted = false;
  listening = false;
  subscribed = false;
}

module.exports = { setWanted, sync, stopPulse, configureForTests, _internal: { onPulse, isListening: () => listening } };
