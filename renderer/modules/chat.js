// =============================================================================
//  renderer/modules/chat.js — El chat de la página IA
// -----------------------------------------------------------------------------
//  main/ai-chat.js lanza el CLI que elijas y nos va mandando cada mensaje
//  (nuevo o actualizado mientras se escribe). Aquí:
//    • Elegir entre Gemini, Claude, ChatGPT o comparar Gemini y Claude.
//    • Escribir: Enter manda, Mayús+Enter hace un salto de línea. Mientras
//      responde, el botón de enviar pasa a ser "parar".
//    • Las respuestas se ven mientras se escriben (el indicador de escritura
//      avanza con el reloj compartido de beat.js solo mientras se ve, sin
//      animaciones CSS infinitas). Con "Ambos", las dos van lado a lado.
//  El formato de las respuestas se construye con nodos DOM y texto.
// =============================================================================

import { $, setText, shortModel, animate, cssEasing, getMotionScale } from './utils.js';
import { state } from './state.js';
import { getCurrentTab } from './tabs.js';
import { runOnBeat, stopOnBeat } from './beat.js';
import { syncBackdrop } from './backdrop.js';
import { initChatModels, renderChatModels, closeChatModels } from './chat-models.js';
import { playClipboardMotion } from './clipboard-motion.js';
import { renderMarkdown } from './chat-markdown.js';
import { learnedNode } from './plus-learned.js';
import { announceTyping, announceOpening, stopTyping, bindLocalSetup, localAiReady } from './local-ai.js';
import { showComputerOutcome } from './computer.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
export const NAMES = { claude: 'Claude', gemini: 'Gemini', chatgpt: 'ChatGPT', local: 'IA local' };
const ICONS = { claude: '#i-claude', gemini: '#i-gemini', chatgpt: '#i-openai', local: '#i-monitor' };
export const CLI_NAMES = { agy: 'Antigravity', gemini: 'Gemini CLI', codex: 'Codex CLI' };
const PLACEHOLDERS = {
  gemini: 'Escribe a Gemini…',
  claude: 'Escribe a Claude…',
  chatgpt: 'Escribe a ChatGPT…',
  local: 'Escribe a Qwen…',
  both: 'Envía el mismo mensaje a Gemini y Claude…',
};
const EMPTY_COPIES = {
  gemini: 'Pregunta a Gemini o adjunta un archivo de texto.',
  claude: 'Pregunta a Claude o adjunta un archivo de texto.',
  chatgpt: 'Habla con ChatGPT a través de Codex o adjunta un archivo de texto.',
  local: 'Conversa con Qwen gratis, en tu equipo.',
  both: 'Gemini y Claude responden al mismo mensaje, lado a lado.',
};
const ERRORS = {
  busy: 'Espera a que termine la respuesta (o párala).',
  'too-long': 'El mensaje es demasiado largo (máximo 8000 caracteres).',
};
const MAX_INPUT_LINES = 4;
const MAX_MESSAGE_CHARS = 8000;
const TEXT_FILE = /\.(txt|md|csv|json|log|ya?ml|xml)$/i;

const aiEl = $('ai');
const log = $('chat-log');
const empty = $('chat-empty');
const emptyCopy = $('chat-empty-copy');
const form = $('chat-form');
const input = $('chat-input');
const sendButton = $('chat-send');
const providerEl = $('chat-provider');
const providerIndicator = $('chat-provider-indicator');
const providerButtons = [...document.querySelectorAll('#chat-provider .segment')];
const newButton = $('chat-new');
const MESSAGE_LIMIT = 60;
const renderedText = new WeakMap();
const renderedSteps = new WeakMap();
const copyConversation = $('chat-copy-all');
const fileInput = $('chat-file');
const attachButton = $('chat-attach');
const attachmentEl = $('chat-attachment');
const fileName = $('chat-file-name');
const removeFile = $('chat-file-remove');
const budgetEl = $('chat-budget');
const statusEl = $('chat-status');

const nodes = new Map(); // id del mensaje → su elemento
const pairs = new Map(); // grupo → sus respuestas lado a lado
const pendingMessages = new Map(); // solo la última versión de cada mensaje mientras Chat está oculto
const busyListeners = [];
const chatAnimations = new Set();
let fullscreenHidden = false;
let appPaused = false;
let attachment = null;
let readingFile = false;
let submitting = false;
let composerNotice = '';
let sendFailed = false; // el aviso de arriba es de un mensaje que no se pudo enviar
let releaseTimer = null;
let logReleased = false;
let savedScroll = null;
let renderLocalSetup = () => {};

