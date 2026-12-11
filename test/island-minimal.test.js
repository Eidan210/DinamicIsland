// Capa minimalista: se carga la última y no rompe la accesibilidad.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'renderer', 'island-minimal.css'), 'utf8');

test('island-minimal.css se carga justo después de island-fusion.css', () => {
  const fusion = html.indexOf('island-fusion.css');
  const minimal = html.indexOf('island-minimal.css');
  assert.ok(fusion > 0 && minimal > fusion);
});

test('ningún texto baja de 10 px', () => {
  for (const match of css.matchAll(/font-size:\s*([\d.]+)px/g)) {
    assert.ok(Number(match[1]) >= 10, `font-size ${match[1]}px`);
  }
});

test('mantiene contraste forzado y no quita el foco visible', () => {
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.doesNotMatch(css, /outline:\s*(none|0)/);
  assert.doesNotMatch(css, /:focus-visible[^{]*\{[^}]*outline:\s*none/);
});

test('el color de los accesos solo aparece cuando están activos', () => {
  assert.match(css, /\.coucou-pill-icon,[\s\S]*?background: var\(--minimal-chip\);[\s\S]*?color: var\(--text-strong\);/);
  assert.match(css, /\.coucou-pill\[data-active="true"\] \.coucou-pill-icon[\s\S]*?background: var\(--pill-tone\);/);
});
