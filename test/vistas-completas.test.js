'use strict';

// «Vista completa» con el estilo del panel nuevo (punto 14): mismo ancho, mismos colores, y nada fuera de esa vista cambia.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./isla-ayuda');

const css = read('renderer/michi-completa.css').replace(/\/\*[\s\S]*?\*\//g, '');
const html = read('renderer/index.html');

test('cada regla vale solo en «Vista completa» y la hoja va tras la de las luces', () => {
  const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(sheets.indexOf('michi-completa.css'), sheets.indexOf('michi-luces.css') + 1);
  for (const [, selector] of css.matchAll(/([^{}]+)\{[^}]*\}/g)) for (const one of selector.split(/,\n/)) assert.ok(one.trim().startsWith('html[data-michi-marco="on"]:root #stage #island#island'), one);
  assert.doesNotMatch(css, /animation:[^;]*infinite/);
});

test('mide lo mismo que el panel dibujado: nada salta al abrirla', () => {
  const lienzo = read('renderer/vendor/michi-isla.js');
  const [, w, h, r] = lienzo.match(/panelInicio: \{ w: (\d+), h: (\d+), r: (\d+) \}/);
  assert.ok(css.includes(`--panel-width: ${w}px;`));
  assert.ok(css.includes(`border-radius: ${r}px;`));
  assert.ok(css.includes(`--panel-height: ${h}px; }`), 'el Inicio también mide de alto lo mismo');
});

test('los días de la semana llevan las mismas letras en Agenda y en Focus', () => {
  assert.ok(html.includes('<span>L</span><span>M</span><span>M</span><span>J</span><span>V</span><span>S</span><span>D</span>'));
  assert.ok(read('renderer/modules/pomodoro.js').includes("bar.dataset.day = 'LMMJVSD'[index];"));
  assert.match(css, /michi-focus-bars i::after \{ content: attr\(data-day\)/);
});

test('Gaming: RAM y disco siempre, y las filas de la gráfica solo si se puede medir', () => {
  for (const id of ['gaming-ram-use', 'gaming-ram-bar', 'gaming-disk', 'gaming-disk-bar', 'gaming-disk-row', 'gaming-cores']) assert.ok(html.includes(`id="${id}"`), id);
  assert.equal(html.match(/class="gaming-metric[^"]*" data-needs-gpu/g).length, 3);
  assert.match(read('renderer/modules/gaming.js'), /\.gaming-metric\[data-needs-gpu\]'\)\) row\.hidden = !g;/);
});

test('el color de letra no se cambia en el panel entero: cientos de transiciones a la vez trababan medio segundo', () => {
  const panel = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, sel]) => /#island#island(?:\[[^\]]+\])*(?: > \.panel)?\s*$/.test(sel));
  assert.ok(panel.length >= 3);
  for (const [, sel, body] of panel) assert.doesNotMatch(body, /(?:^|[;\s])(?:color|font[\w-]*)\s*:/, sel);
});
