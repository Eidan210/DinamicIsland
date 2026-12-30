// =============================================================================
//  renderer/modules/ai.js — Claude Code y Antigravity en la isla y en la página IA
// -----------------------------------------------------------------------------
//  main/ai-sessions.js nos manda el estado cada vez que pasa algo:
//    • sessions: cada sesión con su proyecto, qué hace, sus pasos y resultados.
//    • pending: lo que espera tu respuesta (permisos, preguntas y planes).
//  Aquí lo dibujamos:
//    • Isla: la actividad "Claude · Editando … 2:13" (y "Hecho" unos segundos
//      al terminar), su burbuja y la tarjeta de decisión, que salta por encima
//      de todo (con el panel abierto sale como tarjeta encima del contenido).
//    • Página IA (modo Sesiones): una tarjeta por sesión con su cronómetro y
//      los pasos Leer → Editar → Probar → Hecho; sin sesiones, cómo conectar.
//    • El widget de Home está en renderer/widgets/ai.js (se entera con onAiChange).
//  El cronómetro avanza una vez por segundo, solo mientras se ve.
// =============================================================================

import { $, animate, cssEasing, setText, formatTime, plural, trackScrollEdges, getMotionScale, shortModel } from './utils.js';
import { state } from './state.js';
import { getActivities, onShapeChange, updateShape } from './island.js';
import { makeBeatSpinner } from './beat.js';
import { onPanelChange } from './panel.js';
import { getCurrentTab, onTabChange, setTabBadge, syncTallState } from './tabs.js';
import { focusChatInput, syncChatVisibility } from './chat.js';
import { testLight, stopLightByName } from './light.js';
import { syncClawdMount } from './clawd.js';
import { createClaudeLink } from '../claude-link.js';

const DONE_MS = 6000; // al terminar, la isla enseña "Hecho" estos milisegundos
const MODES = ['sessions', 'chat'];
export const SESSION_GROUP = { working: 'working', waiting: 'waiting', done: 'finished', error: 'finished' };
export const SOURCE = {
  claude: { name: 'Claude', icon: '#i-claude' },
  agy: { name: 'Antigravity', icon: '#i-antigravity' },
};
// Qué quiere hacer, para el título del permiso ("Claude quiere ejecutar")
const ACTIONS = {
  Bash: 'ejecutar',
  PowerShell: 'ejecutar',
  Edit: 'editar',
  MultiEdit: 'editar',
  NotebookEdit: 'editar',
  Write: 'crear o reescribir',
  Read: 'leer',
  WebFetch: 'abrir una web',
  WebSearch: 'buscar en internet',
};
export const STEPS = [
  ['read', 'Leer'],
  ['edit', 'Editar'],
  ['test', 'Probar'],
  ['done', 'Hecho'],
];
const STEP_ICONS = { read: '#i-doc', edit: '#i-compose', test: '#i-terminal', done: '#i-check-mark' };
const EVENT_ICONS = {
  read: '#i-doc',
  edit: '#i-compose',
  cmd: '#i-terminal',
  test: '#i-terminal',
  agent: '#i-claude',
  question: '#i-warning',
  plan: '#i-doc',
  done: '#i-check-mark',
  error: '#i-warning',
  tool: '#i-doc',
};
const SESSION_STATUS = { working: 'En curso', waiting: 'Tu respuesta', done: 'Completado', idle: 'Disponible', error: 'Revisar error' };

const aiEl = $('ai');
const modeIndicator = $('ai-mode-indicator');
const modeButtons = [...document.querySelectorAll('#ai-modes .segment')];
const activityEl = $('activity');
const activityUse = $('activity-ai-use');
const activityLabel = $('activity-ai-label');
const activityTime = $('activity-ai-time');
const bubbleAi = $('bubble-ai');
const bubbleUse = $('bubble-ai-use');
const decisionEl = $('decision');
const decisionIcon = $('decision-icon');
const decisionTitle = $('decision-title');
const decisionProject = $('decision-project');
const decisionCount = $('decision-count');
const decisionBody = $('decision-body');
const decisionActions = $('decision-actions');
const sessionsEl = $('ai-sessions');
const sessionFilters = $('session-filters');
const sessionFilterButtons = [...sessionFilters.querySelectorAll('button')];
const sessionFilterEmpty = $('session-filter-empty');
let sessionFilter = 'all';
const setupEl = $('ai-setup');
const setupStatus = $('ai-setup-status');
const serverEl = $('ai-server');
const countEl = $('ai-count');

let mode = 'auto'; // 'auto' | 'sessions' | 'chat' (auto: Sesiones si hay alguna, si no Chat)
let tickTimer = null;
let shownDecisionId = ''; // la decisión que enseña la tarjeta
// Lo que vas eligiendo en una pregunta: { id, index, selected: { pregunta: 'x' | ['x', 'y'] },
// other: { pregunta: 'texto' }, otherOpen: { pregunta: true } }
let questionState = null;
let deciding = false; // mientras main aplica tu respuesta, los botones se desactivan
let updateSessionEdges = () => {};
const sessionCards = new Map(); // id de sesión → nodos reutilizables de su tarjeta
const sessionUiState = new Map(); // id de sesión → { tab: 'auto'|'diff'|'activity', selectedFile }
const changeListeners = [];
const pageAnimations = new Set();
let fullscreenHidden = false;
let appPaused = false;

/** Efectos finitos: al ocultarse la página se cancelan todos sus movimientos. */
function animatePage(element, keyframes, options = {}) {
  if (!isPageVisible() || document.hidden || fullscreenHidden || appPaused) return;
  const scale = getMotionScale();
  if (!scale) return;
  const effect = animate(element, keyframes, {
    easing: cssEasing('--spring-smooth'), ...options,
    duration: (options.duration || 300) * scale,
    delay: (options.delay || 0) * scale,
  });
  if (!effect) return;
  pageAnimations.add(effect);
  effect.onfinish = effect.oncancel = () => pageAnimations.delete(effect);
}

function syncPagePresentation() {
  const visible = isPageVisible() && !document.hidden && !fullscreenHidden && !appPaused;
  const entering = visible && aiEl.dataset.visible !== 'true';
  aiEl.dataset.visible = String(visible);
  if (!visible || !getMotionScale()) {
    for (const effect of [...pageAnimations]) effect.cancel();
    return;
  }
  if (!entering) return;
  const content = aiEl.dataset.mode === 'sessions'
    ? (setupEl.hidden ? [...sessionsEl.querySelectorAll('.session:not([hidden])')].slice(0, 4) : [setupEl])
    : [...aiEl.querySelectorAll(emptyChat() ? '.composer, .composer-foot' : '.chat-log, .composer, .composer-foot')];
  [aiEl.querySelector('.ai-head'), ...content].forEach((element, index) => {
    animatePage(element, [
      { opacity: .42, translate: `0 ${index < 2 ? 12 : 8}px`, scale: .977 },
      { opacity: 1, translate: '0 0', scale: 1 },
    ], { duration: 330, delay: index * 34, fill: 'backwards' });
  });
}

function emptyChat() { return state.chat.messages.length === 0; }

/** Avisa a `listener()` cada vez que cambia algo de la IA (lo usa el widget de Home). */
export function onAiChange(listener) {
  changeListeners.push(listener);
}

// -----------------------------------------------------------------------------
// Estado
// -----------------------------------------------------------------------------

