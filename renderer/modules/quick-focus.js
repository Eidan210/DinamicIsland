// =============================================================================
//  modules/quick-focus.js — El teclado de la IA rápida
//
//  La tarjeta se dibuja en el lienzo y, según lo que haya que enseñar, pasa a la
//  página de siempre (un cálculo, la respuesta…). En ese cambio el campo de
//  verdad queda oculto un instante y el navegador le quita el foco: lo que
//  escribías se perdía y Esc ya no cerraba. Aquí se cuida ese instante:
//   · hold() pide el foco y lo repite hasta que el campo puede recibirlo;
//   · si el campo lo pierde solo (sin que tú toques otra cosa), se le devuelve;
//   · las teclas que llegan mientras tanto se escriben igual y Esc cierra.
// =============================================================================

const HOLD_MS = 1500;
const MAX_TRIES = 240;
const PRESS_MS = 350; // un clic tuyo hace poco: si el foco se fue, fue por eso

/** Escribe `text` donde estaba el cursor (o borra una letra) y avisa como si lo hubieras tecleado. */
export function typeInto(el, key) {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  if (key === 'Backspace') {
    if (start === end && start === 0) return;
    el.setRangeText('', start === end ? start - 1 : start, end, 'end');
  } else el.setRangeText(key, start, end, 'end');
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * @param {HTMLTextAreaElement} el  el campo de la pregunta
 * @param {object} options
 *   wanted()  ¿el teclado es suyo ahora? (la IA rápida abierta y en «preguntar»)
 *   open()    ¿está abierta la IA rápida, en cualquiera de sus modos?
 *   onEscape  qué hace Esc cuando nadie tiene el foco
 */
export function createFocusKeeper(el, { wanted, open = wanted, onEscape, doc = document,
  schedule = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16)), now = () => performance.now() } = {}) {
  let until = 0;
  let tries = 0;
  let force = false;
  let ready = null;
  let waiting = false;
  let pressedAt = -Infinity;

  const focused = () => doc.activeElement === el;
  const nobody = () => !doc.activeElement || doc.activeElement === doc.body;
  // recién oculto sigue siendo el activo un instante, pero ya no escribe nada
  const asleep = () => focused() && (doc.defaultView?.getComputedStyle?.(el).visibility ?? 'visible') !== 'visible';

  function step() {
    waiting = false;
    if (!wanted() || now() > until) { ready = null; return; }
    if (!focused() || asleep()) {
      if (!force && !focused() && !nobody()) { ready = null; return; } // elegiste otro control: es tuyo
      el.focus({ preventScroll: true });
    }
    if (focused() && !asleep()) { // ya lo tiene; si lo vuelve a perder, avisa «blur»
      force = false;
      const first = ready;
      ready = null;
      first?.();
      return;
    }
    if (++tries < MAX_TRIES) next();
  }
  function next() {
    if (waiting) return;
    waiting = true;
    schedule(step);
  }

  /** Dale el teclado al campo en cuanto se pueda. `onReady` corre una vez, ya con el foco. */
  function hold({ takeover = false, onReady = null } = {}) {
    until = now() + HOLD_MS;
    tries = 0;
    force = force || takeover;
    if (onReady) ready = onReady;
    next();
  }

  el.addEventListener('blur', (event) => {
    if (!wanted() || event.relatedTarget || now() - pressedAt < PRESS_MS) return;
    if (doc.hasFocus && !doc.hasFocus()) return; // cambiaste de ventana
    hold();
  });
  doc.addEventListener('pointerdown', () => { pressedAt = now(); }, true);
  doc.addEventListener('keydown', (event) => {
    if (!open() || event.isComposing || !nobody() && !asleep()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onEscape?.();
      return;
    }
    if (!wanted() || event.ctrlKey || event.metaKey || event.altKey) return;
    const types = event.key?.length === 1 || event.key === 'Backspace';
    if (!types) return;
    el.focus({ preventScroll: true });
    if ((!focused() || asleep()) && !el.readOnly) { // aún no puede recibirlo: la letra no se pierde
      event.preventDefault();
      typeInto(el, event.key);
    }
    hold();
  }, true);

  return { hold, stop() { until = 0; ready = null; force = false; } };
}
