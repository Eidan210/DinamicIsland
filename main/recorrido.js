// =============================================================================
//  main/recorrido.js — El recorrido de Michi Premium (parte de Electron)
// -----------------------------------------------------------------------------
//  Lo que se ve está en renderer/modules/recorrido.js. Aquí vive lo que tiene que
//  seguir aunque la isla se cierre:
//    • las descargas que empezaste en el recorrido (dictado e IA local), por qué
//      se pararon y el aviso «Tu IA ya está lista»;
//    • si el PC tiene tarjeta gráfica dedicada (para avisar de que irá más lento);
//    • que el panel no se cierre al hacer clic fuera mientras pruebas algo (hold);
//    • volver al recorrido cuando terminas de probar (back);
//    • el aviso «Ya eres Premium», una sola vez, a quien ya usaba Michi.
//  Nada se descarga sin que lo pidas.
// =============================================================================

'use strict';

const OFFER_MS = 30_000; // al abrir Michi van primero el saludo y el aviso de tu día
const AGAIN_MS = 60_000; // ocupado, en un juego o lejos del PC: el aviso sale una sola vez, así que espera
const NET = /ENOTFOUND|ECONN|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|ERR_INTERNET|ERR_NAME|fetch failed|se cortó|tardó demasiado|dejó de responder|Revisa tu conexión|quedó incompleta/i;

/** ¿Se paró por la conexión? Entonces se dice «No hay internet» y no un error raro. */
const isNetError = (message) => NET.test(String(message || ''));

/** «Control+Alt+I» → «Ctrl Alt I», para el aviso. */
const spoken = (accelerator) => String(accelerator || '').split('+').filter(Boolean)
  .map((key) => ({ Control: 'Ctrl', CommandOrControl: 'Ctrl', Super: 'Win', Shift: 'Mayús', Space: 'Espacio' }[key] || key)).join(' ');

