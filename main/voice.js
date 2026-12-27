// =============================================================================
//  main/voice.js — Dictado por Voz Local estilo «Murmur» (Fase 15)
// -----------------------------------------------------------------------------
//  Controla la captura de audio por WinHelper, la transcripción local (Parakeet si
//  está descargado, Whisper si no; ver dictationModel),
//  detección de permisos de privacidad del micrófono en Windows, ciclo de estados
//  y atajo global de dictado.
// =============================================================================

'use strict';

const electron = require('electron');
const app = electron?.app;
const clipboard = electron?.clipboard;
const shell = electron?.shell;

const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const { execFile, execFileSync } = require('node:child_process');
const { state, ROOT_DIR } = require('./state');
const { sendToRenderer } = require('./bridge');
const { sendToHelper, onHelperMessage, getHelperStatus } = require('./helper');
const { addNotice, clearNotice } = require('./notices');
const speechModels = require('./speech-models');

const MODEL_FILENAME = 'ggml-base.bin';
const MODEL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin';

let voiceState = 'idle'; // 'idle' | 'recording' | 'transcribing' | 'done' | 'error' | 'answer' (lo que hizo Hey Michi)
let voiceError = null;
let voiceErrorMessage = null;
let lastTranscript = '';
let recordingStartedAt = 0;
let downloadRequest = null;
let preciseDownload = null; // { phase, percent, request } mientras baja el modelo preciso
let errorTimer = null; // Temporizador para auto-recuperación de estado 'error' -> 'idle'
// Hey Michi: mientras graba una orden, el texto va a Hey Michi y no a la tarjeta de dictado.
let commandCapture = null; // { onLevel, onTranscript, onError }
// Hey Michi ya oyó la orden: la tarjeta sigue abierta con lo que dijiste mientras Michi la entiende,
// y luego con lo que hizo (estado 'answer'). Antes se cerraba al llegar el texto y no se veía nada.
let commandHold = null; // { heard, onDismiss }
let polishRun = 0; // cuenta los repasos de Qwen3 (Premium)
let polishing = false; // Qwen3 está repasando un dictado
const stateListeners = new Set();

// Configuración y variables de caché para la comprobación de privacidad del micrófono
const MIC_CHECK_TTL_MS = 10000; // TTL de 10 segundos para evitar consultas redundantes a reg.exe
let cachedMicPermission = true;
let lastMicCheckTime = 0;
let micCheckPendingPromise = null;

/** Dónde debe buscarse el modelo si no se especifica ruta absoluta. */
function getModelsDirectory() {
  if (app && typeof app.isPackaged === 'boolean' && app.isPackaged && typeof app.getPath === 'function') {
    return path.join(app.getPath('userData'), 'models');
  }
  return path.join(ROOT_DIR, 'models');
}

/** Lo que la persona escribió en «Modelo de dictado» de la Casa, o ''. */
function configuredModel() {
  const configured = state.settings?.voiceModelPath;
  return typeof configured === 'string' ? configured.trim() : '';
}

/** Carpetas donde puede haber modelos, de la preferida a la última. */
function modelFolders() {
  const folders = [getModelsDirectory()];
  if (app && typeof app.getPath === 'function') {
    try { folders.push(path.join(app.getPath('userData'), 'models')); } catch { /* aún no disponible */ }
  }
  if (app && app.isPackaged && process.resourcesPath) folders.push(path.join(process.resourcesPath, 'models'));
  return folders;
}

/**
 * Ruta del archivo de Whisper (ggml-base.bin u otro .bin elegido). Lo usan los subtítulos, las
 * notas de reunión y el dictado cuando no está el modelo preciso.
 */
function resolveModelPath() {
  const configured = configuredModel();
  if (configured && !isPreciseFolder(configured)) return configured;
  const files = modelFolders().map(folder => path.join(folder, MODEL_FILENAME));
  return files.find(file => fs.existsSync(file)) || files[0];
}

/** ¿Hay un Whisper utilizable (> 1 MB)? */
function isWhisperAvailable() {
  try {
    const file = resolveModelPath();
    return fs.existsSync(file) && fs.statSync(file).size > 1024 * 1024;
  } catch {
    return false;
  }
}