/** main.js nos manda el estado (al arrancar y cada vez que cambia). */
export function setAiState(next) {
  if (!next || typeof next !== 'object') return;
  const previous = new Map(state.ai.sessions.map((session) => [session.id, session.status]));
  state.ai = {
    server: next.server || { listening: false, port: 0, error: '' },
    lastEventAt: Number(next.lastEventAt) || 0,
    sessions: Array.isArray(next.sessions) ? next.sessions : [],
    pending: Array.isArray(next.pending) ? next.pending : [],
  };
  // Una sesión acaba de terminar: la isla enseña "Hecho" unos segundos.
  let finishedOk = false;
  for (const session of state.ai.sessions) {
    const before = previous.get(session.id);
    if (before && before !== session.status && (session.status === 'done' || session.status === 'error')) {
      state.aiDoneUntil = Date.now() + DONE_MS;
      state.aiDoneId = session.id;
      if (session.status === 'done') finishedOk = true;
    }
  }
  // Luz de agente (F2): borde mientras trabaja; al terminar, verde agua y se apaga.
  const wasWorking = [...previous.values()].includes('working');
  const isWorking = state.ai.sessions.some((session) => session.status === 'working');
  // Sin decisiones pendientes, la luz de "pide permiso" ya no tiene sentido (antes nunca se apagaba).
  // Va ANTES que la de agente: mientras el permiso está encendido (prioridad crítica) la de agente se ignora.
  if (state.ai.pending.length === 0) stopLightByName('permission');
  // testLight('agentWorking') es idempotente: si ya está encendida no reinicia la animación.
  if (isWorking) testLight('agentWorking');
  else if (wasWorking) {
    stopLightByName('agentWorking');
    if (finishedOk) testLight('agentDone');
  }
  renderAll();
  setTabBadge('ai', state.ai.pending.length, 'warning');
  updateShape();
}

/** La sesión que enseña la isla: la que trabaja (la más reciente) o la que acaba de terminar. */
function getIslandSession() {
  const { sessions } = state.ai;
  const live = sessions.find((session) => session.status === 'working' || session.status === 'waiting');
  if (live) return live;
  if (Date.now() < state.aiDoneUntil) return sessions.find((session) => session.id === state.aiDoneId) || null;
  return null;
}

/** Cuánto lleva (o cuánto duró) el turno, en "2:13". */
export function elapsedText(session, now = Date.now()) {
  if (!session?.startedAt) return '';
  const end = session.endedAt && session.status !== 'working' && session.status !== 'waiting' ? session.endedAt : now;
  return formatTime((end - session.startedAt) / 1000);
}

/** Qué hace, en una palabra: "Editando", "Esperando", "Hecho"... */
export function verbOf(session) {
  if (session.status === 'waiting') return 'Esperando';
  if (session.status === 'done') return 'Hecho';
  if (session.status === 'error') return 'Error';
  if (session.status === 'idle') return 'En espera';
  return session.tool?.verb || 'Pensando';
}

/** Nombre corto y legible del modelo ("claude-opus-4-6[1m]" → "Opus 4.6"). */
export function shortModelName(rawModel, sourceKey) {
  const raw = String(rawModel || '').trim();
  if (!raw) return sourceKey === 'agy' ? 'Antigravity' : '';
  const clean = raw.replace(/\[.*?\]/g, '').replace(/-\d{8}$/, '');
  const claudeMatch = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/i.exec(clean);
  if (claudeMatch) {
    const family = claudeMatch[1].charAt(0).toUpperCase() + claudeMatch[1].slice(1).toLowerCase();
    const ver = claudeMatch[3] ? `${claudeMatch[2]}.${claudeMatch[3]}` : claudeMatch[2];
    return `${family} ${ver}`;
  }
  const label = shortModel(clean);
  return label.length > 22 ? `${label.slice(0, 20)}…` : label;
}

function isPageVisible() {
  return state.isExpanded && getCurrentTab() === 'ai';
}

/** Coloca la pastilla deslizante bajo "Sesiones" o "Chat". */
function moveModeIndicator(withAnimation) {
  const active = modeButtons.find((item) => item.dataset.mode === aiEl.dataset.mode);
  if (!active || !modeIndicator) return;
  modeIndicator.classList.toggle('no-animation', !withAnimation);
  modeIndicator.style.setProperty('--indicator-x', `${active.offsetLeft}px`);
  modeIndicator.style.setProperty('--indicator-width', `${active.offsetWidth}px`);
}

// -----------------------------------------------------------------------------
// Dibujar
// -----------------------------------------------------------------------------

function renderAll() {
  renderIsland();
  renderDecision();
  renderPage();
  changeListeners.forEach((listener) => listener());
  scheduleTick();
}

/** La actividad de la isla y su burbuja. */
function renderIsland() {
  const session = getIslandSession();
  const sourceKey = session?.source || 'claude';
  const source = SOURCE[sourceKey] || SOURCE.claude;
  activityEl.dataset.ai = session?.status || '';
  activityEl.dataset.source = sourceKey;
  activityUse.setAttribute('href', source.icon);
  bubbleUse.setAttribute('href', source.icon);
  bubbleAi.dataset.source = sourceKey;
  bubbleAi.dataset.status = session?.status || '';
  if (activityLabel) activityLabel.dataset.shimmer = String(session?.status === 'working');
  if (!session) return;
  setText(activityLabel, verbOf(session));
  setText(activityTime, elapsedText(session));
  activityEl.title = `${source.name} · ${session.project}`;
}

/** La página IA: modo (Sesiones o Chat), las tarjetas y el estado del servidor. */
function renderPage({ animateMode = false } = {}) {
  const { sessions, server, lastEventAt } = state.ai;
  const effective = mode === 'auto' ? (sessions.length || state.ai.pending.length ? 'sessions' : 'chat') : mode;
  const previousMode = aiEl.dataset.mode;
  const modeChanged = previousMode !== effective;

  if (modeChanged) {
    for (const effect of [...pageAnimations]) effect.cancel();
    aiEl.dataset.mode = effective;
    syncTallState();
  }
  modeButtons.forEach((item) => {
    const active = item.dataset.mode === effective;
    item.classList.toggle('is-active', active);
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
  });
  aiEl.querySelectorAll('[data-ai-pane]').forEach((pane) => {
    const inactive = pane.dataset.aiPane !== effective;
    pane.inert = inactive;
    pane.setAttribute('aria-hidden', String(inactive));
  });

  const live = sessions.filter((session) => session.status === 'working' || session.status === 'waiting').length;
  const countWasHidden = countEl.hidden;
  countEl.hidden = !live;
  setText(countEl, live ? String(live) : '');

  if (modeChanged || countWasHidden !== countEl.hidden) {
    moveModeIndicator(animateMode && isPageVisible());
  }

  if (modeChanged && animateMode && isPageVisible()) {
    const direction = MODES.indexOf(effective) > MODES.indexOf(previousMode) ? 1 : -1;
    const pane = aiEl.querySelector(`[data-ai-pane="${effective}"]`);
    animatePage(
      pane,
      [
        { opacity: .36, translate: `${13 * direction}px 3px`, scale: .988 },
        { opacity: 1, translate: '0 0', scale: 1 },
      ],
      { duration: 285 }
    );
  }

  serverEl.dataset.state = server.listening ? (lastEventAt ? 'connected' : 'listening') : server.error ? 'error' : 'off';
  setText(
    serverEl,
    server.listening
      ? lastEventAt
        ? 'Conectado'
        : `Puerto ${server.port}`
      : server.error === 'busy'
        ? `Puerto ${server.port} ocupado`
        : 'Apagado'
  );
  const endpoint = server.port ? `127.0.0.1:${server.port}` : '127.0.0.1';
  serverEl.title = server.listening
    ? lastEventAt
      ? `Conectado en http://${endpoint}`
      : `Escuchando en http://${endpoint} · Esperando eventos`
    : server.error === 'busy'
      ? `Puerto ${server.port} ocupado en ${endpoint}`
      : 'Servidor local de IA apagado';

  setupEl.hidden = sessions.length > 0;
  renderSessionFilter(sessions);
  if (sessions.length) renderSessions(sessions);
  else clearSessionCards();
  syncPagePresentation();
  syncChatVisibility();
}

