// =============================================================================
//  main/plus/listen.js — Subtítulos en vivo y notas de reunión (Premium)
// -----------------------------------------------------------------------------
//  Usa la escucha continua del WinHelper (LiveAudioModule.cs, Whisper en el
//  equipo). Subtítulos: audio del sistema → texto (traducido con Whisper al
//  inglés o con Qwen3 al español) en una franja encima de todo. Reunión: audio
//  del sistema («Otros») + micrófono («Tú») → transcripción → resumen con Qwen3
//  → nota en Memoria. El audio nunca se guarda; solo el texto.
// =============================================================================

'use strict';

const core = require('./listen-core');

let deps = null;
function defaultDeps() {
  const { state } = require('../state');
  const helper = require('../helper');
  const voice = require('../voice');
  return {
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    platform: process.platform,
    helperReady: () => helper.getHelperStatus() === 'ok',
    sendToHelper: helper.sendToHelper,
    onHelperMessage: helper.onHelperMessage,
    modelReady: () => voice.isWhisperAvailable(),
    modelPath: () => voice.resolveModelPath(),
    localAi: () => { try { return require('../local-ai').getLocalAi(); } catch { return null; } },
    createNote: (title, text) => require('../memory-vault').getNotchVault().create(title, text),
    addNotice: notice => require('../notices').addNotice(notice),
    sendToRenderer: require('../bridge').sendToRenderer,
    showCaptions: payload => require('./captions-window').showCaptions(payload),
    hideCaptions: () => require('./captions-window').hideCaptions(),
    now: () => Date.now(),
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

const IDLE = Object.freeze({ mode: null, phase: 'idle', sources: [], startedAt: 0, segments: 0, error: '', note: '' });
let status = { ...IDLE };
let segments = [];
let captions = [];
let plan = null;
let translating = Promise.resolve();
let pendingTranslations = 0;
let idleWaiter = null;
let subscribed = false;

function describe() {
  return { ...status, premium: d().premium(), modelReady: d().modelReady(), target: d().settings().liveCaptionsTarget || 'es' };
}

function publish(patch) {
  status = { ...status, ...patch };
  d().sendToRenderer('plus:listen', describe());
}

function subscribe() {
  if (subscribed) return;
  subscribed = true;
  d().onHelperMessage('listen', onListen);
}

/** mode: 'subtitles' | 'meeting'. */
function start(mode) {
  if (!['subtitles', 'meeting'].includes(mode)) return { ok: false, error: 'Modo desconocido.' };
  const name = mode === 'meeting' ? 'Las notas de reunión' : 'Los subtítulos en vivo';
  if (!d().premium()) return { ok: false, error: `${name} son parte de Michi Premium.` };
  if (d().platform !== 'win32' || !d().helperReady()) return { ok: false, error: 'El ayudante de Windows de Michi no está listo.' };
  if (!d().modelReady()) return { ok: false, error: 'Descarga Whisper en la Casa › Voz para que Michi entienda el audio.' };
  if (status.phase !== 'idle') {
    return status.mode === mode ? { ok: true, already: true } : { ok: false, error: 'Michi ya está escuchando. Detén lo otro primero.' };
  }
  subscribe();
  segments = [];
  captions = [];
  const settings = d().settings();
  plan = mode === 'subtitles'
    ? core.planTranslation(settings.liveCaptionsTarget || 'es', { qwenReady: Boolean(d().localAi()?.textReady?.()) })
    : { whisperTranslate: false, qwen: false, target: 'off' };
  const options = mode === 'subtitles'
    ? { sources: ['system'], language: 'auto', translate: plan.whisperTranslate, live: true }
    : { sources: ['system', 'mic'], language: settings.voiceLanguage === 'en' ? 'en' : settings.voiceLanguage === 'auto' ? 'auto' : 'es', translate: false, live: false };
  d().sendToHelper(`listen start ${JSON.stringify({ ...options, model: d().modelPath() })}`);
  publish({ ...IDLE, mode, phase: 'starting', startedAt: d().now() });
  return { ok: true, plan };
}

async function stop() {
  if (status.phase === 'idle' || status.phase === 'saving') return { ok: true };
  const mode = status.mode;
  d().sendToHelper('listen stop');
  if (mode === 'subtitles') {
    d().hideCaptions();
    publish({ ...IDLE });
    return { ok: true };
  }
  publish({ phase: 'saving' });
  // Whisper termina lo último que se dijo antes de avisar que paró.
  await new Promise(resolve => {
    const timer = setTimeout(resolve, 90_000);
    timer.unref?.();
    idleWaiter = () => { clearTimeout(timer); resolve(); };
  });
  idleWaiter = null;
  return saveMeeting();
}

/** Desde Ctrl+K o la Casa: empieza o termina, y lo cuenta en la isla. */
function toggle(mode) {
  if (status.phase !== 'idle' && status.mode === mode) return stop();
  const result = start(mode);
  const title = mode === 'meeting' ? 'Notas de reunión' : 'Subtítulos en vivo';
  if (!result.ok) d().addNotice({ key: 'plus-listen', title, text: result.error, kind: 'info', tone: 'warning' });
  else if (!result.already) {
    d().addNotice({
      key: 'plus-listen', title, kind: 'info', tone: 'info',
      text: mode === 'meeting'
        ? 'Michi escucha la llamada y tu micrófono. Avisa a los demás de que tomas notas. Termínala en Ctrl+K para guardarlas en Memoria.'
        : result.plan?.target === 'es' && !result.plan.qwen
          ? 'Los subtítulos salen abajo cuando suena algo. Descarga Qwen3 en la Casa para verlos traducidos al español.'
          : 'Los subtítulos salen abajo cuando suena algo.',
    });
  }
  return result;
}

function onListen(message) {
  if (!message || typeof message !== 'object') return;
  switch (message.event) {
    case 'state':
      if (message.state === 'listening' && status.phase === 'starting') publish({ phase: 'listening', sources: message.sources || [] });
      if (message.state === 'idle') idleWaiter?.();
      break;
    case 'segment': onSegment(message); break;
    case 'error': onError(message); break;
    default: break;
  }
}

function onSegment(message) {
  if (!['listening', 'saving'].includes(status.phase)) return;
  const text = core.cleanSegment(message.text);
  if (!text) return;
  const segment = { source: message.source === 'mic' ? 'mic' : 'system', text, startMs: Number(message.startMs) || 0, endMs: Number(message.endMs) || 0 };
  if (status.mode === 'meeting') {
    segments.push(segment);
    publish({ segments: segments.length });
    return;
  }
  if (plan?.qwen && !core.looksLike(text, plan.target)) translate(text);
  else pushCaption({ text });
}

function pushCaption(line) {
  captions = [...captions.slice(-3), line];
  const shown = captions.slice(-2);
  const texts = core.captionLines(shown);
  d().showCaptions({ lines: shown.map((item, index) => ({ text: texts[index], original: item.original || '' })), showOriginal: false });
  publish({ segments: status.segments + 1 });
}

function translate(text) {
  // Si Qwen3 se queda atrás, se muestra el original en vez de acumular retraso.
  if (pendingTranslations >= 2) { pushCaption({ text }); return; }
  pendingTranslations++;
  translating = translating.then(async () => {
    let shown = text;
    try {
      const local = d().localAi();
      const answer = await local.complete(core.buildTranslateMessages(text, plan.target), AbortSignal.timeout(20_000), { maxTokens: 200, temperature: 0.1, keepWarmMs: 90_000 });
      shown = core.cleanSegment(answer) || text;
    } catch { /* se muestra el original */ }
    pendingTranslations--;
    if (status.mode === 'subtitles' && status.phase === 'listening') pushCaption({ text: shown, original: shown === text ? '' : text });
  });
}

const ERRORS = {
  model_missing: 'Descarga Whisper en la Casa › Voz para que Michi entienda el audio.',
  mic_permission_denied: 'Windows no deja usar el micrófono. Actívalo en Configuración › Privacidad › Micrófono.',
  no_microphone: 'No hay ningún micrófono conectado; Michi solo escucha el audio del equipo.',
  capture_failed: 'No se pudo abrir el audio del equipo.',
  transcribe_failed: 'Whisper no pudo transcribir el audio.',
};

function onError(message) {
  const text = ERRORS[message.error] || 'Michi dejó de escuchar.';
  if (message.error === 'no_microphone' && status.mode === 'meeting') {
    d().addNotice({ key: 'plus-listen', title: 'Notas de reunión', text, kind: 'info', tone: 'warning' });
    return;
  }
  const mode = status.mode;
  if (mode === 'meeting' && segments.length) {
    // Lo transcrito hasta aquí no se pierde.
    d().sendToHelper('listen stop');
    publish({ phase: 'saving' });
    void saveMeeting();
    return;
  }
  d().hideCaptions();
  d().addNotice({ key: 'plus-listen', title: mode === 'meeting' ? 'Notas de reunión' : 'Subtítulos en vivo', text, kind: 'info', tone: 'warning' });
  publish({ ...IDLE, error: text });
}

async function summarize(transcript) {
  const local = d().localAi();
  if (!transcript || !local?.textReady?.()) return null;
  const parts = core.splitTranscript(transcript);
  const results = [];
  for (const [index, part] of parts.entries()) {
    try {
      results.push(await local.complete(core.buildMeetingMessages(part, { index, total: parts.length }), AbortSignal.timeout(180_000),
        { schema: core.meetingSchema(), maxTokens: 900, temperature: 0.2 }));
    } catch { /* esa parte queda solo en la transcripción */ }
  }
  return results.length ? core.mergeSummaries(results) : null;
}

async function saveMeeting() {
  const startedAt = status.startedAt;
  const endedAt = d().now();
  const kept = segments;
  segments = [];
  if (!kept.length) {
    d().addNotice({ key: 'plus-listen', title: 'Notas de reunión', text: 'No se oyó ninguna voz, así que no guardé notas.', kind: 'info', tone: 'info' });
    publish({ ...IDLE });
    return { ok: true, saved: false };
  }
  const summary = await summarize(core.meetingTranscript(kept));
  const note = core.meetingNote({ summary, segments: kept, startedAt, endedAt });
  let result = await d().createNote(note.title, note.text);
  for (let copy = 2; result?.error === 'exists' && copy <= 9; copy++) result = await d().createNote(`${note.title} (${copy})`, note.text);
  if (!result?.ok) {
    d().addNotice({ key: 'plus-listen', title: 'Notas de reunión', text: 'No pude guardar la nota en Memoria.', kind: 'info', tone: 'warning' });
    publish({ ...IDLE, error: 'No pude guardar la nota en Memoria.' });
    return { ok: false };
  }
  const title = result.note?.title || note.title;
  d().addNotice({
    key: 'plus-listen', title: 'Notas de reunión',
    text: summary ? `Guardé «${title}» en Memoria con el resumen y las tareas.` : `Guardé «${title}» en Memoria (solo la transcripción: descarga Qwen3 para el resumen).`,
    kind: 'info', tone: 'info',
  });
  publish({ ...IDLE, note: title });
  return { ok: true, saved: true, title, summarized: Boolean(summary) };
}

function stopListening() {
  if (status.phase !== 'idle') d().sendToHelper('listen stop');
  d().hideCaptions();
}

/** Solo para pruebas. */
function configureForTests(fake) {
  deps = fake ? { ...fake } : null;
  status = { ...IDLE };
  segments = [];
  captions = [];
  plan = null;
  translating = Promise.resolve();
  pendingTranslations = 0;
  idleWaiter = null;
  subscribed = false;
}

module.exports = { start, stop, toggle, describe, stopListening, configureForTests, _internal: { onListen, settle: () => translating } };
