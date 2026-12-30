// Selector de modelos configurados y estado de la conexión con Codex.
import { CLAUDE_NAMES, geminiName, geminiPicks } from '../modelos.js';
import { $, animate, cssEasing, getMotionScale, setText, shortModel } from './utils.js';
import { state } from './state.js';
import { onPanelChange } from './panel.js';
import { onTabChange } from './tabs.js';
import { localAiName } from './local-ai.js';

const trigger = $('chat-model-trigger');
const current = $('chat-model-current');
const menu = $('chat-model-menu');
const title = $('chat-model-menu-title');
const closeButton = $('chat-model-menu-close');
const claudeOptions = [...document.querySelectorAll('[data-claude-model]')];
const geminiOptions = $('chat-gemini-models');
const customForm = $('chat-gemini-model-form');
const customInput = $('chat-gemini-model-id');
const customApply = customForm.querySelector('button');
const customError = $('chat-gemini-model-error');
const backend = $('chat-model-gemini');
const MODEL_ID = /^[A-Za-z0-9._:-]{1,60}$/;
const SVG_NS = 'http://www.w3.org/2000/svg';
let changed = () => {};
let previousProvider = '';
let currentSignature = '';
let choicesSignature = '';
let recentGemini = [];
let entrance = null;

function icon(href) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', href);
  svg.append(use);
  return svg;
}

const claudeNames = () => state.chat.models?.claude || CLAUDE_NAMES;
function geminiModel() { return state.chat.geminiModel || state.settings.geminiModel || ''; }

function clearError() {
  customError.hidden = true;
  customInput.removeAttribute('aria-invalid');
  customInput.removeAttribute('aria-describedby');
}

export function closeChatModels({ focus = false } = {}) {
  if (menu.hidden) return;
  menu.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  entrance?.cancel();
  entrance = null;
  if (focus) trigger.focus({ preventScroll: true });
}

function openMenu() {
  renderChatModels();
  menu.hidden = false;
  trigger.setAttribute('aria-expanded', 'true');
  customInput.value = geminiModel();
  customApply.disabled = customInput.disabled || !customInput.value.trim();
  clearError();
  entrance?.cancel();
  entrance = animate(menu, [
    { opacity: 0, transform: 'translateY(-5px) scale(0.975)' },
    { opacity: 1, transform: 'translateY(0) scale(1)' },
  ], { duration: 260 * getMotionScale(), easing: cssEasing('--ease-out') });
  const selected = [...menu.querySelectorAll('[role="radio"][aria-checked="true"]')].find(item => !item.disabled && !item.closest('[hidden]') && getComputedStyle(item.closest('.model-section')).display !== 'none');
  (selected || closeButton).focus({ preventScroll: true });
}

function finishSelection(provider) {
  changed();
  if (state.chat.provider !== 'both') closeChatModels({ focus: true });
  else {
    const group = provider === 'claude' ? $('chat-claude-models') : geminiOptions;
    group.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
  }
}

function selectGemini(value) {
  if (!MODEL_ID.test(value)) return;
  state.chat.geminiModel = value;
  customInput.value = value;
  clearError();
  finishSelection('gemini');
}

function renderCurrent() {
  const provider = state.chat.provider;
  const claudeName = claudeNames()[state.chat.claudeModel] || 'Sonnet';
  const geminiName = shortModel(geminiModel()) || 'Gemini automático';
  const signature = `${provider}|${provider === 'local' ? localAiName() : ''}|${claudeName}|${geminiName}|${state.chat.account === true}`;
  if (signature === currentSignature) return;
  currentSignature = signature;
  const parts = [];
  for (const source of provider === 'both' ? ['claude', 'gemini'] : [provider]) {
    const part = document.createElement('span');
    part.className = `model-current-part is-${source}`;
    const label = document.createElement('span');
    label.textContent = source === 'local' ? localAiName() : source === 'claude' ? claudeName : source === 'chatgpt' ? (state.chat.account ? 'ChatGPT' : 'Codex CLI')
      : provider === 'both' ? geminiName.replace(/^Gemini\s+| · .*$/gi, '') : geminiName;
    part.append(icon({ claude: '#i-claude', chatgpt: '#i-openai', gemini: '#i-gemini', local: '#i-monitor' }[source]), label);
    parts.push(part);
  }
  current.replaceChildren(...parts);
  if (provider === 'local') {
    trigger.title = `Modelo local ${localAiName()}`;
    setText($('model-local-title'), localAiName());
    trigger.setAttribute('aria-label', trigger.title);
    return;
  }
  if (provider === 'chatgpt') {
    trigger.title = 'Conexión de ChatGPT';
    trigger.setAttribute('aria-label', trigger.title);
    return;
  }
  const description = provider === 'both' ? `Claude ${claudeName} y ${geminiName}` : provider === 'claude' ? `Claude ${claudeName}` : geminiName;
  trigger.title = `Elegir modelos: ${description}`;
  trigger.setAttribute('aria-label', `Elegir modelos: ${description}`);
}

function renderGeminiOptions(unavailable) {
  const value = geminiModel();
  if (MODEL_ID.test(value) && !recentGemini.includes(value)) recentGemini = [...recentGemini, value].slice(-3);
  const ids = [...new Set([...geminiPicks(state.chat.models?.gemini), state.settings.geminiModel, ...recentGemini, value])].filter(id => MODEL_ID.test(id || ''));
  const signature = ids.join('|');
  if (signature !== choicesSignature) {
    choicesSignature = signature;
    geminiOptions.replaceChildren(...ids.map(id => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'model-option';
      option.dataset.geminiModel = id;
      option.setAttribute('role', 'radio');
      option.title = id;
      const name = document.createElement('span');
      name.textContent = geminiName(id) || shortModel(id) || id;
      option.append(name, icon('#i-check-mark'));
      option.addEventListener('click', () => selectGemini(id));
      return option;
    }));
  }
  for (const option of geminiOptions.children) {
    const selected = option.dataset.geminiModel === value;
    option.setAttribute('aria-checked', String(selected));
    option.tabIndex = selected ? 0 : -1;
    option.disabled = unavailable;
  }
  geminiOptions.hidden = !ids.length;
}

