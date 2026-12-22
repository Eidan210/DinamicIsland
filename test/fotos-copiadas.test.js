'use strict';

// Copias una imagen y aparece en el Portapapeles: su miniatura, el respaldo cuando falta el servicio de
// Windows, las fotos copiadas desde una carpeta y volver a copiarla sin que se repita.

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const thumbs = require('../main/thumbs');
const clipIo = require('../main/clip-io');
const history = require('../main/clipboard-history');

const root = path.join(__dirname, '..');

/** Una foto de mentira: sus medidas y el color de todos sus píxeles (BGRA). */
function photo(width, height, pixel = [10, 20, 30, 255]) {
  return {
    pixel,
    isEmpty: () => false,
    getSize: () => ({ width, height }),
    toBitmap: () => Buffer.alloc(width * height * 4, Buffer.from(pixel)),
    toPNG: () => Buffer.from(`png ${width}x${height} ${pixel}`),
    toJPEG: (quality) => Buffer.from(JSON.stringify({ width, height, quality, pixel })),
    resize: (size) => photo(size.width, size.height, pixel),
    crop: (area) => photo(area.width, area.height, [...pixel.slice(0, 3), 255 - (area.y ? 1 : 0)]),
  };
}

const native = {
  createFromBitmap: (pixels, { width, height }) => photo(width, height, [...pixels.subarray(0, 4)]),
  createFromBuffer: (bytes) => (bytes.toString().startsWith('png ') ? photo(...bytes.toString().match(/(\d+)x(\d+)/).slice(1).map(Number), bytes.toString().split(' ')[2].split(',').map(Number)) : { isEmpty: () => true }),
};

const opened = (url) => JSON.parse(Buffer.from(url.replace('data:image/jpeg;base64,', ''), 'base64').toString());

/** Carga un módulo de main con lo que se le dé en vez de Electron (y en vez del reloj). */
function load(file, fakes, globals = {}) {
  const mod = { exports: {} };
  const names = Object.keys(globals);
  const run = vm.runInThisContext(`(function(require,module,exports${names.map((name) => `,${name}`).join('')}){${fs.readFileSync(path.join(root, file), 'utf8')}\n})`, { filename: file });
  const find = (name) => (name in fakes ? fakes[name] : require(name.startsWith('.') ? path.join(root, path.dirname(file), name) : name));
  run(find, mod, mod.exports, ...names.map((name) => globals[name]));
  return mod.exports;
}

describe('miniatura de una foto', () => {
  it('se guarda al doble de lo que mide la tarjeta y nunca más grande que la foto', () => {
    const wide = opened(thumbs.thumbOf(photo(1920, 1080), native));
    assert.deepEqual([wide.width, wide.height], [360, 203]);
    const small = opened(thumbs.thumbOf(photo(100, 50), native));
    assert.deepEqual([small.width, small.height], [100, 50]);
  });

  it('una captura larguísima se corta por abajo: se ve el principio', () => {
    const long = opened(thumbs.thumbOf(photo(1080, 9000), native));
    assert.deepEqual([long.width, long.height], [360, thumbs.MAX_SIDE]);
    assert.equal(long.pixel[3], 255, 'el corte empieza arriba del todo');
  });

  it('lo transparente no sale negro: un logo oscuro va sobre claro y uno claro sobre oscuro', () => {
    const dark = opened(thumbs.thumbOf(photo(40, 40, [0, 0, 0, 128]), native));
    assert.ok(dark.pixel.slice(0, 3).every((c) => c > 100), `quedó en ${dark.pixel}`);
    const light = opened(thumbs.thumbOf(photo(40, 40, [128, 128, 128, 128]), native));
    const back = light.pixel[0] - 128;
    assert.ok(back > 0 && back < 40, `el fondo quedó en ${back}`);
    assert.equal(dark.pixel[3], 255);
    assert.equal(thumbs.flatten(Buffer.from([1, 2, 3, 255])), false, 'una foto normal no se toca');
  });

  it('se reconoce una foto por su nombre', () => {
    for (const name of ['a.png', 'B.JPG', 'c.jfif', 'd.webp', 'e.heic']) assert.equal(thumbs.isImageFile(name), true, name);
    for (const name of ['a.pdf', 'png', 'foto.png.exe', '']) assert.equal(thumbs.isImageFile(name), false, name);
  });

  describe('desde el disco', () => {
    let dir;
    beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-fotos-')); });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
    const put = (name, text) => { const file = path.join(dir, name); fs.writeFileSync(file, text); return file; };

    it('primero la del Explorador; si no hay, se abre la foto; de lo demás, nada', async () => {
      const file = put('a.png', 'png 30x20 1,2,3,255');
      const explorer = photo(360, 200);
      assert.equal(await thumbs.openPicture(file, { ...native, createThumbnailFromPath: async () => explorer }), explorer);
      const none = { ...native, createThumbnailFromPath: async () => { throw new Error('sin miniatura'); } };
      assert.deepEqual((await thumbs.openPicture(file, none)).getSize(), { width: 30, height: 20 });
      assert.equal(await thumbs.openPicture(put('b.docx', 'png 30x20 1,2,3,255'), none), null);
      assert.equal(await thumbs.openPicture(path.join(dir, 'no-esta.png'), none), null);
    });

    it('una foto enorme no se abre entera', async () => {
      const file = put('grande.png', '');
      fs.truncateSync(file, 41 * 1024 * 1024);
      assert.equal(await thumbs.openFull(file, { createFromBuffer: () => assert.fail('no se debía leer') }), null);
    });
  });
});

