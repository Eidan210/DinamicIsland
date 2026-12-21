'use strict';
// El portapapeles de Electron 44 contesta con promesas y ya no tiene readImage/readBuffer:
// clip-io lo lee igual con la API vieja (síncrona) y con la nueva (async).
const test = require('node:test');
const assert = require('node:assert');
const clipIo = require('../main/clip-io');

const blob = (bytes) => ({ arrayBuffer: async () => Uint8Array.from(bytes).buffer });

test('clip-io: lee el texto con la API nueva (promesa) y con la vieja', async () => {
  assert.equal(await clipIo.readText({ readText: async () => 'hola' }), 'hola');
  assert.equal(await clipIo.readText({ readText: () => 'viejo' }), 'viejo');
  assert.equal(await clipIo.readText({ readText: () => Promise.reject(new Error('x')) }), '');
  assert.equal(await clipIo.readText(null), '');
});

test('clip-io: los formatos de privacidad de Windows con has() y read()', async () => {
  const fmt = (n) => `electron application/osclipboard;format="${n}"`;
  const cb = {
    has: async (t) => t === fmt('ExcludeClipboardContentFromMonitorProcessing'),
    read: async () => [{ types: [fmt('CanIncludeInClipboardHistory')], getType: async () => blob([0, 0, 0, 0]) }],
  };
  assert.equal(await clipIo.hasFormat('ExcludeClipboardContentFromMonitorProcessing', cb), true);
  assert.equal(await clipIo.hasFormat('Clipboard Viewer Ignore', cb), false);
  const flag = await clipIo.readFormat('CanIncludeInClipboardHistory', cb);
  assert.equal(flag.length, 4);
  assert.equal(flag.readUInt32LE(0), 0);
  assert.equal((await clipIo.readFormat('Otro', cb)).length, 0);
});

test('clip-io: la imagen copiada sale de read() con la API nueva', async () => {
  const made = [];
  const native = { createFromBuffer: (buf) => { made.push(buf); return { isEmpty: () => buf.length === 0 }; } };
  const cb = { read: async () => [{ types: ['text/plain'], getType: async () => 'x' }, { types: ['image/png'], getType: async () => blob([1, 2, 3]) }] };
  const img = await clipIo.readImage(cb, native);
  assert.ok(img);
  assert.deepEqual([...made[0]], [1, 2, 3]);
  assert.equal(await clipIo.readImage({ read: async () => [] }, native), null);
});

test('las lecturas del portapapeles esperan la promesa (selección de IA rápida, Hey Michi, Traducir, Escribir)', () => {
  const fs = require('node:fs');
  const read = (f) => fs.readFileSync(require('node:path').join(__dirname, '..', f), 'utf8');
  assert.match(read('main/ai-quick.js'), /await clipIo\.readText\(\)/);
  assert.match(read('main/hey-michi.js'), /await d\(\)\.readClipboard\(\)/);
  assert.match(read('main/plus/translate-sel.js'), /\(await d\(\)\.readClipboard\(\)\)/);
});
