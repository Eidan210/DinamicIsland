// =============================================================================
//  renderer/modules/pomodoro.js — Dibujar el Pomodoro
// -----------------------------------------------------------------------------
//  El temporizador "de verdad" vive en main/pomodoro.js. Aquí solo lo dibujamos
//  en la pestaña Focus, la isla (actividad en vivo) y su burbuja (si otra
//  actividad ocupa la isla). Con `endsAt` calculamos el tiempo restante
//  nosotros mismos. El widget de Home (renderer/widgets/focus.js) se entera
//  de cada cambio con onPomodoroRender.
// =============================================================================

import { $, animate, cssEasing, getMotionScale, setText, setRollingText, formatCountdown, plural, SPRING } from './utils.js';
import { state } from './state.js';
import { getActivities, onShapeChange, updateShape } from './island.js';
import { onPanelChange } from './panel.js';
import { getCurrentTab, onTabChange } from './tabs.js';
import { testLight } from './light.js';
import { addLocalNotice } from './notices.js';
import { reactClawd } from './clawd.js';
export const POMODORO_LABELS = { idle: 'Listo', running: 'Enfocado', paused: 'En pausa', finished: '¡Hecho!' };
const POMODORO_BUTTON = { idle: 'Iniciar', running: 'Pausar', paused: 'Seguir', finished: 'Otra vez' };
const STEP_MINUTES = 5;
const MAX_MINUTES = 180;
const CELEBRATION_MS = 5000;

export function getPomodoroLabel(pomodoro = state.pomodoro) {
  if (pomodoro.phase === 'break' && ['running', 'paused'].includes(pomodoro.status)) {
    return pomodoro.status === 'paused' ? 'Descanso en pausa' : `Descanso · ${pomodoro.breakMinutes ?? 5} min`;
  }
  return POMODORO_LABELS[pomodoro.status] || '';
}

const island = $('island');
// Pestaña Focus...
const pomodoroEl = $('pomodoro');
const pomoRingWrap = $('pomo-ring-wrap');
const pomoProgress = $('pomo-progress');
const pomoTime = $('pomo-time');
const pomoLabel = $('pomo-label');
const pomoMinutes = $('pomo-minutes');
const pomoMinus = $('pomo-minus');
const pomoPlus = $('pomo-plus');
const pomoRuler = $('pomo-ruler');
const pomoToggle = $('pomo-toggle');
const pomoToggleText = $('pomo-toggle-text');
const pomoReset = $('pomo-reset');
const pomoCount = $('pomo-count');
let presetButtons = [];
// ...la isla y su burbuja.
const activityProgress = $('activity-progress');
const activityText = $('activity-text');
const bubbleProgress = $('bubble-pomo-progress');

let pomodoroTicker = null;
const ringAnimations = new WeakMap();
const renderListeners = [];

/**
 * Avisa a `listener({ animateRings, tick })` cada vez que se dibuja el
 * Pomodoro: al cambiar (animateRings: si el anillo debe animarse) y en cada
 * segundo de la cuenta atrás (tick: true).
 */
export function onPomodoroRender(listener) {
  renderListeners.push(listener);
}

/** Milisegundos que quedan. */
export function getRemainingMs(pomodoro = state.pomodoro) {
  if (pomodoro.status === 'running' && pomodoro.endsAt) return Math.max(0, pomodoro.endsAt - Date.now());
  return pomodoro.remainingMs;
}

/** Cuánto llevas, de 0 (nada) a 1 (terminado). */
export function getProgress(pomodoro = state.pomodoro) {
  if (pomodoro.status === 'finished') return 1;
  if (!pomodoro.durationMs) return 0;
  return Math.min(1, Math.max(0, 1 - getRemainingMs(pomodoro) / pomodoro.durationMs));
}

/** main.js nos manda el estado nuevo cada vez que cambia. */
function onPomodoroState(newState) {
  const previous = state.pomodoro;
  state.pomodoro = newState;
  // Si el progreso salta (reinicio, cambio de duración...), el anillo se anima.
  const jumped = Math.abs(getProgress(previous) - getProgress(newState)) > 0.02;
  renderPomodoro({ animateRings: jumped });
  if (previous.status !== 'finished' && newState.status === 'finished') {
    celebrate();
    testLight('focusDone');
  } else if (newState.phase === 'break' && previous.phase !== 'break') {
    testLight('focusDone');
  }
  updateShape();
}

