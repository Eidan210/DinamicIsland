// =============================================================================
//  renderer/modules/clawd.js — Clawd, la mascota de la isla (Fase 5)
// -----------------------------------------------------------------------------
//  Clawd vive en la isla en lugar de los ojos (también en la mini-muesca).
//  Es un dibujo en pixel art (index.html) y aquí decidimos qué hace:
//
//  Lo que hace mientras dure (data-mode), de más a menos importante:
//    working   Claude trabaja: teclea con las patitas (ojos ámbar)
//    waiting   Claude te espera: ojos azules y una interrogación
//    focused   Pomodoro en marcha: alterna PC, monitor grande, dos pantallas y apuntes
//              (aunque suene música). Sigue concentrado hasta que se acaba el tiempo
//    dancing   ocho bailes que se alternan con la música, incluido el moonwalk
//    sleeping  llevas un rato sin tocar el PC (o lo bloqueaste): duerme, con "z"
//    tired     queda poca batería (20 % o menos) y no está cargando: ojos cansados y una gota de sudor
//    idle      nada especial: ojos verdes, parpadea y mira al ratón
//
//  Acciones cortas, encima de lo anterior:
//    salta contento cuando Claude termina · se sacude (y se enfada) con un
//    error · celebra el Pomodoro · enchufas el cargador (contento, con un rayo al lado) ·
//    se despierta contento al volver · se
//    saluda y baila al tocarlo (se marea con seis toques rápidos) ·
//    da un paseíto de vez en cuando · se despide a la hora de "clawdByeTime" ·
//    con Premium, reacciona a la app que tienes delante y celebra tus commits.
//  Y lleva disfraz en Halloween y en Navidad.
//
//  Parpadear, despertarse al abrir, mirar al ratón y mirar alrededor los
//  lanza eyes.js (la misma lógica que tenían los ojos). Nada de sondeos: todo
//  se revisa cuando la isla revisa su forma, y cada acción tiene su temporizador.
//
//  Lo que se mueve sin parar (teclear, bailar, las "z", caminar, los destellos)
//  va a pasos con el reloj de beat.js, solo mientras se ve: aquí ponemos en
//  Clawd el paso del baile (data-f2, data-f4, data-f8, data-z) y el CSS
//  coloca patitas y bracitos. Las "z" suben un rato y luego se quedan quietas
//  (si duerme, es que no estás mirando).
// =============================================================================

import { $, animate, createMotionGroup, cssEasing, isMotionReduced, getMotionScale, SPRING_POP } from './utils.js';
import { state } from './state.js';
import { runOnBeat, stopOnBeat } from './beat.js';
import { initGamingScene } from './gaming-scene.js';
import { ensureKittenPoses, initKitten } from './kitten.js';

// ¿La isla cerrada la pinta el lienzo del borrador (michi-lienzo.js)? Entonces su HTML no se ve.
const islandOnCanvas = () => typeof document !== 'undefined' && document.getElementById?.('island')?.dataset?.michiCanvas === 'on';

const DONE_MS = 1600; // feliz al terminar Claude
const ERROR_MS = 1800; // enfadado (ojos rojos) con un error
const ACK_MS = 900; // responde un momento y vuelve al trabajo
const DIZZY_MS = 2600; // mareado
const DIZZY_TAPS = 6; // toques seguidos para marearlo...
const TAP_WINDOW_MS = 4000; // ...en este tiempo
const WAKE_HAPPY_MS = 1400; // contento al despertar
const CHARGE_MS = 2400; // contento (con un rayo) al enchufar el cargador
const BYE_MS = 6500; // lo que dura la despedida
const WALK_MIN_MS = 18 * 1000;
const WALK_MAX_MS = 34 * 1000;
const DANCE_NAMES = ['Rebote', 'Balanceo', 'Disco', 'Pasitos', 'Moonwalk', 'Robot', 'Shuffle', 'Onda'];
const DANCE_CHANGE_MS = 12000;
const DJ_SCENES = [
  { id: 'vinyl', label: 'Vinilos retro' },
  { id: 'neon', label: 'Cabina neón' },
  { id: 'club', label: 'Club nocturno' },
  { id: 'radio', label: 'Estudio de radio' },
];
const FOCUS_SCENES = [
  { id: 'pc', label: 'En su PC', duration: 7000 },
  { id: 'wide', label: 'En una pantalla grande', duration: 9000 },
  { id: 'dual', label: 'Modo Anonymous · doble monitor', duration: 9000 },
  { id: 'notes', label: 'Tomando apuntes', duration: 6000 },
];
const MUSIC_SCENES = [
  { id: 'dj', label: 'Cabina DJ' }, { id: 'floor', label: 'Pista con luces' },
  { id: 'guitar', label: 'Guitarra eléctrica y amplificador' }, { id: 'drums', label: 'A la batería' },
  { id: 'karaoke', label: 'Noche de karaoke' }, { id: 'synth', label: 'Entre sintetizadores' },
];
const REST_SCENES = [
  { id: 'coffee', label: 'Tomando un café', duration: 14000 },
  { id: 'stretch', label: 'Estirando los brazos', duration: 10000 },
  { id: 'lounge', label: 'Descansando en su sillón', duration: 20000 },
  { id: 'breathe', label: 'Respirando tranquilo', duration: 16000 },
];
const REST_CYCLE_MS = REST_SCENES.reduce((total, scene) => total + scene.duration, 0);
const FOCUS_CYCLE_MS = FOCUS_SCENES.reduce((total, scene) => total + scene.duration, 0);
const LOW_BATTERY = 0.2;
const WORK_GAZES = {
  pc: ['screen', 'screen', 'keys', 'keys', 'screen', 'screen', 'check', 'screen'],
  wide: ['screen', 'screen', 'right', 'right', 'screen', 'keys', 'screen', 'check'],
  dual: ['screen', 'screen', 'right', 'right', 'keys', 'screen', 'right', 'check'],
  notes: ['read-left', 'read-center', 'read-right', 'read-left', 'read-center', 'read-right', 'keys', 'read-center'],
  typing: ['screen', 'screen', 'keys', 'keys', 'screen', 'check', 'screen', 'screen'],
  reading: ['read-left', 'read-center', 'read-right', 'read-left', 'read-center', 'read-right', 'screen', 'check'],
  thinking: ['up', 'up', 'left', 'up', 'right', 'screen', 'up', 'up'],
  testing: ['screen', 'check', 'screen', 'check', 'screen', 'keys', 'screen', 'check'],
};
const COUCOU_SPRING = 'cubic-bezier(0.3, 1.2, 0.4, 1)';
// Los ojos según lo que hace (si no hay una expresión temporal)
const EYES = { working: 'open', waiting: 'open', dancing: 'happy', sleeping: 'closed', tired: 'tired', focused: 'open', idle: 'open', resting: 'happy' };
EYES.calling = 'open';
EYES.browsing = 'open';
EYES.gaming = 'open';
const GAMING_SCENES = [
  { id: 'controller', label: 'PLAYER 01', title: 'Jugando con su mando' },
  { id: 'arcade', label: 'ARCADE CLUB', title: 'Una partida en el arcade' },
  { id: 'victory', label: 'GG · VICTORIA', title: 'Celebrando la victoria' },
];
let gamingSceneOffset = 0;
let gamingEffects;
let gamingParts;
const SECTION_LABELS = {
  home: ['Cuidando su planta', 'Un café en casa'],
  music: ['Escuchando con auriculares', 'Eligiendo un vinilo'],
  ai: ['Preparando ideas', 'Revisando su pantalla'],
  focus: ['Preparando el reloj', 'Respirando antes de empezar'],
  agenda: ['Revisando tu agenda', 'Organizando el día'],
  clipboard: ['Ordenando tarjetas', 'Revisando lo que copiaste'],
  note: ['Escribiendo una idea', 'Pasando la página'],
  gaming: ['Preparando la partida', 'Revisando su equipo'],
};
let section = 'home';
let sectionOffset = 0;
let sectionPoseAt = 0;
// Lo que se mueve sin parar y en qué formas de la isla se ve (en las demás, quieto)
const MOTION_SHAPES = {
  gaming: ['mini', 'pill', 'activity', 'expanded'],
  browsing: ['expanded'],
  calling: ['call', 'mini', 'pill', 'activity', 'expanded'],
  working: ['mini', 'pill', 'activity', 'decision', 'expanded'],
  waiting: ['mini', 'pill', 'activity', 'decision', 'expanded'],
  focused: ['mini', 'pill', 'activity', 'expanded'],
  dancing: ['mini', 'pill', 'activity', 'expanded'],
  sleeping: ['mini', 'pill', 'activity', 'expanded'],
  resting: ['mini', 'pill', 'activity', 'expanded'],
  listening: ['voice'],
  controlling: ['mini', 'pill', 'activity'],
};
const SLEEP_MOTION_MS = 12 * 1000; // las "z" suben 12 s y luego se quedan quietas
const WALK_MS = 3600;

