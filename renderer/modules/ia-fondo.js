// =============================================================================
//  renderer/modules/ia-fondo.js — La IA sigue respondiendo con la isla cerrada
// -----------------------------------------------------------------------------
//  Cierras la isla y la respuesta sigue su camino. Aquí se sabe por dónde va:
//    • mientras tanto, la isla cerrada muestra a Michi pensando (o una burbuja al
//      lado, si ya enseña música, Focus…);
//    • al terminar, baja un aviso con el comienzo de la respuesta;
//    • si no lo tocas, queda en la isla y en la campana hasta que la abras.
//  Vale para el panel de IA y para la IA rápida. Si la estás viendo, no avisa.
//  El dibujo está en vendor/michi-isla.js («pensando», «pensandoAbierta» y
//  «respuesta»); aquí no se pinta nada.
// =============================================================================

import { state } from './state.js';
import { endAlert, onShapeChange, updateShape } from './island.js';

const AWAY_MS = 900; // si termina justo al cerrar, la isla llega a su sitio antes de avisar (sin parpadeo)
const RETRY_MS = 8000;
const KEEP_MS = 10 * 60_000; // cuánto queda en la isla una respuesta que no abriste (en la campana sigue)
const NAMES = { gemini: 'Gemini', claude: 'Claude', chatgpt: 'ChatGPT', local: 'Local' };

// Lo que pone la IA rápida: cómo se abre una respuesta suya, si ya la estás viendo y con qué se repite.
const quick = { request: null, open: null, showing: () => false };
export const setQuickAnswers = (hooks) => Object.assign(quick, hooks);

// Lo que sabe el chat del panel y la campana (lo pasa main.js al arrancar).
let panel = { tab: () => '', failure: () => null, retry() {}, notify() {}, unnotify() {} };

const older = new Map(); // clave del aviso → respuesta anterior sin ver
let run = null; // la pregunta en marcha, o la última sin ver
let tellTimer = null;
let dropTimer = null;