/** Dibuja el Pomodoro completo (textos, botones y anillos). */
export function renderPomodoro({ animateRings = false } = {}) {
  const { pomodoro } = state;
  const { status } = pomodoro;
  const time = formatCountdown(getRemainingMs());
  const label = getPomodoroLabel();
  const running = status === 'running';
  const locked = running || status === 'paused'; // a mitad de sesión no se cambia la duración

  // Pestaña Focus
  pomodoroEl.dataset.status = status;
  pomodoroEl.dataset.phase = pomodoro.phase || 'focus';
  const resting = pomodoro.phase === 'break' && ['running', 'paused'].includes(status);
  const focusStatus = $('focus-status');
  focusStatus.hidden = status === 'idle';
  setText(focusStatus, status === 'running' ? resting ? 'Descanso' : 'En curso' : status === 'paused' ? 'En pausa' : 'Completado');
  island.style.setProperty('--pomo-color', resting ? '#7cc8ff' : 'var(--accent)');
  setRollingText(pomoTime, time, { countDown: true });
  setText(pomoLabel, label);
  setText(pomoMinutes, `${pomodoro.minutes} min`);
  const blocks = pomodoro.blocksTotal ?? Math.max(1, Math.ceil(pomodoro.minutes / 25));
  const breakMinutes = pomodoro.breakMinutes ?? 5;
  setText(pomoCount, `Bloque ${pomodoro.blockIndex || 1}/${blocks} · ${pomodoro.completedToday || 0} hoy`);
  const plan = $('pomo-plan');
  if (plan) {
    setText(plan, `${plural(blocks, 'bloque', 'bloques')} de foco · ${plural(blocks, 'descanso', 'descansos')} de ${breakMinutes} min`);
    plan.title = `${pomodoro.minutes} min de concentración + ${blocks * breakMinutes} min de descanso`;
  }
  setText(pomoToggleText, POMODORO_BUTTON[status] || 'Iniciar');
  pomoToggle.dataset.running = String(running);
  pomoToggle.classList.toggle('is-running', running);
  pomoReset.disabled = status === 'idle';
  pomoMinus.disabled = locked || pomodoro.minutes <= STEP_MINUTES;
  pomoPlus.disabled = locked || pomodoro.minutes >= MAX_MINUTES;
  syncRuler(pomodoro.minutes, locked);
  const customMinutes = $('focus-custom-minutes');
  if (customMinutes) setText(customMinutes, `${pomodoro.customMinutes ?? pomodoro.minutes} min`);
  presetButtons.forEach(button => {
    button.disabled = locked;
    button.setAttribute('aria-pressed', String(button.dataset.focusPreset === (pomodoro.preset ?? 'custom')));
  });

  // Isla
  setRollingText(activityText, status === 'finished' ? '¡Listo!' : time, { countDown: true });

  setRings(getProgress(), animateRings);
  renderFocusPlan();
  renderListeners.forEach((listener) => listener({ animateRings, tick: false }));
}

/** Lo único que cambia cada segundo: el tiempo y los anillos. */
function renderPomodoroTick() {
  const time = formatCountdown(getRemainingMs());
  const progress = getProgress();
  // Los dígitos que cambian ruedan hacia abajo (es una cuenta atrás).
  if (state.isExpanded && getCurrentTab() === 'focus') {
    setRollingText(pomoTime, time, { countDown: true });
    setFocusRing(progress, false);
    renderFocusPlan();
  } else if (state.shape === 'activity' && getActivities().includes('pomodoro')) {
    setRollingText(activityText, time, { countDown: true });
    setRing(activityProgress, progress, false);
    setRing(bubbleProgress, progress, false);
  }
  renderListeners.forEach((listener) => listener({ animateRings: false, tick: true }));
}

function setRings(progress, withAnimation) {
  setFocusRing(progress, withAnimation);
  setRing(activityProgress, progress, withAnimation);
  setRing(bubbleProgress, progress, withAnimation);
}

