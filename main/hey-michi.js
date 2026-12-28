// =============================================================================
//  main/hey-michi.js — «Hey Michi», asistente por voz (Premium)
// -----------------------------------------------------------------------------
//  1. WinHelper escucha la frase con sherpa-onnx, en el equipo. Antes de oírla
//     no se graba nada ni sale nada del PC.
//  2. Al oírla, voice.js graba la orden con el modelo del dictado, sin soltar
//     el micrófono, y para cuando la persona calla.
//  3. hey-michi-core entiende la orden con reglas; si no encaja y está
//     permitido, la IA rápida elige UNA acción de una lista cerrada.
//  4. Michi responde en la isla (y en voz, si se pide) y vuelve a escuchar.
//
//  Se apaga con el interruptor de la Casa, en modo juego, mientras se dicta y
//  sin Premium. La isla muestra un punto mientras escucha.
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const core = require('./hey-michi-core');
const cards = require('./hey-michi-card');
const speechModels = require('./speech-models');
const routines = require('./plus/routines-core');

let electron = null;
try { electron = require('electron'); } catch {}
if (typeof electron !== 'object') electron = null;

const MODEL_NAME = speechModels.MODELS.kws.folder;
const MODEL_URL = speechModels.MODELS.kws.url;
const OLD_MODEL_NAME = 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01';
// Para los modelos antiguos, que escriben con trozos de palabras en inglés
const SENSITIVITY = { low: { threshold: 0.35, score: 1.0 }, normal: { threshold: 0.25, score: 1.5 }, high: { threshold: 0.15, score: 2.0 } };
const AUMID_PATTERN = /^[A-Za-z0-9{][A-Za-z0-9 ._\-!{}\\]{0,199}$/;
const REPLY_MS = 7000;
const READ_MS = 60; // por letra: una respuesta larga se queda lo que se tarda en leerla
const REPLY_MAX_MS = 20_000;
const CAPTURE_MAX_MS = 10_000;
// Si la IA no contesta en este tiempo, la isla dice que no pudo (antes se quedaba pensando para siempre
// y Hey Michi dejaba de escuchar hasta reiniciar Michi).
const THINK_MAX_MS = 30_000;
const VOICE_ERRORS = {
  mic_permission_denied: 'No pude oírte: Windows no deja usar el micrófono.',
  model_missing: 'No pude oírte: falta el modelo del dictado (Ajustes › Voz).',
  helper_not_ready: 'No pude oírte: el ayudante de Windows aún no está listo.',
  no_speech: 'No te oí. Di «Hey Michi» y repite la orden.',
};

let deps = null;
let status = { state: 'off', reason: 'disabled', heard: '', reply: '' };
let helperListening = false;
let startRequested = false;
let endpointer = null;
let captureTimer = null;
let replyTimer = null;
let syncTimer = null;
let download = null;
let appsCache = { at: 0, apps: [] };
let generation = 0;
let errorAt = 0;
let upgradeTried = false;
const ERROR_PAUSE_MS = 60_000;

// ---------------------------------------------------------------------------
// Dependencias (en las pruebas se sustituyen por dobles)
// ---------------------------------------------------------------------------

function defaultDeps() {
  const { state, ROOT_DIR } = require('./state');
  const helper = require('./helper');
  return {
    settings: () => state.settings || {},
    rootDir: ROOT_DIR,
    userData: () => (electron?.app?.getPath ? electron.app.getPath('userData') : path.join(require('node:os').tmpdir(), 'notch-hey-michi')),
    resourcesPath: () => (electron?.app?.isPackaged ? process.resourcesPath : ''),
    sendToHelper: helper.sendToHelper,
    onHelperMessage: helper.onHelperMessage,
    onHelperStatus: helper.onHelperStatus,
    helperReady: () => helper.getHelperStatus() === 'ok',
    voice: require('./voice'),
    premium: () => { try { return require('./edition').isPremiumEdition(); } catch { return false; } },
    gamingBusy: () => {
      try { return ['starting', 'active', 'restoring'].includes(require('./gaming').getState()?.phase); } catch { return false; }
    },
    sendToRenderer: require('./bridge').sendToRenderer,
    addNotice: (notice) => require('./notices').addNotice(notice),
    media: (command) => require('./music').sendMediaCommand(command),
    addTask: (task) => require('./tasks').addTask(task),
    focus: (command) => {
      const pomodoro = require('./pomodoro');
      if (command === 'start') pomodoro.startPomodoro();
      else pomodoro.pausePomodoro();
    },
    timers: (action) => require('./timers').command(action),
    timerSaid: () => require('./timers').said(),
    timerRinging: () => require('./timers').isRinging(),
    timerCount: () => { try { return require('./timers').getTimers().timers.length; } catch { return null; } },
    askAi: (prompt) => require('./ai-translate').askQuickOnce(prompt),
    localAi: () => { try { return require('./local-ai').getLocalAi(); } catch { return null; } },
    windowCommand,
    installModel: (base, handlers) => speechModels.install(speechModels.MODELS.kws, base, handlers),
    findFiles: (query) => {
      const finder = require('./plus/find-files');
      return finder.findFiles(query, { roots: electron?.app ? finder.userRoots(electron.app) : [] });
    },
    revealFile: (file) => { try { electron?.shell?.showItemInFolder(file); return true; } catch { return false; } },
    readClipboard: () => require('./clip-io').readText(), // async: el portapapeles de Electron 44 da promesas
    listApps,
    openApp,
    profile: (value) => {
      const profiles = require('./plus/profiles');
      return value === 'restore' ? profiles.restore() : profiles.apply(value);
    },
    now: () => Date.now(),
    platform: process.platform,
  };
}

function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

// ---------------------------------------------------------------------------
// Modelo de palabras clave
// ---------------------------------------------------------------------------

function modelDirs() {
  const settings = d().settings();
  const dirs = [];
  if (settings.heyMichiModelDir) dirs.push(settings.heyMichiModelDir);
  const base = path.join(d().userData(), 'models', 'kws');
  dirs.push(path.join(base, MODEL_NAME), base);
  if (d().resourcesPath()) dirs.push(path.join(d().resourcesPath(), 'models', 'kws', MODEL_NAME));
  dirs.push(path.join(d().rootDir, 'models', 'kws', MODEL_NAME));
  return dirs;
}

function pick(files, prefix) {
  const matches = files.filter(name => name.startsWith(prefix) && name.endsWith('.onnx')).sort();
  return matches.find(name => name.includes('int8')) || matches[0] || '';
}

/** Busca encoder, decoder, joiner y tokens.txt. Devuelve null si falta algo. */
function findModel() {
  for (const dir of modelDirs()) {
    let files;
    try { files = fs.readdirSync(dir); } catch { continue; }
    const encoder = pick(files, 'encoder');
    const decoder = pick(files, 'decoder');
    const joiner = pick(files, 'joiner');
    if (!encoder || !decoder || !joiner || !files.includes('tokens.txt')) continue;
    return {
      dir,
      encoder: path.join(dir, encoder),
      decoder: path.join(dir, decoder),
      joiner: path.join(dir, joiner),
      tokens: path.join(dir, 'tokens.txt'),
      keywords: files.includes('hey-michi-keywords.txt') ? path.join(dir, 'hey-michi-keywords.txt') : '',
    };
  }
  return null;
}

/** Escribe el archivo de palabras clave a partir de tokens.txt (salvo que el modelo traiga uno propio). */
function wakeOptions(model) {
  const sensitivity = d().settings().heyMichiSensitivity;
  const tokens = fs.readFileSync(model.tokens, 'utf8');
  const phonetic = core.isPhonetic(tokens);
  const table = phonetic ? core.PHONETIC_TUNING : SENSITIVITY;
  const tuning = table[sensitivity] || table.normal;
  if (model.keywords) return { keywords: model.keywords, ...tuning };
  const lines = phonetic ? core.phoneticLines(tokens, sensitivity) : core.keywordLines(tokens, tuning);
  if (!lines.length) throw new Error('El modelo no puede escribir «Hey Michi» con sus tokens.');
  const file = path.join(d().userData(), 'hey-michi-keywords.txt');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return { keywords: file, ...tuning };
}

// ---------------------------------------------------------------------------
// Estado visible (isla y Casa)
// ---------------------------------------------------------------------------

function describe() {
  const settings = d().settings();
  return {
    ...status,
    enabled: settings.heyMichi === true,
    premium: d().premium(),
    modelReady: Boolean(findModel()),
    downloading: download ? download.percent : null,
    speak: settings.heyMichiSpeak === true,
    ai: settings.heyMichiAi !== false,
  };
}

function setStatus(next) {
  status = { heard: '', reply: '', reason: '', ...next };
  if (status.state === 'error') errorAt = d().now();
  // qué la detiene o qué falló (sin lo que dijiste), para poder revisarlo en logs/michi.log
  // (también cada paso de una orden: oyendo, pensando y si contestó, para ver en qué paso se corta)
  if (['error', 'paused', 'listening', 'hearing', 'thinking', 'reply'].includes(status.state)) {
    try { require('./diag-log').diag('hey-michi', `${status.state} ${status.reason || ''} ${status.state === 'error' ? status.reply || '' : ''}`); } catch {}
  }
  d().sendToRenderer('hey:state', describe());
}

/** ¿Debe estar escuchando ahora? Si no, por qué. */
function blocker() {
  const settings = d().settings();
  if (settings.heyMichi !== true) return 'disabled';
  if (!d().premium()) return 'premium';
  if (!findModel()) return 'model';
  if (!d().helperReady()) return 'helper';
  if (d().gamingBusy()) return 'gaming';
  if (d().voice.isCapturingCommand() || d().voice.getVoiceState() !== 'idle') return 'dictation';
  return '';
}

/** Enciende o apaga la escucha según los ajustes y lo que pasa en el equipo. */
function sync() {
  if (['hearing', 'thinking', 'reply'].includes(status.state)) return;
  const reason = blocker();
  if (reason) {
    if (helperListening || startRequested) d().sendToHelper('wake stop');
    helperListening = false;
    startRequested = false;
    const state = reason === 'disabled' ? 'off' : 'paused';
    if (status.state !== state || status.reason !== reason) setStatus({ state, reason });
    if (reason === 'model') upgradeOldModel();
    return;
  }
  if (helperListening || startRequested) return;
  // Tras un error se espera un minuto antes de reintentar solo (no se insiste cada pocos segundos).
  if (status.state === 'error' && d().now() - errorAt < ERROR_PAUSE_MS) return;
  let model;
  try {
    model = findModel();
    const options = { encoder: model.encoder, decoder: model.decoder, joiner: model.joiner, tokens: model.tokens, ...wakeOptions(model) };
    startRequested = true;
    d().sendToHelper(`wake start ${JSON.stringify(options)}`);
    setStatus({ state: 'starting' });
  } catch (error) {
    setStatus({ state: 'error', reason: 'keywords', reply: error.message });
  }
}

function backToListening(delay = 0) {
  clearTimeout(replyTimer);
  const ticket = generation;
  replyTimer = setTimeout(() => {
    if (ticket !== generation) return;
    d().voice.endCommand?.(); // se cierra la tarjeta con lo que hizo Michi
    setStatus({ state: 'idle' });
    sync();
  }, delay);
  replyTimer.unref?.();
}

/** La isla enseña lo que dijiste y lo que hizo Michi (o por qué no pudo) y, al rato, vuelve a escuchar. */
function showResult(heard, reply, tone, delay = 0, card = null) {
  try { require('./diag-log').diag('hey-michi', `respuesta ${tone}${heard ? '' : ' (sin texto)'}`); } catch {}
  d().voice.showCommandResult?.({ heard, reply, tone, card: card || cards.cardFor(reply) });
  setStatus({ state: 'reply', heard, reply });
  backToListening(delay || Math.min(REPLY_MAX_MS, Math.max(REPLY_MS, 2500 + reply.length * READ_MS)));
}

/** Lo que no salió bien se ve en ámbar: no entendió, no pudo o falta algo. */
function toneOf(reply) {
  return /^(No |Eso no )/.test(String(reply || '')) ? 'warn' : 'ok';
}

/** Espera la promesa como mucho ms; si tarda más, falla (la promesa sigue, pero su resultado se ignora). */
function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); timer.unref?.(); })])
    .finally(() => clearTimeout(timer));
}