function getSessionUi(id) {
  let ui = sessionUiState.get(id);
  if (!ui) {
    ui = { tab: 'auto', selectedFile: '' };
    sessionUiState.set(id, ui);
  }
  return ui;
}

function eventTimeLabel(at) {
  if (!at) return '';
  try {
    return new Date(at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

function releaseCardMascot(card) {
  const clawd = $('clawd');
  if (card && clawd && card.contains(clawd)) {
    const stage = card.querySelector('.session-clawd-stage');
    if (stage) stage.id = '';
    syncClawdMount();
  }
}

function clearSessionCards() {
  if (!sessionCards.size) return;
  for (const entry of sessionCards.values()) releaseCardMascot(entry.card);
  sessionCards.clear();
  sessionUiState.clear();
  sessionsEl.replaceChildren();
  updateSessionEdges();
  syncClawdMount();
}

/** Crea los elementos fijos de una tarjeta de sesión la primera vez que aparece. */
function createSessionCard(id) {
  const card = document.createElement('article');
  card.className = 'session';
  card.dataset.id = id;
  card.tabIndex = 0;
  const aura = document.createElement('div');
  aura.className = 'session-aura';
  aura.setAttribute('aria-hidden', 'true');

  const head = document.createElement('header');
  head.className = 'session-head';
  const badge = document.createElement('span');
  badge.className = 'session-badge';
  const svgIcon = icon('#i-claude', 'session-icon');
  const iconUse = svgIcon.firstChild;
  badge.append(svgIcon);

  const projectEl = span('session-project', '');
  const providerEl = span('session-provider', '');
  const modelEl = span('session-model', '');
  const identity = document.createElement('div');
  identity.className = 'session-identity';
  const modelRow = document.createElement('div');
  modelRow.className = 'session-model-row';
  modelRow.append(providerEl, modelEl);
  identity.append(projectEl, modelRow);
  const statusEl = span('session-status', '');
  const timeEl = span('session-time', '');
  timeEl.dataset.id = id;
  const meta = document.createElement('div');
  meta.className = 'session-meta';
  meta.append(statusEl, timeEl);
  head.append(badge, identity, meta);

  const rail = document.createElement('div');
  rail.className = 'session-rail';
  const mascotStage = document.createElement('div');
  mascotStage.className = 'session-clawd-stage';
  mascotStage.setAttribute('aria-hidden', 'true');
  mascotStage.hidden = true;

  const stage = document.createElement('div');
  stage.className = 'session-stage';
  const stageBar = document.createElement('div');
  stageBar.className = 'session-stage-bar';
  const stageExt = span('session-stage-ext', 'AI');
  const stageFile = span('session-stage-file', '');
  const stageStats = span('session-stage-stats', '');

  const stageTabs = document.createElement('div');
  stageTabs.className = 'session-stage-tabs';
  stageTabs.setAttribute('role', 'tablist');
  const tabDiffBtn = document.createElement('button');
  tabDiffBtn.type = 'button';
  tabDiffBtn.className = 'session-stage-tab';
  tabDiffBtn.setAttribute('role', 'tab');
  tabDiffBtn.textContent = 'Cambios';
  tabDiffBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    getSessionUi(id).tab = 'diff';
    renderSessions(state.ai.sessions);
  });
  const tabActBtn = document.createElement('button');
  tabActBtn.type = 'button';
  tabActBtn.className = 'session-stage-tab';
  tabActBtn.setAttribute('role', 'tab');
  tabActBtn.textContent = 'Actividad';
  tabActBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    getSessionUi(id).tab = 'activity';
    renderSessions(state.ai.sessions);
  });
  stageTabs.append(tabDiffBtn, tabActBtn);
  stageBar.append(stageExt, stageFile, stageStats, stageTabs);

  const fileTabs = document.createElement('div');
  fileTabs.className = 'session-file-tabs';
  fileTabs.hidden = true;

  const liveStrip = document.createElement('div');
  liveStrip.className = 'session-live-strip';
  const liveIcon = icon('#i-doc', 'session-live-icon');
  const liveUse = liveIcon.firstChild;
  const liveVerb = span('session-live-verb', '');
  const liveTarget = span('session-live-target', '');
  liveStrip.append(liveIcon, liveVerb, liveTarget);

  const stageCode = document.createElement('div');
  stageCode.className = 'session-stage-code';
  const diffList = document.createElement('div');
  diffList.className = 'session-diff-list';
  diffList.hidden = true;
  const timelineList = document.createElement('div');
  timelineList.className = 'session-timeline';
  timelineList.hidden = true;

  const taskEl = span('session-task', '');
  const workEl = document.createElement('div');
  workEl.className = 'session-work';
  const workIcon = icon('#i-doc', 'session-work-icon');
  const workUse = workIcon.firstChild;
  const nowEl = document.createElement('p');
  nowEl.className = 'session-now';
  nowEl.setAttribute('aria-live', 'polite');
  const verbEl = span('session-verb', '');
  const targetEl = span('session-target', '');
  nowEl.append(verbEl, targetEl);
  workEl.append(workIcon, nowEl);
  stageCode.append(diffList, timelineList, workEl);
  stage.append(stageBar, fileTabs, liveStrip, stageCode);

  const stepsEl = document.createElement('ol');
  stepsEl.className = 'session-steps';
  stepsEl.setAttribute('aria-label', 'Actividad de la sesión');
  const stepItems = STEPS.map(([key, label]) => {
    const item = document.createElement('li');
    item.dataset.step = key;
    const marker = span('session-step-marker', '');
    marker.append(icon(STEP_ICONS[key], 'session-step-icon'));
    item.append(marker, span('session-step-label', label));
    stepsEl.append(item);
    return item;
  });

  const footEl = document.createElement('footer');
  footEl.className = 'session-foot';

  rail.append(head, taskEl, mascotStage, stepsEl, footEl);
  card.append(aura, rail, stage);
  return {
    card, iconUse, projectEl, providerEl, modelEl, statusEl, timeEl,
    taskEl, mascotStage, workEl, workUse, verbEl, targetEl, stepItems, footEl,
    stageExt, stageFile, stageStats, stageTabs, tabDiffBtn, tabActBtn, fileTabs,
    liveStrip, liveUse, liveVerb, liveTarget, stageCode, diffList, timelineList,
  };
}

function renderSessionFilter(sessions) {
  const counts = { all: sessions.length, working: 0, waiting: 0, finished: 0 };
  for (const { status } of sessions) {
    const group = SESSION_GROUP[status];
    if (group) counts[group]++;
  }
  if (!sessions.length) sessionFilter = 'all';
  sessionFilters.hidden = sessions.length === 0;
  const visibleCount = counts[sessionFilter];
  sessionsEl.hidden = visibleCount === 0;
  sessionsEl.dataset.count = String(visibleCount);
  sessionFilterEmpty.hidden = !sessions.length || visibleCount > 0;
  for (const button of sessionFilterButtons) {
    const filter = button.dataset.sessionFilter;
    button.setAttribute('aria-pressed', String(filter === sessionFilter));
    setText(button.lastElementChild, String(counts[filter]));
  }
}

