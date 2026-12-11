// Estilo visual de Cou Cou en la isla: se carga el último, guarda la licencia
// MIT y no rompe la accesibilidad.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'renderer', 'island-coucou.css'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

test('island-coucou.css se carga justo después de island-minimal.css', () => {
  const minimal = html.indexOf('island-minimal.css');
  const coucou = html.indexOf('island-coucou.css');
  assert.ok(minimal > 0 && coucou > minimal);
});

test('el aviso MIT de Cou Cou está en el repositorio y viaja con la app', () => {
  const notice = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  assert.match(notice, /MIT License/);
  assert.match(notice, /Copyright \(c\) 2026 Louis Raillé/);
  assert.match(notice, /The above copyright notice and this permission notice shall be included/);
  assert.match(css, /THIRD_PARTY_NOTICES\.md/);
  assert.ok(pkg.build.files.includes('THIRD_PARTY_NOTICES.md'));
});

test('solo el estilo: sin imágenes, sonidos ni fuentes de Cou Cou', () => {
  assert.doesNotMatch(css, /url\(/);
  assert.doesNotMatch(css, /mochi/i);
});

test('pestañas de solo icono con nombre accesible y objetivo de al menos 24 px', () => {
  // La palabra se oculta a la vista, no del árbol de accesibilidad.
  assert.match(css, /\.tab > span:not\(\.tab-badge\)[\s\S]*?clip-path: inset\(50%\);/);
  assert.doesNotMatch(css, /\.tab > span[^{]*\{[^}]*display:\s*none/);
  const tab = css.match(/\.panel \.topbar \.tabbar \.tab,\s*\.panel \.coucou-more-btn \{([^}]*)\}/);
  assert.ok(tab, 'regla de tamaño de pestaña');
  assert.ok(Number(tab[1].match(/width: (\d+)px/)[1]) >= 24);
  assert.ok(Number(tab[1].match(/height: (\d+)px/)[1]) >= 24);
});

test('ningún texto baja de 10 px', () => {
  for (const match of css.matchAll(/font(?:-size)?:\s*(?:\d{3}\s+)?([\d.]+)px/g)) {
    assert.ok(Number(match[1]) >= 10, `font ${match[1]}px`);
  }
});

test('mantiene foco visible, contraste forzado y movimiento reducido', () => {
  assert.match(css, /:focus-visible[\s\S]*?outline: 2px solid/);
  assert.doesNotMatch(css, /outline:\s*(none|0)\b/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /:root\[data-reduce-motion="true"\]/);
});

test('el tema claro tiene sus propios tokens', () => {
  assert.match(css, /:root\[data-theme="light"\] \{[\s\S]*?--cc-card: #ffffff;/);
});

test('las páginas siguen el mismo lenguaje: sin fondos de degradado, sin !important y con foco visible', () => {
  const pages = css.slice(css.indexOf('8. Páginas'));
  assert.ok(pages.length > 1000, 'falta la sección de páginas');
  // Los fondos de color de Música, IA y Juego se retiran; queda un velo abajo.
  assert.match(pages, /\.music-backdrop \{\s*display: none;/);
  assert.match(pages, /\.ai-nebula,[\s\S]*?display: none;/);
  assert.match(pages, /\.gaming-hero-grid \{\s*display: none;/);
  assert.match(pages, /\.player-main::after \{[\s\S]*?radial-gradient\(280px 280px at 50% 130%/);
  // La especificidad se gana con selectores, nunca con !important.
  assert.doesNotMatch(pages, /:[^;{}]*!important\s*;/);
  // Cada control nuevo en cápsula conserva su contorno de foco y el modo de contraste forzado.
  for (const control of ['.agenda-filters button', '.gaming-launch', '.chat-chip', '.focus-presets button', '.clip-filter-bar button', '.link-btn']) {
    assert.ok(pages.includes(`  ${control},`) || pages.includes(`  ${control}\n`), `foco de ${control}`);
  }
  assert.match(pages, /@media \(forced-colors: active\)[\s\S]*?\.agenda-item, \.link-btn, \.gaming-hero, \.ai-backdrop/);
});

test('las superficies rápidas (IA, dictado, luces, avisos y AirPods) siguen el mismo lenguaje', () => {
  const quick = css.slice(css.indexOf('9. Superficies rápidas'));
  assert.ok(quick.length > 1000, 'falta la sección de superficies rápidas');
  // Ningún desenfoque ni !important: la especificidad se gana con selectores dobles.
  assert.doesNotMatch(quick, /:[^;{}]*!important\s*;/);
  assert.doesNotMatch(quick, /blur\(/);
  for (const surface of ['#ai-input-view', '#ai-translate-pane', '.ai-ocr-body', '#voice-banner', '.light-edge', '.call-open', '.airpods-']) {
    assert.ok(quick.includes(surface), `estilo de ${surface}`);
  }
  // Foco visible con la tinta del tema, sin halo azul, y contraste forzado.
  assert.match(quick, /:focus-visible[\s\S]*?outline: 2px solid var\(--cc-ink\);[\s\S]*?box-shadow: none;/);
  assert.match(quick, /@media \(forced-colors: active\)/);
  assert.match(quick, /@media \(prefers-reduced-motion: reduce\)/);
});

test('la luz tiñe la isla sin aro ni línea y los AirPods no llevan aureola de color', () => {
  const quick = css.slice(css.indexOf('9. Superficies rápidas'));
  assert.match(quick, /\.island-light :is\(\.light-edge, \.light-sweep, \.light-agent\),\s*:root #stage #island \.island-spill \{\s*display: none;/);
  assert.match(quick, /@property --cc-light \{/);
  // Brillo pegado al borde pintado en el propio fondo de la isla (una sola capa
  // suavizada, sin filo negro en las esquinas): elipses en las esquinas de abajo
  // y un degradado que no pasa del tercio inferior.
  assert.match(quick, /\.light-wash \{[\s\S]*?background: none;/);
  assert.match(quick, /#island:has\(\.island-light\[data-active="true"\][^{]*\{\s*background-image:\s*radial-gradient\(ellipse 22px 95% at 0% 100%[\s\S]*?radial-gradient\(ellipse 22px 95% at 100% 100%[\s\S]*?linear-gradient\(to top, var\(--cc-light-tint\)[\s\S]*?transparent 37%\);/);
  assert.doesNotMatch(quick.slice(quick.indexOf('9.5 Luces'), quick.indexOf('9.6 Avisos')), /infinite/);
  assert.match(quick, /\.airpods-showcase \.airpods-signal \{\s*display: none;/);
  // Solo el bloque de AirPods: la sección 10 (chat de IA) sí lleva su halo.
  assert.doesNotMatch(quick.slice(quick.indexOf('9.7 AirPods'), quick.indexOf('9.8 Movimiento')), /radial-gradient/);
});
