// Un trazo dentro del contorno evita las costuras de dos máscaras CSS superpuestas.
// Conserva los cuatro radios, incluido el borde superior plano del estilo attached.
export function roundedOutline(width, height, radii, inset = 1.25) {
  if (!(width > inset * 2 && height > inset * 2)) return '';
  const pairs = radii.map(value => {
    const parts = String(value).split(/\s+/);
    const length = (part, size) => (parseFloat(part) || 0) * (part?.endsWith('%') ? size / 100 : 1);
    return [length(parts[0], width), length(parts[1] || parts[0], height)];
  });
  const [tl, tr, br, bl] = pairs;
  const scale = Math.min(1, width / (tl[0] + tr[0] || 1), width / (bl[0] + br[0] || 1),
    height / (tl[1] + bl[1] || 1), height / (tr[1] + br[1] || 1));
  for (const pair of pairs) {
    pair[0] = Math.max(0, pair[0] * scale - inset);
    pair[1] = Math.max(0, pair[1] * scale - inset);
  }
  const x = inset, y = inset, right = width - inset, bottom = height - inset;
  return `M ${x + tl[0]} ${y} H ${right - tr[0]} A ${tr[0]} ${tr[1]} 0 0 1 ${right} ${y + tr[1]}`
    + ` V ${bottom - br[1]} A ${br[0]} ${br[1]} 0 0 1 ${right - br[0]} ${bottom}`
    + ` H ${x + bl[0]} A ${bl[0]} ${bl[1]} 0 0 1 ${x} ${bottom - bl[1]}`
    + ` V ${y + tl[1]} A ${tl[0]} ${tl[1]} 0 0 1 ${x + tl[0]} ${y} Z`;
}

export function initLightOutline(light, island) {
  const outline = light?.querySelector?.('.light-outline-path');
  if (!outline?.setAttribute || !island || typeof ResizeObserver === 'undefined') return;
  const update = () => {
    const style = getComputedStyle(light);
    const path = roundedOutline(parseFloat(style.width), parseFloat(style.height),
      [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius]);
    if (outline.getAttribute('d') !== path) outline.setAttribute('d', path);
  };
  new ResizeObserver(update).observe(light);
  new MutationObserver(update).observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-island-style', 'data-island-clock'],
  });
  island.addEventListener('transitionend', event => { if (event.target === island) update(); });
  update();
}
