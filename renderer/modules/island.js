// =============================================================================
//  renderer/modules/island.js — La forma de la isla y sus actividades
// -----------------------------------------------------------------------------
//   mini      → isla cerrada: no hay nada que contar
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

import { $, getMotionScale, isMotionReduced } from './utils.js';
import { hasOwnControls, state } from './state.js';
import { wakeEyes, lookAt, resetLook, updateMood } from './eyes.js';
import { initIslandMorph } from './island-motion.js';

const island = $('island');
const stage = $('stage');
const bottomSpill = $('island-bottom-spill');
const activityEl = $('activity');
const bubbleEls = [...document.querySelectorAll('.bubble')];
const bubblePomodoro = $('bubble-pomodoro');
const timerPill = $('timer-pill'); // «¡Tiempo!» debajo de la isla cuando está ocupada (timers.js)

// De menor a mayor, para elegir el ritmo al cambiar de forma.
const SHAPE_ORDER = ['bar', 'mini', 'pill', 'activity', 'volume', 'charging', 'keys', 'banner', 'game-prompt', 'alert', 'timer', 'drop', 'pc', 'decision', 'call', 'ai-input', 'voice', 'expanded'];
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
let alertDone = false; // ya tocaste su botón
let alertVariant = 'pill'; // Fase C: 'pill' (C1) o 'notch-drop' (C2)
let closingAlertTimer = null;
let dropUntil = 0; // "Guardado en la bandeja" tras soltar archivos
let wakeTimer = null;
let sleepTimer = null;
let shapeTimer = null;
let greetingCueTimer = null;
let greetingUntil = 0;
let pendingGreeting = false;
let launchGreetingListener = null;
let launchGreetingComplete = null;
const GREETING_DURATION_MS = 5400;
const GREETING_EXIT_MS = 340;
let greetingDuration = GREETING_DURATION_MS;
let shapeDeadline = Infinity;
const shapeListeners = [];

export function onLaunchGreeting(listener) {
  launchGreetingListener = typeof listener === 'function' ? listener : null;
}

function clearLaunchGreeting() {
  clearTimeout(greetingCueTimer);
  greetingCueTimer = null;
  pendingGreeting = false;
  greetingUntil = 0;
  if (island?.dataset) {
    delete island.dataset.greeting;
    delete island.dataset.greetingPeriod;
    delete island.dataset.greetingPhase;
  }
  const greetingEl = $('island-greeting');
  if (greetingEl && !greetingEl.hidden) greetingEl.hidden = true;
}

export function stopLaunchGreeting({ refresh = false } = {}) {
  const wasGreeting = Boolean(pendingGreeting || greetingUntil);
  const complete = launchGreetingComplete;
  launchGreetingComplete = null;
  clearLaunchGreeting();
  if (refresh && wasGreeting) updateShape();
  complete?.();
}

function deferLaunchGreeting() {
  clearLaunchGreeting();
  pendingGreeting = true;
}

export function startLaunchGreeting({ duration = GREETING_DURATION_MS, onComplete } = {}) {
  if (state.isExpanded) {
    onComplete?.();
    return false;
  }
  clearLaunchGreeting();
  if (onComplete) launchGreetingComplete = onComplete;
  greetingDuration = Math.max(1000, duration);
  pendingGreeting = true;
  updateShape();
  return true;
}

function greetingIsVisible() {
  return !document.hidden && document.documentElement?.dataset?.animationSuspended !== 'true';
}

/** Lo que dice esa línea. De madrugada, «hoy» es lo que viene al despertar. */
export function greetingLine(events, now, period, hour12 = false) {
  const day = new Date(now);
  const today = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  const tomorrow = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 2).getTime();
  const first = (from, to) => events
    .filter((event) => !event.allDay && Number(event.startMs) > from && Number(event.startMs) < to && event.title)
    .sort((a, b) => a.startMs - b.startMs)[0];
  const say = (label, event) => {
    const at = new Date(event.startMs), h = hour12 ? at.getHours() % 12 || 12 : at.getHours();
    // por la mañana, algo de la tarde: «a las 5:30 p. m.» (con 12 horas, «a las 5:30» se leería como la madrugada)
    const half = hour12 && period === 'morning' && at.getHours() >= 12 ? ' p. m.' : '';
    return `${label}: ${String(event.title).slice(0, 60)} a ${h === 1 ? 'la' : 'las'} ${h}:${String(at.getMinutes()).padStart(2, '0')}${half}`;
  };
  const left = first(now, today);
  if (left) return say(period === 'morning' ? 'Primero' : period === 'afternoon' ? 'Te queda' : day.getHours() < 5 ? 'Hoy' : 'Aún hoy', left);
  if (period !== 'night') return 'Nada pendiente por hoy';
  const next = first(today - 1, tomorrow);
  return next ? say('Mañana', next) : 'Nada más por hoy. Descansa';
}

