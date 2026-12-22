'use strict';

// Lo que sueltas sobre la isla. Tus archivos se apuntan donde están; lo que llega del navegador o de un
// correo vive en la carpeta temporal y desaparece solo, así que de eso se guarda una copia.

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1]);

/** main/tray.js de verdad, con sus carpetas dentro de `base` y sin Electron. */
function loadTray(base) {
  const app = { trashed: [], sent: [], opened: [] };
  const electron = {
    app: { getPath: (name) => path.join(base, name === 'userData' ? 'datos' : name), getFileIcon: async () => null },
    dialog: {},
    nativeImage: { createThumbnailFromPath: async () => { throw new Error('sin miniatura'); }, createFromBuffer: () => ({ isEmpty: () => true }) },
    shell: { trashItem: async (file) => { app.trashed.push(path.basename(file)); fs.rmSync(file); }, openPath: async (file) => { app.opened.push(file); return ''; } },
  };
  const fakes = {
    electron,
    './state': { ROOT_DIR: root, state: {} },
    './bridge': { sendToRenderer: (channel, value) => app.sent.push([channel, value]) },
    './config': { stripBom: (text) => text.replace(/^\uFEFF/, '') },
    './file-conversion': { conversionFormats: () => [] },
  };
  const mod = { exports: {} };
  const run = vm.runInThisContext(`(function(require,module,exports){${fs.readFileSync(path.join(root, 'main/tray.js'), 'utf8')}\n})`, { filename: 'main/tray.js' });
  run((name) => fakes[name] || require(name.startsWith('.') ? path.join(root, 'main', name) : name), mod, mod.exports);
  return Object.assign(app, { tray: mod.exports, items: async () => (await mod.exports.getTrayState()).items });
}

