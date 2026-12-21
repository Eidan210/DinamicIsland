// =============================================================================
//  renderer/modules/tabs.js — Las páginas del panel
// -----------------------------------------------------------------------------
//  Home, Música, IA, Focus, Portapapeles y Nota (Ctrl+Alt+1…6).
//  Las vistas y el indicador comparten un relevo físico interrumpible.
//  Cada cambio se le cuenta a main.js: así sabe que, si pulsas el atajo de la
//  página que ya se ve, debe cerrar el panel.
// =============================================================================

import { $, animate, prettyAccelerator, getMotionScale } from './utils.js';
import { state } from './state.js';
import { planPanelHandoff, planTabMarker } from './panel-motion.js';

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
const topbarNav = tabbar?.parentElement;
const tabIndicator = $('tab-indicator');
const tabButtons = document.querySelectorAll('.tab');
const tabListeners = [];
const COUCOU_PRIMARY_TABS = 4;
const tabGeometry = new Map();
const HIDDEN_INDICATOR = { x: 0, width: 0 };

let currentTab = 'home';
let entering = null;
let leaving = null;
let tabWidths = null;
let primaryCount = COUCOU_PRIMARY_TABS;

function stopTabMotion() {
  const incoming = entering;
  const outgoing = leaving;
  entering = leaving = null;
  incoming?.effect.cancel();
  outgoing?.effect.cancel();
  outgoing?.element.classList.remove('is-leaving');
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
  const tallValue = String(tall);
  const island = document.getElementById('island');
  const panel = document.querySelector('.panel');
  const stage = document.getElementById('stage');
  for (const element of [island, panel, stage]) {
    if (element && element.dataset.tall !== tallValue) element.dataset.tall = tallValue;
  }
  if (island && island.dataset.viewTab !== tab) island.dataset.viewTab = tab;
}

export function onTabChange(listener) {
  tabListeners.push(listener);
}

function sampleView(motion) {
  return motion?.track.at(Number(motion.effect.currentTime) / motion.scale);
}

function playView(element, track, scale, outgoing = false) {
  if (outgoing) element.classList.add('is-leaving');
  // Inactive content cannot take focus. CSS visibility is only overridden for
  // the outgoing layer while its opacity unwinds.
  const frames = outgoing
    ? track.keyframes.map(frame => ({ ...frame, visibility: 'visible' }))
    : track.keyframes;
  const effect = animate(element, frames, { duration: Math.round(track.duration * scale), fill: 'both' });
  if (!effect) {
    if (outgoing) element.classList.remove('is-leaving');
    return null;
  }
  const motion = { element, effect, track, scale };
  effect.oncancel = effect.onfinish = () => {
    if (outgoing && leaving === motion) {
      leaving = null;
      element.classList.remove('is-leaving');
    } else if (!outgoing && entering === motion) entering = null;
    // The final pose is the CSS resting pose. Release fill and the layer.
    if (effect.playState === 'finished') effect.cancel();
  };
  return motion;
}

export function showTab(name) {
  if (!TAB_ORDER.includes(name) || name === currentTab) return;

  // con el panel dibujado en el lienzo, las vistas de HTML no se ven: cambian sin animarse (el dibujo anima)
  const scale = state.isExpanded && $('island')?.dataset.michiCanvas !== 'on' ? getMotionScale() : 0;
  const from = scale ? sampleTabIndicator() : null;
  const previousTab = currentTab;
  const oldView = getView(previousTab);
  const newView = getView(name);
  let handoff;
  let visibleExit = oldView;
  if (scale) {
    const order = getVisibleTabs();
    const direction = Math.sign(order.indexOf(name) - order.indexOf(previousTab)) || 1;
    let oldPose = sampleView(entering);
    const tail = sampleView(leaving);
    const returning = leaving?.element === newView ? tail : undefined;
    if (!returning && tail && tail.opacity > (oldPose?.opacity ?? 1)) {
      // A fast third selection can arrive before the middle view has appeared.
      // Keep the still-visible layer instead of briefly exposing an empty shell.
      visibleExit = leaving.element;
      oldPose = tail;
    }
    handoff = planPanelHandoff(direction, oldPose, returning);
  }
  tabButtons.forEach((button) => {
    const isActive = button.dataset.tab === name;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-selected', String(isActive));
    button.tabIndex = isActive ? 0 : -1;
  });
  stopTabMotion();
  currentTab = name;
  panelEl.dataset.tab = name; // p. ej. la página Música pinta el fondo con la carátula
  updateMoreSelection($('coucou-more-btn'), $('coucou-more-menu'));
  window.notch.setCurrentTab(name);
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
  syncTallState();
  if (restoreFocus) {
    const activeTab = tabbar.querySelector(`.tab[data-tab="${name}"]`);
    const target = activeTab?.classList?.contains?.('is-overflow') ? $('coucou-more-btn') : activeTab;
    if (target !== document.activeElement) target?.focus?.({ preventScroll: true });
  }

  if (handoff) {
    entering = playView(newView, handoff.entry, scale);
    if (handoff.exit.at(0).opacity > .01) leaving = playView(visibleExit, handoff.exit, scale, true);
  }

  tabListeners.forEach((listener) => listener(name, previousTab, handoff));
  if (state.isExpanded) paintTabIndicator(true, from);
}

