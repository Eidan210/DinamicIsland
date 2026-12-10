// =============================================================================
//  renderer/modules/key-cue.js — Aviso de teclas en la isla
// -----------------------------------------------------------------------------
//  Bloq Mayús (al activarlo y al desactivarlo), Shift solo, copiar, cortar, pegar y seleccionar todo: la
//  isla se hace una píldora con un icono, el texto y la combinación de teclas, como el aviso de carga
//  (forma 'keys').
//  Nunca muestra el contenido del portapapeles: puede ser una contraseña.
//
//  Si la isla no puede mostrarlo (panel abierto, un aviso o una decisión encima), copiar/cortar/pegar
//  y el "activado" de Bloq Mayús caen en la luz de siempre, para que la tecla tenga respuesta. Un copiar
//  o cortar que no copió nada (confirmed: false) no avisa de nada.
//
//  Shift y Ctrl+A no tienen luz: Shift sin sitio no avisa (era el borde blanco que molestaba).
//  El helper manda shift-alone solo si Shift se pulsó y se soltó sin otra tecla: escribir una mayúscula
//  no lo dispara.
// =============================================================================

import { $ } from './utils.js';
import { state } from './state.js';
import { onShapeChange, showKeys } from './island.js';
import { testLight } from './light.js';
import { playClipboardMotion, stopClipboardMotion } from './clipboard-motion.js';

let alertEl;
let motionElements = [];

const REPEAT_MS = 250; // mantener una tecla pulsada repite el evento: no se rehace el aviso

const keys = (...caps) =>
  caps.map((text) => {
    const kbd = document.createElement('kbd');
    kbd.textContent = text;
    return kbd;
  });

const stateText = (text) => {
  const span = document.createElement('span');
  span.className = 'key-state';
  span.textContent = text;
  return [span];
};

const CUES = {
  shift: { icon: 'i-shift', label: 'Shift', trailing: () => stateText('Pulsada'), ms: 900 },
  'caps-on': { icon: 'i-caps', label: 'Mayúsculas', trailing: () => stateText('Activadas'), ms: 1800 },
  'caps-off': { icon: 'i-caps', label: 'Mayúsculas', trailing: () => stateText('Desactivadas'), ms: 1500 },
  copy: { icon: 'i-copy', label: 'Copiado', trailing: () => keys('Ctrl', 'C'), ms: 1300 },
  cut: { icon: 'i-scissors', label: 'Cortado', trailing: () => keys('Ctrl', 'X'), ms: 1300 },
  paste: { icon: 'i-clipboard', label: 'Pegado', trailing: () => keys('Ctrl', 'V'), ms: 1300 },
  'app-paste': { icon: 'i-clipboard', label: 'Pegando…', trailing: () => [], ms: 950, tone: 'paste' },
  'select-all': { icon: 'i-select-all', label: 'Todo seleccionado', trailing: () => keys('Ctrl', 'A'), ms: 1300 },
};

let lastKind = '';
let lastAt = 0;
let inlineTimer = null;
const clipboardCues = new Set(['copy', 'cut', 'paste', 'app-paste', 'select-all']);

function hideInlineCue() {
  clearTimeout(inlineTimer);
  inlineTimer = null;
  if (alertEl) delete alertEl.dataset.inline;
}

onShapeChange(shape => {
  if (shape === 'expanded') return;
  hideInlineCue();
  if (shape === 'keys') return;
  for (const element of motionElements) stopClipboardMotion(element);
});

/** Muestra el aviso. Devuelve true si la isla lo está enseñando. */
export function showKeyCue(kind) {
  const cue = CUES[kind];
  alertEl = $('key-alert');
  if (!cue || !alertEl) return false;
  const island = $('island');
  const labelEl = $('key-label');
  const trailingEl = $('key-trailing');

  const now = Date.now();
  const repeat = kind === lastKind && now - lastAt < REPEAT_MS;
  lastKind = kind;
  lastAt = now;

  if (!repeat) {
    island.dataset.cue = cue.tone || kind;
    $('key-icon').setAttribute('href', `#${cue.icon}`);
    labelEl.textContent = cue.label;
    trailingEl.replaceChildren(...cue.trailing());
  }
  const onIsland = showKeys(cue.ms);
  const inline = state.isExpanded && clipboardCues.has(kind);
  hideInlineCue();
  if (inline) {
    alertEl.dataset.inline = 'true';
    inlineTimer = setTimeout(hideInlineCue, cue.ms);
  }
  if (!repeat && (onIsland || inline)) {
    const iconChip = alertEl.querySelector?.('.key-chip svg');
    motionElements = [iconChip, labelEl, trailingEl];
    playClipboardMotion(iconChip, cue.tone || kind);
    playClipboardMotion(labelEl, 'label');
    playClipboardMotion(trailingEl, 'label');
  }
  return onIsland || inline;
}

/** Indica que se solicitó pegar en la aplicación anterior. */
export function showPasteHandoff() {
  if (state.settings?.keyboardShortcuts !== false) showKeyCue('app-paste');
}

/** Lo que manda main (keyboard:event). Respeta los ajustes keyboardCaps / keyboardShortcuts / keyboardShift. */
export function handleKeyboardEvent(event) {
  const settings = state.settings || {};
  switch (event?.action) {
    case 'caps-lock':
      if (settings.keyboardCaps === false) return;
      // Sin sitio para el aviso, solo el "activado" conserva su luz de antes
      if (!showKeyCue(event.active ? 'caps-on' : 'caps-off') && event.active) testLight('shiftCaps');
      return;
    case 'shift-alone':
      if (settings.keyboardShift !== false) showKeyCue('shift');
      return;
    case 'copy':
    case 'cut':
      if (settings.keyboardShortcuts === false) return;
      // El helper pone confirmed: false si el portapapeles no cambió (Ctrl+C en una terminal no copia nada):
      // no hay nada que avisar. Sin el campo (un helper viejo, sin recompilar) se avisa como antes.
      if (event.confirmed === false) return;
      if (!showKeyCue(event.action)) testLight(event.action);
      return;
    case 'paste':
      if (settings.keyboardShortcuts === false) return;
      if (!showKeyCue('paste')) testLight('paste');
      return;
    case 'select-all':
      if (settings.keyboardShortcuts !== false) showKeyCue('select-all');
      return;
    default:
  }
}

/** Respaldo cuando Notch tiene el foco: el propio navegador avisa de copiar, cortar y pegar. */
export function handleClipboardEvent(kind) {
  if ((state.settings || {}).keyboardShortcuts === false) return;
  if (!showKeyCue(kind)) testLight(kind);
}
