// =============================================================================
//  test/clawd-escenas.test.js — Escenas nuevas de Clawd: programando en Focus,
//  confeti al terminar el Pomodoro, rayo al enchufar, gota con poca batería e
//  interrogación cuando Claude espera
// =============================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

describe('Clawd — escenas nuevas', () => {
  const html = read('renderer/index.html');
  const css = read('renderer/styles.css');
  const js = read('renderer/modules/clawd.js');

  it('index.html: monitor con código, teclado, confeti, interrogación, rayo y gota dentro del sprite', () => {
    const svg = html.slice(html.indexOf('class="clawd-svg"'), html.indexOf('</svg>', html.indexOf('class="clawd-svg"')));
    for (const cls of ['clawd-desk', 'desk-screen', 'code-3', 'code-cursor', 'desk-keys', 'key-a', 'key-b', 'clawd-confetti', 'clawd-ask', 'clawd-bolt', 'clawd-drop']) {
      assert.ok(svg.includes(`class="${cls}`) || svg.includes(` ${cls}"`) || svg.includes(` ${cls} `), cls);
    }
  });

  it('index.html: .clawd-confetti tiene ≥ 10 piezas y todas con y >= 0', () => {
    const start = html.indexOf('<g class="clawd-confetti">');
    assert.ok(start !== -1, 'existe .clawd-confetti');
    const group = html.slice(start, html.indexOf('</g>', start));
    const rects = [...group.matchAll(/<rect\b[^>]*>/g)];
    assert.ok(rects.length >= 10, `esperaba >= 10 piezas, hay ${rects.length}`);
    for (const [rect] of rects) {
      const yMatch = rect.match(/\by="([^"]+)"/);
      assert.ok(yMatch, `rect con atributo y: ${rect}`);
      assert.ok(Number(yMatch[1]) >= 0, `y debe ser >= 0 en ${rect}`);
    }
  });

  it('CSS: las escenas están ocultas por defecto y cada una sale en su modo', () => {
    assert.match(css, /\.clawd-confetti,\s*\.clawd-desk,\s*\.clawd-ask,\s*\.clawd-bolt,\s*\.clawd-drop \{\s*display: none/);
    assert.match(css, /\.clawd\[data-mode="waiting"\] \.clawd-ask \{\s*display: inline/);
    assert.match(css, /\.clawd\[data-mode="tired"\] \.clawd-drop \{\s*display: inline/);
    assert.match(css, /\.clawd\.is-charging \.clawd-bolt \{\s*display: inline/);
    assert.match(css, /\.clawd\[data-mode="focused"\] \{[^]*?\.clawd-desk \{\s*display: inline/);
    assert.match(css, /\.clawd\.is-celebrating \.clawd-confetti \{\s*display: inline/);
  });

  it('CSS: el confeti cae a pasos con data-z durante la celebración', () => {
    assert.match(css, /\.clawd\.is-celebrating \{[^]*?&\[data-z="0"\][^]*?&\[data-z="6"\]/);
    assert.match(css, /\.confetti-a \{\s*translate: 0 calc\(var\(--fall, 0\) \* 1px\)/);
  });

  it('CSS: en Focus se re-centra con translate (walk() usa transform y el gorro, translate del svg)', () => {
    assert.match(css, /\.clawd\[data-mode="focused"\] \{[^]*?translate: calc\(-5 \* var\(--clawd-px\)\) 0/);
    assert.match(css, /\.code-3 \{[^}]*scale: var\(--t, 1\) 1/);
  });

  it('clawd.js: programa mirando la pantalla y teclea continuo hasta que se acaba el tiempo', () => {
    assert.match(js, /focused: 'open'/);
    assert.match(js, /focused: \['mini', 'pill', 'activity', 'expanded'\]/);
    assert.doesNotMatch(js, /FOCUS_BURST_MS|FOCUS_REST_MS|focusTimer/);
    assert.doesNotMatch(js, /motion === 'focused'/);
    assert.match(js, /if \(motion === 'sleeping'\) until = motionSince \+ SLEEP_MOTION_MS;\s*else if \(motion\) until = Infinity;/);
  });

  it('clawd.js: el rayo solo salta al enchufar (false → true) y no al arrancar', () => {
    assert.match(js, /state\.initialized && wasCharging === false && charging/);
    assert.match(js, /classList\.toggle\('is-charging', plugged\)/);
  });
});
