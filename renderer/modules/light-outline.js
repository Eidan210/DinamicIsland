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

export function notchOutline(width, height, radii, inset = 0.7, earHeight = 12) {
  if (!(width > inset * 2 && height > inset * 2)) return '';
  const pairs = radii.map(value => {
    const parts = String(value).split(/\s+/);
    const length = (part, size) => (parseFloat(part) || 0) * (part?.endsWith('%') ? size / 100 : 1);
    return [length(parts[0], width), length(parts[1] || parts[0], height)];
  });
  const [, , br, bl] = pairs;
  const maxR = Math.max(0, Math.min(width / 2, height - earHeight));
  const brX = Math.max(0, Math.min(br[0], maxR) - inset);
  const brY = Math.max(0, Math.min(br[1], maxR) - inset);
  const blX = Math.max(0, Math.min(bl[0], maxR) - inset);
  const blY = Math.max(0, Math.min(bl[1], maxR) - inset);
  const x = inset;
  const right = width - inset;
  const bottom = height - inset;
  const startY = Math.min(earHeight, bottom - Math.max(blY, brY));
  return `M ${x} ${startY} V ${bottom - blY} A ${blX} ${blY} 0 0 0 ${x + blX} ${bottom}`
    + ` H ${right - brX} A ${brX} ${brY} 0 0 0 ${right} ${bottom - brY} V ${startY}`;
}

export function initLightOutline(light, island) {
  const outline = light?.querySelector?.('.light-outline-path');
  if (!outline?.setAttribute || !island || typeof ResizeObserver === 'undefined') return;
  const update = () => {
    if (light.dataset.effect !== 'music' || light.dataset.active !== 'true' || island.dataset.shape === 'expanded') return;
    const style = getComputedStyle(light);
    const radii = [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomRightRadius,
      style.borderBottomLeftRadius,
    ];
    const isAttachedNotch = style.getPropertyValue('--notch-shoulders').trim() === '1'
      && (parseFloat(radii[0]) || 0) === 0
      && (parseFloat(radii[1]) || 0) === 0;
    const path = isAttachedNotch
      ? notchOutline(parseFloat(style.width), parseFloat(style.height), radii, 0.7, 12)
      : roundedOutline(parseFloat(style.width), parseFloat(style.height), radii);
    if (outline.getAttribute('d') !== path) outline.setAttribute('d', path);
  };
  new ResizeObserver(update).observe(light);
  const changes = new MutationObserver(update);
  changes.observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-island-style', 'data-island-clock'],
  });
  changes.observe(island, {
    attributes: true, attributeFilter: ['data-shape'],
  });
  changes.observe(light, {
    attributes: true, attributeFilter: ['data-active', 'data-effect'],
  });
  island.addEventListener('transitionend', event => { if (event.target === island) update(); });
  island.addEventListener('island-morph-end', update);
  update();
}
