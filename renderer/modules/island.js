// =============================================================================
//  renderer/modules/island.js — La forma de la isla y sus actividades
// -----------------------------------------------------------------------------
//   mini      → muesca pequeña pegada arriba: no hay nada que contar
//   pill      → píldora normal: al pasar el ratón por la mini (o al arrancar)
//   activity  → píldora ancha con información en vivo (Pomodoro, música)
//   volume    → barra de volumen, 1,5 s después de cambiarlo
//   banner    → aviso grande unos segundos (canción nueva)
//   alert     → aviso importante unos segundos (batería baja, un error...)
//   drop      → arrastras archivos encima: se abre para recibirlos (y, al
//               soltar, confirma que están en la bandeja; ver tray.js)
//   decision  → Claude Code espera tu respuesta (permiso, pregunta o plan):
//               salta por encima de todo menos del panel abierto y de soltar archivos
//   expanded  → el panel abierto
// computeShape() decide la forma a partir del estado; updateShape() la aplica.
//
// Puede haber hasta 3 actividades a la vez: la más importante se ve en la
// isla y las otras, en burbujas a su derecha (como en el iPhone).
//
// También gestiona los clics que atraviesan la ventana: la ventana es mucho
// más grande que la isla, así que main.js deja pasar los clics a las ventanas
// de abajo salvo cuando el ratón está sobre la isla o una burbuja (se lo avisamos).
// =============================================================================

import { $, isMotionReduced } from './utils.js';
import { state } from './state.js';
import { wakeEyes, lookAt, resetLook, updateMood } from './eyes.js';

const island = $('island');
const stage = $('stage');
const bottomSpill = $('island-bottom-spill');
const activityEl = $('activity');
const bubbleEls = [...document.querySelectorAll('.bubble')];
const bubblePomodoro = $('bubble-pomodoro');

// De menor a mayor (al crecer la isla rebota; al encoger, no)
const SHAPE_ORDER = ['bar', 'mini', 'pill', 'activity', 'volume', 'charging', 'keys', 'banner', 'game-prompt', 'alert', 'drop', 'decision', 'call', 'ai-input', 'voice', 'expanded'];
let lastInteractionTime = Date.now();
let hoverOpenTimer = null;
let hoverCloseTimer = null;
const MAX_ACTIVITIES = 3; // 1 en la isla + 2 burbujas
const WAKE_DELAY = 110; // ms con el ratón sobre la mini-muesca para que se despierte
const SLEEP_DELAY = 800; // ms que espera antes de volver a encogerse cuando te alejas
const WAKE_MARGIN = 8; // px alrededor de la mini-muesca que también cuentan
const NEAR_DISTANCE = 28; // px alrededor de la píldora que cuentan como "cerca"

let awake = false; // ¿la despertaste pasando el ratón?
let keepAwakeUntil = 0; // saludo al arrancar
let chargingUntil = 0;
let keysUntil = 0; // aviso de teclas: Bloq Mayús, copiar, cortar, pegar (key-cue.js)
let volumeUntil = 0; // barra de volumen
let bannerUntil = 0; // aviso de canción nueva
let alertUntil = 0; // aviso importante
let alertRemaining = 0; // Fase C1: tiempo restante para congelación por hover
let alertFrozen = false;
let alertVariant = 'pill'; // Fase C: 'pill' (C1) o 'notch-drop' (C2)
let dropUntil = 0; // "Guardado en la bandeja" tras soltar archivos
let wakeTimer = null;
let sleepTimer = null;
let shapeTimer = null;
let greetingTimer = null;
let greetingUntil = 0;
let launchGreetingListener = null;
let shapeDeadline = Infinity;
const shapeListeners = [];

export function onLaunchGreeting(listener) {
  launchGreetingListener = typeof listener === 'function' ? listener : null;
}

export function stopLaunchGreeting({ refresh = false } = {}) {
  clearTimeout(greetingTimer);
  greetingTimer = null;
  const wasGreeting = greetingUntil > 0 || island?.dataset?.greeting === 'true';
  greetingUntil = 0;
  if (island?.dataset) delete island.dataset.greeting;
  const greetingEl = $('island-greeting');
  if (greetingEl) greetingEl.hidden = true;
  if (refresh && wasGreeting) updateShape();
}

