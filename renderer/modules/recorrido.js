// =============================================================================
//  renderer/modules/recorrido.js — El recorrido de Michi Premium
// -----------------------------------------------------------------------------
//  Sale después de la bienvenida (o desde el aviso «Ya eres Premium» y Ajustes ›
//  General) y deja lista la IA probándola de verdad:
//    1. prep:   qué se descarga (dictado, IA local) y Gemini, si quieres.
//    2. copiar: «Copiar texto». Va primero porque funciona sin descargar nada.
//    3. dictar  4. hey: «Hey Michi»  5. ia: la IA rápida  6. fin: tus atajos.
//  Cada prueba usa la función real: al pulsar su atajo la isla se convierte en
//  ella y, cuando lo logras, vuelve aquí sola con tu estrella. «Luego» la salta.
//  El dibujo está en recorrido-dibujo.js y las descargas, en main/recorrido.js.
// =============================================================================

import { $ } from './utils.js';
import { state } from './state.js';
import { onPanelChange, claimPanelPopover, releasePanelPopover } from './panel.js';
import { followIsland, veilIsland } from './michi-lienzo.js';
import { drawTour, drawFarewell, smoothstep, W, H } from './recorrido-dibujo.js';

const ORDER = ['copiar', 'dictar', 'hey', 'ia'];
const SHORTCUT = { copiar: 'ocrShortcut', dictar: 'voiceShortcut', ia: 'aiShortcut' };
const HOLD = new Set(['copiar', 'dictar', 'hey', 'heyDi', 'ia', 'micro']); // pruebas en otras ventanas: un clic fuera no cierra
const OK_MS = { copiarOk: 2400, dictarOk: 2400, heyOk: 2600, iaOk: 2800 }; // lo que se celebra antes de seguir
const STAY_MS = { copiar: 3150, hey: 3500, ia: 2200 }; // lo que se deja ver el resultado antes de volver
const IDLE_MS = 120_000; // te fuiste a otra cosa: el panel no se queda ahí encima
const FAREWELL_MS = 200;
const MB = 1e6;
export const VOICE_BYTES = 488_251_891;

const CLOUD = { gemini: ['Gemini', 'Google'], both: ['Gemini', 'Google'], claude: ['Claude', 'Anthropic'], chatgpt: ['ChatGPT', 'OpenAI'] };

// -----------------------------------------------------------------------------
//  Lo que se decide sin pantalla (test/recorrido.test.js)
// -----------------------------------------------------------------------------

const commaed = (n, d = 1) => n.toFixed(d).replace('.', ',');
/** 488 251 891 → «490 MB»; 2 834 975 040 → «2,8 GB». */
export function sizeText(bytes) {
  return bytes >= 1e9 ? `${commaed(bytes / 1e9)} GB` : `${Math.round(bytes / 1e7) * 10} MB`;
}

/** «Control+Alt+O» → ['Ctrl', 'Alt', 'O'] */
export function keyCaps(accelerator) {
  return String(accelerator || '').split('+').filter(Boolean).map((key) => ({ Control: 'Ctrl', CommandOrControl: 'Ctrl', Super: 'Win', Shift: 'Mayús', Space: 'Espacio' }[key] || key));
}

/** Cuánto lleva cada descarga (0 a 1), o null si no está bajando. Descomprimir y comprobar van al final. */
export function progressOf(info) {
  const { voice, local } = info;
  return {
    voice: !voice.phase ? null : voice.phase === 'extract' ? 0.99 : Math.min(0.99, (voice.percent || 0) / 100),
    local: !local.phase ? null : local.phase === 'verify' ? 0.99 : Math.min(0.99, (local.received || 0) / Math.max(1, local.total)),
  };
}

/** Lo que marca el primer paso si no has tocado nada: sin tarjeta dedicada, la IA local va apagada. */
export const firstChoice = (info) => ({ voice: true, local: info.card !== false && !info.local.missing });