function createTour(deps) {
  const jobs = {}; // 'voice' y 'local': { running, error }
  let card = null; // null: aún no se sabe
  let asking = null;
  let received = 0; // por dónde iba la IA: si se corta, sigue desde ahí
  let showing = '';
  let offerTimer = null;

  const text = (value) => String(value || '').slice(0, 160);
  const failure = (job) => (job?.error ? { error: text(job.error), net: isNetError(job.error) } : {});

  function getState() {
    const voice = deps.voice().getVoiceStatus(), local = deps.localAi().getState();
    if (local.phase === 'downloading') received = Math.max(0, Number(local.received) || 0);
    const localError = local.phase === 'error' ? local.error : jobs.local?.error;
    return {
      premium: deps.premium(),
      voice: {
        ready: voice.modelAvailable === true,
        ...(voice.downloading ? { phase: voice.downloading.phase, percent: voice.downloading.percent } : {}),
        ...(voice.modelAvailable || voice.downloading ? {} : failure(jobs.voice)),
        micAllowed: voice.micAllowed !== false,
      },
      local: {
        ready: local.phase === 'ready', missing: local.phase === 'unavailable', total: Number(local.total) || 0,
        ...(local.phase === 'downloading' ? { phase: local.verifying ? 'verify' : 'download', received } : {}),
        ...(localError && !['ready', 'downloading'].includes(local.phase) ? { ...failure({ error: localError }), received } : {}),
      },
      card,
    };
  }

  const tell = () => deps.send('tour:state', getState());

  /** Se le pregunta al motor una sola vez; puede tardar unos segundos. */
  function findCard() {
    asking ??= Promise.resolve(deps.localAi().hasCard()).then((found) => { card = found === true; tell(); }, () => { card = false; tell(); });
    return asking;
  }

  async function run(name, work) {
    if (jobs[name]?.running) return;
    const job = jobs[name] = { running: true, error: '' };
    let result;
    try { result = await work(); } catch (error) { result = { ok: false, error: error?.message }; }
    job.running = false;
    if (!result?.ok && result?.error !== 'download_in_progress') job.error = result?.error || 'La descarga se detuvo.';
    tell();
    if (name === 'local' && result?.ok) ready();
  }

  /** Empieza lo que elegiste. Sigue aunque cierres el recorrido. */
  function download(want = {}) {
    const { voice, local } = getState();
    if (want.voice === true && !voice.ready && !voice.phase) void run('voice', () => deps.voice().downloadModel());
    if (want.local === true && !local.ready && !local.phase && !local.missing) {
      void run('local', async () => {
        const result = await deps.localAi().download();
        return result?.ok ? result : { ok: false, error: deps.localAi().getState().error };
      });
    }
    tell();
    return getState();
  }

  /** Terminó de bajar y no estás en el recorrido: Michi te lo cuenta. */
  function ready() {
    if (showing) return;
    const keys = spoken(deps.settings().aiShortcut);
    deps.notice({ key: 'tour-local', kind: 'info', tone: 'success', alert: true, title: 'Tu IA ya está lista', text: keys ? `Pruébala con ${keys}` : 'Pruébala cuando quieras' });
  }

  /** La isla dice qué paso se ve ('' = ninguno) y si el panel debe aguantar un clic fuera. */
  function show(view, hold) {
    if (view === 'bienvenida') { void findCard(); return; } // aún no se ve: solo se adelanta lo que tarda
    showing = String(view || '').slice(0, 20);
    deps.hold(Boolean(showing) && hold === true);
    if (!showing) return;
    void findCard();
    deps.clearNotice('premium-tour');
    if (deps.settings().premiumTourDone !== true) deps.save('premiumTourDone', true);
  }

  /** Terminaste de probar algo: se cierra lo que quede y vuelve el panel, con el recorrido. */
  function back() {
    deps.clearNotice('voice-mic-denied'); // el recorrido ya lo explica
    deps.expand();
    deps.closeQuick();
    deps.voice().cancelVoice();
    return true;
  }

  /** Quien ya usaba Michi y ahora tiene Premium: un aviso, una vez. Nunca se abre solo. */
  function offer() {
    const settings = deps.settings();
    if (!deps.premium() || settings.premiumTourDone === true || settings.welcomeDone === false || showing) return false;
    if (deps.busy()) { later(AGAIN_MS); return false; }
    deps.save('premiumTourDone', true);
    deps.notice({
      key: 'premium-tour', kind: 'info', tone: 'success', alert: true, title: 'Ya eres Premium', text: '¿Te enseño lo nuevo?',
      actions: [{ type: 'tour-later', label: 'Luego' }, { type: 'tour-start', label: 'Empezar' }],
    });
    return true;
  }

  function later(ms = OFFER_MS) {
    clearTimeout(offerTimer);
    offerTimer = setTimeout(offer, ms);
    offerTimer.unref?.();
  }

  function start() {
    deps.clearNotice('premium-tour');
    deps.send('tour:show');
    deps.expand();
    return { ok: true };
  }

  return { getState, download, show, back, offer, later, start, dismiss: () => { deps.clearNotice('premium-tour'); return { ok: true }; } };
}

let tour = null;
function getTour() {
  tour ??= createTour({
    settings: () => require('./state').state.settings || {},
    save: (key, value) => {
      const { state } = require('./state');
      if (state.settings) state.settings[key] = value;
      require('./config').saveSetting(key, value);
      require('./bridge').sendToRenderer('settings:changed', state.settings);
    },
    premium: () => require('./edition').isPremiumEdition(),
    voice: () => require('./voice'),
    localAi: () => require('./local-ai').getLocalAi(),
    busy: () => {
      const { state } = require('./state');
      return Boolean(state.isExpanded || state.aiQuickOpen || state.isPaused || state.fullscreenHidden || require('./idle').isSleeping());
    },
    send: (channel, data) => require('./bridge').sendToRenderer(channel, data),
    notice: (notice) => require('./notices').addNotice(notice),
    clearNotice: (key) => require('./notices').clearNotice(key),
    expand: () => require('./window').setExpanded(true),
    hold: (value) => { require('./state').state.tourHold = value; },
    closeQuick: () => { if (require('./state').state.aiQuickOpen) require('./ai-quick').closeAiQuick({ restoreFocus: false }); },
  });
  return tour;
}

/** Al abrir Michi, y también si la licencia se activa con Michi abierto. */
function initTour() {
  const { isPremiumEdition } = require('./edition');
  let had = isPremiumEdition();
  getTour().later();
  try {
    require('./license').onChange(() => {
      const has = isPremiumEdition();
      if (has && !had) getTour().later(1500); // la acabas de activar
      had = has;
    });
  } catch {}
}

module.exports = { createTour, getTour, initTour, isNetError, spoken };
