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
function loadExports(file, names, prelude = '', constants = []) {
  const source = read(file);
  const parts = names.map((name) => {
    const start = source.indexOf(`export function ${name}(`);
    assert.ok(start >= 0, `${name} no está en ${file}`);
    return source.slice(start, source.indexOf('\n}\n', start) + 2).replace('export function', 'function');
  });
  const context = {};
  vm.runInNewContext(`${prelude}\n${parts.join('\n')}\nthis.api = { ${[...names, ...constants].join(', ')} };`, context);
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
  for (const file of ['renderer/michi-ideas.css', 'renderer/floating-player.css', 'renderer/music-mesh.css']) {
    const css = read(file);
    // Las manchas de color de Música se difuminan con un degradado radial, nunca con blur.
    const banned = file === 'renderer/michi-ideas.css' ? ['blur(', 'radial-gradient', '!important'] : ['blur(', '!important'];
    for (const word of banned) {
      assert.ok(!css.includes(word), `${file} contiene ${word}`);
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

test('Música: el fondo vivo flota con Web Animations, solo con la página abierta y una canción', () => {
  const html = read('renderer/index.html');
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => match[1]);
  assert.ok(links.indexOf('music-mesh.css') > links.indexOf('island-coucou.css'));
  assert.equal(links.at(-3), 'music-mesh.css');
  const mesh = '<span class="music-mesh" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
  assert.equal(html.split(mesh).length - 1, 2, 'una capa en la tarjeta y otra en la letra');
  assert.match(read('renderer/modules/main.js'), /initMusicMesh\(\);/);
  const source = read('renderer/modules/music-mesh.js');
  assert.match(source, /\.animate\(/);
  assert.doesNotMatch(source, /setTimeout|setInterval|requestAnimationFrame/);
  assert.match(source, /getCurrentTab\(\) === 'music' && hasTrack\(\)/);
  assert.match(source, /getMotionScale\(\)/);
  const { MESH_DRIFT, meshPose, MESH_RATE } = loadExports('renderer/modules/music-mesh.js', ['meshPose'], 'const TAU = 2 * Math.PI;\n' + source.match(/export const MESH_DRIFT = \[[\s\S]*?\];\nexport const MESH_RATE = [^\n]+/)[0].replace(/export /g, ''), ['MESH_DRIFT', 'MESH_RATE']);
  assert.equal(MESH_DRIFT.length, 4);
  for (const drift of MESH_DRIFT) {
    assert.ok(Number.isInteger(drift.wobble), 'la vuelta cierra sin salto');
    assert.equal(meshPose(drift, 0), meshPose(drift, 1));
    assert.notEqual(meshPose(drift, 0), meshPose(drift, 0.5));
  }
  assert.ok(MESH_RATE.paused < MESH_RATE.playing);
  const css = read('renderer/music-mesh.css');
  assert.match(css, /:root\[data-has-art="true"\] \.panel\.panel \.music-mesh \{ opacity: 1; \}/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /forced-colors/);
});

test('Música: barra recta como la de Apple, con una ola unida a lo ya escuchado', () => {
  const css = read('renderer/music-mesh.css');
  // La línea siempre recta y abajo; lo que falta va pegado justo detrás de lo escuchado.
  assert.match(css, /\.bar-progress-track \{[^}]*height: 24px;[^}]*clip-path: none;[^}]*background: none;/);
  assert.match(css, /\.bar-progress-fill::before \{\s*left: 100%;\s*width: 100%;\s*border-radius: 0 999px 999px 0;\s*background: var\(--track\);/);
  assert.match(css, /\.bar-progress-fill::before,\n:root \.panel\.panel \.bar-progress-fill::after \{[^}]*top: 18px;/);
  // La línea recta nunca se esconde: la ola va encima, no en su lugar.
  assert.doesNotMatch(css, /\.bar-progress-fill::after \{\s*opacity: 0;/);
  assert.match(css, /--track: color-mix\(in oklab, var\(--art-1\) 30%, rgb\(255 255 255 \/ 0\.26\)\);/);
  // La ola se repite cada 20 px y se ve solo mientras suena y nadie toca la barra.
  // Unida a la línea: del mismo color que lo escuchado y apoyada en ella (crece desde abajo).
  assert.match(css, /\.bar-ola-trazo \{[^}]*top: 8px;[^}]*height: 8px;[^}]*background: linear-gradient\(to top, var\(--played\) 30%, color-mix\(in oklab, var\(--played\) 62%, transparent\)\);[^}]*mask: url\("data:image\/svg\+xml,[^"]+"\) 0 100% \/ 24px 8px repeat-x;[^}]*transform-origin: 50% 100%;\s*scale: 1 0;/);
  // Detrás, una segunda ola más larga, clara y lenta para dar profundidad.
  assert.match(css, /\.bar-ola-fondo \{[^}]*top: 6px;[^}]*height: 10px;[^}]*background: var\(--played\);[^}]*mask: url\("data:image\/svg\+xml,[^"]+"\) 0 100% \/ 36px 10px repeat-x;[^}]*opacity: 0\.32;/);
  assert.match(css, /\[data-playing="true"\] \.bar:not\(:hover, :focus-visible, \[data-scrubbing="true"\]\) \.bar-ola \{\s*opacity: 1;/);
  assert.match(css, /\[data-playing="true"\] \.bar:not\(:hover, :focus-visible, \[data-scrubbing="true"\]\) \.bar-ola-trazo \{\s*scale: 1 1;/);
  // Al pasar el ratón la ola se aparta y la línea recta engorda; al arrastrar, un poco más.
  assert.match(css, /\[data-scrubbing="true"\]\) \.bar-progress-fill::after \{\s*height: 9px;/);
  assert.match(css, /\.bar\[data-scrubbing="true"\] \.bar-progress-fill::after \{\s*height: 11px;/);
  assert.match(css, /\.bar-playhead-line \{\s*display: none;\s*animation: none;/);
  assert.match(css, /\.player-progress:has\(\.bar:is\(:hover, :focus-visible, \[data-scrubbing="true"\]\)\) \.player-times/);
  // Nunca una pseudo dentro de :is(): invalidaría la regla entera.
  assert.doesNotMatch(css, /:is\([^)]*::(before|after)/);
  assert.match(read('renderer/index.html'), /<i class="bar-ola"><i class="bar-ola-trazo bar-ola-fondo" id="player-ola-fondo"><\/i><i class="bar-ola-trazo" id="player-ola"><\/i><\/i>/);
  const music = read('renderer/modules/music.js');
  assert.match(music, /createProgressWave\(\$\('player-ola-fondo'\), WAVE_BACK\)/);
  assert.equal((music.match(/setText\(playerRemaining, duration > 0 \? `-\$\{formatTime\(/g) || []).length, 2, 'lo que queda, con signo menos');
  assert.match(music, /const waveMoving = glideOptions\(\)\.playing && glideOptions\(\)\.visible && !isMotionReduced\(\);\s*progressWave\.sync\(\{ moving: waveMoving \}\);\s*progressWaveBack\.sync\(\{ moving: waveMoving \}\);/);
});

test('progress-wave.js: la ola avanza solo mientras se mueve y se queda quieta donde estaba', async () => {
  const { createProgressWave, WAVE_PERIOD_PX, WAVE_LOOP_MS, WAVE_BACK } = await import('../renderer/modules/progress-wave.js');
  const calls = [];
  const effect = { playState: 'running', pause() { this.playState = 'paused'; calls.push('pause'); }, play() { this.playState = 'running'; calls.push('play'); }, cancel() { calls.push('cancel'); } };
  const line = { animate(frames, options) { calls.push(['animate', frames, options]); return effect; } };
  const wave = createProgressWave(line);
  wave.sync({ moving: false });
  assert.equal(calls.length, 0, 'sin sonar no crea nada');
  wave.sync({ moving: true });
  assert.deepEqual(calls[0][1], [{ translate: '0 0' }, { translate: `${WAVE_PERIOD_PX}px 0` }]);
  assert.equal(calls[0][2].iterations, Infinity);
  wave.sync({ moving: false });
  wave.sync({ moving: true });
  assert.deepEqual(calls.slice(1), ['pause', 'play'], 'en pausa se para y luego sigue desde ahí');
  const back = [];
  createProgressWave({ animate: (frames, options) => { back.push([frames, options]); return effect; } }, WAVE_BACK).sync({ moving: true });
  assert.deepEqual(back[0][0][1], { translate: '36px 0' });
  assert.equal(back[0][1].duration, WAVE_BACK.ms, 'la ola de detrás va más lenta');
  assert.ok(WAVE_BACK.ms > WAVE_LOOP_MS);
  createProgressWave(null).sync({ moving: true });
  createProgressWave({}).sync({ moving: true });
});

test('Música: letra grande, la línea que suena entera y las demás apagadas según la distancia', () => {
  const css = read('renderer/music-mesh.css');
  assert.match(css, /\[data-status="synced"\] \.lyric \{[^}]*font-size: 18px;[^}]*font-weight: 800;[^}]*opacity: clamp\(0\.14, calc\(0\.46 - var\(--d, 1\) \* 0\.09\), 0\.46\);/);
  assert.match(css, /\.lyric\.is-current \{[^}]*opacity: 1;[^}]*scale: 1;/);
  assert.match(css, /--lyric-lit: #000;/);
});

test('reproductor flotante: fondo vivo con manchas que se paran con movimiento reducido', () => {
  assert.match(read('renderer/floating-player.html'), /<span class="fp-mesh" aria-hidden="true"><i><\/i><i><\/i><i><\/i><i><\/i><\/span>/);
  const player = read('renderer/floating-player.css');
  assert.match(player, /\.fp\[data-has-art="true"\] \.fp-mesh \{ opacity: var\(--fp-wash\); \}/);
  assert.match(player, /\.fp, \.fp-mesh, \.fp-lines/);
  assert.match(player, /\.fp-progress \{\s*position: relative;\s*height: 20px;\s*overflow: hidden;/);
  assert.doesNotMatch(player, /\.fp-progress i::after \{ opacity: 0; \}/);
  assert.match(player, /\.fp-wave-line \{[^}]*background: linear-gradient\(to top, var\(--fp-played\) 30%[^}]*mask: url\("data:image\/svg\+xml,[^"]+"\) 0 100% \/ 24px 8px repeat-x;[^}]*transform-origin: 50% 100%;/);
  assert.match(player, /\.fp-wave-back \{[^}]*mask: url\("data:image\/svg\+xml,[^"]+"\) 0 100% \/ 36px 10px repeat-x;[^}]*opacity: 0\.32;/);
  assert.match(player, /\.fp\[data-playing="true"\] \.fp-time:not\(:hover\) \.fp-wave \{ opacity: 1; \}/);
  assert.match(player, /\.fp-time:hover \.fp-progress i::after \{ height: 8px; \}/);
  const script = read('renderer/floating-player.js');
  assert.match(script, /--fp-c\$\{index \+ 1\}/);
  assert.match(script, /function clearArtColors/);
  assert.match(script, /prefers-reduced-motion: reduce/);
  assert.match(script, /effect\.playbackRate = view\.playing \? 1 : 0\.3;/);
  assert.match(script, /style\.translate = `\$\{\(\(fraction - 1\) \* 100\)\.toFixed\(3\)\}% 0`/);
  assert.match(script, /function syncWave\(\)/);
  assert.match(read('renderer/floating-player.html'), /<i id="fp-progress"><b class="fp-wave"><b class="fp-wave-line fp-wave-back" id="fp-wave-back"><\/b><b class="fp-wave-line" id="fp-wave-line"><\/b><\/b><\/i>/);
  assert.match(script, /\{ id: 'fp-wave-line', period: 24, ms: 2600 \}, \{ id: 'fp-wave-back', period: 36, ms: 4200 \}/);
});
