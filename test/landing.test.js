'use strict';

// Landing de Michi: portada negra con la isla en vivo, un capítulo por idea,
// ediciones con la compra de siempre, instalación y preguntas.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const links = (html) => [...html.matchAll(/<link rel="stylesheet" href="\/?([^"]+)"/g)].map(m => m[1]);
const scripts = (html) => [...html.matchAll(/<script src="\/?([^"]+)"><\/script>/g)].map(m => m[1]);

describe('Landing de Michi', () => {
  const html = read('landing/index.html');
  const css = read('landing/michi.css');
  const js = read('landing/michi-landing.js');
  const server = read('landing/server.cjs');

  it('se llama Michi, sin Notch ni Clawd', () => {
    const visible = html.replace(/Michi-Setup-[^"]+\.exe/g, '');
    assert.doesNotMatch(visible, /\bnotch\b/i);
    assert.doesNotMatch(visible, /clawd/i);
    assert.match(html, /<title>Michi · La isla que le faltaba a Windows<\/title>/);
    assert.match(html, /<h1 id="hero-title">Michi<\/h1>/);
  });

  it('cumple la política de seguridad: sin scripts ni estilos en línea ni recursos de fuera', () => {
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'sin scripts en línea');
    assert.doesNotMatch(html, /<style\b|\sstyle="/, 'sin estilos en línea');
    assert.doesNotMatch(html, /(?:src|href)="https?:\/\//, 'sin recursos externos');
    assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, 'los tipos de confianza no dejan escribir HTML');
    assert.match(css, /url\("assets\/InterVariable\.woff2"\)/, 'la fuente se sirve desde la landing');
  });

  it('carga sus hojas en orden, con pro.css al final, y el servidor las publica', () => {
    assert.deepEqual(links(html), ['michi.css', 'commerce.css', 'pro.css']);
    assert.deepEqual(scripts(html), ['privacy.js', 'gatito.js', 'isla.js', 'michi-landing.js', 'commerce.js']);
    for (const file of ['michi.css', 'michi-landing.js', 'isla.js', 'gatito.js', 'commerce.css', 'pro.css', 'privacy.js', 'commerce.js']) {
      assert.ok(server.includes(`'${file}'`), `server.cjs no publica ${file}`);
    }
  });

  it('la portada y cada capítulo muestran la isla en vivo con su escena', () => {
    const scenes = [...html.matchAll(/<canvas data-scene="([a-z]+)" role="img" aria-label="[^"]+"><\/canvas>/g)].map(m => m[1]);
    assert.deepEqual(scenes, ['hero', 'musica', 'agentes', 'ia', 'panel', 'aud', 'drop', 'avisos', 'saludo']);
    for (const scene of scenes) assert.match(js, new RegExp(`\\b${scene}: \\{ run:`), `falta la escena ${scene}`);
    assert.match(js, /IntersectionObserver/, 'solo se anima lo que se ve');
    assert.match(js, /prefers-reduced-motion: reduce/, 'con movimiento reducido las escenas quedan quietas');
  });

  it('tiene barra, funciones, Michi, privacidad, ediciones, instalación y preguntas', () => {
    for (const id of ['top', 'funciones', 'mascota', 'premium', 'instalar', 'preguntas']) {
      assert.match(html, new RegExp(`id="${id}"`), `falta #${id}`);
    }
    assert.match(html, /<nav class="wrap" aria-label="Principal">[\s\S]*?href="#funciones">Funciones[\s\S]*?href="#premium">Premium[\s\S]*?href="#preguntas">Preguntas/);
    assert.match(html, /<div class="grid" id="tiles"><\/div>/);
    assert.match(html, /Ctrl \+ Alt \+ Esc/);
    assert.equal((html.match(/<details>/g) || []).length, 6);
  });

  it('ofrece la beta gratis y Premium de pago único mientras se prepara la venta', () => {
    assert.match(html, /<h3 class="nm" id="premium-name">Michi Premium<\/h3>[\s\S]*?id="premium-launch">Precio de lanzamiento<[\s\S]*?<strong id="premium-price">10 €<\/strong><s id="premium-was">[\s\S]*?20 €<\/s>/);
    assert.match(html, /id="premium-billing">Pago único</);
    assert.match(html, /hasta 2 equipos/);
    assert.match(html, /<button id="premium-buy" type="button" class="btn" hidden>/);
    assert.match(html, /id="premium-status" role="status">Venta en preparación</);
    for (const id of ['premium-card', 'premium-description', 'premium-detail', 'premium-features']) assert.match(html, new RegExp(`id="${id}"`));
    assert.match(html, /href="\/canjear"/);
  });

  it('el resumen de compra pide correo, términos y privacidad, y deja descargar el resumen', () => {
    assert.match(html, /<dialog id="premium-checkout" class="checkout-dialog"/);
    assert.match(html, /id="checkout-email"[^>]*autocomplete="email"/);
    assert.match(html, /<input name="terms" type="checkbox" required>/);
    assert.match(html, /<input name="privacy" type="checkbox" required>/);
    assert.match(html, /id="checkout-export"/);
    assert.match(html, /id="checkout-submit">Continuar a Wompi</);
    for (const anchor of ['terminos', 'privacidad', 'atencion']) assert.match(html, new RegExp(`href="legal\\.html#${anchor}"`));
  });

  it('se lee en el móvil y se maneja con teclado', () => {
    assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1\.0" \/>/);
    assert.match(html, /href="#funciones">Saltar al contenido principal/);
    assert.match(css, /:focus-visible \{ outline: 3px solid/);
    assert.match(css, /@media \(max-width: 820px\)/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /@media \(forced-colors: active\)/);
    assert.doesNotMatch(css, /\binfinite\b/);
  });
});
