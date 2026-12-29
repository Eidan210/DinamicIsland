'use strict';

// Premium · tanda J: animaciones con rebote, buscador de la
// Casa y asistente de inicio.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const config = require('../main/config');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const springFeel = () => import(pathToFileURL(path.join(ROOT, 'renderer/modules/spring-feel.js')).href);

test('rebote: suave no se pasa, vivo sí, y ambos acaban quietos en 1', async () => {
  const { springAt, springCurve, overshoot, curvesFor } = await springFeel();
  assert.equal(springAt(0, 1, 7.6), 0);
  assert.equal(overshoot(1, 7.6), 0);
  const vivo = overshoot(0.5, 9);
  assert.ok(vivo > 0.1 && vivo < 0.25, `vivo se pasa ${vivo}`);
  assert.ok(Math.abs(springAt(1, 0.5, 9) - 1) < 0.03, 'vivo ya casi quieto al final');
  const curve = springCurve(0.5, 9);
  assert.match(curve, /^linear\(0, .*, 1\)$/);
  assert.equal(curve.split(',').length, 34);
  assert.equal(curvesFor('normal'), null);
  const curves = curvesFor('vivo');
  for (const name of ['--spring-view', '--spring-snappy', '--spring-island-open', '--spring-bounce']) assert.equal(curves[name], curve);
});

test('rebote: escribe y quita las curvas en <html>', async () => {
  const { applyBounce } = await springFeel();
  const props = new Map();
  const root = { dataset: {}, style: { setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) } };
  applyBounce('vivo', root);
  assert.equal(root.dataset.bounce, 'vivo');
  assert.ok(props.get('--spring-view').startsWith('linear('));
  applyBounce('raro', root);
  assert.equal(root.dataset.bounce, 'normal');
  assert.equal(props.size, 0);
});

test('ajustes: springBounce y setupDone se validan', () => {
  assert.equal(config.DEFAULT_SETTINGS.springBounce, 'normal');
  assert.equal(config.DEFAULT_SETTINGS.setupDone, false);
  const fixed = config.validateSettings({ ...config.DEFAULT_SETTINGS, springBounce: 'loco', setupDone: 'sí' });
  assert.equal(fixed.springBounce, 'normal');
  assert.equal(fixed.setupDone, false);
  assert.equal(config.validateSettings({ ...config.DEFAULT_SETTINGS, springBounce: 'vivo', setupDone: true }).springBounce, 'vivo');
});

test('el tema claro, el cristal y su tinte ya no están: el diseño nuevo es oscuro y macizo', () => {
  const settings = config.validateSettings({ theme: 'light', glass: true, glassTint: '#ff0000' });
  for (const key of ['theme', 'glass', 'glassTint']) assert.ok(!(key in settings), `${key} no cuenta aunque siga en tu archivo`);
  const html = read('renderer/casa-clawd.html');
  assert.doesNotMatch(html, /data-key="(theme|glass|glassTint)"|material-preset/);
  // el asistente tiene un punto por paso y los pasos van seguidos
  const steps = [...html.matchAll(/class="setup-step" data-step="(\d)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(steps, [0, 1, 2, 3]);
  assert.equal(html.match(/<div class="setup-dots"[^>]*>(.*?)<\/div>/)[1].split('</span>').length - 1, steps.length);
  assert.match(read('renderer/casa-plus.js'), /const SETUP_LAST = 3;/);
  assert.match(read('main/theme.js'), /themeSource = 'dark'/);
});

test('rebote: solo en Premium y la Casa tiene su control', () => {
  assert.match(read('renderer/modules/premium-tools.js'), /initSpringFeel\(\(\) => state\.settings/);
  assert.doesNotMatch(read('renderer/modules/main.js'), /spring-feel/);
  assert.match(read('renderer/casa-clawd.html'), /data-key="springBounce"/);
});

test('buscador: cada ajuste lleva el título de su apartado y los apartados sin ajustes salen', () => {
  const src = read('renderer/casa-clawd.js');
  assert.match(src, /const headingFor = /);
  assert.match(src, /\$\{sectionName\} \$\{heading\} \$\{label\}/);
  assert.match(src, /isHeading: true/);
});

test('asistente: se abre una vez en Premium, se puede saltar y guarda setupDone', () => {
  const html = read('renderer/casa-clawd.html');
  assert.match(html, /<dialog class="setup-wizard" id="setup-wizard"/);
  assert.equal((html.match(/class="setup-step"/g) || []).length, 4);
  for (const key of ['knowMe', 'timeline', 'studyStreak', 'writeForYou']) {
    assert.match(html, new RegExp(`data-setup-key="${key}"`));
    assert.ok(key in config.DEFAULT_SETTINGS);
  }
  const src = read('renderer/casa-plus.js');
  assert.match(src, /view\?\.premium && settings && settings\.setupDone !== true && settings\.premiumTourDone !== true\) openSetup\(\)/, 'con el recorrido de la isla ya visto no salta solo');
  assert.match(src, /setupDone: true/);
  assert.match(src, /'setup-skip'\)\?\.addEventListener\('click', \(\) => closeSetup\(true\)\)/);
});