export function startLaunchGreeting({ duration = 3400, force = false } = {}) {
  if (state.isExpanded) return false;
  if (!force && isMotionReduced()) return false;
  stopLaunchGreeting();
  const hour = new Date().getHours();
  const titleText = hour >= 5 && hour < 12 ? '¡Buenos días!' : hour < 20 ? '¡Buenas tardes!' : '¡Buenas noches!';
  const activeMascot = state.settings?.mascot === 'kitten' || $('clawd')?.dataset?.mascot === 'kitten' ? 'kitten' : 'clawd';
  const mascotName = activeMascot === 'kitten' ? 'Gatito listo' : 'Clawd listo';
  const titleEl = $('island-greeting-title');
  const subEl = $('island-greeting-sub');
  const greetingEl = $('island-greeting');
  if (titleEl) titleEl.textContent = titleText;
  if (subEl) subEl.textContent = mascotName;

  const greetingMs = Math.max(400, duration - 220);
  greetingUntil = Date.now() + greetingMs;
  keepAwakeFor(duration);
  if (state.shape !== 'pill') {
    greetingUntil = 0;
    return false;
  }
  if (island?.dataset) island.dataset.greeting = 'true';
  if (greetingEl) greetingEl.hidden = false;
  launchGreetingListener?.({ duration: Math.max(1200, duration - 300) });

  greetingTimer = setTimeout(() => stopLaunchGreeting({ refresh: true }), greetingMs);
  return true;
}

// -----------------------------------------------------------------------------
// Clics que atraviesan la ventana
// -----------------------------------------------------------------------------

/** true = la ventana recibe clics (ratón sobre la isla); false = los deja pasar. */
export function setMouseInteractive(interactive) {
  if (interactive === state.mouseInteractive) return; // no mandamos mensajes repetidos
  state.mouseInteractive = interactive;
  window.notch.setMouseInteractive(interactive);
}

/** ¿Está el ratón encima de la isla o de una burbuja visible? */
function isPointerOnIsland() {
  const computer = $('computer-status');
  if (computer && !computer.hidden && computer.matches(':hover')) return true;
  if (state.shape === 'mini') return false; // la mini-muesca nunca "atrapa" el ratón
  if (state.shape === 'ai-input' || state.shape === 'voice') return true;
  return island.matches(':hover') || bubbleEls.some((bubble) => isBubbleVisible(bubble) && bubble.matches(':hover'));
}

function isBubbleVisible(bubble) {
  return bubble.classList.contains('is-visible');
}

// -----------------------------------------------------------------------------
// Actividades y forma de la isla
// -----------------------------------------------------------------------------

/** Avisa a `listener(forma)` cada vez que se revisa la forma (p. ej. para encender contadores). */
export function onShapeChange(listener) {
  shapeListeners.push(listener);
}

/**
 * Las actividades en vivo de ahora, de la más importante a la menos (hasta 3).
 * Para cambiar la prioridad, cambia el orden de los if.
 */
export function getActivities(now = Date.now()) {
  const { pomodoro, media, settings, ai } = state;
  const activities = [];

  // Claude Code (o Antigravity) trabajando o esperándote; al terminar, se ve
  // "Hecho" unos segundos.
  const aiLive = ai.sessions.some((session) => session.status === 'working' || session.status === 'waiting');
  if (aiLive || now < state.aiDoneUntil) activities.push('ai');

  const celebrating = now < state.celebrateUntil;
  if (celebrating || pomodoro.status === 'running' || pomodoro.status === 'paused') activities.push('pomodoro');

  // Al cambiar de canción, algunas apps pasan un instante por "changing": la
  // actividad aguanta 1,5 s para no parpadear.
  const musicOn = media.status === 'playing' || now < state.musicGraceUntil;
  if (settings.musicActivity && musicOn && media.title) activities.push('music');

  return activities.slice(0, MAX_ACTIVITIES);
}

/** La actividad principal (la que se ve en la isla), o null. */
export function getActivity() {
  return getActivities()[0] || null;
}