// ---------------------------------------------------------------------------
// Flujo de una orden
// ---------------------------------------------------------------------------

function onWake(message) {
  if (!message || typeof message !== 'object') return;
  if (message.event === 'status') {
    helperListening = message.listening === true;
    startRequested = false;
    if (helperListening && !['hearing', 'thinking', 'reply'].includes(status.state)) {
      if (blocker()) sync();
      else setStatus({ state: 'listening' });
    }
    return;
  }
  if (message.event === 'error') {
    helperListening = false;
    startRequested = false;
    setStatus({ state: 'error', reason: String(message.error || 'error').slice(0, 40), reply: String(message.message || '').slice(0, 200) });
    return;
  }
  if (message.event === 'detected') {
    helperListening = false;
    startRequested = false;
    const blocked = blocker();
    if (blocked && blocked !== 'dictation') {
      try { require('./diag-log').diag('hey-michi', `oído pero en pausa: ${blocked}`); } catch {}
      return sync();
    }
    startCommand();
  }
}

function startCommand() {
  generation += 1;
  const ticket = generation;
  endpointer = core.createEndpointer();
  const result = d().voice.captureCommand({
    onLevel: (level) => {
      if (ticket !== generation || !endpointer) return;
      const verdict = endpointer.push(level, d().now());
      if (verdict === 'stop') finishCapture(ticket);
      else if (verdict === 'timeout') cancelCapture(ticket);
    },
    // La grabación empieza un poco antes, con «Hey Michi» incluido: así una orden dicha de corrido llega entera.
    onTranscript: (text) => { if (ticket === generation) void handleHeard(core.trimWake(text), ticket); },
    onError: (code) => {
      if (ticket !== generation) return;
      clearTimeout(captureTimer);
      endpointer = null;
      if (code === 'cancelled') {
        // Esc en la isla o el atajo del dictado: se descarta la orden sin decir nada.
        setStatus({ state: 'idle' });
        return backToListening(0);
      }
      const reason = String(code || 'voice').slice(0, 40);
      setStatus({ state: 'error', reason });
      // el micrófono falló a mitad de la orden: la isla lo dice en vez de cerrarse sin más
      // (el micrófono bloqueado tiene su propia tarjeta de voz, con el botón de Permisos)
      if (reason !== 'mic_permission_denied') {
        const reply = VOICE_ERRORS[reason] || 'No pude oírte: falló el micrófono.';
        d().voice.showCommandResult?.({ heard: '', reply, tone: 'warn', card: cards.cardFor(reply) });
      }
      backToListening(4000);
    },
    // × o Esc sobre la tarjeta de la orden: se cierra y Michi vuelve a escuchar (lo que estaba pensando se descarta)
    onDismiss: () => {
      generation += 1;
      clearTimeout(replyTimer);
      setStatus({ state: 'idle' });
      sync();
    },
  });
  if (!result.ok) {
    setStatus({ state: 'error', reason: result.error });
    backToListening(3000);
    return;
  }
  setStatus({ state: 'hearing' });
  clearTimeout(captureTimer);
  captureTimer = setTimeout(() => finishCapture(ticket), CAPTURE_MAX_MS);
  captureTimer.unref?.();
}

