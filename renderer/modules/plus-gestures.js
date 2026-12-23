// =============================================================================
//  renderer/modules/plus-gestures.js — Atajos con gestos sobre la isla (Premium)
// -----------------------------------------------------------------------------
//  Tanda D. Con la isla cerrada:
//    • Deslizar hacia abajo (dos dedos en el touchpad, la rueda del ratón o
//      arrastrar hacia abajo): abre Ctrl+K o abre la isla (ajuste gestureDown).
//    • Mantenerla pulsada: dicta mientras la sujetas y al soltar se transcribe,
//      o abre Ctrl+K (ajuste gestureHold, apagado por defecto).
//  A los lados sigue siendo cambiar de canción (swipe.js). Los umbrales son los
//  de main/plus/gestures-core.js (las pruebas comprueban que coinciden).
// =============================================================================

import { hasOwnControls, state } from './state.js';
import { onPanelChange } from './panel.js';

const WHEEL_THRESHOLD = 60;
const WHEEL_GAP_MS = 250;
const DRAG_START = 6;
const DRAG_THRESHOLD = 22;
const HOLD_MS = 550;
const HOLD_SLOP = 6;
const PALETTE_DELAY_MS = 380; // la isla termina de abrirse antes de enseñar Ctrl+K

const isDownDrag = (dx, dy) => dy >= DRAG_THRESHOLD && Math.abs(dy) > Math.abs(dx) * 1.5;

/** Al soltar tras un gesto, el navegador manda un «clic»: lo anulamos (si no, abriría el panel). */
function suppressNextClick() {
  const stop = (event) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
}

/**
 * @param {{ openPalette?: () => void }} options
 */
export function initPlusGestures({ openPalette } = {}) {
  const island = document.getElementById('island');
  if (!island) return null;
  const settings = () => state.settings || {};
  const downAction = () => settings().gestureDown || 'palette';
  const holdAction = () => settings().gestureHold || 'off';
  // Solo con la isla cerrada y sin una tarjeta que tenga sus propios botones o texto que leer (la IA rápida).
  const ready = () => !state.isExpanded && !hasOwnControls();

  let paletteAfterExpand = false;
  let paletteTimer = null;
  onPanelChange((expanded) => {
    if (!expanded) {
      paletteAfterExpand = false;
      clearTimeout(paletteTimer); // se cerró antes de llegar a enseñar Ctrl+K
      return;
    }
    if (!paletteAfterExpand) return;
    paletteAfterExpand = false;
    clearTimeout(paletteTimer);
    paletteTimer = setTimeout(() => openPalette?.(), PALETTE_DELAY_MS);
  });

  function act(action) {
    if (action === 'palette') {
      if (state.isExpanded) { openPalette?.(); return; }
      paletteAfterExpand = true;
      window.notch.expand?.();
      setTimeout(() => { paletteAfterExpand = false; }, 2500);
    } else if (action === 'expand') {
      window.notch.expand?.();
    }
  }

  // ---------- Touchpad o rueda: hacia abajo ----------
  let wheelTotal = 0;
  let lastWheel = 0;
  let wheelDone = false;
  island.addEventListener('wheel', (event) => {
    const action = downAction();
    if (action === 'off') return;
    const now = performance.now();
    if (!ready()) {
      // Leyendo la respuesta de la IA: si la tarjeta se cierra a media rueda, lo que queda de ese gesto tampoco cuenta.
      lastWheel = now;
      wheelDone = true;
      return;
    }
    if (now - lastWheel > WHEEL_GAP_MS) {
      wheelTotal = 0;
      wheelDone = false;
    }
    lastWheel = now;
    if (wheelDone || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    wheelTotal += event.deltaY;
    if (wheelTotal >= WHEEL_THRESHOLD) {
      wheelDone = true;
      act(action);
    }
  }, { passive: true });

  // ---------- Ratón: arrastrar hacia abajo o mantener pulsado ----------
  let press = null; // { id, x, y, dragging, fired, held, hold, timer }

  island.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !ready()) return;
    if (event.target instanceof Element && event.target.closest('button, a, input, textarea, select, .voice-banner, .ai-input-view')) return;
    const hold = holdAction();
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, fired: false, held: false, hold, timer: null };
    if (hold === 'off') return;
    const mine = press;
    press.timer = setTimeout(() => {
      if (press !== mine || mine.dragging) return;
      mine.held = true;
      if (hold === 'dictate') window.notch.voice?.start?.();
      else act('palette');
    }, HOLD_MS);
  });

  island.addEventListener('pointermove', (event) => {
    if (!press || event.pointerId !== press.id || press.held) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (Math.hypot(dx, dy) > HOLD_SLOP) clearTimeout(press.timer);
    if (downAction() === 'off') return;
    if (!press.dragging && dy >= DRAG_START && Math.abs(dy) > Math.abs(dx)) {
      press.dragging = true;
      try { island.setPointerCapture(event.pointerId); } catch { /* la ventana puede soltar el ratón al salir de la isla */ }
    }
    // Se dispara al pasar el umbral, sin esperar a soltar: fuera de la isla la
    // ventana deja pasar los clics y el «soltar» puede no llegar.
    if (press.dragging && !press.fired && isDownDrag(dx, dy)) {
      press.fired = true;
      act(downAction());
    }
  });

  const end = (event) => {
    if (!press || event.pointerId !== press.id) return;
    const done = press;
    press = null;
    clearTimeout(done.timer);
    if (done.held) {
      if (event.type === 'pointerup') suppressNextClick();
      if (done.hold === 'dictate') window.notch.voice?.stop?.();
      return;
    }
    if (done.dragging && event.type === 'pointerup') suppressNextClick();
  };
  island.addEventListener('pointerup', end);
  island.addEventListener('pointercancel', end);
  island.addEventListener('lostpointercapture', end);

  return { act };
}