const root = document.documentElement;
const clawdEl = $('clawd');
const faceHome = clawdEl.parentElement;
const panelButton = $('panel-clawd');
const panelStage = $('panel-clawd-stage');
const homeButton = $('home-clawd-btn');
const homeStage = $('home-clawd-stage');
const callStage = $('call-clawd-stage');
const gamingStage = $('gaming-clawd-stage');
const gamingLabel = $('gaming-scene-label');
const gamingScan = $('gaming-stage-scan');
const sprite = clawdEl.querySelector('.clawd-svg');
const allEl = clawdEl.querySelector('.clawd-all');
const armRight = clawdEl.querySelector('.clawd-arm-r');
const blinkable = clawdEl.querySelectorAll('.eyes-open, .eyes-tired');
const eyeGroups = clawdEl.querySelectorAll('.clawd-eyes');

let mood = ''; // expresión temporal: 'happy' | 'angry' | 'dizzy'
let moodUntil = 0;
let moodTimer = null;
let blushTimer = null;
let greetTimers = [];
let startupGreeting = false;
let errorUntil = 0;
let chargeUntil = 0;
let wasCharging = null;
const previousStatus = new Map(); // estado anterior de cada sesión de IA (para ver cuándo termina)
let lastCelebration = 0;
let wasSleeping = false;
let taps = [];
let walkTimer = null;
let strollTimer = null;
let strollIndex = 0;
let byeTimer = null;
let motion = ''; // lo que se mueve ahora: 'working' | 'dancing' | 'sleeping' | ''
let motionSince = 0;
let modeSince = 0;
let focusElapsed = 0;
let focusTickAt = 0;
let songKey = '';
let djSongKey = '';
let djSceneIndex = 0;
let platterRotation = 0;
let platterFrameAt = 0;
let musicSceneIndex = 0;
let restElapsed = 0;
let restTickAt = 0;
let danceSince = 0;
let danceOffset = 0;
let previewDance = '';
let previewDanceUntil = 0;
let idleGesture = 0;
let interaction = 0;
let waveGeneration = 0;
let fullscreenHidden = false;
let appPaused = false;
const gestures = new Set();
const extras = new Map(); // movimientos cortos encima ('walking', 'celebrating') → hasta cuándo
let keepAwakeFor = () => {}; // lo pone initClawd (de island.js)

export function isClawdOn() {
  return state.settings.clawd !== false;
}

function isVisible() {
  return isClawdOn() && !document.hidden && !fullscreenHidden && !appPaused &&
    !(state.shape === 'mini' && document.documentElement.dataset.closedContent === 'clock') &&
    (state.isExpanded || ['mini', 'pill', 'activity', 'call', 'decision', 'voice', 'ai-input'].includes(state.shape));
}

/** Un solo sprite: acompaña a la isla cerrada, al héroe Coucou de Inicio y se instala en la barra al abrir. */
function syncMount() {
  const inCall = ['ringing', 'active'].includes(state.call?.status) && !state.call.dismissed;
  const decisionStage = $('decision-clawd-stage');
  const aiStage = $('ai-clawd-stage');
  const inAiSessions = section === 'ai' && $('ai')?.dataset?.mode === 'sessions' && state.ai?.sessions?.length === 1;
  const target = state.ai?.pending?.length > 0 && (state.shape === 'decision' || state.isExpanded) && isClawdOn() && decisionStage ? decisionStage
    : inCall && isClawdOn() && callStage ? callStage
      : state.isExpanded && isClawdOn() && section === 'gaming' && gamingStage ? gamingStage
        : state.isExpanded && isClawdOn() && inAiSessions && aiStage?.isConnected ? aiStage
            : state.isExpanded && isClawdOn() && panelStage ? panelStage : faceHome;
  if (clawdEl.parentElement === target) return;
  cancelGestures();
  target.appendChild(clawdEl);
  const island = $('island');
  const inHeader = String(target === panelStage);
  if (island && island.dataset.panelMascot !== inHeader) island.dataset.panelMascot = inHeader;
  if (target !== faceHome) {
    animateClawd(clawdEl, [
      { opacity: .62, translate: '0 4px', scale: '.97 .91' },
      { opacity: 1, translate: '0 -1px', scale: '1 1.025', offset: .58 },
      { opacity: 1, translate: '0 0', scale: 1 },
    ], { duration: 320, easing: cssEasing('--spring-smooth') });
  }
}

export function syncClawdMount() {
  syncMount();
  updateClawd();
}

function animateClawd(element, keyframes, options) {
  if (!isVisible() || isMotionReduced()) return null;
  const scale = getMotionScale();
  const effect = animate(element, keyframes, { ...options, duration: options.duration * scale, delay: (options.delay || 0) * scale });
  if (!effect) return null;
  gestures.add(effect);
  const clear = () => gestures.delete(effect);
  effect.finished.then(clear, clear);
  return effect;
}

function clearGreetTimers() {
  for (const id of greetTimers) clearTimeout(id);
  greetTimers = [];
}

function cancelGestures() {
  for (const effect of [...gestures]) effect.cancel();
  gamingEffects?.cancel();
  clearGreetTimers();
  startupGreeting = false;
  clearTimeout(blushTimer);
  blushTimer = null;
  clawdEl.classList.remove('is-loving', 'is-blushing', 'is-facing-left');
}

// -----------------------------------------------------------------------------
// Qué hace y qué cara pone
// -----------------------------------------------------------------------------

function computeMode() {
  const { ai, media, pomodoro, battery } = state;
  if (['ringing', 'active'].includes(state.call?.status) && !state.call.dismissed) return 'calling';
  if (state.isExpanded) {
    if (ai.pending.length) return 'waiting';
    if (section === 'gaming') return 'gaming';
    if (ai.sessions.some(session => session.status === 'waiting')) return 'waiting';
    if (section === 'ai' && (state.chat.busy || ai.sessions.some(session => session.status === 'working'))) return 'working';
    if (section === 'focus' && pomodoro.phase === 'break' && ['running', 'paused'].includes(pomodoro.status)) return 'resting';
    if (section === 'focus' && pomodoro.status === 'running') return 'focused';
    if (section === 'music' && media.status === 'playing' && media.title) return 'dancing';
    return 'browsing';
  }
  if (state.shape === 'pill' && $('island')?.dataset?.greeting === 'true') return 'idle';
  // Animaciones nuevas del borrador: escucha al dictar, lee con gafas en la IA rápida
  // y usa el ratón cuando la IA controla el PC.
  if (state.voice?.status === 'recording') return 'listening';
  if (state.computer?.active) return 'controlling';
  if (state.aiQuickOpen) return 'reading';
  if (ai.sessions.some((session) => session.status === 'working') || state.chat.busy) return 'working';
  if (ai.pending.length || ai.sessions.some((session) => session.status === 'waiting')) return 'waiting';
  if (pomodoro.phase === 'break' && ['running', 'paused'].includes(pomodoro.status)) return 'resting';
  if (pomodoro.status === 'running') return 'focused';
  if (state.gaming?.phase === 'active') return 'gaming';
  if (Date.now() < previewDanceUntil) return 'dancing';
  if (media.status === 'playing' && media.title) return 'dancing';
  if (state.clawdSleeping) return 'sleeping';
  if (battery.level <= LOW_BATTERY && !battery.charging) return 'tired';
  return 'idle';
}

/** La canción elige el primer baile; después alterna entre ocho coreografías. */
function danceFor(media) {
  let hash = 0;
  for (const char of `${media.title}\n${media.artist}`) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return String((hash % DANCE_NAMES.length) + 1);
}

function workFor(session) {
  const detail = `${session?.step || ''} ${session?.tool?.verb || ''} ${session?.tool?.name || ''}`.toLowerCase();
  if (/test|prueb|probando|valid|compil|build|bash|terminal|ejecut/.test(detail)) return 'testing';
  if (/read|leyendo|lectur|search|buscando|grep|explor/.test(detail)) return 'reading';
  if (/think|pensando|plan|razon/.test(detail)) return 'thinking';
  if (/edit|write|escrib|creando|modific|program/.test(detail)) return 'typing';
  return '';
}