function finishCapture(ticket) {
  if (ticket !== generation || status.state !== 'hearing') return;
  clearTimeout(captureTimer);
  endpointer = null;
  if (d().voice.finishCommand()) setStatus({ state: 'thinking' });
}

function cancelCapture(ticket) {
  if (ticket !== generation) return;
  clearTimeout(captureTimer);
  endpointer = null;
  // voice.cancelCommand avisa con onError('cancelled'), que vuelve a escuchar.
  if (!d().voice.cancelCommand()) {
    setStatus({ state: 'idle' });
    backToListening(0);
  }
}

/**
 * Reglas primero; si no encajan y está permitido, la IA del equipo (Qwen,
 * con un esquema que solo admite la lista de acciones) y, si no está
 * descargada, la IA rápida de siempre.
 */
async function interpret(heard) {
  const now = d().now();
  // Si un temporizador está sonando, «para», «ya» o «repite» van para él.
  if (d().timerRinging?.()) {
    const ringing = require('./timers-core').parseRinging(core.stripWake(heard));
    if (ringing) return ringing;
  }
  const ruled = core.parseCommand(heard, { now });
  if (ruled || d().settings().heyMichiAi === false) return ruled;
  const local = d().localAi?.();
  if (local?.textReady?.()) {
    try {
      const raw = await local.complete(core.buildAiMessages(heard, { now }), AbortSignal.timeout(45_000),
        { schema: core.aiSchema(), maxTokens: 220, temperature: 0, keepWarmMs: 90_000 });
      const action = core.settle(core.validateAction(raw), heard, { now, timers: d().timerCount?.() ?? null });
      if (action) return action;
    } catch { /* si el motor local falla, prueba la IA rápida */ }
  }
  const answer = await d().askAi(core.buildAiPrompt(heard, { now }));
  return answer?.ok ? core.settle(core.parseAiAction(answer.text), heard, { now, timers: d().timerCount?.() ?? null }) : null;
}

