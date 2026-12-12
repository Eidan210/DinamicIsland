// =============================================================================
//  main/pomodoro.js — El temporizador Pomodoro
// -----------------------------------------------------------------------------
//  Vive aquí (y no en la página) para que el aviso llegue a su hora aunque la
//  página esté en segundo plano: Chromium frena los temporizadores de las
//  páginas que no se ven; los del proceso principal, no.
// =============================================================================

'use strict';

const { Notification, nativeImage } = require('electron');
const path = require('node:path');
const { ROOT_DIR, state } = require('./state');
const { sendToRenderer } = require('./bridge');
const { FOCUS_PRESETS, clampMinutes, saveSettings } = require('./config');
const { addNotice } = require('./notices');

const MINUTE_MS = 60 * 1000;
const FOCUS_BLOCK_MS = 25 * MINUTE_MS;
const BREAK_MS = 5 * MINUTE_MS;

const pomodoro = {
  status: 'idle', // 'idle' (listo) | 'running' | 'paused' | 'finished'
  durationMs: 25 * MINUTE_MS,
  remainingMs: 25 * MINUTE_MS,
  endsAt: null, // momento exacto (Date.now()) en que termina, si está corriendo
  timer: null, // el único setTimeout: salta justo al terminar
  phase: 'focus',
  preset: 'custom',
  blockMs: FOCUS_BLOCK_MS,
  breakMs: BREAK_MS,
  totalFocusMs: FOCUS_BLOCK_MS,
  completedFocusMs: 0,
  blocksCompleted: 0,
  breaksCompleted: 0,
  completedCount: 0, // Pomodoros terminados hoy
  completedDay: '', // día al que corresponde completedCount
};

const phaseListeners = new Set(); // modo estudio (Premium): repaso en cada descanso
let lastNotification = null; // referencia viva para que el clic en la notificación funcione
let onNotificationClick = () => {}; // main.js decide qué hacer (abrir la pestaña Focus)
let phaseGeneration = 0;

function armTimer() {
  clearTimeout(pomodoro.timer);
  const generation = ++phaseGeneration;
  pomodoro.timer = setTimeout(() => { if (generation === phaseGeneration) finishPhase(); }, pomodoro.remainingMs);
}

/** "2026-10-31": sirve para reiniciar el contador de Pomodoros cada día. */
function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

/** Lo que la página necesita para dibujar el Pomodoro. */
function getPomodoroState() {
  const isRunning = pomodoro.status === 'running';
  const blocksTotal = Math.ceil(pomodoro.totalFocusMs / pomodoro.blockMs);
  return {
    status: pomodoro.status,
    durationMs: pomodoro.durationMs,
    remainingMs: isRunning ? Math.max(0, pomodoro.endsAt - Date.now()) : pomodoro.remainingMs,
    // Con endsAt la página calcula ella sola el tiempo que queda, segundo a
    // segundo, sin tener que preguntarnos.
    endsAt: isRunning ? pomodoro.endsAt : null,
    minutes: pomodoro.totalFocusMs / MINUTE_MS,
    customMinutes: state.settings.pomodoroMinutes,
    preset: pomodoro.preset,
    blockMinutes: pomodoro.blockMs / MINUTE_MS,
    completedToday: pomodoro.completedDay === todayKey() ? pomodoro.completedCount : 0,
    phase: pomodoro.phase,
    blocksTotal,
    blockIndex: Math.min(blocksTotal, pomodoro.blocksCompleted + (pomodoro.phase === 'focus' ? 1 : 0)),
    blocksCompleted: pomodoro.blocksCompleted,
    breaksCompleted: pomodoro.breaksCompleted,
    breakMinutes: pomodoro.breakMs / MINUTE_MS,
    completedFocusMs: pomodoro.completedFocusMs,
    totalFocusMs: pomodoro.totalFocusMs,
  };
}

function sendPomodoroState() {
  sendToRenderer('pomodoro:state', getPomodoroState());
}