describe('clip-io con imágenes', () => {
  const blob = (text) => ({ arrayBuffer: async () => Uint8Array.from(Buffer.from(text)).buffer });

  it('saber si hay una imagen no la lee', async () => {
    const read = () => assert.fail('no hacía falta leerla');
    assert.equal(await clipIo.hasImage({ has: async (type) => type === 'image/png', read }), true);
    assert.equal(await clipIo.hasImage({ has: async () => false, read }), false);
    assert.equal(await clipIo.hasImage({ availableFormats: () => ['text/plain', 'image/png'] }), true, 'Electron de antes');
    assert.equal(await clipIo.hasImage({ availableFormats: () => ['text/plain'] }), false);
    assert.equal(await clipIo.hasImage(null), false);
  });

  it('con varias versiones de la misma imagen se queda con el PNG y sus bytes', async () => {
    const parts = { 'image/svg+xml': blob('<svg/>'), 'image/png': blob('png 4x3 1,2,3,255') };
    const got = await clipIo.readPicture({ read: async () => [{ types: Object.keys(parts), getType: async (type) => parts[type] }] }, native);
    assert.deepEqual(got.image.getSize(), { width: 4, height: 3 });
    assert.equal(got.png.toString(), 'png 4x3 1,2,3,255');
    const jpeg = await clipIo.readPicture({ read: async () => [{ types: ['image/jpeg'], getType: async () => parts['image/png'] }] }, native);
    assert.equal(jpeg.png, null, 'solo son «sus bytes» si es un PNG');
  });

  it('escribir una imagen dice la verdad, y lo copiado se puede reponer igual', async () => {
    const written = [];
    let copied = [{ 'image/png': blob('png 9x9 1,1,1,255') }];
    const clipboard = {
      readText: async () => '',
      writeText: async (text) => { written.push(text); },
      has: async () => true,
      read: async () => copied.map((item) => ({ types: Object.keys(item), getType: async (type) => item[type] })),
      write: async (items) => { written.push(Buffer.from(await items[0].data['image/png'].arrayBuffer()).toString()); },
    };
    class ClipboardItem { constructor(data) { this.data = data; } }
    const io = load('main/clip-io.js', { electron: { clipboard, nativeImage: native, ClipboardItem } });
    const saved = await io.snapshot();
    assert.equal(saved.text, '');
    assert.equal(await io.restore(saved), true);
    assert.deepEqual(written, ['png 9x9 1,1,1,255'], 'la imagen vuelve con sus mismos bytes');
    clipboard.readText = async () => 'hola';
    await io.restore(await io.snapshot());
    assert.equal(written.at(-1), 'hola');
    clipboard.write = async () => { throw new Error('ocupado'); };
    assert.equal(await io.writeImage(photo(2, 2)), false);
    assert.equal(await io.writeImage(null), false);
  });
});