/** Actualiza las tarjetas conservando el diff y la posición de lectura. */
function renderSessions(sessions) {
  const seen = new Set();

  sessions.forEach((session, index) => {
    seen.add(session.id);
    let entry = sessionCards.get(session.id);
    const isNew = !entry;
    if (isNew) {
      entry = createSessionCard(session.id);
      sessionCards.set(session.id, entry);
    }

    const {
      card, iconUse, projectEl, providerEl, modelEl, statusEl, timeEl,
      taskEl, mascotStage, workEl, workUse, verbEl, targetEl, stepItems, footEl,
      stageExt, stageFile, stageStats, stageTabs, tabDiffBtn, tabActBtn, fileTabs,
      liveStrip, liveUse, liveVerb, liveTarget, stageCode, diffList, timelineList,
    } = entry;
    const source = SOURCE[session.source] || SOURCE.claude;
    const previousStatus = card.dataset.status;
    const previousVerb = verbEl.textContent;
    card.dataset.status = session.status;
    card.dataset.source = session.source;
    card.hidden = sessionFilter !== 'all' && sessionFilter !== SESSION_GROUP[session.status];
    const glyph = session.status === 'done' ? '#i-check-mark' : source.icon;
    if (iconUse.getAttribute('href') !== glyph) iconUse.setAttribute('href', glyph);
    card.setAttribute('aria-label', `${session.project || source.name}: ${verbOf(session)}`);

    const showCardMascot = !card.hidden && sessionsEl.dataset.count === '1';
    mascotStage.hidden = !showCardMascot;
    if (showCardMascot) mascotStage.id = 'ai-clawd-stage';
    else if (mascotStage.id === 'ai-clawd-stage') mascotStage.id = '';

    setText(projectEl, session.project || source.name);
    projectEl.title = session.cwd || session.project || source.name;
    setText(providerEl, source.name);
    setText(statusEl, SESSION_STATUS[session.status] || 'Disponible');
    const modelLabel = shortModelName(session.model, session.source);
    modelEl.hidden = !modelLabel;
    setText(modelEl, modelLabel);
    setText(timeEl, elapsedText(session));

    setText(taskEl, session.task || (session.status === 'idle' ? 'Sesión abierta, esperando tarea' : ''));
    taskEl.title = session.task || '';
    workEl.title = session.tool?.detail || session.summary || '';
    const workGlyph = session.status === 'done' ? '#i-check-mark'
      : ['waiting', 'error'].includes(session.status) ? '#i-warning'
      : STEP_ICONS[session.step] || source.icon;
    if (workUse.getAttribute('href') !== workGlyph) workUse.setAttribute('href', workGlyph);
    if (liveUse.getAttribute('href') !== workGlyph) liveUse.setAttribute('href', workGlyph);

    let liveVerbText = '';
    let liveTargetText = '';
    if (session.status === 'done') {
      liveVerbText = 'Hecho';
      liveTargetText = session.summary || 'Turno completado';
    } else if (session.status === 'error') {
      liveVerbText = 'Error';
      liveTargetText = session.error?.text || 'Revisa la terminal';
    } else if (session.status === 'waiting') {
      liveVerbText = 'Esperando';
      liveTargetText = session.tool?.target || 'tu respuesta';
    } else if (session.status === 'working') {
      liveVerbText = verbOf(session);
      liveTargetText = session.tool?.target || 'Preparando la siguiente acción…';
    } else {
      liveVerbText = 'Lista';
      liveTargetText = 'Esperando una nueva tarea';
    }
    setText(verbEl, liveVerbText);
    setText(targetEl, liveTargetText);
    setText(liveVerb, liveVerbText);
    setText(liveTarget, liveTargetText);
    liveStrip.title = session.tool?.detail || liveTargetText;

    const diffs = Array.isArray(session.diffs) && session.diffs.length
      ? session.diffs
      : session.diff
        ? [session.diff]
        : [];
    const events = Array.isArray(session.events) ? session.events : [];
    const hasDiff = diffs.length > 0;
    const hasEvents = events.length > 0;
    const ui = getSessionUi(session.id);

    let activeTab = ui.tab;
    if (activeTab === 'diff' && !hasDiff && hasEvents) activeTab = 'activity';
    else if (activeTab === 'activity' && !hasEvents && hasDiff) activeTab = 'diff';
    else if (activeTab === 'auto') activeTab = hasDiff ? 'diff' : hasEvents ? 'activity' : 'diff';

    stageTabs.hidden = !hasDiff && !hasEvents;
    tabDiffBtn.disabled = !hasDiff;
    tabActBtn.disabled = !hasEvents;
    tabDiffBtn.textContent = diffs.length > 1 ? `Cambios (${diffs.length})` : 'Cambios';
    tabActBtn.textContent = hasEvents ? `Actividad (${events.length})` : 'Actividad';
    tabDiffBtn.classList.toggle('is-active', activeTab === 'diff' && hasDiff);
    tabActBtn.classList.toggle('is-active', activeTab === 'activity' && hasEvents);
    tabDiffBtn.setAttribute('aria-selected', String(activeTab === 'diff' && hasDiff));
    tabActBtn.setAttribute('aria-selected', String(activeTab === 'activity' && hasEvents));

    const showDiff = activeTab === 'diff' && hasDiff;
    const showTimeline = activeTab === 'activity' && hasEvents;
    card.dataset.hasDiff = String(showDiff);
    card.dataset.stageTab = showTimeline ? 'activity' : showDiff ? 'diff' : 'idle';
    diffList.hidden = !showDiff;
    timelineList.hidden = !showTimeline;
    workEl.hidden = showDiff || showTimeline;

    if (showDiff) {
      const selectedDiff = diffs.find((item) => (item.path || item.file) === ui.selectedFile) || diffs[0];
      const activeFileKey = selectedDiff.path || selectedDiff.file || '';
      if (ui.selectedFile !== activeFileKey && ui.selectedFile && !diffs.some((item) => (item.path || item.file) === ui.selectedFile)) {
        ui.selectedFile = '';
      }
      fileTabs.hidden = diffs.length <= 1;
      if (diffs.length > 1) {
        const filesKey = JSON.stringify([activeFileKey, diffs.map((item) => [item.path || item.file, item.added, item.removed])]);
        if (fileTabs.dataset.filesKey !== filesKey) {
          fileTabs.dataset.filesKey = filesKey;
          const chips = diffs.map((item) => {
            const key = item.path || item.file || '';
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'session-file-tab';
            if (key === activeFileKey) chip.classList.add('is-active');
            chip.title = key;
            chip.textContent = item.file || key;
            chip.addEventListener('click', (event) => {
              event.stopPropagation();
              ui.selectedFile = key;
              ui.tab = 'diff';
              renderSessions(state.ai.sessions);
            });
            return chip;
          });
          fileTabs.replaceChildren(...chips);
        }
      } else {
        fileTabs.dataset.filesKey = '';
      }

      const diffLines = Array.isArray(selectedDiff.lines) ? selectedDiff.lines : [];
      setText(stageExt, selectedDiff.ext || 'CODE');
      setText(stageFile, selectedDiff.file || session.tool?.target || 'Cambios');
      stageFile.title = selectedDiff.path || '';
      const statsParts = [];
      if (Number(selectedDiff.added) > 0) statsParts.push(span('is-add', `+${selectedDiff.added}`));
      if (Number(selectedDiff.removed) > 0) statsParts.push(span('is-del', `-${selectedDiff.removed}`));
      stageStats.replaceChildren(...statsParts);
      const diffKey = JSON.stringify([selectedDiff.path || selectedDiff.file, selectedDiff.added, selectedDiff.removed, diffLines]);
      if (diffList.dataset.diffKey !== diffKey) {
        diffList.dataset.diffKey = diffKey;
        const rows = diffLines.map((line) => {
          const kind = line?.kind === 'add' || line?.kind === 'del' ? line.kind : 'ctx';
          const row = document.createElement('div');
          row.className = `session-diff-line is-${kind}`;
          row.append(
            span('session-diff-sign', kind === 'add' ? '+' : kind === 'del' ? '−' : ' '),
            span('session-diff-text', String(line?.text ?? ''))
          );
          return row;
        });
        diffList.replaceChildren(...rows);
        stageCode.scrollTop = 0;
        stageCode.scrollLeft = 0;
      }
      timelineList.dataset.eventsKey = '';
    } else if (showTimeline) {
      fileTabs.hidden = true;
      fileTabs.dataset.filesKey = '';
      diffList.dataset.diffKey = '';
      setText(stageExt, session.status === 'working' ? 'LIVE' : session.status === 'waiting' ? 'WAIT' : 'LOG');
      setText(stageFile, 'Actividad en vivo');
      stageFile.title = session.cwd || session.project || '';
      stageStats.replaceChildren(span('session-stage-count', plural(events.length, 'paso', 'pasos')));

      const eventsKey = JSON.stringify(events.map((ev) => [ev.id, ev.status, ev.verb, ev.target, ev.added, ev.removed, ev.error]));
      if (timelineList.dataset.eventsKey !== eventsKey) {
        const wasNearBottom = stageCode.scrollHeight - stageCode.scrollTop - stageCode.clientHeight <= 24;
        timelineList.dataset.eventsKey = eventsKey;
        const rows = events.map((ev) => {
          const row = document.createElement('div');
          row.className = `session-event is-${ev.status || 'ok'}`;
          row.title = ev.error || ev.detail || ev.target || '';
          const glyphHref = ev.status === 'waiting'
            ? '#i-warning'
            : ev.status === 'error'
              ? '#i-warning'
              : ev.status === 'running'
                ? EVENT_ICONS[ev.kind] || '#i-doc'
                : ev.kind === 'done'
                  ? '#i-check-mark'
                  : EVENT_ICONS[ev.kind] || '#i-check-mark';
          row.append(
            icon(glyphHref, 'session-event-icon'),
            span('session-event-verb', ev.verb || 'Acción'),
            span('session-event-target', ev.error || ev.target || '')
          );
          if (Number(ev.added) > 0 || Number(ev.removed) > 0) {
            const delta = document.createElement('span');
            delta.className = 'session-event-delta';
            if (Number(ev.added) > 0) delta.append(span('is-add', `+${ev.added}`));
            if (Number(ev.removed) > 0) delta.append(span('is-del', `-${ev.removed}`));
            row.append(delta);
          } else {
            row.append(span('session-event-time', eventTimeLabel(ev.at)));
          }
          return row;
        });
        timelineList.replaceChildren(...rows);
        if (wasNearBottom || session.status === 'working') {
          stageCode.scrollTop = stageCode.scrollHeight;
        }
      }
    } else {
      fileTabs.hidden = true;
      fileTabs.dataset.filesKey = '';
      diffList.dataset.diffKey = '';
      timelineList.dataset.eventsKey = '';
      const fallbackExt = session.status === 'done'
        ? 'OK'
        : session.status === 'error'
          ? 'ERR'
          : session.status === 'waiting'
            ? 'WAIT'
            : session.step === 'test' || session.tool?.name === 'Bash' || session.tool?.name === 'PowerShell'
              ? 'SH'
              : 'AI';
      setText(stageExt, fallbackExt);
      const fallbackFile = session.tool?.target || session.files?.[0]?.split('/').at(-1) || verbOf(session);
      setText(stageFile, fallbackFile);
      stageFile.title = session.tool?.detail || session.files?.[0] || '';
      const detail = session.tool?.detail && session.tool.detail !== session.tool.target ? session.tool.detail : '';
      stageStats.replaceChildren();
      if (detail) setText(stageStats, detail);
    }

    for (const item of stepItems) {
      const key = item.dataset.step;
      const done = key === 'done' ? session.step === 'done' : Boolean(session.steps?.[key]);
      const current = session.step === key && session.status === 'working';
      const failed = key === 'test' && (session.tests === 'failed' || session.build === 'failed');
      item.dataset.done = String(done);
      item.dataset.current = String(current);
      item.dataset.failed = String(failed);
      item.title = `${item.textContent}: ${failed ? 'Hay errores' : current ? 'En curso' : done ? 'Realizado' : 'Sin actividad'}`;
      const stepUse = item.querySelector('use');
      const stepGlyph = failed ? '#i-warning' : done && !current ? '#i-check-mark' : STEP_ICONS[key];
      if (stepUse.getAttribute('href') !== stepGlyph) stepUse.setAttribute('href', stepGlyph);
      if (current) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    }

    if (!isNew && aiEl.dataset.mode === 'sessions') {
      if (previousStatus !== session.status) {
        animatePage(card.querySelector('.session-badge'), [
          { transform: 'scale(0.82)', opacity: 0.5 },
          { transform: 'scale(1.08)', opacity: 1, offset: 0.6 },
          { transform: 'scale(1)', opacity: 1 },
        ], { duration: 420 });
        animatePage(card, [
          { scale: 1 },
          { scale: 1.012, offset: .43 },
          { scale: 1 },
        ], { duration: 390, easing: cssEasing('--spring-smooth') });
      }
      if (previousVerb !== verbEl.textContent) {
        animatePage(verbEl, [{ opacity: 0, transform: 'translateY(3px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 240 });
      }
    }

    // Pie de resultados: archivos tocados, tests, build y primer error
    const footParts = [];
    if (session.fileCount) {
      const files = span('session-files', plural(session.fileCount, 'archivo', 'archivos'));
      files.title = session.files.join('\n');
      footParts.push(files);
    }
    if (session.tests) {
      const result = span(`session-result is-${session.tests}`, session.tests === 'passed' ? 'Pruebas' : 'Pruebas con errores');
      if (session.tests === 'passed' && typeof document.createElementNS === 'function') {
        result.append(icon('#i-check-mark', 'session-result-icon'));
      }
      footParts.push(result);
    }
    if (session.build) {
      const result = span(`session-result is-${session.build}`, session.build === 'passed' ? 'Build' : 'Build con errores');
      if (session.build === 'passed' && typeof document.createElementNS === 'function') {
        result.append(icon('#i-check-mark', 'session-result-icon'));
      }
      footParts.push(result);
    }
    if (session.errors?.length) {
      const error = span('session-error', session.errors[0]);
      error.title = session.errors.join('\n');
      footParts.push(error);
    }
    footEl.replaceChildren(...footParts);

    // Mantener el orden sin desmontar los nodos que ya están en su sitio
    const currentAtSlot = sessionsEl.children[index];
    if (currentAtSlot !== card) sessionsEl.insertBefore(card, currentAtSlot || null);

    if (isNew && !card.hidden && isPageVisible() && aiEl.dataset.mode === 'sessions') {
      animatePage(
        card,
        [
          { opacity: 0, transform: 'scale(0.96)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        { duration: 340, easing: cssEasing('--spring-open') }
      );
    }
  });

  for (const [id, entry] of sessionCards) {
    if (!seen.has(id)) {
      releaseCardMascot(entry.card);
      entry.card.remove();
      sessionCards.delete(id);
      sessionUiState.delete(id);
    }
  }
  updateSessionEdges();
  syncClawdMount();
}

// -----------------------------------------------------------------------------
// La tarjeta de decisión (permiso, pregunta o plan)
// -----------------------------------------------------------------------------

function renderDecision() {
  const { pending } = state.ai;
  const decision = pending[0];
  if (!decision) {
    decisionEl.dataset.kind = '';
    delete decisionEl.dataset.answered;
    delete decisionEl.dataset.compact;
    shownDecisionId = '';
    questionState = null;
    deciding = false;
    return;
  }
  // Solo la redibujamos si cambia la decisión (si no, perderías lo que vas eligiendo).
  if (decision.id === shownDecisionId) {
    updateDecisionCount(pending.length);
    return;
  }
  shownDecisionId = decision.id;
  delete decisionEl.dataset.answered;
  $('island')?.style.removeProperty('--decision-h');
  deciding = false;
  const source = SOURCE[decision.source] || SOURCE.claude;
  decisionEl.dataset.kind = decision.kind;
  decisionEl.dataset.source = decision.source;
  delete decisionEl.dataset.compact;
  decisionIcon.setAttribute('href', source.icon);
  setText(decisionProject, decision.project || '');
  updateDecisionCount(pending.length);

  if (decision.kind === 'permission') {
    testLight('permission');
    setText(decisionTitle, `${source.name} quiere ${ACTIONS[decision.tool] || (decision.tool ? `usar ${decision.tool}` : 'tu permiso')}`);
    renderPermission(decision);
  } else if (decision.kind === 'question') {
    setText(decisionTitle, `${source.name} pregunta`);
    if (questionState?.id !== decision.id) {
      questionState = { id: decision.id, index: 0, selected: {}, other: {}, otherOpen: {} };
    }
    renderQuestion(decision);
  } else {
    setText(decisionTitle, `${source.name} tiene un plan`);
    renderPlan(decision);
  }
}

function updateDecisionCount(count) {
  decisionCount.hidden = count < 2;
  setText(decisionCount, `1 de ${count}`);
}

function renderDecisionDiff(diff, fallbackDetail) {
  const wrap = document.createElement('div');
  wrap.className = 'decision-diff';
  const bar = document.createElement('div');
  bar.className = 'decision-diff-bar';
  const ext = span('decision-diff-ext', diff.ext || 'CODE');
  const file = span('decision-diff-file', diff.path || diff.file || fallbackDetail || 'Archivo');
  file.title = diff.path || diff.file || '';
  const stats = document.createElement('span');
  stats.className = 'decision-diff-stats';
  if (Number(diff.added) > 0) stats.append(span('is-add', `+${diff.added}`));
  if (Number(diff.removed) > 0) stats.append(span('is-del', `-${diff.removed}`));
  bar.append(ext, file, stats);

  const linesEl = document.createElement('div');
  linesEl.className = 'decision-diff-lines';
  for (const line of diff.lines) {
    const kind = line?.kind === 'add' || line?.kind === 'del' ? line.kind : 'ctx';
    const row = document.createElement('div');
    row.className = `session-diff-line is-${kind}`;
    row.append(
      span('session-diff-sign', kind === 'add' ? '+' : kind === 'del' ? '−' : ' '),
      span('session-diff-text', String(line?.text ?? ''))
    );
    linesEl.append(row);
  }
  if (Number(diff.hidden) > 0) linesEl.append(span('decision-diff-more', hiddenChanges(diff.hidden)));
  wrap.append(bar, linesEl);
  return wrap;
}

function hiddenChanges(count) {
  return count === 1 ? 'Hay 1 cambio más que no cabe aquí' : `Hay ${count} cambios más que no caben aquí`;
}

function renderPermission(decision) {
  const parts = [];
  if (Array.isArray(decision.diff?.lines) && decision.diff.lines.length > 0) {
    parts.push(renderDecisionDiff(decision.diff, decision.detail));
    setCardHeight(CARD.head + CARD.actions + 32 + decision.diff.lines.length * 18 + (decision.diff.hidden > 0 ? 28 : 8) + (decision.description ? 24 : 0), 170, 320);
  } else {
    const command = document.createElement('pre');
    command.className = 'decision-command';
    command.dataset.shell = String(decision.tool === 'Bash' || decision.tool === 'PowerShell');
    command.textContent = decision.detail || decision.tool;
    parts.push(command);
    // Un comando de una línea no necesita una caja alta y vacía: la tarjeta se ajusta a él.
    if (!decision.cut && isShortCommand(command.textContent, command.dataset.shell === 'true', decision.canAlways ? decision.alwaysLabel : '')) decisionEl.dataset.compact = 'true';
    else setCardHeight(CARD.head + CARD.actions + 18 + textRows(command.textContent, 66) * 17.4 + (decision.description ? 24 : 0), 150, 300);
  }
  if (decision.description) parts.push(span('decision-note', decision.description));
  decisionBody.replaceChildren(...parts);

  const buttons = [buttonWithKey('Denegar', 'N', 'decision-btn is-deny', () => decide('deny'))];
  if (decision.canAlways) {
    const always = button(`Siempre: ${decision.alwaysLabel}`, 'decision-btn is-always', () => decide('always'));
    always.title = `Permitir y no volver a preguntar por «${decision.alwaysLabel}»`;
    buttons.push(always);
  }
  buttons.push(buttonWithKey('Permitir', 'Y', 'decision-btn is-allow', () => decide('allow')));
  if (decision.cut) {
    // no se ve entero: no se aprueba a ciegas desde la isla
    for (const item of buttons.slice(1)) { item.disabled = true; item.title = 'Es tan largo que no cabe aquí: revísalo «En la terminal»'; }
    decisionBody.append(span('decision-note is-cut', 'Es más largo de lo que cabe aquí. Revísalo en la terminal.'));
  }
  setActions(buttons);
}

/**
 * ¿Se lee entero en la tarjeta pequeña? Su caja es de una línea de unos 38 caracteres. Antes se daba por
 * corto hasta 64 y el final del comando salía cortado con «Permitir» ya puesto.
 */
export function isShortCommand(text, shell = true, always = '') {
  const value = String(text || '');
  return !/[\r\n\t]/.test(value) && value.length <= (shell ? 36 : 38) && String(always || '').length <= 18;
}

/** Cuántas líneas ocupa un texto de código con `width` letras por línea. */
function textRows(text, width) {
  return String(text || '').split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / width)), 0);
}

// La tarjeta mide lo que mide su contenido (sin huecos negros), hasta un máximo; lo demás se desplaza
const CARD = { head: 52, actions: 50 };
function setCardHeight(height, min, max) {
  $('island')?.style.setProperty('--decision-h', `${Math.round(Math.max(min, Math.min(max, height)))}px`);
}

/** Una pregunta (si hay varias, de una en una; "Responder" en la última). */
function renderQuestion(decision) {
  const question = decision.questions[questionState.index];
  if (!question) return;
  const total = decision.questions.length;
  const text = document.createElement('p');
  text.className = 'decision-question';
  text.textContent = question.question;
  if (total > 1) text.prepend(span('decision-step', `${questionState.index + 1}/${total}`));

  const key = question.question;
  const chosen = questionState.selected[key];
  const otherOpen = questionState.otherOpen[key] === true;
  const choices = document.createElement('div');
  choices.className = 'decision-choices';
  choices.setAttribute('role', question.multiSelect ? 'group' : 'radiogroup');
  // con explicaciones, cada opción es una fila que se lee completa (antes solo salían al pasar el puntero)
  const rich = question.options.some((option) => option.description);
  choices.dataset.rich = String(rich);
  for (const option of question.options) {
    const selected = question.multiSelect ? chosen?.includes(option.label) : !otherOpen && chosen === option.label;
    const choice = button(option.label, 'choice', () => pick(question, option.label));
    if (rich) {
      choice.replaceChildren(span('choice-label', option.label));
      if (option.description) choice.append(span('choice-detail', option.description));
    }
    choice.setAttribute(question.multiSelect ? 'aria-pressed' : 'aria-checked', String(Boolean(selected)));
    if (!question.multiSelect) choice.setAttribute('role', 'radio');
    choices.append(choice);
  }
  // "Otra": escribir tu propia respuesta (en las de varias opciones, se suma a lo marcado)
  if (otherOpen) {
    const input = document.createElement('input');
    input.className = 'choice-input';
    input.maxLength = 500;
    input.placeholder = question.multiSelect ? 'Añade otra respuesta' : 'Escribe tu respuesta';
    input.value = questionState.other[key] || '';
    input.addEventListener('input', () => {
      questionState.other[key] = input.value;
      updateQuestionButton(decision);
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && input.value.trim()) nextQuestion(decision);
    });
    choices.append(input);
    requestAnimationFrame(() => input.focus());
  } else {
    choices.append(button('Otra…', 'choice is-other', () => {
      questionState.otherOpen[key] = true;
      renderQuestion(decision);
    }));
  }
  const scroll = decisionBody.querySelector('.decision-choices')?.scrollTop || 0;
  decisionBody.replaceChildren(text, choices);
  choices.scrollTop = scroll; // elegir no devuelve la lista arriba
  const rows = Math.ceil(question.question.length / 74) * 19;
  const list = rich
    ? question.options.reduce((sum, option) => sum + 32 + Math.ceil((option.description || '').length / 78) * 15 + 6, 0) + 22
    : Math.ceil((question.options.reduce((sum, option) => sum + option.label.length * 7 + 32, 0) + 70) / 520) * 36;
  setCardHeight(CARD.head + CARD.actions + rows + 8 + list, 150, 372);

  const last = questionState.index === total - 1;
  const next = button(last ? 'Responder' : 'Siguiente', 'decision-btn is-allow', () => nextQuestion(decision));
  next.id = 'decision-next';
  setActions([next]);
  updateQuestionButton(decision);
}

function pick(question, label) {
  if (deciding) return;
  const decision = state.ai.pending.find((item) => item.id === questionState?.id);
  if (!decision) return;
  const key = question.question;
  if (question.multiSelect) {
    const list = Array.isArray(questionState.selected[key]) ? questionState.selected[key] : [];
    questionState.selected[key] = list.includes(label) ? list.filter((item) => item !== label) : [...list, label];
  } else {
    questionState.selected[key] = label;
    questionState.otherOpen[key] = false; // elegir una opción cierra "Otra"
  }
  renderQuestion(decision);
}

/** La respuesta de una pregunta, como texto ("" si aún no hay). */
function answerFor(question) {
  const key = question.question;
  const other = questionState.otherOpen[key] ? String(questionState.other[key] || '').trim() : '';
  if (question.multiSelect) {
    const list = Array.isArray(questionState.selected[key]) ? questionState.selected[key] : [];
    return [...list, other].filter(Boolean).join(', ');
  }
  return questionState.otherOpen[key] ? other : String(questionState.selected[key] || '');
}

/** ¿Ya hay respuesta para la pregunta actual? */
function currentAnswer(decision) {
  return answerFor(decision.questions[questionState.index]);
}

function updateQuestionButton(decision) {
  const next = $('decision-next');
  if (next) next.disabled = deciding || !currentAnswer(decision);
}

function nextQuestion(decision) {
  if (!currentAnswer(decision)) return;
  if (questionState.index < decision.questions.length - 1) {
    questionState.index += 1;
    renderQuestion(decision);
    return;
  }
  const answers = {};
  for (let i = 0; i < decision.questions.length; i++) {
    const question = decision.questions[i];
    const ans = answerFor(question);
    answers[question.question] = ans;
    answers[i] = ans;
  }
  decide('answer', { answers });
}

function renderPlan(decision) {
  const plan = document.createElement('div');
  plan.className = 'decision-plan';
  plan.tabIndex = 0; // se puede desplazar con el teclado
  // Un markdown muy sencillo: títulos y listas como líneas (siempre como texto, nunca HTML).
  for (const rawLine of String(decision.plan || '').split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;
    const row = document.createElement('p');
    const heading = /^#{1,6}\s+/.exec(line);
    const bullet = /^\s*([-*+]|\d+\.)\s+/.exec(line);
    if (heading) {
      row.className = 'plan-heading';
      row.textContent = line.slice(heading[0].length);
    } else if (bullet) {
      row.className = 'plan-item';
      row.textContent = `${/\d/.test(bullet[1]) ? bullet[1] : '•'} ${line.slice(bullet[0].length).replace(/\*\*/g, '')}`;
    } else {
      row.textContent = line.replace(/\*\*/g, '');
    }
    plan.append(row);
  }
  decisionBody.replaceChildren(plan);
  setActions([
    buttonWithKey('Rechazar', 'N', 'decision-btn is-deny', () => decide('reject')),
    buttonWithKey('Aprobar', 'Y', 'decision-btn is-allow', () => decide('approve')),
  ]);
}

/** Los botones de abajo, con "En la terminal" a la izquierda (deja que conteste la terminal). */
function setActions(buttons) {
  const terminal = button('En la terminal', 'decision-terminal', () => decide('terminal'));
  terminal.prepend(icon('#i-terminal', 'decision-terminal-icon'));
  terminal.title = 'Que te pregunte la terminal (Michi no decide)';
  const spacer = document.createElement('span');
  spacer.className = 'decision-spacer';
  decisionActions.replaceChildren(terminal, spacer, ...buttons);
}

/** Manda tu respuesta a main. Con el panel cerrado, el foco vuelve a tu app. */
async function decide(choice, data) {
  const decision = state.ai.pending[0];
  if (!decision || deciding) return;
  deciding = true;
  decisionEl.querySelectorAll('button, input').forEach((item) => (item.disabled = true));
  decisionEl.dataset.answered = choice;
  if (choice === 'allow' || choice === 'always' || choice === 'approve' || choice === 'answer') {
    testLight('autoApproved');
  }
  let applied = false;
  try {
    applied = await window.notch.ai.decide(decision.id, choice, data);
  } catch {
    applied = false;
  }
  if (!state.isExpanded) window.notch.releaseFocus();
  // Mientras esperábamos puede haber llegado otra pregunta o haber respondido la terminal.
  if (state.ai.pending[0]?.id !== decision.id) return;
  if (!applied) {
    // Ya no estaba pendiente (p. ej. respondiste en la terminal): se redibuja con lo que llegue.
    deciding = false;
    shownDecisionId = '';
    renderDecision();
  }
}

// -----------------------------------------------------------------------------
// Utilidades de dibujo
// -----------------------------------------------------------------------------

function span(className, text) {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
}

function icon(href, className) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', href);
  svg.append(use);
  return svg;
}

