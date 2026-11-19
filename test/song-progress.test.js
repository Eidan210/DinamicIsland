const test = require('node:test');
const assert = require('node:assert/strict');

test('el progreso muestra pista y porcentaje correctos sin depender del motor de luz', async context => {
  let now = 1700000000000;
  context.mock.method(Date, 'now', () => now);
  global.document = { documentElement: { dataset: {} } };
  const runs = [];
  const fill = { style: {}, animate(frames, options) { const run = { frames, options, cancelled: false, cancel() { this.cancelled = true; } };runs.push(run);return run; } };
  const bar = { dataset: {}, attrs: {}, querySelector: () => fill, setAttribute(key, value) { this.attrs[key] = value; } };
  const { createSongProgress } = await import('../renderer/modules/song-progress.js');
  const progress = createSongProgress(bar);
  const media = { title: 'Canción', artist: 'Artista', status: 'playing', duration: 200, position: 50, timestamp: now, rate: 1 };
  progress.sync(media, { visible: true });
  assert.equal(bar.attrs['aria-valuenow'], '25');assert.equal(fill.style.translate, '-75% 0');assert.equal(runs.length, 1);
  now += 1000;progress.sync(media, { visible: true });assert.equal(runs.length, 1, 'la interpolación no se reinicia cada segundo');
  document.documentElement.dataset.reduceMotion = 'true';progress.sync(media, { visible: true });
  assert.equal(runs[0].cancelled, true);assert.equal(runs.length, 1);assert.equal(fill.style.translate, '-74.5% 0');
  progress.sync({ ...media, status: 'paused', position: 80 }, { visible: true });
  assert.equal(bar.attrs['aria-valuenow'], '40');assert.equal(fill.style.translate, '-60% 0');
  progress.sync(media, { visible: true, suspended: true });assert.equal(bar.attrs['aria-hidden'], 'true');
  progress.sync({ ...media, duration: 0 }, { visible: true });assert.equal(bar.dataset.visible, 'false');
});