/**
 * La línea útil del saludo: lo primero que queda hoy en tu calendario y, de noche,
 * lo primero de mañana. Sin calendario conectado se queda en «Michi listo».
 */
function fillGreetingLine(subEl, now, period) {
  const get = window.notch?.calendar?.get;
  if (!subEl || typeof get !== 'function') return;
  Promise.resolve(get()).then((calendar) => {
    const events = Array.isArray(calendar?.events) ? calendar.events : [];
    if (!events.length || !greetingUntil) return;
    subEl.textContent = greetingLine(events, now, period, state.settings?.hour12 === true);
  }).catch(() => {});
}

function revealLaunchGreeting(now) {
  pendingGreeting = false;
  greetingUntil = now + greetingDuration;
  const hour = new Date(now).getHours();
  const period = hour < 5 || hour >= 20 ? 'night' : hour < 12 ? 'morning' : 'afternoon';
  const name = String(state.settings?.greetingName || '').trim();
  const titleText = { morning: 'Buenos días', afternoon: 'Buenas tardes', night: 'Buenas noches' }[period] + (name ? `, ${name}` : '');
  const mascotName = 'Michi listo';
  const titleEl = $('island-greeting-title');
  const subEl = $('island-greeting-sub');
  const greetingEl = $('island-greeting');
  if (titleEl) titleEl.textContent = titleText;
  if (subEl) subEl.textContent = mascotName;
  fillGreetingLine(subEl, now, period);

  if (island?.dataset) {
    island.dataset.greetingPeriod = period;
    island.dataset.greetingPhase = 'entering';
    island.dataset.greeting = 'true';
  }
  if (greetingEl) greetingEl.hidden = false;
  const scale = getMotionScale();
  if (scale && state.settings?.clawd !== false) {
    greetingCueTimer = setTimeout(() => {
      greetingCueTimer = null;
      if (greetingIsVisible()) launchGreetingListener?.({ duration: greetingDuration - 720, startup: true });
    }, Math.min(320 * scale, greetingDuration / 3));
  }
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
  const steps = $('agent-steps');
  if (steps && !steps.hidden && steps.matches(':hover')) return true;
  if (state.shape === 'mini') return false; // la mini-muesca nunca "atrapa" el ratón
  if (state.shape === 'ai-input' || state.shape === 'voice') return true;
  if (timerPill && !timerPill.hidden && timerPill.matches(':hover')) return true;
  // Un diálogo abierto (la bienvenida, el recorrido, el buscador…) vive en su propia capa: con el puntero
  // encima, la isla no está en :hover aunque lo contenga. Sin mirarlo, al terminar de abrirse se soltaba
  // el ratón y los clics de «Seguir» caían en la ventana de abajo.
  return island.matches(':hover') || Boolean(island.querySelector('dialog[open]:hover')) || bubbleEls.some((bubble) => isBubbleVisible(bubble) && bubble.matches(':hover'));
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

  // Premium · calendario en la isla: una reunión que empieza ya va primero.
  if (state.meeting && settings.meetingIsland !== false && now < state.meeting.untilMs) activities.push('meeting');

  // Claude Code (o Antigravity) trabajando o esperándote; al terminar, se ve
  // "Hecho" unos segundos.
  const aiLive = settings.aiActivity !== false && (
    now < state.aiDoneUntil || ai.sessions.some((session) => session.status === 'working' || session.status === 'waiting')
  );
  if (aiLive) activities.push('ai');

  // Focus se queda en la isla: lo que empieza después sale a su lado, en una burbuja.
  const celebrating = now < state.celebrateUntil;
  if (settings.focusActivity !== false && (celebrating || pomodoro.status === 'running' || pomodoro.status === 'paused')) {
    activities.push('pomodoro');
  }

  // Temporizador o alarma: la que antes termina.
  if (state.timer) activities.push('timer');

  // Premium · terminal en la isla: un comando de «michi-actividad» en marcha
  // (o «Listo» / «Falló» unos segundos al terminar, si no salió ya su aviso).
  const term = state.terminal;
  const told = term && state.liveAlerted === `live:${term.id}`;
  if (term && settings.terminalIsland !== false && (term.state === 'running' || (now < term.until && !told))) activities.push('terminal');

  // Premium · la descarga que está bajando.
  if (state.download && settings.liveActivities !== false) activities.push('download');

  // Al cambiar de canción, algunas apps pasan un instante por "changing": la
  // actividad aguanta 1,5 s para no parpadear.
  const musicOn = media.status === 'playing' || now < state.musicGraceUntil;
  if (settings.musicActivity && musicOn && media.title) activities.push('music');

  // La IA sigue respondiendo con la isla cerrada, o ya respondió y no lo has visto (ia-fondo.js). Nunca quita
  // el sitio a lo que ya se veía: con otra cosa en la isla, va en la primera burbuja.
  if (state.answer && !state.computer?.active) activities.splice(Math.min(1, activities.length), 0, 'chat');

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
  const calling = ['ringing', 'active'].includes(state.call?.status) && !state.call.dismissed;
  // (una llamada en curso le deja el sitio a «¡Tiempo!»; una que está entrando, no)
  if (calling && (state.call.status === 'ringing' || !state.ringing)) return 'call';
  // Una IA usa tu PC (o se está cerrando): qué hace y «Terminar» van por delante de lo demás
  if (window.MICHI_REAL && state.computer?.phase) return 'pc';
  // Arrastrando archivos encima (o recién soltados): eso es lo que estás haciendo ahora
  if (state.fileDrag || now < dropUntil) return 'drop';
  // Un temporizador llegó a cero: se queda hasta que lo tocas. Si ya calló solo, un permiso va antes.
  if (state.ringing && !(state.ringing.quiet && state.ai.pending.length)) return 'timer';
  if (state.ai.pending.length) return 'decision';
  if (now < chargingUntil) return 'charging';
  if (now < volumeUntil) return 'volume';
  // Los avisos no se van mientras tengas el ratón encima (para que te dé tiempo a leerlos).
  if (now < alertUntil || (state.shape === 'alert' && state.mouseInteractive && !alertDone)) return 'alert';
  if ((state.gaming?.prompt && now < state.gaming.prompt.expiresAt) || (state.gaming?.follow?.phase && now < (state.gaming.follow.until ?? Infinity))) return 'game-prompt';
  if (now < bannerUntil || (state.shape === 'banner' && state.mouseInteractive)) return 'banner';
  // Debajo de los avisos y la decisión: una tecla nunca los tapa.
  if (now < keysUntil) return 'keys';
  if (now < greetingUntil) return 'pill';
  if (pendingGreeting && greetingIsVisible()) return 'pill';
  if (activities.length) return 'activity';
  if (awake || now < keepAwakeUntil) return 'pill';
  if (state.settings.autoHideIdle && (now - lastInteractionTime >= (state.settings.autoHideIdleSeconds || 30) * 1000)) return 'bar';
  return state.settings.autoHide ? 'mini' : 'pill';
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
      motionScale = getMotionScale();
    } catch {}
    if (island && motionScale > 0 && (fromShape === 'expanded' || toShape === 'expanded')) {
      island.dataset.panelTransition = toShape === 'expanded' ? 'opening' : 'closing';
    } else if (island) {
      delete island.dataset.panelTransition;
    }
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
      if (island) delete island.dataset.panelTransition;
    }
  },
};