/** Pestaña siguiente (+1) o anterior (-1), dando la vuelta al llegar al final. */
export function showTabByOffset(offset) {
  const visible = getVisibleTabs();
  const currentIdx = Math.max(0, visible.indexOf(currentTab));
  const index = (currentIdx + offset + visible.length) % visible.length;
  showTab(visible[index]);
}

let indicatorStretch = null;

function sampleTabIndicator() {
  if (indicatorStretch?.playState !== 'running') return null;
  const visible = getComputedStyle(tabIndicator);
  const [horizontal, vertical] = (visible.scale || '').split(' ');
  return { x: parseFloat(visible.translate) || 0, scale: parseFloat(horizontal) || 1, vertical: parseFloat(vertical) || 1 };
}

/** Usa las posiciones ya medidas, incluso si el cambio de página acaba de invalidar estilos. */
export function paintTabIndicator(withAnimation = false, from) {
  moveTabIndicator(withAnimation, tabGeometry.get(currentTab) || HIDDEN_INDICATOR, from);
}

function measureTabPositions() {
  tabGeometry.clear();
  // «Más» comparte offsetParent con la barra. Cachear su posición evita
  // medir al saltar entre una pestaña principal y una del menú.
  const more = $('coucou-more-btn');
  const moreWidth = more?.hidden ? 0 : more?.offsetWidth;
  const moreBox = moreWidth ? { x: more.offsetLeft - tabbar.offsetLeft, width: moreWidth } : HIDDEN_INDICATOR;
  for (const button of tabButtons) {
    if (button.hidden) continue;
    if (button.classList.contains('is-overflow')) tabGeometry.set(button.dataset.tab, moreBox);
    else {
      const width = button.offsetWidth;
      if (width) tabGeometry.set(button.dataset.tab, { x: button.offsetLeft, width });
    }
  }
  paintTabIndicator(indicatorStretch?.playState === 'running');
}

/**
 * Coloca el fondo deslizante debajo de la pestaña activa. Al cambiar de pestaña viaja como una
 * gota: primero se estira hasta abarcar las dos y luego suelta el extremo de atrás.
 */
export function moveTabIndicator(withAnimation, geometry, from) {
  const activeButton = tabbar.querySelector('.tab.is-active');
  if (!activeButton) return;
  const overflow = activeButton.classList?.contains?.('is-overflow');
  const target = geometry ?? (overflow ? tabGeometry.get(currentTab) || HIDDEN_INDICATOR : {
    x: activeButton.offsetLeft, width: activeButton.offsetWidth,
  });
  const { x, width } = target;
  if (!width || activeButton.hidden) {
    if (tabIndicator.style) tabIndicator.style.opacity = '0';
    indicatorStretch?.cancel();
    indicatorStretch = null;
    return;
  }
  if (tabIndicator.style) tabIndicator.style.opacity = '';
  const previousX = parseFloat(tabIndicator.style.getPropertyValue('--indicator-x')) || 0;
  const previousWidth = parseFloat(tabIndicator.style.getPropertyValue('--indicator-width')) || 0;
  const scale = getMotionScale();
  if (!scale) indicatorStretch?.cancel();
  withAnimation = withAnimation && Boolean(scale);
  tabIndicator.classList.toggle('no-animation', !withAnimation);
  if (x === previousX && width === previousWidth) return;
  const visible = withAnimation ? (from === undefined ? sampleTabIndicator() : from) : null;
  const fromX = visible?.x ?? previousX;
  const fromWidth = previousWidth * (visible?.scale ?? 1);
  tabIndicator.style.setProperty('--indicator-x', `${x}px`);
  tabIndicator.style.setProperty('--indicator-width', `${width}px`);
  indicatorStretch?.cancel();
  indicatorStretch = null;
  if (!withAnimation || !fromWidth || !width) return;
  const track = planTabMarker({ x: fromX, width: fromWidth, vertical: visible?.vertical }, target);
  indicatorStretch = animate(tabIndicator, track.keyframes, { duration: Math.round(track.duration * scale) });
  if (indicatorStretch) {
    const effect = indicatorStretch;
    effect.onfinish = effect.oncancel = () => { if (indicatorStretch === effect) indicatorStretch = null; };
  }
}

