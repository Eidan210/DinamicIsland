const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'renderer');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'island-call.css'), 'utf8');
const calls = fs.readFileSync(path.join(root, 'modules', 'calls.js'), 'utf8');

test('la hoja de la llamada carga después de motion.css y antes de la de soltar archivos', () => {
  const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]);
  const at = sheets.indexOf('island-call.css');
  assert.ok(at > sheets.indexOf('motion.css'), 'después de motion.css');
  assert.equal(sheets[at + 1], 'island-drop.css');
});

test('la tarjeta tiene dos filas: quién llama arriba y la barra con el botón abajo', () => {
  const card = html.slice(html.indexOf('id="call-card"'), html.indexOf('</section>', html.indexOf('id="call-card"')));
  for (const part of ['class="call-head"', 'class="call-halo"', 'id="call-clawd-stage"', 'class="call-presence"', 'id="call-caller"', 'id="call-label"', 'id="call-dismiss"', 'class="call-bar"', 'class="call-wave"', 'id="call-source"', 'id="call-open"']) {
    assert.ok(card.includes(part), part);
  }
  assert.equal((card.match(/<i><\/i>/g) || []).length, 7, 'siete barras en la onda');
  assert.ok(card.indexOf('class="call-head"') < card.indexOf('class="call-bar"'));
});

test('la llamada solo anima transform y opacity, sin desenfoque y con bucles por pasos', () => {
  assert.doesNotMatch(css, /blur\(|filter:|!important/);
  const infinite = css.split('\n').filter(line => /animation:[^;]*infinite/.test(line));
  assert.ok(infinite.length >= 3);
  for (const line of infinite) assert.match(line, /steps\(\d+\)/, line);
  for (const ms of css.match(/\d+ms[^;]*/g) || []) assert.match(ms, /^-?\d+ms \* var\(--(call-ms|motion-scale)/, ms);
  for (const frames of css.match(/@keyframes [\w-]+ \{[\s\S]*?\n\}/g) || []) {
    assert.doesNotMatch(frames.replace(/@keyframes [\w-]+/, ''), /(width|height|top|left|margin|padding):/, frames);
  }
});

test('el estado cambia el aspecto: aro y onda viva al sonar, onda suave en llamada, gris si falla', () => {
  assert.match(css, /\[data-status="ringing"\] \.call-halo \{\s*animation: call-halo/);
  assert.match(css, /\[data-status="ringing"\] \.call-wave i \{\s*animation: call-wave /);
  assert.match(css, /\[data-status="active"\] \.call-wave i \{\s*animation: call-wave-soft/);
  assert.match(css, /\[data-failed="true"\] \.call-wave i \{\s*animation: none;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /:root\[data-reduce-motion="true"\] #island #call-card/);
  assert.match(css, /@media \(forced-colors: active\)/);
});

test('el texto dice la app y el estado arriba, y abajo "Sonando…" o el tiempo de la llamada', () => {
  assert.match(calls, /`\$\{call\.app\} · \$\{kind\}`/);
  assert.match(calls, /'Sonando…'/);
  assert.match(calls, /'Ábrela desde su aplicación'/);
  assert.match(calls, /card\.dataset\.failed = String\(failed\)/);
  assert.match(calls, /if \(visible\) \{\s*setText\(\$\('call-label'\)/, 'al colgar no borra el nombre mientras se va');
  assert.match(calls, /setInterval\(\(\) => \{ if \(!failed\) setText\(\$\('call-source'\), elapsed\(\)\); \}, 1000\)/);
});