function animateChat(element, keyframes, duration = 300) {
  if (!isChatVisible() || !getMotionScale()) return;
  const effect = animate(element, keyframes, { duration: duration * getMotionScale(), easing: cssEasing('--spring-smooth') });
  if (!effect) return;
  chatAnimations.add(effect);
  effect.onfinish = effect.oncancel = () => chatAnimations.delete(effect);
}

function createSvgIcon(href, className) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', href);
  svg.append(use);
  return svg;
}

// -----------------------------------------------------------------------------
// Indicador deslizante y reloj de streaming (beat.js)
// -----------------------------------------------------------------------------

function isChatVisible() {
  return !document.hidden && !fullscreenHidden && !appPaused && state.isExpanded && getCurrentTab() === 'ai' && aiEl.dataset.mode === 'chat';
}

function moveProviderIndicator(withAnimation) {
  const active = providerButtons.find((item) => item.dataset.provider === state.chat.provider);
  if (!active || !providerIndicator) return;
  providerIndicator.classList.toggle('no-animation', !withAnimation);
  providerIndicator.style.setProperty('--indicator-x', `${active.offsetLeft}px`);
  providerIndicator.style.setProperty('--indicator-width', `${active.offsetWidth}px`);
}

function syncStreamingBeat() {
  if (state.chat.busy && isChatVisible()) {
    runOnBeat(
      'chat-stream',
      (step) => {
        log.dataset.beat = String(step % 4);
        log.dataset.signalStep = String(step % 8);
      },
      {
        onStop: () => {
          delete log.dataset.beat;
          delete log.dataset.signalStep;
        },
      }
    );
  } else {
    stopOnBeat('chat-stream');
  }
}

/** Llamado por ai.js cuando se abre el panel, cambia la pestaña o pasa a Chat. */
export function syncChatVisibility() {
  const visible = isChatVisible();
  const motion = visible && Boolean(getMotionScale());
  if (log.dataset.motionActive !== String(motion)) log.dataset.motionActive = String(motion);
  if (!motion) {
    for (const effect of [...chatAnimations]) effect.cancel();
  }
  if (!visible) {
    closeChatModels();
    // Conserva el panel durante la salida y si el usuario vuelve enseguida.
    if (nodes.size && releaseTimer === null) releaseTimer = setTimeout(releaseLog, 900);
  } else {
    clearTimeout(releaseTimer);
    releaseTimer = null;
    if (logReleased) restoreLog();
    else if (pendingMessages.size) flushMessages(true);
    else moveProviderIndicator(false);
  }
  syncStreamingBeat();
  syncBackdrop();
}

// -----------------------------------------------------------------------------
// Mensajes
// -----------------------------------------------------------------------------

async function copyReply(id, buttonEl) {
  let ok = false;
  try {
    ok = await window.notch.chat.copy(id);
  } catch {
    ok = false;
  }
  clearTimeout(buttonEl._copyTimer);
  const useEl = buttonEl.querySelector('use');
  const label = buttonEl.querySelector('.msg-copy-label');
  if (ok) {
    buttonEl.dataset.copied = 'true';
    if (useEl) useEl.setAttribute('href', '#i-check-mark');
    playClipboardMotion(buttonEl.querySelector('svg'));
  } else {
    delete buttonEl.dataset.copied;
    if (useEl) useEl.setAttribute('href', '#i-copy');
  }
  setText(label, ok ? 'Copiado' : 'Reintentar');
  buttonEl.setAttribute('aria-label', ok ? 'Respuesta copiada' : 'Reintentar copiar respuesta');
  buttonEl._copyTimer = setTimeout(() => {
    delete buttonEl.dataset.copied;
    if (useEl) useEl.setAttribute('href', '#i-copy');
    setText(label, 'Copiar');
    buttonEl.setAttribute('aria-label', 'Copiar respuesta');
  }, 1300);
}

function createReplyProgress() {
  const details = document.createElement('details');
  details.className = 'msg-process';
  details.hidden = true;
  const summary = document.createElement('summary');
  const indicator = document.createElement('i');
  indicator.className = 'msg-process-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  const label = document.createElement('strong');
  label.textContent = 'Proceso';
  const current = document.createElement('span');
  current.className = 'msg-process-current';
  const list = document.createElement('ol');
  list.className = 'msg-process-list';
  summary.append(indicator, label, current, createSvgIcon('#i-chevron', 'msg-process-chevron'));
  details.append(summary, list);
  return details;
}