/**
 * Comandos de voz propios (Premium · tanda F): si la frase es uno de tus
 * comandos, Michi hace sus pasos en orden y no pregunta a la IA.
 * Devuelve la respuesta de la isla, o null si no es un comando tuyo.
 */
async function runRoutine(heard) {
  const routine = routines.matchRoutine(heard, d().settings().voiceRoutines);
  if (!routine) return null;
  const results = [];
  for (const step of routine.steps) {
    try {
      switch (step.type) {
        case 'profile': {
          const result = await d().profile(step.value);
          results.push(result?.ok === false ? { ok: false, reason: result.error || 'No pude cambiar de perfil.' } : { ok: true });
          break;
        }
        case 'focus': d().focus(step.value); results.push({ ok: true }); break;
        case 'media': d().media(step.value); results.push({ ok: true }); break;
        case 'open': {
          const reply = await run({ action: 'open', app: step.value });
          results.push(/^Abriendo /.test(reply) ? { ok: true } : { ok: false, reason: reply });
          break;
        }
        default: results.push({ ok: true });
      }
    } catch (error) {
      results.push({ ok: false, reason: String(error?.message || error).slice(0, 80) });
    }
  }
  return routines.replyFor(routine, results);
}

/** Resume con Qwen en el equipo si está descargado; si no, con la IA rápida. */
async function summarizeText(prompt) {
  const local = d().localAi?.();
  if (local?.textReady?.()) {
    try {
      const text = await local.complete([{ role: 'user', content: prompt }], AbortSignal.timeout(60_000), { maxTokens: 300, temperature: 0.2, keepWarmMs: 90_000 });
      if (String(text || '').trim()) return { ok: true, text: String(text).trim() };
    } catch { /* sigue con la IA rápida */ }
  }
  return d().askAi(prompt);
}

