// Ajustes (Casa de Clawd) con el diseño del hub de Cou Cou (MIT), sin su marca.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const css = read('renderer/casa-coucou.css');
const html = read('renderer/casa-clawd.html');
const code = css.replace(/\/\*[\s\S]*?\*\//g, '');

test('la hoja se carga justo antes del sistema Michi Pro y cita la licencia MIT', () => {
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]);
  assert.equal(links.at(-1), 'casa-pro.css');
  assert.equal(links.at(-2), 'casa-coucou.css');
  assert.match(css, /MIT/);
  assert.match(css, /THIRD_PARTY_NOTICES\.md/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /MIT/);
});

test('sin marca, mascota ni recursos de terceros', () => {
  assert.doesNotMatch(code, /coucou|cou cou/i);
  assert.doesNotMatch(code, /url\(/);
});

test('rendimiento: sin desenfoques, halos radiales, bucles ni !important', () => {
  assert.doesNotMatch(code, /blur\(/);
  assert.doesNotMatch(code, /radial-gradient/);
  assert.doesNotMatch(code, /\binfinite\b/);
  assert.doesNotMatch(code, /!important/);
});

test('accesibilidad: textos de 10 px o más, foco visible, contraste forzado y movimiento reducido', () => {
  for (const match of code.matchAll(/font(?:-size)?:\s*(?:\d{3}\s+)?([\d.]+)px/g)) {
    assert.ok(Number(match[1]) >= 10, `font ${match[1]}px`);
  }
  assert.match(code, /:focus-visible[\s\S]*?outline: 2px solid/);
  assert.doesNotMatch(code, /outline:\s*(none|0)\b/);
  assert.match(code, /@media \(forced-colors: active\)/);
  assert.match(code, /prefers-reduced-motion|data-reduce-motion/);
});

test('tiene tokens propios para el tema claro', () => {
  assert.match(code, /data-theme="light"[\s\S]*?--casa-panel:/);
});

test('cada página abre con una banda con su tono y agrupa sus filas en una tarjeta', () => {
  assert.match(code, /\.casa-section > \.section-head \{[\s\S]*?min-height: 116px;[\s\S]*?var\(--casa-hue\)/);
  assert.match(code, /#sec-avisos \{ --casa-hue:/);
  assert.match(code, /:not\(:has\(\+ :is\(\.form-group, \.form-group-toggle\)\)\)/);
});
