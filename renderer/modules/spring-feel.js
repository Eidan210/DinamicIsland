// =============================================================================
//  renderer/modules/spring-feel.js — Animaciones con rebote (Premium)
// -----------------------------------------------------------------------------
//  settings.json → "springBounce": "normal" (las curvas de siempre), "suave"
//  (llega sin pasarse) o "vivo" (se pasa un poco y vuelve, como un muelle).
//  Cambia las variables --spring-* de motion-tokens.css en <html>, así que
//  todo lo que ya anima con ellas (CSS y utils.cssEasing) lo nota al momento.
//  Sin DOM al cargar: lo prueba test/plus-tanda-j.test.js.
// =============================================================================

export const BOUNCE_MODES = ['normal', 'suave', 'vivo'];

// zeta = amortiguación (1 = sin pasarse); omega = rapidez, para que quede quieto al final.
const FEEL = {
  suave: { zeta: 1, omega: 7.6 },
  vivo: { zeta: 0.5, omega: 9 },
};

// Las curvas que cambian. Los alias también van en línea: utils.cssEasing guarda
// el valor de la hoja y solo vuelve a leer lo que está escrito en <html>.
const VARS = ['--spring-view', '--spring-snappy', '--spring-island-open', '--spring-smooth', '--spring-bounce', '--spring-bouncy', '--spring-open'];

/** Posición de un muelle que va de 0 a 1, en t de 0 a 1. */
export function springAt(t, zeta, omega) {
  if (t <= 0) return 0;
  if (zeta >= 1) return 1 - Math.exp(-omega * t) * (1 + omega * t);
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * omega * t) * (Math.cos(damped * t) + (zeta * omega / damped) * Math.sin(damped * t));
}

/** Curva CSS linear(...) con `points` muestras; empieza en 0 y acaba en 1. */
export function springCurve(zeta, omega, points = 34) {
  const values = [];
  for (let i = 0; i < points; i += 1) values.push(Number(springAt(i / (points - 1), zeta, omega).toFixed(4)));
  values[0] = 0;
  values[values.length - 1] = 1;
  return `linear(${values.join(', ')})`;
}

/** Cuánto se pasa la curva de 1 (0 = nada). */
export function overshoot(zeta, omega) {
  let peak = 0;
  for (let i = 0; i <= 200; i += 1) peak = Math.max(peak, springAt(i / 200, zeta, omega));
  return Math.max(0, peak - 1);
}

export function curvesFor(mode) {
  const feel = FEEL[mode];
  if (!feel) return null;
  const curve = springCurve(feel.zeta, feel.omega);
  return Object.fromEntries(VARS.map(name => [name, curve]));
}

export function applyBounce(mode, root = document.documentElement) {
  const curves = curvesFor(BOUNCE_MODES.includes(mode) ? mode : 'normal');
  for (const name of VARS) {
    if (curves) root.style.setProperty(name, curves[name]);
    else root.style.removeProperty(name);
  }
  root.dataset.bounce = curves ? mode : 'normal';
}

export function initSpringFeel(getSettings, onSettingsChange) {
  const apply = () => applyBounce(getSettings()?.springBounce);
  apply();
  onSettingsChange?.(apply);
}
