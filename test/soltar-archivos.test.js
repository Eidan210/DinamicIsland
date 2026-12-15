// Soltar archivos en la isla: la hoja flota, cae dentro de la bandeja y la isla
// enseña la marca antes de abrir la bandeja (renderer/island-drop.css + tray.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const links = (html) => [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);

test('island-drop.css se carga justo antes de las capas de Música, Ideas y Pro', () => {
  const order = links(read('renderer/index.html'));
  const at = order.indexOf('island-drop.css');
  assert.ok(at > order.indexOf('motion.css'), 'falta island-drop.css en index.html, después de motion.css');
  assert.equal(order[at + 1], 'music-mesh.css');
  assert.equal(order.at(-1), 'michi-pro.css');
});

test('la isla y la capa del panel tienen la bandeja nueva (hoja, bandeja, marca y aro)', () => {
  const html = read('renderer/index.html');
  const drop = html.slice(html.indexOf('id="drop"'), html.indexOf('id="decision"'));
  for (const part of ['drop-ring', 'drop-pad', 'drop-slot', 'drop-card', 'drop-basket', 'drop-seal-check', 'drop-seal-alert']) {
    assert.ok(drop.includes(`class="${part}`), `#drop sin ${part}`);
  }
  const overlay = html.slice(html.indexOf('id="drop-overlay"'), html.indexOf('drop-overlay-hint'));
  for (const part of ['drop-ring', 'drop-pad', 'drop-card', 'drop-basket']) {
    assert.ok(overlay.includes(`class="${part}`), `#drop-overlay sin ${part}`);
  }
  // La marca se dibuja con stroke-dashoffset sobre una longitud de 1.
  assert.match(drop, /class="drop-seal-check" pathLength="1"/);
});

test('estilo: sin desenfoques, filtros ni !important; lo que no termina va a saltos', () => {
  const css = strip(read('renderer/island-drop.css'));
  for (const word of ['blur(', 'filter:', '!important']) assert.ok(!css.includes(word), `island-drop.css contiene ${word}`);
  let infinite = 0;
  for (const [, value] of css.matchAll(/animation:\s*([^;]+);/g)) {
    for (const part of value.split(/,(?![^(]*\))/)) {
      if (!/\binfinite\b/.test(part)) continue;
      infinite++;
      assert.match(part, /steps\(\d+\)/, part.trim());
    }
  }
  assert.ok(infinite >= 2, 'el aro y la hoja flotan mientras arrastras');
  // Todo dura según --motion-scale (0 = sin animaciones).
  for (const [, value] of css.matchAll(/(?:animation|transition):\s*([^;]+);/g)) {
    if (/\b\d+ms\b/.test(value)) assert.match(value, /calc\(\d+ms \* var\(--drop-ms\)\)/, value.trim());
  }
});

test('pasos de la animación: encima, cae dentro, guardado (verde) y llena (naranja)', () => {
  const css = strip(read('renderer/island-drop.css'));
  assert.match(css, /#drop\[data-state="over"\] \.drop-card[\s\S]*?drop-card-float/);
  assert.match(css, /#drop\[data-state="landing"\] \.drop-card[\s\S]*?drop-card-fall/);
  assert.match(css, /#drop\[data-state="landing"\] \.drop-basket[\s\S]*?drop-basket-catch/);
  assert.match(css, /#drop\[data-state="done"\] \{ --drop-tone: var\(--drop-green\); \}/);
  assert.match(css, /#drop\[data-state="full"\] \{ --drop-tone: var\(--drop-orange\); \}/);
  assert.match(css, /#drop\[data-state="done"\] \.drop-seal-check \{\s*stroke-dashoffset: 0;/);
  assert.match(css, /#drop\[data-state="full"\] \.drop-pad \{\s*animation: drop-pad-shake/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /data-reduce-motion="true"/);
});

test('tray.js: al soltar pone "landing", espera a que caiga y enseña la marca antes de abrir la bandeja', () => {
  const js = read('renderer/modules/tray.js');
  assert.match(js, /const LANDING_MS = \d+;/);
  assert.match(js, /const SAVED_MS = \d+;/);
  assert.match(js, /dropEl\.dataset\.state = 'landing';/);
  assert.match(js, /island\.dataset\.drop = 'landed';/);
  // Las esperas siguen la velocidad de las animaciones (0 si están apagadas).
  assert.match(js, /function motionMs\(ms\) \{\s*return Math\.round\(ms \* getMotionScale\(\)\);/);
  assert.match(js, /openTimer = setTimeout\(\(\) => \{[\s\S]*?window\.notch\.expand\(\);[\s\S]*?\}, wait\);/);
  // Si empiezas otro arrastre, no se abre la bandeja por debajo.
  assert.match(js, /if \(state\.fileDrag\) return;/);
});
