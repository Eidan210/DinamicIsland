// =============================================================================
//  renderer/modules/island-canvas.js — ¿La isla la pinta el lienzo?
// -----------------------------------------------------------------------------
//  Cuando michi-lienzo.js dibuja la isla, su HTML sigue ahí (recibe los clics y
//  dice dónde está) pero no se ve. Todo lo que se mueve en ese HTML —el
//  ecualizador, la barra de la canción, la letra, el Michi de HTML— se puede
//  parar del todo: antes seguía gastando CPU por debajo sin que nadie lo viera.
//
//    islandOnCanvas()               ¿ahora mismo la pinta el lienzo?
//    onIslandCanvasChange(listener) avisa al pasar de una a otra
// =============================================================================

const island = () => (typeof document !== 'undefined' ? document.getElementById?.('island') : null);

export function islandOnCanvas() {
  return island()?.dataset?.michiCanvas === 'on';
}

const listeners = [];
let observer = null;

export function onIslandCanvasChange(listener) {
  listeners.push(listener);
  const element = island();
  if (observer || !element || typeof MutationObserver !== 'function') return;
  let last = islandOnCanvas();
  observer = new MutationObserver(() => {
    const next = islandOnCanvas();
    if (next === last) return;
    last = next;
    for (const notify of listeners) notify(next);
  });
  observer.observe(element, { attributes: true, attributeFilter: ['data-michi-canvas'] });
}
