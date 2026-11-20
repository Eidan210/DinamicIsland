// =============================================================================
//  renderer/modules/tabs.js — Las páginas del panel
// -----------------------------------------------------------------------------
//  Home, Música, IA, Focus, Portapapeles y Nota (Ctrl+Alt+1…6).
//  El fondo de la pestaña activa se desliza de una a otra, y las vistas se
//  cruzan con un fundido suave (la vieja sale, la nueva entra con un leve zoom).
//  Cada cambio se le cuenta a main.js: así sabe que, si pulsas el atajo de la
//  página que ya se ve, debe cerrar el panel.
// =============================================================================

import { $, animate, cssEasing, prettyAccelerator, getMotionScale, isMotionReduced } from './utils.js';
import { state } from './state.js';

// ⚠️ Mismos nombres y orden que PAGES en main/state.js y que index.html.
const TAB_ORDER = ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'];
const TAB_NAMES = {
  home: 'Inicio',
  music: 'Música',
  ai: 'IA',
  focus: 'Focus',
  agenda: 'Agenda',
  clipboard: 'Portapapeles',
  note: 'Nota',
  gaming: 'Gaming',
};

const panelEl = document.querySelector('.panel');
const tabbar = $('tabbar');
const tabIndicator = $('tab-indicator');
const tabButtons = document.querySelectorAll('.tab');
const tabListeners = [];
const COUCOU_PRIMARY_TABS = 5;

let currentTab = 'home';
let entering = null;
let leaving = null;
let outgoingView = null;

function stopTabMotion() {
  entering?.cancel();
  leaving?.cancel();
  outgoingView?.classList.remove('is-leaving');
  entering = leaving = outgoingView = null;
}

function getOrderedTabs() {
  const configured = typeof state !== 'undefined' && Array.isArray(state?.settings?.pageOrder)
    ? state.settings.pageOrder
    : [];
  const seen = new Set();
  const order = [];
  for (const item of configured) {
    if (TAB_ORDER.includes(item) && !seen.has(item)) {
      seen.add(item);
      order.push(item);
    }
  }
  for (const item of TAB_ORDER) {
    if (!seen.has(item)) {
      seen.add(item);
      order.push(item);
    }
  }
  return order;
}

function getHiddenTabsSet(order = getOrderedTabs()) {
  const raw = typeof state !== 'undefined' && Array.isArray(state?.settings?.hiddenPages)
    ? state.settings.hiddenPages
    : [];
  const hidden = new Set(raw.filter((item) => TAB_ORDER.includes(item)));
  if (hidden.size >= TAB_ORDER.length) {
    hidden.delete(order[0] || 'home');
  }
  return hidden;
}

export function getVisibleTabs() {
  const order = getOrderedTabs();
  const hidden = getHiddenTabsSet(order);
  const visible = order.filter((t) => !hidden.has(t));
  return visible.length > 0 ? visible : ['home'];
}

function getView(name) {
  return document.querySelector(`.view[data-view="${name}"]`);
}

/** La página que se ve ahora. */
export function getCurrentTab() {
  return currentTab;
}

/** Avisa a `listener(nueva, anterior)` cada vez que cambia la página. */
export function syncTallState() {
  const tab = getCurrentTab();
  const editing = document.getElementById('home')?.dataset?.editing === 'true';
  const tall = state.airpodsOpen || (tab === 'home' && editing) || ['ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'].includes(tab);
  const island = document.getElementById('island');
  const panel = document.querySelector('.panel');
  if (island) {
    island.dataset.tall = String(tall);
    island.dataset.viewTab = tab;
  }
  if (panel) panel.dataset.tall = String(tall);
}

export function onTabChange(listener) {
  tabListeners.push(listener);
}