function countPrimaryTabs(visible, moreBtn, space = topbarNav?.clientWidth) {
  const limit = Math.min(COUCOU_PRIMARY_TABS, visible.length);
  if (!space || !moreBtn) return limit;

  if (!tabWidths) {
    topbarNav.dataset.measuring = 'true';
    const tabGap = parseFloat(getComputedStyle(tabbar).columnGap) || 0;
    const moreGap = parseFloat(getComputedStyle(topbarNav).columnGap) || 0;
    const buttonWidths = new Map([...tabButtons].map(button => [button.dataset.tab, button.offsetWidth]));
    tabWidths = { buttonWidths, tabGap, moreWidth: moreBtn.offsetWidth, moreGap };
    delete topbarNav.dataset.measuring;
  }

  const { buttonWidths, tabGap, moreWidth, moreGap } = tabWidths;
  const widths = visible.slice(0, limit).map(name => buttonWidths.get(name) || 0);
  const allWidth = widths.reduce((sum, width) => sum + width, (widths.length - 1) * tabGap);
  if (limit === visible.length && allWidth <= space) return limit;

  const roomForTabs = space - moreWidth - moreGap;
  let used = 0;
  for (const [index, width] of widths.entries()) {
    used += width + (index > 0 ? tabGap : 0);
    if (used > roomForTabs) return index;
  }
  return limit;
}

function updateMoreSelection(moreBtn, moreMenu) {
  if (!moreBtn || !moreMenu) return;
  const previous = moreMenu.querySelector('.is-active');
  const active = moreMenu.querySelector(`[data-tab-jump="${currentTab}"]`);
  if (previous !== active) {
    previous?.classList.remove('is-active');
    previous?.removeAttribute('aria-current');
    active?.classList.add('is-active');
    active?.setAttribute('aria-current', 'page');
  }
  moreBtn.classList.toggle('is-active', Boolean(active));
  // Como en el borrador: «Más» pasa a decir la sección que estás viendo.
  const word = moreBtn.querySelector('span:not(.coucou-more-dot)');
  const wordText = active ? TAB_NAMES[currentTab] : 'Más';
  if (word && word.textContent !== wordText) word.textContent = wordText;
  const label = active ? `Más secciones · Actual: ${TAB_NAMES[currentTab]}` : 'Más secciones';
  if (moreBtn.getAttribute('aria-label') !== label) moreBtn.setAttribute('aria-label', label);
}

/**
 * Sincroniza en caliente el orden y la visibilidad de las pestañas en #tabbar
 * según state.settings.pageOrder y state.settings.hiddenPages (Hito 3 · Imagen 7).
 */
export function syncCoucouOverflow(visible = getVisibleTabs(), space) {
  const moreBtn = $('coucou-more-btn');
  const moreMenu = $('coucou-more-menu');
  const focusedTab = document.activeElement;
  primaryCount = countPrimaryTabs(visible, moreBtn, space);
  const primarySet = new Set(visible.slice(0, primaryCount));
  const overflow = visible.slice(primaryCount);
  tabButtons.forEach((btn) => {
    const name = btn?.dataset?.tab;
    const isOverflow = Boolean(name && visible.includes(name) && !primarySet.has(name));
    btn?.classList?.toggle?.('is-overflow', isOverflow);
  });

  if (!moreBtn || !moreMenu) return;

  moreBtn.hidden = overflow.length === 0 && !$('airpods-button');
  moreBtn.title = overflow.map(name => TAB_NAMES[name]).join(', ');
  if (focusedTab?.classList?.contains('is-overflow')) moreBtn.focus({ preventScroll: true });
  if (!overflow.length) {
    moreMenu.hidePopover?.();
    if (focusedTab === moreBtn || moreMenu.contains(focusedTab)) {
      tabbar.querySelector('.tab.is-active')?.focus({ preventScroll: true });
    }
  }

  if (typeof document.createElement !== 'function') return;
  const shortcuts = (typeof state !== 'undefined' && state?.settings?.pageShortcuts) || {};
  moreMenu.textContent = '';
  for (const name of overflow) {
    const sourceBtn = tabbar?.querySelector?.(`.tab[data-tab="${name}"]`);
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'coucou-more-item';
    item.dataset.tabJump = name;
    const labelText = TAB_NAMES[name] || name;
    const shortcut = shortcuts[name];
    const shortcutLabel = shortcut ? prettyAccelerator(shortcut) : '';
    item.title = shortcutLabel ? `${labelText} · ${shortcutLabel}` : labelText;
    const svgClone = sourceBtn?.querySelector?.('svg')?.cloneNode?.(true);
    if (svgClone) item.appendChild(svgClone);
    const label = document.createElement('span');
    label.textContent = labelText;
    item.appendChild(label);
    if (shortcutLabel) {
      const keys = document.createElement('kbd');
      keys.className = 'coucou-more-key';
      keys.textContent = shortcutLabel;
      item.appendChild(keys);
    }
    moreMenu.appendChild(item);
  }
  const airpods = $('airpods-button');
  if (airpods) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'coucou-more-item';
    item.dataset.moreAction = 'airpods';
    const svgClone = airpods.querySelector('svg')?.cloneNode?.(true);
    if (svgClone) item.appendChild(svgClone);
    const label = document.createElement('span');
    label.textContent = 'Audífonos';
    item.appendChild(label);
    moreMenu.appendChild(item);
  }
  updateMoreSelection(moreBtn, moreMenu);
}