function setFocusRing(progress, withAnimation) {
  const percent = Math.round(progress * 100);
  const valueText = `${percent}% del bloque · ${getPomodoroLabel()}`;
  if (pomoRingWrap.getAttribute('aria-valuenow') !== String(percent)) pomoRingWrap.setAttribute('aria-valuenow', String(percent));
  if (pomoRingWrap.getAttribute('aria-valuetext') !== valueText) pomoRingWrap.setAttribute('aria-valuetext', valueText);
  setRing(pomoProgress, progress, withAnimation);
}

/** La secuencia representa la duración real de cada bloque y descanso. */
function renderFocusPlan() {
  const timeline = $('focus-timeline');
  if (!timeline) return;
  const { pomodoro } = state;
  const minutes = Math.min(MAX_MINUTES, Math.max(STEP_MINUTES, Number(pomodoro.minutes) || 25));
  const blockMinutes = pomodoro.blockMinutes ?? 25;
  const breakMinutes = pomodoro.breakMinutes ?? 5;
  const blocks = Math.ceil(minutes / blockMinutes);
  const planKey = `${minutes}/${blockMinutes}/${breakMinutes}`;
  if (timeline.dataset.plan !== planKey) {
    timeline.dataset.plan = planKey;
    const nodes = [];
    for (let index = 0; index < blocks; index++) {
      for (const phase of ['focus', 'break']) {
        const part = document.createElement('span');
        part.className = 'focus-plan-phase';
        part.dataset.phase = phase;
        part.dataset.block = String(index + 1);
        const duration = phase === 'break' ? breakMinutes : Math.min(blockMinutes, minutes - index * blockMinutes);
        part.style.flexGrow = String(duration);
        part.title = `${phase === 'break' ? 'Descanso' : 'Foco'} · ${duration} min`;
        part.appendChild(document.createElement('i'));
        nodes.push(part);
      }
    }
    timeline.replaceChildren(...nodes);
  }
  const current = Math.max(1, Number(pomodoro.blockIndex) || 1);
  const started = pomodoro.status !== 'idle';
  for (const part of timeline.children) {
    const block = Number(part.dataset.block);
    const complete = pomodoro.status === 'finished' || block < current || (block === current && pomodoro.phase === 'break' && part.dataset.phase === 'focus');
    const active = started && !complete && block === current && part.dataset.phase === (pomodoro.phase || 'focus');
    const phaseState = complete ? 'done' : active ? 'active' : 'next';
    if (!active && part.dataset.state === phaseState) continue;
    if (part.dataset.state !== phaseState) part.dataset.state = phaseState;
    part.style.setProperty('--phase-progress', String(complete ? 1 : active ? getProgress() : 0));
  }
}

/**
 * Pinta un anillo de progreso. Gracias a pathLength="100" en el HTML,
 * stroke-dashoffset 100 = vacío y 0 = completo.
 */
export function setRing(circle, progress, withAnimation) {
  progress = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const offset = 100 * (1 - progress);
  const previousOffset = Number(circle.dataset.offset ?? 100);
  ringAnimations.get(circle)?.cancel();
  ringAnimations.delete(circle);
  circle.dataset.offset = String(offset);
  circle.style.strokeDashoffset = String(offset);
  // A round cap leaves a dot on a zero-length path. Hide it immediately,
  // including during reset and while an older animation is being cancelled.
  circle.classList.toggle('is-empty', progress <= 0.001);
  if (progress <= 0.001) return;

  if (withAnimation && Math.abs(previousOffset - offset) > 1) {
    const animation = animate(circle, [{ strokeDashoffset: previousOffset }, { strokeDashoffset: offset }], {
      duration: 520,
      easing: SPRING,
    });
    if (animation) {
      ringAnimations.set(circle, animation);
      animation.onfinish = animation.oncancel = () => {
        if (ringAnimations.get(circle) === animation) ringAnimations.delete(circle);
      };
    }
  }
}

/**
 * Cuenta atrás en pantalla. Solo funciona si el Pomodoro está en marcha Y se
 * ve (panel abierto, o la isla o una burbuja con él): si no se ve, no gasta nada.
 */