/** La primera tarjeta: su título, sus tres filas y sus botones. `choice`: lo marcado. `ia`: main/ia-conexion.js. */
export function prepCard(info, choice, ia = null, online = true) {
  const { voice, local } = info, going = progressOf(info), busy = going.voice != null || going.local != null;
  const failed = !busy && Boolean(voice.error || local.error), net = failed && (!online || voice.net === true || local.net === true);
  const kept = local.total ? Math.floor(local.received / local.total * 100) : 0;
  const voiceRow = { id: 'voice', icon: 'mic', name: 'Dictado' }, localRow = { id: 'local', icon: 'ai', name: 'IA local' };
  if (voice.ready) Object.assign(voiceRow, { sub: 'Listo · Escribo lo que dices', done: true });
  else if (going.voice != null) Object.assign(voiceRow, { q: going.voice, wait: voice.phase === 'extract' ? 'Preparando' : '' });
  else Object.assign(voiceRow, { sub: `${sizeText(VOICE_BYTES)} · ${voice.error ? 'Empieza de nuevo' : 'Escribo lo que dices'}`, ...(busy ? { btn: 'Descargar' } : { on: choice.voice }) });
  if (local.ready) Object.assign(localRow, { sub: 'Lista · Respondo sin internet ni cuenta', done: true });
  else if (local.missing) Object.assign(localRow, { sub: 'No está disponible en este PC' });
  else if (going.local != null) Object.assign(localRow, { q: going.local, wait: local.phase === 'verify' ? 'Comprobando' : '' });
  else {
    const slow = info.card === false && !local.error;
    Object.assign(localRow, {
      sub: `${sizeText(local.total)} · ${local.error ? (kept ? `Sigue desde donde iba, ${kept} %` : 'Empieza de nuevo') : slow ? 'En este PC responderá más lento' : 'Respondo sin internet ni cuenta'}`,
      warn: slow, ...(busy ? { btn: 'Descargar' } : { on: choice.local }),
    });
  }
  const want = { voice: !voice.ready && choice.voice, local: !local.ready && !local.missing && choice.local };
  const bytes = (want.voice ? VOICE_BYTES : 0) + (want.local ? local.total : 0);
  const rows = [voiceRow, localRow, geminiRow(ia, { slow: info.card === false && !local.ready, offline: net })];
  if (busy) return { title: 'Vamos a dejarme listo', sub: 'Sigue bajando mientras probamos.', rows, go: 'Seguir', action: 'next' };
  if (failed) {
    return { title: net ? 'No hay internet' : 'La descarga se detuvo', sub: net ? 'Cuando vuelva, dale a Reintentar. Lo demás ya funciona.' : voice.error || local.error, warn: true, sad: true, rows, go: bytes ? 'Reintentar' : 'Seguir', skip: bytes ? 'Seguir así' : '', action: bytes ? 'download' : 'next', want };
  }
  if (voice.ready && (local.ready || local.missing)) return { title: 'Ya me tienes listo', sub: 'Todo está en tu PC. Vamos a probarlo.', rows, go: 'Seguir', action: 'next' };
  return { title: 'Vamos a dejarme listo', sub: 'Elige qué bajo. Después funciona sin internet.', rows, go: bytes ? `Descargar ${sizeText(bytes)}` : 'Seguir', skip: bytes ? 'Ahora no' : '', action: bytes ? 'download' : 'next', want };
}

/** Gemini entra por Antigravity, igual que en Ajustes › Chat e IA (renderer/ia-links.js). */
export function geminiRow(ia, { slow = false, offline = false } = {}) {
  const row = { id: 'gemini', icon: 'gem', name: 'Gemini' }, google = ia?.agy || {}, error = ia?.gemini?.error || google.error;
  if (google.step === 'on') return { ...row, sub: 'Conectado con tu cuenta de Google', done: true };
  if (google.step === 'ask') return { ...row, sub: 'Falta Antigravity, de Google. Lo instalo yo', btn: 'Instalar' };
  if (google.step === 'install') return { ...row, sub: 'Instalando Antigravity…', btn: 'Cancelar' };
  if (google.step === 'web') return { ...row, sub: 'Entra en la página que se abrió', btn: 'Cancelar' };
  if (offline || error === 'net') return { ...row, sub: 'Necesita internet', btn: 'Conectar' };
  if (error) return { ...row, sub: error === 'closed' ? 'Cerraste la página antes de terminar' : 'No se pudo conectar', warn: true, btn: 'Reintentar' };
  return { ...row, name: slow ? 'Gemini, te conviene' : 'Gemini', sub: 'Lo que preguntes va a Google', btn: 'Conectar' };
}

/** Con qué IA se prueba: { provider, local, line }, o null si todavía no hay ninguna. */
export function pickAi(info, settings, available = {}, mine = false) {
  const can = (name) => ({ gemini: available.gemini || available.agy, both: available.gemini || available.agy, claude: available.claude, chatgpt: available.codex }[name] === true);
  const chosen = settings.chatProvider || 'gemini';
  if (mine && info.local.phase && !can('gemini')) return null; // la que elegiste viene en camino
  // la que bajaste aquí manda; si no, se respeta la que ya usabas
  if (info.local.ready && (mine || chosen === 'local' || !can(chosen))) return { provider: 'local', local: true, line: 'Contesta la IA de tu PC: lo que escribas no sale de aquí.' };
  const name = [chosen, 'gemini', 'claude', 'chatgpt'].find(can);
  if (!name) return null;
  const [who, company] = CLOUD[name];
  return { provider: name, local: false, line: `Contesta ${who}: lo que escribas va a ${company}.` };
}