function renderReplyProgress(node, message, streaming) {
  const progress = node.querySelector('.msg-process');
  const steps = Array.isArray(message.steps)
    ? message.steps.slice(-8).filter(step => typeof step === 'string' && step.trim()).map(step => step.trim().slice(0, 120))
    : [];
  if (!steps.length && streaming) steps.push(message.activity || (message.text ? 'Recibiendo respuesta' : 'Esperando al proveedor'));
  progress.hidden = !steps.length;
  if (progress.hidden) return;
  const signature = steps.join('\n');
  if (renderedSteps.get(progress) === signature) return;
  renderedSteps.set(progress, signature);
  setText(progress.querySelector('.msg-process-current'), steps.at(-1));
  progress.querySelector('.msg-process-list').replaceChildren(...steps.map(step => {
    const item = document.createElement('li');
    item.textContent = step;
    return item;
  }));
}

/** El elemento de un mensaje (lo crea la primera vez). */
function messageNode(message, withMotion) {
  let node = nodes.get(message.id);
  if (node) return node;
  node = document.createElement('div');
  node.className = `msg ${message.role === 'user' ? 'msg-user' : 'msg-ai'}`;
  node.dataset.id = message.id;
  if (message.role === 'user') {
    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    const reuse = document.createElement('button');
    reuse.type = 'button';
    reuse.className = 'msg-reuse';
    reuse.title = 'Insertar en el borrador';
    reuse.setAttribute('aria-label', 'Insertar mensaje en el borrador');
    reuse.append(createSvgIcon('#i-reuse', ''));
    reuse.addEventListener('click', () => {
      reuseMessage(message.id);
    });
    node.append(bubble, reuse);
    log.append(node);
  } else {
    const head = document.createElement('div');
    head.className = 'msg-head';
    const providerIcon = createSvgIcon('#i-gemini', 'msg-icon');
    const name = document.createElement('span');
    name.className = 'msg-name';
    const meta = document.createElement('span');
    meta.className = 'msg-meta';
    const phase = document.createElement('span');
    phase.className = 'msg-state';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'msg-copy';
    copyBtn.title = 'Copiar respuesta';
    copyBtn.setAttribute('aria-label', 'Copiar respuesta');
    copyBtn.hidden = true;
    const copyLabel = document.createElement('span');
    copyLabel.className = 'msg-copy-label';
    copyLabel.textContent = 'Copiar';
    copyBtn.append(createSvgIcon('#i-copy', ''), copyLabel);
    copyBtn.addEventListener('click', () => copyReply(message.id, copyBtn));
    head.append(providerIcon, name, meta, phase, copyBtn);

    const body = document.createElement('div');
    body.className = 'msg-body';
    const thinking = document.createElement('span');
    thinking.className = 'msg-thinking activity-signal';
    thinking.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i++) thinking.append(document.createElement('i'));
    const status = document.createElement('div');
    status.className = 'msg-status';
    node.append(head, createReplyProgress(), thinking, body, status);
    // Con "Ambos", las respuestas del mismo mensaje van juntas, lado a lado.
    const group = message.group || message.id;
    let pair = pairs.get(group);
    if (!pair) {
      pair = document.createElement('div');
      pair.className = 'msg-pair';
      pair.dataset.group = group;
      pairs.set(group, pair);
      log.append(pair);
    }
    pair.append(node);
    pair.dataset.count = String(pair.children.length);
  }
  nodes.set(message.id, node);
  if (withMotion) animateChat(node, [{ opacity: 0, translate: '0 7px', scale: .985 }, { opacity: 1, translate: '0 0', scale: 1 }]);
  return node;
}