function updatePomodoroTicker() {
  const visible = !document.hidden && (state.isExpanded || (state.shape === 'activity' && getActivities().includes('pomodoro')));
  if (state.pomodoro.status !== 'running' || !visible) {
    clearTimeout(pomodoroTicker);
    pomodoroTicker = null;
    return;
  }
  if (pomodoroTicker) return; // ya está en marcha

  const tick = () => {
    renderPomodoroTick();
    const remaining = getRemainingMs();
    if (remaining <= 0) {
      pomodoroTicker = null; // main.js nos avisará de que terminó
      return;
    }
    // Esperamos justo hasta que cambie el segundo de la cuenta atrás (+20 ms de margen).
    pomodoroTicker = setTimeout(tick, (remaining % 1000 || 1000) + 20);
  };
  tick();
}

/** El aviso marca el fin del bloque y el dial hace un gesto breve. */
function celebrate() {
  state.celebrateUntil = Date.now() + CELEBRATION_MS;
  updateShape(); // la isla muestra "¡Listo!" aunque estuviera encogida

  // D1 y D2: Destello de brillo de 500 ms y aviso C1 al concluir el bloque
  addLocalNotice({
    title: '¡Bloque terminado!',
    text: 'Has completado tu sesión de concentración.',
    kind: 'pomodoro',
    tone: 'success',
  });

  if (pomoRingWrap.checkVisibility({ visibilityProperty: true })) tapDial(1.065, 480);
}

let dialFeedback = null;
function tapDial(peak, duration = 320) {
  dialFeedback?.cancel();
  dialFeedback = animate(pomoRingWrap, [
    { scale: 1 },
    { scale: peak > 1 ? .98 : 1.016, offset: .18 },
    { scale: peak, offset: .46 },
    { scale: 1 },
  ], { duration: duration * getMotionScale(), easing: cssEasing('--spring-response') });
}

/** Empieza o pausa (si ya terminó, empieza otro). */
export function togglePomodoro() {
  if (state.pomodoro.status === 'running') {
    window.notch.pomodoro.pause();
    tapDial(.97);
  } else {
    window.notch.pomodoro.start();
    if (typeof reactClawd === 'function') reactClawd('focusStart');
    tapDial(1.047);
  }
}

/**
 * La regla de minutos: un deslizador con marcas de 5 en 5 (de 5 a 180).
 * Mientras la arrastras solo cambia el número; al soltarla se guarda.
 */
export function rulerMinutes(value) {
  const number = Math.round(Number(value) / STEP_MINUTES) * STEP_MINUTES;
  if (!Number.isFinite(number)) return STEP_MINUTES;
  return Math.min(MAX_MINUTES, Math.max(STEP_MINUTES, number));
}

let rulerDragging = false;

function syncRuler(minutes, locked) {
  if (!pomoRuler) return;
  pomoRuler.disabled = locked;
  if (rulerDragging) return;
  const value = rulerMinutes(minutes);
  pomoRuler.value = String(value);
  pomoRuler.setAttribute('aria-valuetext', `${minutes} minutos`);
  pomoRuler.style.setProperty('--ruler-fill', `${((value - STEP_MINUTES) / (MAX_MINUTES - STEP_MINUTES)) * 100}%`);
}

function initRuler() {
  if (!pomoRuler) return;
  pomoRuler.addEventListener('input', () => {
    rulerDragging = true;
    const value = rulerMinutes(pomoRuler.value);
    setText(pomoMinutes, `${value} min`);
    pomoRuler.setAttribute('aria-valuetext', `${value} minutos`);
    pomoRuler.style.setProperty('--ruler-fill', `${((value - STEP_MINUTES) / (MAX_MINUTES - STEP_MINUTES)) * 100}%`);
  });
  pomoRuler.addEventListener('change', () => {
    rulerDragging = false;
    if (pomoRuler.disabled) return;
    const value = rulerMinutes(pomoRuler.value);
    if (value !== state.pomodoro.minutes) {
      window.notch.pomodoro.setMinutes(value);
      tapDial(1.02);
    }
  });
}