function focusSceneAt(elapsed) {
  let remaining = elapsed % FOCUS_CYCLE_MS;
  for (const scene of FOCUS_SCENES) {
    if (remaining < scene.duration) return scene;
    remaining -= scene.duration;
  }
  return FOCUS_SCENES[0];
}

/** El tiempo de la escena solo avanza mientras Clawd está concentrado y visible. */
function syncFocusProgress(now) {
  if (!['running', 'paused'].includes(state.pomodoro.status)) {
    focusElapsed = 0;
    focusTickAt = 0;
    return;
  }
  if (clawdEl.dataset.mode === 'focused' && isVisible() && !isMotionReduced()) {
    if (focusTickAt) focusElapsed += Math.max(0, now - focusTickAt);
    focusTickAt = now;
  } else focusTickAt = 0;
}

function nextFocusScene() {
  syncFocusProgress(Date.now());
  const current = focusSceneAt(focusElapsed);
  const index = FOCUS_SCENES.indexOf(current);
  focusElapsed = FOCUS_SCENES.slice(0, (index + 1) % FOCUS_SCENES.length).reduce((total, scene) => total + scene.duration, 0);
  focusTickAt = Date.now();
}

function advanceMusicScene() {
  musicSceneIndex = (musicSceneIndex + 1) % MUSIC_SCENES.length;
  if (musicSceneIndex === 0) djSceneIndex = (djSceneIndex + 1) % DJ_SCENES.length;
}

function restSceneAt(elapsed) {
  let remaining = elapsed % REST_CYCLE_MS;
  for (const scene of REST_SCENES) { if (remaining < scene.duration) return scene;remaining -= scene.duration; }
  return REST_SCENES[0];
}

function syncRestProgress(now) {
  if (state.pomodoro.phase !== 'break' || !['running', 'paused'].includes(state.pomodoro.status)) { restElapsed = 0;restTickAt = 0;return; }
  if (clawdEl.dataset.mode === 'resting' && state.pomodoro.status === 'running' && isVisible() && !isMotionReduced()) {
    if (restTickAt) restElapsed += Math.max(0, now - restTickAt);
    restTickAt = now;
  } else restTickAt = 0;
}

function nextRestScene() {
  syncRestProgress(Date.now());
  const index = REST_SCENES.indexOf(restSceneAt(restElapsed));
  restElapsed = REST_SCENES.slice(0, (index + 1) % REST_SCENES.length).reduce((total, scene) => total + scene.duration, 0);
  restTickAt = Date.now();
}

function updatePanelLabel() {
  if (!panelButton) return;
  const mode = clawdEl.dataset.mode;
  const work = { typing: 'Programando', reading: 'Leyendo', testing: 'Comprobando', thinking: 'Pensando' };
  const dj = DJ_SCENES.find(scene => scene.id === clawdEl.dataset.dj);
  const music = MUSIC_SCENES.find(scene => scene.id === clawdEl.dataset.musicScene);
  const label = mode === 'browsing' ? SECTION_LABELS[section][Number(clawdEl.dataset.sectionAct) || 0]
    : mode === 'dancing' ? dj ? `DJ · ${dj.label}` : music?.label || DANCE_NAMES[Number(clawdEl.dataset.dance) - 1]
    : mode === 'working' ? work[clawdEl.dataset.work] || 'Trabajando'
    : mode === 'focused' ? state.settings.mascot === 'kitten' && clawdEl.dataset.focusScene === 'dual' ? 'Revisando dos pantallas' : focusSceneAt(focusElapsed).label
    : mode === 'resting' ? restSceneAt(restElapsed).label
    : mode === 'gaming' ? GAMING_SCENES.find(scene => scene.id === clawdEl.dataset.gamingScene)?.title || 'Listo para jugar'
    : ({ calling: state.call?.status === 'ringing' ? 'Te están llamando' : 'En llamada', focused: 'Concentrado', waiting: 'Esperando tu respuesta', sleeping: 'Descansando', tired: 'Con poca energía' }[mode] || 'Aquí contigo');
  const action = music || ['focused', 'resting', 'browsing', 'gaming'].includes(mode) ? 'Toca para cambiar de escena' : mode === 'dancing' ? 'Toca para cambiar de baile' : 'Toca para saludar';
  const name = state.settings.mascot === 'kitten' ? 'Gatito' : 'Clawd';
  const title = `${name} · ${label}. ${action}`;
  if (panelButton.title !== title) {
    panelButton.title = title;
    panelButton.setAttribute('aria-label', title);
  }
}

function refreshGamingScene(now) {
  if (clawdEl.dataset.mode !== 'gaming') {
    setData('gamingScene', '');
    return;
  }
  gamingParts ??= initGamingScene(clawdEl);
  const scene = GAMING_SCENES[(Math.floor(Math.max(0, now - modeSince) / 11000) + gamingSceneOffset) % GAMING_SCENES.length];
  if (clawdEl.dataset.gamingScene === scene.id) return;
  setData('gamingScene', scene.id);
  if (gamingLabel) gamingLabel.textContent = scene.label;
  updatePanelLabel();

  const motionScale = getMotionScale();
  if (!motionScale || !isVisible() || clawdEl.parentElement !== gamingStage || !gamingParts) return;
  gamingEffects ??= createMotionGroup();
  gamingEffects.cancel();
  const play = (element, frames, duration) => {
    if (element) gamingEffects.play(element, frames, { duration: duration * motionScale, easing: 'ease-out' });
  };
  play(gamingScan, [
    { opacity: 0, translate: '0 -39px', scale: '.58 1' },
    { opacity: .95, translate: '0 -4px', scale: '1 1', offset: .42 },
    { opacity: 0, translate: '0 36px', scale: '1 1' },
  ], 570);
  play(gamingLabel, [{ opacity: .35, translate: '0 5px' }, { opacity: 1, translate: '0 0' }], 300);
  if (scene.id === 'controller') play(gamingParts.controller, [
    { rotate: '-12deg', translate: '0 -1.2px' }, { rotate: '7deg', offset: .55 }, { rotate: '0deg', translate: '0 0' },
  ], 490);
  if (scene.id === 'arcade') play(gamingParts.ship, [
    { translate: '-2.7px 1.3px', opacity: .35 }, { translate: '3px -1px', opacity: 1, offset: .54 }, { translate: '0 0' },
  ], 660);
  if (scene.id === 'victory') {
    play(gamingParts.trophy, [{ opacity: .4, scale: .45, rotate: '-18deg' },
      { opacity: 1, scale: 1.22, rotate: '9deg', offset: .53 }, { opacity: 1, scale: 1, rotate: '0deg' }], 630);
    play(gamingParts.confetti, [{ opacity: 0, scale: .35 }, { opacity: 1, scale: 1.17, offset: .45 }, { opacity: .6, scale: 1 }], 840);
  }
}

function refreshScene(now = Date.now()) {
  const mode = clawdEl.dataset.mode;
  refreshGamingScene(now);
  const nextAct = mode === 'browsing' ? String((Math.floor((now - modeSince) / 10000) + sectionOffset) % 2) : '';
  const changedAct = clawdEl.dataset.sectionAct !== nextAct;
  const changedSection = clawdEl.dataset.section !== section;
  if (mode === 'browsing' && (changedAct || changedSection)) {
    sectionPoseAt = now;
    setData('sectionBeat', '0');
    if (changedAct && !changedSection && clawdEl.dataset.sectionAct) {
      animateClawd(clawdEl.querySelector('.clawd-section-props'), [
        { opacity: .42, translate: '2px 2px' }, { opacity: 1, translate: '0 0' },
      ], { duration: 290, easing: cssEasing('--spring-smooth') });
    }
  }
  setData('section', state.isExpanded ? section : '');
  setData('sectionAct', nextAct);
  setData('callStatus', mode === 'calling' ? state.call.status : '');
  const playing = state.media.status === 'playing' && String(state.media.title || '').trim();
  if (playing) {
    const key = `${state.media.title}\n${state.media.artist || ''}`;
    if (key !== djSongKey) {
      if (djSongKey) advanceMusicScene();
      djSongKey = key;
    }
  }
  const music = mode === 'dancing' && playing ? MUSIC_SCENES[musicSceneIndex].id : '';
  if (music !== clawdEl.dataset.musicScene) {
    setData('musicScene', music);
    if (music) animateClawd(clawdEl, [
      { opacity: .3, transform: 'translateX(-3px) scale(.96)' },
      { opacity: 1, transform: 'translateX(1px) scale(1.015)', offset: .72 },
      { opacity: 1, transform: 'translateX(0) scale(1)' },
    ], { duration: 400, easing: 'ease-out' });
  }
  setData('dj', music === 'dj' ? DJ_SCENES[djSceneIndex].id : '');
  syncRestProgress(now);
  setData('restScene', mode === 'resting' ? restSceneAt(restElapsed).id : '');
  if (mode === 'resting' && clawdEl.dataset.mascot === 'kitten' && ['lounge', 'breathe'].includes(clawdEl.dataset.restScene)) ensureKittenPoses('acostado');
  if (mode === 'resting' && !(now < moodUntil && mood)) setData('eyes', ['lounge', 'breathe'].includes(clawdEl.dataset.restScene) ? 'closed' : 'happy');
  syncFocusProgress(now);
  setData('focusScene', mode === 'focused' ? focusSceneAt(focusElapsed).id : '');
  if (mode === 'working') {
    const session = state.ai.sessions.find(item => item.status === 'working');
    const fallback = ['typing', 'thinking', 'reading', 'testing'][Math.floor((now - modeSince) / 8000) % 4];
    setData('work', workFor(session) || fallback);
  } else setData('work', '');
  if (mode === 'dancing') {
    const first = Number(danceFor(state.media)) - 1;
    const dance = now < previewDanceUntil ? previewDance : String((first + danceOffset + Math.floor((now - danceSince) / DANCE_CHANGE_MS)) % DANCE_NAMES.length + 1);
    setData('dance', dance);
  } else setData('dance', '');
  updatePanelLabel();
  syncMascotFrame();
}

