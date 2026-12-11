'use strict';

// Cambio de canción: la anterior sale hacia arriba como copia fantasma y la
// nueva sube desde abajo, en la pestaña Música y en el aviso "Ahora sonando".

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const music = fs.readFileSync(path.join(__dirname, '..', 'renderer/modules/music.js'), 'utf8').replace(/\r\n/g, '\n');
const fn = name => {
  const start = music.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `falta ${name}`);
  return music.slice(start, music.indexOf('\n}\n', start) + 2);
};

test('las copias se toman antes de pintar la canción nueva y nunca se quedan', () => {
  const onState = fn('onMediaState');
  assert.ok(onState.indexOf('captureTrackGhosts()') < onState.indexOf('setMediaArt(art)'), 'la copia va antes de cambiar la carátula');
  assert.ok(onState.indexOf('captureTrackGhosts()') < onState.indexOf('renderMedia('), 'la copia va antes de cambiar el texto');
  assert.match(onState, /releaseTrackGhosts\(\);/);
  assert.match(fn('captureTrackGhosts'), /if \(!canAnimateMusic\(\)\) return;/);
});

test('la copia no duplica ids, no se lee en voz alta y no recibe clics', () => {
  const ghost = fn('ghostOf');
  assert.match(ghost, /removeAttribute\('id'\)/);
  assert.match(ghost, /removeAttribute\('aria-live'\)/);
  assert.match(ghost, /setAttribute\('aria-hidden', 'true'\)/);
  assert.match(ghost, /pointerEvents: 'none'/);
});

test('salida y entrada solo animan opacity, translate y scale', () => {
  for (const name of ['exitGhosts', 'riseIn']) {
    const body = fn(name);
    const keys = [...body.matchAll(/\{ ((?:\w+: [^,}]+,? ?)+)\}/g)]
      .flatMap(m => m[1].split(',').map(p => p.trim().split(':')[0]).filter(Boolean))
      .filter(k => !['duration', 'delay', 'easing', 'fill', 'x', 'response', 'damping', 'once'].includes(k));
    for (const key of keys) assert.ok(['opacity', 'translate', 'scale'].includes(key), `${name} anima ${key}`);
    assert.doesNotMatch(body, /blur|filter/);
  }
});

test('el botón de reproducir ya no parpadea al pasar de canción', () => {
  assert.doesNotMatch(fn('animateTrackChange'), /mediaToggle/);
  const track = fn('animateTrackChange');
  assert.match(track, /exitGhosts\(trackEffects, 'player'/);
  assert.match(track, /riseIn\(trackEffects, playerTitle, 0/);
  assert.match(track, /riseIn\(trackEffects, playerArtist, 1/);
});

test('en el aviso solo cambian título y artista; "Ahora sonando" se queda quieto', () => {
  const banner = fn('animateBannerChange');
  assert.match(banner, /exitGhosts\(bannerEffects, 'banner'\)/);
  assert.match(banner, /riseIn\(bannerEffects, bannerTitle, 0\)/);
  assert.match(banner, /riseIn\(bannerEffects, bannerArtist, 1\)/);
  assert.doesNotMatch(fn('captureTrackGhosts'), /ghostOf\(bannerText\)/);
});

test('respeta movimiento reducido: todo pasa por animateMediaElement', () => {
  assert.match(fn('animateMediaElement'), /if \(!canAnimateMusic\(\)\) return;/);
  assert.match(fn('animateMediaElement'), /duration: options\.duration \* scale/);
  assert.doesNotMatch(fn('riseIn') + fn('exitGhosts'), /\.animate\(/);
});