function computeShape(activities, now) {
  if (state.isExpanded) return 'expanded';
  if (state.voice && state.voice.status && state.voice.status !== 'idle') return 'voice';
  if (state.aiQuickOpen) return 'ai-input';
  if (['ringing', 'active'].includes(state.call?.status) && !state.call.dismissed) return 'call';
  // Arrastrando archivos encima (o recién soltados): eso es lo que estás haciendo ahora
  if (state.fileDrag || now < dropUntil) return 'drop';
  if (state.ai.pending.length) return 'decision';
  if (now < chargingUntil) return 'charging';
  if (now < volumeUntil) return 'volume';
  // Los avisos no se van mientras tengas el ratón encima (para que te dé tiempo a leerlos).
  if (now < alertUntil || (state.shape === 'alert' && state.mouseInteractive)) return 'alert';
  if (state.gaming?.prompt && now < state.gaming.prompt.expiresAt) return 'game-prompt';
  if (now < bannerUntil || (state.shape === 'banner' && state.mouseInteractive)) return 'banner';
  // Debajo de los avisos y la decisión: una tecla nunca los tapa.
  if (now < keysUntil) return 'keys';
  if (now < greetingUntil) return 'pill';
  if (activities.length) return 'activity';
  if (awake || now < keepAwakeUntil || !state.settings.autoHide) return 'pill';
  if (state.settings.autoHideIdle && (now - lastInteractionTime >= (state.settings.autoHideIdleSeconds || 30) * 1000)) return 'bar';
  return 'mini';
}

// -----------------------------------------------------------------------------
// Director de Transiciones (Fase A)
// -----------------------------------------------------------------------------
let transitionGen = 0;
let transitionSafetyTimer = null;
let activeTransition = null;

export const transitionDirector = {
  getGeneration: () => transitionGen,
  getActiveTransition: () => activeTransition,
  start: (fromShape, toShape) => {
    transitionGen++;
    const currentGen = transitionGen;
    activeTransition = { fromShape, toShape, gen: currentGen, startTime: Date.now() };

    clearTimeout(transitionSafetyTimer);
    let motionScale = 1;
    try {
      motionScale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--motion-scale')) || 1;
    } catch {}
    // width, height y border-radius siguen necesitando layout y pintura.
    if (island) island.style.willChange = 'transform';
    const safetyMs = Math.max(120, Math.round(700 * motionScale));

    transitionSafetyTimer = setTimeout(() => {
      if (transitionGen === currentGen) {
        transitionDirector.finish(currentGen);
      }
    }, safetyMs);

    return currentGen;
  },
  finish: (gen) => {
    if (gen === undefined || gen === transitionGen) {
      clearTimeout(transitionSafetyTimer);
      transitionSafetyTimer = null;
      activeTransition = null;
      if (island) {
        island.style.willChange = 'auto';
      }
    }
  },
};

export function updateShape() {
  const now = Date.now();
  const activities = getActivities(now);
  const next = computeShape(activities, now);
  const kind = activities[0] || '';
  const status = now < state.celebrateUntil ? 'finished' : state.pomodoro.status;
  const decision = String(state.ai.pending.length > 0);
  if (activityEl.dataset.kind !== kind) activityEl.dataset.kind = kind;
  if (activityEl.dataset.status !== status) activityEl.dataset.status = status;
  if (island.dataset.activity !== kind) island.dataset.activity = kind;
  if (island.dataset.decision !== decision) island.dataset.decision = decision;

  if (next !== state.shape) {
    const previous = state.shape;
    state.shape = next;
    if (next !== 'pill') stopLaunchGreeting();
    transitionDirector.start(previous, next);
    island.dataset.motion = SHAPE_ORDER.indexOf(next) > SHAPE_ORDER.indexOf(previous) ? 'grow' : 'shrink';
    island.dataset.shape = next; // ← esto dispara la animación CSS
    if (island.scrollTop) island.scrollTop = 0;
    if (stage) stage.dataset.shape = next;
    bottomSpill?.style.setProperty('--spill-active', (next === 'voice' || next === 'ai-input') ? '1' : '0');
    if (previous === 'mini' || previous === 'bar') {
      if (state.pointerInside) lookAt(state.lastPointer.x, state.lastPointer.y);
      wakeEyes();
    }
    if (previous === 'alert') {
      if (alertVariant === 'notch-drop' && island) {
        island.dataset.closingVariant = 'notch-drop';
        setTimeout(() => {
          if (island) island.dataset.closingVariant = '';
        }, 300);
      }
      alertUntil = 0;
      alertFrozen = false;
      alertRemaining = 0;
      if (island) island.dataset.alertVariant = '';
    }
    if (next === 'ai-input' || next === 'voice') {
      setMouseInteractive(true);
    }
    if (previous === 'game-prompt' && next !== 'expanded' && !isPointerOnIsland()) setMouseInteractive(false);
    if (next === 'mini' || next === 'bar') {
      setMouseInteractive(false); // la mini y la bar dejan pasar los clics
      resetLook();
    }
  }

  updateBubbles(activities);
  updateMood();
  scheduleShapeTimer(activities, now);
  shapeListeners.forEach((listener) => listener(state.shape));
}