function syncMascotFrame() {
  const kitten = state.settings.mascot === 'kitten';
  const performing = clawdEl.dataset.mode === 'dancing' && clawdEl.dataset.musicScene;
  const workspace = ['focused', 'working'].includes(clawdEl.dataset.mode);
  const viewBox = clawdEl.dataset.mode === 'gaming' ? '-2 -11 41 24' : kitten ? performing ? '-4 -11 26 27' : workspace ? '-2 -11 41 23' : '-2 -10 22 20' : '0 0 18 10';
  if (sprite?.getAttribute?.('viewBox') !== viewBox) sprite?.setAttribute?.('viewBox', viewBox);
}

/** El disfraz: el de "clawdCostume" o, con "auto", según la fecha. */
function costumeFor(date = new Date()) {
  const choice = state.settings.clawdCostume;
  if (choice && choice !== 'auto') return choice;
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (month === 10 && day >= 24) return 'halloween'; // la última semana de octubre
  if (month === 12 && day >= 20 && day <= 26) return 'christmas';
  return 'none';
}

/** Una expresión durante un rato (luego vuelve a la de su modo). */
function setMood(name, ms) {
  mood = name;
  moodUntil = Date.now() + ms;
  clearTimeout(moodTimer);
  moodTimer = setTimeout(updateClawd, ms + 20);
}

/** Lo que acaba de pasar desde la última vez: Claude terminó o falló, Pomodoro, despertar. */
function detectEvents() {
  for (const session of state.ai.sessions) {
    const before = previousStatus.get(session.id);
    if (before && before !== session.status) {
      if (session.status === 'done') {
        setMood('happy', DONE_MS);
        jump();
        sparkle();
        blushFor(DONE_MS);
      } else if (session.status === 'waiting') {
        approvalBounce();
      } else if (session.status === 'error') {
        errorUntil = Date.now() + ERROR_MS; // ¡se lo toma personal!
        setMood('angry', ERROR_MS);
        shake(10);
      }
    }
    previousStatus.set(session.id, session.status);
  }
  for (const id of previousStatus.keys()) {
    if (!state.ai.sessions.some((session) => session.id === id)) previousStatus.delete(id);
  }

  // Pomodoro terminado (pomodoro.js pone celebrateUntil): ¡a celebrar!
  if (state.celebrateUntil > lastCelebration && Date.now() < state.celebrateUntil) {
    lastCelebration = state.celebrateUntil;
    setMood('happy', state.celebrateUntil - Date.now());
    jump(2);
    loveEmote();
  }

  // Enchufas el cargador: contento, con un rayo a un lado (al arrancar no cuenta)
  const charging = state.battery.charging === true;
  if (state.initialized && wasCharging === false && charging) {
    chargeUntil = Date.now() + CHARGE_MS;
    setMood('happy', CHARGE_MS);
    jump();
  }
  wasCharging = charging;

  // Vuelves al PC: se despierta contento
  if (wasSleeping && !state.clawdSleeping) {
    setMood('happy', WAKE_HAPPY_MS);
    wakeClawd();
  }
  wasSleeping = state.clawdSleeping;
}

/** Revisa qué hace Clawd (lo llama eyes.js cada vez que la isla revisa su forma). */
export function updateClawd() {
  const on = isClawdOn();
  const mascot = state.settings.mascot === 'kitten' ? 'kitten' : 'clawd';
  if (mascot === 'kitten' && clawdEl.dataset.mascot !== mascot) initKitten();
  if (clawdEl.dataset.mascot && clawdEl.dataset.mascot !== mascot) cancelGestures();
  setData('mascot', mascot);
  if (root.dataset.mascot !== mascot) root.dataset.mascot = mascot;
  const face = on ? 'clawd' : 'eyes';
  if (root.dataset.face !== face) root.dataset.face = face;
  syncMount();
  if (startupGreeting && $('island')?.dataset.greeting !== 'true') cancelGestures();
  if (!on) {
    focusTickAt = 0;
    restTickAt = 0;
    stopOnBeat('clawd'); // con los ojos de siempre no hay nada que mover
    cancelGestures();
    clearTimeout(walkTimer);
    walkTimer = null;
    clearTimeout(strollTimer);
    strollTimer = null;
    return;
  }
  detectEvents();
  const now = Date.now();
  const mode = computeMode();
  if (mascot === 'kitten' && mode === 'sleeping') ensureKittenPoses('durmiendo');
  if (mascot === 'kitten' && mode === 'tired') ensureKittenPoses('acostado');
  if (mode !== 'dancing') {
    previewDanceUntil = 0;
    previewDance = '';
  }
  if (mode !== clawdEl.dataset.mode) modeSince = now;
  setData('mode', mode);
  setData('eyes', now < moodUntil && mood ? mood : EYES[mode]);
  const key = `${state.media.title}\n${state.media.artist}`;
  if (key !== songKey || (mode === 'dancing' && motion !== 'dancing')) {
    songKey = key;
    danceSince = now;
    danceOffset = 0;
  }
  refreshScene(now);
  setData('costume', costumeFor());
  clawdEl.classList.toggle('is-error', now < errorUntil);
  const celebrating = now < state.celebrateUntil;
  clawdEl.classList.toggle('is-celebrating', celebrating);
  if (celebrating) extras.set('celebrating', state.celebrateUntil);
  else extras.delete('celebrating');
  const plugged = now < chargeUntil;
  clawdEl.classList.toggle('is-charging', plugged);
  if (plugged) extras.set('charging', chargeUntil);
  else extras.delete('charging');
  updateMotion(mode);
  if (!isVisible() || isMotionReduced()) cancelGestures();
  scheduleWalk();
  scheduleStroll();
}

// -----------------------------------------------------------------------------
// Lo que se mueve sin parar, a pasos (reloj de beat.js)
// -----------------------------------------------------------------------------

/** ¿Se mueve ahora (y se ve)? Arranca o para el reloj de sus pasos. */
function updateMotion(mode) {
  const visible = isVisible() && !isMotionReduced();
  const next = visible && !(mode === 'resting' && state.pomodoro.status === 'paused') && MOTION_SHAPES[mode]?.includes(state.shape) ? mode : '';
  setData('motionActive', visible);
  if (next !== motion) {
    motion = next;
    motionSince = Date.now();
  }
  const now = Date.now();
  let until = 0;
  if (motion === 'sleeping') until = motionSince + SLEEP_MOTION_MS;
  else if (motion) until = Infinity;
  for (const end of extras.values()) until = Math.max(until, end);
  if (visible && until > now) runOnBeat('clawd', setFrame, { forMs: until - now, onStop: restPose });
  else stopOnBeat('clawd');
}