export function updateShape() {
  const now = Date.now();
  if (greetingUntil && !greetingIsVisible()) {
    deferLaunchGreeting();
  } else if (greetingUntil && now >= greetingUntil) {
    stopLaunchGreeting();
  } else if (greetingUntil && now >= greetingUntil - GREETING_EXIT_MS && island.dataset.greetingPhase !== 'leaving') {
    island.dataset.greetingPhase = 'leaving';
  }
  const activities = getActivities(now);
  const next = computeShape(activities, now);
  const previous = state.shape;
  if (next === 'pill' && pendingGreeting && greetingIsVisible()) revealLaunchGreeting(now);
  if (next === 'expanded' && (pendingGreeting || greetingUntil)) stopLaunchGreeting();
  else if (next !== 'pill' && greetingUntil) deferLaunchGreeting();
  const kind = activities[0] || '';
  const status = now < state.celebrateUntil ? 'finished' : state.pomodoro.status;
  const decision = String(state.ai.pending.length > 0);
  if (activityEl.dataset.kind !== kind) activityEl.dataset.kind = kind;
  if (activityEl.dataset.status !== status) activityEl.dataset.status = status;
  if (island.dataset.activity !== kind) island.dataset.activity = kind;
  if (island.dataset.decision !== decision) island.dataset.decision = decision;
  if (stage && next === 'activity' && stage.dataset.bubbleAnchor !== kind) stage.dataset.bubbleAnchor = kind;

  if (next !== previous) {
    state.shape = next;
    transitionDirector.start(previous, next);
    island.dataset.motion = SHAPE_ORDER.indexOf(next) > SHAPE_ORDER.indexOf(previous) ? 'grow' : 'shrink';
    island.dataset.shape = next;
    clearTimeout(closingAlertTimer);
    delete island.dataset.closingVariant;
    bottomSpill?.style.setProperty('--spill-active', (next === 'voice' || next === 'ai-input') ? '1' : '0');
    if (previous === 'mini' || previous === 'bar') {
      if (state.pointerInside) lookAt(state.lastPointer.x, state.lastPointer.y);
      wakeEyes();
    }
    if (previous === 'alert') {
      if (alertVariant === 'notch-drop' && island) {
        const alertCloseMs = Math.round(300 * getMotionScale());
        if (alertCloseMs > 0) {
          island.dataset.closingVariant = 'notch-drop';
          closingAlertTimer = setTimeout(() => { delete island.dataset.closingVariant; }, alertCloseMs);
        }
      }
      alertUntil = 0;
      alertFrozen = false;
      alertRemaining = 0;
      if (island) island.dataset.alertVariant = '';
    }
    if (next === 'ai-input' || next === 'voice') {
      setMouseInteractive(true);
    }
    if ((previous === 'game-prompt' || previous === 'pc') && next !== 'expanded' && !isPointerOnIsland()) setMouseInteractive(false);
    if (next === 'mini' || next === 'bar') {
      setMouseInteractive(false); // la mini y la bar dejan pasar los clics
      resetLook();
    }
  }

  if (stage && stage.dataset.shape !== next) stage.dataset.shape = next;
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
    const visible = slot !== -1;
    if (visible && bubble.style.getPropertyValue('--slot') !== String(slot)) bubble.style.setProperty('--slot', String(slot));
    if (isBubbleVisible(bubble) === visible) continue;
    if (!visible && document.activeElement === bubble) bubble.blur();
    bubble.tabIndex = visible ? 0 : -1;
    bubble.setAttribute('aria-hidden', String(!visible));
    bubble.classList.toggle('is-visible', visible);
  }
  if (bubblePomodoro.dataset.status !== activityEl.dataset.status) bubblePomodoro.dataset.status = activityEl.dataset.status;
}