/**
 * Burbujas: la 2.ª y la 3.ª actividad. Solo se ven con la isla en forma de
 * actividad (con un aviso o el panel abierto, vuelven a meterse en la isla).
 */
function updateBubbles(activities) {
  const extra = state.shape === 'activity' ? activities.slice(1) : [];
  for (const bubble of bubbleEls) {
    const slot = extra.indexOf(bubble.dataset.kind);
    bubble.classList.toggle('is-visible', slot !== -1);
    if (slot !== -1 && bubble.style.getPropertyValue('--slot') !== String(slot)) bubble.style.setProperty('--slot', String(slot));
  }
  if (bubblePomodoro.dataset.status !== activityEl.dataset.status) bubblePomodoro.dataset.status = activityEl.dataset.status;
}

/** Revisa la forma justo cuando caduque el saludo, un aviso, la celebración... */
function scheduleShapeTimer(activities = getActivities(), now = Date.now()) {
  // isFinite: un aviso congelado por el cursor tiene alertUntil = Infinity y setTimeout(Infinity) salta al instante.
  const upcoming = [keepAwakeUntil, greetingUntil, chargingUntil, keysUntil, volumeUntil, bannerUntil, alertUntil, dropUntil, state.celebrateUntil, state.musicGraceUntil, state.aiDoneUntil, state.gaming?.prompt?.expiresAt].filter(
    (time) => Number.isFinite(time) && time > now
  );
  if (state.settings.autoHideIdle && !activities.length && !state.isExpanded && !awake) {
    const idleMs = (state.settings.autoHideIdleSeconds || 30) * 1000;
    const barAt = lastInteractionTime + idleMs;
    if (barAt > now) upcoming.push(barAt);
  }
  const deadline = Math.min(...upcoming);
  if (deadline === shapeDeadline) return;
  clearTimeout(shapeTimer);
  shapeDeadline = deadline;
  shapeTimer = Number.isFinite(deadline) ? setTimeout(() => {
    shapeDeadline = Infinity;
    updateShape();
  }, deadline - now + 20) : null;
}

/** La isla se queda como píldora `ms` milisegundos (saludo al arrancar). */
export function keepAwakeFor(ms) {
  keepAwakeUntil = Date.now() + ms;
  updateShape();
}

// Quien pide uno de estos llama después a updateShape().

/** Muestra el aviso de carga estilo Apple durante `ms` milisegundos. */
export function showCharging(ms) {
  chargingUntil = Date.now() + ms;
  updateShape();
}

/**
 * Muestra el aviso de teclas durante `ms` milisegundos. Devuelve true si la isla lo está mostrando;
 * con el panel abierto, un aviso o una decisión encima no gana y se descarta (no aparece tarde).
 */
export function showKeys(ms) {
  keysUntil = Date.now() + ms;
  updateShape();
  if (state.shape === 'keys') return true;
  keysUntil = 0;
  return false;
}

/** Muestra la barra de volumen durante `ms` milisegundos. */
export function showVolume(ms) {
  volumeUntil = Date.now() + ms;
}

/** Muestra el aviso de canción nueva durante `ms` milisegundos. */
export function showBanner(ms) {
  bannerUntil = Date.now() + ms;
}

/** Muestra el aviso importante durante `ms` milisegundos (Fase C1/C2). */
export function showAlert(ms, options = {}) {
  alertRemaining = ms;
  alertVariant = options.variant || 'pill';
  if (island) island.dataset.alertVariant = alertVariant;

  if (state.mouseInteractive || (island && isPointerOnIsland())) {
    alertFrozen = true;
    alertUntil = Infinity;
  } else {
    alertFrozen = false;
    alertUntil = Date.now() + ms;
  }
}