function renderMessage(message, withMotion = true) {
  const node = messageNode(message, withMotion);
  if (message.role === 'user') {
    setText(node.firstChild, message.text);
    // Premium · Michi te conoce: «Memoria actualizada» bajo tu mensaje.
    if (message.learned && !node.querySelector('.msg-learned')) {
      const learned = learnedNode(message.learned);
      if (learned) {
        node.dataset.learned = '';
        node.append(learned);
        // Llega cuando ya leías la respuesta: abre su hueco poco a poco y nada da un salto.
        if (withMotion) animateChat(learned, [
          { height: '0px', marginTop: '0px', paddingBlock: '0px', opacity: 0, translate: '0 -6px', overflow: 'hidden' },
          { opacity: 0, offset: .4, overflow: 'hidden' },
          { height: `${learned.offsetHeight}px`, opacity: 1, translate: '0 0', overflow: 'hidden' },
        ], 460);
      }
    }
    return;
  }
  const previousStatus = node.dataset.status;
  const streaming = message.status === 'streaming';
  if (node.dataset.provider !== message.provider) node.dataset.provider = message.provider;
  if (previousStatus !== message.status) {
    node.dataset.status = message.status;
    node.setAttribute('aria-busy', String(streaming));
  }
  const iconUse = node.querySelector('.msg-icon use');
  const expectedIcon = ICONS[message.provider] || '#i-w-ai';
  if (iconUse && iconUse.getAttribute('href') !== expectedIcon) iconUse.setAttribute('href', expectedIcon);

  setText(node.querySelector('.msg-name'), NAMES[message.provider] || 'IA');
  const cli = CLI_NAMES[message.cli] || '';
  const modelText = shortModel(message.model);
  setText(node.querySelector('.msg-meta'), [modelText, cli].filter(Boolean).join(' · '));
  const phase = node.querySelector('.msg-state');
  setText(phase, { streaming: 'En curso', done: 'Listo', cancelled: 'Detenida', error: 'Error' }[message.status] || '');
  node.querySelector('.msg-thinking').hidden = !streaming || Boolean(message.text);
  renderReplyProgress(node, message, streaming);
  if (previousStatus === 'streaming' && message.status !== previousStatus) {
    animateChat(phase, [{ opacity: 0, transform: 'translateY(3px)' }, { opacity: 1, transform: 'translateY(0)' }], 260);
  }
  if (previousStatus === 'streaming' && message.status === 'done') {
    animateChat(node.querySelector('.msg-icon'), [{ scale: '.8' }, { scale: '1.12', offset: .65 }, { scale: '1' }], 420);
  }

  const copyBtn = node.querySelector('.msg-copy');
  if (copyBtn) copyBtn.hidden = !message.text || streaming;

  const body = node.querySelector('.msg-body');
  // Mantiene un nodo de texto durante el stream y compone el Markdown al final.
  const before = renderedText.get(body);
  if (before !== message.text || (previousStatus === 'streaming') !== streaming) {
    const firstText = !before && Boolean(message.text);
    renderedText.set(body, message.text);
    if (streaming) setText(body, message.text);
    else body.replaceChildren(renderMarkdown(message.text));
    if (withMotion && firstText) animateChat(body, [{ opacity: 0, translate: '0 4px' }, { opacity: 1, translate: '0 0' }], 280);
  }
  const status = node.querySelector('.msg-status');
  const notes = [];
  if (message.note) notes.push(message.note);
  if (message.status === 'error') notes.push(message.error || 'No se pudo responder');
  if (message.status === 'cancelled' && !message.text) notes.push('La respuesta se detuvo antes de recibir texto.');
  setText(status, notes.join('\n'));
  status.title = message.errorDetail || '';
  status.hidden = notes.length === 0;
}

/** ¿Estás viendo el final de la conversación? (entonces seguimos bajando con lo nuevo) */
function isNearBottom() {
  return log.scrollHeight - log.scrollTop - log.clientHeight < 40;
}

function scrollToBottom() {
  savedScroll = null;
  log.scrollTop = log.scrollHeight;
}

function syncComposerEmpty() {
  const text = input.value.trim();
  const length = text.length + (attachment?.suffix.length || 0);
  form.dataset.empty = String(!text);
  sendButton.disabled = !state.chat.busy && (!text || submitting || readingFile || length > MAX_MESSAGE_CHARS
    || (state.chat.provider === 'local' && !localAiReady()));
  budgetEl.hidden = !attachment && length < 7200;
  budgetEl.dataset.exceeded = String(length > MAX_MESSAGE_CHARS);
  setText(budgetEl, `${length}/${MAX_MESSAGE_CHARS}`);
  const note = length > MAX_MESSAGE_CHARS ? ERRORS['too-long'] : composerNotice;
  const feedback = state.chat.busy ? 'Generando respuesta…' : (note || (attachment ? 'El archivo se envía con el mensaje.' : ''));
  setText(statusEl, feedback);
}

function renderAttachment() {
  attachmentEl.hidden = !attachment;
  setText(fileName, attachment?.name || '');
  fileName.title = attachment?.name || '';
  attachButton.disabled = state.chat.busy || submitting || readingFile;
  removeFile.disabled = state.chat.busy || submitting;
  const computer = $('chat-computer');
  if (computer) {
    const { provider, geminiCli, busy } = state.chat;
    const supported = provider === 'claude' || (provider === 'gemini' && geminiCli !== 'gemini');
    computer.disabled = busy || submitting || readingFile || !supported || Boolean(attachment);
    computer.closest('label').title = attachment
      ? 'Los archivos de texto se envían en modo chat.'
      : supported
        ? 'Usa tu computador cuando lo pidas. Detener: Ctrl+Alt+Esc.'
        : 'Elige Antigravity o Claude para usar el computador.';
  }
  syncComposerEmpty();
}