function isPreciseFolder(folder) {
  return speechModels.isComplete(speechModels.MODELS.parakeet, folder);
}

/** Carpeta del modelo preciso (Parakeet) si está descargado, o ''. */
function preciseModelPath() {
  const configured = configuredModel();
  if (configured && isPreciseFolder(configured)) return configured;
  return modelFolders().map(folder => path.join(folder, speechModels.MODELS.parakeet.folder)).find(isPreciseFolder) || '';
}

/**
 * Con qué se dicta: { engine: 'precise' | 'whisper', path }, o null si no hay nada. Manda lo que la
 * persona haya elegido; si no eligió, el preciso cuando está y entiende el idioma.
 */
function dictationModel() {
  const configured = configuredModel();
  const chosen = configured && path.basename(configured) !== MODEL_FILENAME && !isPreciseFolder(configured);
  if (chosen && isWhisperAvailable()) return { engine: 'whisper', path: configured };
  const precise = preciseModelPath();
  if (precise && speechModels.speaksLanguage(state.settings?.voiceLanguage)) return { engine: 'precise', path: precise };
  return isWhisperAvailable() ? { engine: 'whisper', path: resolveModelPath() } : null;
}

/** ¿Se puede dictar? (con cualquiera de los dos modelos) */
function isModelAvailable() {
  return dictationModel() !== null;
}

/** Evalúa si la salida del comando reg.exe indica acceso denegado. */
function isDeniedRegOutput(stdout) {
  return /Value\s+REG_SZ\s+Deny/i.test(stdout || '');
}

/** Ejecuta la consulta de registro síncrona (utilizada en arranque en frío o comprobación forzada). */
function queryMicPermissionSync() {
  if (process.platform !== 'win32') return true;

  try {
    // 1. Permiso global del usuario
    const globalOut = execFileSync(
      'reg.exe',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone', '/v', 'Value'],
      { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }
    );
    if (isDeniedRegOutput(globalOut)) {
      cachedMicPermission = false;
      lastMicCheckTime = Date.now();
      return false;
    }

    // 2. Permiso para aplicaciones de escritorio (NonPackaged)
    const nonPackagedOut = execFileSync(
      'reg.exe',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged', '/v', 'Value'],
      { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }
    );
    if (isDeniedRegOutput(nonPackagedOut)) {
      cachedMicPermission = false;
      lastMicCheckTime = Date.now();
      return false;
    }

    cachedMicPermission = true;
    lastMicCheckTime = Date.now();
    return true;
  } catch {
    // Si no se puede leer la clave, permitimos el intento y dejamos que WinHelper reporte error de hardware
    cachedMicPermission = true;
    lastMicCheckTime = Date.now();
    return true;
  }
}

/** Refresca asíncronamente los permisos de micrófono sin bloquear el bucle de eventos. */
function refreshMicPermissionAsync() {
  if (process.platform !== 'win32') {
    cachedMicPermission = true;
    lastMicCheckTime = Date.now();
    return Promise.resolve(true);
  }

  if (micCheckPendingPromise) {
    return micCheckPendingPromise;
  }

  micCheckPendingPromise = new Promise((resolve) => {
    const regKeyGlobal = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';
    const regKeyNonPackaged = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged';

    const queryKey = (key) =>
      new Promise((resKey) => {
        execFile(
          'reg.exe',
          ['query', key, '/v', 'Value'],
          { encoding: 'utf8', windowsHide: true },
          (err, stdout) => {
            if (err) return resKey('');
            resKey(stdout || '');
          }
        );
      });

    Promise.all([queryKey(regKeyGlobal), queryKey(regKeyNonPackaged)])
      .then(([globalOut, nonPackagedOut]) => {
        const denied = isDeniedRegOutput(globalOut) || isDeniedRegOutput(nonPackagedOut);
        const previous = cachedMicPermission;
        cachedMicPermission = !denied;
        lastMicCheckTime = Date.now();
        micCheckPendingPromise = null;

        // Si el estado de permisos cambió externamente, notificar al Renderer
        if (previous !== cachedMicPermission) {
          sendToRenderer('voice:status', getVoiceStatus());
        }
        resolve(cachedMicPermission);
      })
      .catch(() => {
        cachedMicPermission = true;
        lastMicCheckTime = Date.now();
        micCheckPendingPromise = null;
        resolve(true);
      });
  });

  return micCheckPendingPromise;
}

