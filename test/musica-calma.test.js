'use strict';

// Michi con música, «Calma» (Dec 28): la isla cerrada mide lo que lleva, la tarjeta reparte el título en
// páginas de palabras enteras, sus botones caen donde se dibujan y la barra se arrastra solo si la app lo deja.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { M, read, drawn } = require('./isla-ayuda.js');

const isla = read('renderer/vendor/michi-isla.js');
const lienzo = read('renderer/modules/michi-lienzo.js');

test('la isla cerrada con música mide lo que lleva, más angosta que antes y con hora o sin ella', () => {
  const con = drawn('musica', { tint: [141, 94, 241], clock: '11:13' }).w;
  const sin = drawn('musica', { tint: [141, 94, 241], showClock: false }).w;
  assert.ok(con >= 145 && con <= 170, `con hora mide ${con}`);
  assert.ok(sin < con - 25, `sin hora mide ${sin}`);
  assert.equal(drawn('musica', { clock: '11:13' }).words.includes('11:13'), true);
});

test('en «Calma» la luz no late con el compás: solo brilla al empezar o cambiar de canción', () => {
  assert.match(isla, /function mmEnv\(d, t\)/);
  assert.doesNotMatch(isla, /mmPulse/, 'nada late con un golpe');
  assert.match(isla, /la bolita no late/);
});

test('la tarjeta dice la hora de los videos largos y «En vivo» en los directos', () => {
  const largo = drawn('musicaAbierta', { title: 'Un video', artist: 'Canal', songPos: 600, songLen: 4777, live: false }).words;
  const all = largo.join(''); // los números se dibujan cifra a cifra
  assert.ok(all.includes('10:00-1:09:37'), all);
  const vivo = drawn('musicaAbierta', { title: 'Radio', artist: 'Emisora', songPos: 30, songLen: 1, live: true }).words;
  assert.ok(vivo.includes('En vivo'));
});

test('los botones de la tarjeta se pulsan donde se dibujan, con 5 px de margen', () => {
  const T = M.H.MUSIC_TJ;
  assert.equal(T.CY, 127);
  assert.equal(T.BR, 16);
  assert.match(lienzo, /x: w \/ 2 - T\.BX, y: T\.CY, r: T\.BR, pad: 5/);
  assert.match(lienzo, /<= h\.r \+ \(h\.pad \|\| 0\)/);
});

test('la barra se arrastra solo si la app deja mover la canción, y el arrastre no cambia de canción ni abre el panel', () => {
  assert.match(lienzo, /d\.canSeek = Boolean\(media\.canSeek\) && media\.duration > 0/);
  assert.match(lienzo, /window\.addEventListener\('pointerdown', \(event\) => \{\n\s+if \(mode !== 'lienzo' \|\| proto !== 'musicaAbierta' .*!canSeek\(\)\) return;/);
  assert.match(lienzo, /if \(commit && canSeek\(\)\) seekTo\(scrub\.frac \* state\.media\.duration\)/);
});
