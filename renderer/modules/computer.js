import { $ } from './utils.js';
import { state } from './state.js';
import { setMouseInteractive, updateShape } from './island.js';
import { pcStep } from './michi-pc.js';

// Con la isla dibujada, su tarjeta va en la isla (michi-pc.js) y la respuesta llega con el aviso de siempre
// (ia-fondo.js). La de aquí queda para cuando el dibujo no pudo arrancar.
const drawn = () => typeof window !== 'undefined' && window.MICHI_REAL === true;

const ACTION_COPY = {
  screenshot: { verb: 'está viendo tu pantalla', eyebrow: 'Visión de pantalla · En vivo' },
  move: { verb: 'está moviendo el mouse', eyebrow: 'Control del cursor · En vivo' },
  click: { verb: 'está haciendo clic', eyebrow: 'Control del cursor · En vivo' },
  double_click: { verb: 'está abriendo con doble clic', eyebrow: 'Control del cursor · En vivo' },
  right_click: { verb: 'está abriendo el menú', eyebrow: 'Control del cursor · En vivo' },
  drag: { verb: 'está arrastrando', eyebrow: 'Control del cursor · En vivo' },
  scroll: { verb: 'está desplazando la página', eyebrow: 'Control de pantalla · En vivo' },
  type: { verb: 'está escribiendo', eyebrow: 'Control de teclado · En vivo' },
  key: { verb: 'está usando el teclado', eyebrow: 'Control de teclado · En vivo' },
  wait: { verb: 'está esperando a la aplicación', eyebrow: 'En progreso · En vivo' },
};

let outcomeTimer = null;
let outcomeDeadline = 0;
let outcomeRemaining = 0;
let outcomeHandler = null;
let lastOutcomeAt = 0;

function clearOutcomeTimer() {
  clearTimeout(outcomeTimer);
  outcomeTimer = null;
  outcomeDeadline = 0;
  outcomeRemaining = 0;
}

function getElements() {
  return {
    banner: $('computer-status'),
    eyebrowEl: $('computer-eyebrow'),
    detailEl: $('computer-detail'),
    shortcutEl: $('computer-shortcut'),
    actionBtn: $('computer-action'),
    stopBtn: $('computer-stop'),
    providerUseEl: $('computer-provider-use'),
  };
}

function releaseHoverIfIdle() {
  if (!state.isExpanded && !state.aiQuickOpen) setMouseInteractive(false);
}

function scheduleOutcomeHide(ms) {
  clearOutcomeTimer();
  if (!Number.isFinite(ms) || ms <= 0) return;
  outcomeDeadline = Date.now() + ms;
  outcomeRemaining = ms;
  outcomeTimer = setTimeout(() => {
    clearComputerOutcome();
  }, ms);
}

export function clearComputerOutcome() {
  clearOutcomeTimer();
  outcomeHandler = null;
  const { banner, actionBtn, stopBtn } = getElements();
  if (!banner) return;
  if (banner.dataset?.state === 'active') return;
  banner.hidden = true;
  delete banner.dataset.action;
  if (actionBtn) actionBtn.hidden = true;
  if (stopBtn) stopBtn.textContent = 'Detener';
  releaseHoverIfIdle();
}

export function showComputerOutcome({
  outcomeState = 'done',
  provider = 'gemini',
  title = '',
  detail = '',
  actionLabel = 'Ver respuesta',
  durationMs = 5500,
  onAction = null,
} = {}) {
  const { banner, eyebrowEl, detailEl, shortcutEl, actionBtn, stopBtn, providerUseEl } = getElements();
  if (!banner || drawn() || state.computer?.active) return;

  const providerKey = provider === 'claude' ? 'claude' : 'gemini';
  const providerName = providerKey === 'claude' ? 'Claude' : 'Gemini';
  lastOutcomeAt = Date.now();
  outcomeHandler = typeof onAction === 'function' ? onAction : null;

  banner.hidden = false;
  if (banner.dataset) {
    banner.dataset.provider = providerKey;
    banner.dataset.state = outcomeState;
    banner.dataset.action = outcomeState;
  }
  providerUseEl?.setAttribute?.('href', providerKey === 'claude' ? '#i-claude' : '#i-gemini');
  if (eyebrowEl) {
    eyebrowEl.textContent = title || (outcomeState === 'error' ? `${providerName} · Error` : `${providerName} · Listo`);
  }
  if (detailEl) {
    detailEl.textContent = detail || (outcomeState === 'error' ? 'No se pudo completar en tu equipo.' : `${providerName} terminó en tu equipo.`);
  }
  if (shortcutEl) shortcutEl.hidden = true;
  if (actionBtn) {
    actionBtn.textContent = actionLabel;
    actionBtn.hidden = !outcomeHandler;
  }
  if (stopBtn) {
    stopBtn.textContent = 'Cerrar';
    stopBtn.title = 'Cerrar aviso';
  }
  banner.title = detail || '';

  if (banner.matches?.(':hover')) {
    clearOutcomeTimer();
    outcomeRemaining = durationMs;
  } else {
    scheduleOutcomeHide(durationMs);
  }
}