export function showTab(name) {
  if (!TAB_ORDER.includes(name) || name === currentTab) return;

  tabButtons.forEach((button) => {
    const isActive = button.dataset.tab === name;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-selected', String(isActive));
    button.tabIndex = isActive ? 0 : -1;
  });
  moveTabIndicator(state.isExpanded);

  stopTabMotion();
  const previousTab = currentTab;
  currentTab = name;
  panelEl.dataset.tab = name; // p. ej. la página Música pinta el fondo con la carátula
  syncCoucouOverflow(getVisibleTabs());
  window.notch.setCurrentTab(name);
  const oldView = getView(previousTab);
  const newView = getView(name);
  // Outgoing views remain painted briefly, but must immediately stop accepting
  // keyboard input. Move focus only if it would otherwise be left behind.
  const restoreFocus = oldView.contains(document.activeElement)
    || [...tabButtons].some(button => button === document.activeElement);
  oldView.classList.remove('is-active');
  newView.classList.add('is-active');
  oldView.inert = true;
  oldView.setAttribute('aria-hidden', 'true');
  newView.inert = false;
  newView.setAttribute('aria-hidden', 'false');
  if (restoreFocus) {
    const activeTab = tabbar.querySelector(`.tab[data-tab="${name}"]`);
    if (activeTab?.classList?.contains?.('is-overflow')) $('coucou-more-btn')?.focus?.({ preventScroll: true });
    else activeTab?.focus?.({ preventScroll: true });
  }
  syncTallState();

  if (state.isExpanded && !isMotionReduced()) {
    const scale = getMotionScale();
    const enterEase = cssEasing('--ease-morph-tab') || 'cubic-bezier(0.22, 1, 0.36, 1)';
    const leaveEase = cssEasing('--ease-out') || 'ease-out';
    entering = animate(
      newView,
      [
        { opacity: 0.35, translate: '0 4px', scale: 0.996 },
        { opacity: 1, translate: '0 0', scale: 1 },
      ],
      { duration: Math.round(260 * scale), easing: enterEase, fill: 'backwards' }
    );
    leaving = animate(
      oldView,
      [
        { opacity: 0.65, translate: '0 0', visibility: 'visible' },
        { opacity: 0, translate: '0 -2px', visibility: 'visible' },
      ],
      { duration: Math.round(140 * scale), easing: leaveEase }
    );
    if (leaving) {
      outgoingView = oldView;
      oldView.classList.add('is-leaving');
      leaving.onfinish = () => {
        outgoingView = leaving = null;
        oldView.classList.remove('is-leaving');
      };
    }
  }

  tabListeners.forEach((listener) => listener(name, previousTab));
}

/** Pestaña siguiente (+1) o anterior (-1), dando la vuelta al llegar al final. */
export function showTabByOffset(offset) {
  const visible = getVisibleTabs();
  const currentIdx = Math.max(0, visible.indexOf(currentTab));
  const index = (currentIdx + offset + visible.length) % visible.length;
  showTab(visible[index]);
}

let indicatorStretch = null;

/**
 * Coloca el fondo deslizante debajo de la pestaña activa. Al cambiar de pestaña viaja como una
 * gota: primero se estira hasta abarcar las dos y luego suelta el extremo de atrás.
 */
export function moveTabIndicator(withAnimation) {
  const activeButton = tabbar.querySelector('.tab.is-active');
  if (!activeButton) return;
  const x = activeButton.offsetLeft;
  const width = activeButton.offsetWidth;
  if (activeButton.classList?.contains?.('is-overflow') || !width) {
    if (tabIndicator.style) tabIndicator.style.opacity = '0';
    return;
  }
  if (tabIndicator.style) tabIndicator.style.opacity = '';
  const previousX = parseFloat(tabIndicator.style.getPropertyValue('--indicator-x')) || 0;
  const previousWidth = parseFloat(tabIndicator.style.getPropertyValue('--indicator-width')) || 0;
  const reduced = isMotionReduced();
  if (reduced) indicatorStretch?.cancel();
  withAnimation = withAnimation && !reduced;
  tabIndicator.classList.toggle('no-animation', !withAnimation);
  if (x === previousX && width === previousWidth) return;
  const visible = indicatorStretch?.playState === 'running' ? getComputedStyle(tabIndicator) : null;
  const fromX = visible ? parseFloat(visible.translate) || 0 : previousX;
  const fromWidth = previousWidth * (parseFloat(visible?.scale) || 1);
  tabIndicator.style.setProperty('--indicator-x', `${x}px`);
  tabIndicator.style.setProperty('--indicator-width', `${width}px`);
  indicatorStretch?.cancel();
  indicatorStretch = null;
  if (!withAnimation || !fromWidth || !width) return;
  // A small deformation reads as liquid without flooding all intermediate tabs.
  const direction = Math.sign(x - fromX);
  const stretch = Math.min(Math.abs(x - fromX) * .18, 22);
  const middleX = fromX + (x - fromX) * .6 - (direction < 0 ? stretch : 0);
  indicatorStretch = animate(
    tabIndicator,
    [
      { translate: `${fromX}px 0`, scale: `${fromWidth / width} 1` },
      { translate: `${middleX}px 0`, scale: `${(fromWidth + (width - fromWidth) * .6 + stretch) / width} 1`, offset: 0.55 },
      { translate: `${x}px 0`, scale: '1 1' },
    ],
    { duration: Math.round(250 * getMotionScale()), easing: cssEasing('--ease-out') }
  );
}