/** Orden escrita (Ctrl+K › «Pedírselo a Michi»): el mismo camino que la voz. */
async function askMichi(text) {
  if (!d().premium()) return { ok: false, error: 'El agente de Michi es parte de Michi Premium.' };
  const heard = String(text || '').trim().slice(0, 300);
  if (!heard) return { ok: false, error: 'Escribe qué quieres que haga Michi.' };
  let reply = null;
  try { reply = await runRoutine(heard); } catch { reply = null; }
  const action = reply == null ? await interpret(heard) : null;
  try {
    if (reply == null) reply = action ? await run(action) : `No entendí «${heard}».`;
  } catch (error) {
    reply = 'No pude hacerlo: ' + String(error?.message || error).slice(0, 120);
  }
  if (reply) d().addNotice({ key: 'hey-michi', title: 'Michi', text: reply, kind: 'info', tone: 'info' });
  return { ok: true, reply: reply || '' };
}

async function handleHeard(text, ticket) {
  clearTimeout(captureTimer);
  const heard = String(text || '').trim().slice(0, 300);
  setStatus({ state: 'thinking', heard });
  // no se oyó nada (o solo «Hey Michi»): se dice, en vez de cerrar la isla en silencio
  if (!heard || !core.stripWake(heard)) return showResult('', VOICE_ERRORS.no_speech, 'warn', 4000);
  let reply;
  try {
    reply = await runRoutine(heard);
  } catch { reply = null; }
  if (ticket !== generation) return;
  let action = null;
  let card = null; // la respuesta en partes, para la isla (hey-michi-card.js)
  let aiFailed = false;
  if (reply == null) {
    try { action = await withTimeout(interpret(heard), d().thinkMaxMs || THINK_MAX_MS); } catch { aiFailed = true; }
  }
  if (ticket !== generation) return;
  try {
    if (reply == null) {
      // lo que dijiste ya se ve debajo, en la isla: la respuesta no lo repite
      const done = action ? await perform(action) : null;
      card = done?.card || null;
      reply = done ? done.reply
        : aiFailed ? 'No pude entenderlo: la IA no contestó a tiempo.' : 'No entendí lo que pediste.';
    }
  } catch (error) {
    card = null;
    reply = 'No pude hacerlo: ' + String(error?.message || error).slice(0, 120);
  }
  if (ticket !== generation) return;
  // «none» de la IA = lo pedido no está en lo que Michi sabe hacer: se dice. Solo un «nada»,
  // «olvídalo» o «cancela» de tu parte cierra la tarjeta en silencio.
  if (!reply && action?.action === 'none' && core.parseCommand(heard, { now: d().now() })?.action !== 'none') {
    reply = 'Eso no lo puedo hacer por voz.';
  }
  if (!reply) {
    // la orden no pedía nada («nada», «olvídalo»…): la tarjeta se cierra sin más
    d().voice.endCommand?.();
    setStatus({ state: 'idle' });
    return backToListening(0);
  }
  // se queda también en los avisos del panel, para verlo después
  d().addNotice({ key: 'hey-michi', title: 'Michi', text: reply, kind: 'info', tone: 'info' });
  showResult(heard, reply, toneOf(reply), 0, card);
}

