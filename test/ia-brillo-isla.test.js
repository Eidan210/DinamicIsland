'use strict';

// Brillo de IA y Dictado bajo la isla (sección 10.3 de island-coucou.css):
// banda de luz pareja, línea fina que sigue el borde y sube por las uniones
// cóncavas, destello que recorre el borde mientras la IA rápida piensa.
// Estos tests protegen rendimiento (solo transform/opacity, steps()),
// accesibilidad (pausas y colores forzados) y que la línea calce con la isla.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'renderer/island-coucou.css'), 'utf8').replace(/\r\n/g, '\n');

const start = css.indexOf('/* ---------- 10.3 IA y Dictado');
const section = start === -1 ? '' : css.slice(start);

function keyframes(name) {
  const from = section.indexOf(`@keyframes ${name} {`);
  assert.notEqual(from, -1, `falta @keyframes ${name}`);
  let depth = 0;
  for (let i = section.indexOf('{', from); i < section.length; i += 1) {
    if (section[i] === '{') depth += 1;
    if (section[i] === '}' && --depth === 0) return section.slice(from, i + 1);
  }
  throw new Error(`@keyframes ${name} sin cerrar`);
}

test('la sección 10.3 existe y no usa !important ni desenfoques', () => {
  assert.notEqual(start, -1, 'falta la sección 10.3');
  assert.doesNotMatch(section, /!important/);
  assert.doesNotMatch(section, /(^|[^-])filter\s*:\s*[^;]*blur/);
  assert.doesNotMatch(section, /backdrop-filter\s*:\s*[^;]*blur/);
});

test('las animaciones del brillo solo mueven transform y opacity, con steps()', () => {
  for (const name of ['michi-ia-respira', 'michi-ia-filo', 'michi-ia-destello']) {
    const body = keyframes(name);
    const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map(m => m[1]);
    assert.ok(props.length > 0, `${name} vacío`);
    for (const p of props) assert.ok(['transform', 'opacity'].includes(p), `${name} anima ${p}`);
    const uses = [...section.matchAll(new RegExp(`animation:\\s*${name}\\b[^;]*;`, 'g'))].map(m => m[0]);
    assert.ok(uses.length > 0, `${name} no se usa`);
    for (const u of uses) assert.match(u, /steps\(\d+,\s*end\)/, `${name} sin steps(): ${u}`);
  }
});

test('el marco de luz no cambia de tamaño, así calza con la isla y sus uniones', () => {
  assert.doesNotMatch(keyframes('michi-ia-filo'), /transform/);
});

test('la línea sube por las uniones cóncavas con la misma curva que la isla', () => {
  assert.match(section, /::before\s*\{\s*left:\s*-152px;/);
  assert.match(section, /::after\s*\{\s*right:\s*-152px;/);
  assert.match(section, /clip-path:\s*path\("M0 0H152\.5V12H150\.5C150\.5 6\.201 145\.799 1\.5 140 1\.5H0Z"\)/);
  assert.match(section, /--spill-corner:\s*22px/);
});

test('el destello de la IA rápida solo corre mientras piensa o escribe', () => {
  assert.match(section, /\[data-quick-phase="working"\], \[data-quick-phase="writing"\]\) \.island-bottom-spill\[data-active="true"\] \.bottom-spill-core \{[^}]*animation:\s*michi-ia-destello/);
});

test('el brillo se pausa con movimiento reducido y se oculta con colores forzados', () => {
  const reduce = section.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.notEqual(reduce, -1, 'falta la pausa por movimiento reducido');
  assert.match(section.slice(reduce), /\.bottom-spill-core\s*\{\s*animation:\s*none/);
  assert.match(section, /@media \(forced-colors: active\)\s*\{\s*:root #stage\.stage \.island-bottom-spill\s*\{\s*display:\s*none/);
  assert.match(section, /light-suspended/);
});
