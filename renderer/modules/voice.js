// =============================================================================
//  renderer/modules/voice.js — Dictado por Voz Local (Fase 15, estilo Murmur)
// -----------------------------------------------------------------------------
//  Maneja la interfaz de dictado por voz en la isla dinámica:
//    • Visualización de ondas de micrófono reactivas a 24 Hz durante la grabación
//    • Cero consumo de CPU en reposo mediante beat.js (stopOnBeat)
//    • Botones post-transcripción: pegar en app activa, enviar a IA o copiar
//    • Tecla Escape para cancelar o cerrar
// =============================================================================

import { $, animate, getMotionScale, isMotionReduced } from './utils.js';
import { transientCue } from './transient-motion.js';
import { springEasing } from './spring.js';
import { state } from './state.js';
import { updateShape, onShapeChange } from './island.js';
import { runOnFrames, stopOnBeat } from './beat.js';
import { startListenHalo, setListenLevel, stopListenHalo, showVoiceLight } from './light.js';
import { playClipboardMotion } from './clipboard-motion.js';
import { showPasteHandoff } from './key-cue.js';
import { createVoiceRibbons } from './voice-ribbons.js';

// La voz nace en el centro y llega a los extremos con un pequeño retraso.
const ENVELOPE = [0.24, 0.44, 0.7, 0.92, 1.1, 0.92, 0.7, 0.44, 0.24];

let bannerEl = null;
let statusTextEl = null;
let shortcutHintEl = null;
let spinnerEl = null;
let waveformEl = null;
let ribbons = null; // cintas de luz del borrador (voice-ribbons.js)
let waveAuraEl = null;
let waveRibbonEl = null;
let waveFilamentEl = null;
let barEls = [];
let resultWrapEl = null;
let transcriptEl = null;
let actionsEl = null;
let pasteBtnEl = null;
let aiBtnEl = null;
let copyBtnEl = null;
let closeBtnEl = null;

let currentLevel = 0;
let currentTranscript = '';
let isRecording = false;
let smoothLevel = 0;
let waveLastFrame = 0;
let waveRunning = false;
let processingRunning = false;
let errorDismissTimer = null;
let statusGeneration = 0;
let recordingStartedAt = 0;
let durationTimer = null;
let copyResetTimer = null;
let fullscreenHidden = false;
let appPaused = false;
let lastEnergyStr = '';
let lastRibbonPath = '';
let lastAuraPath = '';
let lastFilamentPath = '';
let lastSignalStep = '';
let lastProcessTurn = '';
const lastSignals = ['', '', '', ''];
let barsAtRest = false;
const lastBarTransforms = [];
const lastBarOpacities = [];
const levelTrail = Array(9).fill(0);
const voiceAnimations = new Set();

function isVoiceVisible() {
  return state.shape === 'voice' && !document.hidden && !fullscreenHidden && !appPaused;
}

function cancelVoiceAnimations() {
  for (const effect of [...voiceAnimations]) effect.cancel();
  voiceAnimations.clear();
}

function animateVoice(element, frames, options = {}) {
  if (!isVoiceVisible() || isMotionReduced()) return;
  const scale = getMotionScale();
  if (!scale) return;
  const effect = animate(element, frames, { ...options, duration: (options.duration ?? 300) * scale, delay: (options.delay ?? 0) * scale });
  if (!effect) return;
  voiceAnimations.add(effect);
  effect.onfinish = effect.oncancel = () => voiceAnimations.delete(effect);
}

function cueVoice(element, role, variant) {
  const { frames, opacity, options } = transientCue(role, variant);
  animateVoice(element, frames, options);
  animateVoice(element, opacity, { ...options, duration: 172, easing: 'ease-out' });
}

function syncVoiceMotion() {
  syncDuration();
  const moving = isVoiceVisible() && !isMotionReduced();
  if (bannerEl) bannerEl.dataset.motionActive = String(moving);
  if (!moving) cancelVoiceAnimations();
  if (moving && isRecording) startWaveformAnimation();
  else stopWaveformAnimation();
  if (moving && state.voice?.status === 'transcribing') {
    startProcessingAnimation();
  } else stopOnBeat('voice-processing');
}