/**
 * Sincroniza en caliente el orden y la visibilidad de las pestañas en #tabbar
 * según state.settings.pageOrder y state.settings.hiddenPages (Hito 3 · Imagen 7).
 */
export function syncCoucouOverflow(visible = getVisibleTabs()) {
  const primarySet = new Set(visible.slice(0, COUCOU_PRIMARY_TABS));
  const overflow = visible.slice(COUCOU_PRIMARY_TABS);
  tabButtons.forEach((btn) => {
    const name = btn?.dataset?.tab;
    const isOverflow = Boolean(name && visible.includes(name) && !primarySet.has(name));
    btn?.classList?.toggle?.('is-overflow', isOverflow);
  });

  const moreBtn = $('coucou-more-btn');
  const moreMenu = $('coucou-more-menu');
  if (!moreBtn || !moreMenu) return;

  moreBtn.hidden = overflow.length === 0;
  moreBtn.classList?.toggle?.('is-active', overflow.includes(currentTab));

  if (typeof document.createElement !== 'function') return;
  const shortcuts = (typeof state !== 'undefined' && state?.settings?.pageShortcuts) || {};
  moreMenu.textContent = '';
  for (const name of overflow) {
    const sourceBtn = tabbar?.querySelector?.(`.tab[data-tab="${name}"]`);
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'coucou-more-item';
    item.dataset.tabJump = name;
    if (name === currentTab) {
      item.classList.add('is-active');
      item.setAttribute('aria-current', 'page');
    }
    const labelText = TAB_NAMES[name] || name;
    const shortcut = shortcuts[name];
    item.title = shortcut ? `${labelText} · ${prettyAccelerator(shortcut)}` : labelText;
    const svgClone = sourceBtn?.querySelector?.('svg')?.cloneNode?.(true);
    if (svgClone) item.appendChild(svgClone);
    const label = document.createElement('span');
    label.textContent = labelText;
    item.appendChild(label);
    moreMenu.appendChild(item);
  }
}

export function applyTabConfig() {
  if (!tabbar) return;
  const order = getOrderedTabs();
  const hidden = getHiddenTabsSet(order);
  const byName = new Map();
  tabButtons.forEach((btn) => {
    if (btn?.dataset?.tab) byName.set(btn.dataset.tab, btn);
  });

  for (const name of order) {
    const btn = byName.get(name);
    if (!btn) continue;
    const isHidden = hidden.has(name);
    btn.hidden = isHidden;
    if (isHidden) btn.setAttribute('aria-hidden', 'true');
    else btn.removeAttribute('aria-hidden');
    if (typeof tabbar.appendChild === 'function') {
      tabbar.appendChild(btn);
    }
  }

  const visible = order.filter((name) => !hidden.has(name) && byName.has(name));
  if (tabbar.dataset) {
    tabbar.dataset.visibleCount = String(visible.length);
    tabbar.dataset.dense = String(visible.length >= 8);
  }

  syncCoucouOverflow(visible);

  if (hidden.has(currentTab) && visible.length > 0) {
    showTab(visible[0]);
  } else {
    moveTabIndicator(false);
  }
}

/** Al pasar el ratón por una pestaña se ve su atajo: "Música · Ctrl+Alt+2". */
export function applyTabShortcuts() {
  const shortcuts = (typeof state !== 'undefined' && state?.settings?.pageShortcuts) || {};
  tabButtons.forEach((button) => {
    const name = TAB_NAMES[button.dataset.tab];
    const accelerator = shortcuts[button.dataset.tab];
    button.title = accelerator ? `${name} · ${prettyAccelerator(accelerator)}` : name;
  });
  applyTabConfig();
}

/**
 * Muestra u oculta un badge de contador sobre una pestaña (ej. pestaña IA con «1»).
 * @param {string} tabName
 * @param {number} count
 * @param {string} [tone]
 */
