'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('widget Esta semana usa grid de 7 columnas flexibles y no se desborda en 1x1 ni 2x1', () => {
  const styles = read('renderer/styles.css');
  const glass = read('renderer/liquid-glass.css');

  assert.match(styles, /\.week-days\s*\{[^}]*grid-template-columns:\s*repeat\(7,\s*minmax\(0,\s*1fr\)\);/s);
  assert.match(styles, /\.week-num\s*\{[^}]*width:\s*18px;[^}]*height:\s*18px;/s);
  assert.match(styles, /\.widget-week\[data-size="2x1"\]\s+\.week-num\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px;/s);
  assert.match(styles, /\.home:not\(\[data-editing="true"\]\)\s+\.widget\s*\{\s*overflow:\s*hidden;\s*\}/);
  assert.match(glass, /\.widget-week\s*\{\s*padding:\s*10px;\s*gap:\s*5px;\s*\}/);
});

test('widget IA corrige el icono cuadrado y evita texto truncado por defecto', () => {
  const glass = read('renderer/liquid-glass.css');
  const aiJs = read('renderer/widgets/ai.js');
  const styles = read('renderer/styles.css');

  assert.match(glass, /\.widget-ai\[data-size="1x1"\]\s+\.widget-icon\s*\{[^}]*width:\s*32px;[^}]*height:\s*32px;/s);
  assert.ok(!aiJs.includes("'Claude Code · Antigravity'"), 'no usar texto largo que se corta en 1x1');
  assert.ok(aiJs.includes("'Claude · Antigravity'"));
  assert.match(styles, /\.widget-ai\[data-size="2x1"\]:not\(\[data-status=""\]\)\s*\{[^}]*grid-template-rows:\s*auto\s+auto;/s);
});

test('widget Batería conserva sus dos tamaños y no recorta badges en edición', () => {
  const battCss = read('renderer/battery-widget.css');
  const battJs = read('renderer/widgets/battery.js');

  assert.match(battCss, /\.home:not\(\[data-editing="true"\]\)\s+#home-battery\s*\{\s*overflow:\s*hidden;\s*\}/);
  assert.match(battCss, /\.home\[data-editing="true"\]\s+#home-battery\s*\{\s*overflow:\s*visible;\s*\}/);
  assert.match(battCss, /#home-battery\[data-size="2x1"\]\s+#home-battery-note\s*\{\s*display:\s*none;\s*\}/);
  assert.doesNotMatch(battCss, /mask-image:\s*repeating-linear-gradient/);
  assert.ok(battJs.includes('Conectado a la red eléctrica'));
});

test('widgets de catálogo (Agua, Clima, Tareas, Reloj mundial, Próximo evento y Música) caben en 81px de alto', () => {
  const styles = read('renderer/styles.css');

  assert.match(styles, /\.widget-weather\[data-size="1x1"\]\s*\{[^}]*flex-direction:\s*column;/s);
  assert.match(styles, /\.tasks-widget-item:nth-child\(n\s*\+\s*3\)\s*\{\s*display:\s*none;\s*\}/);
  assert.match(styles, /\.widget-world-clock\s*\{[^}]*gap:\s*3px;\s*padding:\s*7px\s+13px;/s);
  assert.match(styles, /\.widget-water\[data-size="2x1"\]\s+\.widget-water-btn\s*\{[^}]*position:\s*static;/s);
  assert.match(styles, /\.event-arc-wrap\s*\{[^}]*height:\s*24px;/s);
  assert.match(styles, /\.widget-playhead-line\s*\{[^}]*linear-gradient\(/s);
});
