'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const relevo = require('../main/relevo');

const key = '0123456789abcdef0123456789abcdef';
const argv = ['Michi.exe', `--relevo=${key}`];
const file = path.join(os.tmpdir(), `michi-relevo-${key}`);
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

afterEach(() => { for (const end of ['.lista', '.ya']) fs.rmSync(file + end, { force: true }); });

test('sin el instalador, Michi se muestra enseguida', () => {
  let shown = 0;
  relevo.whenRelayed(() => shown++, { argv: ['Michi.exe'] });
  assert.equal(shown, 1);
  assert.equal(relevo.isWaiting(), false);
  assert.equal(relevo.wasRelayed(), false);
});

test('solo acepta una clave de 32 cifras: nunca una ruta', () => {
  for (const bad of ['--relevo=', '--relevo=../../algo', `--relevo=${key}/x`, `--relevo=${key}0`, `x--relevo=${key}`]) assert.equal(relevo.relayFile(['Michi.exe', bad]), null);
  assert.equal(relevo.relayFile(argv), file);
});

test('avisa que está lista, espera el paso del instalador y entonces se muestra', async () => {
  await new Promise((resolve) => {
    let given = false;
    relevo.whenRelayed(() => { assert.ok(given, 'no se muestra antes de tiempo'); resolve(); }, { argv });
    assert.ok(fs.existsSync(`${file}.lista`));
    assert.equal(relevo.isWaiting(), true);
    setTimeout(() => { given = true; fs.writeFileSync(`${file}.ya`, ''); }, 120);
  });
  assert.equal(relevo.isWaiting(), false);
  assert.equal(relevo.wasRelayed(), true);
});

test('si el instalador no contesta, Michi se muestra igual', async () => {
  let clock = 0;
  await new Promise((resolve) => relevo.whenRelayed(resolve, { argv, now: () => (clock += 1000) }));
  assert.equal(relevo.isWaiting(), false);
});

test('la ventana no se enseña mientras espera, y el instalador habla el mismo idioma', () => {
  assert.match(read('main/window.js'), /relevo\.isWaiting\(\)\) return;/);
  assert.match(read('main.js'), /skipRelay\(\)/);
  const other = read('installer/Relevo.cs');
  assert.match(other, /"--relevo=" \+ clave/);
  assert.match(other, /ToString\("N"\)/);
  assert.match(other, /"michi-relevo-" \+ clave/);
  for (const end of ['.lista', '.ya']) assert.ok(other.includes(`"${end}"`));
});
