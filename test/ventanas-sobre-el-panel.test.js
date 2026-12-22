'use strict';

// La lupa (y Ctrl+K) abren el buscador encima del panel dibujado. El dibujo esconde el HTML de la isla,
// y durante un tiempo escondió también esa ventana: se abría sin verse y bloqueaba el panel.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const css = read('renderer/michi-luces.css');
const CANVAS = ':root #stage #island[data-michi-canvas="on"]';

describe('ventanas que se abren sobre el panel dibujado', () => {
  it('lo que esconde el HTML de la isla deja fuera las ventanas abiertas y lo que llevan dentro', () => {
    const hide = css.match(/[^{}]+\{\s*visibility: hidden !important;\s*\}/g).filter(rule => rule.includes(`${CANVAS} *`));
    assert.equal(hide.length, 1);
    assert.match(hide[0], /:not\([^{]*\.michi-dialog\[open\], \.michi-dialog\[open\] \*\)/);
    const show = css.slice(css.indexOf(`${CANVAS} .michi-dialog[open] {`)).split('}')[0];
    assert.match(show, /visibility: visible/);
    assert.match(show, /pointer-events: auto/, 'el panel de detrás tiene los clics apagados');
  });

  it('todas las ventanas del panel llevan esa clase', () => {
    const dialogs = read('renderer/index.html').match(/<dialog\b[^>]*>/g);
    assert.ok(dialogs.length >= 10);
    for (const tag of dialogs) assert.match(tag, /class="michi-dialog\b/);
  });

  it('caben en el panel que está dibujado', () => {
    const lienzo = read('renderer/modules/michi-lienzo.js');
    for (const name of ['w', 'h', 'r']) {
      assert.ok(lienzo.includes(`st.setProperty('--michi-lienzo-${name}', \`\${s.${name}}px\`)`));
      assert.match(lienzo, new RegExp(`function clearDomSize[\\s\\S]{0,220}--michi-lienzo-${name}`));
      assert.ok(css.includes(`var(--michi-lienzo-${name},`));
    }
  });

  it('la lupa del dibujo pulsa el botón que abre el buscador', () => {
    assert.match(read('renderer/modules/michi-panel.js'), /n === 'buscar' \? click\('#action-palette-open'\)/);
    assert.match(read('renderer/modules/premium-tools.js'), /const trigger = \$\('action-palette-open'\);[\s\S]+?trigger\.addEventListener\('click', open\);/);
  });

  it('con una ventana encima, ni la rueda mueve el chat ni se iluminan los botones de detrás', () => {
    const lienzo = read('renderer/modules/michi-lienzo.js');
    assert.match(lienzo, /mode !== 'lienzo' \|\| onDialog\(e\)\) return;\s*if \(panelWheel/);
    assert.match(lienzo, /if \(onDialog\(event\)\) \{ setPointer\(-1, -1, false, false\); wake\(\); return; \}/);
  });
});
