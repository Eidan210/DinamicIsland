// =============================================================================
//  test/ideas-tanda-e.test.js — Reproductor flotante con letra
// -----------------------------------------------------------------------------
//  Una ventanita siempre encima que puedes arrastrar, con la canción, los
//  botones y la letra sincronizada. Recuerda dónde la dejaste.
// =============================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const core = require('../main/floating-player-core');

const ART = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const MUSIC = {
  status: 'playing', title: 'Canción\u0000 rara', artist: 'Artista', appName: 'Spotify', art: ART,
  position: 10, duration: 200, rate: 1, timestamp: 1000, canPlayPause: true, canNext: true, canPrevious: false,
};

test('vista: texto limpio, carátula solo como imagen y botones según la app', () => {
  const view = core.playerView(MUSIC, { status: 'synced', lines: [{ time: 1, text: 'Hola' }, { time: 'x' }, { time: 5, text: '<b>dos</b>' }] }, true);
  assert.equal(view.title, 'Canción  rara');
  assert.equal(view.art, ART);
  assert.equal(view.canToggle, true);
  assert.equal(view.canPrevious, false);
  assert.deepEqual(view.lyrics.lines.map((line) => line.text), ['Hola', '<b>dos</b>'], 'el texto se pinta con textContent');
  assert.equal(core.playerView({ ...MUSIC, art: 'javascript:alert(1)' }, null, true).art, null);
  assert.equal(core.playerView({ ...MUSIC, art: 'data:image/svg+xml;base64,AAAA' }, null, true).art, null);
  const empty = core.playerView({ status: 'none' }, { status: 'synced', lines: [{ time: 1, text: 'x' }] }, true);
  assert.equal(empty.hasTrack, false);
  assert.equal(empty.lyrics.status, 'idle');
  assert.deepEqual(empty.lyrics.lines, []);
  const plain = core.playerView(MUSIC, { status: 'plain', plain: 'línea 1\nlínea 2' }, false);
  assert.equal(plain.lyrics.plain, 'línea 1\nlínea 2');
  assert.equal(plain.showLyrics, false);
});

test('la línea que suena y la posición en vivo', () => {
  const lines = [{ time: 2 }, { time: 5 }, { time: 9 }];
  assert.equal(core.currentLineIndex(lines, 1), -1);
  assert.equal(core.currentLineIndex(lines, 5), 1);
  assert.equal(core.currentLineIndex(lines, 100), 2);
  assert.equal(core.currentLineIndex([], 3), -1);
  const view = core.playerView(MUSIC, null, true);
  assert.equal(core.livePosition(view, 3000), 12);
  assert.equal(core.livePosition({ ...view, playing: false }, 3000), 10);
  assert.equal(core.livePosition({ ...view, position: 199 }, 9000), 200, 'no pasa del final');
});

test('dónde se abre: donde la dejaste si cabe; si no, en la esquina de la pantalla de la isla', () => {
  const areas = [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 1920, y: 0, width: 1280, height: 984 }];
  const size = core.sizeFor(true);
  assert.deepEqual(core.placeWindow({ x: 2000, y: 100 }, areas, areas[0], size), { x: 2000, y: 100, ...size });
  assert.deepEqual(core.placeWindow({ x: 5000, y: 100 }, areas, areas[0], size), { x: 1920 - 360 - 16, y: 1040 - 312 - 16, ...size });
  assert.deepEqual(core.placeWindow({ x: 1900, y: 900 }, areas, areas[0], size), { x: 1920 - 360, y: 1040 - 312, ...size }, 'se mete dentro al crecer');
  assert.deepEqual(core.placeWindow(null, areas, areas[1], core.sizeFor(false)), { x: 1920 + 1280 - 360 - 16, y: 984 - 152 - 16, ...core.sizeFor(false) });
  assert.deepEqual(core.cleanSavedPosition({ x: 10.4, y: -3 }), { x: 10, y: -3 });
  assert.equal(core.cleanSavedPosition({ x: 'a', y: 1 }), null);
  assert.equal(core.cleanSavedPosition(null), null);
});

function fakeElectron() {
  const ipcMain = new EventEmitter();
  const windows = [];
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height };
      this.destroyed = false;
      this.sent = [];
      const self = this;
      this.webContents = Object.assign(new EventEmitter(), {
        send: (channel, data) => self.sent.push([channel, data]),
        setWindowOpenHandler() {},
      });
      this.webContents.mainFrame = { url: pathToFileURL(path.join(root, 'renderer', 'floating-player.html')).href };
      windows.push(this);
    }
    setAlwaysOnTop(on, level) { this.top = [on, level]; }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; this.emit('closed'); }
    loadFile(file) { this.loaded = file; return Promise.resolve(); }
    showInactive() {}
    getSize() { return [this.bounds.width, this.bounds.height]; }
    getPosition() { return [this.bounds.x, this.bounds.y]; }
    setBounds(bounds) { this.bounds = { ...bounds }; }
  }
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  return { ipcMain, windows, BrowserWindow, screen: { getAllDisplays: () => [{ workArea: area }] }, area };
}