/**
 * Comprueba los permisos de privacidad de Windows para el micrófono.
 * Implementa caché con TTL de 10 segundos y patrón stale-while-revalidate no bloqueante.
 * 
 * @param {boolean|{forceRefresh?: boolean, sync?: boolean}} [options]
 * @returns {boolean} true si el micrófono está permitido; false si está denegado.
 */
function checkMicPermission(options = {}) {
  if (process.platform !== 'win32') return true;

  const force = typeof options === 'boolean' ? options : Boolean(options?.forceRefresh);
  const sync = typeof options === 'object' && options?.sync === true;
  const now = Date.now();

  // Si se solicita forzado síncrono explícito
  if (force && sync) {
    return queryMicPermissionSync();
  }

  // Si la caché es fresca y no se fuerza refresco, responder inmediatamente en 0 ms
  if (!force && lastMicCheckTime > 0 && (now - lastMicCheckTime) < MIC_CHECK_TTL_MS) {
    return cachedMicPermission;
  }

  // Arranque en frío (primera llamada sin caché previa): consulta síncrona
  if (lastMicCheckTime === 0) {
    return queryMicPermissionSync();
  }

  // Si la caché expiró: devolver valor en caché (stale) y actualizar en segundo plano (revalidate)
  refreshMicPermissionAsync();
  return cachedMicPermission;
}

/** Invalida la caché de permisos de micrófono para forzar una revalidación. */
function invalidateMicPermissionCache() {
  lastMicCheckTime = 1; // Marca como expirada pero ya inicializada
  return refreshMicPermissionAsync();
}

/** Abre la configuración de privacidad del micrófono de Windows 11 e invalida la caché. */
function openMicPrivacySettings() {
  invalidateMicPermissionCache();
  if (shell && typeof shell.openExternal === 'function') {
    shell.openExternal('ms-settings:privacy-microphone').catch((err) => {
      console.warn('[voice] No se pudo abrir configuración de privacidad:', err.message);
    });
  }
}

/** Actualiza el estado del módulo de voz, limpia timers previos y programa auto-recuperación ante error. */
function setVoiceState(newState, extra = {}) {
  if (errorTimer) {
    clearTimeout(errorTimer);
    errorTimer = null;
  }

  voiceState = newState;
  voiceError = newState === 'error' ? extra.error || null : null;
  voiceErrorMessage = newState === 'error' ? extra.message || null : null;
  sendToRenderer('voice:status', { state: voiceState, shortcut: state.settings?.voiceShortcut, recordingStartedAt,
    ...(commandCapture || commandHold ? { mode: 'command' } : {}), ...extra });
  for (const listener of stateListeners) {
    try { listener(voiceState); } catch {}
  }

  if (newState === 'error') {
    errorTimer = setTimeout(() => {
      errorTimer = null;
      if (voiceState === 'error') {
        setVoiceState('idle');
      }
    }, 12000);
  }
}

/** Premium · dictado con puntuación (main/plus/dictation.js), o null. */
function smartDictation() {
  try {
    const smart = require('./plus/dictation');
    return smart.active() ? smart : null;
  } catch {
    return null;
  }
}

/** Enseña el dictado en la tarjeta o lo pega en la app donde estabas. */
function deliverTranscript(text, durationMs) {
  lastTranscript = String(text || '').trim();
  // El texto va antes que el estado: cuando el renderer recibe 'done' ya lo tiene.
  sendToRenderer('voice:onTranscript', {
    text: lastTranscript,
    durationMs,
  });

  if (lastTranscript && state.settings?.voicePasteOnFinish) {
    setVoiceState('idle', { lastTranscript });
    pasteToApp(lastTranscript);
  } else {
    // 'done' deja la tarjeta con el resultado hasta que se elija una acción o se pulse Esc.
    // Antes se mandaba 'idle': el renderer lo toma por "descartar" y la tarjeta nunca se veía.
    setVoiceState(lastTranscript ? 'done' : 'error', { lastTranscript, ...(lastTranscript ? {} : { error: 'no_speech' }) });
  }
}

