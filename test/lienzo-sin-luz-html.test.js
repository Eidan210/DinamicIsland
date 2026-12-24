'use strict';

// Con Claude (u otra IA) trabajando y el panel abierto, se asomaba un hilo de color por las esquinas de
// abajo: la luz de la isla de HTML (island-coucou.css, «Luz pegada al borde») se seguía pintando como
// fondo debajo del lienzo. Mientras el lienzo pinta la isla, la isla de HTML no puede pintar ningún fondo.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = (file) => fs.readFileSync(path.join(__dirname, '..', 'renderer', file), 'utf8');

describe('El lienzo tapa del todo la luz de la isla de HTML', () => {
  it('con el lienzo encendido, la isla de HTML no tiene imagen de fondo', () => {
    const src = css('michi-luces.css');
    const start = src.indexOf(':root #stage #island[data-michi-canvas="on"] {');
    assert.ok(start >= 0, 'falta la regla del lienzo encendido');
    const rule = src.slice(start, src.indexOf('}', start));
    assert.match(rule, /background-image:\s*none\s*!important/);
  });

  it('la luz pegada al borde sigue pintándose como fondo (por eso hace falta el !important)', () => {
    assert.match(css('island-coucou.css'), /#island:has\(\.island-light\[data-active="true"\][^{]*\{\s*background-image:/);
  });
});
