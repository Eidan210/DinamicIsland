// =============================================================================
//  main/store-items-core.js — Formato seguro de los temas y accesorios de la tienda
// -----------------------------------------------------------------------------
//  Lo usan la app (al recibir el catálogo) y el servidor (al publicarlo). Un
//  artículo nunca trae CSS, HTML ni SVG en texto:
//    • tema:      solo colores #rrggbb para una lista cerrada de variables.
//    • accesorio: figuras sueltas (path, rect, circle, ellipse, polygon) con
//                 números, colores #rrggbb y nada más. Se dibujan sobre la
//                 cabeza del gatito con las mismas coordenadas que sus gorros.
//  Los SVG que dibujes se pasan a este formato con `npm run store:svg`, que
//  rechaza cualquier cosa fuera de esa lista (scripts, enlaces, estilos,
//  imágenes, filtros, texto…). Así lo que llega a la isla ya está revisado.
// =============================================================================

'use strict';

const idPattern = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const hexPattern = /^#[0-9a-f]{6}$/i;
const COLOR_KEYS = ['accent', 'accentLight', 'eye', 'kittenEye'];
const SLOTS = ['head'];
// Packs de temporada: un tema + (opcional) un accesorio + un estilo de isla de esta lista.
const ISLAND_STYLES = ['clasico', 'contorno', 'brillo'];
const seasonPattern = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MAX_SHAPES = 48;
const MAX_ITEMS = 60;
const LIMIT = 20; // las coordenadas viven alrededor de la frente del gatito
const SHAPES = {
  path: ['d'],
  rect: ['x', 'y', 'width', 'height', 'rx'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  polygon: ['points'],
};
const PAINT = ['fill', 'stroke', 'stroke-width', 'opacity'];
const SIZES = new Set(['width', 'height', 'r', 'rx', 'ry']);
const numberPattern = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const pathPattern = /^[MmLlHhVvZzCcSsQqTtAa\d\s.,eE+-]{1,900}$/;

const clean = (text, limit) => typeof text === 'string' ? text.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, limit) : '';
const round = value => Math.round(value * 1000) / 1000;

function numbersInRange(text) {
  const numbers = text.match(numberPattern) || [];
  return numbers.length <= 400 && numbers.every(value => Number.isFinite(Number(value)) && Math.abs(Number(value)) <= LIMIT);
}

function paint(value, allowNone) {
  if (allowNone && value === 'none') return 'none';
  return typeof value === 'string' && hexPattern.test(value) ? value.toLowerCase() : null;
}

/** Una figura revisada, o null si trae algo que no está en la lista. */
function cleanShape(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const attrs = SHAPES[raw.tag];
  if (!attrs) return null;
  const allowed = new Set(['tag', ...attrs, ...PAINT]);
  if (Object.keys(raw).some(key => !allowed.has(key))) return null;
  const shape = { tag: raw.tag };
  for (const key of attrs) {
    const value = raw[key];
    if (key === 'd') {
      if (typeof value !== 'string' || !pathPattern.test(value) || !/^\s*[Mm]/.test(value) || !numbersInRange(value)) return null;
      shape.d = value.replace(/\s+/g, ' ').trim();
    } else if (key === 'points') {
      if (typeof value !== 'string' || !/^[\d\s.,-]{3,600}$/.test(value) || !numbersInRange(value)) return null;
      const count = value.match(numberPattern)?.length || 0;
      if (count < 6 || count % 2) return null;
      shape.points = value.replace(/\s+/g, ' ').trim();
    } else if (value === undefined && raw.tag === 'rect' && key === 'rx') {
      continue;
    } else {
      const number = Number(value);
      if (typeof value === 'boolean' || value === null || value === '' || !Number.isFinite(number) || Math.abs(number) > LIMIT) return null;
      if (SIZES.has(key) && number < 0) return null;
      shape[key] = round(number);
    }
  }
  const fill = raw.fill === undefined ? null : paint(raw.fill, true);
  const stroke = raw.stroke === undefined ? null : paint(raw.stroke, true);
  if ((raw.fill !== undefined && !fill) || (raw.stroke !== undefined && !stroke)) return null;
  shape.fill = fill || '#000000';
  if (stroke) shape.stroke = stroke;
  if (raw['stroke-width'] !== undefined) {
    const width = Number(raw['stroke-width']);
    if (typeof raw['stroke-width'] === 'boolean' || !Number.isFinite(width) || width < 0 || width > 2) return null;
    shape['stroke-width'] = round(width);
  }
  if (raw.opacity !== undefined) {
    const opacity = Number(raw.opacity);
    if (typeof raw.opacity === 'boolean' || !Number.isFinite(opacity) || opacity < 0 || opacity > 1) return null;
    shape.opacity = round(opacity);
  }
  return shape;
}