/** «Usar mi PC» en IA y en IA rápida es el mismo ajuste: apagado al instalar y como lo dejes después. */
const CHOICES = ['quick-computer', 'chat-computer'];
export function applyComputerChoice() {
  for (const id of CHOICES) { const box = $(id); if (box) box.checked = state.settings.aiUseComputer === true; }
}
function initComputerChoice() {
  for (const id of CHOICES) {
    $(id)?.addEventListener('change', (event) => {
      state.settings.aiUseComputer = event.target.checked;
      applyComputerChoice();
      void window.notch.saveSetting?.('aiUseComputer', event.target.checked)?.catch?.(() => null);
    });
  }
}

export function initComputer() {
  initComputerChoice();
  const { banner, eyebrowEl, detailEl, shortcutEl, actionBtn, stopBtn, providerUseEl } = getElements();
  if (!banner || !window.notch.computer) return;
  let generation = 0;

  const render = status => {
    if (!status) return;
    state.computer = status;
    pcStep(status);
    updateShape();
    if (drawn()) {
      banner.hidden = true;
      const chatStatus = $('chat-status');
      if (status.active && chatStatus) chatStatus.textContent = status.detail || '';
      return;
    }

    if (status.active) {
      clearOutcomeTimer();
      outcomeHandler = null;
      const providerKey = status.provider === 'claude' ? 'claude' : 'gemini';
      const providerName = providerKey === 'claude' ? 'Claude' : 'Gemini';
      const copy = ACTION_COPY[status.action];
      const detailText = copy
        ? `${providerName} ${copy.verb}`
        : `${providerName} · ${status.detail || 'Usando tu equipo'}`;

      banner.hidden = false;
      if (banner.dataset) {
        banner.dataset.provider = providerKey;
        banner.dataset.state = 'active';
        banner.dataset.action = status.action || 'working';
      }
      providerUseEl?.setAttribute?.('href', providerKey === 'claude' ? '#i-claude' : '#i-gemini');
      if (eyebrowEl) eyebrowEl.textContent = copy ? copy.eyebrow : 'Control de equipo · En vivo';
      if (detailEl) detailEl.textContent = detailText;
      if (shortcutEl) {
        shortcutEl.textContent = status.stopShortcut || 'Ctrl+Alt+Esc';
        shortcutEl.hidden = false;
      }
      if (actionBtn) actionBtn.hidden = true;
      if (stopBtn) {
        stopBtn.textContent = 'Detener';
        stopBtn.title = 'Detener control (Ctrl+Alt+Esc)';
      }
      banner.title = 'El mouse de la IA es el cursor real. Pulsa Ctrl+Alt+Esc para detener.';
      const chatStatus = $('chat-status');
      if (chatStatus) chatStatus.textContent = status.detail || detailText;
      return;
    }

    const showingQuickOutcome = !banner.hidden && (banner.dataset?.state === 'done' || banner.dataset?.state === 'error');
    if (showingQuickOutcome) return;

    const reason = typeof status.endedReason === 'string' ? status.endedReason.trim() : '';
    const interrupted = Boolean(reason && reason !== 'Tarea finalizada' && Date.now() - lastOutcomeAt > 400);
    if (interrupted) {
      showComputerOutcome({
        outcomeState: 'stopped',
        provider: status.provider,
        title: 'Control detenido',
        detail: reason,
        durationMs: 3800,
      });
      return;
    }

    clearOutcomeTimer();
    outcomeHandler = null;
    banner.hidden = true;
    if (banner.dataset) delete banner.dataset.action;
    releaseHoverIfIdle();
  };

  window.notch.computer.onStatus(status => { generation++; render(status); });
  const initialGeneration = generation;
  window.notch.computer.getState().then(status => { if (generation === initialGeneration) render(status); }).catch(() => {});

  stopBtn?.addEventListener('click', event => {
    event.stopPropagation();
    if (banner.dataset?.state === 'active') {
      window.notch.computer.stop();
    } else {
      clearComputerOutcome();
    }
  });

  actionBtn?.addEventListener('click', event => {
    event.stopPropagation();
    const handler = outcomeHandler;
    clearComputerOutcome();
    handler?.();
  });

  banner.addEventListener('pointerenter', () => {
    setMouseInteractive(true);
    if (banner.dataset?.state !== 'active' && outcomeDeadline > 0) {
      outcomeRemaining = Math.max(1200, outcomeDeadline - Date.now());
      clearTimeout(outcomeTimer);
      outcomeTimer = null;
      outcomeDeadline = 0;
    }
  });

  banner.addEventListener('pointerleave', () => {
    if (banner.dataset?.state !== 'active' && outcomeRemaining > 0 && !banner.hidden) {
      scheduleOutcomeHide(outcomeRemaining);
    }
    releaseHoverIfIdle();
  });
}