/** Qué se ve al llegar a un paso: la prueba, la espera de su descarga, lo que falta, o null para pasar de largo. */
export function viewFor(step, info, { ai = null, settings = {}, hey = null } = {}) {
  if (SHORTCUT[step] && !settings[SHORTCUT[step]]) return null; // le quitaste el atajo
  if (step === 'copiar') return 'copiar';
  if (step === 'dictar') return info.voice.ready ? 'dictar' : info.voice.phase ? 'espera' : 'falta';
  if (step === 'hey') return !info.voice.ready ? null : hey?.enabled && hey.modelReady ? 'heyDi' : 'hey';
  return ai ? 'ia' : info.local.phase ? 'espera' : 'falta';
}

/** El paso que toca. Lo que esperaba una descarga vuelve al final, si ya terminó. */
export function nextStep(marks, isReady = () => false) {
  return ORDER.find((step) => !marks[step]) || ORDER.find((step) => marks[step] === 'waiting' && isReady(step)) || 'fin';
}

/** La línea de abajo: lo que sigue bajando mientras pruebas. */
export function goingOn(info, watched) {
  const q = progressOf(info);
  if (q.voice != null) return { q: q.voice, color: '#FF5E8A', text: info.voice.phase === 'extract' ? 'Preparando el dictado' : `Dictado ${Math.floor(q.voice * 100)} %` };
  if (q.local != null) return { q: q.local, color: '#A67CFF', text: info.local.phase === 'verify' ? 'Comprobando la IA local' : `IA local ${Math.floor(q.local * 100)} %` };
  if (!watched) return null;
  if (info.voice.error || info.local.error) return { q: 1, tone: 'warn', text: 'Descarga en pausa' };
  return { q: 1, tone: 'ok', text: info.local.ready ? 'IA local lista' : 'Dictado listo' };
}

// -----------------------------------------------------------------------------
//  Lo que pasa en la isla
// -----------------------------------------------------------------------------

const T0 = typeof performance !== 'undefined' ? performance.now() : 0;
const now = () => (performance.now() - T0) / 1000;
const api = () => window.notch;
const still = () => document.documentElement.dataset.reduceMotion === 'true';

let dialog = null, canvas = null, layer = null, live = null;
let info = { voice: {}, local: { total: 0 }, card: null };
let ia = null, hey = null, available = {};
let active = false; // el recorrido está en marcha (aunque el panel esté cerrado)
let view = 'prep', was = null, viewAt = 0, step = '';
let marks = {}, stars = [null, null, null, null];
let choice = { voice: true, local: true }, touched = false;
let mine = false; // la IA local se bajó desde aquí
let watched = false, watchedDone = 0;
let heyWant = false, heyError = '', heyDone = '', noMic = false;
let micShut = false; // Windows confirma que está cerrado: al abrirlo, el paso sigue solo
let micAsked = false; // ya abriste el permiso
let away = null; // probando algo: { step, view, achieved, due, seen, calm }
let movedAt = 0; // la última vez que usaste la isla: puntero, rueda o teclas
let raf = 0, timer = 0, idle = 0, autoNext = 0;
let hover = '', pressId = '', pressAt = -9;
let night = 0, lastT = 0;
const eased = {}; // interruptores: van suaves de un lado a otro
const keysDown = {}; // las teclas del paso, según las vas pulsando
let shown = ''; // los botones que hay puestos encima del dibujo

const save = (key, value) => api().saveSetting(key, value).catch(() => {});
const nameOf = () => String(state.settings.greetingName || '').trim().split(' ')[0];
const ai = () => pickAi(info, state.settings, available, mine);
const context = () => ({ ai: ai(), settings: state.settings, hey });
const isReady = (name) => ['dictar', 'heyDi', 'hey', 'ia'].includes(viewFor(name, info, context()));

function setView(next, { fresh = false } = {}) {
  if (view === next && !fresh) return;
  was = fresh || !dialog.open ? null : view;
  view = next;
  viewAt = now() + (fresh ? 0.08 : 0);
  pressId = '';
  for (const key of Object.keys(keysDown)) delete keysDown[key];
  clearTimeout(autoNext);
  if (OK_MS[next]) autoNext = setTimeout(() => { if (view === next) advance(); }, OK_MS[next]);
  if (dialog.open) { report(); say(); }
  if (next === 'ia') { const pick = ai(); if (pick?.local && state.settings.chatProvider !== 'local') { state.settings.chatProvider = 'local'; void save('chatProvider', 'local'); } }
  wake();
}

/** main necesita saber si se ve, para no cerrarlo al hacer clic en otra ventana. */
function report() {
  const visible = dialog.open;
  const connecting = ['web', 'install'].includes(ia?.agy?.step);
  api().tour.view(visible ? view : away ? 'fuera' : '', visible && (HOLD.has(view) || view.endsWith('Ok') || connecting));
  clearTimeout(idle);
  if (visible) idle = setTimeout(() => { if (dialog.open && !dialog.matches(':hover')) api().collapse(); }, IDLE_MS);
}