/** Inicializa la escucha de eventos de voz procedentes de WinHelper. */
function initVoice() {
  // Calentamiento asíncrono preventivo de la caché de permisos (no bloquea el hilo principal)
  refreshMicPermissionAsync();

  onHelperMessage('voice', (msg) => {
    if (!msg || typeof msg !== 'object') return;

    switch (msg.event) {
      case 'level':
        if (commandCapture) {
          try { commandCapture.onLevel(Number(msg.level || 0)); } catch {}
        }
        sendToRenderer('voice:onLevel', {
          level: Number(msg.level || 0),
          peak: Number(msg.peak || 0),
          rms: Number(msg.rms || 0),
        });
        break;

      case 'partial':
        // Dictado en vivo: lo que llevas dicho, mientras sigues hablando (la isla lo escribe al momento).
        // Con «Hey Michi» también: así ves tu orden mientras la dices.
        if (voiceState !== 'recording') break;
        { // en una orden de Hey Michi, sin el «Hey Michi» del principio
          const said = String(msg.text || '').trim();
          sendToRenderer('voice:onPartial', { text: (commandCapture ? require('./hey-michi-core').trimWake(said) : said).slice(0, 2000) });
        }
        break;

      case 'transcript':
        if (!['recording', 'transcribing'].includes(voiceState)) break;
        if (commandCapture) {
          const capture = commandCapture;
          const heard = String(msg.text || '').trim();
          let shown = heard;
          try { shown = require('./hey-michi-core').trimWake(heard); } catch {}
          commandCapture = null;
          // La tarjeta no se cierra: enseña lo que dijiste (sin el «Hey Michi») mientras Michi lo entiende.
          commandHold = { heard: shown, onDismiss: capture.onDismiss || null };
          setVoiceState('transcribing', { phase: 'thinking', heard: shown.slice(0, 300) });
          try { capture.onTranscript(heard); } catch (error) { console.warn('[voice] Hey Michi:', error.message); }
          break;
        }
        {
          // Premium: órdenes habladas («coma», «punto y aparte»…), mayúsculas y ¿¡.
          const smart = smartDictation();
          const text = smart ? smart.format(msg.text) : String(msg.text || '').trim();
          const durationMs = Number(msg.durationMs || 0);
          if (text && smart?.wantsPolish()) {
            // Qwen3 repasa la puntuación; la tarjeta sigue en «transcribiendo» mientras tanto.
            const run = ++polishRun;
            polishing = true;
            setVoiceState('transcribing');
            smart.polish(text).then(polished => {
              if (run !== polishRun) return;
              polishing = false;
              if (voiceState === 'transcribing') deliverTranscript(polished || text, durationMs);
            });
            break;
          }
          deliverTranscript(text, durationMs);
        }
        break;

      case 'status':
        // Tras transcribir, el ayudante vuelve a 'idle' por su cuenta: la tarjeta no debe cerrarse por eso.
        if (msg.status === 'idle' && ['done', 'error'].includes(voiceState)) break;
        // Ni mientras se ve lo que dijiste a Hey Michi y lo que hizo Michi.
        if (commandHold) break;
        // Ni mientras Qwen3 repasa el dictado (Premium).
        if (msg.status === 'idle' && voiceState === 'transcribing' && polishing) break;
        if (msg.status === 'recording' || msg.status === 'transcribing' || msg.status === 'idle') {
          setVoiceState(msg.status);
        }
        break;

      case 'error':
        console.warn(`[voice] Error de WinHelper: ${msg.error} — ${msg.message}`);
        if (commandCapture) {
          const capture = commandCapture;
          commandCapture = null;
          // Hey Michi enseña en la misma tarjeta por qué no pudo oírte (sin cerrarla antes: parpadeaba)
          try { capture.onError(msg.error, msg.message); } catch {}
          if (!commandHold) setVoiceState('idle');
          if (msg.error !== 'mic_permission_denied') break;
          endCommand();
        }
        if (msg.error === 'mic_permission_denied') {
          addNotice({
            key: 'voice-mic-denied',
            kind: 'error',
            tone: 'danger',
            title: 'Micrófono bloqueado',
            text: 'Windows no permite el acceso al micrófono. Actívalo en Configuración de privacidad.',
            alert: true,
          });
        }
        setVoiceState('error', { error: msg.error, message: msg.message });
        break;
    }
  });
}

