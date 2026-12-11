// =============================================================================
//  renderer/modules/shop-look.js — Dibuja el tema y el accesorio de la tienda
// -----------------------------------------------------------------------------
//  main/store.js ya revisó cada artículo (main/store-items-core.js). Aquí se
//  vuelve a mirar todo con la misma lista cerrada, por si acaso: solo colores
//  #rrggbb en variables CSS propias y figuras SVG hechas con createElementNS.
//  Nada se mete como texto HTML.
// =============================================================================

const NS = 'http://www.w3.org/2000/svg';
const hex = /^#[0-9a-f]{6}$/i;
const SHAPES = {
  path: ['d'], rect: ['x', 'y', 'width', 'height', 'rx'], circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'], polygon: ['points'],
};
const pathText = /^[MmLlHhVvZzCcSsQqTtAa\d\s.,eE+-]{1,900}$/;
const pointsText = /^[\d\s.,-]{3,600}$/;

const paint = (value) => (value === 'none' || (typeof value === 'string' && hex.test(value)) ? value : null);

function rgba(color, alpha) {
  const value = parseInt(color.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

/** Variables CSS de un tema (solo las propias de la tienda). */
export function shopVariables(colors) {
  if (!colors || !hex.test(colors.accent || '')) return null;
  const light = hex.test(colors.accentLight || '') ? colors.accentLight : colors.accent;
  const vars = {
    '--store-accent': colors.accent, '--store-accent-soft': rgba(colors.accent, 0.16),
    '--store-accent-light': light, '--store-accent-light-soft': rgba(light, 0.12),
  };
  if (hex.test(colors.eye || '')) Object.assign(vars, { '--store-eye': colors.eye, '--store-eye-glow': rgba(colors.eye, 0.55) });
  if (hex.test(colors.kittenEye || '')) vars['--store-kitten-eye'] = colors.kittenEye;
  return vars;
}

const VARIABLES = ['--store-accent', '--store-accent-soft', '--store-accent-light', '--store-accent-light-soft',
  '--store-eye', '--store-eye-glow', '--store-kitten-eye'];

/** Pone (o quita, con null) los colores de un tema en un elemento. */
export function applyShopColors(element, colors) {
  const vars = shopVariables(colors);
  for (const name of VARIABLES) {
    if (vars?.[name]) element.style.setProperty(name, vars[name]);
    else element.style.removeProperty(name);
  }
  element.dataset.storeTheme = vars ? 'on' : '';
  element.dataset.storeEye = vars?.['--store-eye'] ? 'on' : '';
}

/** Las figuras de un accesorio dentro de un <g>, o null si alguna no es válida. */
export function buildAccessory(doc, accessory, className = 'kitten-hat kitten-hat-store') {
  if (!accessory || accessory.slot !== 'head' || !Array.isArray(accessory.shapes) || !accessory.shapes.length || accessory.shapes.length > 48) return null;
  const group = doc.createElementNS(NS, 'g');
  group.setAttribute('class', className);
  for (const shape of accessory.shapes) {
    const attrs = SHAPES[shape?.tag];
    if (!attrs) return null;
    const node = doc.createElementNS(NS, shape.tag);
    for (const name of attrs) {
      const value = shape[name];
      if (value === undefined && name === 'rx' && shape.tag === 'rect') continue;
      if (name === 'd' ? !pathText.test(value || '') : name === 'points' ? !pointsText.test(value || '') : !Number.isFinite(value)) return null;
      node.setAttribute(name, String(value));
    }
    const fill = paint(shape.fill);
    if (!fill) return null;
    node.setAttribute('fill', fill);
    if (shape.stroke !== undefined) {
      const stroke = paint(shape.stroke);
      if (!stroke) return null;
      node.setAttribute('stroke', stroke);
    }
    for (const name of ['stroke-width', 'opacity']) {
      if (shape[name] === undefined) continue;
      if (!Number.isFinite(shape[name])) return null;
      node.setAttribute(name, String(shape[name]));
    }
    group.appendChild(node);
  }
  return group;
}
