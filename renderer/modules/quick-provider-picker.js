// =============================================================================
//  renderer/modules/quick-provider-picker.js — Selector de IA de la IA rápida
// -----------------------------------------------------------------------------
//  Cambia el <select> nativo (su lista de Windows se veía fuera de lugar) por un
//  botón con el logo y el nombre de la IA que abre tarjetas dentro de la isla.
//  El <select id="ai-quick-provider"> sigue siendo la fuente de verdad: lo lee
//  ai-quick.js y aquí solo se cambia su valor y se emite su evento "change".
//  La idea del botón con el modelo que abre fichas de proveedor viene de Cou Cou
//  (MIT, ver THIRD_PARTY_NOTICES.md); el código y los textos son propios.
// =============================================================================

import { state } from './state.js';

const PROVIDERS = {
  auto: { icon: 'i-nav-ai', hint: 'Elige la mejor por ti' },
  gemini: { icon: 'i-gemini', hint: 'Rápida y ve tu pantalla' },
  claude: { icon: 'i-claude', hint: 'Piensa con calma' },
  chatgpt: { icon: 'i-openai', hint: 'Codex, solo texto' },
  local: { icon: 'i-monitor', hint: 'Gratis y sin internet' },
  both: { icon: ['i-gemini', 'i-claude'], hint: 'Las dos a la vez' },
};
const SVG = 'http://www.w3.org/2000/svg';
const CLOSE_MS = 170;

let selectEl;
let triggerEl;
let menuEl;
let viewEl;
let closeTimer = 0;

function glyph(ids, className) {
  const wrap = document.createElement('span');
  wrap.className = className;
  wrap.setAttribute('aria-hidden', 'true');
  for (const id of [].concat(ids)) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const use = document.createElementNS(SVG, 'use');
    use.setAttribute('href', `#${id}`);
    svg.append(use);
    wrap.append(svg);
  }
  return wrap;
}

function options() {
  return [...(menuEl?.querySelectorAll('.quick-provider-option') || [])];
}

function visibleOptions() {
  return options().filter(option => !option.hidden && !option.disabled);
}

export function isQuickProviderMenuOpen() {
  return Boolean(menuEl && !menuEl.hidden && menuEl.dataset.open === 'true');
}

/** Copia del <select> lo que se ve: IA elegida, opciones ocultas y bloqueo. */
export function syncQuickProviderPicker() {
  if (!selectEl || !triggerEl || !menuEl) return;
  const value = selectEl.value || 'auto';
  const current = [...selectEl.options].find(option => option.value === value);
  const label = current?.textContent?.trim() || 'Automático';
  triggerEl.dataset.provider = value;
  triggerEl.querySelector('.quick-provider-trigger-name').textContent = label;
  const logo = triggerEl.querySelector('.quick-provider-trigger-logo');
  const fresh = glyph(PROVIDERS[value]?.icon || PROVIDERS.auto.icon, 'quick-provider-trigger-logo');
  fresh.dataset.provider = value;
  logo.replaceWith(fresh);
  triggerEl.setAttribute('aria-label', `IA rápida: ${label}. Cambiar de IA`);
  triggerEl.title = 'Elegir la IA';
  triggerEl.disabled = selectEl.disabled;
  if (selectEl.disabled && isQuickProviderMenuOpen()) closeMenu({ focus: false });
  for (const button of options()) {
    if (button.dataset.value === 'chatgpt') button.querySelector('small').textContent = state.chat.account ? 'Con tu plan' : PROVIDERS.chatgpt.hint;
    const source = [...selectEl.options].find(option => option.value === button.dataset.value);
    button.hidden = !source || source.hidden || source.disabled;
    const selected = button.dataset.value === value;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  }
}

function openMenu() {
  if (!menuEl || triggerEl.disabled) return;
  clearTimeout(closeTimer);
  syncQuickProviderPicker();
  menuEl.hidden = false;
  triggerEl.setAttribute('aria-expanded', 'true');
  viewEl?.setAttribute('data-provider-menu', 'open');
  // Un fotograma con el menú ya en el árbol para que la entrada se anime.
  requestAnimationFrame(() => {
    menuEl.dataset.open = 'true';
    const target = visibleOptions().find(option => option.getAttribute('aria-selected') === 'true') || visibleOptions()[0];
    target?.focus({ preventScroll: true });
  });
}

function closeMenu({ focus = true } = {}) {
  if (!menuEl || menuEl.hidden) return;
  menuEl.dataset.open = 'false';
  triggerEl.setAttribute('aria-expanded', 'false');
  viewEl?.removeAttribute('data-provider-menu');
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => { if (menuEl.dataset.open !== 'true') menuEl.hidden = true; }, CLOSE_MS);
  if (focus) triggerEl.focus({ preventScroll: true });
}

