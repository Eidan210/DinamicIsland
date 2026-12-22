// =============================================================================
//  renderer/modules/clip-page.js — La página Portapapeles: sus dos partes
// -----------------------------------------------------------------------------
//  Arriba a la izquierda se elige qué se ve (como un control segmentado de iOS):
//    clips → lo que copiaste (clipboard.js)
//    files → la bandeja de archivos (tray.js)
//  El fondo del botón elegido se desliza de uno a otro, y cada parte entra
//  desde su lado. Este módulo solo cambia de parte y lleva los contadores.
// =============================================================================

import { $, animate, bindSegmentKeys, cssEasing, getMotionScale, setText, syncSegmentTabs } from './utils.js';
import { state } from './state.js';
import { getCurrentTab } from './tabs.js';

const SEGMENTS = ['clips', 'files'];

const page = $('clip-page');
const indicator = $('clip-segment-indicator');
const buttons = [...document.querySelectorAll('#clip-segments .segment')];
const counts = { clips: $('clips-count'), files: $('files-count') };
const listeners = [];

let segment = 'clips';
let segmentEntrance = null;

/** La parte que se ve ahora: 'clips' o 'files'. */
export function getSegment() {
  return segment;
}

/** ¿Se está viendo esta parte ahora mismo (panel abierto en Portapapeles)? */
export function isSegmentVisible(name) {
  return state.isExpanded && getCurrentTab() === 'clipboard' && segment === name;
}

/** Avisa a `listener(parte)` cada vez que cambia la parte que se ve. */
export function onSegmentChange(listener) {
  listeners.push(listener);
}

/** El número junto a cada parte ("12"); 0 = sin número. */
export function setSegmentCount(name, count) {
  if (!counts[name]) return;
  const text = count ? String(count) : '';
  if (counts[name].textContent === text) return;
  setText(counts[name], text);
  if (state.isExpanded && getCurrentTab() === 'clipboard') moveSegmentIndicator(false);
}

/** Coloca el fondo deslizante debajo del botón elegido. */
export function moveSegmentIndicator(withAnimation) {
  const active = buttons.find((button) => button.dataset.segment === segment);
  if (!active) return;
  indicator.classList.toggle('no-animation', !withAnimation);
  indicator.style.setProperty('--indicator-x', `${active.offsetLeft}px`);
  indicator.style.setProperty('--indicator-width', `${active.offsetWidth}px`);
}

/** Enseña una de las dos partes. */
export function showSegment(name) {
  if (!SEGMENTS.includes(name) || name === segment) return;
  const previous = segment;
  segment = name;
  page.dataset.segment = name;
  syncSegmentTabs(buttons, name);
  const visible = state.isExpanded && getCurrentTab() === 'clipboard';
  moveSegmentIndicator(visible);
  segmentEntrance?.cancel();
  segmentEntrance = null;

  // El segmento entra con un desplazamiento breve en su dirección.
  if (visible) {
    const direction = SEGMENTS.indexOf(name) > SEGMENTS.indexOf(previous) ? 1 : -1;
    segmentEntrance = animate(
      page.querySelector(`.clip-pane[data-pane="${name}"]`),
      [
        { opacity: .48, translate: `${12 * direction}px 2px`, scale: .992 },
        { opacity: 1, translate: '0 0', scale: 1 },
      ],
      { duration: Math.round(290 * getMotionScale()), easing: cssEasing('--spring-smooth') }
    );
  }
  listeners.forEach((listener) => listener(name, previous));
}

export function initClipPage() {
  syncSegmentTabs(buttons, segment);
  bindSegmentKeys(buttons, (button) => showSegment(button.dataset.segment));
  buttons.forEach((button) => button.addEventListener('click', () => showSegment(button.dataset.segment)));
  // su atajo o su aviso piden el Portapapeles: que no se abra en la Bandeja porque la dejaste ahí
  window.notch.onShowTab?.((name) => { if (name === 'clipboard') showSegment('clips'); });
  moveSegmentIndicator(false);
}