/** Un paso: el CSS mira estos números para colocar patitas, bracitos y "z". */
function setFrame(beat) {
  // Con la isla cerrada pintada por el lienzo, el Michi de HTML de la isla no se ve (el lienzo tiene el suyo)
  if (islandOnCanvas() && clawdEl.closest('#island') && !clawdEl.closest('.panel')) return;
  if (motion === 'gaming') {
    if (beat % 4 === 0) refreshGamingScene(Date.now());
    setData('f2', Math.floor(beat / 2) % 2);
    setData('f4', Math.floor(beat / 2) % 2);
    setData('f8', beat % 8);
    return;
  }
  if (clawdEl.dataset.mode === 'browsing') {
    if (beat % 2) return;
    refreshScene();
    setData('sectionBeat', Math.floor(Math.max(0, Date.now() - sectionPoseAt) / 250) % 8);
    return;
  }
  delete clawdEl.dataset.sectionBeat;
  if (previewDanceUntil && Date.now() >= previewDanceUntil) {
    previewDanceUntil = 0;
    previewDance = '';
    updateClawd();
    return;
  }
  refreshScene();
  updateWorkActing();
  setData('f2', beat % 2); // cambia en cada paso (125 ms)
  setData('f4', Math.floor(beat / 2) % 2); // cada 2 pasos (250 ms)
  setData('f8', beat % 8); // 8 posturas seguidas (un ciclo por segundo)
  if (clawdEl.dataset.mode === 'resting') setData('restBeat', Math.floor(beat / 8) % 6);
  else delete clawdEl.dataset.restBeat;
  if (clawdEl.dataset.mode === 'dancing') {
    // La variable va en el nodo que la usa (.clawd-all), no en #clawd: una propiedad
    // personalizada se hereda, y en #clawd obligaba a recalcular sus ~700 píxeles 8 veces por segundo.
    setBeatVar(allEl, '--clawd-drift', `${(Math.sin(beat * Math.PI / 8) * 2).toFixed(2)}px`);
  }
  if (clawdEl.dataset.dj) {
    const now = Date.now();
    const elapsed = platterFrameAt ? Math.min(250, Math.max(0, now - platterFrameAt)) : 125;
    platterRotation += elapsed * .18;
    platterFrameAt = now;
    const turn = `${platterRotation.toFixed(1)}deg`;
    for (const platter of getPlatters()) setBeatVar(platter, '--dj-turn', turn);
  } else platterFrameAt = 0;
  const z = Math.floor(beat / 3) % 7; // las "z": 7 posiciones, una cada 375 ms
  setData('z', z);
  setData('z2', (z + 4) % 7); // la segunda, desfasada
}

/** Miradas y parpadeos comparten el reloj de los gestos; no crean otro bucle. */
function updateWorkActing() {
  const mode = clawdEl.dataset.mode;
  if (!['focused', 'working'].includes(mode)) {
    for (const key of ['workLook', 'workBlink', 'workBeat']) delete clawdEl.dataset[key];
    return;
  }
  const scene = mode === 'focused' ? clawdEl.dataset.focusScene : clawdEl.dataset.work;
  const elapsed = Math.max(0, Date.now() - modeSince);
  const phase = Math.floor(elapsed / 800) % 8;
  setData('workBeat', phase);
  setData('workLook', (WORK_GAZES[scene] || WORK_GAZES.pc)[phase]);
  setData('workBlink', Math.floor(elapsed / 125) % 37 === 30);
}

/** Sin pasos: la postura de reposo (las "z" se quedan quietas a media altura). */
function restPose() {
  delete clawdEl.dataset.sectionBeat;
  for (const key of ['f2', 'f4', 'f8', 'z', 'z2', 'restBeat', 'workLook', 'workBlink', 'workBeat']) delete clawdEl.dataset[key];
  setBeatVar(allEl, '--clawd-drift', null);
  for (const platter of getPlatters()) setBeatVar(platter, '--dj-turn', null);
  platterFrameAt = 0;
  platterRotation = 0;
}

let platters = null;
/** Los platos del DJ (se buscan una vez: el sprite no cambia). */
function getPlatters() {
  if (!platters) platters = [...(clawdEl.querySelectorAll?.('.dj-platter') || [])];
  return platters;
}

/** Escribe una variable del paso solo en su nodo y solo si cambia (null = quitarla). */
function setBeatVar(element, name, value) {
  if (!element?.style) return;
  if (value === null) element.style.removeProperty(name);
  else if (element.style.getPropertyValue?.(name) !== value) element.style.setProperty(name, value);
}

function setData(key, value) {
  const text = String(value);
  if (clawdEl.dataset[key] !== text) clawdEl.dataset[key] = text;
}

// -----------------------------------------------------------------------------
// Acciones cortas (animaciones de una vez; con las animaciones apagadas, nada)
// -----------------------------------------------------------------------------

/** Salta (estirándose y aplastándose al caer). */
function jump(times = 1) {
  animateClawd(
    allEl,
    [
      { transform: 'translateY(0) scale(1, 1)' },
      { transform: 'translateY(.4px) scale(1.10, .89)', offset: .16, easing: 'cubic-bezier(.18,.72,.3,1)' },
      { transform: 'translateY(-4.5px) scale(.94, 1.08)', offset: .43, easing: 'cubic-bezier(.48,.04,.82,.4)' },
      { transform: 'translateY(0) scale(1.08, .93)', offset: .72 },
      { transform: 'translateY(-.45px) scale(.99, 1.02)', offset: .87 },
      { transform: 'translateY(0) scale(1, 1)' },
    ],
    { duration: 520, iterations: times, easing: 'ease-in-out', delay: 72 }
  );
}

/** Se sacude a los lados (a saltos de píxel). */
function shake(times = 6) {
  const frames = [];
  for (let i = 0; i <= times; i++) frames.push({ transform: `translateX(${i === times ? 0 : i % 2 ? 1 : -1}px)` });
  animateClawd(allEl, frames, { duration: times * 70, easing: `steps(${times}, end)` });
}

/** Se tambalea, mareado. */
function wobble() {
  animateClawd(
    allEl,
    [
      { transform: 'rotate(0deg)' },
      { transform: 'rotate(-14deg)' },
      { transform: 'rotate(12deg)' },
      { transform: 'rotate(-9deg)' },
      { transform: 'rotate(6deg)' },
      { transform: 'rotate(0deg)' },
    ],
    { duration: DIZZY_MS, easing: 'ease-in-out' }
  );
}

/** Saluda con el brazo. */
function wave(times = 3, { greeting = false } = {}) {
  const generation = ++waveGeneration;
  const kitten = state.settings.mascot === 'kitten';
  if (kitten) clawdEl.classList.add('is-waving');
  else clawdEl.classList.remove('is-waving');
  const arm = kitten ? clawdEl.querySelector('.kitten-pose-wave .kitten-greeting-paw') : armRight;
  const lift = kitten ? (greeting ? -1.6 : -1) : -3;
  const effect = animateClawd(arm, [
    { transform: 'translateY(0) rotate(0deg)' },
    { transform: `translateY(${lift}px) rotate(-25deg)`, offset: .32 },
    { transform: `translateY(${lift * .72}px) rotate(16deg)`, offset: .65 },
    { transform: 'translateY(0) rotate(0deg)' },
  ], {
    duration: greeting ? 520 : 420,
    iterations: times,
    easing: 'ease-in-out',
  });
  if (kitten) {
    const done = () => { if (generation === waveGeneration) clawdEl.classList.remove('is-waving'); };
    if (effect) effect.finished.then(done, done);
    else done();
  }
}

/** Un paseíto: va a un lado y al otro moviendo las patitas. */
function walk() {
  if (!isVisible() || isMotionReduced()) return;
  if (clawdEl.dataset.mascot === 'kitten') ensureKittenPoses('caminando_1', 'caminando_2', 'caminando_3', 'caminando_4');
  clawdEl.classList.add('is-walking');
  extras.set('walking', Date.now() + WALK_MS);
  updateMotion(clawdEl.dataset.mode);
  const distance = state.isExpanded ? 7 : 3;
  const steps = animateClawd(
    clawdEl,
    [
      { transform: 'translateX(0)' },
      { transform: `translateX(${-distance}px)`, offset: 0.3 },
      { transform: `translateX(${distance}px)`, offset: 0.75 },
      { transform: 'translateX(0)' },
    ],
    { duration: WALK_MS, easing: 'steps(18, end)' }
  );
  const stop = () => {
    clawdEl.classList.remove('is-walking');
    extras.delete('walking');
    updateMotion(clawdEl.dataset.mode);
  };
  if (steps) steps.finished.then(stop, stop);
  else stop();
}

