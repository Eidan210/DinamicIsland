// =============================================================================
//  test/ideas-tanda-c.test.js — Portapapeles con imágenes, capturas y archivos
// -----------------------------------------------------------------------------
//  El helper avisa de una imagen o de archivos copiados; main lee la imagen,
//  guarda una miniatura y la página filtra por Colores, Imágenes, Capturas y
//  Archivos. Las rutas y la imagen entera no salen de main.
// =============================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));
const history = require('../main/clipboard-history');

test('historial: imágenes y archivos sin repetir, con miniatura y sin rutas para la página', () => {
  let now = 0;
  const list = history.createHistory({ now: () => ++now });
  const image = { fake: true };
  const first = list.addMedia({ kind: 'screenshot', key: 'img:1', source: 'Recortes', label: 'Captura 1920×1080', thumb: 'data:image/jpeg;base64,AAA', width: 1920, height: 1080, image });
  assert.equal(first.isNew, true);
  assert.equal(list.addMedia({ kind: 'screenshot', key: 'img:1', image }).isNew, false, 'la misma imagen sube arriba');
  list.addMedia({ kind: 'files', key: 'files:a', label: 'informe.pdf y 1 más', files: ['C:\\Users\\Eidan\\Documents\\informe.pdf', 'C:\\Users\\Eidan\\foto.png'] });
  assert.equal(list.addMedia({ kind: 'files', key: 'files:b', files: [] }), null);
  assert.equal(list.addMedia({ kind: 'image', key: 'img:2' }), null, 'sin imagen no hay elemento');
  assert.equal(list.addMedia({ kind: 'exe', key: 'x', image }), null);
  list.add('#ff8800');
  const items = list.list();
  assert.deepEqual(items.map((item) => item.kind), ['color', 'files', 'screenshot']);
  assert.deepEqual(items[1].names, ['informe.pdf', 'foto.png']);
  assert.equal(items[1].count, 2);
  assert.equal(items[2].thumb, 'data:image/jpeg;base64,AAA');
  assert.ok(!JSON.stringify(items).includes('Users'), 'las rutas no van a la página');
  assert.ok(!('image' in items[2]) && !('files' in items[1]));
});

test('historial: como mucho 8 imágenes sin fijar en memoria', () => {
  const list = history.createHistory();
  const pinned = list.addMedia({ kind: 'image', key: 'img:p', image: {} }).item;
  list.setPinned(pinned.id, true);
  for (let i = 0; i < 12; i++) list.addMedia({ kind: 'image', key: `img:${i}`, image: {} });
  const images = list.list().filter((item) => item.kind === 'image');
  assert.equal(images.filter((item) => !item.pinned).length, history.MAX_IMAGES);
  assert.ok(images.some((item) => item.pinned), 'la fijada se queda');
});

test('capturas: se reconocen por el programa que copió', () => {
  for (const source of ['Recortes', 'Snipping Tool', 'ScreenClippingHost', 'ShareX', 'Greenshot']) assert.equal(history.isScreenshotSource(source), true, source);
  for (const source of ['Google Chrome', 'Paint', '']) assert.equal(history.isScreenshotSource(source), false, source);
  assert.equal(history.baseName('C:\\a\\b\\c.txt'), 'c.txt');
});

function clipboardModule() {
  const handlers = {};
  const sent = [];
  const written = [];
  const shown = [];
  let current = null;
  const fakeImage = (width, height, bytes) => ({
    isEmpty: () => false,
    getSize: () => ({ width, height }),
    toBitmap: () => Buffer.from(bytes),
    resize: () => fakeImage(Math.round(width * 140 / height), 140, bytes),
    toJPEG: () => Buffer.from('jpg'),
  });
  const electron = {
    clipboard: { readImage: () => current, writeImage: (image) => written.push(image), writeText() {} },
    shell: { showItemInFolder: (file) => shown.push(file) },
  };
  const mod = { exports: {} };
  const fake = (name) => {
    if (name === 'electron') return electron;
    if (name === './state') return { state: { settings: {} } };
    if (name === './bridge') return { sendToRenderer: (channel, value) => sent.push([channel, value]) };
    if (name === './helper') return { getHelperStatus: () => 'ok', onHelperMessage: (type, cb) => { handlers[type] = cb; }, onHelperStatus() {}, sendToHelper() {} };
    if (name === './clipboard-history') return history;
    if (name === './link-logos') return { findLogos: () => [] };
    if (name === './clip-io') return require('../main/clip-io');
    if (name === './thumbs') return require('../main/thumbs');
    return require(name);
  };
  vm.runInNewContext(`(function(require,module,exports){${read('main/clipboard.js')}\n})`, { console, Buffer, setTimeout, clearTimeout })(fake, mod, mod.exports);
  return { mod: mod.exports, handlers, sent, written, shown, setImage: (image) => { current = image; }, fakeImage };
}