function cleanShapes(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_SHAPES) return null;
  const shapes = list.map(cleanShape);
  return shapes.every(Boolean) ? shapes : null;
}

function cleanColors(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (Object.keys(raw).some(key => !COLOR_KEYS.includes(key))) return null;
  const colors = {};
  for (const key of COLOR_KEYS) {
    if (raw[key] === undefined) continue;
    const value = paint(raw[key], false);
    if (!value) return null;
    colors[key] = value;
  }
  return colors.accent ? colors : null;
}

function cleanSeason(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (Object.keys(raw).some(key => !['from', 'to'].includes(key))) return null;
  return seasonPattern.test(raw.from) && seasonPattern.test(raw.to) ? { from: raw.from, to: raw.to } : null;
}

/** ¿Hoy cae en la temporada del pack? Admite temporadas que cruzan el año (12-01 → 01-06). */
function inSeason(season, date = new Date()) {
  if (!season) return false;
  const d = date instanceof Date ? date : new Date(date);
  const today = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return season.from <= season.to ? today >= season.from && today <= season.to : today >= season.from || today <= season.to;
}

/**
 * Revisa un artículo del catálogo. Acepta el formato del archivo del servidor
 * (amountInCents, vatInCents) y el ya publicado (amount, vat).
 * Devuelve { ok: true, item } o { ok: false, error }.
 */
function validateItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'El artículo debe ser un objeto.' };
  const id = typeof raw.id === 'string' ? raw.id : '';
  if (!idPattern.test(id)) return { ok: false, error: 'El id debe tener de 1 a 40 letras minúsculas, números o guiones.' };
  const name = clean(raw.name, 40);
  if (!name) return { ok: false, error: `${id}: falta el nombre.` };
  const amount = raw.amountInCents ?? raw.amount;
  const vat = raw.vatInCents ?? raw.vat ?? 0;
  if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(vat) || vat < 0 || vat > amount) {
    return { ok: false, error: `${id}: el precio y el IVA deben ser centavos enteros (IVA ≤ precio).` };
  }
  const item = { id, kind: raw.kind, name, description: clean(raw.description, 160), amount, vat, currency: 'COP' };
  if (raw.kind === 'theme') {
    const colors = cleanColors(raw.colors);
    if (!colors) return { ok: false, error: `${id}: un tema solo lleva colores #rrggbb en ${COLOR_KEYS.join(', ')} (accent es obligatorio).` };
    item.colors = colors;
  } else if (raw.kind === 'accessory') {
    const accessory = raw.accessory;
    if (!accessory || !SLOTS.includes(accessory.slot)) return { ok: false, error: `${id}: el accesorio necesita slot "head".` };
    const shapes = cleanShapes(accessory.shapes);
    if (!shapes) return { ok: false, error: `${id}: alguna figura del accesorio no está permitida (máximo ${MAX_SHAPES}).` };
    item.accessory = { slot: accessory.slot, shapes };
  } else if (raw.kind === 'pack') {
    const colors = cleanColors(raw.colors);
    if (!colors) return { ok: false, error: `${id}: un pack lleva colores como un tema (accent es obligatorio).` };
    item.colors = colors;
    if (raw.accessory !== undefined) {
      if (!raw.accessory || !SLOTS.includes(raw.accessory.slot)) return { ok: false, error: `${id}: el accesorio del pack necesita slot "head".` };
      const shapes = cleanShapes(raw.accessory.shapes);
      if (!shapes) return { ok: false, error: `${id}: alguna figura del accesorio del pack no está permitida.` };
      item.accessory = { slot: raw.accessory.slot, shapes };
    }
    const style = raw.island?.style ?? 'clasico';
    if (!ISLAND_STYLES.includes(style)) return { ok: false, error: `${id}: el estilo de la isla debe ser ${ISLAND_STYLES.join(', ')}.` };
    item.island = { style };
    if (raw.season !== undefined) {
      const season = cleanSeason(raw.season);
      if (!season) return { ok: false, error: `${id}: la temporada va como { "from": "MM-DD", "to": "MM-DD" }.` };
      item.season = season;
    }
  } else {
    return { ok: false, error: `${id}: el tipo debe ser "theme", "accessory" o "pack".` };
  }
  return { ok: true, item };
}

