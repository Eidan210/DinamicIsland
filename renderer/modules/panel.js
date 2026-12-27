// =============================================================================
//  renderer/modules/panel.js — Abrir y cerrar el panel
// -----------------------------------------------------------------------------
//  Quien decide si el panel está abierto es main.js (porque los atajos
//  globales y el "clic fuera" ocurren allí). Nosotros pedimos cambios (clic,
//  Esc) y, cuando main.js avisa, actualizamos la isla y avisamos a los módulos
//  suscritos con onPanelChange (el reloj, el Pomodoro, la música, la nota...).
// =============================================================================

import { $ } from './utils.js';
import { hasOwnControls, state } from './state.js';
import { getActivity, handlePanelToggle, updateShape } from './island.js';
import { showTab, showTabByOffset, paintTabIndicator } from './tabs.js';
import { popEyes } from './eyes.js';
import { openAnswer } from './ia-fondo.js';

const stage = $('stage');
const island = $('island');
const panel = island?.querySelector?.('.panel');
const panelListeners = [];
let closePopover = null;
let moreMenuOpen = false;

function isMoreMenuOpen() {
  if (moreMenuOpen) return true;
  const menu = $('coucou-more-menu');
  if (!menu) return false;
  try {
    return Boolean(menu.matches?.(':popover-open') || menu.classList?.contains?.(':popover-open'));
  } catch {
    return Boolean(menu.classList?.contains?.(':popover-open'));
  }
}

function hideMoreMenu() {
  const menu = $('coucou-more-menu');
  const wasOpen = isMoreMenuOpen();
  moreMenuOpen = false;
  if (!menu || !wasOpen) return;
  try { menu.hidePopover?.(); } catch {}
}

function focusMoreMenu() {
  const menu = $('coucou-more-menu');
  if (!menu) return;
  const item = menu.querySelector?.('.coucou-more-item, button, [href], [tabindex]:not([tabindex="-1"])');
  const prevActive = document?.activeElement;
  item?.focus?.({ preventScroll: true });
  if (document?.activeElement !== prevActive && menu.contains?.(document?.activeElement)) return;
  menu.focus?.({ preventScroll: true });
  if (document?.activeElement === menu) return;
  $('coucou-more-btn')?.focus?.({ preventScroll: true });
}

function closeOverlaySafely(overlayEl, closeBtnEl, triggerEl) {
  if (!overlayEl || overlayEl.hidden !== false) return;
  const prevFocus = document?.activeElement || null;
  const wasInside = Boolean(prevFocus && overlayEl.contains?.(prevFocus));
  closeBtnEl?.click?.();
  const afterFocus = document?.activeElement || null;
  const movedToTrigger = Boolean(triggerEl && afterFocus === triggerEl) || Boolean(afterFocus && overlayEl.contains?.(afterFocus));
  if (!movedToTrigger) return;
  if (!state.isExpanded) {
    afterFocus?.blur?.();
    return;
  }
  if (isMoreMenuOpen()) {
    const moreMenu = $('coucou-more-menu');
    const moreBtn = $('coucou-more-btn');
    afterFocus?.blur?.();
    if (!wasInside && prevFocus && (prevFocus === moreBtn || moreMenu?.contains?.(prevFocus))) {
      prevFocus.focus?.({ preventScroll: true });
    } else {
      focusMoreMenu();
    }
    return;
  }
  if (!wasInside && prevFocus && prevFocus !== triggerEl && prevFocus.isConnected !== false) {
    prevFocus.focus?.({ preventScroll: true });
  }
}

const closeChatMenu = () => {
  closeOverlaySafely($('chat-model-menu'), $('chat-model-menu-close'), $('chat-model-trigger'));
};
closeChatMenu._overlayId = 'chat-model-menu';

const closeLinkEditor = () => {
  closeOverlaySafely($('link-editor'), $('link-editor-close'), $('link-add'));
};
closeLinkEditor._overlayId = 'link-editor';

function closeExternalOverlays(except) {
  if (except !== 'chat-model-menu') closeChatMenu();
  if (except !== 'link-editor') closeLinkEditor();
}

export function claimPanelPopover(close) {
  if (closePopover !== close) closePopover?.();
  if (close !== hideMoreMenu) hideMoreMenu();
  closeExternalOverlays(close?._overlayId);
  closePopover = close;
}

export function releasePanelPopover(close) {
  if (closePopover === close) closePopover = null;
}

/** Avisa a `listener(abierto)` cada vez que el panel se abre o se cierra. */
export function onPanelChange(listener) {
  panelListeners.push(listener);
}

/** main.js nos avisa de cada cambio (atajo, Esc, clic fuera, clic en la isla...). */
function onExpandedChange(expanded) {
  state.isExpanded = expanded;
  handlePanelToggle(expanded);

  if (!expanded) {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    closePopover?.();
    closePopover = null;
    hideMoreMenu();
    closeExternalOverlays();
  }
  if (panel) panel.inert = !expanded;
  updateShape();
  panelListeners.forEach((listener) => listener(expanded));
  if (expanded) {
    paintTabIndicator();
    popEyes();
  }
}

/** ¿Estás escribiendo en un cuadro de texto? (entonces las flechas son tuyas) */
function isTyping(target) {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches('textarea, input, select'));
}