function go(next) {
  step = next;
  if (next === 'fin') { setView('fin'); return; }
  const target = viewFor(next, info, context());
  if (!target) { marks[next] = info.voice.ready ? 'skipped' : 'waiting'; advance(); return; }
  setView(target);
}

function advance() { go(nextStep(marks, isReady)); }

/** «Luego»: se pasa al siguiente. Lo que aún se está descargando se prueba al final, si llega a tiempo. */
function skip() {
  if (step === 'prep') { advance(); return; }
  marks[step] = view === 'espera' ? 'waiting' : 'skipped';
  advance();
}

function achieved() {
  marks[step] = 'done';
}

// --- Probar algo y volver ----------------------------------------------------
const TRY_VIEW = { copiar: 'copiar', dictar: 'dictar', hey: 'heyDi', ia: 'ia' };
const busyShape = () => ['voice', 'ai-input'].includes(state.shape);

/** El panel se cerró en mitad de una prueba. Si fue por su atajo, enseguida habrá algo en la isla. */
function leave() {
  if (!active || !['copiar', 'dictar', 'heyDi', 'ia'].includes(view)) return;
  away = { step, view: TRY_VIEW[step], achieved: false, due: 0, seen: false, scanning: false, calm: 0, since: Date.now() };
  state.tourMic = step === 'dictar';
  clearInterval(timer);
  timer = setInterval(watch, 120);
}

function comeBack(next) {
  setTimeout(() => { state.tourMic = false; }); // cuando voice.js ya leyó este mismo aviso
  clearInterval(timer);
  away = null;
  setView(next, { fresh: true });
  if (next.endsWith('Ok')) setTimeout(() => { stars[ORDER.indexOf(step)] = now(); wake(); }, 580);
  void api().tour.back();
}

function watch() {
  if (!away) { state.tourMic = false; clearInterval(timer); return; }
  const at = Date.now();
  if (busyShape() || away.scanning) { away.seen = true; away.calm = 0; } else away.calm ||= at;
  if (!away.seen && at - away.since > 1500) { away = null; state.tourMic = false; clearInterval(timer); report(); return; } // lo cerraste tú: sale cuando abras el panel
  if (!away.seen) return;
  // terminó (o lo cerraste): un respiro, y al pegar un poco más, para que el texto llegue a su sitio
  if (away.calm && at - away.calm >= (away.achieved ? (away.step === 'dictar' ? 800 : 350) : 600)) {
    if (away.achieved) achieved();
    comeBack(away.achieved ? `${away.step}Ok` : away.view);
    return;
  }
  if (away.due && at >= away.due && at - movedAt > 2500) { // si la estás usando, se espera
    if (away.achieved) achieved();
    comeBack(away.achieved ? `${away.step}Ok` : away.view);
  }
}

const stay = (ms) => { if (away) away.due = Date.now() + ms; };
const win = (ms) => { if (!away || away.achieved) return; away.achieved = true; away.seen = true; if (ms) stay(ms); };

function onOcr(result) {
  if (away?.step !== 'copiar') return;
  away.scanning = false;
  away.seen = true;
  if (result?.ok && !result.empty) win(STAY_MS.copiar); else stay(5000);
}

function onVoice(status) {
  const now2 = status?.state || status?.status;
  if (away?.step === 'dictar') {
    if (now2 === 'error') {
      noMic = status.error === 'no_microphone';
      micShut = micAsked = false;
      // sin micrófono, el recorrido lo explica con su botón: vuelve ya, sin pasar por la tarjeta del error
      if (['mic_permission_denied', 'no_microphone'].includes(status.error)) { comeBack('micro'); return; }
      away.view = 'dictar';
      stay(3500);
    } else if (now2 === 'done') stay(25_000); // la tarjeta espera a que pegues; si te olvidas, vuelve
  }
  if (away?.step === 'hey' && now2 === 'answer') {
    if (status.tone === 'warn') { stay(4500); return; }
    heyDone = status.card?.kind === 'task' || !status.card?.kind ? 'Anotado' : 'Hecho';
    win(STAY_MS.hey);
  }
}

function onChat({ message, busy } = {}) {
  if (away?.step !== 'ia' || message?.role !== 'assistant' || busy || message.status !== 'done') return;
  win(Math.min(9000, STAY_MS.ia + Math.max(0, String(message.text || '').length - 90) * 28)); // una respuesta larga se deja leer
}

// --- Descargas, Hey Michi y Gemini ---------------------------------------------
function onInfo(next) {
  if (!next) return;
  const before = info;
  info = next;
  if (info.local.error && !info.local.received) info = { ...info, local: { ...info.local, received: before.local.received || 0 } }; // por dónde iba
  if (!touched) choice = firstChoice(info);
  if (info.voice.phase || info.local.phase) watched = true;
  if (watched && !watchedDone && (info.local.ready || info.voice.ready) && !info.voice.phase && !info.local.phase && !info.voice.error && !info.local.error) watchedDone = now();
  if (before.local.phase && info.local.ready) void refreshAi();
  settle();
}

