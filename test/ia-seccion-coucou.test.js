'use strict';

// La sección de IA toma el chat de Cou Cou: cápsulas de IA con su color, halo
// fijo de la tarjeta, barra de escritura plana y enviar en círculo. Todo en CSS,
// sin tocar los ids ni el JavaScript del chat.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('renderer/island-coucou.css');
const html = read('renderer/index.html');
const start = css.indexOf('/* ---------- 10.2 Sección de IA');
const section = start === -1 ? '' : css.slice(start);

test('la sección existe y cita la licencia de Cou Cou', () => {
  assert.notEqual(start, -1, 'falta la sección 10.2');
  assert.match(section, /Cou Cou[\s/*]*\(MIT, ver THIRD_PARTY_NOTICES\.md\)/);
});

test('el marcado del chat no cambia: mismos ids y radios', () => {
  for (const id of ['chat-provider', 'chat-provider-indicator', 'chat-model-trigger', 'chat-empty', 'chat-form', 'chat-input', 'chat-send']) {
    assert.match(html, new RegExp(`id="${id}"`), `falta #${id}`);
  }
  for (const provider of ['gemini', 'claude', 'chatgpt', 'local', 'both']) {
    assert.match(html, new RegExp(`role="radio" data-provider="${provider}"`));
  }
});

test('cada IA tiene su color en oscuro y en claro', () => {
  for (const provider of ['claude', 'chatgpt', 'local', 'both']) {
    assert.match(section, new RegExp(`\\.ai\\[data-provider="${provider}"\\] \\{ --pv: #[0-9a-f]{6}; \\}`));
    assert.match(section, new RegExp(`:root\\[data-theme="light"\\] \\.panel\\.panel \\.ai\\[data-provider="${provider}"\\] \\{ --pv:`));
  }
  assert.match(section, /#chat-provider \.segment\.is-active \{[^}]*color-mix\(in srgb, var\(--pv\) 18%/);
});

test('el halo solo aparece en el chat y se anima con opacity', () => {
  assert.match(section, /\.ai-backdrop::after \{[^}]*radial-gradient\([^}]*var\(--pv\)[^}]*opacity: 0;[^}]*transition: opacity/);
  assert.match(section, /\.ai\[data-mode="chat"\] \.ai-backdrop::after \{\s*opacity: 1;/);
});

test('sin desenfoque y solo transform u opacity en las transiciones', () => {
  assert.doesNotMatch(section, /filter\s*:/);
  for (const [, value] of section.matchAll(/transition:\s*([^;]+);/g)) {
    if (value.trim() === 'none') continue;
    for (const part of value.split(',')) {
      assert.match(part.trim(), /^(transform|opacity) /, `transición no permitida: ${part}`);
    }
  }
});

test('accesible: foco visible, colores forzados, movimiento reducido y textos legibles', () => {
  assert.match(section, /:focus-visible \{\s*outline: 2px solid var\(--pv\);/);
  assert.match(section, /@media \(forced-colors: active\) \{[\s\S]*Highlight/);
  assert.match(section, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(section, /data-reduce-motion="true"/);
  for (const [, size] of section.matchAll(/font-size:\s*([\d.]+)px/g)) {
    assert.ok(Number(size) >= 10, `texto de ${size}px`);
  }
  // Un pseudo-elemento dentro de :is() invalida la regla entera.
  assert.doesNotMatch(section, /:is\([^)]*::/);
});