export function initPanel() {
  $('panel-collapse')?.addEventListener('click', event => {
    event.stopPropagation();
    window.notch.collapse();
  });
  document.addEventListener('pointerdown', event => {
    if (state.isExpanded && event.target instanceof Element && !event.target.closest('#stage')) window.notch.collapse();
  });
  // Clic en la isla → abrir. Si muestra una actividad, se abre en su página.
  island.addEventListener('click', (event) => {
    // Con una decisión pendiente, el dictado o la IA rápida, los clics son para sus botones.
    if (state.isExpanded || hasOwnControls()) return;
    // La tarjeta del dictado y la caja de IA rápida tienen sus propios botones y texto: un clic ahí no abre el panel
    // (antes Copiar, IA y Pegar lo abrían por encima y la caja de IA quedaba tapada).
    if (event.target instanceof Element && event.target.closest('.voice-banner, .ai-input-view')) return;
    // «Unirse» del calendario en la isla (Premium) abre la llamada, no el panel.
    if (event.target instanceof Element && event.target.closest('.activity-meeting-join')) return;
    const activity = getActivity();
    if (state.shape === 'banner' || (state.shape === 'activity' && activity === 'music')) showTab('music');
    else if (state.shape === 'activity' && (activity === 'pomodoro' || activity === 'timer')) showTab('focus');
    else if (state.shape === 'activity' && activity === 'ai') showTab('ai');
    else if (state.shape === 'activity' && activity === 'meeting') showTab('agenda');
    window.notch.expand();
  });

  // Clic en una burbuja → abrir en la página de esa actividad.
  document.querySelectorAll('.bubble').forEach((bubble) => {
    bubble.addEventListener('click', () => {
      if (state.isExpanded) return;
      if (bubble.dataset.kind === 'chat') { openAnswer(); return; }
      showTab(bubble.dataset.goto);
      window.notch.expand();
    });
  });

  // Clic derecho (en la isla o en una burbuja) → menú con Pomodoro, música y
  // "Salir de Notch". En la nota no: ahí sale el de Cortar/Copiar/Pegar (main/window.js).
  stage.addEventListener('contextmenu', (event) => {
    if (isTyping(event.target)) return;
    const selected = window.getSelection?.()?.toString?.() ?? '';
    if (
      selected.trim().length > 0 ||
      event.target?.closest?.('#ai-input-view, [data-selectable="true"], .ai-input-response, .ai-translate-target, .ai-calc-value')
    ) {
      return;
    }
    event.preventDefault();
    window.notch.showContextMenu();
  });

  // Teclado (solo con el panel abierto): Esc cierra, ← → cambian de página.
  // Si otro módulo ya usó la tecla (p. ej. Esc cierra antes la lista de
  // avisos), lo marca con preventDefault y aquí no hacemos nada.
  document.addEventListener('keydown', (event) => {
    if (!state.isExpanded || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      if (isMoreMenuOpen()) {
        event.preventDefault();
        hideMoreMenu();
        $('coucou-more-btn')?.focus?.({ preventScroll: true });
        return;
      }
      window.notch.collapse();
      return;
    }
    if (isTyping(event.target) || event.target?.closest?.('[role="dialog"], [role="grid"], [role="slider"]') ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      showTabByOffset(event.key === 'ArrowRight' ? 1 : -1);
    }
  });

  const moreMenu = $('coucou-more-menu');
  moreMenu?.addEventListener?.('toggle', (event) => {
    const isOpen = event?.newState ? event.newState === 'open' : Boolean(moreMenu.matches?.(':popover-open'));
    moreMenuOpen = isOpen;
    if (isOpen) claimPanelPopover(hideMoreMenu);
    else releasePanelPopover(hideMoreMenu);
  });

  const noMoSyncs = [];
  let noMoScheduled = false;
  let noMoListening = false;
  const scheduleNoMoSyncs = () => {
    if (!noMoSyncs.length || noMoScheduled) return;
    noMoScheduled = true;
    Promise.resolve().then(() => {
      noMoScheduled = false;
      noMoSyncs.forEach((fn) => fn());
    });
  };

  const observeExternalOverlay = (el, closeFn) => {
    if (!el) return;
    let wasHidden = el.hidden !== false;
    const sync = () => {
      const isHidden = el.hidden !== false;
      if (!isHidden) {
        if (closePopover !== closeFn) claimPanelPopover(closeFn);
      } else if (wasHidden === false || closePopover === closeFn) {
        releasePanelPopover(closeFn);
      }
      wasHidden = isHidden;
    };
    if (typeof MutationObserver !== 'function') {
      noMoSyncs.push(sync);
      if (!noMoListening) {
        noMoListening = true;
        document.addEventListener?.('click', scheduleNoMoSyncs, true);
        document.addEventListener?.('keydown', scheduleNoMoSyncs, true);
        document.addEventListener?.('pointerdown', scheduleNoMoSyncs, true);
        document.addEventListener?.('focusout', scheduleNoMoSyncs, true);
        panel?.addEventListener?.('click', scheduleNoMoSyncs, true);
      }
      return;
    }
    const observer = new MutationObserver(sync);
    observer.observe(el, { attributes: true, attributeFilter: ['hidden'] });
  };

  observeExternalOverlay($('chat-model-menu'), closeChatMenu);
  observeExternalOverlay($('link-editor'), closeLinkEditor);

  window.notch.onExpandedChange(onExpandedChange);
}
