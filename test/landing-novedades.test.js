'use strict';

// Landing · sección «Nuevo en Michi Premium» (tandas D a J).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'landing/index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'landing/launch.css'), 'utf8');

test('novedades: sección enlazada en el menú, con sus 8 tarjetas e imágenes que existen', () => {
  assert.match(html, /<li><a href="#novedades">Novedades<\/a><\/li>/);
  assert.match(html, /<section id="novedades" class="whatsnew-section" aria-labelledby="whatsnew-title">/);
  assert.equal((html.match(/<article class="wn-card/g) || []).length, 8);
  const imgs = [...html.matchAll(/src="(assets\/novedades\/[^"]+)"/g)].map(m => m[1]);
  assert.equal(imgs.length, 7);
  for (const rel of imgs) assert.ok(fs.existsSync(path.join(ROOT, 'landing', rel)), rel);
  const section = html.slice(html.indexOf('id="novedades"'), html.indexOf('id="productos"'));
  for (const alt of section.matchAll(/<img [^>]*alt="([^"]*)"/g)) assert.ok(alt[1].length > 10);
});

test('novedades: sin datos personales ni promesas de precio', () => {
  const section = html.slice(html.indexOf('id="novedades"'), html.indexOf('id="productos"'));
  assert.doesNotMatch(section, /Eidan|Floridablanca|Campuslands|gratis|€|\$/i);
});

test('novedades: en móvil las tarjetas vuelven a una columna', () => {
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*?\.whatsnew-grid > :nth-child\(n\) \{ grid-area: auto; \}/);
});
