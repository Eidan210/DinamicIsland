// =============================================================================
//  test/menu-pestanas.test.js — Menú de pestañas: color por página y opción
//  transparente (ajuste tabbarTransparent de Casa de Clawd)
// =============================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

describe('Menú de pestañas transparente', () => {
  it('ajuste: por defecto apagado y solo acepta booleanos', () => {
    assert.equal(DEFAULT_SETTINGS.tabbarTransparent, false);
    assert.equal(validateSettings({ tabbarTransparent: true }).tabbarTransparent, true);
    assert.equal(validateSettings({ tabbarTransparent: 'sí' }).tabbarTransparent, false);
    assert.equal(validateSettings({}).tabbarTransparent, false);
  });

  it('Casa de Clawd tiene el interruptor enlazado al ajuste', () => {
    const html = read('renderer/casa-clawd.html');
    assert.match(html, /id="setting-tabbarTransparent" data-key="tabbarTransparent" class="toggle-cb"/);
  });

  it('island-style.js copia el ajuste a <html data-tabbar-transparent>', () => {
    assert.match(read('renderer/modules/island-style.js'), /root\.dataset\.tabbarTransparent = String\(settings\.tabbarTransparent === true\)/);
  });

  it('CSS: sin pista, solo en el menú de la isla (no toca el control segmentado de Casa)', () => {
    const css = read('renderer/styles.css');
    assert.match(css, /:root\[data-tabbar-transparent="true"\] \.tabbar \{\s*--tab-track: transparent;/);
    assert.doesNotMatch(css, /data-tabbar-transparent="true"\] \.segmented/);
  });

  it('CSS: cada página tiene su color y la pestaña activa lo lleva', () => {
    const css = read('renderer/styles.css');
    for (const page of ['music', 'ai', 'focus', 'clipboard', 'note']) {
      assert.match(css, new RegExp(`\\.panel\\[data-tab="${page}"\\] \\.tabbar \\{\\s*--tab-accent:`), page);
    }
    assert.match(css, /\.tab\.is-active svg \{\s*color: var\(--tab-ink\)/);
    assert.match(css, /\.tab:active \{\s*scale: 0\.94/);
  });
});