function startPomodoro() {
  if (pomodoro.status === 'running') return;
  if (pomodoro.status !== 'paused') {
    resetPlan();
  }
  pomodoro.status = 'running';
  pomodoro.endsAt = Date.now() + pomodoro.remainingMs;
  clearTimeout(pomodoro.timer);
  // UN solo temporizador que salta al terminar: nada de comprobar cada segundo.
  armTimer();
  sendPomodoroState();
}

function pausePomodoro() {
  if (pomodoro.status !== 'running') return;
  clearTimeout(pomodoro.timer);
  phaseGeneration++;
  pomodoro.remainingMs = Math.max(0, pomodoro.endsAt - Date.now());
  pomodoro.endsAt = null;
  pomodoro.status = 'paused';
  sendPomodoroState();
}

function resetPomodoro() {
  clearTimeout(pomodoro.timer);
  phaseGeneration++;
  resetPlan();
  pomodoro.status = 'idle';
  pomodoro.endsAt = null;
  sendPomodoroState();
}

function togglePomodoro() {
  if (pomodoro.status === 'running') pausePomodoro();
  else startPomodoro();
}

function isPomodoroRunning() {
  return pomodoro.status === 'running';
}

function resetPlan() {
  const key = state.settings.focusPreset;
  const preset = Object.hasOwn(FOCUS_PRESETS, key) ? FOCUS_PRESETS[key] : null;
  pomodoro.preset = preset ? key : 'custom';
  pomodoro.totalFocusMs = (preset?.minutes ?? state.settings.pomodoroMinutes) * MINUTE_MS;
  pomodoro.blockMs = preset ? pomodoro.totalFocusMs : FOCUS_BLOCK_MS;
  pomodoro.breakMs = preset ? preset.breakMinutes * MINUTE_MS : BREAK_MS;
  pomodoro.completedFocusMs = 0;
  pomodoro.blocksCompleted = 0;
  pomodoro.breaksCompleted = 0;
  pomodoro.phase = 'focus';
  pomodoro.durationMs = Math.min(pomodoro.blockMs, pomodoro.totalFocusMs);
  pomodoro.remainingMs = pomodoro.durationMs;
}

function beginPhase(phase, durationMs) {
  clearTimeout(pomodoro.timer);
  pomodoro.phase = phase;
  pomodoro.status = 'running';
  pomodoro.durationMs = durationMs;
  pomodoro.remainingMs = durationMs;
  pomodoro.endsAt = Date.now() + durationMs;
  armTimer();
}

function finishPhase() {
  if (pomodoro.status !== 'running') return;
  clearTimeout(pomodoro.timer);
  phaseGeneration++;
  const breakMinutes = pomodoro.breakMs / MINUTE_MS;
  if (pomodoro.phase === 'break') {
    pomodoro.breaksCompleted += 1;
    const remainingFocus = pomodoro.totalFocusMs - pomodoro.completedFocusMs;
    if (remainingFocus > 0) {
      beginPhase('focus', Math.min(pomodoro.blockMs, remainingFocus));
      sendPomodoroState();
      const text = `Bloque ${pomodoro.blocksCompleted + 1} de ${Math.ceil(pomodoro.totalFocusMs / pomodoro.blockMs)} · ${Math.round(pomodoro.durationMs / MINUTE_MS)} min de foco`;
      addNotice({ kind: 'pomodoro', tone: 'info', title: 'Descanso terminado', text });
      notifyPhase('Vuelve a Focus', text);
    } else {
      pomodoro.status = 'finished';pomodoro.remainingMs = 0;pomodoro.endsAt = null;pomodoro.timer = null;
      sendPomodoroState();
      const text = `${Math.round(pomodoro.totalFocusMs / MINUTE_MS)} min de foco completados · ${pomodoro.breaksCompleted * breakMinutes} min de descanso`;
      addNotice({ kind: 'pomodoro', tone: 'success', title: 'Sesión de Focus completada', text });
      notifyPhase('¡Focus completado!', text);
    }
    return;
  }
  const blockMinutes = Math.round(pomodoro.durationMs / MINUTE_MS);
  pomodoro.completedFocusMs += pomodoro.durationMs;
  pomodoro.blocksCompleted += 1;
  const today = todayKey();
  if (pomodoro.completedDay !== today) { pomodoro.completedDay = today;pomodoro.completedCount = 0; }
  pomodoro.completedCount += 1;
  try {
    const { recordFocusBlock } = require('./focus-stats');
    recordFocusBlock(blockMinutes, { notifyLongBreak: false });
  } catch (e) {}
  beginPhase('break', pomodoro.breakMs);
  sendPomodoroState();
  emitPhase('break');
  const text = `${blockMinutes} min de foco completados · descansa ${breakMinutes} min`;
  addNotice({
    kind: 'pomodoro',
    tone: 'success',
    title: 'Hora de descansar',
    text,
  });
  notifyPhase(`Descanso de ${breakMinutes} minutos`, text);
}