/** Revisa la forma justo cuando caduque el saludo, un aviso, la celebración... */
function scheduleShapeTimer(activities = getActivities(), now = Date.now()) {
  // isFinite: un aviso congelado por el cursor tiene alertUntil = Infinity y setTimeout(Infinity) salta al instante.
  const upcoming = [keepAwakeUntil, greetingUntil, greetingUntil - GREETING_EXIT_MS, chargingUntil, keysUntil, volumeUntil, bannerUntil, alertUntil, dropUntil, state.celebrateUntil, state.musicGraceUntil, state.aiDoneUntil, state.gaming?.prompt?.expiresAt, state.gaming?.follow?.until].filter(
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
/** El aviso ya cumplió (tocaste su botón): se va aunque el puntero siga encima. */
export function endAlert() {
  if (state.shape !== 'alert') return;
  alertUntil = 0;
  alertFrozen = false;
  alertDone = true;
  updateShape();
}

export function showAlert(ms, options = {}) {
  alertDone = false;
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

/** ¿Está el ratón encima de la isla o muy cerca? */
function isNearIsland(rect, x, y, horizontal = NEAR_DISTANCE, below = horizontal) {
  return x >= rect.left - horizontal && x <= rect.right + horizontal && y >= rect.top - below && y <= rect.bottom + below;
}

export function initIsland() {
  // El desplazamiento pertenece a las vistas internas, no al contorno.
  island.addEventListener('scroll', () => {
    if (island.scrollTop) island.scrollTop = 0;
  });

  // El ratón entra o sale de la isla (o de una burbuja) → la ventana acepta o
  // deja pasar los clics. (La mini-muesca tiene pointer-events: none, así que
  // nunca "atrapa" el ratón.)
  for (const element of [island, ...bubbleEls, timerPill].filter(Boolean)) {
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

      // con «¡Tiempo!» en la isla, acercar el puntero es para tocar sus botones
      // y con el dictado, una decisión o la IA rápida, para leer y pulsar: abrir el panel las taparía
      if (state.settings.hoverToOpen && element !== timerPill && !state.isExpanded && !hasOwnControls() && !['mini', 'bar', 'game-prompt', 'timer', 'pc'].includes(state.shape)) {
        clearTimeout(hoverOpenTimer);
        hoverOpenTimer = setTimeout(() => {
          if (!state.isExpanded && !hasOwnControls() && isPointerOnIsland() && !state.fileDrag) {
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
          if (state.isExpanded && !isPointerOnIsland() && !state.dialogOpen && !state.chat?.busy) {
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
          if (state.isExpanded && !isPointerOnIsland() && !state.dialogOpen && !state.chat?.busy) {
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
    if (['height', 'width', 'translate', 'scale', 'transform', 'visibility'].includes(event.propertyName)) {
      setMouseInteractive(isPointerOnIsland());
      if (event.currentTarget === island && event.propertyName === 'height') {
        transitionDirector.finish();
      }
    }
  };
  island.addEventListener('transitionend', recheckPointer);
  for (const bubble of bubbleEls) {
    bubble.addEventListener('transitionend', recheckPointer);
  }

  // La ventana transparente es mucho mayor que la isla. Reutiliza el rectángulo
  // mientras esté quieto y vuelve a medir solo si movieron su contorno o posición.
  let bounds = null;
  let boundsShape = '';
  const movingBounds = new Set();
  const invalidateBounds = () => { bounds = null; };
  const isMorphing = initIslandMorph(island, {
    getMotionScale,
    onSettled() {
      invalidateBounds();
      transitionDirector.finish();
      setMouseInteractive(isPointerOnIsland());
      island.dispatchEvent(new Event('island-morph-end'));
    },
  });
  const resize = new ResizeObserver(invalidateBounds);
  resize.observe(island);
  window.addEventListener('resize', invalidateBounds);
  new MutationObserver(invalidateBounds).observe(document.documentElement, {
    attributes: true, attributeFilter: ['style', 'data-island-style', 'data-dock-idle'],
  });
  const resumeGreeting = () => { if (pendingGreeting || greetingUntil) updateShape(); };
  document.addEventListener('visibilitychange', resumeGreeting);
  new MutationObserver(resumeGreeting).observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-animation-suspended'],
  });
  for (const target of [island, stage]) {
    for (const type of ['transitionrun', 'transitionend', 'transitioncancel']) {
      target.addEventListener(type, event => {
        if (event.target !== target || !['width', 'height', 'translate', 'scale', 'transform', 'margin-top'].includes(event.propertyName)) return;
        const key = `${target.id}:${event.propertyName}`;
        if (type === 'transitionrun') movingBounds.add(key);
        else movingBounds.delete(key);
        invalidateBounds();
      });
    }
  }
  function getPointerBounds() {
    if (isMorphing?.() || movingBounds.size) return island.getBoundingClientRect();
    if (!bounds || boundsShape !== state.shape) {
      bounds = island.getBoundingClientRect();
      boundsShape = state.shape;
    }
    return bounds;
  }

  let pointerFrame = 0;
  const updatePointer = () => {
    pointerFrame = 0;
    const { x, y } = state.lastPointer;
    if (state.shape === 'bar') {
      const rect = getPointerBounds();
      if (isNearIsland(rect, x, y, 40, 18)) {
        wake();
      }
    }

    const canLook = (state.shape === 'pill' || state.shape === 'activity') && !isMotionReduced();
    const near = (canLook || (awake && !state.isExpanded)) && isNearIsland(getPointerBounds(), x, y);
    if (canLook && near) lookAt(x, y);
    else resetLook();

    if (state.shape === 'mini') {
      // Si el ratón se queda un instante sobre la mini-muesca, se despierta.
      if (state.settings.revealOnHover && isNearIsland(getPointerBounds(), x, y, WAKE_MARGIN, WAKE_MARGIN / 2)) {
        if (!wakeTimer) wakeTimer = setTimeout(wake, WAKE_DELAY);
      } else {
        cancelWake();
      }
    } else if (awake && !state.isExpanded) {
      if (near) cancelSleep(); // sigues cerca: que no se encoja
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