const MEDIA_REPLY = { play: 'Música en marcha.', pause: 'Música en pausa.', next: 'Siguiente canción.', previous: 'Canción anterior.' };
const WINDOW_REPLY = { show_desktop: 'Listo, el escritorio.', maximize: 'Ventana maximizada.', minimize: 'Ventana minimizada.',
  restore: 'Ventana restaurada.', snap_left: 'Ventana a la izquierda.', snap_right: 'Ventana a la derecha.' };

/** Pide al WinHelper que ordene la ventana y espera su respuesta (máximo 3 s). */
function windowCommand(command) {
  if (process.platform !== 'win32' || !d().helperReady()) return Promise.resolve({ ok: false });
  return new Promise((resolve) => {
    const wanted = command.replace('_', '-');
    let done = false;
    const finish = (result) => { if (!done) { done = true; clearTimeout(timer); pendingWindow = null; resolve(result); } };
    const timer = setTimeout(() => finish({ ok: false }), 3000);
    pendingWindow = (message) => { if (message.command === wanted) finish({ ok: message.ok === true, app: String(message.app || '') }); };
    d().sendToHelper(`window ${wanted}`);
  });
}
let pendingWindow = null;

function timeSaid(now) {
  const date = new Date(now);
  const time = date.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
  const day = date.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
  return { reply: `Son las ${time}, ${day}.`, card: { kind: 'time', title: time, sub: [cards.capital(day)] } };
}

/** Ejecuta una acción ya validada por hey-michi-core. Devuelve la respuesta en una frase. */
async function run(raw) {
  return (await perform(raw)).reply;
}

