'use strict';

// La lupa (y Ctrl+K) abren el buscador encima del panel dibujado. El dibujo esconde el HTML de la isla,
// y durante un tiempo escondió también esa ventana: se abría sin verse y bloqueaba el panel.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const M = require('../renderer/vendor/michi-isla.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const css = read('renderer/michi-luces.css');
const CANVAS = ':root #stage #island[data-michi-canvas="on"]';

describe('ventanas que se abren sobre el panel dibujado', () => {
  it('lo que esconde el HTML de la isla deja fuera las ventanas abiertas y lo que llevan dentro', () => {
    const hide = css.match(/[^{}]+\{\s*visibility: hidden !important;\s*\}/g).filter(rule => rule.includes(`${CANVAS} *`));
    assert.equal(hide.length, 1);
    assert.match(hide[0], /:not\([^{]*\.michi-dialog\[open\], \.michi-dialog\[open\] \*[,)]/);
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

  it('en «Vista completa» los botones de la barra dibujada pulsan los de verdad, y el teclado sigue valiendo', () => {
    const lienzo = read('renderer/modules/michi-lienzo.js');
    const cut = (from, to) => lienzo.slice(lienzo.indexOf(from), lienzo.indexOf(to, lienzo.indexOf(from)) + to.length);
    const code = `${cut('const onDialog =', ';\n')}${cut('const byPointer =', ';\n')}${cut('function onClick(event) {', '\n}\n')}return onClick;`;
    class Element { constructor(dialog = false) { this.dialog = dialog; } closest() { return this.dialog ? this : null; } }
    const pressed = [];
    const given = {
      mode: 'marco', island: { getBoundingClientRect: () => ({ left: 64, top: 22 }) }, menuOpen: () => false, ctx: null, isl: { data: {} }, apply() {}, wake() {}, Element,
      panelHits: () => [{ x: 620, y: 14, w: 36, h: 36, fn: () => pressed.push('lupa') }],
    };
    const onClick = new Function(...Object.keys(given), code)(...Object.values(given));
    /** ¿Se queda el clic la barra dibujada? */
    const taken = (over) => {
      let stopped = false;
      onClick({ isTrusted: true, detail: 1, clientX: 64 + 638, clientY: 22 + 32, target: new Element(), stopPropagation: () => { stopped = true; }, preventDefault() {}, ...over });
      return stopped;
    };
    assert.equal(taken(), true);
    assert.equal(taken({ isTrusted: false, detail: 0, clientX: 0, clientY: 0 }), false, 'el .click() que abre el buscador tiene que llegar a su botón');
    assert.equal(taken({ detail: 0, clientX: 0, clientY: 0 }), false, 'Intro sobre un botón de la página');
    assert.equal(taken({ target: new Element(true) }), false, 'la X de una ventana abierta queda encima de la barra');
    assert.equal(taken({ clientY: 22 + 200 }), false, 'más abajo es la página de siempre');
    assert.deepEqual(pressed, ['lupa']);
  });

  it('sin el buscador, que es de Premium, no se dibuja una lupa que no hace nada', () => {
    const panel = read('renderer/modules/michi-panel.js');
    const cut = (from, to) => panel.slice(panel.indexOf(from), panel.indexOf(to, panel.indexOf(from)) + to.length);
    const code = `${cut('const BAR_TOOLS = ', ';\n')}${cut('const BAR_TOOLS_BETA = ', ';\n')}${cut('function barTools() {', '\n}\n')}${cut('function tabBarHits(', '\n}\n')}return { barTools, tabBarHits };`;
    const search = { hidden: true };
    let notices = false;
    const H = { tabLabels: () => [], tabRects: () => [0, 1, 2, 3, 4].map((i) => ({ x: i * 60, w: 50 })) };
    const api = new Function('$', 'M', 'click', 'readPages', 'hasNotices', code)((id) => (id === 'action-palette-open' ? search : null), { H }, () => () => {}, () => ({ bar: ['home', 'music', 'focus', 'ai'] }), () => notices);
    const keys = () => api.tabBarHits(null, { state: 'panelInicio' }, { w: 640, h: 300 }).hits.filter((h) => h.key.startsWith('tool:')).map((h) => [h.key, h.x]);
    /** Los redondeles que pinta la barra, de izquierda a derecha. */
    const drawn = (data) => {
      const isl = new M.Island(700, 6), { w, h, r } = M.SHAPES.panelAgenda, circles = [], st = {};
      isl.set('panelAgenda'); isl.snap(w, h, r); isl.prev = null; isl.t = 40; isl.changedAt = 0; Object.assign(isl.data, data);
      isl.draw(new Proxy({}, {
        get: (_, k) => (k === 'arc' ? (x, y, radius) => { if (radius === 16 && y === isl.top + 34) circles.push(x - (isl.cx - w / 2) - 18); }
          : k === 'measureText' ? (text) => ({ width: String(text).length * 7 }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : k in st ? st[k] : () => {}),
        set: (_, k, v) => { st[k] = v; return true; }, has: () => true,
      }));
      return circles;
    };
    assert.deepEqual(keys(), [['tool:ajustes', 546], ['tool:cerrar', 584]]);
    assert.deepEqual(drawn({ barTools: api.barTools() }), [546, 584], 'cada dibujo con su botón debajo');
    search.hidden = false; // al activar Premium con la isla abierta
    assert.deepEqual(keys(), [['tool:buscar', 508], ['tool:ajustes', 546], ['tool:cerrar', 584]]);
    assert.deepEqual(drawn({ barTools: api.barTools() }), [508, 546, 584]);
    // la campana solo está cuando hay avisos
    notices = true;
    assert.deepEqual(keys(), [['tool:avisos', 470], ['tool:buscar', 508], ['tool:ajustes', 546], ['tool:cerrar', 584]]);
    assert.deepEqual(drawn({ barTools: api.barTools() }), [470, 508, 546, 584]);
    assert.match(panel.slice(panel.indexOf('export function feedPanel(')), /^[\s\S]{0,600}d\.barTools = barTools\(\);/);
  });

  it('ni su sombra ni su fondo se salen de la isla: se veían en el escritorio', () => {
    const rule = css.slice(css.indexOf('\n:root .michi-dialog {')).split('}')[0];
    assert.match(rule, /box-shadow: 0 0 0 0\.5px [^;]+, inset 0 1px 0 [^;]+ !important;/);
    const backs = css.match(/[^{}]*\.michi-dialog[^{}]*::backdrop \{[^}]*\}/g);
    assert.equal(backs.length, 6);
    for (const back of backs) assert.ok(/background: transparent;/.test(back) || (/inset: var\(--island-gap\)/.test(back) && /border-radius: var\(--michi-lienzo-r/.test(back)), back);
    assert.match(read('renderer/island-finish.css'), /\.panel:has\(\.michi-dialog\[open\]\)::after \{[^}]*background: var\(--finish-underlay\)/);
  });

  it('un clic fuera del buscador solo lo cierra: no pulsa lo de detrás', () => {
    const source = read('renderer/modules/premium-tools.js');
    const from = source.indexOf('  const outside = event => {');
    const code = source.slice(from, source.indexOf("modal.close(); });\n", from) + "modal.close(); });\n".length);
    const on = {};
    const dialog = { addEventListener: (type, fn) => { on[type] = fn; }, getBoundingClientRect: () => ({ left: 160, top: 35, right: 720, bottom: 309 }) };
    let closed = 0;
    new Function('dialog', 'modal', code)(dialog, { close: () => { closed++; } });
    const at = (x, y, target = dialog) => ({ target, clientX: x, clientY: y });
    on.pointerdown(at(130, 60));
    assert.equal(closed, 0, 'al pulsar todavía no: el clic caería en la isla');
    on.click(at(130, 60));
    assert.equal(closed, 1);
    on.pointerdown(at(300, 50, {})); on.click(at(130, 60));
    assert.equal(closed, 1, 'soltar fuera al seleccionar texto no lo cierra');
    on.pointerdown(at(300, 200)); on.click(at(300, 200));
    assert.equal(closed, 1, 'dentro tampoco');
  });

  it('con una ventana encima, ni la rueda mueve el chat ni se iluminan los botones de detrás', () => {
    const lienzo = read('renderer/modules/michi-lienzo.js');
    assert.match(lienzo, /if \(onDialog\(e\)\) return;\s*if \(panelWheel/);
    assert.match(lienzo, /if \(onDialog\(event\)\) \{ setPointer\(-1, -1, false, false\); wake\(\); return; \}/);
  });
});