/** Lo que esperabas ya llegó: la tarjeta pasa sola a la prueba. */
function settle() {
  if (!active || away) return;
  if (view === 'espera') { const target = viewFor(step, info, context()); if (target && target !== 'espera') setView(target); }
  if (view === 'micro' && !noMic) {
    if (!info.voice.micAllowed) micShut = true;
    else if (micShut && dialog.open) { micShut = micAsked = false; setView('dictar'); }
  }
  if (view === 'hey' && heyWant && hey?.state === 'listening') setTimeout(() => { if (view === 'hey') setView('heyDi'); }, 550);
  say();
  wake();
}

const refresh = () => api().tour.get().then(onInfo).catch(() => {});
async function refreshAi() {
  try { available = (await api().chat.getState())?.available || {}; } catch { /* sin respuesta: como estaba */ }
  settle();
}

async function turnHey(on) {
  heyWant = on;
  heyError = '';
  state.settings.heyMichi = on;
  wake();
  await save('heyMichi', on);
  if (!on) return;
  if (!hey?.modelReady) {
    const result = await api().heyMichi.downloadModel().catch(() => ({ ok: false }));
    if (!result?.ok && !hey?.modelReady && !/ya se está/i.test(result?.error || '')) {
      heyWant = false;
      heyError = 'No se pudo descargar. Enciéndelo para probar otra vez';
      state.settings.heyMichi = false;
      void save('heyMichi', false);
    }
  }
  settle();
}

function heyCard() {
  const on = ease('hey', heyWant || hey?.enabled === true), cloud = !ai()?.local && ai();
  if (heyError) return { on, text: heyError, tone: 'warn' };
  if (hey?.downloading != null) return { on, text: hey.downloading >= 100 ? 'Preparando…' : `Preparando… ${hey.downloading} %` };
  if (!heyWant) return { on, text: hey?.modelReady ? 'Lo apagas cuando quieras' : cloud ? `33 MB · Si no te entiendo, le pregunto a ${CLOUD[cloud.provider][0]}` : '33 MB · Lo apagas cuando quieras' };
  if (hey?.state === 'error') return { on, text: hey.reply || 'No pude abrir el micrófono', tone: 'warn' };
  return { on, text: hey?.state === 'listening' ? 'Encendido' : 'Encendiendo…', tone: 'ok' };
}

// --- Los botones ---------------------------------------------------------------
function press(id) {
  pressId = id;
  pressAt = now();
  wake();
  if (id === 'later') { skip(); return; }
  if (id === 'hey') { void turnHey(!heyWant); return; }
  if (id.startsWith('on:')) { touched = true; choice = { ...choice, [id.slice(3)]: !choice[id.slice(3)] }; return; }
  if (id.startsWith('btn:')) { pressRow(id.slice(4)); return; }
  if (id === 'going') { step = 'prep'; setView('prep'); return; }
  pressMain();
}

function pressRow(id) {
  if (id !== 'gemini') { start({ [id]: true }); return; }
  const google = ia?.agy?.step;
  const call = google === 'ask' ? api().ia.install() : ['web', 'install'].includes(google) ? api().ia.cancel('gemini') : api().ia.connect('gemini');
  void Promise.resolve(call).then(onIa).catch(() => {});
}

function start(want) {
  if (want.local) mine = true;
  watchedDone = 0;
  void api().tour.download(want).then(onInfo).catch(() => {});
}

function pressMain() {
  if (view === 'prep') {
    const card = prepCard(info, choice, ia, navigator.onLine);
    if (card.action === 'download') { start(card.want); return; }
    setTimeout(advance, 120); // que se vea hundirse el botón
  } else if (view === 'espera') { if (step === 'ia') finish(); else skip(); }
  else if (view === 'falta') {
    if (step === 'dictar') start({ voice: true });
    else { step = 'prep'; setView('prep'); }
  } else if (view === 'micro') {
    // si Windows no confirma el permiso, el segundo clic vuelve a probar
    if (noMic || (micAsked && !micShut)) { noMic = micAsked = false; setView('dictar'); }
    else { micAsked = true; wake(); api().voice.openPrivacySettings(); }
  } else if (view === 'fin') setTimeout(() => finish({ farewell: true }), FAREWELL_MS);
}

/** Se acabó: por el final, con Esc o con «Terminar». Lo que baja sigue bajando. */
function finish({ farewell = false } = {}) {
  active = false;
  away = null;
  state.tourMic = false;
  clearInterval(timer);
  api().collapse();
  if (farewell && !still()) sayGoodbye();
}

