'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

describe('Landing: capa de presentación', () => {
  const html = read('landing/index.html');
  const css = read('landing/launch.css');
  const js = read('landing/app.js');
  const server = read('landing/server.cjs');

  it('se carga después de styles.css y el servidor la publica', () => {
    const styles = html.indexOf('href="styles.css"');
    const launch = html.indexOf('href="launch.css"');
    assert.ok(styles > 0 && launch > styles, 'launch.css debe ir después de styles.css');
    assert.match(server, /publicFiles = new Set\([^)]*'launch\.css'/);
  });

  it('usa solo capturas propias y locales en la portada, el revelado y los capítulos', () => {
    const stage = html.slice(html.indexOf('id="top"'), html.indexOf('id="integraciones"'));
    const refs = [...stage.matchAll(/src="([^"]+)"/g)].map(m => m[1]);
    assert.ok(refs.length >= 10);
    for (const ref of refs) {
      assert.match(ref, /^assets\/launch\/[a-z]+\.webp$/, `recurso inesperado: ${ref}`);
      assert.ok(fs.existsSync(path.join(ROOT, 'landing', ref)), `falta landing/${ref}`);
    }
    assert.doesNotMatch(stage, /apple|airpods|iphone/i, 'la presentación no debe usar nombres ni imágenes de terceros');
    for (const img of stage.match(/<img\b[^>]*>/g)) {
      assert.match(img, /\balt="[^"]+"/, 'toda imagen necesita texto alternativo');
      assert.match(img, /\bwidth="\d+" height="\d+"/, 'toda imagen reserva su espacio');
    }
  });

  it('solo anima con movimiento permitido y deja una versión estática completa', () => {
    assert.match(js, /const live = canAnimate\(\) && roomy\.matches;/);
    assert.match(js, /section\.toggleAttribute\('data-live', live\)/);
    assert.match(js, /addEventListener\('scroll', schedule, \{ passive: true \}\)/);
    for (const rule of css.match(/[^{}]*\{\s*animation:[^}]*\}/g) || []) {
      assert.match(rule, /html\[data-motion-active\]|animation:\s*none/, `animación sin control de movimiento: ${rule.trim()}`);
    }
    assert.match(css, /\.launch-reveal\[data-live\] \.launch-reveal-track \{ height: 320vh; \}/);
    assert.match(css, /@supports \(animation-timeline: view\(\)\)/);
  });

  it('mantiene accesibilidad: colores forzados, foco visible y textos de 10px o más', () => {
    assert.match(css, /@media \(forced-colors: active\)/);
    assert.match(css, /:focus-visible \{ outline-color:/);
    assert.doesNotMatch(css, /outline:\s*(none|0)/);
    for (const [, value, unit] of css.matchAll(/font-size:\s*([\d.]+)(px|rem)/g)) {
      const px = unit === 'rem' ? Number(value) * 16 : Number(value);
      assert.ok(px >= 10, `texto demasiado pequeño: ${value}${unit}`);
    }
    assert.doesNotMatch(css, /clawd|liquid[\s-]*glass/i);
  });
});