/** Alterna inicio o detención del dictado al presionar el atajo global (Control+Alt+D). */
function toggleVoice() {
  if (voiceState === 'recording') {
    stopVoice();
  } else if (voiceState === 'idle' || voiceState === 'error' || voiceState === 'done' || commandHold) {
    startVoice();
  }
}

/** Inicia la grabación del micrófono tras validar permisos y modelo. */
function startVoice() {
  const { setExpanded } = require('./window');
  setExpanded(false, { restoreFocus: false });
  if (state.aiQuickOpen) require('./ai-quick').closeAiQuick({ restoreFocus: false, keepMouseInteractive: true });
  if (voiceState === 'error' || voiceState === 'done') {
    setVoiceState('idle');
  }
  // Hey Michi aún enseña tu orden o lo que hizo: el dictado la cierra y empieza
  if (commandHold) cancelVoice();
  if (voiceState !== 'idle') return false;

  // 1. Verificación de permisos de privacidad
  let micAllowed = checkMicPermission();
  if (!micAllowed) {
    // Si la caché indicaba denegado, forzar revalidación síncrona por si el usuario lo activó en Windows Settings
    micAllowed = checkMicPermission({ forceRefresh: true, sync: true });
  }
  if (!micAllowed) {
    setVoiceState('error', { error: 'mic_permission_denied' });
    addNotice({
      key: 'voice-mic-denied',
      kind: 'error',
      tone: 'danger',
      title: 'Micrófono bloqueado',
      text: 'Windows no permite el acceso al micrófono. Pulsa aquí para abrir Privacidad.',
      alert: true,
    });
    return false;
  }
  clearNotice('voice-mic-denied');

  // 2. Verificación de existencia del modelo de voz
  const model = dictationModel();
  if (!model) {
    setVoiceState('error', { error: 'model_missing', modelPath: resolveModelPath() });
    addNotice({
      key: 'voice-model-missing',
      kind: 'error',
      tone: 'warning',
      title: 'Falta el modelo de dictado',
      text: 'Descárgalo una vez en Ajustes › Voz. Después dictas sin internet.',
      alert: true,
    });
    return false;
  }
  clearNotice('voice-model-missing');

  // 3. Verificación de estado de WinHelper
  if (getHelperStatus() !== 'ok') {
    setVoiceState('error', { error: 'helper_not_ready' });
    console.warn('[voice] No se puede iniciar: WinHelper no está listo.');
    return false;
  }

  // 4. Enviar orden a WinHelper
  const options = {
    modelPath: model.path,
    language: state.settings?.voiceLanguage || 'es',
  };

  lastTranscript = '';
  recordingStartedAt = Date.now();
  sendToHelper(`voice start ${JSON.stringify(options)}`);
  setVoiceState('recording', { language: options.language });
  return true;
}

/**
 * Hey Michi: graba una orden corta con el mismo modelo del dictado. El texto
 * no va a la tarjeta de dictado ni se pega: llega a handlers.onTranscript.
 */