test('la ventana: preload propio, aislada, siempre encima, y solo obedece a su página', async () => {
  const player = require('../main/floating-player');
  const electron = fakeElectron();
  const settings = { floatingPlayer: false, floatingPlayerLyrics: true, floatingPlayerPos: null };
  const saved = [];
  const commands = [];
  player.configureForTests({
    electron: () => electron,
    settings: () => settings,
    setSetting: (key, value) => { settings[key] = value; saved.push([key, value]); return true; },
    music: () => MUSIC,
    lyrics: () => ({ status: 'synced', lines: [{ time: 1, text: 'Hola' }] }),
    command: (name) => commands.push(name),
    fallbackArea: () => electron.area,
  });
  try {
    assert.deepEqual(player.setOpen(true), { ok: true, open: true });
    const [win] = electron.windows;
    assert.equal(win.options.webPreferences.sandbox, true);
    assert.equal(win.options.webPreferences.contextIsolation, true);
    assert.equal(win.options.webPreferences.nodeIntegration, false);
    assert.equal(path.basename(win.options.webPreferences.preload), 'floating-player-preload.js');
    assert.equal(win.options.frame, false);
    assert.equal(win.options.skipTaskbar, true);
    assert.deepEqual(win.top, [true, 'floating']);
    assert.equal(path.basename(win.loaded), 'floating-player.html');
    assert.deepEqual(saved[0], ['floatingPlayer', true]);

    const good = { sender: win.webContents, senderFrame: win.webContents.mainFrame };
    const strangerContents = { mainFrame: { url: 'https://example.com/' } };
    electron.ipcMain.emit('player:command', { sender: strangerContents, senderFrame: strangerContents.mainFrame }, 'next');
    electron.ipcMain.emit('player:command', good, 'borrar-todo');
    assert.deepEqual(commands, [], 'ni otra ventana ni órdenes fuera de la lista');
    electron.ipcMain.emit('player:command', good, 'next');
    electron.ipcMain.emit('player:command', good, 'toggle');
    assert.deepEqual(commands, ['next', 'toggle']);

    electron.ipcMain.emit('player:ready', good);
    const [channel, view] = win.sent.at(-1);
    assert.equal(channel, 'player:state');
    assert.equal(view.title, 'Canción  rara');

    electron.ipcMain.emit('player:command', good, 'lyrics');
    assert.equal(settings.floatingPlayerLyrics, false);
    assert.equal(win.bounds.height, 152, 'sin letra se hace más baja');

    player.onBroadcast('media:state');
    assert.equal(win.sent.at(-1)[1].showLyrics, false);

    electron.ipcMain.emit('player:command', good, 'close');
    assert.equal(win.destroyed, true);
    assert.equal(settings.floatingPlayer, false);
    assert.equal(player.isOpen(), false);
  } finally {
    player.configureForTests(null);
  }
});

test('preload, página y botón: solo órdenes de la lista y nada remoto', () => {
  const preload = read('main/floating-player-preload.js');
  assert.match(preload, /const COMMANDS = \['toggle', 'next', 'previous', 'lyrics', 'close'\]/);
  assert.doesNotMatch(preload, /require\('(?!electron)/);
  const html = read('renderer/floating-player.html');
  assert.match(html, /default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src data:/);
  assert.doesNotMatch(html, /https?:\/\//);
  const page = read('renderer/floating-player.js');
  assert.doesNotMatch(page, /innerHTML/);
  assert.match(read('renderer/index.html'), /id="media-float"/);
  assert.match(read('preload.js'), /setFloating: \(open\) => ipcRenderer\.invoke\('player:set-open'/);
  assert.match(read('main/ipc.js'), /onRendererRequest\('player:set-open'/);
  assert.match(read('main/bridge.js'), /require\('\.\/floating-player'\)\.onBroadcast\(channel\)/);
  assert.match(read('main.js'), /require\('\.\/main\/floating-player'\)\.sync\(\)/);
});

test('ajustes: apagado por defecto, letra encendida y posición revisada', () => {
  const config = require('../main/config');
  assert.equal(config.DEFAULT_SETTINGS.floatingPlayer, false);
  assert.equal(config.DEFAULT_SETTINGS.floatingPlayerLyrics, true);
  const clean = config.validateSettings({ floatingPlayer: 'sí', floatingPlayerLyrics: 0, floatingPlayerPos: { x: 'mal' } });
  assert.equal(clean.floatingPlayer, false);
  assert.equal(clean.floatingPlayerLyrics, true);
  assert.equal(clean.floatingPlayerPos, null);
  assert.deepEqual(config.validateSettings({ floatingPlayer: true, floatingPlayerPos: { x: 5, y: 6 } }).floatingPlayerPos, { x: 5, y: 6 });
});