function renderComposer({ animateProvider = false } = {}) {
  const { busy, provider } = state.chat;
  aiEl.dataset.provider = provider;
  form.dataset.busy = String(busy);
  renderAttachment();
  renderLocalSetup();
  sendButton.setAttribute('aria-label', busy ? 'Parar' : 'Enviar');
  sendButton.title = busy ? 'Parar la respuesta' : 'Enviar (Enter)';
  input.placeholder = PLACEHOLDERS[provider] || PLACEHOLDERS.gemini;
  if (emptyCopy) setText(emptyCopy, provider === 'chatgpt' && state.chat.available?.codex === false
    ? (state.chat.accountOffered ? 'Conecta ChatGPT en Ajustes › Chat e IA.' : 'Configura Codex CLI y entra con tu cuenta de ChatGPT.')
    : provider === 'chatgpt' && state.chat.account ? 'Habla con ChatGPT o adjunta un archivo de texto.'
    : EMPTY_COPIES[provider] || EMPTY_COPIES.gemini);

  providerButtons.forEach((segment) => {
    const active = segment.dataset.provider === provider;
    segment.classList.toggle('is-active', active);
    segment.setAttribute('aria-checked', String(active));
    segment.tabIndex = active ? 0 : -1;
  });
  if (isChatVisible()) moveProviderIndicator(animateProvider);

  renderChatModels();
  const hasMessages = state.chat.messages.length > 0;
  empty.hidden = hasMessages;
  newButton.disabled = submitting || readingFile || (!hasMessages && !busy);
  copyConversation.disabled = busy || !hasMessages;
  const suggestNote = $('chat-suggest-note');
  if (suggestNote && !suggestNote.hidden) {
    suggestNote.disabled = busy || !state.chat.messages.some(message =>
      message.role === 'assistant' && message.status === 'done' && message.text?.trim());
  }
  form.setAttribute('aria-busy', String(busy));
  if (animateProvider && !empty.hidden && isChatVisible()) {
    animateChat(empty.querySelector('.ai-intelligence-mark'), [
      { opacity: .58, scale: '.74 1.03', rotate: '-21deg', translate: '0 4px' },
      { opacity: 1, scale: '1.09 .96', rotate: '7deg', translate: '0 -3px', offset: .52 },
      { opacity: 1, scale: 1, rotate: '0deg', translate: '0 0' },
    ], 555);
    animateChat(empty.querySelector('.chat-empty-copy'), [{ opacity: .35, translate: '0 4px' }, { opacity: 1, translate: '0 0' }], 280);
  }
  syncStreamingBeat();
}

/** Para la mascota y el resumen de Inicio, alcanza con el inicio y el fin. */
export function onChatBusyChange(listener) {
  busyListeners.push(listener);
}

function setBusy(busy) {
  if (state.chat.busy === busy) return false;
  state.chat.busy = busy;
  aiEl.dataset.chatBusy = String(busy);
  syncBackdrop();
  for (const listener of busyListeners) listener();
  return true;
}

function flushMessages(updateComposer) {
  let follow = isNearBottom();
  for (const message of pendingMessages.values()) {
    renderMessage(message);
    if (message.role === 'user') follow = true;
  }
  pendingMessages.clear();
  if (updateComposer) renderComposer();
  if (follow) scrollToBottom();
}

function clearRenderedMessages() {
  for (const effect of [...chatAnimations]) effect.cancel();
  nodes.clear();
  pairs.clear();
  pendingMessages.clear();
  log.replaceChildren();
}

function releaseLog() {
  releaseTimer = null;
  if (isChatVisible()) return;
  clearRenderedMessages();
  logReleased = true;
}

