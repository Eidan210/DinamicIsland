'use strict';

// Selector de IA de la IA rápida: botón con logo + tarjetas por proveedor en
// lugar de la lista nativa del <select>. El <select> sigue siendo la fuente de
// verdad que lee ai-quick.js, así que estos tests protegen ese contrato.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const picker = read('renderer/modules/quick-provider-picker.js');
const css = read('renderer/island-coucou.css');
const html = read('renderer/index.html');
const main = read('renderer/modules/main.js');
const aiQuick = read('renderer/modules/ai-quick.js');

function block(start) {
  const from = css.indexOf(start);
  assert.notEqual(from, -1, `falta ${start}`);
  return css.slice(from);
}

test('el <select> sigue en el HTML con todas las IA y lo usa ai-quick.js', () => {
  for (const value of ['auto', 'gemini', 'claude', 'chatgpt', 'local', 'both']) {
    assert.match(html, new RegExp(`<select id="ai-quick-provider"[^>]*>.*<option value="${value}"`, 's'));
  }
  assert.match(aiQuick, /\$\('ai-quick-provider'\)|getElementById\('ai-quick-provider'\)/);
  assert.doesNotMatch(aiQuick, /quick-provider-picker/, 'ai-quick.js no importa el selector: sus tests lo cargan aislado');
});

test('el selector se inicia junto a la IA rápida', () => {
  assert.match(main, /import \{ initQuickProviderPicker \} from '\.\/quick-provider-picker\.js';/);
  assert.match(main, /initAiQuick\(\);\n\s*initQuickProviderPicker\(\);/);
});

test('botón y panel tienen los roles y estados de una lista accesible', () => {
  assert.match(picker, /setAttribute\('aria-haspopup', 'listbox'\)/);
  assert.match(picker, /setAttribute\('aria-expanded', 'false'\)/);
  assert.match(picker, /setAttribute\('aria-controls', 'ai-quick-provider-menu'\)/);
  assert.match(picker, /setAttribute\('role', 'listbox'\)/);
  assert.match(picker, /setAttribute\('role', 'option'\)/);
  assert.match(picker, /setAttribute\('aria-selected', String\(selected\)\)/);
  assert.match(picker, /aria-label', `IA rápida: \$\{label\}/);
});

test('elegir una IA cambia el <select> y avisa con su evento change', () => {
  assert.match(picker, /selectEl\.value = value;\s*selectEl\.dispatchEvent\(new Event\('change', \{ bubbles: true \}\)\)/);
  assert.match(picker, /selectEl\.addEventListener\('change', syncQuickProviderPicker\)/);
});

test('sigue al <select>: opciones ocultas en traducción y bloqueo mientras responde', () => {
  assert.match(picker, /button\.hidden = !source \|\| source\.hidden \|\| source\.disabled/);
  assert.match(picker, /triggerEl\.disabled = selectEl\.disabled/);
  assert.match(picker, /attributeFilter: \['disabled'\]/);
  assert.match(picker, /attributeFilter: \['data-mode', 'data-provider', 'data-phase'\]/);
});

test('teclado: flechas, Inicio/Fin y Esc cierra el panel sin cerrar la IA rápida', () => {
  for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape']) {
    assert.ok(picker.includes(key), `falta la tecla ${key}`);
  }
  const esc = picker.slice(picker.indexOf("if (event.key === 'Escape')"));
  assert.match(esc.slice(0, 160), /event\.stopPropagation\(\)/);
  assert.match(picker, /document\.addEventListener\('pointerdown'/);
});

test('el panel se anima solo con opacity y transform, sin desenfoque', () => {
  const section = block('10.1 IA rápida: selector de IA con tarjetas');
  assert.doesNotMatch(section, /filter\s*:|backdrop-filter/);
  const menu = section.match(/\.quick-provider-menu \{[^}]*\}/)[0];
  const transition = menu.match(/transition:([^;]*);/)[1];
  for (const prop of transition.split(/,\s*\n/).map(part => part.trim().split(/\s+/)[0])) {
    assert.ok(['opacity', 'transform'].includes(prop), `transición no permitida: ${prop}`);
  }
});

test('accesibilidad: foco visible, alto contraste, movimiento reducido y texto >= 10px', () => {
  const section = block('10.1 IA rápida: selector de IA con tarjetas');
  assert.match(section, /:is\(\.quick-provider-trigger, \.quick-provider-option\):focus-visible/);
  assert.match(section, /@media \(forced-colors: active\)[\s\S]*\.quick-provider-menu/);
  assert.match(section, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.quick-provider-menu/);
  assert.match(section, /\[data-reduce-motion="true"\][^{]*\.quick-provider-menu/);
  for (const size of section.matchAll(/font-size:\s*([\d.]+)px/g)) {
    assert.ok(Number(size[1]) >= 10, `texto de ${size[1]}px`);
  }
});

test('textos propios: sin nombres de Cou Cou en lo que ve el usuario', () => {
  const visible = [...picker.matchAll(/(?:hint|textContent|title|aria-label')[^\n]*?['`]([^'`]+)['`]/g)].map(m => m[1]).join(' ');
  assert.doesNotMatch(visible, /cou ?cou/i);
  assert.match(picker, /Cou Cou[\s/]*\(MIT, ver THIRD_PARTY_NOTICES\.md\)/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /Cou Cou/i);
});