test('main: una captura copiada entra con miniatura y se vuelve a copiar entera', () => {
  const app = clipboardModule();
  const shot = app.fakeImage(1920, 1080, 'abc');
  app.setImage(shot);
  app.handlers['clipboard-media']({ type: 'clipboard-media', kind: 'image', source: 'Recortes' });
  let items = app.mod.getClipboardState().items;
  assert.equal(items[0].kind, 'screenshot');
  assert.equal(items[0].preview, 'Captura 1920×1080');
  assert.match(items[0].thumb, /^data:image\/jpeg;base64,/);
  app.handlers['clipboard-media']({ type: 'clipboard-media', kind: 'image', source: 'Recortes' });
  assert.equal(app.mod.getClipboardState().items.length, 1, 'la misma no se repite');
  assert.equal(app.mod.copyClip(items[0].id), true);
  assert.equal(app.written[0], shot);
  assert.equal(app.mod.readClip(items[0].id), null, 'no tiene texto que ver');
  assert.deepEqual(plain(app.mod.listClipTexts()), [], 'la búsqueda en tu memoria no ve imágenes');

  app.handlers['clipboard-media']({ type: 'clipboard-media', kind: 'files', files: ['C:\\Users\\Eidan\\a.pdf', 'relativa\\no.txt', 42], source: 'Explorador de Windows' });
  items = app.mod.getClipboardState().items;
  assert.equal(items[0].kind, 'files');
  assert.equal(items[0].preview, 'a.pdf');
  assert.equal(app.mod.copyClip(items[0].id), true);
  assert.deepEqual(app.shown, ['C:\\Users\\Eidan\\a.pdf']);

  app.setImage({ isEmpty: () => true });
  app.handlers['clipboard-media']({ type: 'clipboard-media', kind: 'image', source: 'Paint' });
  app.setImage(app.fakeImage(20000, 20000, 'x'));
  app.handlers['clipboard-media']({ type: 'clipboard-media', kind: 'image', source: 'Paint' });
  assert.equal(app.mod.getClipboardState().items.length, 2, 'vacía o gigante no entra');
});

test('página: filtros Colores, Imágenes (con capturas), Capturas y Archivos', () => {
  const source = read('renderer/modules/clipboard.js');
  const start = source.indexOf('const MEDIA_KINDS');
  const end = source.indexOf('\n}\n', source.indexOf('export function matchesClipFilter')) + 2;
  const context = {};
  vm.runInNewContext(`${source.slice(start, end).replace('export function', 'function')}\nthis.match = matchesClipFilter;`, context);
  const item = (kind, pinned = false) => ({ kind, pinned });
  assert.equal(context.match(item('screenshot'), 'image'), true);
  assert.equal(context.match(item('screenshot'), 'screenshot'), true);
  assert.equal(context.match(item('image'), 'screenshot'), false);
  assert.equal(context.match(item('color'), 'color'), true);
  assert.equal(context.match(item('color'), 'other'), false, 'los colores tienen su filtro');
  assert.equal(context.match(item('path'), 'other'), true);
  assert.equal(context.match(item('files', true), 'pinned'), true);
  const html = read('renderer/index.html');
  for (const filter of ['color', 'image', 'screenshot', 'files']) assert.match(html, new RegExp(`data-clip-filter="${filter}"`));
});

test('helper: avisa de imágenes y archivos y respeta lo privado', () => {
  const cs = read('helpers/WinHelper/ClipboardModule.cs');
  assert.match(cs, /type = "clipboard-media", kind = "image"/);
  assert.match(cs, /type = "clipboard-media", kind = "files"/);
  assert.match(cs, /DragQueryFileW/);
  assert.match(cs, /if \(!allowed\) return;/);
  // Lo privado se descarta antes de mirar nada.
  assert.ok(cs.indexOf('IsClipboardFormatAvailable(_excludeFormat)') < cs.indexOf('if (!OpenClipboard(window))'));
});
