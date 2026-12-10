// Paso en vivo con brillo: el acceso IA de Inicio dice qué hace la sesión y el
// brillo se apaga con movimiento reducido y en contraste forzado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'renderer', 'island-fusion.css'), 'utf8');
const homeSrc = fs.readFileSync(path.join(ROOT, 'renderer', 'modules', 'coucou-home.js'), 'utf8');
const aiSrc = fs.readFileSync(path.join(ROOT, 'renderer', 'modules', 'ai.js'), 'utf8');

test('el acceso IA de Inicio enseña el paso en vivo de una sola sesión', () => {
  assert.match(homeSrc, /export function aiTileText\(/);
  assert.match(homeSrc, /verbOf\(workingSession\)/);
  assert.match(homeSrc, /Aprobar · \$\{pendingCount\}/, 'aprobar sigue teniendo prioridad');
  assert.match(homeSrc, /aiSub\.dataset\.shimmer/);
});

test('la etiqueta de actividad solo brilla mientras la IA trabaja', () => {
  assert.match(aiSrc, /activityLabel\.dataset\.shimmer = String\(session\?\.status === 'working'\)/);
});

test('el brillo avanza a saltos y respeta movimiento reducido y contraste forzado', () => {
  assert.match(css, /animation: shimmer [^;]*steps\(/);
  const reduced = css.split('@media (prefers-reduced-motion: reduce)').slice(1).join('');
  assert.match(reduced, /\[data-shimmer="true"\][^}]*animation: none/);
  assert.match(css, /:root\[data-reduce-motion="true"\][^{]*\[data-shimmer="true"\][^}]*animation: none/);
  const forced = css.split('@media (forced-colors: active)')[1] || '';
  assert.match(forced, /\[data-shimmer="true"\][^}]*-webkit-text-fill-color: CanvasText/);
});
