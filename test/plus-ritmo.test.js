'use strict';

// Tanda 2: la isla al ritmo de la música (idea 20).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const core = require('../main/plus/pulse-core');
const pulse = require('../main/plus/pulse');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function fakeDeps(overrides = {}) {
  const log = { helper: [], renderer: [] };
  let handler = null;
  let statusListener = null;
  const settings = { musicPulse: true };
  const deps = {
    settings: () => settings,
    premium: () => true,
    platform: 'win32',
    helperReady: () => true,
    sendToHelper: line => log.helper.push(line),
    onHelperMessage: (type, fn) => { if (type === 'pulse') handler = fn; },
    onHelperStatus: fn => { statusListener = fn; },
    sendToRenderer: (channel, payload) => log.renderer.push({ channel, payload }),
    ...overrides,
  };
  return { deps, log, settings, emit: message => handler?.(message), status: value => statusListener?.(value) };
}

test('cleanFrame deja cuatro bandas entre 0 y 1 y descarta lo que no sirve', () => {
  assert.deepEqual(core.cleanFrame({ bands: [0.5, 2, -1, 'x'], level: 0.42, beat: true }), { bands: [0.5, 1, 0, 0], level: 0.42, beat: true });
  assert.deepEqual(core.cleanFrame({ bands: [0.1], level: NaN, beat: 'yes' }), { bands: [0.1, 0, 0, 0], level: 0, beat: false });
  assert.equal(core.cleanFrame(null), null);
  assert.equal(core.cleanFrame({ level: 1 }), null);
});

test('solo escucha con Premium, en Windows, con el ajuste encendido y la música a la vista', () => {
  const base = { wanted: true, premium: true, enabled: true, platform: 'win32', helperReady: true };
  assert.equal(core.shouldListen(base), true);
  for (const key of ['wanted', 'premium', 'enabled', 'helperReady']) assert.equal(core.shouldListen({ ...base, [key]: false }), false, key);
  assert.equal(core.shouldListen({ ...base, platform: 'linux' }), false);
});

test('setWanted enciende y apaga el helper una sola vez y pasa los cuadros a la isla', () => {
  const fake = fakeDeps();
  pulse.configureForTests(fake.deps);
  assert.equal(pulse.setWanted(true), true);
  assert.equal(pulse.setWanted(true), true);
  assert.deepEqual(fake.log.helper, ['pulse on']);
  fake.emit({ type: 'pulse', bands: [1, 0.5, 0.25, 0], level: 0.8, beat: true });
  assert.deepEqual(fake.log.renderer.at(-1), { channel: 'plus:pulse', payload: { bands: [1, 0.5, 0.25, 0], level: 0.8, beat: true } });
  pulse.setWanted(false);
  assert.deepEqual(fake.log.helper, ['pulse on', 'pulse off']);
  assert.deepEqual(fake.log.renderer.at(-1).payload, { bands: [0, 0, 0, 0], level: 0, beat: false }, 'la isla vuelve al reposo');
  const before = fake.log.renderer.length;
  fake.emit({ type: 'pulse', bands: [1, 1, 1, 1], level: 1, beat: false });
  assert.equal(fake.log.renderer.length, before, 'sin escuchar no se pasa nada');
  pulse.configureForTests(null);
});

test('sin Premium o con el ajuste apagado no se escucha; al apagarlo se para al momento', () => {
  const free = fakeDeps({ premium: () => false });
  pulse.configureForTests(free.deps);
  assert.equal(pulse.setWanted(true), false);
  assert.deepEqual(free.log.helper, []);

  const fake = fakeDeps();
  pulse.configureForTests(fake.deps);
  pulse.setWanted(true);
  fake.settings.musicPulse = false;
  pulse.sync();
  assert.deepEqual(fake.log.helper, ['pulse on', 'pulse off']);
  pulse.configureForTests(null);
});

test('si el helper se reinicia vuelve a pedir la escucha; un error la deja apagada', () => {
  let ready = true;
  const fake = fakeDeps({ helperReady: () => ready });
  pulse.configureForTests(fake.deps);
  pulse.setWanted(true);
  ready = false;
  fake.status('starting');
  ready = true;
  fake.status('ok');
  assert.deepEqual(fake.log.helper, ['pulse on', 'pulse on']);
  fake.emit({ type: 'pulse', event: 'error', error: 'capture_failed' });
  assert.equal(pulse._internal.isListening(), false);
  pulse.stopPulse();
  assert.deepEqual(fake.log.helper, ['pulse on', 'pulse on'], 'tras el error no hace falta pedir que pare');
  pulse.configureForTests(null);
});

