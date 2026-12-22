// =============================================================================
//  modules/hidden-animations.js — Cerrar las animaciones que se quedan a medias
// -----------------------------------------------------------------------------
//  El panel cerrado y las pestañas que no se ven usan «content-visibility:
//  hidden»: Chrome deja de calcular lo que hay dentro. Si algo se estaba
//  animando justo entonces (basta el cambio de color de un botón), Chrome nunca
//  llega a darlo por terminado y, mientras exista, prepara un cuadro vacío en
//  CADA refresco de la pantalla: 60, 144 o 240 por segundo, para siempre. Con la
//  isla en reposo era casi la mitad de lo que gastaba.
//  finish() las lleva a su estado final, el mismo en el que habrían acabado.
// =============================================================================

/** Termina las animaciones de lo que no se ve. Devuelve cuántas había. */
export function finishHiddenAnimations(doc = document) {
  let count = 0;
  for (const animation of doc.getAnimations?.() || []) {
    if (animation.playState !== 'running' && animation.playState !== 'finished') continue; // en pausa no gastan
    const { effect } = animation;
    if (!effect?.target?.checkVisibility || effect.target.checkVisibility()) continue;
    if (!Number.isFinite(effect.getComputedTiming().endTime)) continue; // las que no acaban nunca tienen su propia pausa
    try { animation.finish(); count += 1; } catch { /* ya no existe */ }
  }
  return count;
}