export function setTabBadge(tabName, count, tone = 'warning') {
  const button = tabbar.querySelector(`.tab[data-tab="${tabName}"]`);
  if (!button) return;
  let badge = button.querySelector('.tab-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'tab-badge';
    button.append(badge);
  }
  const num = Number(count) || 0;
  if (num > 0) {
    badge.textContent = String(num);
    badge.dataset.tone = tone;
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
  if (button.classList.contains('is-active')) {
    moveTabIndicator(false);
  }
}

export function initTabs() {
  tabbar.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();event.stopPropagation();
    const visible = getVisibleTabs();
    const index = Math.max(0, visible.indexOf(currentTab));
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + visible.length) % visible.length;
    const nextTab = visible[next];
    showTab(nextTab);
    tabbar.querySelector(`.tab[data-tab="${nextTab}"]`)?.focus({ preventScroll: true });
  });
  tabButtons.forEach((button) => {
    const view = getView(button.dataset.tab);
    button.id ||= `tab-${button.dataset.tab}`;
    view.id ||= `view-${button.dataset.tab}`;
    button.setAttribute('aria-controls', view.id);
    view.setAttribute('aria-labelledby', button.id);
    view.setAttribute('role', 'tabpanel');
    view.inert = button.dataset.tab !== currentTab;
    view.setAttribute('aria-hidden', String(view.inert));
    button.tabIndex = button.dataset.tab === currentTab ? 0 : -1;
    button.addEventListener('click', () => showTab(button.dataset.tab));
  });

  // main.js puede pedir una página (atajos Ctrl+Alt+1…6, la notificación del Pomodoro...).
  window.notch.onShowTab((name) => showTab(name));

  // Si la página se recarga, empieza en Home: se lo decimos a main.js.
  panelEl.dataset.tab = currentTab;
  window.notch.setCurrentTab(currentTab);
  syncCoucouOverflow();
  syncTallState();

  const moreBtn = $('coucou-more-btn');
  const moreMenu = $('coucou-more-menu');
  moreMenu?.addEventListener?.('click', (event) => {
    const item = event.target?.closest?.('[data-tab-jump]');
    if (!item) return;
    showTab(item.dataset.tabJump);
    moreMenu.hidePopover?.();
  });
  moreMenu?.addEventListener?.('beforetoggle', (event) => {
    if (event.newState !== 'open' || !moreBtn) return;
    const anchorOk = typeof CSS !== 'undefined' && CSS.supports?.('position-area: block-end');
    if (anchorOk) return;
    const r = moreBtn.getBoundingClientRect();
    moreMenu.style.top = `${Math.round(r.bottom + 6)}px`;
    moreMenu.style.left = `${Math.round(r.left)}px`;
  });
  moreMenu?.addEventListener?.('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    moreMenu.hidePopover?.();
    moreBtn?.focus?.({ preventScroll: true });
  });

  // Font loading, badges and display scaling can change button widths.
  const observer = new ResizeObserver(() => moveTabIndicator(false));
  tabButtons.forEach(button => observer.observe(button));
  document.fonts?.ready.then(() => moveTabIndicator(false));

  // Event-driven highlight: one frame at most per pointer move, idle costs zero.
  let pointerFrame = 0;
  let pointerX = 0;
  let lastPointerMove = -Infinity;
  const clearHighlight = () => {
    cancelAnimationFrame(pointerFrame);
    pointerFrame = 0;
    tabbar.style.removeProperty('--glass-pointer-x');
  };
  tabbar.addEventListener('pointermove', event => {
    if (!state.isExpanded || event.pointerType === 'touch' || isMotionReduced()) return;
    if (event.timeStamp - lastPointerMove < 33) return;
    lastPointerMove = event.timeStamp;
    pointerX = event.clientX;
    if (pointerFrame) return;
    pointerFrame = requestAnimationFrame(() => {
      pointerFrame = 0;
      if (!state.isExpanded || document.hidden || isMotionReduced()) return;
      tabbar.style.setProperty('--glass-pointer-x', `${Math.round(pointerX - tabbar.getBoundingClientRect().left)}px`);
    });
  }, { passive: true });
  tabbar.addEventListener('pointerleave', clearHighlight);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearHighlight(); });
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      if (!isMotionReduced()) return;
      stopTabMotion();
      indicatorStretch?.cancel();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
  }
}
