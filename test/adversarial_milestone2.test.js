'use strict';

// El fondo actual es estático. Las pruebas antiguas simulaban un reloj eliminado
// y comprobaban selectores que ya no se usan; aquí se ejecuta el módulo real.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
  const state = { isExpanded: false, settings: { lyricsVisible: true } };
  const ai = { dataset: { mode: 'chat' } };
  const music = { dataset: {} };
  const lyrics = { dataset: { status: 'ready' } };
  const player = {};
  let tab = 'home';
  let hasTrack = false;
  const listeners = { panel: [], tab: [], media: [] };
  const observers = [];
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/backdrop.js'), 'utf8')
    .replace(/^import .*;\r?$/gm, '').replace(/\bexport /g, '');
  const noTimer = () => { throw new Error('Un fondo estático no debe programar trabajo continuo.'); };
  const context = vm.createContext({
    state,
    document: {
      getElementById: id => ({ ai, lyrics, player })[id] || null,
      querySelector: selector => selector === '.music-backdrop' ? music : null,
    },
    getCurrentTab: () => tab,
    hasTrack: () => hasTrack,
    onPanelChange: fn => listeners.panel.push(fn),
    onTabChange: fn => listeners.tab.push(fn),
    onMediaChange: fn => listeners.media.push(fn),
    MutationObserver: class {
      constructor(fn) { this.fn = fn; }
      observe(target, options) { observers.push({ target, options, callback: this.fn }); }
    },
    setTimeout: noTimer, setInterval: noTimer, requestAnimationFrame: noTimer,
  });
  vm.runInContext(source + '\ninitBackdrop();', context);
  return {
    state, ai, music, lyrics, observers,
    expand: value => { state.isExpanded = value;listeners.panel.forEach(fn => fn()); },
    switchTab: value => { tab = value;listeners.tab.forEach(fn => fn()); },
    track: value => { hasTrack = value;listeners.media.forEach(fn => fn()); },
  };
}

test('el fondo de IA solo está activo en su página con el panel abierto', () => {
  const env = setup();
  assert.equal(env.ai.dataset.ambientVisible, 'false');
  env.switchTab('ai');
  assert.equal(env.ai.dataset.ambientVisible, 'false');
  env.expand(true);
  assert.equal(env.ai.dataset.ambientVisible, 'true');
  env.ai.dataset.mode = 'sessions';
  env.switchTab('ai');
  assert.equal(env.ai.dataset.ambientVisible, 'true');
  env.switchTab('music');
  assert.equal(env.ai.dataset.ambientVisible, 'false');
  env.switchTab('ai');
  env.expand(false);
  assert.equal(env.ai.dataset.ambientVisible, 'false');
});

test('dos mil cambios de página y aperturas no crean relojes ni reactivan un fondo cerrado', () => {
  const env = setup();
  const tabs = ['home', 'ai', 'music', 'focus', 'clipboard', 'note'];
  for (let i = 0; i < 2000; i++) {
    env.expand(i % 3 !== 0);
    env.switchTab(tabs[i % tabs.length]);
    assert.equal(env.ai.dataset.ambientVisible, String(env.state.isExpanded && tabs[i % tabs.length] === 'ai'));
  }
  env.expand(false);
  env.switchTab('ai');
  assert.equal(env.ai.dataset.ambientVisible, 'false');
});

test('la presentación musical responde a reproducción y visibilidad de letras', () => {
  const env = setup();
  assert.equal(env.music.dataset.solo, 'false');
  env.track(true);
  assert.equal(env.music.dataset.solo, 'false');
  env.state.settings.lyricsVisible = false;
  env.track(true);
  assert.equal(env.music.dataset.solo, 'true');
  env.track(false);
  assert.equal(env.music.dataset.solo, 'false');
  env.state.settings.lyricsVisible = true;
  env.track(true);
  env.lyrics.dataset.status = 'off';
  env.observers.find(observer => observer.target === env.lyrics).callback();
  assert.equal(env.music.dataset.solo, 'true');
  env.lyrics.dataset.status = 'ready';
  env.observers.find(observer => observer.target === env.lyrics).callback();
  assert.equal(env.music.dataset.solo, 'false');
});