/** main/clipboard.js con un reloj y un portapapeles de mentira. */
function clipboardApp({ helper = 'missing', platform = 'linux', openPicture, openFull } = {}) {
  const app = { now: 1_000_000, reads: 0, copied: null, text: '', formats: [], written: [], shown: [], sent: 0, state: { settings: {}, isExpanded: false } };
  const handlers = {};
  let interval = null;
  let status = null;
  const electron = {
    clipboard: {
      readText: async () => app.text,
      writeText: async (text) => { app.text = text; app.copied = null; },
      has: async (type) => (type === 'image/png' ? Boolean(app.copied) : app.formats.some((name) => type.includes(name))),
      read: async () => { app.reads++; return app.copied ? [{ types: ['image/png'], getType: async () => ({ arrayBuffer: async () => Uint8Array.from(app.copied.toPNG()).buffer }) }] : []; },
      write: async (items) => { app.written.push(Buffer.from(await items[0].data['image/png'].arrayBuffer()).toString()); },
    },
    shell: { showItemInFolder: (file) => app.shown.push(file) },
    nativeImage: native,
    ClipboardItem: class { constructor(data) { this.data = data; } },
  };
  const io = load('main/clip-io.js', { electron });
  const mod = load('main/clipboard.js', {
    electron,
    './state': { state: app.state },
    './bridge': { sendToRenderer: () => { app.sent++; } },
    './helper': { getHelperStatus: () => helper, onHelperMessage: (type, fn) => { handlers[type] = fn; }, onHelperStatus: (fn) => { status = fn; }, sendToHelper() {} },
    './clip-io': io,
    './thumbs': { ...thumbs, thumbOf: (image) => thumbs.thumbOf(image, native), openPicture: openPicture || (async () => null), openFull: openFull || (async () => null) },
  }, {
    Date: { now: () => app.now },
    process: { platform },
    setInterval: (fn) => { interval = fn; return { unref() {} }; },
    clearInterval: () => { interval = null; },
    setTimeout: () => ({ unref() {} }),
    clearTimeout: () => {},
  });
  return Object.assign(app, {
    mod,
    items: () => mod.getClipboardState().items,
    start: async () => { status(); await app.tick(0); },
    /** Pasa el tiempo con el respaldo mirando cada 900 ms. */
    tick: async (times = 1) => { for (let i = 0; i < Math.max(1, times); i++) { if (times) app.now += 900; await interval?.(); await new Promise(setImmediate); } },
    running: () => Boolean(interval),
    helper: (message) => handlers['clipboard-media']({ type: 'clipboard-media', ...message }),
    settle: async () => { for (let i = 0; i < 8; i++) await new Promise(setImmediate); },
  });
}