function restoreLog() {
  logReleased = false;
  for (const message of state.chat.messages) renderMessage(message, false);
  renderComposer();
  if (savedScroll === null) scrollToBottom();
  else log.scrollTop = savedScroll;
  if (nodes.size) animateChat(log, [{ opacity: .35, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], 260);
}

/** El estado sigue al stream. El DOM se actualiza solo mientras Chat se ve. */
function onUpdate({ message, busy } = {}) {
  if (!message?.id) return;
  const busyChanged = setBusy(busy === true);
  if (message.quick) {
    if (busyChanged && isChatVisible()) renderComposer();
    return;
  }
  const index = state.chat.messages.findIndex((item) => item.id === message.id);
  const previous = state.chat.messages[index];
  if (index === -1) {
    state.chat.messages.push(message);
    if (state.chat.messages.length > MESSAGE_LIMIT) {
      const removed = state.chat.messages.shift();
      const node = nodes.get(removed.id);
      const group = removed.group || removed.id;
      const pair = removed.role === 'assistant' ? pairs.get(group) : null;
      node?.remove();
      if (pair?.children.length) pair.dataset.count = String(pair.children.length);
      else if (pair) { pair.remove(); pairs.delete(group); }
      nodes.delete(removed.id);
      pendingMessages.delete(removed.id);
    }
  } else state.chat.messages[index] = message;
  if (message.computer && message.role === 'assistant' && !state.isExpanded && previous?.status !== message.status &&
      ['done', 'error'].includes(message.status)) {
    const failed = message.status === 'error';
    const detail = (failed ? message.error : message.text)?.replace(/\s+/g, ' ').trim() || '';
    showComputerOutcome({
      outcomeState: failed ? 'error' : 'done',
      provider: message.provider,
      title: failed ? 'No se pudo completar' : 'Listo en tu equipo',
      detail: detail.length > 82 ? `${detail.slice(0, 81)}…` : detail,
      actionLabel: failed ? 'Ver detalle' : 'Ver respuesta',
      durationMs: failed ? 9000 : 6000,
      onAction: () => window.notch.chat.open(),
    });
  }
  if (logReleased) {
    if (index === -1 && message.role === 'user') savedScroll = null;
    if (isChatVisible()) restoreLog();
    return;
  }
  pendingMessages.set(message.id, message);
  if (isChatVisible()) flushMessages(busyChanged || index === -1);
}

function resetLog() {
  clearTimeout(releaseTimer);
  releaseTimer = null;
  state.chat.messages = [];
  clearRenderedMessages();
  savedScroll = null;
  logReleased = false;
  composerNotice = '';
  sendFailed = false;
}

function onClear() {
  resetLog();
  setBusy(false);
  renderComposer();
}

/** Al arrancar: la conversación que hubiera (si recargas la página) y lo elegido. */
export function loadChat(initial) {
  if (!initial) return;
  state.chat.provider = initial.provider || state.chat.provider;
  state.chat.claudeModel = initial.claudeModel || state.chat.claudeModel;
  state.chat.geminiCli = initial.geminiCli || state.chat.geminiCli || 'auto';
  state.chat.geminiModel = initial.geminiModel ?? state.chat.geminiModel ?? '';
  if (initial.available) state.chat.available = initial.available;
  state.chat.models = initial.models;
  state.chat.account = initial.account === true;
  state.chat.accountOffered = initial.accountOffered === true;
  resetLog();
  state.chat.messages = (initial.messages || []).filter(message => !message.quick).slice(-MESSAGE_LIMIT);
  setBusy(initial.busy === true);
  logReleased = state.chat.messages.length > 0;
  if (isChatVisible() && logReleased) restoreLog();
  else renderComposer();
}

/** settings.json cambió (p. ej. lo editaste a mano): el selector lo refleja. */
export function applyChatSettings() {
  if (state.chat.busy) return;
  state.chat.provider = state.settings.chatProvider || state.chat.provider;
  state.chat.claudeModel = state.settings.claudeModel || state.chat.claudeModel;
  state.chat.geminiCli = state.settings.geminiCli || state.chat.geminiCli || 'auto';
  state.chat.geminiModel = state.settings.geminiModel ?? state.chat.geminiModel ?? '';
  renderComposer();
}

// -----------------------------------------------------------------------------
// Escribir y mandar
// -----------------------------------------------------------------------------

/** El cuadro crece con el texto (hasta 4 líneas) sin mostrar barra vertical antes de tiempo. */
function autosize() {
  input.style.height = 'auto';
  const lineHeight = parseFloat(getComputedStyle(input).lineHeight) || 18;
  const maxHeight = lineHeight * MAX_INPUT_LINES + 10;
  const needed = input.scrollHeight;
  input.style.height = `${Math.min(needed, maxHeight)}px`;
  input.style.overflowY = needed > maxHeight + 2 ? 'auto' : 'hidden';
}

/** Vuelve a poner uno de tus mensajes en el cuadro de escribir (sin «Usar mi PC»). */
export function reuseMessage(id) {
  const original = state.chat.messages.find((item) => item.id === id);
  if (!original) return;
  const computer = $('chat-computer');
  if (computer) computer.checked = false;
  insertDraft(original.text);
}

/** Lo que el cuadro de escribir está avisando, para la conversación dibujada (michi-charla.js). */
export function composerView() {
  const length = input.value.trim().length + (attachment?.suffix.length || 0);
  return {
    notice: length > MAX_MESSAGE_CHARS ? ERRORS['too-long'] : composerNotice,
    failed: sendFailed || length > MAX_MESSAGE_CHARS,
    file: attachment?.name || '',
    budget: length >= 7200 || attachment ? `${length}/${MAX_MESSAGE_CHARS}` : '',
    locked: state.chat.busy || submitting || readingFile,
    canSend: state.chat.busy || !sendButton.disabled,
  };
}

function insertDraft(text) {
  const newDraft = input.value ? `${input.value}\n\n${text}` : text;
  if (newDraft.length + (attachment?.suffix.length || 0) > MAX_MESSAGE_CHARS) {
    composerNotice = 'El mensaje no cabe en el borrador actual.';
    syncComposerEmpty();
    return;
  }
  input.value = newDraft;
  composerNotice = '';
  sendFailed = false;
  syncComposerEmpty();
  autosize();
  input.focus({ preventScroll: true });
  input.setSelectionRange(newDraft.length, newDraft.length);
}

async function attachText(file) {
  if (!file || readingFile || submitting || state.chat.busy) return;
  if (!TEXT_FILE.test(file.name) || file.size > MAX_MESSAGE_CHARS * 4) {
    composerNotice = 'Elige un archivo de texto de hasta 8.000 caracteres.';
    syncComposerEmpty();
    return;
  }
  readingFile = true;
  renderAttachment();
  try {
    const text = (await file.text()).trim();
    const name = file.name.replace(/[\r\n]/g, ' ');
    const suffix = `\n\nArchivo: ${name}\n---\n${text}\n---`;
    if (!text || text.includes('\0') || suffix.length >= MAX_MESSAGE_CHARS) {
      composerNotice = 'El archivo debe contener texto que quepa en el mensaje.';
    } else {
      attachment = { name, suffix };
      composerNotice = '';
      sendFailed = false;
    }
  } catch {
    composerNotice = 'No se pudo leer el archivo.';
  } finally {
    readingFile = false;
    renderComposer();
  }
}

async function submit() {
  if (state.chat.busy) {
    window.notch.chat.cancel();
    return;
  }
  if (submitting || readingFile) return;
  if (state.chat.provider === 'local' && !localAiReady()) return;
  const draft = input.value;
  if (!draft.trim()) return;
  stopTyping();
  const text = draft.trim() + (attachment?.suffix || '');
  if (text.length > MAX_MESSAGE_CHARS) return;
  const computerChoice = $('chat-computer');
  const useComputer = computerChoice?.checked === true && !computerChoice.disabled && !attachment;
  composerNotice = '';
  sendFailed = false;
  submitting = true;
  renderComposer();
  let result;
  try {
    result = await window.notch.chat.send(text, {
      provider: state.chat.provider,
      claudeModel: state.chat.claudeModel,
      geminiCli: state.chat.geminiCli,
      geminiModel: state.chat.geminiModel,
      computer: useComputer,
    });
  } catch {
    result = { ok: false };
  }
  submitting = false;
  if (result?.ok) {
    if (input.value === draft) input.value = '';
    attachment = null;
    autosize();
  } else {
    sendFailed = true;
    composerNotice = ERRORS[result?.error] || result?.error || 'No se pudo enviar el mensaje. Inténtalo de nuevo.';
  }
  renderComposer();
}

/**
 * Lo último que falló en el chat (null si no falló nada): el panel dibujado lo enseña ahí mismo.
 * `needsAgent`: falló porque «Usar mi PC» estaba encendido y esa IA no puede usarlo.
 */
export function chatFailure() {
  if (state.chat.busy || submitting) return null;
  if (sendFailed && composerNotice) return { id: 'send', message: composerNotice, retry: false, needsAgent: false };
  const messages = (state.chat.messages || []).filter(message => !message.quick);
  const asked = messages.findLastIndex(message => message.role === 'user');
  const replies = asked < 0 ? [] : messages.slice(asked + 1);
  if (!replies.length || replies.some(reply => reply.status !== 'error')) return null;
  return {
    id: replies[0].id,
    message: replies[0].error || 'No se pudo responder. Vuelve a intentarlo.',
    prompt: messages[asked].text || '',
    retry: Boolean(messages[asked].text),
    needsAgent: replies[0].errorCode === 'needs-agent',
    usage: replies[0].errorCode === 'usage', // límite de tu plan de ChatGPT
    connect: replies[0].errorCode === 'connect', // se arregla en Ajustes › Chat e IA
  };
}

/** «Reintentar»: vuelve a mandar tu último mensaje. Con `computer: false`, sin el control del equipo. */
export async function retryChat({ computer } = {}) {
  const failed = chatFailure();
  if (!failed?.retry || state.chat.busy || submitting) return;
  const choice = $('chat-computer');
  if (computer === false && choice?.checked) choice.click();
  submitting = true;
  composerNotice = '';
  sendFailed = false;
  let result;
  try {
    result = await window.notch.chat.send(failed.prompt, {
      provider: state.chat.provider,
      claudeModel: state.chat.claudeModel,
      geminiCli: state.chat.geminiCli,
      geminiModel: state.chat.geminiModel,
      computer: computer !== false && choice?.checked === true && !choice.disabled,
    });
  } catch {
    result = { ok: false };
  }
  submitting = false;
  if (!result?.ok) {
    sendFailed = true;
    composerNotice = ERRORS[result?.error] || result?.error || 'No se pudo enviar el mensaje. Inténtalo de nuevo.';
  }
  renderComposer();
}

/**
 * Premium · rellenar formularios: deja la petición escrita en el chat para que
 * la leas y la mandes tú. No la envía.
 */
export function prefillChat(text, { computer = false, notice = '' } = {}) {
  input.value = String(text || '').slice(0, MAX_MESSAGE_CHARS);
  const computerChoice = $('chat-computer');
  if (computerChoice && computer && !computerChoice.disabled) computerChoice.checked = true;
  composerNotice = notice;
  autosize();
  renderComposer();
  requestAnimationFrame(() => {
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
  });
}

/** Pone el cursor en el cuadro del chat (al abrir la página en modo Chat). */
export function focusChatInput() {
  requestAnimationFrame(() => {
    if (!isChatVisible()) return;
    // Keep arrow-key navigation in the tablist until the user enters the page.
    if (document.activeElement?.closest?.('#tabbar')) return;
    input.focus({ preventScroll: true });
  });
}

export function initChat() {
  initChatModels(() => renderComposer());
  renderLocalSetup = bindLocalSetup('chat-local-setup', () => state.chat.provider === 'local', () => renderComposer());
  log.addEventListener('scroll', () => {
    if (isChatVisible() && !logReleased) savedScroll = isNearBottom() ? null : log.scrollTop;
  }, { passive: true });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit();
  });
  input.addEventListener('keydown', (event) => {
    // Enter envía el borrador. Durante una respuesta, solo el botón Detener cancela.
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!state.chat.busy) submit();
    }
  });
  input.addEventListener('pointerdown', () => {
    if (state.chat.provider === 'local' && !state.chat.busy) announceOpening();
  });
  input.addEventListener('input', () => {
    if (state.chat.provider === 'local') announceTyping(input.value);
    composerNotice = '';
    sendFailed = false;
    syncComposerEmpty();
    autosize();
  });
  providerButtons.forEach((segment) => {
    segment.addEventListener('click', () => {
      state.chat.provider = segment.dataset.provider;
      renderComposer({ animateProvider: true });
      input.focus({ preventScroll: true });
    });
  });
  providerEl.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const index = providerButtons.findIndex(button => button.dataset.provider === state.chat.provider);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? providerButtons.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + providerButtons.length) % providerButtons.length;
    state.chat.provider = providerButtons[next].dataset.provider;
    renderComposer({ animateProvider: true });
    providerButtons[next].focus({ preventScroll: true });
  });
  empty.querySelectorAll('.chat-chip').forEach((chip) => {
    chip.addEventListener('click', () => insertDraft(chip.dataset.prompt || ''));
  });
  attachButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    attachText(file);
  });
  removeFile.addEventListener('click', () => {
    attachment = null;
    composerNotice = '';
    sendFailed = false;
    renderAttachment();
    attachButton.focus({ preventScroll: true });
  });
  copyConversation.addEventListener('click', async () => {
    const conversation = state.chat.messages.filter((message) => message.text)
      .map((message) => `${message.role === 'user' ? 'Tú' : (NAMES[message.provider] || 'IA')}\n${message.text}`)
      .join('\n\n');
    if (!conversation) return;
    try {
      await navigator.clipboard.writeText(conversation);
      composerNotice = 'Conversación copiada.';
      playClipboardMotion(copyConversation.querySelector('svg'));
    } catch {
      composerNotice = 'No se pudo copiar la conversación.';
    }
    syncComposerEmpty();
  });
  newButton.addEventListener('click', () => {
    attachment = null;
    renderAttachment();
    window.notch.chat.clear();
    input.focus({ preventScroll: true });
  });

  autosize();
  window.notch.chat.onUpdate(onUpdate);
  // conectaste o desconectaste una IA en Ajustes: lo que se puede elegir cambia sin reiniciar
  window.notch.ia?.onChange((ia) => {
    state.chat.available = ia.available;
    state.chat.models = ia.models;
    state.chat.account = ia.chatgpt?.step === 'on';
    renderComposer();
  });
  window.notch.chat.onClear(onClear);
  window.notch.chat.onRestore?.(loadChat);
  document.addEventListener('visibilitychange', syncChatVisibility);
  const motionObserver = new MutationObserver(syncChatVisibility);
  motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
  window.notch.onFullscreenChange?.((hidden) => { fullscreenHidden = hidden; syncChatVisibility(); });
  window.notch.onPausedChange?.((paused) => { appPaused = paused; syncChatVisibility(); });
  renderComposer();
}
