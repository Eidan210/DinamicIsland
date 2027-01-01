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
//    whenIslandStill(fn)            hace `fn` cuando la isla del lienzo deja de moverse
//                                   (o ya, si está quieta o no la pinta el lienzo)
//    setIslandStill(still)          el lienzo dice si la isla está quieta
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

// Lo que obliga a recalcular los estilos de toda la página (los colores de la portada en la raíz) cuesta
// decenas de milisegundos: hecho mientras la isla crece, se come cuadros y la animación se traba. Se deja
// para cuando la isla ya llegó a su sitio, que un cuadro de más quieta no se nota.
let still = true;
let waiting = [];
let backup = 0;

export function setIslandStill(next) {
  still = Boolean(next);
  if (still && waiting.length) flush();
}

function flush() {
  clearTimeout(backup);
  backup = 0;
  const now = waiting;
  waiting = [];
  for (const fn of now) fn();
}

export function whenIslandStill(fn) {
  if (still || !islandOnCanvas()) { fn(); return; }
  waiting.push(fn);
  // por si el lienzo deja de pintar (ventana oculta): no se queda esperando para siempre
  if (!backup) backup = setTimeout(flush, 1500);
}
