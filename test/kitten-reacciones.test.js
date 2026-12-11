// Reacciones del gatito: posturas que expresan cómo se siente sin añadir relojes
// ni bucles, y que respetan el movimiento reducido.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const css = read('renderer/kitten.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('renderer/modules/kitten.js');

test('el rubor propio nace oculto y solo aparece con mimos o alegría', () => {
  assert.match(js, /class: 'kitten-blush'/);
  assert.match(css, /\.kitten-art \.kitten-blush \{ opacity: 0; \}/);
  assert.match(css, /:is\(\.is-blushing, \.is-loving\) \.kitten-art \.kitten-blush \{ opacity: \.8; \}/);
});

test('cada emoción tiene su postura', () => {
  for (const state of ['.is-loving', '.is-sparkling', '.is-celebrating', '.is-error', '.is-charging']) {
    assert.ok(css.includes(state), `postura para ${state}`);
  }
});

test('no añade relojes ni animaciones CSS; el ritmo sigue en data-f4', () => {
  assert.doesNotMatch(css, /@keyframes|\banimation\s*:|\binfinite\b/);
  assert.doesNotMatch(js, /setInterval|requestAnimationFrame/);
  assert.match(css, /\[data-motion-active="true"\]\.is-celebrating\[data-f4="1"\]/);
});

test('las transiciones se apagan sin movimiento o con movimiento reducido', () => {
  assert.match(css, /\.clawd\[data-mascot="kitten"\]\[data-motion-active="true"\] \.kitten-art \.kitten-blush \{ transition:/);
  assert.match(css, /\[data-motion-active="false"\] \.kitten-art \* \{ transition: none !important; \}/);
  assert.match(css, /:root\[data-reduce-motion="true"\] \.kitten-art \* \{ transition: none !important; \}/);
});