function captureCommand(handlers) {
  if (voiceState === 'error' || voiceState === 'done') setVoiceState('idle');
  if (voiceState !== 'idle' || commandCapture) return { ok: false, error: 'busy' };
  if (!checkMicPermission()) return { ok: false, error: 'mic_permission_denied' };
  const model = dictationModel();
  if (!model) return { ok: false, error: 'model_missing' };
  if (getHelperStatus() !== 'ok') return { ok: false, error: 'helper_not_ready' };
  const noop = () => {};
  endCommand();
  commandCapture = { onLevel: handlers?.onLevel || noop, onTranscript: handlers?.onTranscript || noop, onError: handlers?.onError || noop,
    onDismiss: handlers?.onDismiss || null };
  lastTranscript = '';
  recordingStartedAt = Date.now();
  // afterWake: el ayudante sigue con el micrófono que ya tenía abierto y con lo último que oyó.
  sendToHelper(`voice start ${JSON.stringify({ modelPath: model.path, language: state.settings?.voiceLanguage || 'es', afterWake: true })}`);
  setVoiceState('recording', { language: state.settings?.voiceLanguage || 'es' });
  return { ok: true };
}

/** Hey Michi: el usuario calló; se transcribe la orden. */
function finishCommand() {
  if (!commandCapture || voiceState !== 'recording') return false;
  setVoiceState('transcribing');
  sendToHelper('voice stop');
  return true;
}

/** Hey Michi: se descarta la orden sin transcribir. */
function cancelCommand() {
  if (!commandCapture) return false;
  const capture = commandCapture;
  commandCapture = null;
  if (voiceState === 'recording' || voiceState === 'transcribing') sendToHelper('voice cancel');
  setVoiceState('idle');
  try { capture.onError('cancelled'); } catch {}
  return true;
}

function isCapturingCommand() {
  return commandCapture !== null;
}

/**
 * Hey Michi: la tarjeta enseña lo que dijiste y lo que hizo Michi (o por qué no pudo).
 * tone: 'ok' si lo hizo, 'warn' si no entendió o no pudo. card: la respuesta en partes (hey-michi-card.js).
 */
function showCommandResult({ heard = '', reply = '', tone = 'ok', card = null } = {}) {
  if (commandCapture) return false;
  commandHold = { heard: String(heard || '').slice(0, 300), onDismiss: commandHold?.onDismiss || null };
  setVoiceState('answer', { heard: commandHold.heard, reply: String(reply || '').slice(0, 400), tone: tone === 'warn' ? 'warn' : 'ok', card });
  return true;
}

/** Hey Michi: cierra la tarjeta de la orden (vuelve la isla de siempre). */
function endCommand() {
  if (!commandHold) return false;
  commandHold = null;
  if (['transcribing', 'answer'].includes(voiceState)) setVoiceState('idle');
  return true;
}

function getVoiceState() {
  return voiceState;
}

/** Avisa de cada cambio de estado del dictado (Hey Michi deja de escuchar mientras se dicta). */
function onVoiceState(listener) {
  stateListeners.add(listener);
  return () => stateListeners.delete(listener);
}

/** Detiene la grabación y activa la transcripción en WinHelper. */
function stopVoice() {
  if (voiceState !== 'recording') return false;
  require('./window').setExpanded(false, { restoreFocus: false });
  setVoiceState('transcribing');
  sendToHelper('voice stop');
  return true;
}

/** Cancela la grabación sin transcribir o limpia el estado de error. */
function cancelVoice() {
  if (commandCapture) return cancelCommand();
  if (commandHold) {
    // × o Esc sobre lo que hizo Michi: se cierra ya y Hey Michi vuelve a escuchar
    const dismiss = commandHold.onDismiss;
    endCommand();
    try { dismiss?.(); } catch {}
    return true;
  }
  if (voiceState === 'recording' || voiceState === 'transcribing') {
    polishRun += 1; // un repaso de Qwen3 en curso ya no se pega
    polishing = false;
    sendToHelper('voice cancel');
    setVoiceState('idle');
    return true;
  }
  if (voiceState === 'error' || voiceState === 'done') {
    setVoiceState('idle');
    return true;
  }
  return false;
}

/** Pega texto en la aplicación activa previa mediante SendInput. */
function pasteToApp(text) {
  const content = typeof text === 'string' && text ? text : lastTranscript;
  if (!content) return;

  if (clipboard && typeof clipboard.writeText === 'function') {
    clipboard.writeText(content);
  }

  // Aseguramos que la ventana de Notch libere el foco
  const notchWindow = require('./window');
  if (notchWindow && typeof notchWindow.setExpanded === 'function') {
    notchWindow.setExpanded(false, { restoreFocus: false });
  }

  setTimeout(() => {
    sendToHelper('paste-to-app');
  }, 100);
}