/** Programa el siguiente paseíto (solo si está tranquilo y se ve). */
function scheduleWalk() {
  if (!isVisible() || isMotionReduced() || clawdEl.dataset.mode !== 'idle') {
    clearTimeout(walkTimer);
    walkTimer = null;
    return;
  }
  if (walkTimer) return;
  walkTimer = setTimeout(
    () => {
      walkTimer = null;
      if (isVisible() && clawdEl.dataset.mode === 'idle') {
        const action = idleGesture++ % 9;
        if (action === 0) wave(2);
        else if (action === 1) stretch();
        else if (action === 2) glanceClawd(1);
        else if (action === 3) walk();
        else if (action === 4) jump();
        else if (action === 5) peek();
        else if (action === 6) spin();
        else if (action === 7) nod(2);
        else flip();
      }
      scheduleWalk();
    },
    WALK_MIN_MS + Math.random() * (WALK_MAX_MS - WALK_MIN_MS)
  );
}

// -----------------------------------------------------------------------------
// Paseos por la barra: con el panel abierto, a la izquierda de la mascota queda
// un hueco libre entre las pestañas y ella. Ahí sale a pasear, se sienta a mirar
// y vuelve, o da un brinco. Solo con la mascota en la barra y sin nada que hacer.
// -----------------------------------------------------------------------------

const STROLL_MIN_MS = 9 * 1000;
const STROLL_MAX_MS = 17 * 1000;
const STROLL_FIRST_MS = 2600;
const STROLL_SPEED = 30; // píxeles por segundo, al paso de las patitas
const STROLL_MIN_ROOM = 70;

/** Píxeles libres entre lo último de las pestañas y el botón de la mascota. */
function headerRoom() {
  if (clawdEl.parentElement !== panelStage || !panelButton) return 0;
  const start = panelButton.closest('.topbar')?.querySelector('.topbar-start');
  if (!start) return 0;
  let edge = start.getBoundingClientRect().left;
  for (const child of start.children) {
    const box = child.getBoundingClientRect();
    if (box.width && box.right > edge) edge = box.right;
  }
  return Math.max(0, Math.round(panelButton.getBoundingClientRect().left - edge));
}

function canStroll() {
  return isVisible() && !isMotionReduced() && clawdEl.parentElement === panelStage && clawdEl.dataset.mode === 'browsing';
}

function setFacing(left) {
  clawdEl.classList.toggle('is-facing-left', left);
}

function setStrolling(walking) {
  if (walking && clawdEl.dataset.mascot === 'kitten') ensureKittenPoses('caminando_1', 'caminando_2', 'caminando_3', 'caminando_4');
  clawdEl.classList.toggle('is-walking', walking);
  if (walking) extras.set('walking', Infinity);
  else extras.delete('walking');
  updateMotion(clawdEl.dataset.mode);
}

/** Ejecuta `fn` dentro del paseo; se cancela junto con los demás gestos. */
function strollAt(ms, fn) {
  greetTimers.push(setTimeout(fn, ms * getMotionScale()));
}

/** Sale caminando hacia el hueco, se sienta, mira a los lados y vuelve. */
function stroll(room) {
  const distance = Math.round(room * (.55 + Math.random() * .4));
  const walkMs = Math.round(distance / STROLL_SPEED * 1000);
  const restMs = 2400;
  const total = walkMs * 2 + restMs;
  setFacing(true);
  setStrolling(true);
  const trip = animateClawd(clawdEl, [
    { transform: 'translateX(0)' },
    { transform: `translateX(${-distance}px)`, offset: walkMs / total },
    { transform: `translateX(${-distance}px)`, offset: (walkMs + restMs) / total },
    { transform: 'translateX(0)' },
  ], { duration: total, easing: 'linear' });
  const done = () => { setFacing(false); setStrolling(false); };
  if (!trip) return done();
  strollAt(walkMs, () => { setStrolling(false); setFacing(false); });
  strollAt(walkMs + 500, () => glanceClawd(-1));
  strollAt(walkMs + restMs - 120, () => { setFacing(false); setStrolling(true); });
  trip.finished.then(done, done);
}

/** Un brinco hacia el hueco y otro de vuelta, aplastándose al caer. */
function pounce(room) {
  const distance = Math.round(Math.min(room * .6, 96));
  setFacing(true);
  const hop = animateClawd(clawdEl, [
    { transform: 'translate(0, 0)' },
    { transform: 'translate(2px, 1px)', offset: .1 },
    { transform: `translate(${-distance * .5}px, -11px)`, offset: .24, easing: 'cubic-bezier(.4, 0, .9, .55)' },
    { transform: `translate(${-distance}px, 0)`, offset: .36 },
    { transform: `translate(${-distance}px, 0)`, offset: .58 },
    { transform: `translate(${-distance * .5}px, -9px)`, offset: .72, easing: 'cubic-bezier(.4, 0, .9, .55)' },
    { transform: 'translate(0, 0)', offset: .86 },
    { transform: 'translate(0, 0)' },
  ], { duration: 2200, easing: 'cubic-bezier(.2, .7, .3, 1)' });
  const done = () => setFacing(false);
  if (!hop) return done();
  strollAt(2200 * .37, () => { squash(); glanceClawd(-1); });
  strollAt(2200 * .6, () => setFacing(false));
  strollAt(2200 * .87, () => squash());
  hop.finished.then(done, done);
}

/** Programa el siguiente paseo por la barra (solo si hay hueco y está libre). */
function scheduleStroll() {
  if (!canStroll()) {
    clearTimeout(strollTimer);
    strollTimer = null;
    return;
  }
  if (strollTimer) return;
  const wait = strollIndex === 0 ? STROLL_FIRST_MS : STROLL_MIN_MS + Math.random() * (STROLL_MAX_MS - STROLL_MIN_MS);
  strollTimer = setTimeout(function next() {
    // Si sigue con otro gesto (un paseo largo, un saludo), espera a que acabe.
    if (gestures.size && canStroll()) {
      strollTimer = setTimeout(next, 2500);
      return;
    }
    strollTimer = null;
    const room = headerRoom();
    if (canStroll() && room >= STROLL_MIN_ROOM) {
      const action = strollIndex++ % 4;
      if (action === 0 || action === 2) stroll(room);
      else if (action === 1) pounce(room);
      else wave(2);
    }
    scheduleStroll();
  }, wait);
}

// -----------------------------------------------------------------------------
// Lo que antes hacían los ojos (eyes.js lo llama)
// -----------------------------------------------------------------------------

/** Parpadeo (los ojos abiertos o cansados se cierran un instante). */
export function blinkClawd(times = 1) {
  const eyes = state.settings.mascot === 'kitten' ? clawdEl.querySelectorAll('.kitten-eye-open, .kitten-eye-tired') : blinkable;
  eyes.forEach((group) => {
    animateClawd(group, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0.1)' }, { transform: 'scaleY(1)' }], {
      duration: 180,
      iterations: times,
      easing: 'steps(3, jump-none)',
    });
  });
}

/** Al despertar la isla (o volver al PC), abre los ojos y da un saltito. */
export function wakeClawd() {
  const eyes = state.settings.mascot === 'kitten' ? clawdEl.querySelectorAll('.kitten-eye-open, .kitten-eye-tired') : blinkable;
  eyes.forEach((group) => {
    animateClawd(group, [{ transform: 'scaleY(0.1)' }, { transform: 'scaleY(0.1)', offset: 0.4 }, { transform: 'scaleY(1)' }], {
      duration: 520,
      easing: SPRING_POP,
    });
  });
  animateClawd(allEl, [{ transform: 'translateY(0)' }, { transform: 'translateY(-2px)' }, { transform: 'translateY(0)' }], {
    duration: 360,
    easing: 'steps(3, jump-none)',
  });
}

/** Rubor rosado estilo Coucou durante unos instantes. */
function blushFor(ms = ACK_MS) {
  clearTimeout(blushTimer);
  blushTimer = null;
  if (!isVisible()) return;
  clawdEl.classList.add('is-blushing');
  if (isMotionReduced()) {
    clawdEl.classList.remove('is-blushing');
    return;
  }
  blushTimer = setTimeout(() => {
    blushTimer = null;
    clawdEl.classList.remove('is-blushing');
  }, ms);
}

/** Aplastamiento y rebote elástico estilo Coucou (funciona en Clawd y Gatito). */
function squash() {
  animateClawd(
    allEl,
    [
      { transform: 'translateY(0) scale(1, 1)' },
      { transform: 'translateY(0.8px) scale(1.16, 0.80)', offset: 0.24 },
      { transform: 'translateY(-1px) scale(0.94, 1.10)', offset: 0.62 },
      { transform: 'translateY(0) scale(1, 1)' },
    ],
    { duration: 360, easing: COUCOU_SPRING }
  );
}