// --- Dibujar ---------------------------------------------------------------------
function ease(id, on) {
  const goal = on ? 1 : 0, now2 = now(), e = eased[id] ||= { v: goal, goal, at: -9, from: goal };
  if (e.goal !== goal) { e.from = e.v; e.goal = goal; e.at = now2; }
  e.v = still() ? goal : e.from + (goal - e.from) * smoothstep((now2 - e.at) / 0.26);
  return e.v;
}

const pulse = (id) => { const q = now() - pressAt; return still() || id !== pressId || q < 0 || q > 0.24 ? 0 : Math.sin(q / 0.24 * Math.PI); };

function pressedKeys(name) {
  const caps = keyCaps(state.settings[SHORTCUT[name]]);
  return caps.map((cap) => { const k = keysDown[cap]; if (!k) return 0; const q = now() - k.at; return k.up == null ? smoothstep(q / 0.07) : 1 - smoothstep((now() - k.up) / 0.12); });
}

function waitCard() {
  const q = progressOf(info), voice = step === 'dictar', k = (voice ? q.voice : q.local) ?? 0;
  const total = voice ? VOICE_BYTES : info.local.total, got = k * total;
  const size = voice ? `${Math.round(got / MB)} de ${sizeText(total)}` : `${commaed(got / 1e9)} de ${sizeText(total)}`;
  return { step, name: voice ? 'Tu dictado' : 'Tu IA', q: k, size, line: voice ? 'Baja solo. En cuanto esté, lo probamos.' : 'Baja sola. Te aviso aquí cuando puedas probarla.', go: voice ? 'Seguir' : 'Terminar' };
}

const missingCard = () => (step === 'dictar'
  ? { step, title: 'Habla y yo escribo', line: `Falta bajar el dictado, ${sizeText(VOICE_BYTES)}. Después funciona sin internet y tu voz no sale del PC.`, go: `Descargar ${sizeText(VOICE_BYTES)}` }
  : { step, title: 'Pregúntame lo que sea', line: 'Me falta una IA. Puede ser la de tu PC, sin internet, o Gemini con tu cuenta de Google.', go: 'Elegir una' });

function frameData(t) {
  const prep = prepCard(info, choice, ia, navigator.onLine);
  prep.rows = prep.rows.map((row) => (row.on == null ? row : { ...row, on: ease(`on:${row.id}`, row.on) }));
  const going = view === 'prep' || view === 'espera' ? null : goingOn(info, watched);
  const caps = Object.fromEntries(Object.entries(SHORTCUT).map(([name, key]) => [name, keyCaps(state.settings[key])]));
  return {
    view, viewAt, was, stars, still: still(), hover, night, name: nameOf(), noMic, micRetry: noMic || (micAsked && !micShut), heyDone,
    cur: ORDER.indexOf(step), pressed: pulse, prep, caps, keys: SHORTCUT[view] ? pressedKeys(view) : null,
    sad: view === 'micro' || (view === 'prep' && prep.sad === true),
    busy: view === 'espera' || Boolean(info.voice.phase || info.local.phase) || (watched && !prep.sad), allReady: watched && !info.voice.phase && !info.local.phase,
    hey: view === 'hey' || was === 'hey' ? heyCard() : { on: 1, text: '' }, ai: ai() || { line: '', local: false },
    wait: waitCard(), missing: missingCard(),
    going: going && { ...going, alpha: going.tone === 'ok' ? 1 - smoothstep((t - watchedDone - 1.6) / 0.5) : 1 },
    shortcuts: [['Copiar texto', caps.copiar], ['Dictar', caps.dictar], ['Preguntar', caps.ia], ['Hablarme', null]].filter(([, keys]) => keys === null || keys.length),
  };
}

function draw() {
  raf = 0;
  if (!dialog.open || document.hidden) return;
  const ratio = Math.min(3, window.devicePixelRatio || 1), w = Math.round(W * ratio), h = Math.round(H * ratio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const c = canvas.getContext('2d'), t = now();
  night += (0.15 + 0.28 * stars.filter((s) => s != null).length - night) * Math.min(1, still() ? 1 : (t - lastT) * 1.5);
  lastT = t;
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, W, H);
  c.imageSmoothingQuality = 'high';
  place(drawTour(c, still() ? 1.2 : t, frameData(t)));
  if (!still()) raf = requestAnimationFrame(draw);
}

function wake() { if (dialog?.open && !raf) raf = requestAnimationFrame(draw); }

