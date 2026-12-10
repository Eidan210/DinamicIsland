// =============================================================================
//  renderer/modules/eyes.js — La cara de la isla (los ojos o Clawd)
// -----------------------------------------------------------------------------
//  Parpadea, mira alrededor, sigue al ratón y cambia de expresión.
//  Todo son animaciones cortas lanzadas de vez en cuando: nada se anima en
//  bucle infinito (eso tendría a la GPU dibujando todo el rato).
//  Los gestos se aplican a la cara visible según el ajuste "clawd".
// =============================================================================

import { $, animate, isMotionReduced, SPRING_POP } from './utils.js';
import { state } from './state.js';
import { blinkClawd, glanceClawd, isClawdOn, popClawd, updateClawd, wakeClawd } from './clawd.js';

const faceEl = $('face');
const eyesEl = $('eyes');
const eyeEls = document.querySelectorAll('.eye');

let blinkTimer = null;
let glanceTimer = null;
let fullscreenHidden = false;
let appPaused = false;
let started = false;

function shouldIdleSleepTimers() {
  return (
    document.hidden ||
    fullscreenHidden ||
    appPaused ||
    isMotionReduced() ||
    Boolean(state.clawdSleeping)
  );
}

function stopEyesTimers() {
  clearTimeout(blinkTimer);
  blinkTimer = null;
  clearTimeout(glanceTimer);
  glanceTimer = null;
}

/** Un parpadeo (a veces doble). */
function blink() {
  const times = Math.random() < 0.2 ? 2 : 1;
  if (isClawdOn()) { blinkClawd(times); return; }
  eyeEls.forEach((eye) => {
    animate(eye, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0.1)' }, { transform: 'scaleY(1)' }], {
      duration: 180,
      iterations: times,
      easing: 'ease-in-out',
    });
  });
}

function scheduleBlink() {
  clearTimeout(blinkTimer);
  if (!started || shouldIdleSleepTimers()) {
    blinkTimer = null;
    return;
  }
  const delay = 2500 + Math.random() * 3500; // entre 2,5 y 6 segundos
  blinkTimer = setTimeout(() => {
    blinkTimer = null;
    if (!started || shouldIdleSleepTimers()) return;
    if (state.shape !== 'banner') blink(); // en el aviso los ojos no se ven
    scheduleBlink();
  }, delay);
}

/** Al despertar, los ojos se abren como si el notch se levantara. */
export function wakeEyes() {
  if (isClawdOn()) { wakeClawd(); return; }
  eyeEls.forEach((eye) => {
    animate(
      eye,
      [{ transform: 'scaleY(0.1)' }, { transform: 'scaleY(0.1)', offset: 0.4 }, { transform: 'scaleY(1)' }],
      { duration: 520, easing: SPRING_POP }
    );
  });
}

/** Al abrir el panel, los ojos dan un pequeño salto de alegría. */
export function popEyes() {
  if (isClawdOn()) { popClawd(); return; }
  animate(eyesEl, [{ scale: '1' }, { scale: '1.3' }, { scale: '1' }], { duration: 420, easing: 'ease-out' });
}

/**
 * Los ojos miran hacia el ratón (como mucho 3,5 px a los lados y 2,5 px
 * arriba/abajo). Las variables van en la cara: las usan los ojos y Clawd.
 */
let lastLook = 0;
let lookX = '';
let lookY = '';
export function lookAt(x, y) {
  // El ratón avisa hasta 240 veces por segundo y cada aviso redibuja la isla: con 30 se ve igual.
  const now = performance.now();
  if (now - lastLook < 33 || isMotionReduced()) return;
  lastLook = now;
  const rect = faceEl.getBoundingClientRect();
  const dx = x - (rect.left + rect.width / 2);
  const dy = y - (rect.top + rect.height / 2);
  const distance = Math.hypot(dx, dy) || 1;
  const strength = Math.min(1, distance / 140); // cerca del centro se mueven menos
  const nextX = `${((dx / distance) * strength * 3.5).toFixed(1)}px`;
  const nextY = `${((dy / distance) * strength * 2.5).toFixed(1)}px`;
  if (lookX !== nextX) faceEl.style.setProperty('--look-x', nextX);
  if (lookY !== nextY) faceEl.style.setProperty('--look-y', nextY);
  lookX = nextX;
  lookY = nextY;
}

export function resetLook() {
  if (lookX) faceEl.style.removeProperty('--look-x');
  if (lookY) faceEl.style.removeProperty('--look-y');
  lookX = '';
  lookY = '';
}

/** De vez en cuando, si no tienes el ratón cerca, mira a un lado y a otro. */
function glance() {
  const side = Math.random() < 0.5 ? -1 : 1;
  if (isClawdOn()) { glanceClawd(side); return; }
  animate(
    eyesEl,
    [
      { transform: 'translateX(0)' },
      { transform: `translateX(${3.5 * side}px)`, offset: 0.2 },
      { transform: `translateX(${3.5 * side}px)`, offset: 0.45 },
      { transform: `translateX(${-3.5 * side}px)`, offset: 0.6 },
      { transform: `translateX(${-3.5 * side}px)`, offset: 0.85 },
      { transform: 'translateX(0)' },
    ],
    { duration: 2200, easing: 'ease-in-out' }
  );
}

function scheduleGlance() {
  clearTimeout(glanceTimer);
  if (!started || shouldIdleSleepTimers()) {
    glanceTimer = null;
    return;
  }
  glanceTimer = setTimeout(() => {
    glanceTimer = null;
    if (!started || shouldIdleSleepTimers()) return;
    if (state.shape !== 'mini' && state.shape !== 'banner' && !state.pointerInside) glance();
    scheduleGlance();
  }, 8000 + Math.random() * 7000); // entre 8 y 15 segundos
}

export function syncEyesTimers() {
  if (!started) return;
  if (shouldIdleSleepTimers()) {
    stopEyesTimers();
    resetLook();
    return;
  }
  if (!blinkTimer) scheduleBlink();
  if (!glanceTimer) scheduleGlance();
}

/** Expresión según lo que pasa: feliz al terminar un Pomodoro, concentrada durante. */
export function updateMood() {
  const celebrating = Date.now() < state.celebrateUntil;
  faceEl.classList.toggle('is-happy', celebrating);
  faceEl.classList.toggle('is-focused', !celebrating && state.pomodoro.status === 'running');
  updateClawd(); // Clawd decide lo suyo (trabajar, bailar, dormir...)
  syncEyesTimers();
}

/** Empieza a parpadear y a mirar alrededor. */
export function startEyes() {
  if (!started) {
    started = true;
    document.addEventListener('visibilitychange', syncEyesTimers);
    window.notch?.onFullscreenChange?.((hidden) => {
      fullscreenHidden = Boolean(hidden);
      syncEyesTimers();
    });
    window.notch?.onPausedChange?.((paused) => {
      appPaused = Boolean(paused);
      syncEyesTimers();
    });
    window.notch?.clawd?.onSleepChange?.((sleeping) => {
      state.clawdSleeping = sleeping === true;
      syncEyesTimers();
    });
    new MutationObserver(syncEyesTimers).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-reduce-motion'],
    });
  }
  syncEyesTimers();
}