function button(text, className, onClick) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.textContent = text;
  element.addEventListener('click', (event) => {
    event.stopPropagation(); // que el clic no abra el panel
    onClick();
  });
  return element;
}

function buttonWithKey(text, keyLabel, className, onClick) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  const label = document.createElement('span');
  label.textContent = text;
  const kbd = document.createElement('kbd');
  kbd.className = 'decision-kbd';
  kbd.textContent = keyLabel;
  element.append(label, kbd);
  element.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick();
  });
  return element;
}

// -----------------------------------------------------------------------------
// Cronómetro (1 vez por segundo, solo mientras se ve)
// -----------------------------------------------------------------------------

function needsTick() {
  const hasLive = state.ai.sessions.some((session) => session.status === 'working' || session.status === 'waiting');
  if (!hasLive) return false;
  const islandShowsAi = state.shape === 'activity' && getActivities()[0] === 'ai';
  return islandShowsAi || isPageVisible();
}

function scheduleTick() {
  clearTimeout(tickTimer);
  tickTimer = null;
  if (!needsTick()) return;
  // Esperamos justo hasta el siguiente segundo del cronómetro.
  const session = getIslandSession() || state.ai.sessions[0];
  const elapsed = session?.startedAt ? Date.now() - session.startedAt : 0;
  tickTimer = setTimeout(tick, 1000 - (elapsed % 1000) + 15);
}