/** Devuelve el estado actual completo para el Renderer. */
function getVoiceStatus() {
  const model = dictationModel();
  return {
    state: voiceState,
    error: voiceError,
    message: voiceErrorMessage,
    recordingStartedAt,
    modelAvailable: model !== null,
    modelPath: model?.path || resolveModelPath(),
    engine: model?.engine || null, // 'precise' (Parakeet) | 'whisper' | null
    preciseReady: preciseModelPath() !== '',
    whisperReady: isWhisperAvailable(),
    downloading: preciseDownload ? { kind: 'precise', phase: preciseDownload.phase, percent: preciseDownload.percent }
      : downloadRequest ? { kind: 'whisper', phase: 'download', percent: whisperPercent } : null,
    micAllowed: checkMicPermission(),
    helperReady: getHelperStatus() === 'ok',
    language: state.settings?.voiceLanguage || 'es',
    shortcut: state.settings?.voiceShortcut || 'Control+Alt+D',
    lastTranscript,
  };
}

/**
 * Descarga un modelo de voz. 'precise' = Parakeet; 'whisper' = ggml-base.bin (subtítulos y otros
 * idiomas); sin decir cuál, lo que haga falta para poder dictar.
 */
async function downloadModel(kind) {
  if (kind === 'whisper') return downloadWhisper();
  if (kind === 'precise' ? preciseModelPath() !== '' : isModelAvailable()) {
    clearNotice('voice-model-missing');
    if (voiceState === 'error') setVoiceState('idle');
    return { ok: true, alreadyExists: true };
  }
  return downloadPrecise();
}

async function downloadPrecise() {
  if (preciseDownload) return { ok: false, error: 'download_in_progress' };
  const mine = { phase: 'download', percent: 0, request: null };
  preciseDownload = mine;
  const tell = () => sendToRenderer('voice:download-progress', { kind: 'precise', phase: mine.phase, percent: mine.percent });
  tell();
  try {
    await speechModels.install(speechModels.MODELS.parakeet, getModelsDirectory(), {
      onRequest: (request) => { mine.request = request; },
      onProgress: ({ phase, percent }) => { mine.phase = phase; mine.percent = percent; tell(); },
    });
    clearNotice('voice-model-missing');
    if (voiceState === 'error') setVoiceState('idle');
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  } finally {
    preciseDownload = null;
    sendToRenderer('voice:download-progress', { kind: 'precise', phase: 'done', percent: 100 });
  }
}

let whisperPercent = 0;

