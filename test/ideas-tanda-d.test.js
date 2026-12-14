// =============================================================================
//  test/ideas-tanda-d.test.js — Bandeja: comprimir imágenes y hacer un ZIP
// -----------------------------------------------------------------------------
//  «Convertir» ahora deja elegir calidad y tamaño máximo, y «ZIP» junta los
//  archivos elegidos en un .zip que abre el Explorador de Windows.
// =============================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));
const zipCore = require('../main/zip-core');

function loadOptions() {
  const source = read('renderer/modules/compression-options.js').replace(/^export /gm, '');
  const context = {};
  vm.runInNewContext(`${source}\nthis.api = { QUALITY, MAX_SIDES, LOSSY, compressionOptions, scaledSize };`, context);
  return context.api;
}

/** Lee un .zip con lo mínimo: directorio central → datos de cada archivo. */
function readZip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'tiene fin de directorio central');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(at), 0x02014b50);
    const flags = buffer.readUInt16LE(at + 8);
    const method = buffer.readUInt16LE(at + 10);
    const crc = buffer.readUInt32LE(at + 16);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const offset = buffer.readUInt32LE(at + 42);
    const name = buffer.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const localName = buffer.readUInt16LE(offset + 26);
    const body = buffer.subarray(offset + 30 + localName, offset + 30 + localName + size);
    const data = method === 8 ? zlib.inflateRawSync(body) : Buffer.from(body);
    files.push({ name, method, flags, crc, data });
    at += 46 + nameLength;
  }
  return files;
}