function tick() {
  const now = Date.now();
  const session = getIslandSession();
  if (session) setText(activityTime, elapsedText(session, now));
  if (isPageVisible()) {
    for (const item of state.ai.sessions) {
      const entry = sessionCards.get(item.id);
      if (entry) setText(entry.timeEl, elapsedText(item, now));
    }
  }
  scheduleTick();
}

// -----------------------------------------------------------------------------
// Arranque
// -----------------------------------------------------------------------------

/** Cambia entre Sesiones y Chat (lo que elijas se mantiene mientras Notch esté abierto). */
function setMode(next, { focusInput = true } = {}) {
  mode = next;
  renderPage({ animateMode: true });
  syncClawdMount();
  if (focusInput && next === 'chat' && isPageVisible()) focusChatInput();
  scheduleSpinners();
}

async function copySetup(kind, buttonEl, defaultLabel) {
  let copied = false;
  try {
    copied = await window.notch.ai.copySetup(kind);
  } catch {
    copied = false;
  }
  setText(
    setupStatus,
    copied
      ? kind === 'agy'
        ? 'Copiado. Pégalo en ~/.gemini/config/hooks.json'
        : 'Copiado. Pégalo en ~/.claude/settings.json'
      : 'No se pudo copiar'
  );
  setupStatus.dataset.state = copied ? 'ok' : 'error';
  if (buttonEl) {
    const labelSpan = buttonEl.querySelector('span');
    const useEl = buttonEl.querySelector('use');
    if (useEl && !useEl.dataset.defaultHref) {
      useEl.dataset.defaultHref = useEl.getAttribute('href') || '';
    }
    if (labelSpan) {
      setText(labelSpan, copied ? 'Copiado' : 'Error');
      if (useEl) {
        useEl.setAttribute('href', copied ? '#i-check-mark' : (useEl.dataset.defaultHref || useEl.getAttribute('href') || ''));
      }
      clearTimeout(buttonEl._copyTimer);
      buttonEl._copyTimer = setTimeout(() => {
        setText(labelSpan, defaultLabel);
        if (useEl && useEl.dataset.defaultHref) useEl.setAttribute('href', useEl.dataset.defaultHref);
      }, 1800);
    }
  }
}