describe('sin el servicio de Windows', () => {
  it('lo que ya estaba copiado no entra; la imagen que copias después, sí', async () => {
    const app = clipboardApp();
    app.copied = photo(200, 100);
    await app.start();
    assert.equal(app.running(), true);
    assert.equal(app.items().length, 0);
    app.copied = photo(1920, 1080, [9, 9, 9, 255]);
    await app.tick(3);
    assert.deepEqual(app.items().map((item) => [item.kind, item.width, item.height]), [['image', 1920, 1080]]);
    assert.match(app.items()[0].thumb, /^data:image\/jpeg;base64,/);
    app.text = 'un texto';
    app.copied = null;
    await app.tick();
    app.text = '';
    app.copied = photo(300, 300, [1, 2, 3, 255]);
    await app.tick();
    assert.deepEqual(app.items().map((item) => item.kind), ['image', 'text', 'image'], 'recién aparecida se lee en la primera vuelta');
  });

  it('varias seguidas entran todas, sin tener que copiar un texto en medio', async () => {
    const app = clipboardApp();
    await app.start();
    for (let i = 1; i <= 4; i++) {
      app.copied = photo(100 + i, 100, [i, i, i, 255]);
      await app.tick(3);
    }
    assert.deepEqual(app.items().map((item) => item.width), [104, 103, 102, 101]);
  });

  it('una captura que se queda copiada toda la tarde casi no se vuelve a leer', async () => {
    const app = clipboardApp();
    await app.start();
    app.copied = photo(1920, 1080);
    await app.tick(Math.round(3600_000 / 900));
    assert.equal(app.items().length, 1);
    assert.ok(app.reads < 85, `la leyó ${app.reads} veces en una hora`);
    // y al abrir el panel se mira en ese momento, para que lo último ya esté ahí
    app.copied = photo(640, 480, [7, 7, 7, 255]);
    app.state.isExpanded = true;
    await app.tick();
    assert.equal(app.items()[0].width, 640);
  });

  it('lo que un programa marca como privado no se guarda', async () => {
    const app = clipboardApp({ platform: 'win32' });
    await app.start();
    app.copied = photo(50, 50);
    app.formats = ['ExcludeClipboardContentFromMonitorProcessing'];
    await app.tick(3);
    assert.equal(app.items().length, 0);
  });

  it('en pausa deja de mirar', async () => {
    const app = clipboardApp();
    await app.start();
    app.mod.setClipboardPaused(true);
    app.copied = photo(50, 50);
    await app.tick(3);
    assert.equal(app.items().length, 0);
  });
});

describe('volver a copiar', () => {
  it('la imagen que Michi copia no se repite aunque Windows la devuelva como otro archivo', async () => {
    const app = clipboardApp({ helper: 'ok' });
    app.copied = photo(800, 600, [5, 5, 5, 255]);
    app.helper({ kind: 'image', source: 'Recortes' });
    await app.settle();
    app.copied = photo(300, 300);
    app.helper({ kind: 'image', source: 'Paint' });
    await app.settle();
    const shot = app.items()[1];
    assert.equal(shot.kind, 'screenshot');
    assert.equal(app.mod.copyClip(shot.id), true);
    await app.settle();
    assert.equal(app.written.length, 1);
    app.copied = photo(800, 600, [5, 5, 6, 255]); // la misma, con un píxel redondeado distinto
    app.helper({ kind: 'image', source: 'Michi' });
    await app.settle();
    assert.equal(app.items().length, 2);
    assert.equal(app.items()[0].id, shot.id, 'sube arriba');
    app.now += 10_000;
    app.copied = photo(800, 600, [99, 5, 6, 255]);
    app.helper({ kind: 'image', source: 'Recortes' });
    await app.settle();
    assert.equal(app.items().length, 3, 'una captura nueva del mismo tamaño, más tarde, sí entra');
  });
});

describe('fotos copiadas desde una carpeta', () => {
  const file = 'C:\\Users\\Ana\\Pictures\\gato.png';

  it('entran como imagen, con su miniatura, y al pulsarlas se copia la foto', async () => {
    const app = clipboardApp({ helper: 'ok', openPicture: async () => photo(400, 300), openFull: async () => photo(4000, 3000) });
    app.helper({ kind: 'files', files: [file], source: 'Explorador de Windows' });
    assert.equal(app.items()[0].thumb, '', 'la tarjeta no espera a la foto');
    await app.settle();
    const [item] = app.items();
    assert.deepEqual([item.kind, item.picture, item.copies, item.preview], ['files', true, true, 'gato.png']);
    assert.match(item.thumb, /^data:image\/jpeg/);
    assert.ok(!JSON.stringify(app.items()).includes('Users'), 'la ruta no va a la página');
    app.mod.copyClip(item.id);
    await app.settle();
    assert.equal(app.written.length, 1);
    assert.match(app.written[0], /4000x3000/, 'entera, no la miniatura');
    assert.deepEqual(app.shown, []);
    app.mod.showClipInFolder(item.id);
    assert.deepEqual(app.shown, [file]);
  });

  it('si ya no se puede abrir, se enseña su carpeta; varias fotos u otros archivos, también', async () => {
    const app = clipboardApp({ helper: 'ok' });
    app.helper({ kind: 'files', files: [file] });
    app.mod.copyClip(app.items()[0].id);
    await app.settle();
    assert.deepEqual(app.shown, [file]);
    app.helper({ kind: 'files', files: [file, 'C:\\fotos\\b.jpg'] });
    assert.deepEqual([app.items()[0].picture, app.items()[0].copies], [true, false]);
    app.helper({ kind: 'files', files: ['C:\\docs\\a.pdf'] });
    assert.deepEqual([app.items()[0].picture, app.items()[0].copies], [false, false]);
  });

  it('las de una carpeta de red no se abren solas', async () => {
    const asked = [];
    const app = clipboardApp({ helper: 'ok', openPicture: async (one) => { asked.push(one); return null; } });
    app.helper({ kind: 'files', files: ['\\\\servidor\\fotos\\a.png'] });
    await app.settle();
    assert.equal(app.items().length, 1);
    assert.deepEqual(asked, []);
  });
});

