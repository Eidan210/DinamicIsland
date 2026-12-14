// =============================================================================
//  test/ideas-estilo.test.js — Las ideas nuevas con el estilo de Michi
// -----------------------------------------------------------------------------
//  Fondo automático (negro o blanco según el tema), controles segmentados en la
//  bandeja, la paleta con un solo «Fijar», colores de las apps en Carpetas y
//  apps y el reproductor flotante con tiempos.
// =============================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));

/** Saca solo las funciones pedidas del archivo (sin sus imports ni el DOM). */
function loadExports(file, names) {
  const source = read(file);
  const parts = names.map((name) => {
    const start = source.indexOf(`export function ${name}(`);
    assert.ok(start >= 0, `${name} no está en ${file}`);
    return source.slice(start, source.indexOf('\n}\n', start) + 2).replace('export function', 'function');
  });
  const context = {};
  vm.runInNewContext(`${parts.join('\n')}\nthis.api = { ${names.join(', ')} };`, context);
  return context.api;
}

test('controles segmentados: el modelo marca la opción elegida y usa la etiqueta', () => {
  const { pillModel } = loadExports('renderer/modules/choice-pills.js', ['pillModel']);
  const options = [{ value: 'jpg', label: 'JPG' }, { value: 'webp', textContent: ' WebP ' }, { value: 'pdf' }];
  assert.deepEqual(plain(pillModel(options, 'webp')), [
    { value: 'jpg', label: 'JPG', selected: false },
    { value: 'webp', label: 'WebP', selected: true },
    { value: 'pdf', label: 'pdf', selected: false },
  ]);
  assert.deepEqual(plain(pillModel(null, 'x')), []);
});

test('controles segmentados: flechas, Inicio y Fin dan la vuelta como un grupo de radio', () => {
  const { nextIndex } = loadExports('renderer/modules/choice-pills.js', ['nextIndex']);
  assert.equal(nextIndex(0, 'ArrowRight', 3), 1);
  assert.equal(nextIndex(2, 'ArrowRight', 3), 0);
  assert.equal(nextIndex(0, 'ArrowLeft', 3), 2);
  assert.equal(nextIndex(1, 'Home', 3), 0);
  assert.equal(nextIndex(0, 'End', 3), 2);
  assert.equal(nextIndex(1, 'a', 3), 1);
  assert.equal(nextIndex(0, 'ArrowRight', 0), -1);
});

test('bandeja: formato, calidad y tamaño se ven como controles segmentados con su título', () => {
  const html = read('renderer/index.html');
  for (const id of ['file-tools-format', 'file-tools-quality', 'file-tools-size']) {
    assert.match(html, new RegExp(`<select[^>]*id="${id}"[^>]*aria-labelledby=`));
  }
  const tools = read('renderer/modules/file-tools.js');
  assert.match(tools, /import \{ attachChoicePills \} from '\.\/choice-pills\.js';/);
  assert.equal((tools.match(/attachChoicePills\(/g) || []).length, 3);
});

test('Carpetas y apps: cada app tiene siempre el mismo tono', () => {
  const { appHue } = loadExports('renderer/widgets/shortcuts.js', ['appHue']);
  assert.equal(appHue('Spotify'), appHue('Spotify'));
  assert.notEqual(appHue('Spotify'), appHue('Figma'));
  for (const name of ['Spotify', 'Figma', '', 'Ñandú']) {
    const hue = appHue(name);
    assert.ok(Number.isInteger(hue) && hue >= 0 && hue < 360);
  }
});

test('paleta: solo la primera app ofrece fijarse en Inicio', () => {
  const source = read('renderer/modules/premium-tools.js');
  const start = source.indexOf('export function systemEntries');
  const fn = source.slice(start, source.indexOf('\n}\n', start) + 2).replace('export function', 'function');
  const context = { window: { notch: { search: { openApp() {}, pin() {}, openFolder() {}, fileAction() {} } } } };
  vm.runInNewContext(`${fn}\nthis.systemEntries = systemEntries;`, context);
  const rows = context.systemEntries({ ok: true, apps: [
    { name: 'Spotify', appId: 'A', pinned: true }, { name: 'Steam', appId: 'B', pinned: false },
  ] });
  assert.deepEqual(plain(rows.map((row) => row[0])), ['Spotify', 'Quitar Spotify de Inicio', 'Steam']);
});

test('fondo del panel: «Automático» es lo que viene por defecto y lo explica', () => {
  const casa = read('renderer/casa-clawd.html');
  assert.match(casa, /<option value="default">Automático \(según el tema\)<\/option>/);
  assert.match(casa, /negro en modo oscuro y blanco en modo claro/);
  const config = read('main/config.js');
  assert.match(config, /islandBackground: 'default'/);
});

test('reproductor flotante: tiempo pasado y restante, y cabe con o sin letra', () => {
  const html = read('renderer/floating-player.html');
  for (const id of ['fp-elapsed', 'fp-progress', 'fp-remaining', 'fp-prev', 'fp-toggle', 'fp-next']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  const core = require('../main/floating-player-core');
  assert.ok(core.SIZE.compact.height < core.SIZE.lyrics.height);
  const css = read('renderer/floating-player.css');
  assert.match(css, /prefers-color-scheme: light/);
  assert.match(css, /prefers-reduced-motion/);
});

test('estilo nuevo: sin desenfoques ni !important; lo que se mueve siempre va a saltos', () => {
  for (const file of ['renderer/michi-ideas.css', 'renderer/floating-player.css']) {
    const css = read(file);
    for (const banned of ['blur(', 'radial-gradient', '!important']) {
      assert.ok(!css.includes(banned), `${file} contiene ${banned}`);
    }
    // Una animación que no termina solo se permite a saltos (pocos fotogramas por segundo).
    for (const [, value] of css.matchAll(/animation:\s*([^;]+);/g)) {
      if (/\binfinite\b/.test(value)) assert.match(value, /steps\(\d+\)/, `${file}: ${value}`);
    }
  }
  const ideas = read('renderer/michi-ideas.css');
  assert.match(ideas, /prefers-reduced-motion/);
  assert.match(ideas, /data-reduce-motion="true"/);
});

test('Música: el fondo de color solo se mueve mientras suena y con la página abierta', () => {
  const ideas = read('renderer/michi-ideas.css');
  assert.match(ideas, /michi-music-drift 18s steps\(180\) infinite alternate/);
  assert.match(ideas, /animation-play-state: paused;/);
  assert.match(ideas, /\[data-tab="music"\] \.player\[data-playing="true"\] \.player-main::after/);
  const player = read('renderer/floating-player.css');
  assert.match(player, /\.fp\[data-playing="true"\]::before \{ animation-play-state: running; \}/);
  assert.match(player, /\.fp::before, \.fp-lines/);
  const script = read('renderer/floating-player.js');
  assert.match(script, /--fp-c\$\{index \+ 1\}/);
  assert.match(script, /function clearArtColors/);
});