/** La espera usa ondas continuas a 24 Hz, en el mismo reloj que la escucha. */
function startProcessingAnimation() {
  if (processingRunning) return;
  processingRunning = true;
  barsAtRest = false;
  const scale = Math.max(.25, getMotionScale());
  let startedAt = null;
  runOnFrames('voice-processing', now => {
    if (!isVoiceVisible() || isMotionReduced() || state.voice?.status !== 'transcribing') {
      stopOnBeat('voice-processing');
      return;
    }
    if (startedAt === null) startedAt = now;
    const elapsed = (now - startedAt) / scale;
    const phase = elapsed * .0042;
    const signalStep = String(Math.floor(elapsed / 125) % 8);
    if (signalStep !== lastSignalStep) {
      lastSignalStep = signalStep;
      bannerEl.dataset.signalStep = signalStep;
    }
    const processTurn = `${(elapsed * .1286 % 360).toFixed(2)}deg`;
    if (processTurn !== lastProcessTurn) {
      lastProcessTurn = processTurn;
      bannerEl.style.setProperty('--voice-process-turn', processTurn);
    }
    for (let i = 0; i < 4; i++) {
      const value = (.28 + (.5 + .5 * Math.sin(phase - i * .9)) * .58).toFixed(3);
      if (value !== lastSignals[i]) {
        lastSignals[i] = value;
        bannerEl.style.setProperty(`--signal-${'abcd'[i]}`, value);
      }
    }
    barEls.forEach((bar, index) => {
      const distance = Math.abs(index - 4);
      const wave = .5 + .5 * Math.sin(phase - distance * .6);
      const height = .22 + wave * (.38 + ENVELOPE[index] * .16);
      const nextTransform = `scaleY(${height.toFixed(3)})`;
      if (lastBarTransforms[index] !== nextTransform) {
        lastBarTransforms[index] = nextTransform;
        bar.style.transform = nextTransform;
      }
      const nextOpacity = (.48 + wave * .4).toFixed(3);
      if (lastBarOpacities[index] !== nextOpacity) {
        lastBarOpacities[index] = nextOpacity;
        bar.style.opacity = nextOpacity;
      }
    });
  }, { onStop: () => {
    processingRunning = false;
    lastSignalStep = '';
    lastProcessTurn = '';
    lastSignals.fill('');
    delete bannerEl.dataset.signalStep;
    for (const name of ['--voice-process-turn', '--signal-a', '--signal-b', '--signal-c', '--signal-d']) bannerEl.style.removeProperty(name);
  } });
}

function syncTranscript(text) {
  currentTranscript = String(text || '').slice(0, 20000);
  if (state.voice) state.voice.transcript = currentTranscript;
  if (transcriptEl && transcriptEl.value !== currentTranscript) transcriptEl.value = currentTranscript;
  const rows = Math.min(CARD_MAX_ROWS, Math.max(2, currentTranscript.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 52)), 0)));
  if (transcriptEl) transcriptEl.style.height = `${rows * CARD_ROW_PX + 22}px`;
  $('island')?.style.setProperty('--voice-card-h', `${CARD_BASE_PX + rows * CARD_ROW_PX}px`);
  for (const button of [pasteBtnEl, aiBtnEl, copyBtnEl]) if (button) button.disabled = !currentTranscript.trim();
}

function syncDuration() {
  clearInterval(durationTimer);
  durationTimer = null;
  if (!isRecording || !isVoiceVisible()) return;
  const update = () => {
    const seconds = Math.max(0, Math.floor((Date.now() - recordingStartedAt) / 1000));
    const label = $('voice-duration');
    if (label) label.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  };
  update();
  durationTimer = setInterval(update, 1000);
}

/** Inicializa los listeners y enlaces de la interfaz de voz. */
// Altura de la tarjeta del resultado: cabecera + botones + filas de texto (hasta 6, luego hay scroll).
const CARD_BASE_PX = 148;
const CARD_ROW_PX = 21;
const CARD_MAX_ROWS = 6;

const FLAT_WAVE_PATH = 'M 0 17 C 45 17 135 17 180 17 C 135 17 45 17 0 17 Z';
const CALM_WAVE_PATH = 'M 0 17 C 45 14.2 90 11.8 135 14.8 C 158 16.4 170 17 180 17 C 170 17 158 17.6 135 19.2 C 90 22.2 45 19.8 0 17 Z';
const WAVE_POINTS = Array.from({ length: 25 }, (_, index) => {
  const u = index / 24;
  return { x: u * 180, u, distance: Math.abs(u * 2 - 1), envelope: Math.sin(Math.PI * u) ** .83 };
});