function choose(value) {
  if (!selectEl) return;
  if (selectEl.value !== value) {
    selectEl.value = value;
    selectEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  syncQuickProviderPicker();
  closeMenu();
}

function moveFocus(from, step) {
  const list = visibleOptions();
  if (!list.length) return;
  const index = Math.max(0, list.indexOf(from));
  const next = list[(index + step + list.length) % list.length];
  next.focus({ preventScroll: true });
}

function onMenuKey(event) {
  if (!isQuickProviderMenuOpen()) return;
  const columns = 3;
  const keys = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns };
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeMenu();
  } else if (event.key === 'Tab') {
    closeMenu({ focus: false });
  } else if (keys[event.key]) {
    event.preventDefault();
    event.stopPropagation();
    moveFocus(document.activeElement, keys[event.key]);
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    const list = visibleOptions();
    list[event.key === 'Home' ? 0 : list.length - 1]?.focus({ preventScroll: true });
  }
}

export function initQuickProviderPicker() {
  selectEl = document.getElementById('ai-quick-provider');
  viewEl = document.getElementById('ai-input-view');
  const host = selectEl?.closest('.ai-input-models');
  if (!selectEl || !viewEl || !host || document.getElementById('ai-quick-provider-trigger')) return;

  selectEl.hidden = true;
  selectEl.tabIndex = -1;
  selectEl.setAttribute('aria-hidden', 'true');

  triggerEl = document.createElement('button');
  triggerEl.type = 'button';
  triggerEl.id = 'ai-quick-provider-trigger';
  triggerEl.className = 'quick-provider-trigger';
  triggerEl.setAttribute('aria-haspopup', 'listbox');
  triggerEl.setAttribute('aria-expanded', 'false');
  triggerEl.setAttribute('aria-controls', 'ai-quick-provider-menu');
  const name = document.createElement('span');
  name.className = 'quick-provider-trigger-name';
  triggerEl.append(glyph(PROVIDERS.auto.icon, 'quick-provider-trigger-logo'), name, glyph('i-chevron', 'quick-provider-trigger-chevron'));
  selectEl.after(triggerEl);

  menuEl = document.createElement('div');
  menuEl.id = 'ai-quick-provider-menu';
  menuEl.className = 'quick-provider-menu';
  menuEl.setAttribute('role', 'listbox');
  menuEl.setAttribute('aria-label', 'Elige la IA');
  menuEl.hidden = true;
  menuEl.dataset.open = 'false';
  for (const source of selectEl.options) {
    const info = PROVIDERS[source.value] || PROVIDERS.auto;
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'quick-provider-option';
    option.dataset.value = source.value;
    option.setAttribute('role', 'option');
    const copy = document.createElement('span');
    copy.className = 'quick-provider-copy';
    const title = document.createElement('strong');
    title.textContent = source.textContent.trim();
    const hint = document.createElement('small');
    hint.textContent = info.hint;
    copy.append(title, hint);
    const logo = glyph(info.icon, 'quick-provider-logo');
    logo.dataset.provider = source.value;
    option.append(logo, copy, glyph('i-check-mark', 'quick-provider-check'));
    option.addEventListener('click', () => choose(source.value));
    menuEl.append(option);
  }
  viewEl.append(menuEl);

  triggerEl.addEventListener('click', () => (isQuickProviderMenuOpen() ? closeMenu() : openMenu()));
  triggerEl.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' && !isQuickProviderMenuOpen()) { event.preventDefault(); openMenu(); }
    else if (event.key === 'Escape' && isQuickProviderMenuOpen()) { event.preventDefault(); event.stopPropagation(); closeMenu(); }
  });
  menuEl.addEventListener('keydown', onMenuKey);
  document.addEventListener('pointerdown', (event) => {
    if (!isQuickProviderMenuOpen()) return;
    if (menuEl.contains(event.target) || triggerEl.contains(event.target)) return;
    closeMenu({ focus: false });
  }, true);
  selectEl.addEventListener('change', syncQuickProviderPicker);
  // ai-quick.js cambia el valor o lo bloquea sin evento: al cambiar de modo,
  // de proveedor activo o de fase (trabajando) marca la vista; eso basta.
  new MutationObserver(() => {
    syncQuickProviderPicker();
    if (viewEl.dataset.mode !== 'ask' && viewEl.dataset.mode !== 'translate') closeMenu({ focus: false });
  }).observe(viewEl, { attributes: true, attributeFilter: ['data-mode', 'data-provider', 'data-phase'] });
  new MutationObserver(syncQuickProviderPicker).observe(selectEl, { attributes: true, attributeFilter: ['disabled'] });
  syncQuickProviderPicker();
}