export function renderChatModels() {
  if (previousProvider && previousProvider !== state.chat.provider) closeChatModels();
  previousProvider = state.chat.provider;
  menu.dataset.provider = state.chat.provider;
  setText(title, { both: 'Elige tus modelos', claude: 'Modelo de Claude', chatgpt: 'Conexión de ChatGPT', local: 'IA local' }[state.chat.provider] || 'Modelo de Gemini');
  renderCurrent();
  const available = state.chat.available;
  const noClaude = available ? !available.claude : false;
  const noGemini = available ? !available.agy && !available.gemini : false;
  for (const option of claudeOptions) {
    const selected = option.dataset.claudeModel === (state.chat.claudeModel || 'sonnet');
    option.setAttribute('aria-checked', String(selected));
    option.tabIndex = selected ? 0 : -1;
    option.disabled = noClaude;
    const label = option.querySelector?.('span');
    if (label) setText(label, claudeNames()[option.dataset.claudeModel]);
  }
  $('chat-claude-unavailable').hidden = !noClaude;
  $('chat-gemini-unavailable').hidden = !noGemini;
  const codexUnavailable = $('chat-codex-unavailable');
  if (codexUnavailable) codexUnavailable.hidden = available?.codex !== false;
  const viaAccount = state.chat.account === true;
  if ($('chat-chatgpt-via')) setText($('chat-chatgpt-via'), viaAccount ? 'Tu cuenta' : 'Codex CLI');
  if ($('chat-chatgpt-how')) setText($('chat-chatgpt-how'), viaAccount ? 'Conectado con tu plan de ChatGPT. Se cambia en Ajustes › Chat e IA.' : 'Codex elige el modelo automáticamente. Inicia sesión en Codex con tu cuenta de ChatGPT.');
  renderGeminiOptions(noGemini);
  customInput.disabled = noGemini;
  customApply.disabled = noGemini || !customInput.value.trim();
  backend.disabled = noGemini;
  if (available) for (const option of backend.options) {
    option.disabled = option.value === 'auto' ? noGemini : !available[option.value];
  }
  backend.value = state.chat.geminiCli || 'auto';
}

export function initChatModels(onChange) {
  changed = onChange;
  trigger.addEventListener('click', () => menu.hidden ? openMenu() : closeChatModels({ focus: true }));
  trigger.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown') return;
    event.preventDefault(); event.stopPropagation(); openMenu();
  });
  closeButton.addEventListener('click', () => closeChatModels({ focus: true }));
  for (const option of claudeOptions) option.addEventListener('click', () => {
    state.chat.claudeModel = option.dataset.claudeModel;
    finishSelection('claude');
  });
  customForm.addEventListener('submit', event => {
    event.preventDefault();
    const value = customInput.value.trim();
    if (!MODEL_ID.test(value)) {
      customError.textContent = 'Usa de 1 a 60 letras, números o los signos . _ : -';
      customError.hidden = false;
      customInput.setAttribute('aria-invalid', 'true');
      customInput.setAttribute('aria-describedby', customError.id);
      customInput.focus({ preventScroll: true });
      return;
    }
    selectGemini(value);
  });
  customInput.addEventListener('input', () => { clearError(); customApply.disabled = customInput.disabled || !customInput.value.trim(); });
  backend.addEventListener('change', () => { state.chat.geminiCli = backend.value; changed(); });
  document.addEventListener('pointerdown', event => {
    if (!menu.hidden && !menu.contains(event.target) && !trigger.contains(event.target)) closeChatModels();
  });
  document.addEventListener('keydown', event => {
    if (menu.hidden || event.key !== 'Escape') return;
    event.preventDefault(); event.stopPropagation(); closeChatModels({ focus: true });
  }, true);
  menu.addEventListener('keydown', event => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.stopPropagation();
    const radio = event.target.closest('[role="radio"]');
    if (!radio) return;
    event.preventDefault();
    const options = [...radio.parentElement.querySelectorAll('[role="radio"]:not(:disabled)')];
    const index = options.indexOf(radio);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
      : (index + (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1) + options.length) % options.length;
    const selected = options[next];
    if (!selected) return;
    if (selected.dataset.claudeModel) state.chat.claudeModel = selected.dataset.claudeModel;
    else {
      state.chat.geminiModel = selected.dataset.geminiModel;
      customInput.value = selected.dataset.geminiModel;
      clearError();
    }
    changed();
    selected.focus({ preventScroll: true });
  });
  menu.addEventListener('focusout', event => {
    // Durante focusout, Chromium deja activeElement en <body> antes de enfocar
    // la siguiente opción. relatedTarget indica el destino real del foco.
    const next = event.relatedTarget;
    if (!menu.hidden && next && !menu.contains(next) && next !== trigger) closeChatModels();
  });
  onPanelChange(expanded => { if (!expanded) closeChatModels(); });
  onTabChange(() => closeChatModels());
  document.addEventListener('visibilitychange', () => { if (document.hidden) closeChatModels(); });
  window.notch.onFullscreenChange?.(hidden => { if (hidden) closeChatModels(); });
  window.notch.onPausedChange?.(paused => { if (paused) closeChatModels(); });
  new MutationObserver(() => { if (!getMotionScale()) entrance?.cancel(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
}
