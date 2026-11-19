// =============================================================================
//  renderer/modules/pomodoro.js — Dibujar el Pomodoro
// -----------------------------------------------------------------------------
//  El temporizador "de verdad" vive en main/pomodoro.js. Aquí solo lo dibujamos
//  en la pestaña Focus, la isla (actividad en vivo) y su burbuja (si otra
//  actividad ocupa la isla). Con `endsAt` calculamos el tiempo restante
//  nosotros mismos. El widget de Home (renderer/widgets/focus.js) se entera
//  de cada cambio con onPomodoroRender.
// =============================================================================

import { $, animate, setText, setRollingText, formatCountdown, plural, SPRING, SPRING_POP } from './utils.js';
import { state } from './state.js';
import { getActivities, onShapeChange, updateShape } from './island.js';
import { onPanelChange } from './panel.js';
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
    return pomodoro.status === 'paused' ? 'Descanso en pausa' : 'Descanso · 5 min';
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
const pomoToggle = $('pomo-toggle');
const pomoToggleText = $('pomo-toggle-text');
const pomoReset = $('pomo-reset');
const pomoCount = $('pomo-count');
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
  const blocks = Math.max(1, Math.ceil(pomodoro.minutes / 25));
  setText(pomoCount, `Bloque ${pomodoro.blockIndex || 1}/${blocks} · ${pomodoro.completedToday || 0} hoy`);
  const plan = $('pomo-plan');
  if (plan) {
    setText(plan, `${plural(blocks, 'bloque', 'bloques')} de foco · ${plural(blocks, 'descanso', 'descansos')} de 5 min`);
    plan.title = `${pomodoro.minutes} min de concentración + ${blocks * 5} min de descanso`;
  }
  setText(pomoToggleText, POMODORO_BUTTON[status] || 'Iniciar');
  pomoToggle.dataset.running = String(running);
  pomoToggle.classList.toggle('is-running', running);
  pomoReset.disabled = status === 'idle';
  pomoMinus.disabled = locked || pomodoro.minutes <= STEP_MINUTES;
  pomoPlus.disabled = locked || pomodoro.minutes >= MAX_MINUTES;
  document.querySelectorAll('[data-focus-minutes]').forEach(button => {
    button.disabled = locked;
    button.setAttribute('aria-pressed', String(Number(button.dataset.focusMinutes) === pomodoro.minutes));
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
  // Los dígitos que cambian ruedan hacia abajo (es una cuenta atrás).
  setRollingText(pomoTime, time, { countDown: true });
  setRollingText(activityText, time, { countDown: true });
  setRings(getProgress(), false);
  renderFocusPlan();
  renderListeners.forEach((listener) => listener({ animateRings: false, tick: true }));
}

function setRings(progress, withAnimation) {
  const percent = Math.round(progress * 100);
  pomoRingWrap.setAttribute('aria-valuenow', String(percent));
  pomoRingWrap.setAttribute('aria-valuetext', `${percent}% del bloque · ${getPomodoroLabel()}`);
  [pomoProgress, activityProgress, bubbleProgress].forEach((ring) =>
    setRing(ring, progress, withAnimation)
  );
}

/** La secuencia muestra los bloques reales de 25 min y sus descansos. */
function renderFocusPlan() {
  const timeline = $('focus-timeline');
  if (!timeline) return;
  const { pomodoro } = state;
  const minutes = Math.min(MAX_MINUTES, Math.max(STEP_MINUTES, Number(pomodoro.minutes) || 25));
  const blocks = Math.ceil(minutes / 25);
  if (timeline.dataset.minutes !== String(minutes)) {
    timeline.dataset.minutes = String(minutes);
    const nodes = [];
    for (let index = 0; index < blocks; index++) {
      for (const phase of ['focus', 'break']) {
        const part = document.createElement('span');
        part.className = 'focus-plan-phase';
        part.dataset.phase = phase;
        part.dataset.block = String(index + 1);
        const duration = phase === 'break' ? 5 : Math.min(25, minutes - index * 25);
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
    part.dataset.state = complete ? 'done' : active ? 'active' : 'next';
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
      duration: 750,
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
  const visible = state.isExpanded || (state.shape === 'activity' && getActivities().includes('pomodoro'));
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

/** ¡Pomodoro terminado! Ojos felices, rebote y destello verde. */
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

  animate(island, [{ scale: '1' }, { scale: '1.12' }, { scale: '0.97' }, { scale: '1' }], {
    duration: 650,
    delay: 300,
    easing: 'ease-out',
  });
  animate(
    island,
    [{ boxShadow: '0 0 0 0 rgba(61, 255, 143, 0.6)' }, { boxShadow: '0 0 0 18px rgba(61, 255, 143, 0)' }],
    { duration: 1000, delay: 300, iterations: 2 }
  );
  if (state.isExpanded) {
    animate(pomoRingWrap, [{ scale: '1' }, { scale: '1.08' }, { scale: '1' }], { duration: 600, easing: SPRING_POP });
  }
}

/** Empieza o pausa (si ya terminó, empieza otro). */
export function togglePomodoro() {
  if (state.pomodoro.status === 'running') {
    window.notch.pomodoro.pause();
  } else {
    window.notch.pomodoro.start();
    if (typeof reactClawd === 'function') reactClawd('focusStart');
    animate(pomoRingWrap, [{ scale: '1' }, { scale: '1.045' }, { scale: '1' }], {
      duration: 320,
      easing: 'cubic-bezier(0.3, 1.2, 0.4, 1)',
    });
  }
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
    { duration: 280, easing: SPRING }
  );
}

export function initPomodoro() {
  pomoToggle.addEventListener('click', togglePomodoro);
  pomoReset.addEventListener('click', () => window.notch.pomodoro.reset());
  pomoMinus.addEventListener('click', () => changeMinutes(-1));
  pomoPlus.addEventListener('click', () => changeMinutes(1));
  document.querySelectorAll('[data-focus-minutes]').forEach(button => button.addEventListener('click', () => {
    if (button.disabled) return;
    window.notch.pomodoro.setMinutes(Number(button.dataset.focusMinutes));
    animate(pomoRingWrap, [{ scale: '0.97' }, { scale: '1.02' }, { scale: '1' }], {
      duration: 280,
      easing: 'cubic-bezier(0.3, 1.2, 0.4, 1)',
    });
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
  };
  window.notch.focusStats?.onChange?.(renderGoal);
  Promise.resolve(window.notch.focusStats?.get?.()).then(renderGoal).catch(() => {});

  window.notch.pomodoro.onChange(onPomodoroState);
  onPanelChange((expanded) => {
    if (expanded) renderPomodoro();
  });
  // Cada vez que la isla cambia de forma, la cuenta atrás se enciende o se apaga.
  onShapeChange(updatePomodoroTicker);
}
