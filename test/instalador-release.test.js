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
  const links = [...html.matchAll(/<a [^>]*href="([^"]*Michi-Setup-[^"]*\.exe)"([^>]*)>/g)];
  assert.ok(links.length >= 4);
  const name = `Michi-Setup-${version}-x64.exe`;
  for (const [, href, rest] of links) {
    assert.equal(href, `./assets/${name}`);
    assert.match(rest, /\bdownload\b/);
  }
  assert.match(name, /^Michi-Setup-\d+\.\d+\.\d+-beta\.\d+-x64\.exe$/, 'server.cjs solo sirve instaladores con este nombre');
  assert.match(fs.readFileSync(path.join(root, 'scripts', 'stage-beta.cjs'), 'utf8'), /'landing', 'assets'/);
});

test('el flujo de GitHub Actions compila en Windows y sube el .exe al Release de su etiqueta', () => {
  const flow = fs.readFileSync(path.join(root, '.github', 'workflows', 'instalador.yml'), 'utf8');
  assert.match(flow, /tags: \['v\*'\]/);
  assert.match(flow, /runs-on: windows-latest/);
  assert.match(flow, /npm run build:installer/);
  assert.match(flow, /out\/installer-release\/Michi-Setup-\$version-x64\.exe/);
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
});

test('build-installer.cjs compila todos los .cs del instalador y lleva sus dibujos, letras y sonidos', () => {
  const build = fs.readFileSync(path.join(root, 'scripts', 'build-installer.cjs'), 'utf8');
  for (const name of fs.readdirSync(path.join(root, 'installer')).filter(file => file.endsWith('.cs'))) {
    assert.ok(build.includes(`'${name}'`), `falta ${name} en la lista de csc`);
  }
  for (const name of ['muestras.bin', 'michi.txt', 'sonidos.bin']) {
    assert.ok(fs.statSync(path.join(root, 'installer', 'recursos', name)).size > 1000);
    assert.ok(build.includes(`'${name}'`));
  }
});

test('las letras del instalador van en un recurso que .NET sabe leer', () => {
  const { wpfResources } = require('../scripts/recursos-wpf.cjs');
  const bytes = wpfResources({ 'recursos/a.ttf': Buffer.from('uno'), 'recursos/b.ttf': Buffer.from('cuatro') });
  assert.equal(bytes.readUInt32LE(0), 0xBEEFCACE, 'la marca del formato .resources');
  assert.equal(bytes.readInt32LE(12 + bytes.readInt32LE(8)), 2, 'versión 2');
  assert.equal(bytes.readInt32LE(16 + bytes.readInt32LE(8)), 2, 'dos archivos');
  const hashes = 24 + bytes.readInt32LE(8), aligned = hashes + (8 - hashes % 8) % 8;
  assert.ok(bytes.readInt32LE(aligned) <= bytes.readInt32LE(aligned + 4), 'ordenados por su cuenta, como los busca .NET');
  assert.ok(bytes.includes('uno') && bytes.includes('cuatro'));
  // las letras que pide el código existen con ese nombre
  const code = fs.readFileSync(path.join(root, 'installer', 'Lienzo.cs'), 'utf8') + fs.readFileSync(path.join(root, 'installer', 'Michi.cs'), 'utf8');
  assert.match(code, /pack:\/\/application/);
});
