'use strict';

// Etapa 4: nada cortado (22), avisos a la medida con un solo estilo de icono (23) y los días de la semana en Focus (30).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const isla = read('renderer/vendor/michi-isla.js');
const notices = read('renderer/modules/notices.js');

function slideOffset() {
  const src = isla.slice(isla.indexOf('const SLIDES = new Map()'), isla.indexOf('  function slideText('));
  return new Function('clamp', `${src} return { slideOffset, SLIDE_WAIT, SLIDE_GAP, SLIDE_SPEED };`)((v, a, b) => Math.max(a, Math.min(b, v)));
}

test('la canción larga espera, pasa sin saltos y vuelve a empezar', () => {
  const S = slideOffset();
  const width = 300;
  const lap = S.SLIDE_WAIT + (width + S.SLIDE_GAP) / S.SLIDE_SPEED + 0.5;
  assert.equal(S.slideOffset(0, width), 0);
  assert.equal(S.slideOffset(S.SLIDE_WAIT - 0.01, width), 0, 'da tiempo a leer el principio');
  let last = 0;
  for (let t = S.SLIDE_WAIT; t < lap; t += 1 / 60) {
    const at = S.slideOffset(t, width);
    assert.ok(at >= last && at - last < 1, `${t}: ${at - last}`); // menos de un píxel por cuadro
    last = at;
  }
  assert.ok(Math.abs(last - (width + S.SLIDE_GAP)) < 0.5, 'al acabar, la copia está justo en su sitio');
  assert.equal(S.slideOffset(lap + 1, width), 0);
});

test('la canción y el artista se desplazan en el Inicio y en Música', () => {
  for (const key of ['hero-t', 'hero-a', 'music-t', 'music-a']) assert.ok(isla.includes(`slideText(ctx, '${key}'`), key);
  assert.match(isla, /if \(still\) \{ text\(ctx, fit\(/, 'con «reducir movimiento», quieto y con puntos suspensivos');
});

test('en la tarjeta de música el título y el autor van por páginas de palabras enteras, sin cortar palabras', () => {
  assert.doesNotMatch(isla, /slideText\(ctx, 'banner-/);
  assert.match(isla, /tjPaged\(ctx, 'tj-t-'/);
  assert.match(isla, /tjPaged\(ctx, 'tj-a-'/);
});

test('las casillas del Inicio dicen cosas que caben', () => {
  const home = read('renderer/modules/coucou-home.js');
  assert.doesNotMatch(home, /Lista para escribir|arch\./);
  assert.match(home, /getNoteTileText\(\)/);
});

test('si la letra falla, Música ofrece Reintentar donde se dibuja', () => {
  const panel = read('renderer/modules/michi-panel.js');
  assert.match(panel, /retry: L\.status === 'error'/);
  assert.match(panel, /\.\.\.M\.H\.LYRICS_RETRY, key: 'mu:retry', hl: 'pill', fn: click\('#lyrics-retry'\)/);
  assert.match(isla, /if \(d\.lyr\.retry\) \{ const r = LYRICS_RETRY;/);
});

test('el aviso mide lo que su texto', () => {
  const src = notices.slice(notices.indexOf('const ALERT_FIT'), notices.indexOf('function fitAlert')).replace('export function', 'function');
  const alertBox = new Function(`${src} return alertBox;`)();
  assert.deepEqual(alertBox({ title: 150, body: 120 }), { width: 237, height: 62 });
  assert.equal(alertBox({ title: 200, body: 0 }).height, 54, 'sin texto, más bajo');
  assert.equal(alertBox({ title: 40, body: 30 }).width, 208, 'nunca minúsculo');
  const long = alertBox({ title: 90, body: 520 });
  assert.equal(long.height, 78, 'dos líneas');
  assert.ok(long.width <= 440);
  const buttons = alertBox({ title: 90, body: 100, extra: 180 });
  assert.equal(buttons.width, 13 + 38 + 12 + 100 + 194 + 24);
  assert.ok(alertBox({ title: 900, body: 900, extra: 200 }).width <= 440);
});

test('un solo estilo de icono en los avisos', () => {
  const css = read('renderer/michi-luces.css');
  assert.match(css, /\.alert-icon \{ border-radius: 50%; background: color-mix\(in srgb, var\(--tone\) 24%, transparent\); color: var\(--tone\); \}/);
  const html = read('renderer/index.html');
  const marks = notices.match(/const ALERT_MARKS = (\{[^}]+\})/)[1];
  for (const id of Object.values(new Function(`return ${marks}`)())) assert.ok(html.includes(`<symbol id="${id}"`), id);
});

test('Focus dice qué día es cada barra', () => {
  assert.match(isla, /text\(ctx, 'LMMJVSD'\[i\], bx \+ 4, top \+ 212\.5, 10\.5, i === ti \? 700 : 500, i === ti \? C\.orange : C\.text3, 'center'\);/);
});