/** Pone un botón de verdad, transparente, sobre cada botón dibujado. */
function place(hits) {
  const list = info.voice.error || info.local.error ? [...hits, ...pausedHit()] : hits;
  const key = JSON.stringify(list.map(({ id, label, x, y, w, h, on }) => [id, label, Math.round(x), Math.round(y), Math.round(w), Math.round(h), on]));
  if (key === shown) return;
  shown = key;
  const old = new Map([...layer.children].map((el) => [el.dataset.id, el]));
  for (const { id, label, x, y, w, h, on, main } of list) {
    const el = old.get(id) || document.createElement('button');
    old.delete(id);
    if (!el.dataset.id) { el.type = 'button'; el.dataset.id = id; }
    if (main) el.dataset.main = 'true';
    if (on === undefined) { el.removeAttribute('role'); el.removeAttribute('aria-checked'); } else { el.setAttribute('role', 'switch'); el.setAttribute('aria-checked', String(on)); }
    if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
    el.style.cssText = `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px`;
    layer.append(el);
  }
  const lost = [...old.values()].some((el) => el === document.activeElement);
  for (const el of old.values()) el.remove();
  if (lost || document.activeElement === document.body) focusMain();
}
const pausedHit = () => (view === 'prep' || view === 'espera' || view === 'fin' ? [] : [{ id: 'going', label: 'Descarga en pausa. Volver a las descargas', x: 340, y: 243, w: 160, h: 30 }]);
const focusMain = () => (layer.querySelector('[data-main]') || layer.firstElementChild || dialog).focus({ preventScroll: true });

/** Lo que dice cada paso, para el lector de pantalla. */
function say() {
  const card = view === 'prep' ? prepCard(info, choice, ia, navigator.onLine) : null, keys = keyCaps(state.settings[SHORTCUT[view]]).join(' ');
  const line = {
    prep: card && `${card.title}. ${card.sub}`, copiar: `Copia texto de donde sea. Pulsa ${keys}.`, copiarOk: '¡Copiado! Pégalo donde quieras.',
    dictar: `Habla y yo escribo. Pon el cursor donde escribas y pulsa ${keys}.`, dictarOk: 'Así de fácil. Sirve en cualquier app donde escribas.',
    hey: 'Llámame por mi nombre. Dices «Hey Michi» y lo que necesitas. Hasta oír mi nombre no grabo nada.', heyDi: 'Te escucho. Di: Hey Michi, recuérdame comprar boletas el viernes a las 5 de la tarde.', heyOk: heyDone,
    ia: `Pregúntame lo que sea. Pulsa ${keys}. ${ai()?.line || ''}`, iaOk: 'También resumo, traduzco y mejoro tus textos.', micro: 'No puedo oírte.',
    espera: `${waitCard().name} aún se está descargando.`, falta: missingCard().line, fin: 'Listo. Ya sabes lo principal.',
  }[view];
  if (line && live.textContent !== line) live.textContent = line;
}

/** Al cerrar por el final, la constelación vuelve a la isla como una estrella. */
function sayGoodbye() {
  const sky = Object.assign(document.createElement('canvas'), { className: 'tour-farewell' }), ratio = Math.min(2, window.devicePixelRatio || 1);
  sky.setAttribute('aria-hidden', 'true');
  sky.width = Math.round(innerWidth * ratio);
  sky.height = Math.round(innerHeight * ratio);
  document.body.append(sky);
  const box = $('island').getBoundingClientRect(), cx = box.left + box.width / 2, top = box.top, from = performance.now(), c = sky.getContext('2d');
  const paint = () => {
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, innerWidth, innerHeight);
    if (drawFarewell(c, (performance.now() - from) / 1000, cx, top)) requestAnimationFrame(paint); else sky.remove();
  };
  requestAnimationFrame(paint);
}

// --- Abrir y cerrar ----------------------------------------------------------------
function close() {
  if (!dialog.open) return;
  cancelAnimationFrame(raf);
  raf = 0;
  clearTimeout(idle);
  if (!state.isExpanded) veilIsland(canvas, W, H);
  dialog.close();
  releasePanelPopover(close);
  leave();
  report();
}

/** `growing`: la isla se está abriendo ahora mismo y la tarjeta crece con ella. `over`: sale encima de la bienvenida. */
function open({ growing = false, over = null } = {}) {
  if (!active || dialog.open || !state.isExpanded) return;
  if (!over && document.querySelector('dialog[open]')) return;
  shown = '';
  layer.replaceChildren();
  dialog.dataset.over = String(Boolean(over));
  delete dialog.dataset.grows;
  if (!over) claimPanelPopover(close);
  dialog.showModal();
  if (growing) { dialog.dataset.soon = 'true'; followIsland(dialog); veilIsland(); }
  lastT = now();
  was = null;
  // al crecer con la isla, la tarjeta ya se ve desde el primer cuadro; sobre la bienvenida, espera a que se vaya
  viewAt = growing ? now() - 0.16 : Math.max(viewAt, now() + (over ? 0.12 : 0));
  // la bienvenida se va por debajo cuando el recorrido ya la tapa
  if (over) setTimeout(() => { over(); claimPanelPopover(close); }, 260);
  void refresh();
  void refreshAi();
  void api().ia.getState().then(onIa).catch(() => {});
  void api().heyMichi.status().then(onHey).catch(() => {});
  report();
  say();
  wake();
  requestAnimationFrame(() => { if (dialog.open) focusMain(); });
}