describe('la imagen que tenías copiada no se pierde', () => {
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

  it('al traducir una selección y al pegar la traducción', async () => {
    const tsel = require('../main/plus/translate-sel');
    let clipboard = { image: 'la captura' };
    const deps = {
      premium: () => true, settings: () => ({ translateTarget: 'es' }), wait: async () => {}, send() {}, addNotice() {}, expand() {}, collapse() {}, cancel() {},
      readClipboard: async () => clipboard.text || '',
      writeClipboard: async (text) => { clipboard = { text }; },
      readPicture: async () => clipboard.image || null,
      writePicture: async (image) => { clipboard = { image }; },
      copySelection: () => { clipboard = { text: 'Where is the station?' }; },
      paste: () => { pasted = clipboard.text; },
      translate: async () => ({ ok: true, text: '¿Dónde está la estación?' }),
    };
    let pasted = '';
    tsel.configureForTests(deps);
    try {
      assert.equal((await tsel.run()).phase, 'done');
      assert.deepEqual(clipboard, { image: 'la captura' });
      assert.equal((await tsel.replace()).ok, true);
      assert.equal(pasted, '¿Dónde está la estación?');
      assert.deepEqual(clipboard, { image: 'la captura' });
    } finally { tsel.configureForTests(null); }
  });

  it('con doble Ctrl derecho, haya o no algo seleccionado', async () => {
    const source = read('main/ai-quick.js');
    const start = source.indexOf('function handleRightCtrlDoubleTap()');
    const body = source.slice(start, source.indexOf('\n}\n', start) + 2);
    const before = { image: 'la captura' };
    for (const [selected, text, writes] of [[{ text: 'hola' }, 'hola', 1], [{ files: ['a.pdf'] }, '', 1], [null, '', 0]]) {
      let clipboard = before;
      let restored = 0;
      const io = {
        snapshot: async () => ({ text: clipboard.text || '', image: clipboard.image || null }),
        readText: async () => clipboard.text || '',
        hasImage: async () => Boolean(clipboard.image),
        restore: async (saved) => { restored++; clipboard = saved.image ? { image: saved.image } : { text: saved.text }; },
      };
      const opened = await new Promise((resolve) => {
        const tap = new Function('require', 'sendToHelper', 'openAiQuick', 'setTimeout', `${body}\nreturn handleRightCtrlDoubleTap;`)(
          () => io, () => { if (selected) clipboard = selected; }, resolve, (fn) => setImmediate(fn));
        tap();
      });
      assert.equal(opened.quoted, text);
      assert.deepEqual(clipboard, before);
      assert.equal(restored, writes, 'si no cambió nada, no se toca');
    }
  });

  it('la página filtra como imagen las fotos copiadas desde una carpeta', () => {
    const list = history.createHistory();
    list.addMedia({ kind: 'files', key: 'a', files: ['C:\\a.png'], picture: true });
    list.addMedia({ kind: 'files', key: 'b', files: ['C:\\a.pdf'] });
    assert.deepEqual(list.list().map((item) => item.picture), [false, true]);
    assert.match(read('renderer/modules/clipboard.js'), /if \(filter === 'image' && item\.picture === true\) return true;/);
  });
});
