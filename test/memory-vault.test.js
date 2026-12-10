'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createMemoryVault } = require('../main/memory-vault');

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'notch-memory-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return createMemoryVault(directory);
}

test('Memoria guarda y busca archivos Markdown y detecta enlaces sin interpretar código', async t => {
  const vault = await fixture(t);
  const { note } = await vault.create('Plan de José');
  const text = '## Reunión de lanzamiento\n\n[[Proyecto#Objetivos|Qué revisaremos]]\n\n`[[Ejemplo]]`';
  const saved = await vault.save(note.id, text, note.revision);
  assert.equal(saved.ok, true);
  assert.deepEqual(saved.note.links, ['Proyecto']);
  assert.equal(await fs.readFile(path.join(vault.directory, 'Plan de José.md'), 'utf8'), text);
  const reopened = createMemoryVault(vault.directory);
  assert.equal((await reopened.read(note.id)).text, text);
  assert.deepEqual((await reopened.list('jose reunion')).notes.map(entry => entry.title), ['Plan de José']);
  assert.equal((await reopened.create('Plan de José')).error, 'exists');
  assert.equal((await reopened.create('../fuera')).error, 'title');
  assert.equal(await reopened.read('../fuera.md'), null);
});

test('Memoria conserva cambios externos y archiva sin eliminar el Markdown', async t => {
  const vault = await fixture(t);
  const { note } = await vault.create('Acta');
  const file = path.join(vault.directory, note.id);
  await fs.writeFile(file, 'Edición hecha desde otro editor', 'utf8');
  assert.equal((await vault.save(note.id, 'Borrador anterior', note.revision)).error, 'conflict');
  assert.equal((await vault.archive(note.id, note.revision)).error, 'conflict');
  const fresh = await vault.read(note.id);
  assert.equal((await vault.archive(note.id, fresh.revision)).ok, true);
  assert.deepEqual((await vault.list()).notes, []);
  const trash = path.join(vault.directory, '.papelera');
  const [archived] = await fs.readdir(trash);
  assert.equal(await fs.readFile(path.join(trash, archived), 'utf8'), fresh.text);
});

test('Memoria publica el borrador completo y conserva notas con el mismo título', async t => {
  const vault = await fixture(t);
  const original = '# Decisiones\n\n- Entregar el martes.';
  const candidates = await Promise.all([vault.create('Plan de entrega', original), vault.create('Plan de entrega', 'Otro borrador')]);
  assert.equal(candidates[0].note.text, original);
  assert.deepEqual(candidates[1], { ok: false, error: 'exists' });
  assert.equal((await vault.read('Plan de entrega.md')).text, original);
  assert.deepEqual(await fs.readdir(vault.directory), ['Plan de entrega.md']);
});

test('Memoria recupera extractos relevantes y respeta el alcance de la nota elegida', async t => {
  const vault = await fixture(t);
  const project = (await vault.create('Proyecto Lumbre')).note;
  const other = (await vault.create('Lista de compras')).note;
  await vault.save(project.id, `${'Introducción'.repeat(160)}\n\nLa entrega es el martes y la responsable es Valentina.`, project.revision);
  await vault.save(other.id, 'Comprar avena, manzanas y café.', other.revision);
  const all = await vault.context('¿Quién está a cargo de la entrega de Proyecto Lumbre?', null, true);
  assert.deepEqual(all.map(note => note.id), [project.id]);
  assert.match(all[0].text, /Valentina/);
  const current = await vault.context('¿Quién está a cargo?', other.id);
  assert.deepEqual(current.map(note => note.id), [other.id]);
  assert.doesNotMatch(current[0].text, /Valentina/);
  assert.deepEqual(await vault.context('ferrocarril', null, true), []);
});