function begin() {
  active = true;
  away = null;
  state.tourMic = false;
  clearInterval(timer);
  marks = {};
  stars = [null, null, null, null];
  step = 'prep';
  view = 'prep';
  viewAt = 0;
  night = 0;
  touched = watched = mine = heyWant = noMic = micShut = micAsked = false;
  heyError = '';
}

/** Sigue a la bienvenida: `closeWelcome` la quita cuando ya no se ve. */
export function startTour({ closeWelcome = null } = {}) {
  begin();
  if (state.isExpanded) open({ over: closeWelcome });
}

/** Pedirlo antes de llegar: saber si hay tarjeta gráfica puede tardar unos segundos. */
export function prepareTour() { api().tour?.view('bienvenida', false); void refresh(); }

function onIa(next) { if (!next) return; const joined = ia?.agy?.step !== 'on' && next.agy?.step === 'on'; ia = next; if (joined) void refreshAi(); if (dialog.open) report(); settle(); }
function onHey(next) {
  if (!next) return;
  hey = next;
  if (next.enabled && view !== 'hey') heyWant = true;
  // te oyó: con el panel abierto la isla no enseñaría tu orden, así que se le deja el sitio
  if (next.state === 'hearing' && dialog.open && view === 'heyDi') api().collapse();
  settle();
}

function onKey(event, down) {
  const cap = { Control: 'Ctrl', Alt: 'Alt', AltGraph: 'Alt', Shift: 'Mayús', Meta: 'Win' }[event.key] || (event.code?.startsWith('Key') ? event.code.slice(3) : event.code?.startsWith('Digit') ? event.code.slice(5) : event.key);
  if (down && !keysDown[cap]?.at) keysDown[cap] = { at: now(), up: null };
  else if (!down && keysDown[cap]) { keysDown[cap].up = now(); setTimeout(() => { if (keysDown[cap]?.up != null) delete keysDown[cap]; }, 160); }
  wake();
}

export function initTour() {
  dialog = $('tour');
  if (!dialog || !window.notch?.tour) return;
  canvas = $('tour-canvas');
  layer = $('tour-buttons');
  live = $('tour-live');
  layer.addEventListener('click', (event) => { const id = event.target.closest('button')?.dataset.id; if (id) press(id); });
  dialog.addEventListener('pointerdown', () => { delete dialog.dataset.tabbing; });
  layer.addEventListener('pointerover', (event) => { hover = event.target.closest('button')?.dataset.id || ''; wake(); });
  layer.addEventListener('pointerout', () => { hover = ''; wake(); });
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(); });
  // la isla no debe leer estas teclas como suyas
  dialog.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); finish(); return; }
    if (event.key === 'Tab') dialog.dataset.tabbing = 'true'; // el aro del foco, solo si vas con el teclado
    onKey(event, true);
  });
  dialog.addEventListener('keyup', (event) => onKey(event, false));
  onPanelChange((expanded) => { if (expanded) open({ growing: true }); });
  document.addEventListener('visibilitychange', wake);
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'input']) $('island').addEventListener(type, () => { if (away) movedAt = Date.now(); }, { passive: true });
  const notch = api();
  notch.tour.onState(onInfo);
  notch.tour.onShow(() => { begin(); if (state.isExpanded) open(); });
  // el avance llega por los mismos avisos que usa Ajustes
  notch.voice.onDownloadProgress((p) => {
    if (p?.kind !== 'precise') return;
    if (p.phase === 'done') { void refresh(); return; }
    onInfo({ ...info, voice: { ...info.voice, phase: p.phase, percent: p.percent } });
  });
  notch.localAi.onStatus((s) => {
    if (s?.phase !== 'downloading') { if (info.local.phase || s?.phase === 'ready') void refresh(); return; }
    onInfo({ ...info, local: { ...info.local, phase: s.verifying ? 'verify' : 'download', received: s.received || 0 } });
  });
  notch.ia.onChange(onIa);
  notch.heyMichi.onState(onHey);
  notch.voice.onStatus(onVoice);
  notch.voice.onTranscript((r) => { if (away?.step === 'dictar' && String(r?.text || '').trim()) win(0); });
  notch.ocr.onStatus((s) => { if (away?.step !== 'copiar') return; if (s?.capturing) { away.scanning = true; away.seen = true; } else if (away.scanning) away.scanning = false; });
  notch.ocr.onResult(onOcr);
  notch.chat.onUpdate(onChat);
  setInterval(() => { if (dialog.open && view === 'micro') void refresh(); }, 2000);
}