describe('soltar algo en la isla', () => {
  let base, temp, before, app;
  const put = (where, name, data = PNG) => { const file = path.join(base, where, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); return file; };
  const copies = () => { try { return fs.readdirSync(path.join(base, 'datos', 'bandeja')).sort(); } catch { return []; } };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

  beforeEach(() => {
    before = process.env.TMPDIR;
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'michi-bandeja-')));
    temp = path.join(base, 'temporal');
    fs.mkdirSync(temp);
    process.env.TMPDIR = temp; // la carpeta temporal «del sistema» para os.tmpdir()
    app = loadTray(base);
  });
  afterEach(async () => {
    await settle();
    if (before === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = before;
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('tus archivos se quedan donde están: solo se apunta su sitio', async () => {
    const file = put('downloads', 'gato.png');
    const result = await app.tray.addDropped([{ path: file, name: 'gato.png', bytes: null }, file]);
    assert.deepEqual([result.added, result.duplicate], [1, 1]);
    const [item] = await app.items();
    assert.deepEqual([item.name, item.folder, item.missing], ['gato.png', 'Descargas', false]);
    assert.deepEqual(copies(), []);
    assert.ok(!JSON.stringify(app.sent).includes(base), 'la ruta no va a la página');
  });

  it('una imagen del navegador se guarda con su nombre y sigue ahí cuando Windows borra el temporal', async () => {
    const loose = put('temporal', '6f3a.tmp');
    await app.tray.addDropped([{ path: loose, name: 'playa.png' }]);
    fs.rmSync(loose);
    await app.tray.refreshTray();
    const [item] = await app.items();
    assert.deepEqual([item.name, item.folder, item.missing], ['playa.png', 'Copia de Michi', false]);
    // otra con el mismo nombre no pisa la primera
    await app.tray.addDropped([{ path: put('temporal', '91bc.tmp', JPG), name: 'playa.png' }]);
    assert.deepEqual(copies(), ['playa (2).png', 'playa.png']);
    assert.deepEqual(fs.readFileSync(path.join(base, 'datos', 'bandeja', 'playa.png')), PNG);
  });

  it('sin ruta se guardan fotos y PDF por lo que llevan dentro, y nada que se pueda ejecutar', async () => {
    const result = await app.tray.addDropped([
      { path: '', name: 'instalar.exe', bytes: new Uint8Array(PNG) },
      { path: '', name: 'foto.jpeg', bytes: new Uint8Array(JPG) },
      { path: '', name: 'programa.exe', bytes: new Uint8Array(Buffer.from('MZ no es una foto')) },
      { path: '', name: 'raro.png', bytes: 'texto' },
      { path: '', name: '' },
    ]);
    assert.deepEqual([result.added, result.missing], [2, 3]);
    assert.deepEqual(copies(), ['foto.jpeg', 'instalar.png']);
  });

  it('al quitarla, la copia va a la papelera; un archivo tuyo no se toca', async () => {
    const mine = put('documents', 'tesis.pdf', '%PDF-1.7');
    await app.tray.addDropped([{ path: mine, name: 'tesis.pdf' }, { path: put('temporal', 'a.tmp'), name: 'a.png' }, { path: put('temporal', 'b.tmp'), name: 'b.png' }]);
    const id = (await app.items()).find((item) => item.name === 'a.png').id;
    await app.tray.removeItem(id);
    assert.deepEqual(app.trashed, ['a.png']);
    await app.tray.clearTray();
    assert.deepEqual(app.trashed, ['a.png', 'b.png']);
    assert.ok(fs.existsSync(mine));
    assert.deepEqual(await app.items(), []);
  });

  it('con la bandeja llena no deja copias sueltas', async () => {
    const files = Array.from({ length: app.tray.MAX_ITEMS - 1 }, (_, i) => ({ path: put('documents', `nota ${i}.txt`, 'x'), name: `nota ${i}.txt` }));
    await app.tray.addDropped(files);
    const result = await app.tray.addDropped([1, 2, 3].map((n) => ({ path: put('temporal', `${n}.tmp`), name: `${n}.png` })));
    await settle();
    assert.deepEqual([result.added, result.full], [1, 2]);
    assert.deepEqual(copies(), ['1.png']);
    assert.equal((await app.items()).length, app.tray.MAX_ITEMS);
  });

  it('reconoce la carpeta temporal aunque llegue con otro nombre (el corto de Windows)', async () => {
    const alias = path.join(base, 'TEMPOR~1');
    fs.symlinkSync(temp, alias);
    put('temporal', 'c.tmp');
    await app.tray.addDropped([{ path: path.join(alias, 'c.tmp'), name: 'c.png' }]);
    assert.deepEqual(copies(), ['c.png']);
  });

  it('si no se puede copiar, al menos queda apuntado', async () => {
    fs.mkdirSync(path.join(base, 'datos'));
    fs.writeFileSync(path.join(base, 'datos', 'bandeja'), 'aquí no se puede crear la carpeta');
    const warn = console.warn;
    console.warn = () => {};
    try {
      const result = await app.tray.addDropped([{ path: put('temporal', 'd.png'), name: 'd.png' }]);
      assert.equal(result.added, 1);
    } finally { console.warn = warn; }
  });

  it('nombres que Windows no acepta', () => {
    const { safeName } = app.tray;
    assert.equal(safeName('a<b>:c?.png'), 'a b c.png');
    assert.equal(safeName('..\\..\\Windows\\sistema.dll'), 'sistema.dll');
    assert.equal(safeName('../../etc/clave'), 'clave');
    assert.equal(safeName('CON.png'), 'archivo.png');
    assert.equal(safeName('', PNG), 'imagen.png');
    assert.equal(safeName('6f3a.tmp', JPG), '6f3a.jpg');
    assert.equal(safeName('sonido.tmp', Buffer.from('RIFF1234WAVEfmt ')), 'sonido', 'un audio no es una foto WebP');
    assert.equal(safeName(`${'x'.repeat(300)}.png`).length, 104);
  });
});

describe('preload: lo que se manda al soltar', () => {
  function notch() {
    const calls = [];
    let api;
    vm.runInNewContext(fs.readFileSync(path.join(root, 'preload.js'), 'utf8'), {
      process: { isMainFrame: true }, console, Uint8Array,
      require: () => ({
        ipcRenderer: { on() {}, removeListener() {}, send() {}, invoke: async (channel, value) => { calls.push([channel, value]); return { ok: true }; } },
        contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
        webUtils: { getPathForFile: (file) => { if (file.broken) throw new Error('no es un archivo'); return file.disk || ''; } },
      }),
    });
    return { api, calls };
  }
  const file = (over) => ({ name: 'foto.png', size: 15, arrayBuffer: async () => Uint8Array.from(PNG).buffer, ...over });

  it('la ruta y el nombre; los bytes solo si no hay ruta', async () => {
    const { api, calls } = notch();
    await api.tray.addFiles([
      file({ disk: 'C:\\a\\gato.png', name: 'gato.png', arrayBuffer: () => assert.fail('no hacía falta leerlo') }),
      file(),
      file({ broken: true, size: 0 }),
      file({ size: 65 * 1024 * 1024, arrayBuffer: () => assert.fail('demasiado grande') }),
      file({ arrayBuffer: async () => { throw new Error('ya no está'); } }),
    ]);
    const [[channel, sent]] = calls;
    assert.equal(channel, 'tray:add');
    assert.deepEqual(Array.from(sent, (one) => [one.path, one.name, one.bytes?.length ?? null]), [['C:\\a\\gato.png', 'gato.png', null], ['', 'foto.png', PNG.length]]);
  });
});
