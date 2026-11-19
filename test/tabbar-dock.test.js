'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('tabbar dock mantiene aire lateral y evita peso sintetico en Windows', () => {
  const glass = read('renderer/liquid-glass.css');
  const gaming = read('renderer/gaming.css');

  // El dock conserva margen amplio frente a colapsar/personalizar dentro de 720px
  assert.match(glass, /\.tabbar,\s*:root\[data-tabbar-transparent="true"\]\s*\.tabbar\s*\{[^}]*max-width:\s*calc\(100%\s*-\s*92px\);[^}]*height:\s*40px;/s);
  assert.match(glass, /\.tab,\s*:root\[data-tabbar-transparent="true"\]\s*\.tab\s*\{[^}]*height:\s*32px;[^}]*padding:\s*0\s+9px;[^}]*font-size:\s*11px;\s*font-weight:\s*500;/s);
  assert.match(glass, /\.tab-indicator,\s*:root\[data-tabbar-transparent="true"\]\s*\.tab-indicator\s*\{[^}]*top:\s*3px;\s*height:\s*32px;/s);
  assert.match(glass, /\.home-customize\s*\{[^}]*right:\s*16px;\s*bottom:\s*18px;\s*width:\s*32px;\s*height:\s*32px;/s);
  assert.match(glass, /\.panel-collapse\s*\{[^}]*left:\s*16px;\s*bottom:\s*18px;[^}]*width:\s*32px;\s*height:\s*32px;/s);

  // gaming.css no debe volver a inflar las 7 pestanas ni romper la cascada
  assert.doesNotMatch(gaming, /\.tabbar\s+\.tab\s*\{/);
});

test('tabbarTransparent=true no invierte ni engrosa las pestanas inactivas frente a la activa', () => {
  const glass = read('renderer/liquid-glass.css');

  assert.match(glass, /:root\[data-tabbar-transparent="true"\]\s*\.tab:not\(\.is-active\)\s*\{[^}]*color:\s*var\(--text-dim\);\s*font-weight:\s*500;/s);
  assert.match(glass, /\.tab\.is-active,\s*:root\[data-tabbar-transparent="true"\]\s*\.tab\.is-active\s*\{[^}]*color:\s*var\(--text-strong\);/s);
});

test('el indicador de actividad usa una linea discreta centrada en el borde inferior', () => {
  const glass = read('renderer/liquid-glass.css');

  assert.match(glass, /\.tab\[data-activity="running"\]::after,\s*\.tab\[data-activity="paused"\]::after\s*\{[^}]*width:\s*10px;\s*height:\s*2px;/s);
  assert.match(glass, /\.tab\[data-activity="paused"\]::after\s*\{[^}]*width:\s*6px;/s);
});