test('el núcleo de la isla suaviza el nivel, apaga el golpe y caduca los cuadros viejos', async () => {
  const m = await import('../renderer/modules/music-pulse-core.js');
  m.clearPulse();
  assert.equal(m.liveBands(0), null);
  assert.equal(m.setPulseFrame({ bands: [1, 0.5, 0, 0], level: 0.6, beat: true }, 1000), true);
  assert.deepEqual(m.liveBands(1100), [1, 0.5, 0, 0]);
  assert.equal(m.liveLevel(1100), 0.6);
  assert.equal(m.liveBands(1400), null, 'un cuadro de hace más de 280 ms ya no cuenta');
  assert.equal(m.liveLevel(1400), 0);
  m.setPulseFrame({ bands: [0, 0, 0, 0], level: 0, beat: false }, 2000);
  assert.equal(m.liveBands(2000), null, 'en silencio eq.js vuelve a su paseo');

  const up = m.smoothLevel(0, 1, 42);
  const down = m.smoothLevel(1, 0, 42);
  assert.ok(up > 0.5, 'sube deprisa');
  assert.ok(down > 0.75, 'baja despacio');
  assert.ok(m.decayBeat(1, 150) < 0.4);
  assert.equal(m.bandTarget(0, 0.9, 0.25), 0.25);
  assert.equal(m.bandTarget(1, 0.9, 0.25), 0.9);
  assert.deepEqual(m.pulseLook(0, 0), { near: 30, far: 20, size: 9, cover: 1 });
  assert.deepEqual(m.pulseLook(1, 1), { near: 95, far: 90, size: 22, cover: 1.07 });
  m.clearPulse();
});

test('el helper, el puente y la isla están conectados', () => {
  const program = read('helpers/WinHelper/Program.cs');
  assert.match(program, /MusicPulseModule\.TryRunCommand\(command, argument\)/);
  const module = read('helpers/WinHelper/MusicPulseModule.cs');
  assert.match(module, /WasapiLoopbackCapture/);
  assert.doesNotMatch(module, /File\.|WaveFileWriter/, 'no guarda audio');
  assert.match(read('main/plus/ipc.js'), /'plus:pulse-want'/);
  assert.match(read('preload.js'), /wantPulse: value => ipcRenderer\.send\('plus:pulse-want', value === true\)/);
  assert.match(read('preload.js'), /onPulse: callback => subscribe\('plus:pulse', callback\)/);
  assert.match(read('main.js'), /plus\/pulse'\)\.stopPulse\(\)/);
  assert.match(read('main/config.js'), /result\.musicPulse = result\.musicPulse !== false/);
  assert.match(read('renderer/modules/premium-tools.js'), /initMusicPulse\(\);/);
  assert.match(read('renderer/modules/eq.js'), /liveBands\(now\)/);
  const css = read('renderer/styles.css');
  assert.match(css, /\.island\[data-glow="music"\]\[data-pulse="on"\]/);
  assert.match(css, /scale: var\(--music-cover, 1\)/);
  assert.match(read('renderer/casa-clawd.html'), /data-key="musicPulse"/);
  // Las variables van en una hoja propia: nunca en el style de la isla (island-motion lo vigila).
  const renderer = read('renderer/modules/music-pulse.js');
  assert.match(renderer, /new CSSStyleSheet\(\)/);
  assert.doesNotMatch(renderer, /island\.style/);
});

test('la isla de música completa: canción, artista y tiempos, solo con Premium', async () => {
  const m = await import('../renderer/modules/music-pulse-core.js');
  const media = { status: 'playing', position: 42, duration: 215, rate: 1, timestamp: 10_000 };
  assert.equal(m.songPosition(media, 19_000), 51);
  assert.equal(m.songPosition({ ...media, status: 'paused' }, 19_000), 42);
  assert.equal(m.songPosition(media, 10_000_000), 215, 'nunca pasa del final');

  const html = read('renderer/index.html');
  for (const id of ['activity-song', 'activity-song-title', 'activity-song-artist', 'island-song-times', 'island-song-elapsed', 'island-song-left']) {
    assert.equal(html.split(`id="${id}"`).length, 2, id);
  }
  const renderer = read('renderer/modules/music-pulse.js');
  assert.match(renderer, /dataset\.musicRich = 'true'/);
  assert.match(renderer, /setText\(\$\('activity-song-title'\)/, 'el título va como texto, nunca como HTML');
  assert.doesNotMatch(renderer, /innerHTML/);
  const css = read('renderer/styles.css');
  assert.match(css, /:root\[data-music-rich="true"\] \.stage\[data-bubble-anchor="music"\] \{ --notch-activity-width: 470px; \}/);
  assert.match(css, /:root\[data-music-rich="true"\] #island\[data-shape="activity"\]\[data-activity="music"\] \{\n  height: 62px;/);
  assert.match(css, /\.activity-song \{ display: none; \}/, 'sin Premium no se ve');
});
