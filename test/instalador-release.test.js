'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const { version } = require('../package.json');

test('los botones de descarga apuntan al instalador que npm run dist deja en landing/assets', () => {
  // stage-beta.cjs copia el .exe a landing/assets y server.cjs lo sirve desde ahí,
  // así el botón funciona al abrir la landing local y en el servidor de la landing.
  const html = fs.readFileSync(path.join(root, 'landing', 'index.html'), 'utf8');
  const links = [...html.matchAll(/<a [^>]*href="([^"]*Notch-Setup-[^"]*\.exe)"([^>]*)>/g)];
  assert.ok(links.length >= 4);
  const name = `Notch-Setup-${version}-x64.exe`;
  for (const [, href, rest] of links) {
    assert.equal(href, `./assets/${name}`);
    assert.match(rest, /\bdownload\b/);
  }
  assert.match(name, /^Notch-Setup-\d+\.\d+\.\d+-beta\.\d+-x64\.exe$/, 'server.cjs solo sirve instaladores con este nombre');
  assert.match(fs.readFileSync(path.join(root, 'scripts', 'stage-beta.cjs'), 'utf8'), /'landing', 'assets'/);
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

test('el instalador nativo compila con el csc de .NET Framework 4 (C# 5)', () => {
  // build-installer.cjs usa el csc.exe de Windows, que solo entiende C# 5:
  // nada de sintaxis de C# 6+ ni variables de lambdas que repitan el nombre
  // de un parámetro o variable del método que las contiene (error CS0136).
  const dir = path.join(root, 'installer');
  for (const name of fs.readdirSync(dir).filter(file => file.endsWith('.cs'))) {
    const code = fs.readFileSync(path.join(dir, name), 'utf8').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\$@?"|\?\.[A-Za-z]|\?\[|\bnameof\(|out var |=>\s*throw\b|\{\s*get;\s*(?:set;\s*)?\}\s*=/, `${name} usa sintaxis de C# 6 o posterior`);
  }
  const window = fs.readFileSync(path.join(dir, 'InstallerWindow.cs'), 'utf8');
  const toggle = window.slice(window.indexOf('private CheckBox CreateToggleCard('), window.indexOf('private static void Tone('));
  assert.match(toggle, /bool initial,/);
  assert.doesNotMatch(toggle, /\bvar initial\b/, 'una variable de la lambda no puede llamarse igual que el parámetro initial');
});