/** Revisa una lista entera: los artículos rotos se descartan y se informan. */
function validateCatalog(list) {
  const items = [];
  const errors = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list.slice(0, MAX_ITEMS) : []) {
    const result = validateItem(raw);
    if (!result.ok) errors.push(result.error);
    else if (seen.has(result.item.id)) errors.push(`${result.item.id}: id repetido.`);
    else {
      seen.add(result.item.id);
      items.push(result.item);
    }
  }
  return { items, errors };
}

/**
 * Pasa un SVG revisado a figuras. Solo admite una etiqueta <svg> con figuras
 * cerradas (<path …/>, <rect …/>, …) y atributos de la lista. Lanza un error
 * que dice qué sobra.
 */
function svgToShapes(text) {
  if (typeof text !== 'string' || text.length > 60_000) throw new Error('El SVG está vacío o es demasiado grande.');
  const body = text.replace(/^﻿/, '').replace(/^\s*<\?xml[^>]*\?>/, '').trim();
  const root = /^<svg(\s[^<>]*)?>([\s\S]*)<\/svg>$/.exec(body);
  if (!root) throw new Error('El archivo debe ser una sola etiqueta <svg>…</svg>.');
  const rootAttrs = root[1] || '';
  for (const [, name] of rootAttrs.matchAll(/([\w:-]+)\s*=/g)) {
    if (!['xmlns', 'viewBox', 'width', 'height'].includes(name)) throw new Error(`Atributo no permitido en <svg>: ${name}.`);
  }
  const shapes = [];
  let rest = root[2];
  const tagPattern = /^\s*<([a-z]+)((?:\s+[a-z-]+="[^"<>]*")*)\s*\/>/;
  while (rest.trim()) {
    const match = tagPattern.exec(rest);
    if (!match) throw new Error('Solo se aceptan figuras cerradas (path, rect, circle, ellipse, polygon) sin texto, grupos ni comentarios.');
    const [whole, tag, attrText] = match;
    if (!SHAPES[tag]) throw new Error(`Etiqueta no permitida: <${tag}>.`);
    const raw = { tag };
    for (const [, name, value] of attrText.matchAll(/([a-z-]+)="([^"]*)"/g)) {
      if (![...SHAPES[tag], ...PAINT].includes(name)) throw new Error(`Atributo no permitido en <${tag}>: ${name}.`);
      raw[name] = value;
    }
    const shape = cleanShape(raw);
    if (!shape) throw new Error(`Valores no permitidos en <${tag}> (colores #rrggbb y números entre -${LIMIT} y ${LIMIT}).`);
    shapes.push(shape);
    rest = rest.slice(whole.length);
  }
  if (!shapes.length || shapes.length > MAX_SHAPES) throw new Error(`El accesorio debe tener entre 1 y ${MAX_SHAPES} figuras.`);
  return shapes;
}

module.exports = { COLOR_KEYS, SLOTS, ISLAND_STYLES, inSeason, cleanSeason, SHAPES, PAINT, MAX_SHAPES, idPattern, cleanShape, cleanColors, validateItem, validateCatalog, svgToShapes };