/** Botones − / +: de 5 en 5 minutos (entre 5 y 180). */
function changeMinutes(direction) {
  const current = state.pomodoro.minutes;
  const next =
    direction > 0
      ? Math.floor(current / STEP_MINUTES) * STEP_MINUTES + STEP_MINUTES
      : Math.ceil(current / STEP_MINUTES) * STEP_MINUTES - STEP_MINUTES;
  window.notch.pomodoro.setMinutes(Math.min(MAX_MINUTES, Math.max(STEP_MINUTES, next)));
  // El número entra desde arriba o desde abajo, según subas o bajes.
  animate(
    pomoMinutes,
    [
      { transform: `translateY(${direction > 0 ? 7 : -7}px)`, opacity: 0.2 },
      { transform: 'translateY(0)', opacity: 1 },
    ],
    { duration: 240 * getMotionScale(), easing: cssEasing('--spring-smooth') }
  );
}

export function initPomodoro() {
  presetButtons = document.querySelectorAll('[data-focus-preset]');
  pomoToggle.addEventListener('click', togglePomodoro);
  pomoReset.addEventListener('click', () => {
    window.notch.pomodoro.reset();
    tapDial(.963);
  });
  pomoMinus.addEventListener('click', () => changeMinutes(-1));
  pomoPlus.addEventListener('click', () => changeMinutes(1));
  initRuler();
  presetButtons.forEach(button => button.addEventListener('click', () => {
    if (button.disabled || button.getAttribute('aria-pressed') === 'true') return;
    window.notch.pomodoro.setPreset(button.dataset.focusPreset);
    tapDial(1.032);
  }));
  const renderGoal = stats => {
    if (!stats || !Number.isFinite(stats.todayMinutes) || !Number.isFinite(stats.dailyTargetMinutes)) return;
    const goal = $('focus-goal'); if (!goal) return;
    goal.hidden = false;
    const minutes = Math.max(0, stats.todayMinutes);
    const target = Math.max(1, stats.dailyTargetMinutes);
    const percent = Math.min(100, Math.max(0, Math.round(minutes / target * 100)));
    setText($('focus-goal-label'), `${minutes} / ${target} min · ${percent}%`);
    $('focus-goal-progress').setAttribute('aria-valuenow', String(percent));
    $('focus-goal-progress').setAttribute('aria-valuetext', `${minutes} de ${target} minutos`);
    $('focus-goal-progress').style.setProperty('--goal-progress', String(percent / 100));
    renderWeek(stats, minutes);
  };
  // «Esta semana» como en el borrador: una barra por día de lunes a domingo, hoy en naranja.
  const renderWeek = (stats, todayMinutes) => {
    const week = $('michi-focus-week');
    const bars = $('michi-focus-bars');
    if (!week || !bars || typeof document.createElement !== 'function') return;
    const history = stats.history && typeof stats.history === 'object' ? stats.history : {};
    const now = new Date();
    const monday = new Date(now);
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const pad = (n) => String(n).padStart(2, '0');
    const days = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(monday);
      day.setDate(monday.getDate() + i);
      const key = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
      days.push({ minutes: Math.max(0, Number(history[key]) || 0), today: day.toDateString() === now.toDateString(), future: day > now });
    }
    const max = Math.max(30, ...days.map((day) => day.minutes));
    bars.replaceChildren(...days.map((day, index) => {
      const bar = document.createElement('i');
      bar.style.setProperty('--h', String(Math.max(0.08, day.minutes / max)));
      bar.dataset.day = 'LMMJVSD'[index];
      if (day.today) bar.dataset.today = 'true';
      if (day.future) bar.dataset.future = 'true';
      return bar;
    }));
    setText($('michi-focus-today'), `${todayMinutes} min hoy`);
    week.hidden = false;
  };
  window.notch.focusStats?.onChange?.(renderGoal);
  Promise.resolve(window.notch.focusStats?.get?.()).then(renderGoal).catch(() => {});

  window.notch.pomodoro.onChange(onPomodoroState);
  onPanelChange((expanded) => {
    if (expanded) renderPomodoro();
    updatePomodoroTicker();
  });
  onTabChange(tab => { if (tab === 'focus' && state.isExpanded) renderPomodoro(); });
  document.addEventListener('visibilitychange', updatePomodoroTicker);
  // Cada vez que la isla cambia de forma, la cuenta atrás se enciende o se apaga.
  onShapeChange(updatePomodoroTicker);
}