function setRibbonPath(ribbon, aura = ribbon, filament = ribbon) {
  if (waveRibbonEl && ribbon !== lastRibbonPath) {
    lastRibbonPath = ribbon;
    waveRibbonEl.setAttribute('d', ribbon);
  }
  if (waveAuraEl && aura !== lastAuraPath) {
    lastAuraPath = aura;
    waveAuraEl.setAttribute('d', aura);
  }
  if (waveFilamentEl && filament !== lastFilamentPath) {
    lastFilamentPath = filament;
    waveFilamentEl.setAttribute('d', filament);
  }
}

function traceVoicePath(points, closed = false) {
  const format = (value) => value.toFixed(1);
  let d = `M ${format(points[0][0])} ${format(points[0][1])}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [x, y] = points[i];
    const [nextX, nextY] = points[i + 1];
    d += ` Q ${format(x)} ${format(y)} ${format((x + nextX) / 2)} ${format((y + nextY) / 2)}`;
  }
  const [x, y] = points[points.length - 1];
  return `${d} L ${format(x)} ${format(y)}${closed ? ' Z' : ''}`;
}

function buildVoiceRibbonPaths(energy, now, trail) {
  const upper = [], lower = [], aura = [], filament = [];
  const time = now * .010;
  for (const { x, u, distance, envelope } of WAVE_POINTS) {
    const slot = distance * (trail.length - 1);
    const index = Math.floor(slot);
    const delayed = trail[index] + ((trail[index + 1] ?? trail[index]) - trail[index]) * (slot - index);
    const local = envelope * (.24 * energy + .76 * delayed);
    const phase = time - distance * 7.2 + u * 5;
    const axis = 17 + local * (4.7 * Math.sin(phase) + 2 * Math.cos(time * .63 - u * 10));
    const crest = envelope * .6 + local * (5.4 + 3.1 * Math.sin(phase * .8 + u * 15) ** 2);
    const trough = envelope * .6 + local * (4.6 + 3.8 * Math.cos(phase * .9 - u * 14) ** 2);
    upper.push([x, Math.max(2, axis - crest)]);
    lower.push([x, Math.min(32, axis + trough)]);
    aura.push([x, 17 - local * (8.5 * Math.sin(phase - .95) + 4 * Math.cos(u * 15 - time * .45))]);
    filament.push([x, axis + local * 4.8 * Math.sin(u * 18 - time * .74)]);
  }
  return {
    ribbon: traceVoicePath(upper.concat(lower.reverse()), true),
    aura: traceVoicePath(aura),
    filament: traceVoicePath(filament),
  };
}

export function initVoice() {
  bannerEl = $('voice-banner');
  if (!bannerEl) return;

  statusTextEl = $('voice-status-text');
  shortcutHintEl = $('voice-shortcut-hint');
  spinnerEl = $('voice-spinner');
  waveformEl = $('voice-waveform');
  ribbons = createVoiceRibbons(waveformEl);
  waveAuraEl = $('voice-wave-aura');
  waveRibbonEl = $('voice-wave-ribbon');
  waveFilamentEl = $('voice-wave-filament');
  barEls = [...document.querySelectorAll('.voice-bar')];
  resultWrapEl = $('voice-result-wrap');
  transcriptEl = $('voice-transcript');
  actionsEl = $('voice-actions');
  pasteBtnEl = $('voice-btn-paste');
  aiBtnEl = $('voice-btn-ai');
  copyBtnEl = $('voice-btn-copy');
  closeBtnEl = $('voice-btn-close');
  transcriptEl?.addEventListener('input', () => syncTranscript(transcriptEl.value));
  $('voice-cancel')?.addEventListener('click', dismissVoice);
  $('voice-retry')?.addEventListener('click', () => {
    if (state.voice?.error === 'mic_permission_denied') window.notch.voice?.openPrivacySettings();
    else if (state.voice?.error === 'model_missing') window.notch.openCasaDeClawd?.();
    else window.notch.voice?.start();
  });
  $('voice-stop')?.addEventListener('click', () => {
    if (isRecording) window.notch.voice?.stop();
  });

  // Acciones post-transcripción
  pasteBtnEl?.addEventListener('click', () => {
    pasteToApp(currentTranscript);
  });

  aiBtnEl?.addEventListener('click', () => {
    openInAiQuick(currentTranscript);
  });

  copyBtnEl?.addEventListener('click', () => {
    copyTranscript();
  });

  closeBtnEl?.addEventListener('click', () => {
    dismissVoice();
  });

  // Tecla Escape para detener grabación o descartar el banner
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !state.isExpanded && (state.shape === 'voice' || (!state.shape && state.voice && state.voice.status !== 'idle'))) {
      e.preventDefault();
      dismissVoice();
    }
  });

  // Conexión con los eventos IPC desde preload
  if (window.notch.voice) {
    window.notch.voice.onStatus(payload => {
      statusGeneration++;
      // el recorrido de Premium ya explica que no hay micrófono (recorrido.js): sin tarjeta de error por delante
      if (state.tourMic && ['mic_permission_denied', 'no_microphone'].includes(payload?.error)) return;
      handleVoiceStatus(payload);
    });
    window.notch.voice.onLevel(handleVoiceLevel);
    window.notch.voice.onTranscript(handleVoiceTranscript);
    window.notch.voice.onPartial?.(handleVoicePartial);
    const generation = statusGeneration;
    Promise.resolve(window.notch.voice.getStatus?.()).then(payload => {
      if (generation === statusGeneration && payload) handleVoiceStatus(payload);
    }).catch(() => {});
  }
  document.addEventListener('visibilitychange', syncVoiceMotion);
  onShapeChange(syncVoiceMotion);
  window.notch.onFullscreenChange?.(hidden => { fullscreenHidden = hidden; syncVoiceMotion(); });
  window.notch.onPausedChange?.(paused => { appPaused = paused; syncVoiceMotion(); });
  new MutationObserver(syncVoiceMotion).observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-reduce-motion'],
  });
}

/** Descarta la vista de voz y devuelve la isla a su estado anterior. */
export function dismissVoice() {
  clearTimeout(errorDismissTimer);
  errorDismissTimer = null;
  // Si había una tarjeta de resultado, main sigue en 'done': se lo decimos para que vuelva a 'idle'.
  if (['recording', 'transcribing', 'done', 'transcribed', 'error', 'answer'].includes(state.voice?.status)) window.notch.voice?.cancel();
  clearInterval(durationTimer);
  durationTimer = null;
  stopWaveformAnimation();
  stopOnBeat('voice-processing');
  cancelVoiceAnimations();
  stopListenHalo();
  if (state.voice) {
    state.voice.status = 'idle';
    state.voice.level = 0;
    state.voice.error = null;
  }
  const island = $('island');
  if (island) {
    delete island.dataset.voiceState;
  }
  if (bannerEl) {
    bannerEl.hidden = true;
    bannerEl.dataset.state = 'idle';
  }
  isRecording = false;
  updateShape();
}

/** Manejo de cambios de estado del motor de voz. */
function handleVoiceStatus(payload) {
  if (!payload) return;
  clearTimeout(errorDismissTimer);
  errorDismissTimer = null;
  const status = payload.state || payload.status || 'idle';
  const error = payload.error || null;
  const previousStatus = state.voice?.status;
  // Una sola medición al cambiar de fase permite continuar desde la onda visible.
  const previousWave = status === 'transcribing' && previousStatus !== status && isVoiceVisible() && !isMotionReduced()
    ? waveformEl?.getBoundingClientRect?.() : null;
  if (previousStatus !== status) cancelVoiceAnimations();
  const retry = $('voice-retry');
  if (retry) retry.hidden = status !== 'error';
  const duration = $('voice-duration');
  if (duration) duration.hidden = status !== 'recording';

  if (!state.voice) {
    state.voice = { status: 'idle', level: 0, transcript: '', error: null };
  }
  state.voice.status = status;
  state.voice.error = error;

  if (status === 'idle') {
    dismissVoice();
    return;
  }
  // Hey Michi: lo que dijiste se queda escrito en la isla mientras Michi lo entiende y al contestar
  state.voice.mode = payload.mode || '';
  if (payload.mode === 'command' && typeof payload.heard === 'string') state.voice.partial = payload.heard;
  state.voice.reply = status === 'answer' ? String(payload.reply || '') : '';
  state.voice.tone = status === 'answer' ? (payload.tone === 'warn' ? 'warn' : 'ok') : '';
  // lo mismo en partes, para la tarjeta de la isla (main/hey-michi-card.js); sin partes, la frase entera
  state.voice.card = status === 'answer' ? { title: state.voice.reply, ...(payload.card || {}), tone: state.voice.tone, heard: String(state.voice.partial || '') } : null;

  updateShape();
  const island = $('island');

  if (status === 'recording') {
    isRecording = true;
    if (previousStatus !== 'recording') {
      currentLevel = 0;
      recordingStartedAt = payload.recordingStartedAt || Date.now();
      syncTranscript('');
      if (state.voice) state.voice.partial = '';
    }
    if (bannerEl) {
      bannerEl.hidden = false;
      bannerEl.dataset.state = 'recording';
    }
    if (island) delete island.dataset.voiceState;
    const command = payload.mode === 'command'; // Hey Michi graba una orden: termina sola al callar
    if (statusTextEl) statusTextEl.textContent = command ? 'Michi te escucha…' : 'Escuchando…';
    if (shortcutHintEl) shortcutHintEl.textContent = command ? 'Di tu orden y calla para terminar'
      : `${(payload.shortcut || state.settings?.voiceShortcut || 'Ctrl+Alt+D').replace(/Control/g, 'Ctrl')} · terminar`;
    if (spinnerEl) spinnerEl.hidden = true;
    if (waveformEl) waveformEl.hidden = false;
    if (resultWrapEl) resultWrapEl.hidden = true;
    if (actionsEl) actionsEl.hidden = true;
    startListenHalo();
  } else if (status === 'transcribing') {
    isRecording = false;
    stopWaveformAnimation();
    stopListenHalo();
    showVoiceLight('processing');
    if (bannerEl) {
      bannerEl.hidden = false;
      bannerEl.dataset.state = 'transcribing';
    }
    if (island) delete island.dataset.voiceState;
    if (statusTextEl) statusTextEl.textContent = payload.mode === 'command' ? 'Entendiendo la orden…' : 'Transcribiendo…';
    if (shortcutHintEl) shortcutHintEl.textContent = 'Procesando en tu equipo · Esc para cancelar';
    if (spinnerEl) spinnerEl.hidden = false;
    if (waveformEl) waveformEl.hidden = false;
    if (resultWrapEl) resultWrapEl.hidden = true;
    if (actionsEl) actionsEl.hidden = true;
  } else if (status === 'done' || status === 'transcribed') {
    isRecording = false;
    stopWaveformAnimation();
    stopListenHalo();
    showVoiceLight('ready');
    if (bannerEl) {
      bannerEl.hidden = false;
      bannerEl.dataset.state = 'done';
    }
    if (island) island.dataset.voiceState = 'done';
    if (statusTextEl) statusTextEl.textContent = 'Dictado listo';
    if (shortcutHintEl) shortcutHintEl.textContent = 'Puedes corregir el texto antes de enviarlo';
    if (spinnerEl) spinnerEl.hidden = true;
    if (waveformEl) waveformEl.hidden = true;
    if (resultWrapEl) resultWrapEl.hidden = false;
    syncTranscript(payload.lastTranscript ?? payload.text ?? currentTranscript);
    if (actionsEl) actionsEl.hidden = false;
  } else if (status === 'answer') {
    // Hey Michi terminó: lo que hizo (o por qué no pudo) y, debajo, lo que dijiste. Se cierra sola.
    isRecording = false;
    stopWaveformAnimation();
    stopListenHalo();
    showVoiceLight(payload.tone === 'warn' ? 'error' : 'ready');
    if (bannerEl) {
      bannerEl.hidden = false;
      bannerEl.dataset.state = 'answer';
    }
    if (island) delete island.dataset.voiceState;
    if (statusTextEl) statusTextEl.textContent = payload.reply || '';
    if (shortcutHintEl) shortcutHintEl.textContent = payload.heard ? `«${payload.heard}»` : '';
    if (spinnerEl) spinnerEl.hidden = true;
    if (waveformEl) waveformEl.hidden = true;
    if (resultWrapEl) resultWrapEl.hidden = true;
    if (actionsEl) actionsEl.hidden = true;
  } else if (status === 'error') {
    isRecording = false;
    stopWaveformAnimation();
    stopListenHalo();
    showVoiceLight('error');
    if (bannerEl) {
      bannerEl.hidden = false;
      bannerEl.dataset.state = 'error';
    }
    if (island) delete island.dataset.voiceState;
    const errors = {
      model_missing: ['Falta el modelo de dictado', 'Descárgalo una vez en Ajustes › Voz.'],
      mic_permission_denied: ['Micrófono bloqueado', 'Permite el micrófono para aplicaciones de escritorio en Windows.'],
      helper_not_ready: ['El dictado todavía no está listo', 'Espera a que el ayudante de Windows se conecte y vuelve a intentarlo.'],
      no_speech: ['No se detectó voz', 'Acerca el micrófono y vuelve a intentarlo.'],
    };
    const [message, hint] = errors[error] || [payload.message || 'No se pudo iniciar el dictado', 'Comprueba el micrófono y vuelve a intentarlo.'];
    if (statusTextEl) statusTextEl.textContent = message;
    if (shortcutHintEl) shortcutHintEl.textContent = hint;
    if (retry) retry.textContent = error === 'mic_permission_denied' ? 'Permisos' : error === 'model_missing' ? 'Configurar' : 'Reintentar';
    if (spinnerEl) spinnerEl.hidden = true;
    if (waveformEl) waveformEl.hidden = true;
    if (resultWrapEl) resultWrapEl.hidden = true;
    if (actionsEl) actionsEl.hidden = true;
    errorDismissTimer = setTimeout(() => {
      errorDismissTimer = null;
      if (state.voice?.status === 'error') dismissVoice();
    }, 12000);
  } else if (status === 'idle') {
    dismissVoice();
    return;
  }

  updateShape();
  const nextWave = status === 'transcribing' && previousStatus !== status && previousWave?.width > 0 && isVoiceVisible() && !isMotionReduced()
    ? waveformEl?.getBoundingClientRect?.() : null;
  syncVoiceMotion();
  if (previousStatus !== status && isVoiceVisible() && getMotionScale()) {
    cueVoice(statusTextEl, 'label');
    cueVoice(shortcutHintEl, 'action');
    const icon = bannerEl.querySelector('.voice-mic-icon');
    if (status !== 'error') cueVoice(icon, 'signal');
    if (status === 'transcribing') {
      if (previousWave?.width > 0 && nextWave?.width > 0) {
        const dx = previousWave.x + previousWave.width / 2 - nextWave.x - nextWave.width / 2;
        const dy = previousWave.y + previousWave.height / 2 - nextWave.y - nextWave.height / 2;
        animateVoice(waveformEl, [
          { transform: `translate(${dx}px, ${dy}px) scaleX(${previousWave.width / nextWave.width})`, opacity: .55 },
          { transform: 'translate(0, 0) scaleX(1)', opacity: 1 },
        ], { duration: 380, easing: springEasing({ response: .36, damping: .74, duration: 380 }) });
      }
    }
    if (status === 'recording') cueVoice($('voice-stop'), 'action');
    if (status === 'error') animateVoice(icon, [{ translate: '-4px 0' }, { translate: '0 0' }], {
      duration: 370, easing: springEasing({ response: .26, damping: .38, duration: 370 }),
    });
    if (status === 'done' || status === 'transcribed') {
      animateVoice(bannerEl.querySelector('.voice-ready-glyph path'), [{ strokeDashoffset: '24' }, { strokeDashoffset: '0' }], { duration: 420, easing: 'cubic-bezier(.23, .7, .29, 1)' });
      cueVoice(resultWrapEl, 'result');
      [...actionsEl.children].forEach((button, index) => cueVoice(button, 'action', { index }));
    }
  }
}

/** Streaming de nivel de volumen de audio. */
function handleVoiceLevel(payload) {
  if (!payload || !isRecording) return;
  const level = Number.isFinite(payload.level) ? payload.level : 0;
  const peak = Number.isFinite(payload.peak) ? payload.peak : 0;
  const rms = Number.isFinite(payload.rms) ? payload.rms : 0;
  currentLevel = Math.min(1, Math.max(0, level, .56 * peak, 1.24 * rms));
  setListenLevel(currentLevel);
  if (state.voice) state.voice.level = currentLevel;
}

/** Dictado en vivo: lo que llevas dicho (la isla lo va escribiendo; el texto final llega al terminar). */
function handleVoicePartial(payload) {
  if (!payload || !isRecording || !state.voice) return;
  state.voice.partial = String(payload.text || '');
}

/** Recepción de transcripción completada o parcial. */
function handleVoiceTranscript(payload) {
  if (!payload) return;
  if (state.voice) state.voice.partial = '';
  const text = payload.text || '';
  syncTranscript(text);
}

/** Las tres curvas comparten la muestra y el reloj que alimentan el halo. */
function startWaveformAnimation() {
  if (waveRunning || !isVoiceVisible() || isMotionReduced()) return;
  waveRunning = true;
  waveLastFrame = 0;
  let resting = false;
  runOnFrames('voice-wave', (now) => {
    if (!isRecording || !isVoiceVisible() || isMotionReduced()) {
      stopWaveformAnimation();
      return;
    }
    const seconds = waveLastFrame ? Math.min(.1, (now - waveLastFrame) / 1000) : 1 / 24;
    waveLastFrame = now;
    const target = Math.min(1, (Math.max(0, currentLevel - .014) / .66) ** .68);
    const tau = target > smoothLevel ? .026 : .128;
    smoothLevel += (target - smoothLevel) * (1 - Math.exp(-seconds / tau));
    if (smoothLevel < .006) smoothLevel = 0;
    // Con el dibujo del borrador encendido (michi-lienzo.js), la onda la pinta él: aquí no se toca nada más.
    if (document.getElementById('island')?.dataset.michiCanvas === 'on') return;
    ribbons?.draw(smoothLevel, now);
    if (resting && smoothLevel === 0) return;
    levelTrail.unshift(smoothLevel);
    levelTrail.pop();
    const energyStr = smoothLevel.toFixed(3);
    if (energyStr !== lastEnergyStr) {
      lastEnergyStr = energyStr;
      bannerEl.style.setProperty('--voice-energy', energyStr);
    }
    if (levelTrail.every((level) => level === 0)) {
      resting = true;
      setRibbonPath(FLAT_WAVE_PATH);
      return;
    }
    resting = false;
    const { ribbon, aura, filament } = buildVoiceRibbonPaths(smoothLevel, now, levelTrail);
    setRibbonPath(ribbon, aura, filament);
  }, { onStop: () => { waveRunning = false; waveLastFrame = 0; } });
}

/** Detiene la animación con stopOnBeat garantizando 0% de CPU en reposo. */
function stopWaveformAnimation() {
  stopOnBeat('voice-wave');
  ribbons?.clear();
  waveRunning = false;
  smoothLevel = 0;
  waveLastFrame = 0;
  levelTrail.fill(0);
  if (lastEnergyStr !== '0') {
    lastEnergyStr = '0';
    bannerEl?.style.setProperty('--voice-energy', '0');
  }
  setRibbonPath(isRecording && isMotionReduced() ? CALM_WAVE_PATH : FLAT_WAVE_PATH);
  if (!barsAtRest) {
    barsAtRest = true;
    barEls.forEach((bar, index) => {
      if (lastBarTransforms[index] !== 'scaleY(0.2)') {
        lastBarTransforms[index] = 'scaleY(0.2)';
        bar.style.transform = 'scaleY(0.2)';
      }
      if (lastBarOpacities[index] !== '') {
        lastBarOpacities[index] = '';
        bar.style.removeProperty('opacity');
      }
    });
  }
}

/** Pega el texto en la aplicación activa previa (SendInput de WinHelper). */
export function pasteToApp(text) {
  const content = text || currentTranscript;
  if (!content.trim() || !window.notch.voice?.paste) return;
  window.notch.voice.paste(content);
  dismissVoice();
  showPasteHandoff();
}

/** Abre la caja de comandos de IA rápida (ai-quick) con la transcripción. */
export function openInAiQuick(text) {
  const content = text || currentTranscript;
  if (!content.trim()) return;
  dismissVoice();
  // Main cierra el panel sin ceder el foco. El texto viaja con la apertura para
  // que onShow no lo borre al preparar una consulta nueva.
  window.notch.aiQuick?.open(content);
}

/** Copia la transcripción al portapapeles. */
export async function copyTranscript() {
  const text = currentTranscript;
  if (!text) return;
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); } catch { return; }
  } else if (window.notch.clipboard?.writeText) {
    try { await window.notch.clipboard.writeText(text); } catch { return; }
  } else return;

  if (copyBtnEl && text === currentTranscript && bannerEl?.dataset.state === 'done') {
    clearTimeout(copyResetTimer);
    copyBtnEl.dataset.copied = 'true';
    playClipboardMotion(copyBtnEl.querySelector('svg') || copyBtnEl);
    const label = copyBtnEl.querySelector('span');
    if (label) label.textContent = '¡Copiado!';
    copyResetTimer = setTimeout(() => {
      delete copyBtnEl.dataset.copied;
      if (label) label.textContent = 'Copiar';
    }, 1500);
  }
}
