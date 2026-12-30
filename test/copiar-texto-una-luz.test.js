'use strict';

// «Copiar texto», diseño A «Una luz» (elegido el 27 dic): sin desenfoque, sin borde de colores que gira
// y sin aros por bloque. Una sola luz baja al ritmo del lector sin correr ni adelantarse, los bloques se
// aclaran enteros y lo copiado se junta en una sola gota que entra en la isla. Lo visual se revisa en
// video; aquí se comprueba que la pantalla del escaneo está armada así y que no quedó nada de la anterior.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'renderer');
const js = fs.readFileSync(path.join(dir, 'ocr-select.js'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'ocr-select.css'), 'utf8');
const html = fs.readFileSync(path.join(dir, 'ocr-select.html'), 'utf8');

describe('«Copiar texto» · Una luz', () => {
  it('cada elemento que usa el código existe en la página', () => {
    const ids = [...js.matchAll(/\$\('([\w-]+)'\)/g)].map(m => m[1]);
    assert.ok(ids.length >= 8);
    for (const id of new Set(ids)) assert.match(html, new RegExp(`id="${id}"`), `falta #${id}`);
  });

  it('no queda nada de la animación anterior (desenfoque, borde que gira, aros, hilos de luz)', () => {
    for (const old of ['shot-blur', 'id="reveal"', 'id="edge"']) assert.ok(!html.includes(old), old);
    assert.doesNotMatch(css, /blur\(7px\)|conic-gradient|@keyframes (spin|flow)|#edge|#shot-blur|#reveal/);
    assert.doesNotMatch(js, /shotBlur|function ring\(|function litLine\(/);
  });

  it('la luz nunca cruza la pantalla en menos de 0,9 s ni se adelanta mucho a lo leído', () => {
    assert.match(js, /const MIN_SWEEP = 0\.9;/);
    assert.match(js, /const AHEAD = 0\.35;/);
    assert.match(js, /function maxSpeed\(\) \{ return \(H \+ 60\) \/ MIN_SWEEP; \}/);
    // la velocidad nunca pasa de maxSpeed(), cambia suave (sin tirones) y frena antes de llegar a lo no leído
    assert.match(js, /const want = Math\.min\(Math\.min\(scan\.speed, maxSpeed\(\)\) \* \(1 \+ Math\.min\(0\.8, behind \* 4\)\), maxSpeed\(\), Math\.sqrt\(2 \* BRAKE \* Math\.max\(0, gap\)\)\);/);
    assert.match(js, /scan\.v \+= \(want - scan\.v\) \* \(1 - Math\.exp\(-dt \/ 0\.18\)\);/);
    // ya no salta hasta el borde leído cuando llega una franja (se veía trabado)
    assert.doesNotMatch(js, /scan\.beam = Math\.max\(scan\.beam, done \* H - 60\)/);
    // al terminar de leer, la luz sigue a su paso (antes corría hasta abajo en 0,28 s)
    assert.match(js, /scan\.frontier = H \+ 60; scan\.speed = maxSpeed\(\);/);
    assert.doesNotMatch(js, /\/ 0\.28\)/);
  });

  it('si espera al lector, la luz respira despacio en vez de parpadear', () => {
    assert.match(css, /body\.waiting #band[^{]*\{[^}]*breathe 2\.9s/);
    assert.doesNotMatch(css, /breathe 1\.2s/);
  });

  it('cada bloque se aclara entero, en el azul de Michi, y lo elegido toma el mismo azul más fuerte', () => {
    assert.match(js, /const acc = \(a\) => `rgba\(91,140,255,\$\{a\}\)`/);
    assert.match(js, /cut\(s\.box, radius\(s\.box\), p, acc\(0\.07 \+ 0\.05 \* hov \+ 0\.14 \* sel\)/);
    // un renglón se aclara cuando ya se leyó y la luz ya lo pasó
    assert.match(js, /if \(ready && reached\) l\.litAt = now;/);
  });

  it('lo copiado se junta en una sola gota antes de subir a la isla, y la tarjeta se pide una vez', () => {
    assert.match(js, /const GATHER = 0\.42;/);
    assert.match(js, /if \(u >= 0\.62 && !f\.sent\) \{ f\.sent = true; api\.done\(f\.action, f\.zone\); \}/);
    assert.equal((js.match(/api\.done\(/g) || []).length, 2, 'una al volar y otra sin animación');
  });

  it('la barra queda junto a lo elegido (como en el borrador), no abajo junto a la barra de tareas', () => {
    assert.match(js, /const BAR_REACH = 360;/);
    assert.match(js, /\(h\.x0 \+ h\.x1\) \/ 2 - bw \/ 2/);
    assert.doesNotMatch(js, /\{ x: \(W - bw\) \/ 2, y: H - bh - 48 \}/);
  });

  it('se mantienen la versión ligera y «reducir movimiento»', () => {
    assert.match(css, /body\.still #band, body\.lite #band \.beam \{ display: none; \}/);
    assert.match(js, /if \(slow > 12\) body\.classList\.add\('lite'\)/);
    assert.match(js, /if \(still \|\| !items\.length \|\| !pillSpot\) \{ api\.done\(action, zoneBox\); return; \}/);
  });

  it('se mantienen Copiar, Traducir, Preguntar, Zona, Esc y elegir por bloques o palabras', () => {
    for (const id of ['b-copy', 'b-translate', 'b-ask', 'b-zone']) assert.match(html, new RegExp(`id="${id}"`));
    for (const a of ["finish('copy')", "finish('translate')", "finish('ask')", 'setZoneMode(!zoneMode)', "e.key === 'Escape'", 'between(drag.word, to)', 'inRect(zone)']) assert.ok(js.includes(a), a);
  });
});
