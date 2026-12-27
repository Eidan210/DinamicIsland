'use strict';

// Un nombre sin declarar no falla al abrir la app, sino en el cuadro en que se usa: la IA dibujaba «pensando»
// con una variable de otra parte y la isla se quedaba en negro. Aquí se miran todos los archivos de golpe.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const run = files => {
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--expose-internals', path.join(__dirname, 'nombres-sin-definir.js'), ...files],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } });
  assert.equal(status, 0, stderr);
  return JSON.parse(stdout);
};
const scripts = directory => fs.readdirSync(path.join(ROOT, directory), { recursive: true })
  .filter(file => file.endsWith('.js')).map(file => path.join(directory, file));

test('Todo lo que se usa en Michi está declarado', () => {
  const files = ['main.js', 'preload.js', ...scripts('main'), ...scripts('renderer')];
  assert.ok(files.length > 300);
  assert.deepEqual(run(files), {});
});

test('La revisión sí ve un nombre que nadie declaró, y no se confunde con los que sí', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'michi-nombres-')), 'a.js');
  fs.writeFileSync(file, `function a({ b, c: [d] }, ...e) { var f = 1; if (b) { g = d; var g; } return { h: f, b, e, ...Q.note }; }
for (const i of [1]) a(i); try { a(); } catch (err) { a(err); } class K { m() { return K; } } typeof nada;`);
  assert.deepEqual(run([file]), { [file]: ['1: Q'] });
  fs.rmSync(path.dirname(file), { recursive: true });
});