/** Saltito ansioso de aprobación cuando la IA o Focus esperan confirmación. */
function approvalBounce() {
  animateClawd(
    allEl,
    [
      { transform: 'translateY(0) scale(1, 1)' },
      { transform: 'translateY(-2.5px) scale(0.95, 1.08)', offset: 0.35 },
      { transform: 'translateY(0.5px) scale(1.08, 0.90)', offset: 0.72 },
      { transform: 'translateY(0) scale(1, 1)' },
    ],
    { duration: 380, easing: COUCOU_SPRING }
  );
}

/** Emoción cariñosa estilo Coucou: rubor, squash y corazones flotantes. */
function loveEmote({ bounce = true } = {}) {
  if (bounce) squash();
  const hearts = clawdEl.querySelector?.('.clawd-hearts');
  const effect = hearts && animateClawd(
    hearts,
    [
      { opacity: 0, transform: 'translateY(1px) scale(0.7)' },
      { opacity: 1, transform: 'translateY(-2px) scale(1.06)', offset: 0.32 },
      { opacity: 1, transform: 'translateY(-4px) scale(1)', offset: 0.72 },
      { opacity: 0, transform: 'translateY(-6px) scale(0.85)' },
    ],
    { duration: 920, easing: 'ease-out' }
  );
  if (!effect) {
    clawdEl.classList.remove('is-loving');
    return;
  }
  clawdEl.classList.add('is-loving');
  const stop = () => clawdEl.classList.remove('is-loving');
  effect.finished.then(stop, stop);
}

/** Pose orgullosa estilo Coucou: inclinación juguetona + rubor + destellos. */
function proudEmote() {
  blushFor(WAKE_HAPPY_MS);
  animateClawd(
    allEl,
    [
      { transform: 'translateY(0) rotate(0deg) scale(1, 1)' },
      { transform: 'translateY(-1.5px) rotate(-9deg) scale(1.06, 0.96)', offset: 0.35 },
      { transform: 'translateY(-0.5px) rotate(4deg) scale(0.98, 1.04)', offset: 0.72 },
      { transform: 'translateY(0) rotate(0deg) scale(1, 1)' },
    ],
    { duration: 620, easing: COUCOU_SPRING }
  );
  sparkle();
}

/** Saludo completo de entrada estilo Coucou (funciona en Clawd y Gatito). */
export function greetClawd({ duration = 3100, startup = false } = {}) {
  if (!isClawdOn() || !isVisible() || isMotionReduced()) return;
  cancelGestures();
  startupGreeting = startup;
  setMood('happy', duration);
  updateClawd();
  const scale = getMotionScale();
  animateClawd(
    allEl,
    [
      { transform: 'translateY(7px) scale(.58, .52)', opacity: .28, easing: 'ease-out' },
      { transform: 'translateY(-5px) scale(.96, 1.10)', opacity: 1, offset: .43 },
      { transform: 'translateY(1.2px) scale(1.10, .89)', opacity: 1, offset: .70 },
      { transform: 'translateY(-.65px) scale(.98, 1.04)', opacity: 1, offset: .87 },
      { transform: 'translateY(0) scale(1, 1)', opacity: 1 },
    ],
    { duration: 720, easing: 'ease-in-out' }
  );
  blushFor(Math.min(duration, 2800));
  sparkle();
  greetTimers.push(
    setTimeout(() => {
      if (!isVisible() || isMotionReduced()) return;
      wave(3, { greeting: true });
      loveEmote({ bounce: false });
    }, Math.round((startup ? 530 : 340) * scale)),
    setTimeout(() => {
      if (!isVisible() || isMotionReduced()) return;
      blinkClawd(2);
      proudEmote();
    }, Math.round((startup ? 2380 : 1850) * scale))
  );
}

/** Al abrir el panel viene contigo y saluda desde su rincón. */
export function popClawd() {
  if (!isClawdOn()) return;
  syncMount();
  setMood('happy', WAKE_HAPPY_MS);
  updateClawd();
  animateClawd(
    allEl,
    [
      { transform: 'translateY(3.5px) scale(.86, .81)', opacity: .48 },
      { transform: 'translateY(-2.7px) scale(.96, 1.09)', opacity: 1, offset: .47 },
      { transform: 'translateY(.35px) scale(1.065, .94)', opacity: 1, offset: .76 },
      { transform: 'translateY(0) scale(1, 1)', opacity: 1 },
    ],
    { duration: 465, easing: 'ease-out' }
  );
  blushFor(WAKE_HAPPY_MS);
  wave(2);
  loveEmote({ bounce: false });
}

function stretch() {
  animateClawd(allEl, [
    { transform: 'scale(1,1)' }, { transform: 'translateY(-1px) scale(.92,1.12)', offset: .35 },
    { transform: 'translateY(-1px) scale(.92,1.12)', offset: .65 }, { transform: 'scale(1,1)' },
  ], { duration: 1200, easing: 'ease-in-out' });
  clawdEl.querySelectorAll('.clawd-arm').forEach((arm, index) => animateClawd(arm, [
    { transform: 'translateY(0)' }, { transform: `translateY(-3px) rotate(${index ? 20 : -20}deg)`, offset: .4 },
    { transform: `translateY(-3px) rotate(${index ? 20 : -20}deg)`, offset: .65 }, { transform: 'translateY(0)' },
  ], { duration: 1200, easing: 'ease-in-out' }));
}

/** Se da la vuelta sobre sí mismo (a saltos, como un sprite). */
function spin() {
  animateClawd(allEl, [
    { transform: 'scaleX(1)' }, { transform: 'scaleX(.15)' }, { transform: 'scaleX(-1)' },
    { transform: 'scaleX(-1)', offset: .6 }, { transform: 'scaleX(.15)' }, { transform: 'scaleX(1)' },
  ], { duration: 760, easing: 'steps(2, end)' });
}

/** Se esconde bajo el borde y asoma despacio. */
function peek() {
  animateClawd(allEl, [
    { transform: 'translateY(0)' }, { transform: 'translateY(9px)', offset: .18 },
    { transform: 'translateY(9px)', offset: .5 }, { transform: 'translateY(4px)', offset: .62 },
    { transform: 'translateY(4px)', offset: .82 }, { transform: 'translateY(-1px)', offset: .92 }, { transform: 'translateY(0)' },
  ], { duration: 1500, easing: 'ease-out' });
}

/** Asiente (sí, sí). */
function nod(times = 1) {
  animateClawd(allEl, [{ transform: 'translateY(0)' }, { transform: 'translateY(1px) scale(1.04, .92)' }, { transform: 'translateY(0)' }], {
    duration: 240, iterations: times, easing: 'steps(2, end)',
  });
}

/** Un meneo contento a los lados. */
function shimmy() {
  animateClawd(allEl, [
    { transform: 'rotate(0deg)' }, { transform: 'translateX(-1px) rotate(-8deg)' }, { transform: 'translateX(1px) rotate(8deg)' },
    { transform: 'translateX(-1px) rotate(-6deg)' }, { transform: 'translateX(1px) rotate(6deg)' }, { transform: 'rotate(0deg)' },
  ], { duration: 620, easing: 'ease-in-out' });
}

/** Voltereta: salta y da una vuelta entera. */
function flip() {
  animateClawd(allEl, [
    { transform: 'translateY(0) rotate(0deg) scale(1.12, .88)' }, { transform: 'translateY(-5px) rotate(120deg) scale(1)', offset: .4 },
    { transform: 'translateY(-5px) rotate(260deg) scale(1)', offset: .65 }, { transform: 'translateY(0) rotate(360deg) scale(1.1, .9)', offset: .88 },
    { transform: 'translateY(0) rotate(360deg) scale(1)' },
  ], { duration: 720, easing: 'ease-out' });
}

/** Unos destellos alrededor (los mismos píxeles de la celebración). */
function sparkle() {
  const stars = clawdEl.querySelector('.clawd-sparkles');
  const effect = stars && animateClawd(stars, [{ opacity: 0 }, { opacity: 1 }, { opacity: .2 }, { opacity: 1 }, { opacity: 0 }], { duration: 1100, easing: 'steps(4, end)' });
  if (!effect) return;
  clawdEl.classList.add('is-sparkling');
  const stop = () => clawdEl.classList.remove('is-sparkling');
  effect.finished.then(stop, stop);
}