test('crc32 da el valor estándar', () => {
  assert.equal(zipCore.crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(zipCore.crc32(Buffer.alloc(0)), 0);
});

test('ZIP: nombres en UTF-8, sin repetir, comprime lo que se puede y guarda tal cual lo que no', () => {
  const text = Buffer.from('Michi '.repeat(500));
  const random = require('node:crypto').randomBytes(256);
  const zip = zipCore.buildZip([
    { name: 'canción.txt', data: text, mtime: new Date(2026, 11, 14, 10, 30, 20) },
    { name: 'canción.txt', data: Buffer.from('otra') },
    { name: '../fuera\\raro?.bin', data: random },
  ]);
  const files = readZip(zip);
  assert.deepEqual(files.map((file) => file.name), ['canción.txt', 'canción (2).txt', '__fuera_raro_.bin']);
  assert.equal(files[0].method, 8, 'texto repetido se comprime');
  assert.equal(files[2].method, 0, 'datos al azar se guardan sin comprimir');
  assert.ok(files.every((file) => file.flags & 0x0800), 'marca de nombres UTF-8');
  assert.ok(files[0].data.equals(text));
  assert.ok(files[2].data.equals(random));
  assert.equal(files[0].crc, zipCore.crc32(text));
  assert.ok(zip.length < text.length, 'el zip ocupa menos que el texto');
});

test('ZIP: lo abre una herramienta estándar (Python zipfile) si está instalada', (t) => {
  const python = spawnSync('python3', ['--version']);
  if (python.status !== 0) return t.skip('sin python3');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-zip-'));
  try {
    const file = path.join(dir, 'prueba.zip');
    fs.writeFileSync(file, zipCore.buildZip([
      { name: 'a.txt', data: Buffer.from('hola '.repeat(100)) },
      { name: 'ñandú.json', data: Buffer.from('{"ok":true}') },
    ]));
    const check = spawnSync('python3', ['-I', '-c', [
      'import sys, zipfile',
      'z = zipfile.ZipFile(sys.argv[1])',
      'assert z.testzip() is None',
      'print("|".join(z.namelist()))',
      'print(z.read("a.txt").decode()[:4])',
    ].join('\n'), file], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
    assert.deepEqual(check.stdout.trim().split('\n'), ['a.txt|ñandú.json', 'hola']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('fecha de MS-DOS: desde 1980 y segundos de dos en dos', () => {
  const { time, date } = zipCore.dosDateTime(new Date(2026, 11, 14, 18, 5, 41));
  assert.equal(date, ((2026 - 1980) << 9) | (12 << 5) | 14);
  assert.equal(time, (18 << 11) | (5 << 5) | 20);
  assert.equal(zipCore.dosDateTime(new Date(1970, 0, 1)).date >> 9, 0);
});

test('saveZip: pregunta dónde guardar, no pisa los originales y escribe el .zip', async () => {
  const fileZip = require('../main/file-zip');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-zip-save-'));
  const state = { win: { isDestroyed: () => false, focus() {} }, dialogOpen: false, isExpanded: false };
  let answer;
  const dialogs = [];
  fileZip.configureForTests({ state, showSaveDialog: async (_win, options) => { dialogs.push(options); return answer; } });
  try {
    const a = path.join(dir, 'foto.png');
    const b = path.join(dir, 'notas.txt');
    fs.writeFileSync(a, Buffer.from([1, 2, 3]));
    fs.writeFileSync(b, 'texto');
    const files = [{ path: a, name: 'foto.png' }, { path: b, name: 'notas.txt' }];

    answer = { canceled: true };
    assert.deepEqual(await fileZip.saveZip(files), { ok: false, canceled: true });
    assert.equal(path.basename(dialogs[0].defaultPath), 'Archivos.zip');
    assert.equal(state.dialogOpen, false);

    answer = { canceled: false, filePath: path.join(dir, 'x.rar') };
    assert.equal((await fileZip.saveZip(files)).error, 'extension');

    answer = { canceled: false, filePath: path.join(dir, 'Archivos.zip') };
    const saved = await fileZip.saveZip(files);
    assert.deepEqual(saved, { ok: true, name: 'Archivos.zip', count: 2 });
    const names = readZip(fs.readFileSync(answer.filePath)).map((file) => file.name);
    assert.deepEqual(names, ['foto.png', 'notas.txt']);
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.endsWith('.tmp')), [], 'sin temporales');

    assert.deepEqual(await fileZip.saveZip([]), { ok: false, error: 'missing' });
    state.dialogOpen = true;
    assert.equal((await fileZip.saveZip(files)).error, 'busy');
  } finally {
    fileZip.configureForTests(null);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('compresión de imágenes: calidad y tamaño válidos, nunca agranda', () => {
  const api = loadOptions();
  assert.deepEqual(plain(api.compressionOptions('media', '1920')), { quality: 0.8, maxSide: 1920 });
  assert.deepEqual(plain(api.compressionOptions('pequena', '1280')), { quality: 0.65, maxSide: 1280 });
  assert.deepEqual(plain(api.compressionOptions('rara', '999')), { quality: 0.92, maxSide: 0 });
  assert.deepEqual(plain(api.scaledSize(4000, 3000, 1920)), { width: 1920, height: 1440 });
  assert.deepEqual(plain(api.scaledSize(800, 600, 1920)), { width: 800, height: 600 });
  assert.deepEqual(plain(api.scaledSize(3000, 4000, 0)), { width: 3000, height: 4000 });
  assert.ok(api.LOSSY.has('jpg') && !api.LOSSY.has('png'));
});

test('la bandeja muestra calidad, tamaño y ZIP, y el conversor los usa', () => {
  const html = read('renderer/index.html');
  for (const id of ['file-tools-quality', 'file-tools-size', 'file-tools-zip', 'file-tools-quality-label']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  const tools = read('renderer/modules/file-tools.js');
  assert.match(tools, /compressionOptions\(qualityField\.value, sizeField\.value\)/);
  assert.match(tools, /window\.notch\.tray\.zip\(/);
  assert.match(tools, /'zip-size'/);
  const worker = read('renderer/modules/file-conversion-worker.js');
  assert.match(worker, /quality: options\.quality/);
  assert.match(worker, /drawImage\(bitmap, 0, 0, width, height\)/);
  assert.match(read('preload.js'), /zip: \(ids\) => ipcRenderer\.invoke\('tray:zip'/);
  assert.match(read('main/ipc.js'), /onRendererRequest\('tray:zip'/);
});