export function isAlertFrozen() {
  return alertFrozen;
}

export function getAlertVariant() {
  return alertVariant;
}

/** Tras soltar archivos, la isla cuenta cómo fue durante `ms` milisegundos. */
export function showDropResult(ms) {
  dropUntil = Date.now() + ms;
}

/** panel.js nos avisa de que el panel se abrió o se cerró. */
export function handlePanelToggle(expanded) {
  cancelWake();
  clearTimeout(hoverOpenTimer);
  clearTimeout(hoverCloseTimer);
  hoverOpenTimer = null;
  hoverCloseTimer = null;
  if (expanded) {
    stopLaunchGreeting();
    cancelSleep();
    // El panel sustituye a lo que hubiera (el volumen sale en su barra superior
    // y los avisos, en la campana).
    volumeUntil = 0;
    keysUntil = 0;
    bannerUntil = 0;
    alertUntil = 0;
    dropUntil = 0;
  } else {
    // Si el ratón sigue cerca, se queda como píldora hasta que te alejes.
    awake = state.pointerInside;
    scheduleSleep();
  }
}

function wake() {
  cancelWake();
  cancelSleep();
  awake = true;
  updateShape();
}

function scheduleSleep(delay = SLEEP_DELAY) {
  if (!awake) return;
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(goToSleep, delay);
}

function goToSleep() {
  sleepTimer = null;
  if (state.mouseInteractive) return; // tienes el ratón encima: espera
  awake = false;
  updateShape();
}

function cancelSleep() {
  clearTimeout(sleepTimer);
  sleepTimer = null;
}

function cancelWake() {
  clearTimeout(wakeTimer);
  wakeTimer = null;
}

/** ¿Está el ratón sobre la mini-muesca (o justo al lado)? */
function isOverMini(x, y) {
  const rect = island.getBoundingClientRect();
  return x >= rect.left - WAKE_MARGIN && x <= rect.right + WAKE_MARGIN && y <= rect.bottom + WAKE_MARGIN / 2;
}

/** ¿Está el ratón encima de la isla o muy cerca? */
function isNearIsland(x, y) {
  const rect = island.getBoundingClientRect();
  return x >= rect.left - NEAR_DISTANCE && x <= rect.right + NEAR_DISTANCE && y <= rect.bottom + NEAR_DISTANCE;
}