/** Lo mismo, y además en partes para la tarjeta de la isla: { reply, card }. Sin card, sale de la frase. */
async function perform(raw) {
  const action = core.validateAction(raw);
  const said = (reply, kind, extra) => ({ reply, card: reply ? { ...cards.cardFor(reply, kind), ...extra } : null });
  if (!action) return said('Eso no lo puedo hacer por voz.');
  switch (action.action) {
    case 'none': return said('');
    case 'time': return timeSaid(d().now());
    case 'answer': return said(action.text, 'answer');
    case 'media':
      d().media(action.command);
      return said(MEDIA_REPLY[action.command], 'music', { paused: action.command === 'pause' });
    case 'focus':
      d().focus(action.command);
      return action.command === 'start' ? said('Focus en marcha.', 'timer') : said('Focus en pausa.', 'timer', { paused: true });
    case 'timer': {
      if (!d().timers) return said('Eso no lo puedo hacer por voz.');
      const reply = d().timers(action);
      return { reply, card: cards.timerCard(action, d().timerSaid?.(), reply) };
    }
    case 'task': {
      const text = cards.capital(action.text);
      const result = d().addTask({ text, date: action.date, dueTime: action.time });
      if (!result?.ok) return said('No pude crear la tarea.');
      return cards.taskCard({ ...action, text }, d().now(), d().settings().hour12 === true);
    }
    case 'open': {
      const app = core.matchApp(action.app, await d().listApps());
      if (!app) return said(`No encontré ${action.app} en el menú Inicio.`);
      return said(d().openApp(app.appId) ? `Abriendo ${app.name}.` : `No pude abrir ${app.name}.`);
    }
    case 'window': {
      const result = await d().windowCommand(action.command);
      return said(result?.ok ? WINDOW_REPLY[action.command] : 'No encontré una ventana para ordenar.');
    }
    case 'find': {
      const found = await d().findFiles(action.query);
      const reply = require('./plus/find-files').describeResults(action.query, found);
      if (!found.results[0]) return said(reply);
      d().revealFile(found.results[0].path);
      return { reply, card: cards.findCard(found) };
    }
    case 'summarize': {
      const clip = String((await d().readClipboard()) || '').trim();
      if (!clip) return said('No tienes texto copiado.');
      const answer = await summarizeText(core.buildSummaryPrompt(clip));
      if (!answer?.ok) return said('No pude resumirlo: no hay una IA rápida disponible.');
      const summary = core.validateAction({ action: 'answer', text: answer.text })?.text;
      return summary ? said(summary, 'answer') : said('No pude resumirlo.');
    }
    default: return said('Eso no lo puedo hacer por voz.');
  }
}

// ---------------------------------------------------------------------------
// Apps del menú Inicio (Windows)
// ---------------------------------------------------------------------------

function listApps() {
  if (process.platform !== 'win32') return Promise.resolve([]);
  if (Date.now() - appsCache.at < 10 * 60_000) return Promise.resolve(appsCache.apps);
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress'],
    { windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      if (error) return resolve(appsCache.apps);
      try {
        const parsed = JSON.parse(stdout || '[]');
        const apps = (Array.isArray(parsed) ? parsed : [parsed])
          .map(item => ({ name: String(item?.Name || ''), appId: String(item?.AppID || '') }))
          .filter(app => app.name && AUMID_PATTERN.test(app.appId) && !app.appId.includes('..'));
        appsCache = { at: Date.now(), apps };
        resolve(apps);
      } catch { resolve(appsCache.apps); }
    });
  });
}