export function applyTabConfig() {
  if (!tabbar) return;
  tabWidths = null;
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
  }
  measureTabPositions();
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
    paintTabIndicator();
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
    const button = tabbar.querySelector(`.tab[data-tab="${nextTab}"]`);
    (button?.classList.contains('is-overflow') ? $('coucou-more-btn') : button)?.focus({ preventScroll: true });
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
    if (event.target?.closest?.('[data-more-action="airpods"]')) {
      moreMenu.hidePopover?.();
      $('airpods-button')?.click();
      return;
    }
    const item = event.target?.closest?.('[data-tab-jump]');
    if (!item) return;
    showTab(item.dataset.tabJump);
    moreMenu.hidePopover?.();
    const active = tabbar.querySelector('.tab.is-active');
    (active?.classList.contains('is-overflow') ? moreBtn : active)?.focus({ preventScroll: true });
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
    if (!['Escape', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Escape') {
      moreMenu.hidePopover?.();
      moreBtn?.focus?.({ preventScroll: true });
      return;
    }
    const items = [...moreMenu.querySelectorAll('.coucou-more-item')];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    let next = event.key === 'ArrowUp' ? index - 1 : index + 1;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End' || (event.key === 'ArrowUp' && index < 0)) next = items.length - 1;
    items[(next + items.length) % items.length]?.focus({ preventScroll: true });
  });
  moreBtn?.addEventListener?.('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (!moreMenu?.showPopover) return;
    event.preventDefault();
    if (!moreMenu.matches(':popover-open')) moreMenu.showPopover();
    const items = moreMenu.querySelectorAll('.coucou-more-item');
    items[event.key === 'ArrowUp' ? items.length - 1 : 0]?.focus({ preventScroll: true });
  });

  // El ancho del encabezado cambia entre páginas y cuando aparece Clawd.
  const fitNavigation = (space) => {
    const visible = getVisibleTabs();
    if (countPrimaryTabs(visible, moreBtn, space) !== primaryCount) syncCoucouOverflow(visible, space);
    measureTabPositions();
  };
  const observer = new ResizeObserver(([entry]) => fitNavigation(Math.round(entry.contentRect.width)));
  if (topbarNav) observer.observe(topbarNav);
  document.fonts?.ready.then(() => {
    tabWidths = null;
    fitNavigation();
  });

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
    if (!state.isExpanded || event.pointerType === 'touch' || !getMotionScale()) return;
    if (event.timeStamp - lastPointerMove < 33) return;
    lastPointerMove = event.timeStamp;
    pointerX = event.clientX;
    if (pointerFrame) return;
    pointerFrame = requestAnimationFrame(() => {
      pointerFrame = 0;
      if (!state.isExpanded || !getMotionScale()) return;
      tabbar.style.setProperty('--glass-pointer-x', `${Math.round(pointerX - tabbar.getBoundingClientRect().left)}px`);
    });
  }, { passive: true });
  tabbar.addEventListener('pointerleave', clearHighlight);
  function stopNavigationMotion() {
    clearHighlight();
    stopTabMotion();
    indicatorStretch?.cancel();
    indicatorStretch = null;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopNavigationMotion(); });
  window.notch.onFullscreenChange?.(hidden => { if (hidden) stopNavigationMotion(); });
  window.notch.onPausedChange?.(paused => { if (paused) stopNavigationMotion(); });
  if (typeof MutationObserver === 'function') {
    const motion = new MutationObserver(() => {
      if (!state.isExpanded || !getMotionScale()) stopNavigationMotion();
    });
    motion.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion', 'data-animations', 'data-animation-suspended'] });
    const island = $('island');
    if (island) motion.observe(island, { attributes: true, attributeFilter: ['data-shape'] });
  }
}
