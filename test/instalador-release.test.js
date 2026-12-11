'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const { version } = require('../package.json');

test('los botones de descarga apuntan al Release de la versión actual', () => {
  const html = fs.readFileSync(path.join(root, 'landing', 'index.html'), 'utf8');
  const links = [...html.matchAll(/href="([^"]*Notch-Setup-[^"]*\.exe)"/g)].map(match => match[1]);
  assert.ok(links.length >= 4);
  const expected = `https://github.com/Eidan210/DinamicIsland/releases/download/v${version}/Notch-Setup-${version}-x64.exe`;
  for (const link of links) assert.equal(link, expected);
});

test('el flujo de GitHub Actions compila en Windows y sube el .exe al Release de su etiqueta', () => {
  const flow = fs.readFileSync(path.join(root, '.github', 'workflows', 'instalador.yml'), 'utf8');
  assert.match(flow, /tags: \['v\*'\]/);
  assert.match(flow, /runs-on: windows-latest/);
  assert.match(flow, /npm run build:installer/);
  assert.match(flow, /out\/installer-release\/Notch-Setup-\$version-x64\.exe/);
  assert.match(flow, /gh release upload \$tag \$exe --clobber/);
  assert.match(flow, /permissions:\s*\n\s*contents: write/);
});