export function initIsland() {
  // El ratón entra o sale de la isla (o de una burbuja) → la ventana acepta o
  // deja pasar los clics. (La mini-muesca tiene pointer-events: none, así que
  // nunca "atrapa" el ratón.)
  for (const element of [island, ...bubbleEls]) {
    element.addEventListener('mouseenter', () => {
      setMouseInteractive(true);
      cancelSleep();
      clearTimeout(hoverCloseTimer);
      hoverCloseTimer = null;

      // Fase C1: congelar tiempo del aviso si el ratón está encima (hover freeze)
      if (state.shape === 'alert' && alertUntil > 0 && !alertFrozen) {
        alertFrozen = true;
        alertRemaining = Math.max(0, alertUntil - Date.now());
        alertUntil = Infinity;
      }

      if (state.settings.hoverToOpen && !state.isExpanded && state.shape !== 'mini' && state.shape !== 'bar' && state.shape !== 'game-prompt') {
        clearTimeout(hoverOpenTimer);
        hoverOpenTimer = setTimeout(() => {
          if (!state.isExpanded && isPointerOnIsland() && !state.fileDrag) {
            window.notch.expand();
          }
        }, 250);
      }
    });
    element.addEventListener('mouseleave', () => {
      clearTimeout(hoverOpenTimer);
      hoverOpenTimer = null;
      setMouseInteractive(isPointerOnIsland());

      // Fase C1: reanudar tiempo restante del aviso al salir el ratón
      if (state.shape === 'alert' && alertFrozen) {
        alertFrozen = false;
        alertUntil = Date.now() + Math.max(800, alertRemaining);
        scheduleShapeTimer();
      } else if (state.shape === 'banner' || state.shape === 'alert') {
        updateShape();
      }

      if (state.settings.hoverToOpen && state.isExpanded) {
        clearTimeout(hoverCloseTimer);
        hoverCloseTimer = setTimeout(() => {
          if (state.isExpanded && !isPointerOnIsland() && !state.dialogOpen) {
            window.notch.collapse();
          }
        }, 400);
      }
    });
  }

  const panelEl = document.querySelector('.panel');
  if (panelEl) {
    panelEl.addEventListener('mouseenter', () => {
      clearTimeout(hoverCloseTimer);
      hoverCloseTimer = null;
    });
    panelEl.addEventListener('mouseleave', () => {
      if (state.settings.hoverToOpen && state.isExpanded) {
        clearTimeout(hoverCloseTimer);
        hoverCloseTimer = setTimeout(() => {
          if (state.isExpanded && !isPointerOnIsland() && !state.dialogOpen) {
            window.notch.collapse();
          }
        }, 400);
      }
    });
  }

  // Cuando la isla termina de cambiar de forma (o una burbuja de aparecer), puede
  // que el cursor (quieto) haya quedado dentro o fuera: lo comprobamos de nuevo.
  const recheckPointer = (event) => {
    if (event.target !== event.currentTarget) return;
    if (['height', 'width', 'translate', 'scale'].includes(event.propertyName)) {
      setMouseInteractive(isPointerOnIsland());
      if (event.currentTarget === island) {
        transitionDirector.finish();
      }
    }
  };
  island.addEventListener('transitionend', recheckPointer);
  bubbleEls.forEach((bubble) => bubble.addEventListener('transitionend', recheckPointer));

  // Solo recibimos movimientos cuando el ratón pasa por la zona de la ventana
  // (820x318 px arriba en el centro); el resto de la pantalla no nos llega.
  let pointerFrame = 0;
  const updatePointer = () => {
    pointerFrame = 0;
    const { x, y } = state.lastPointer;
    if (state.shape === 'pill' || state.shape === 'activity') lookAt(x, y);

    if (state.shape === 'bar') {
      const rect = island.getBoundingClientRect();
      const floatY = document.documentElement.dataset.islandStyle === 'floating' ? 14 : 0; // la barra también baja
      if (y <= 24 + floatY && x >= rect.left - 40 && x <= rect.right + 40) {
        wake();
      }
    }

    if (state.shape === 'mini') {
      // Si el ratón se queda un instante sobre la mini-muesca, se despierta.
      if (state.settings.revealOnHover && isOverMini(x, y)) {
        if (!wakeTimer) wakeTimer = setTimeout(wake, WAKE_DELAY);
      } else {
        cancelWake();
      }
    } else if (awake && !state.isExpanded) {
      if (isNearIsland(x, y)) cancelSleep(); // sigues cerca: que no se encoja
      else if (!sleepTimer) scheduleSleep(); // te alejaste: se encoge en un momento
    }

    // Por si el ratón ya estaba encima sin "entrar" (p. ej. al volver de
    // arrastrar archivos fuera de la isla): que la isla vuelva a atraparlo.
    if (!state.mouseInteractive && state.shape !== 'mini' && isPointerOnIsland()) setMouseInteractive(true);
  };
  document.addEventListener('mousemove', (event) => {
    state.pointerInside = true;
    lastInteractionTime = Date.now();
    state.lastPointer.x = event.clientX;
    state.lastPointer.y = event.clientY;
    if (!pointerFrame) pointerFrame = requestAnimationFrame(updatePointer);
  }, { passive: true });

  // El ratón salió de la ventana entera (relatedTarget vacío = fuera de la página).
  document.addEventListener('mouseout', (event) => {
    if (event.relatedTarget) return;
    state.pointerInside = false;
    cancelAnimationFrame(pointerFrame);
    pointerFrame = 0;
    cancelWake();
    resetLook();
    scheduleSleep();
  });

  if (window.notch.onFullscreenChange) {
    window.notch.onFullscreenChange((isFullscreen) => {
      if (isFullscreen) {
        cancelAnimationFrame(pointerFrame);
        pointerFrame = 0;
        cancelWake();
        cancelSleep();
        clearTimeout(hoverOpenTimer);
        clearTimeout(hoverCloseTimer);
      }
    });
  }
}
