// Sistema visual Michi Pro: una sola capa para la isla, la Casa y la web.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const links = (html) => [...html.matchAll(/<link rel="stylesheet" href="\/?([^"]+)"/g)].map(m => m[1]);

const sheets = {
  isla: 'renderer/michi-pro.css',
  casa: 'renderer/casa-pro.css',
  web: 'landing/pro.css'
};

test('cada capa Pro se carga la última en su página', () => {
  assert.equal(links(read('renderer/index.html')).at(-1), 'michi-pro.css');
  assert.equal(links(read('renderer/casa-clawd.html')).at(-1), 'casa-pro.css');
  for (const page of ['index.html', 'canjear.html', 'codigos.html', 'pago.html', 'legal.html']) {
    assert.equal(links(read('landing/' + page)).at(-1), 'pro.css', page);
  }
  assert.match(read('landing/server.cjs'), /'pro\.css'/);
});

test('el sistema está documentado', () => {
  const doc = read('docs/sistema-visual-michi.md');
  for (const word of ['Tipografía', 'Color', 'Radios', 'Movimiento', 'Premium']) assert.match(doc, new RegExp(word));
});

for (const [name, file] of Object.entries(sheets)) {
  const code = strip(read(file));

  test(`${name}: rendimiento sin desenfoques, halos, bucles ni !important`, () => {
    assert.doesNotMatch(code, /blur\(/);
    assert.doesNotMatch(code, /radial-gradient/);
    assert.doesNotMatch(code, /\binfinite\b/);
    assert.doesNotMatch(code, /!important/);
  });

  test(`${name}: solo recursos propios`, () => {
    for (const m of code.matchAll(/url\(([^)]*)\)/g)) {
      assert.match(m[1], /^"\.\.\/assets\/fonts\/InterVariable\.woff2"$/, m[0]);
    }
    assert.doesNotMatch(code, /\bapple\b|sf pro|san francisco|cupertino/i);
  });

  test(`${name}: un azul para actuar y dorado solo para Premium, sin morado`, () => {
    assert.match(code, /#0a84ff|#0071e3|#2997ff/i);
    assert.match(code, /#f6d78f/i);
    assert.doesNotMatch(code, /#(af52de|bf5af2|5e5ce6|8b5cf6|a855f7|7c3aed|9333ea)\b/i);
  });

  test(`${name}: textos de 10 px o más, foco visible, contraste forzado y movimiento reducido`, () => {
    for (const m of code.matchAll(/font(?:-size)?:\s*(?:\d{3}\s+)?([\d.]+)px/g)) {
      assert.ok(Number(m[1]) >= 10, `font ${m[1]}px`);
    }
    assert.match(code, /:focus-visible[\s\S]*?outline: 2px solid/);
    assert.match(code, /@media \(forced-colors: active\)/);
    assert.match(code, /prefers-reduced-motion/);
  });
}

test('casa: lista agrupada con iconos de color y el título de Premium en dorado', () => {
  const code = strip(read(sheets.casa));
  assert.match(code, /--nav-tint/);
  assert.match(code, /#sec-premium\) > \.section-head h3/);
  assert.match(code, /data-theme="light"/);
  assert.doesNotMatch(code, /outline:\s*(none|0)\b/);
});

test('isla: la Nota marca el foco en su marco cuando el texto no lo dibuja', () => {
  const code = strip(read(sheets.isla));
  assert.match(code, /\.note:focus-within \{[\s\S]*?box-shadow: 0 0 0 1px/);
});
