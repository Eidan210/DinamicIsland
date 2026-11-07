// =============================================================================
//  renderer/modules/key-cue.js — Aviso de teclas en la isla
// -----------------------------------------------------------------------------
//  Bloq Mayús (al activarlo y al desactivarlo), copiar, cortar y pegar: la isla se hace una píldora
//  con un icono, el texto y la combinación de teclas, como el aviso de carga (forma 'keys').
//  Nunca muestra el contenido del portapapeles: puede ser una contraseña.
//
//  Si la isla no puede mostrarlo (panel abierto, un aviso o una decisión encima), copiar/cortar/pegar
//  caen en la luz de siempre, para que la tecla tenga respuesta.
//
//  Shift no usa esto: salta con cada mayúscula y la isla estaría siempre abriéndose.
// =============================================================================

import { $ } from './utils.js';
import { state } from './state.js';
import { showKeys } from './island.js';
import { testLight } from './light.js';

const island = $('island');
const alertEl = $('key-alert');
const iconEl = $('key-icon');
const labelEl = $('key-label');
const trailingEl = $('key-trailing');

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
  'caps-on': { icon: 'i-caps', label: 'Mayúsculas', trailing: () => stateText('Activadas'), ms: 1800 },
  'caps-off': { icon: 'i-caps', label: 'Mayúsculas', trailing: () => stateText('Desactivadas'), ms: 1500 },
  copy: { icon: 'i-copy', label: 'Copiado', trailing: () => keys('Ctrl', 'C'), ms: 1300 },
  cut: { icon: 'i-scissors', label: 'Cortado', trailing: () => keys('Ctrl', 'X'), ms: 1300 },
  paste: { icon: 'i-clipboard', label: 'Pegado', trailing: () => keys('Ctrl', 'V'), ms: 1300 },
};

let lastKind = '';
let lastAt = 0;

/** Muestra el aviso. Devuelve true si la isla lo está enseñando. */
export function showKeyCue(kind) {
  const cue = CUES[kind];
  if (!cue || !alertEl) return false;

  const now = Date.now();
  const repeat = kind === lastKind && now - lastAt < REPEAT_MS;
  lastKind = kind;
  lastAt = now;

  if (!repeat) {
    island.dataset.cue = kind;
    iconEl.setAttribute('href', `#${cue.icon}`);
    labelEl.textContent = cue.label;
    trailingEl.replaceChildren(...cue.trailing());
    // Quitar y volver a poner la clase repite el salto del icono y el fundido del texto
    alertEl.classList.remove('is-pulse');
    void alertEl.offsetWidth;
    alertEl.classList.add('is-pulse');
  }
  return showKeys(cue.ms);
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
    case 'shift':
      if (event.down && settings.keyboardShift !== false) testLight('shiftCaps');
      return;
    case 'copy':
    case 'cut':
      if (settings.keyboardShortcuts === false) return;
      // main solo confirma si el portapapeles cambió de verdad (Ctrl+C en una terminal no copia nada)
      if (!(event.confirmed && showKeyCue(event.action))) testLight(event.action);
      return;
    case 'paste':
      if (settings.keyboardShortcuts === false) return;
      if (!showKeyCue('paste')) testLight('paste');
      return;
    default:
  }
}

/** Respaldo cuando Notch tiene el foco: el propio navegador avisa de copiar, cortar y pegar. */
export function handleClipboardEvent(kind) {
  if ((state.settings || {}).keyboardShortcuts === false) return;
  if (!showKeyCue(kind)) testLight(kind);
}