/** El texto sin las marcas de formato, en una línea. */
export function plainAnswer(text) {
  return String(text || '')
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}|[-*•>]|\d+[.)])\s+/gm, '')
    .replace(/(?<=\S)\*+|\*+(?=\S)|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function watching() {
  if (!run) return false;
  return run.quick ? Boolean(state.aiQuickOpen && quick.showing(run.group)) : Boolean(state.isExpanded && panel.tab() === 'ai');
}

const replies = () => [...run.replies.values()];

function publish() {
  state.answer = run;
  const bubble = document.getElementById('bubble-chat');
  if (bubble) {
    const phase = state.answer?.phase || '';
    const label = { ready: 'La IA ya respondió', error: 'La IA no pudo responder' }[phase] || 'La IA está respondiendo';
    bubble.dataset.state = phase === 'ready' || phase === 'error' ? phase : phase ? 'busy' : '';
    bubble.title = label;
    bubble.setAttribute('aria-label', `${label}. Abrir`);
  }
  updateShape();
}

function forget() {
  hideAlert();
  clearTimeout(tellTimer);
  clearTimeout(dropTimer);
  run = null;
  publish();
}

/** La abriste: ya no hace falta recordarla. */
function seen() {
  if (run?.key) panel.unnotify(run.key);
  forget();
}

/** ¿La ves o no? Se mira cada vez que se abre, se cierra o cambia algo. */
function sync() {
  if (!run) return;
  if (!watching()) { run.awayAt ||= Date.now(); return; }
  if (run.phase === 'ready' || run.phase === 'error' || run.phase === 'telling') seen();
  else run.awayAt = 0;
}

/** Su aviso, si sigue a la vista, se va: ya lo tocaste o empezó otra pregunta. */
function hideAlert() {
  if (run?.key && state.alertKey === run.key) endAlert();
}

function start(message) {
  hideAlert();
  if (run?.key) older.set(run.key, run); // la anterior sin ver sigue en la campana
  if (older.size > 10) older.delete(older.keys().next().value);
  clearTimeout(tellTimer);
  clearTimeout(dropTimer);
  const isQuick = message.quick === true;
  run = {
    group: message.id, quick: isQuick, request: isQuick ? quick.request : null,
    prompt: plainAnswer((isQuick && quick.request?.prompt) || message.text).slice(0, 200),
    provider: '', computer: false, phase: 'thinking', text: '', startedAt: Date.now(), endedAt: 0, awayAt: 0, key: '', replies: new Map(),
  };
}

function who() {
  const names = [...new Set(replies().map((reply) => NAMES[reply.provider]).filter(Boolean))];
  return names.length > 1 ? { name: names.join(' y '), many: true } : { name: names[0] || 'Michi', many: false };
}

/** Terminó sin que la vieras: el aviso, y se queda a mano. */
function tell() {
  tellTimer = null;
  if (!run) return;
  if (watching()) { seen(); return; }
  const failed = replies().find((reply) => reply.status === 'error');
  const good = replies().find((reply) => reply.text?.trim() && reply.status !== 'error');
  const { name, many } = who();
  run.phase = good || !failed ? 'ready' : 'error';
  run.endedAt = Date.now();
  run.text = plainAnswer(run.phase === 'ready' ? (good || replies()[0])?.text || 'Listo.' : failed.error || 'No se pudo responder.').slice(0, 400);
  run.title = run.computer ? (run.phase === 'ready' ? `${name} terminó en tu PC` : `${name} no pudo terminar`)
    : run.phase === 'ready' ? `${name} ${many ? 'respondieron' : 'respondió'}` : `${name} no pudo responder`;
  // con «Usar mi PC» no se repite sola: una acción a medias no se hace dos veces
  // sin conectar o en el límite, repetir no sirve: «Ver» abre el chat, con el botón que lo arregla
  run.canRetry = run.phase === 'error' && !run.computer && !['connect', 'usage'].includes(failed?.errorCode) && (run.quick ? Boolean(run.request?.text) : Boolean(panel.failure()?.retry && !panel.failure()?.needsAgent));
  run.key = `chat:${run.group}`;
  const { key, title, text, phase } = run;
  clearTimeout(dropTimer);
  dropTimer = setTimeout(() => { if (run?.key === key) { older.set(key, run); forget(); } }, KEEP_MS);
  publish();
  // sin la isla dibujada, usando tu PC ya sale su propia tarjeta al terminar (computer.js): aquí solo queda guardada
  panel.notify({ kind: 'chat', key, title, text: text.slice(0, 180), tone: phase === 'ready' ? 'success' : 'danger', alert: !run.computer || window.MICHI_REAL === true });
}

function onUpdate({ message, busy } = {}) {
  if (!message?.id) return;
  if (message.role === 'user') { start(message); sync(); publish(); return; }
  if (message.role !== 'assistant' || !run || message.group !== run.group || run.phase === 'ready' || run.phase === 'error') return;
  run.replies.set(message.id, message);
  run.provider = message.provider || run.provider;
  run.computer ||= message.computer === true;
  run.text = message.text?.trim() ? plainAnswer(message.text.slice(-600)) : run.text;
  if (busy !== false) {
    const phase = replies().some((reply) => reply.text?.trim()) ? 'writing' : 'thinking';
    if (run.phase !== phase) { run.phase = phase; publish(); }
    return;
  }
  sync();
  // la paraste tú, o la tenías delante: no hay nada que avisar
  if (watching() || replies().every((reply) => reply.status === 'cancelled')) { forget(); return; }
  run.phase = 'telling';
  tellTimer = setTimeout(tell, Math.max(0, run.awayAt + AWAY_MS - Date.now()));
}

/** La isla no llegó a mandar la pregunta (la cerraste antes de que contestara que no se puede). */
export function quickRequestFailed(error) {
  start({ id: `fallo-${Date.now()}`, quick: true, text: '' });
  run.replies.set('fallo', { provider: '', status: 'error', error });
  run.awayAt = Date.now() - AWAY_MS;
  tell();
}

/** Abre la conversación, o la IA rápida con esa respuesta. */
export function openAnswer() {
  const target = run;
  if (target?.quick && quick.open) {
    quick.open(target);
    if (target.phase === 'ready' || target.phase === 'error') seen();
  } else window.notch.chat.open();
}

/** Desde la campana: puede ser una respuesta anterior a la última. */
function openByKey(key) {
  if (run?.key === key) { openAnswer(); return; }
  const target = older.get(key);
  panel.unnotify(key);
  if (target?.quick && quick.open) quick.open(target);
  else window.notch.chat.open();
}

function retry() {
  const target = run;
  if (!target?.canRetry) return openAnswer();
  // vuelve a «Pensando…» en el acto; si la pregunta no llegara a salir, no se queda ahí
  clearTimeout(tellTimer);
  clearTimeout(dropTimer);
  run = { ...target, phase: 'thinking', text: '', key: '', startedAt: Date.now(), endedAt: 0, replies: new Map() };
  tellTimer = setTimeout(forget, RETRY_MS);
  state.answer = run;
  if (state.alertKey === target.key) endAlert();
  panel.unnotify(target.key);
  publish();
  if (!target.quick) { void panel.retry(); return; }
  const { text, options } = target.request;
  quick.request = target.request;
  void window.notch.chat.send(text, options).then((result) => { if (!result?.ok) quickRequestFailed(result?.error === 'busy' ? 'Hay otra consulta en curso.' : result?.error); }).catch((error) => quickRequestFailed(error.message));
}

/** Un botón de la isla cerrada. */
export function pressAnswer(id) {
  if (id === 'stop') window.notch.chat.cancel();
  else if (id === 'retry') retry();
  else openAnswer();
}

/** Lo que dibuja la isla. */
export function answerData(now = Date.now()) {
  const a = state.answer;
  if (!a) return null;
  return {
    phase: a.phase === 'telling' ? 'writing' : a.phase, // acaba de terminar: su aviso baja en un momento
    model: a.quick && !a.provider ? '' : NAMES[a.provider] || '', prompt: a.prompt || 'Tu pregunta', text: a.text, title: a.title || '',
    fresh: now - a.endedAt < 3000, // recién llegada: la luz da su vuelta; al volver a mirarla, no
    secs: Math.max(0, Math.floor((now - a.startedAt) / 1000)),
    buttons: a.phase === 'ready' ? [{ id: 'open', label: 'Ver', main: true }] : a.phase === 'error' ? [a.canRetry ? { id: 'retry', label: 'Reintentar', main: true } : { id: 'open', label: 'Ver', main: true }] : [],
  };
}

export function initBackgroundAnswers({ onTabChange, onBell, ...rest }) {
  panel = rest;
  window.notch?.chat?.onUpdate?.(onUpdate);
  window.notch?.chat?.onClear?.(() => { if (run && !run.quick) seen(); });
  onShapeChange(sync);
  onTabChange(sync);
  onBell(openByKey);
}
