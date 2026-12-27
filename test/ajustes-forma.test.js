'use strict';

// Ajustes › Forma: las muestras centradas y los nombres de hoy.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');

describe('Ajustes › Forma', () => {
  it('la isla de cada muestra va centrada: se corre medio ancho una sola vez', () => {
    const rule = /\.island-choice \.style-sketch i \{([^}]*left: 50%[^}]*)\}/.exec(read('renderer', 'casa-michi.css'))[1];
    assert.match(rule, /transform: none;/);
    assert.match(rule, /translate: -50% 0;/);
  });

  it('las formas se llaman igual en todas partes', () => {
    const html = read('renderer', 'casa-clawd.html');
    assert.ok(html.includes('Para Cerca del borde y Flotante.'));
    assert.doesNotMatch(html + read('renderer', 'casa-clawd.js'), /Clásica|Integrada/);
  });
});
