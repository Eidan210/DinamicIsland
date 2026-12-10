// =============================================================================
//  renderer/modules/motion.js — ¿Animar o no?
// -----------------------------------------------------------------------------
//  settings.json → "animations":
//    "always"  anima siempre (por defecto). Muchos portátiles gamer traen
//              apagados los "Efectos de animación" de Windows para ir más
//              rápidos; Notch anima igual.
//    "system"  como Windows: si tienes los "Efectos de animación" apagados
//              (Configuración → Accesibilidad → Efectos visuales), no anima.
//    "off"     no anima nunca.
//  Lo apuntamos en <html data-reduce-motion="true|false">: styles.css (al
//  final) y utils.js (animate, setRollingText) lo miran.
// =============================================================================

import { state } from './state.js';
import { finishMotion, getMotionScale } from './utils.js';

// Lo que pide Windows (cambia al momento si tocas el ajuste de Windows).
const systemReduce = window.matchMedia('(prefers-reduced-motion: reduce)');

export function applyMotionSetting() {
  const mode = state.settings.animations;
  const reduce = mode === 'off' || (mode === 'system' && systemReduce.matches);
  const dataset = document.documentElement.dataset;
  const nextAnimations = String(mode || 'always');
  if (dataset.animations !== nextAnimations) dataset.animations = nextAnimations;
  if (dataset.reduceMotion !== String(reduce)) dataset.reduceMotion = String(reduce);
}

export function initMotion() {
  systemReduce.addEventListener('change', applyMotionSetting);
  applyMotionSetting();
  new MutationObserver(() => {
    if (!getMotionScale()) finishMotion();
  }).observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-reduce-motion', 'data-animation-suspended', 'data-animations'],
  });
  document.addEventListener('visibilitychange', () => {
    if (!getMotionScale()) finishMotion();
  });
}