/** Avisa a quien escuche (modo estudio) de que empezó un descanso. */
function emitPhase(phase) {
  for (const listener of phaseListeners) {
    try { listener(phase, getPomodoroState()); } catch {}
  }
}

function onPomodoroPhase(listener) {
  phaseListeners.add(listener);
  return () => phaseListeners.delete(listener);
}

function isPlanLocked() {
  return pomodoro.status === 'running' || pomodoro.status === 'paused';
}

function applyPlanSettings(values) {
  Object.assign(state.settings, values);
  saveSettings(values);
  resetPomodoro();
}

function setFocusPreset(preset) {
  if (isPlanLocked() || typeof preset !== 'string') return;
  if (preset !== 'custom' && !Object.hasOwn(FOCUS_PRESETS, preset)) return;
  if (preset === pomodoro.preset && pomodoro.status === 'idle') return;
  applyPlanSettings({ focusPreset: preset });
}

/** Cambia la duración (botones − / + de la pestaña Focus) y la guarda en settings.json. */
function setPomodoroMinutes(minutes) {
  if (isPlanLocked()) return;
  const value = clampMinutes(minutes);
  if (pomodoro.preset === 'custom' && value === pomodoro.totalFocusMs / MINUTE_MS && pomodoro.status === 'idle') return;
  applyPlanSettings({ focusPreset: 'custom', pomodoroMinutes: value });
}

/** Se llama al recargar settings.json: si está parado, aplica ya la nueva duración. */
function onSettingsChanged() {
  if (pomodoro.status === 'idle') resetPomodoro();
  else sendPomodoroState();
}

/** Notificación de Windows al terminar. Si la pulsas, se llama a onNotificationClick. */
function notifyPhase(title, body) {
  if (!Notification.isSupported()) return;
  lastNotification = new Notification({
    title,
    body,
    icon: nativeImage.createFromPath(path.join(ROOT_DIR, 'assets', 'icon.png')),
  });
  lastNotification.on('click', () => onNotificationClick());
  lastNotification.show();
}

/** main.js decide qué pasa al pulsar la notificación (así este módulo no depende de la ventana). */
function setNotificationClickHandler(handler) {
  onNotificationClick = handler;
}

function stopPomodoro() {
  clearTimeout(pomodoro.timer);
  pomodoro.timer = null;
  phaseGeneration++;
  try {
    lastNotification?.close?.();
  } catch {}
  lastNotification = null;
}

module.exports = {
  getPomodoroState,
  onPomodoroPhase,
  sendPomodoroState,
  startPomodoro,
  pausePomodoro,
  resetPomodoro,
  togglePomodoro,
  isPomodoroRunning,
  isPlanLocked,
  setFocusPreset,
  setPomodoroMinutes,
  onSettingsChanged,
  setNotificationClickHandler,
  stopPomodoro,
};
