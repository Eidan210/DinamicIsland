'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('landing/index.html');
const css = read('landing/nav.css');
const js = read('landing/app.js');
const header = html.slice(html.indexOf('<header class="site-header"'), html.indexOf('</header>'));

test('la barra carga su hoja justo antes de pro.css y el servidor la publica', () => {
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(links.slice(-2), ['nav.css', 'pro.css']);
  assert.match(read('landing/server.cjs'), /'nav\.css'/);
});

test('en escritorio se ven cinco secciones y el resto queda en el menú', () => {
  const items = [...header.matchAll(/<li( class="nav-extra")?><a href="#([a-z-]+)">/g)];
  assert.equal(items.filter(m => !m[1]).length, 5);
  assert.deepEqual(items.filter(m => m[1]).map(m => m[2]), ['revelar', 'como-funciona', 'faq']);
  assert.match(css, /\.site-header\.is-wide \.nav-extra \{ display: none; \}/);
});

test('tema, animaciones y decoración viven en un solo panel de opciones', () => {
  const panel = header.slice(header.indexOf('id="page-options"'));
  assert.match(header, /id="page-options-button"[^>]*popovertarget="page-options"/);
  assert.match(header, /id="page-options"[^>]*popover="auto"/);
  for (const id of ['data-theme-choice="light"', 'data-theme-choice="auto"', 'data-theme-choice="dark"', 'id="motion-toggle"', 'id="festive-toggle"']) {
    assert.ok(panel.includes(id), id);
  }
  assert.equal((header.match(/class="beta-download/g) || []).length, 1, 'una sola acción principal');
});

test('la barra reacciona al desplazamiento y marca la sección actual', () => {
  assert.match(js, /function initNavScroll\(\)/);
  assert.match(js, /initNavbar\(\);\n\s*initNavScroll\(\);/);
  for (const flag of ['dataset.scrolled', 'dataset.hidden', 'dataset.over', 'dataset.menuOpen', "setAttribute('aria-current', 'true')"]) {
    assert.ok(js.includes(flag), flag);
  }
  assert.match(css, /\.site-header\[data-scrolled="true"\] \.nav-shell/);
  assert.match(css, /backdrop-filter: saturate\(180%\) blur\(20px\)/);
});

test('la barra respeta el movimiento reducido, el foco visible y el contraste forzado', () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /:focus-visible \{\s*outline: 2px solid/);
  assert.match(css, /@media \(forced-colors: active\)/);
  for (const m of css.matchAll(/font-size:\s*([\d.]+)rem/g)) assert.ok(Number(m[1]) * 16 >= 10, m[0]);
});
