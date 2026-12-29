// =============================================================================
//  main/ia-conexion.js — «Conectar» de ChatGPT, Antigravity y Gemini (Ajustes › Chat e IA)
// -----------------------------------------------------------------------------
//  Dice en qué paso va cada fila y avisa a Ajustes y a la isla ('ia:state').
//    step:  'off' | 'ask' (falta el programa) | 'install' | 'web' | 'on'
//    error: '' | 'limit' | 'plan' | 'session' | 'closed' | 'install' | 'net' | 'failed'
//  Gemini no tiene conexión propia: usa la de Antigravity.
//  «Desconectar» Antigravity solo cambia Michi (ajuste antigravityOff): el
//  programa y tu cuenta de Google siguen en tu PC.
// =============================================================================

'use strict';

const { state } = require('./state');
const { sendToRenderer } = require('./bridge');
const { saveSetting } = require('./config');
const { addNotice } = require('./notices');
const chatgpt = require('./chatgpt-cuenta');
const antigravity = require('./antigravity');

let chatgptError = '';
const google = { step: 'off', error: '', who: 'agy', job: null, installed: null };

const isOff = () => state.settings?.antigravityOff === true;

function getState() {
  const account = chatgpt.getStatus();
  const step = google.step;
  return {
    chatgpt: account.offered && {
      step: account.waiting ? 'web' : account.on ? 'on' : 'off',
      error: account.waiting ? '' : account.on ? account.problem : chatgptError,
      email: account.email, intro: account.intro, kept: account.kept,
    },
    agy: { step, error: google.who === 'agy' ? google.error : '' },
    gemini: { step: step === 'on' || step === 'off' ? step : 'wait', error: google.who === 'gemini' ? google.error : '' },
    available: require('./ai-chat').getChatState().available,
  };
}

let last = '';
function emit() {
  const next = getState();
  const text = JSON.stringify(next);
  if (text === last) return;
  last = text;
  sendToRenderer('ia:state', next);
}
/** Lo que se puede elegir en el chat cambia al conectar o desconectar. */
const emitAvailable = () => require('./ai-chat').refreshAvailability().then(emit);
chatgpt.onChange(() => { emit(); void emitAvailable(); });

function setGoogle(step, error = '') { Object.assign(google, { step, error }); emit(); }
function setOff(value) {
  if (isOff() === value) return;
  state.settings.antigravityOff = value;
  saveSetting('antigravityOff', value);
}
const notify = (key, title, text) => addNotice({ key, title, text, kind: 'info', tone: 'success', alert: true });

/** Mira de nuevo cómo está Antigravity (al abrir Ajustes). No abre nada. */
async function refresh() {
  if (google.job || google.step === 'ask') return getState();
  const status = isOff() ? 'off' : await antigravity.getStatus();
  if (status !== 'unknown' && !google.job && google.step !== 'ask') {
    // Estaba conectado y Google cerró la sesión: se dice; si no, un «Conectar» normal
    const lost = google.step === 'on' && status === 'off' && !isOff();
    setGoogle(status === 'on' ? 'on' : 'off', lost ? 'session' : status === 'on' ? '' : google.error);
  }
  return getState();
}

async function connectChatGpt() {
  chatgptError = '';
  const result = await chatgpt.connect();
  if (result.ok) notify('ia-chatgpt', 'ChatGPT conectado', 'Ya puedes preguntarle');
  else if (!['cancelled', 'busy', 'not-offered'].includes(result.error)) chatgptError = { denied: 'closed', timeout: 'closed' }[result.error] || result.error;
  emit();
}

/** Los pasos de Google. `mayInstall` solo es true tras pulsar «Instalar». */
async function connectGoogle(who, mayInstall) {
  if (google.job) return;
  const job = new AbortController();
  google.job = job;
  google.who = who;
  const mine = () => google.job === job;
  try {
    if (mayInstall) {
      setGoogle('install');
      const installed = await antigravity.install(job.signal);
      if (!mine()) return;
      if (!installed.ok) { setGoogle('off', installed.error === 'cancelled' ? '' : installed.error); return; }
    } else if (google.step !== 'on') setGoogle('web');
    const status = await antigravity.getStatus({ fresh: true });
    if (!mine()) return;
    if (status === 'missing' || status === 'old') { setGoogle(mayInstall ? 'off' : 'ask', mayInstall ? 'install' : ''); return; }
    if (status !== 'on') {
      setGoogle('web');
      const entered = await antigravity.login(job.signal);
      if (!mine()) return;
      if (!entered.ok) { setGoogle('off', entered.error === 'cancelled' ? '' : entered.error); return; }
    }
    setOff(false);
    setGoogle('on');
    notify('ia-google', 'Antigravity y Gemini conectados', 'Un solo inicio de sesión para los dos');
    void emitAvailable();
  } catch (error) {
    console.warn(`[ia] No se pudo conectar Antigravity: ${error.code || error.message}`);
    if (mine()) setGoogle('off', 'failed');
  } finally { if (mine()) google.job = null; }
}

function connect(who) {
  if (who === 'chatgpt') void connectChatGpt();
  else if (who === 'agy' || who === 'gemini') void connectGoogle(who, false);
  return getState();
}
function install() {
  if (google.step === 'ask') void connectGoogle(google.who, true); // solo desde la pregunta «Falta el programa»
  return getState();
}
function cancel(who) {
  if (who === 'chatgpt') chatgpt.cancel();
  else {
    google.job?.abort();
    google.job = null;
    if (google.step !== 'on') setGoogle('off');
  }
  return getState();
}
async function disconnect(who) {
  if (who === 'chatgpt') {
    chatgptError = '';
    const { told } = await chatgpt.disconnect();
    return { ok: true, told };
  }
  setOff(true);
  setGoogle('off');
  void emitAvailable();
  return { ok: true, told: true };
}

module.exports = { getState, refresh, connect, install, cancel, disconnect, introSeen: chatgpt.introSeen, openUsage: chatgpt.openUsage };