// Los iconos que giran mientras Claude o Antigravity trabajan: en la isla, en
// su burbuja, en el widget y en la página IA. Giran a pasos (reloj de beat.js)
// y solo los que se ven: sin animaciones CSS infinitas.
const refreshSpinners = makeBeatSpinner(
  'ai-spin',
  [
    '.island[data-shape="activity"] .activity[data-ai="working"] .activity-ai-icon',
    '.bubble.is-visible[data-status="working"] .bubble-ai-icon',
    '.island[data-shape="expanded"] .view.is-active .widget-ai[data-status="working"] .widget-icon svg',
    '.island[data-shape="expanded"] .view.is-active .session[data-status="working"] .session-icon',
  ].join(', ')
);

/** Revisa qué iconos giran cuando acaba de cambiar todo (la isla, la página, el widget...). */
let spinnersPending = false;
function scheduleSpinners() {
  if (spinnersPending) return;
  spinnersPending = true;
  queueMicrotask(() => {
    spinnersPending = false;
    refreshSpinners();
  });
}

export function initAi() {
  window.notch.chat?.onOpen?.(() => setMode('chat'));
  updateSessionEdges = trackScrollEdges(sessionsEl);
  for (const button of sessionFilterButtons) {
    button.addEventListener('click', () => {
      if (sessionFilter === button.dataset.sessionFilter) return;
      sessionFilter = button.dataset.sessionFilter;
      sessionsEl.scrollLeft = 0;
      renderSessionFilter(state.ai.sessions);
      renderSessions(state.ai.sessions);
    });
  }
  // Con varias sesiones, la rueda del ratón desplaza la fila de lado sin barra vertical
  sessionsEl.addEventListener(
    'wheel',
    (event) => {
      const scroller = event.target?.closest?.('.session-stage-code, .session-file-tabs');
      if (scroller) {
        if (scroller.classList.contains('session-file-tabs') && scroller.scrollWidth > scroller.clientWidth) {
          event.preventDefault();
          scroller.scrollLeft += event.deltaY || event.deltaX;
          return;
        }
        if (scroller.scrollHeight > scroller.clientHeight) return;
      }
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && sessionsEl.scrollWidth > sessionsEl.clientWidth) {
        event.preventDefault();
        sessionsEl.scrollLeft += event.deltaY;
      }
    },
    { passive: false }
  );

  modeButtons.forEach((segment) => {
    segment.addEventListener('click', () => setMode(segment.dataset.mode));
  });
  $('ai-modes').addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const index = modeButtons.findIndex(button => button.dataset.mode === aiEl.dataset.mode);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? modeButtons.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + modeButtons.length) % modeButtons.length;
    setMode(modeButtons[next].dataset.mode, { focusInput: false });
    modeButtons[next].focus({ preventScroll: true });
  });

  const btnClaude = $('ai-copy-claude');
  const btnAgy = $('ai-copy-agy');
  const btnHeadClaude = $('ai-copy-head');
  const btnHeadAgy = $('ai-copy-agy-head');

  // Claude Code se conecta con el botón (primero pregunta); para copiarlo a mano, el de la cabecera o Ajustes
  const link = createClaudeLink(() => window.notch.ai, { onChange: () => {
    const v = link.view();
    setText(btnClaude.querySelector('span'), v.on ? 'Conectado' : v.phase === 'idle' ? 'Claude Code' : v.button);
    setText(setupStatus, v.phase === 'idle' ? '' : v.text);
    setupStatus.dataset.state = v.tone === 'error' ? 'error' : 'ok';
  } });
  btnClaude.addEventListener('click', () => void link.press());
  btnAgy.addEventListener('click', () => copySetup('agy', btnAgy, 'Antigravity'));
  btnHeadClaude.addEventListener('click', () => copySetup('claude', btnHeadClaude, 'Hooks Claude'));
  btnHeadAgy.addEventListener('click', () => copySetup('agy', btnHeadAgy, 'Antigravity'));

  // Los clics dentro de la tarjeta de decisión no abren el panel.
  decisionEl.addEventListener('click', (event) => event.stopPropagation());

  document.addEventListener('keydown', (event) => {
    if (!state.ai.pending.length || deciding || event.ctrlKey || event.altKey || event.metaKey) return;
    // Y y N solo responden a lo que tienes delante: con el panel dibujado la petición no se ve en todas las secciones
    if (state.shape !== 'decision' && !(state.isExpanded && decisionEl.dataset.kind && $('island')?.dataset.michiCanvas !== 'on')) return;
    if (state.ai.pending[0]?.cut && event.key.toLowerCase() === 'y') return;
    const active = document.activeElement;
    if (active && (active.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName))) return;
    const kind = state.ai.pending[0]?.kind;
    const key = event.key.toLowerCase();
    if (kind === 'permission') {
      if (key === 'y') {
        event.preventDefault();
        decide('allow');
      } else if (key === 'n') {
        event.preventDefault();
        decide('deny');
      }
    } else if (kind === 'plan') {
      if (key === 'y') {
        event.preventDefault();
        decide('approve');
      } else if (key === 'n') {
        event.preventDefault();
        decide('reject');
      }
    }
  });

  moveModeIndicator(false);
  window.notch.ai.onChange(setAiState);
  onPanelChange(() => {
    renderAll();
    requestAnimationFrame(() => {
      moveModeIndicator(false);
      updateSessionEdges();
      syncChatVisibility();
    });
    scheduleSpinners();
  });
  onTabChange((tab) => {
    if (tab === 'ai') {
      renderPage();
      requestAnimationFrame(() => {
        moveModeIndicator(false);
        updateSessionEdges();
        syncChatVisibility();
      });
      if (aiEl.dataset.mode === 'chat') focusChatInput();
    } else {
      syncPagePresentation();
      syncChatVisibility();
    }
    scheduleTick();
    scheduleSpinners();
  });
  onShapeChange(() => {
    scheduleTick();
    scheduleSpinners();
  });
  onAiChange(scheduleSpinners);
  document.addEventListener('visibilitychange', syncPagePresentation);
  const motionObserver = new MutationObserver(syncPagePresentation);
  motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
  window.notch.onFullscreenChange?.((hidden) => { fullscreenHidden = hidden; syncPagePresentation(); });
  window.notch.onPausedChange?.((paused) => { appPaused = paused; syncPagePresentation(); });
}