const REACTIONS = {
  home: () => wave(1),
  music: shimmy,
  ai: () => nod(2),
  focus: () => approvalBounce(),
  agenda: () => { squash(); nod(1); },
  clipboard: peek,
  note: () => nod(1),
  hover: () => { setMood('happy', ACK_MS); updateClawd(); loveEmote(); },
  focusStart: () => { setMood('happy', ACK_MS); updateClawd(); approvalBounce(); },
  taskDone: () => { setMood('happy', DONE_MS); updateClawd(); squash(); sparkle(); blushFor(DONE_MS); },
};
let lastReaction = 0;

/** Un gesto corto por algo que pasa en el panel (cambias de página, acercas el ratón). Solo si está tranquilo. */
export function reactClawd(kind) {
  if (SECTION_LABELS[kind] && section !== kind) {
    section = kind;
    sectionOffset = 0;
    taps = [];
    modeSince = Date.now();
    cancelGestures();
    updateClawd();
    animateClawd(clawdEl, [{ opacity: .5, translate: '0 2px' }, { opacity: 1, translate: '0 0' }], { duration: 240, easing: 'ease-out' });
    return;
  }
  const now = Date.now();
  const allowMode = ['idle', 'browsing'].includes(clawdEl.dataset.mode) || ((kind === 'taskDone' || kind === 'focusStart') && clawdEl.dataset.mode === 'focused');
  const cooldown = kind === 'taskDone' ? 350 : 700;
  if (!REACTIONS[kind] || !isVisible() || !allowMode || gestures.size || now - lastReaction < cooldown) return;
  lastReaction = now;
  REACTIONS[kind]();
}

// Michi con personalidad (Premium, main/plus/mood.js): un gesto por lo que haces.
// La app de delante solo cuando está tranquilo; un commit, siempre que esté despierto.
const PERSONALITY = {
  code: () => nod(2),
  study: () => { nod(1); blushFor(ACK_MS); },
  game: shimmy,
  browse: peek,
  design: () => { squash(); sparkle(); },
  chat: () => wave(1),
  commit: () => { setMood('happy', DONE_MS); updateClawd(); flip(); sparkle(); },
  late: () => { blinkClawd(2); nod(1); },
};

export function personalityClawd(kind) {
  const react = PERSONALITY[kind];
  if (!react || !clawdEl || !isVisible() || state.clawdSleeping || gestures.size) return false;
  const calm = ['idle', 'browsing'].includes(clawdEl.dataset.mode);
  if (!calm && kind !== 'commit') return false;
  const now = Date.now();
  if (now - lastReaction < 700) return false;
  lastReaction = now;
  react();
  return true;
}

export function cycleGamingScene() {
  if (clawdEl.dataset.mode !== 'gaming') return;
  gamingSceneOffset = (gamingSceneOffset + 1) % GAMING_SCENES.length;
  refreshGamingScene(Date.now());
}

function interact() {
  if (!isVisible()) return;
  const now = Date.now();
  taps = taps.filter(time => now - time < TAP_WINDOW_MS);
  taps.push(now);
  cancelGestures();
  if (taps.length >= DIZZY_TAPS) {
    taps = [];
    setMood('dizzy', DIZZY_MS);
    wobble();
  } else if (clawdEl.dataset.mode === 'browsing') {
    sectionOffset++;
    setMood('happy', ACK_MS);
    squash();
    wave(1);
  } else if (clawdEl.dataset.mode === 'gaming') {
    cycleGamingScene();
  } else if (clawdEl.dataset.mode === 'focused') {
    nextFocusScene();
    setMood('happy', ACK_MS);
    squash();
    wave(1);
  } else if (clawdEl.dataset.mode === 'working') {
    setMood('happy', ACK_MS);
    wave(1);
  } else if (clawdEl.dataset.mode === 'resting') {
    nextRestScene();
    setMood('happy', ACK_MS);
    squash();
  } else if (clawdEl.dataset.mode === 'dancing') {
    if (clawdEl.dataset.musicScene) advanceMusicScene();
    else if (now < previewDanceUntil) previewDance = String(Number(previewDance) % DANCE_NAMES.length + 1);
    else danceOffset = (danceOffset + 1) % DANCE_NAMES.length;
    setMood('happy', WAKE_HAPPY_MS);
    if (!clawdEl.dataset.musicScene) jump();
  } else {
    const action = interaction++ % 9;
    setMood('happy', action === 1 || action === 3 ? 6000 : WAKE_HAPPY_MS);
    if (action === 0) wave();
    else if (action === 2) stretch();
    else if (action === 4) { flip(); sparkle(); }
    else if (action === 5) shimmy();
    else if (action === 6) spin();
    else if (action === 7) loveEmote();
    else if (action === 8) proudEmote();
    else {
      previewDance = action === 1 ? '5' : '6';
      previewDanceUntil = now + 6000;
    }
  }
  updateClawd();
}

/** Mira a un lado y al otro (un píxel). */
export function glanceClawd(side) {
  const eyes = state.settings.mascot === 'kitten' ? clawdEl.querySelectorAll('.kitten-eyes') : eyeGroups;
  eyes.forEach((group) => {
    animateClawd(
      group,
      [
        { transform: 'translateX(0)' },
        { transform: `translateX(${side}px)`, offset: 0.2 },
        { transform: `translateX(${side}px)`, offset: 0.45 },
        { transform: `translateX(${-side}px)`, offset: 0.6 },
        { transform: `translateX(${-side}px)`, offset: 0.85 },
        { transform: 'translateX(0)' },
      ],
      { duration: 2200, easing: 'steps(1, end)' }
    );
  });
}

// -----------------------------------------------------------------------------
// Despedida al final del día ("clawdByeTime", p. ej. "18:00")
// -----------------------------------------------------------------------------

/** Cuánto falta hasta la próxima vez que el reloj marque esa hora. */
function msUntil(time, now = new Date()) {
  const [hours, minutes] = time.split(':').map(Number);
  const next = new Date(now);
  next.setHours(hours, minutes, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next - now;
}

/** Programa la despedida (un único temporizador hasta esa hora). */
export function scheduleBye() {
  clearTimeout(byeTimer);
  byeTimer = null;
  const time = state.settings.clawdByeTime;
  if (!isClawdOn() || !time) return;
  byeTimer = setTimeout(() => {
    if (isClawdOn() && !state.clawdSleeping) sayBye();
    scheduleBye(); // y mañana otra vez
  }, msUntil(time));
}

/** ¡Hasta mañana! La isla se queda a la vista unos segundos y Clawd saluda. */
function sayBye() {
  keepAwakeFor(BYE_MS);
  setMood('happy', BYE_MS);
  updateClawd();
  wave();
}

// -----------------------------------------------------------------------------
// Arranque
// -----------------------------------------------------------------------------

/** main.js nos cuenta si llevas un rato sin tocar el PC (o está bloqueado). */
export function setClawdSleeping(sleeping) {
  state.clawdSleeping = sleeping === true;
  updateClawd();
}

/**
 * @param {{ keepAwakeFor?: (ms: number) => void, onChatBusyChange?: (listener: Function) => void }} options
 *   keepAwakeFor: que la isla se quede como píldora un rato (para la despedida)
 */
export function initClawd(options = {}) {
  if (typeof options.keepAwakeFor === 'function') keepAwakeFor = options.keepAwakeFor;

  // El botón admite ratón, Enter y Espacio; el sprite cerrado deja abrir la isla.
  panelButton?.addEventListener('click', (event) => {
    event.stopPropagation();
    interact();
  });
  panelButton?.addEventListener?.('dblclick', (event) => {
    event.stopPropagation();
    greetClawd({ duration: 2200 });
  });
  homeButton?.addEventListener('click', (event) => {
    event.stopPropagation();
    interact();
  });
  homeButton?.addEventListener?.('dblclick', (event) => {
    event.stopPropagation();
    greetClawd({ duration: 2200 });
  });

  window.notch.clawd.onSleepChange(setClawdSleeping);
  window.notch.plus?.onMood?.((reaction) => { personalityClawd(reaction?.kind); });
  document.addEventListener('visibilitychange', updateClawd);
  window.notch.onFullscreenChange?.(hidden => { fullscreenHidden = hidden; updateClawd(); });
  window.notch.onPausedChange?.(paused => { appPaused = paused; updateClawd(); });
  options.onChatBusyChange?.(updateClawd);
  new MutationObserver(updateClawd).observe(root, { attributes: true, attributeFilter: ['data-reduce-motion'] });
  scheduleBye();
  updateClawd();
}
