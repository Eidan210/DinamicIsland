// =============================================================================
//  renderer/modules/fx.js — Efectos que responden a lo que haces
// -----------------------------------------------------------------------------
//  • Un destello cruza la isla cuando crece para contarte algo.
//  • Los widgets de Home se inclinan hacia el ratón y la luz lo sigue.
//  • Clawd reacciona al cambiar de página y al acercarle el ratón.
//  Todo es de una vez o sigue al puntero: aquí no hay bucles ni relojes.
// =============================================================================

import { $, animate, cssEasing, getMotionScale, isMotionReduced } from './utils.js';
import { state } from './state.js';
import { onShapeChange } from './island.js';
import { onPanelChange } from './panel.js';
import { onTabChange } from './tabs.js';
import { reactClawd } from './clawd.js';

const POINTER_MS = 33; // el ratón avisa hasta 240 veces por segundo; con 30 se ve igual
const MAX_TILT = 5; // grados
const GLINT_SHAPES = ['activity', 'banner', 'alert', 'charging', 'decision', 'call', 'ai-input', 'voice', 'expanded'];

function initGlint() {
  const glint = $('island-glint');
  let last = state.shape;
  let effect = null;
  onShapeChange((shape) => {
    if (shape === last) return;
    last = shape;
    effect?.cancel();
    if (!glint || !GLINT_SHAPES.includes(shape) || $('island').dataset.motion !== 'grow') return;
    const scale = getMotionScale();
    effect = animate(glint, [
      { opacity: 0, transform: 'translateX(-66%)' },
      { opacity: .92, offset: .33 },
      { opacity: 0, transform: 'translateX(66%)' },
    ], { duration: 510 * scale, delay: 78 * scale, easing: cssEasing('--spring-smooth') });
  });
}

function initTilt() {
  const grid = $('widgets');
  const home = $('home');
  if (!grid || !home) return;
  let current = null;
  let last = 0;
  const release = () => {
    if (!current) return;
    current.classList.remove('is-tilting'); // sin la clase, vuelve a su sitio con un muelle (motion.css)
    current.style.removeProperty('rotate');
    current = null;
  };
  grid.addEventListener('pointermove', (event) => {
    if (event.timeStamp - last < POINTER_MS) return;
    last = event.timeStamp;
    const widget = event.target instanceof Element ? event.target.closest('.widget') : null;
    if (!widget || home.dataset.editing === 'true' || event.pointerType === 'touch' || isMotionReduced()) return release();
    if (widget !== current) {
      release();
      current = widget;
      widget.classList.add('is-tilting');
    }
    const rect = widget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    widget.style.setProperty('--spot-x', `${(x * 100).toFixed(1)}%`);
    widget.style.setProperty('--spot-y', `${(y * 100).toFixed(1)}%`);
    // Eje en el plano, perpendicular a la dirección centro → ratón: el lado del ratón se hunde.
    const dx = x - 0.5;
    const dy = y - 0.5;
    const tilt = Math.min(1, Math.hypot(dx, dy) * 2) * MAX_TILT;
    widget.style.rotate = `${(-dy).toFixed(3)} ${dx.toFixed(3)} 0 ${tilt.toFixed(2)}deg`;
  });
  grid.addEventListener('pointerleave', release);
  onTabChange(name => { if (name !== 'home') release(); });
  onPanelChange(expanded => { if (!expanded) release(); });
}

function initClawdReactions() {
  onTabChange((name) => reactClawd(name));
  $('panel-clawd')?.addEventListener('pointerenter', () => reactClawd('hover'));
}

export function initFx() {
  initGlint();
  initTilt();
  initClawdReactions();
}
