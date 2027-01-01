// La isla no se traba al cambiar de canción ni al abrir la tarjeta de «Leer pantalla»:
// nada que recalcule los estilos de toda la página mientras la isla crece.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('con la isla en el lienzo, los colores de la portada no se animan en la raíz', () => {
  const css = read('renderer/styles.css');
  assert.match(css, /:root\[data-michi-lienzo="on"\]\s*\{\s*transition:\s*none;/);
  const lienzo = read('renderer/modules/michi-lienzo.js');
  assert.match(lienzo, /nextMode === 'lienzo'\) document\.documentElement\.dataset\.michiLienzo = 'on'/);
});

test('los colores nuevos se ponen cuando la isla ya llegó a su sitio', async () => {
  const music = read('renderer/modules/music.js');
  assert.match(music, /whenIslandStill\(\(\) => \{[\s\S]*?--music-accent/);
  const island = { dataset: { michiCanvas: 'on' } };
  global.document = { getElementById: () => island };
  try {
    const mod = await import(path.join(__dirname, '..', 'renderer/modules/island-canvas.js'));
    const done = [];
    mod.setIslandStill(false);
    mod.whenIslandStill(() => done.push('a'));
    assert.deepEqual(done, [], 'mientras crece, espera');
    mod.setIslandStill(true);
    assert.deepEqual(done, ['a'], 'al quedarse quieta, se hace');
    mod.whenIslandStill(() => done.push('b'));
    assert.deepEqual(done, ['a', 'b'], 'quieta: se hace ya');
    mod.setIslandStill(false);
    island.dataset.michiCanvas = '';
    mod.whenIslandStill(() => done.push('c'));
    assert.deepEqual(done, ['a', 'b', 'c'], 'sin lienzo no espera');
    mod.setIslandStill(true);
  } finally { delete global.document; }
});

test('el Michi de HTML escondido no anima su tamaño', () => {
  const css = read('renderer/michi-luces.css');
  assert.match(css, /#island\[data-michi-canvas="on"\] \.clawd,[\s\S]*?\.clawd \{ transition: none !important; \}/);
});

test('el aro de cerrar de la tarjeta rodea la X al centro y vuelve a empezar sin recalcular la isla', () => {
  const css = read('renderer/ocr-tarjeta.css');
  assert.match(css, /svg\.ocr-ring \{ position: absolute; inset: -3px; width: 36px; height: 36px;/);
  assert.match(css, /@keyframes ocr-ring-b/);
  const js = read('renderer/modules/ocr-tarjeta.js');
  assert.doesNotMatch(js, /void els\.pane\.offsetWidth/);
});