function openApp(appId) {
  if (process.platform !== 'win32' || !AUMID_PATTERN.test(appId) || appId.includes('..')) return false;
  try {
    const child = spawn('explorer.exe', [`shell:AppsFolder\\${appId}`], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch { return false; }
}

// ---------------------------------------------------------------------------
// Descarga del modelo (33 MB; ver speech-models.js)
// ---------------------------------------------------------------------------

async function downloadModel() {
  if (findModel()) return { ok: true, status: describe() };
  if (download) return { ok: false, error: 'Ya se está descargando.' };
  if (d().platform !== 'win32') return { ok: false, error: 'La descarga del modelo es para Windows.' };
  download = { percent: 0, request: null };
  d().sendToRenderer('hey:state', describe());
  try {
    await d().installModel(path.join(d().userData(), 'models', 'kws'), {
      onRequest: (request) => { if (download) download.request = request; },
      onProgress: ({ percent }) => {
        if (!download || percent === download.percent) return;
        download.percent = percent;
        d().sendToRenderer('hey:state', describe());
      },
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  } finally {
    download = null;
    d().sendToRenderer('hey:state', describe());
    sync();
  }
}

/**
 * El modelo anterior solo sabía inglés y casi nunca oía «Hey Michi». Quien ya lo tenía recibe el
 * nuevo (33 MB) sin tener que buscar el botón: una vez por arranque y solo con Hey Michi encendido.
 */
function upgradeOldModel() {
  if (upgradeTried || d().settings().heyMichiModelDir) return;
  if (!fs.existsSync(path.join(d().userData(), 'models', 'kws', OLD_MODEL_NAME, 'tokens.txt'))) return;
  upgradeTried = true;
  void downloadModel().then((result) => { if (!result.ok) console.warn('[hey-michi] modelo nuevo:', result.error); });
}

// ---------------------------------------------------------------------------
// Ciclo de vida
// ---------------------------------------------------------------------------

function initHeyMichi() {
  d().onHelperMessage('wake', onWake);
  d().onHelperMessage('window-result', (message) => pendingWindow?.(message));
  d().onHelperStatus?.(() => { helperListening = false; startRequested = false; sync(); });
  d().voice.onVoiceState?.(() => { if (!['hearing', 'thinking', 'reply'].includes(status.state)) sync(); });
  try { require('./license').onChange(() => sync()); } catch {}
  // El modo juego no avisa de sus cambios aquí: un vistazo cada pocos segundos basta y no gasta.
  syncTimer = setInterval(() => { if (d().settings().heyMichi === true || helperListening) sync(); }, 4000);
  syncTimer.unref?.();
  sync();
}

function stopHeyMichi() {
  clearInterval(syncTimer);
  clearTimeout(captureTimer);
  clearTimeout(replyTimer);
  generation += 1;
  if (helperListening || startRequested) d().sendToHelper('wake stop');
  helperListening = false;
  startRequested = false;
  try { download?.request?.destroy(); } catch {}
}

function onSettingsChanged(previous = {}) {
  const settings = d().settings();
  if (previous.heyMichi !== settings.heyMichi) errorAt = 0;
  if (previous.heyMichiSensitivity !== settings.heyMichiSensitivity || previous.heyMichiModelDir !== settings.heyMichiModelDir) {
    // Nueva sensibilidad o modelo: se vuelve a empezar con el archivo de palabras nuevo.
    if (helperListening || startRequested) d().sendToHelper('wake stop');
    helperListening = false;
    startRequested = false;
  }
  if (settings.heyMichi !== true && ['hearing', 'thinking'].includes(status.state)) {
    generation += 1;
    d().voice.cancelCommand();
    status = { state: 'idle', reason: '', heard: '', reply: '' };
  }
  sync();
  d().sendToRenderer('hey:state', describe());
}

/** Solo para pruebas: sustituye las dependencias y reinicia el estado. */
function configureForTests(fake) {
  stopHeyMichi();
  deps = fake ? { ...fake } : null;
  status = { state: 'off', reason: 'disabled', heard: '', reply: '' };
  helperListening = false;
  startRequested = false;
  download = null;
  upgradeTried = false;
  generation = 0;
  errorAt = 0;
}

module.exports = {
  initHeyMichi, listApps, openApp, stopHeyMichi, onSettingsChanged, describe, downloadModel, sync, run, findModel, askMichi,
  configureForTests, MODEL_NAME, MODEL_URL, _internal: { onWake, handleHeard, startCommand, runRoutine },
};
