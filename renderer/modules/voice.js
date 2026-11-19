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
import { state } from './state.js';
import { updateShape, onShapeChange } from './island.js';
import { runOnFrames, stopOnBeat } from './beat.js';
import { startListenHalo, setListenLevel, stopListenHalo, showVoiceLight } from './light.js';

// La voz nace en el centro y llega a los extremos con un pequeño retraso.
const ENVELOPE = [0.24, 0.44, 0.7, 0.92, 1.1, 0.92, 0.7, 0.44, 0.24];

let bannerEl = null;
let statusTextEl = null;
let shortcutHintEl = null;
let spinnerEl = null;
let waveformEl = null;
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
const levelTrail = Array(9).fill(0);
const voiceAnimations = new Set();

function isVoiceVisible() {
  return state.shape === 'voice' && !document.hidden && !fullscreenHidden && !appPaused;
}

function cancelVoiceAnimations() {
  for (const effect of [...voiceAnimations]) effect.cancel();
}

function animateVoice(element, frames, options = {}) {
  if (!isVoiceVisible() || isMotionReduced()) return;
  const effect = animate(element, frames, { duration: 380 * getMotionScale(), easing: 'cubic-bezier(.22,.75,.25,1)', ...options });
  if (!effect) return;
  voiceAnimations.add(effect);
  effect.onfinish = effect.oncancel = () => voiceAnimations.delete(effect);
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
  const scale = Math.max(.25, getMotionScale());
  let startedAt = null;
  runOnFrames('voice-processing', now => {
    if (startedAt === null) startedAt = now;
    const elapsed = (now - startedAt) / scale;
    const phase = elapsed * .0042;
    bannerEl.dataset.signalStep = String(Math.floor(elapsed / 125) % 8);
    bannerEl.style.setProperty('--voice-process-turn', `${(elapsed * .1286 % 360).toFixed(2)}deg`);
    for (let i = 0; i < 4; i++) {
      const value = .28 + (.5 + .5 * Math.sin(phase - i * .9)) * .58;
      bannerEl.style.setProperty(`--signal-${'abcd'[i]}`, value.toFixed(3));
    }
    barEls.forEach((bar, index) => {
      const distance = Math.abs(index - 4);
      const wave = .5 + .5 * Math.sin(phase - distance * .6);
      const height = .22 + wave * (.38 + ENVELOPE[index] * .16);
      bar.style.transform = `scaleY(${height.toFixed(3)})`;
      bar.style.opacity = (.48 + wave * .4).toFixed(3);
    });
  }, { onStop: () => {
    processingRunning = false;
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

function setRibbonPath(path) {
  if (waveRibbonEl) waveRibbonEl.setAttribute('d', path);
  if (waveAuraEl) waveAuraEl.setAttribute('d', path);
  if (waveFilamentEl) waveFilamentEl.setAttribute('d', path);
}

function buildVoiceRibbonPath(energy, nowMs, trail) {
  const width = 180;
  const midY = 17;
  const points = 19;
  const top = [];
  const bottom = [];
  const t = nowMs * 0.0046;
  const activeEnergy = Math.max(0.06, energy);
  for (let i = 0; i < points; i += 1) {
    const u = i / (points - 1);
    const x = u * width;
    const dist = Math.abs(u - 0.5) * 2;
    const trailIdx = Math.min(trail.length - 1, Math.floor(dist * (trail.length - 1)));
    const local = Math.max(activeEnergy * 0.65, trail[trailIdx] || 0);
    const env = Math.pow(Math.sin(Math.PI * u), 1.35);
    const harmonic = 0.72 + 0.24 * Math.sin(t + u * 9.4) + 0.14 * Math.cos(t * 1.45 - u * 14.8);
    const amp = Math.min(14.5, Math.max(0.7, env * (1.2 + local * 13.8 * harmonic)));
    top.push([x, midY - amp]);
    bottom.push([x, midY + amp]);
  }
  let d = `M ${top[0][0].toFixed(1)} ${top[0][1].toFixed(2)}`;
  for (let i = 0; i < top.length - 1; i += 1) {
    const [x1, y1] = top[i];
    const [x2, y2] = top[i + 1];
    const mx = ((x1 + x2) / 2).toFixed(2);
    const my = ((y1 + y2) / 2).toFixed(2);
    d += ` Q ${x1.toFixed(2)} ${y1.toFixed(2)} ${mx} ${my}`;
  }
  d += ` L ${top[top.length - 1][0].toFixed(1)} ${top[top.length - 1][1].toFixed(2)}`;
  for (let i = bottom.length - 1; i > 0; i -= 1) {
    const [x1, y1] = bottom[i];
    const [x2, y2] = bottom[i - 1];
    const mx = ((x1 + x2) / 2).toFixed(2);
    const my = ((y1 + y2) / 2).toFixed(2);
    d += ` Q ${x1.toFixed(2)} ${y1.toFixed(2)} ${mx} ${my}`;
  }
  return `${d} Z`;
}

export function initVoice() {
  bannerEl = $('voice-banner');
  if (!bannerEl) return;

  statusTextEl = $('voice-status-text');
  shortcutHintEl = $('voice-shortcut-hint');
  spinnerEl = $('voice-spinner');
  waveformEl = $('voice-waveform');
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
    window.notch.voice.onStatus(payload => { statusGeneration++; handleVoiceStatus(payload); });
    window.notch.voice.onLevel(handleVoiceLevel);
    window.notch.voice.onTranscript(handleVoiceTranscript);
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
  if (['recording', 'transcribing', 'done', 'transcribed', 'error'].includes(state.voice?.status)) window.notch.voice?.cancel();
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
  const previousWave = previousStatus !== status && isVoiceVisible() && !isMotionReduced()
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

  updateShape();
  const island = $('island');

  if (status === 'recording') {
    isRecording = true;
    if (previousStatus !== 'recording') {
      currentLevel = 0;
      recordingStartedAt = payload.recordingStartedAt || Date.now();
      syncTranscript('');
    }
    if (bannerEl) {
      bannerEl.hidden = false;
      bannerEl.dataset.state = 'recording';
    }
    if (island) delete island.dataset.voiceState;
    if (statusTextEl) statusTextEl.textContent = 'Escuchando…';
    if (shortcutHintEl) shortcutHintEl.textContent = `${(payload.shortcut || state.settings?.voiceShortcut || 'Ctrl+Alt+D').replace(/Control/g, 'Ctrl')} · terminar`;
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
    if (statusTextEl) statusTextEl.textContent = 'Transcribiendo…';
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
      model_missing: ['Falta el modelo de dictado', 'Configura el modelo Whisper en Casa de Clawd → Voz.'],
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
  syncVoiceMotion();
  if (previousStatus !== status && isVoiceVisible()) {
    const scale = getMotionScale();
    animateVoice(statusTextEl, [{ opacity: 0, translate: '0 4px' }, { opacity: 1, translate: '0 0' }]);
    animateVoice(shortcutHintEl, [{ opacity: 0, translate: '0 3px' }, { opacity: 1, translate: '0 0' }], { delay: 65 * scale, fill: 'backwards' });
    const icon = bannerEl.querySelector('.voice-mic-icon');
    animateVoice(icon, [{ scale: '.94', opacity: .6 }, { scale: '1', opacity: 1 }], { duration: 420 * scale });
    if (status === 'transcribing') {
      const nextWave = waveformEl?.getBoundingClientRect?.();
      if (previousWave?.width > 0 && nextWave?.width > 0) {
        const dx = previousWave.x + previousWave.width / 2 - nextWave.x - nextWave.width / 2;
        const dy = previousWave.y + previousWave.height / 2 - nextWave.y - nextWave.height / 2;
        animateVoice(waveformEl, [
          { transform: `translate(${dx}px, ${dy}px) scaleX(${previousWave.width / nextWave.width})`, opacity: .3 },
          { transform: 'translate(0, 0) scaleX(1)', opacity: 1 },
        ], { duration: 460 * scale, easing: 'cubic-bezier(.22,1,.36,1)' });
      }
    }
    if (status === 'recording') animateVoice($('voice-stop'), [{ scale: '.85', opacity: 0 }, { scale: '1', opacity: 1 }], { delay: 100 * scale, fill: 'backwards' });
    if (status === 'error') animateVoice(icon, [{ translate: '-3px 0' }, { translate: '3px 0', offset: .3 }, { translate: '-1px 0', offset: .65 }, { translate: '0 0' }]);
    if (status === 'done' || status === 'transcribed') {
      animateVoice(bannerEl.querySelector('.voice-ready-glyph path'), [{ strokeDashoffset: '24' }, { strokeDashoffset: '0' }], { duration: 420 * scale });
      animateVoice(resultWrapEl, [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], { delay: 70 * scale, fill: 'backwards' });
      [...actionsEl.children].forEach((button, index) => animateVoice(button, [{ opacity: 0, translate: '0 5px', scale: '.96' }, { opacity: 1, translate: '0 0', scale: '1' }], { delay: (120 + index * 45) * scale, fill: 'backwards' }));
    }
  }
}

/** Streaming de nivel de volumen de audio. */
function handleVoiceLevel(payload) {
  if (!payload || !isRecording) return;
  currentLevel = Number.isFinite(payload.level) ? Math.min(1, Math.max(0, payload.level)) : 0;
  setListenLevel(currentLevel);
  if (state.voice) state.voice.level = currentLevel;
}

/** Recepción de transcripción completada o parcial. */
function handleVoiceTranscript(payload) {
  if (!payload) return;
  const text = payload.text || '';
  syncTranscript(text);
}

/** Inicia la animación de barras de onda a 24 Hz con runOnFrames (beat.js). */
function startWaveformAnimation() {
  if (waveRunning || !isVoiceVisible() || isMotionReduced()) return;
  waveRunning = true;
  waveLastFrame = 0;
  barEls.forEach((bar) => { bar.style.height = '22px'; });
  runOnFrames('voice-wave', (now) => {
    if (!isRecording) return;
    const seconds = waveLastFrame ? Math.min(0.1, (now - waveLastFrame) / 1000) : 0;
    waveLastFrame = now;
    const target = Math.min(1, currentLevel * 1.6);
    const tau = target > smoothLevel ? 0.045 : 0.16;
    smoothLevel += (target - smoothLevel) * (1 - Math.exp(-seconds / tau));
    levelTrail.unshift(smoothLevel);
    levelTrail.pop();
    bannerEl.style.setProperty('--voice-energy', smoothLevel.toFixed(3));
    if (waveRibbonEl || waveAuraEl) {
      setRibbonPath(buildVoiceRibbonPath(smoothLevel, now, levelTrail));
    }
    barEls.forEach((bar, idx) => {
      const weight = ENVELOPE[idx % ENVELOPE.length];
      const distance = Math.abs(idx - Math.floor(barEls.length / 2));
      const energy = levelTrail[Math.min(levelTrail.length - 1, distance * 2)];
      const flutter = .88 + Math.sin(now * .0065 - distance * .85) * .12;
      const height = Math.min(1, .12 + energy * weight * flutter * .88);
      bar.style.transform = `scaleY(${height.toFixed(3)})`;
      bar.style.opacity = (.28 + Math.min(1, energy * 1.65) * .54).toFixed(3);
    });
  }, { onStop: () => { waveRunning = false; waveLastFrame = 0; } });
}

/** Detiene la animación con stopOnBeat garantizando 0% de CPU en reposo. */
function stopWaveformAnimation() {
  stopOnBeat('voice-wave');
  waveRunning = false;
  smoothLevel = 0;
  waveLastFrame = 0;
  levelTrail.fill(0);
  bannerEl?.style.setProperty('--voice-energy', '0');
  setRibbonPath(isRecording && isMotionReduced() ? CALM_WAVE_PATH : FLAT_WAVE_PATH);
  barEls.forEach((bar) => {
    bar.style.height = '22px';
    bar.style.transform = 'scaleY(0.2)';
    bar.style.removeProperty('opacity');
  });
}

/** Pega el texto en la aplicación activa previa (SendInput de WinHelper). */
export function pasteToApp(text) {
  const content = text || currentTranscript;
  if (!content.trim()) return;
  if (window.notch.voice?.paste) {
    window.notch.voice.paste(content);
  }
  dismissVoice();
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
  if (!currentTranscript) return;
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(currentTranscript); } catch { return; }
  } else if (window.notch.clipboard?.writeText) {
    await window.notch.clipboard.writeText(currentTranscript);
  }

  if (copyBtnEl) {
    clearTimeout(copyResetTimer);
    copyBtnEl.dataset.copied = 'true';
    const label = copyBtnEl.querySelector('span');
    if (label) label.textContent = '¡Copiado!';
    copyResetTimer = setTimeout(() => {
      delete copyBtnEl.dataset.copied;
      if (label) label.textContent = 'Copiar';
    }, 1500);
  }
}