/** Descarga de Whisper ggml-base.bin (148 MB). */
async function downloadWhisper() {
  if (isWhisperAvailable()) {
    clearNotice('voice-model-missing');
    if (voiceState === 'error') {
      setVoiceState('idle');
    }
    return { ok: true, alreadyExists: true };
  }

  if (downloadRequest) {
    return { ok: false, error: 'download_in_progress' };
  }

  const targetDir = getModelsDirectory();
  if (!fs.existsSync(targetDir)) {
    try {
      fs.mkdirSync(targetDir, { recursive: true });
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  const targetFile = path.join(targetDir, MODEL_FILENAME);
  const tempFile = `${targetFile}.tmp`;

  return new Promise((resolve) => {
    let resolved = false;
    let fileStream = null;
    let activeRes = null;

    function cleanup(err) {
      if (resolved) return;
      resolved = true;
      downloadRequest = null;

      if (activeRes) {
        try { activeRes.destroy(); } catch {}
        activeRes = null;
      }

      if (fileStream) {
        try { fileStream.destroy(); } catch {}
        fileStream = null;
      }

      try {
        if (fs.existsSync(tempFile)) {
          fs.unlinkSync(tempFile);
        }
      } catch {}

      resolve({ ok: false, error: err ? (err.message || String(err)) : 'download_failed' });
    }

    function onSuccess() {
      if (resolved) return;
      resolved = true;
      downloadRequest = null;
      activeRes = null;
      fileStream = null;

      try {
        fs.renameSync(tempFile, targetFile);
        clearNotice('voice-model-missing');
        setVoiceState('idle');
        sendToRenderer('voice:status', getVoiceStatus());
        resolve({ ok: true });
      } catch (err) {
        try {
          if (fs.existsSync(tempFile)) {
            fs.unlinkSync(tempFile);
          }
        } catch {}
        resolve({ ok: false, error: err.message });
      }
    }

    const MAX_REDIRECTS = 5;

    function getWithRedirects(urlStr, redirectCount = 0) {
      if (redirectCount > MAX_REDIRECTS) {
        cleanup(new Error('Demasiadas redirecciones al descargar el modelo'));
        return;
      }

      let parsedUrl;
      try {
        parsedUrl = new URL(urlStr);
      } catch (urlErr) {
        cleanup(new Error(`URL de descarga inválida: ${urlErr.message}`));
        return;
      }

      // Solo HTTPS (también en redirecciones): el modelo no lleva checksum y lo carga código nativo.
      if (parsedUrl.protocol !== 'https:') {
        cleanup(new Error('La descarga del modelo solo admite HTTPS'));
        return;
      }
      const client = https;

      const req = client.get(parsedUrl, (res) => {
        // 1. Manejo de redirecciones HTTP (301, 302, 303, 307, 308)
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume(); // Consumir flujo para liberar socket de inmediato
          let nextUrl;
          try {
            nextUrl = new URL(res.headers.location, parsedUrl).toString();
          } catch {
            cleanup(new Error(`Cabecera Location de redirección inválida: ${res.headers.location}`));
            return;
          }
          getWithRedirects(nextUrl, redirectCount + 1);
          return;
        }

        // 2. Manejo de error de código de estado HTTP (no 200)
        if (res.statusCode !== 200) {
          res.resume(); // Consumir flujo de error para liberar socket
          cleanup(new Error(`HTTP ${res.statusCode}`));
          return;
        }

        // 3. Respuesta 200 OK — Crear flujo de escritura en disco
        activeRes = res;

        res.on('error', (err) => {
          cleanup(err);
        });

        fileStream = fs.createWriteStream(tempFile);
        fileStream.on('error', (err) => {
          cleanup(err);
        });

        fileStream.on('finish', () => {
          fileStream.close((err) => {
            if (err) {
              cleanup(err);
            } else {
              onSuccess();
            }
          });
        });

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10);
        let downloadedBytes = 0;

        res.on('data', (chunk) => {
          downloadedBytes += chunk.length;
          const percent = totalBytes > 0 ? Math.round((downloadedBytes / totalBytes) * 100) : 0;
          if (percent === whisperPercent) return;
          whisperPercent = percent;
          sendToRenderer('voice:download-progress', {
            kind: 'whisper',
            phase: 'download',
            percent,
            downloadedBytes,
            totalBytes,
          });
        });

        res.pipe(fileStream);
      });

      downloadRequest = req;

      req.on('error', (err) => {
        cleanup(err);
      });
    }

    getWithRedirects(MODEL_URL);
  });
}

/** Cancela la grabación en curso y limpia timers/descargas activas si la aplicación va a cerrarse. */
function stopVoiceModule() {
  if (errorTimer) {
    clearTimeout(errorTimer);
    errorTimer = null;
  }
  if (voiceState === 'recording') {
    cancelVoice();
  }
  try { preciseDownload?.request?.destroy(); } catch {}
  if (downloadRequest) {
    try { downloadRequest.destroy(); } catch {}
    downloadRequest = null;
  }
}

module.exports = {
  initVoice,
  toggleVoice,
  startVoice,
  stopVoice,
  cancelVoice,
  pasteToApp,
  getVoiceStatus,
  captureCommand,
  finishCommand,
  cancelCommand,
  isCapturingCommand,
  showCommandResult,
  endCommand,
  getVoiceState,
  onVoiceState,
  resolveModelPath,
  isModelAvailable,
  isWhisperAvailable,
  dictationModel,
  checkMicPermission,
  openMicPrivacySettings,
  invalidateMicPermissionCache,
  downloadModel,
  stopVoiceModule,
};
