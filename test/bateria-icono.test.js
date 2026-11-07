// =============================================================================
//  test/bateria-icono.test.js — Icono de la batería del panel: cuerpo con
//  borde, carga metida con brillo y rayo verde. Las otras pilas no cambian.
// =============================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

describe('Icono de la batería (panel)', () => {
  const html = read('renderer/index.html');
  const css = read('renderer/styles.css');
  const big = html.slice(html.indexOf('battery-svg battery-big'), html.indexOf('</svg>', html.indexOf('battery-svg battery-big')));

  it('la carga va metida dentro del cuerpo y lleva un brillo que crece con --level', () => {
    assert.match(big, /<clipPath id="battery-shape"><rect x="1\.3" y="1\.3" width="23\.4" height="11\.4" rx="3\.2"/);
    assert.match(big, /<linearGradient id="battery-sheen"/);
    assert.match(big, /class="battery-level battery-sheen"/);
    assert.match(big, /<clipPath id="battery-clip"><rect class="battery-level" x="1\.3"/);
  });

  it('el número sigue en dos tonos (sobre lo lleno y sobre lo vacío)', () => {
    assert.match(big, /id="battery-text"/);
    assert.match(big, /id="battery-text-fill" x="13" y="10\.4" clip-path="url\(#battery-clip\)"/);
  });

  it('CSS: borde fino solo en la pila grande, brillo y rayo verde', () => {
    assert.match(css, /\.battery-big \.battery-shell \{[^}]*stroke: currentColor/);
    assert.match(css, /\.battery-level\.battery-sheen \{\s*fill: url\(#battery-sheen\)/);
    assert.match(css, /\.battery-bolt \{[^}]*color: #30d158/);
  });

  it('las pilas de la mini-muesca y del aviso de carga mantienen su geometría', () => {
    const status = html.slice(html.indexOf('id="status-battery"'), html.indexOf('id="status-battery-text"'));
    assert.match(status, /<rect class="battery-shell" width="26" height="14" rx="4\.4"/);
    assert.ok(!status.includes('battery-sheen'));
    assert.ok(html.includes('id="charging-battery-level"'));
  });
});
