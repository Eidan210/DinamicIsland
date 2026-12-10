'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
  const state = { isExpanded: false, shape: 'pill', chat: {}, settings: { lyricsVisible: true } };
  const timeline = { currentTime: 0 };
  const effects = new Set();
  const makeScene = () => ({ dataset: {}, children: Array.from({ length: 3 }, () => ({
    style: {},
    animate(keyframes, options) {
      const effect = {
        keyframes, options, playbackRate: 1, startTime: timeline.currentTime,
        get currentTime() { return (timeline.currentTime - this.startTime) * this.playbackRate; },
        set currentTime(value) { this.startTime = timeline.currentTime - value / this.playbackRate; },
        updatePlaybackRate(value) {
          const time = this.currentTime;
          this.playbackRate = value;
          this.currentTime = time;
        },
        cancel() { effects.delete(this); },
      };
      effects.add(effect);
      return effect;
    },
  })) });
  const ai = makeScene();
  const music = makeScene();
  const lyrics = { dataset: { status: 'ready' } };
  const player = {};
  let tab = 'home';
  let hasTrack = false;
  let playing = false;
  let motion = 1;
  const listeners = { panel: [], tab: [], media: [] };
  const observers = [];
  const root = {};
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/backdrop.js'), 'utf8')
    .replace(/^import .*;\r?$/gm, '').replace(/\bexport /g, '');
  const noTimer = () => { throw new Error('El fondo debe usar la línea de tiempo del documento.'); };
  const context = vm.createContext({
    state,
    document: {
      documentElement: root,
      timeline,
      addEventListener() {},
      getElementById: id => ({ lyrics, player })[id] || null,
      querySelector: selector => ({ '.ai-backdrop': ai, '.music-backdrop': music })[selector] || null,
    },
    getCurrentTab: () => tab,
    hasTrack: () => hasTrack,
    isPlaying: () => playing,
    getMotionScale: () => motion,
    onShapeChange() {},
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
    state, ai, music, lyrics, observers, effects,
    expand: value => { state.isExpanded = value; state.shape = value ? 'expanded' : 'pill'; listeners.panel.forEach(fn => fn()); },
    switchTab: value => { tab = value;listeners.tab.forEach(fn => fn()); },
    track: (value, isPlaying = false) => { hasTrack = value; playing = isPlaying; listeners.media.forEach(fn => fn()); },
    motion: value => { motion = value; observers.find(observer => observer.target === root).callback(); },
    tick: now => { timeline.currentTime = now; },
  };
}

test('el fondo de IA solo está activo en su página con el panel abierto', () => {
  const env = setup();
  assert.equal(env.ai.dataset.moving, undefined);
  env.switchTab('ai');
  assert.equal(env.ai.dataset.moving, undefined);
  env.expand(true);
  assert.equal(env.ai.dataset.moving, 'true');
  const [a, b, c] = env.effects;
  assert.equal(a.startTime, b.startTime);
  assert.equal(a.startTime, c.startTime);
  assert.equal(a.keyframes[0].transform, a.keyframes.at(-1).transform);
  assert.notEqual(a.keyframes[0].transform, a.keyframes[10].transform);
  env.tick(420);
  assert.equal(a.currentTime, 420);
  env.switchTab('music');
  env.tick(5000);
  assert.equal(env.ai.dataset.moving, undefined);
  assert.ok(env.ai.children[0].style.transform);
  assert.equal(env.effects.size, 0);
  env.switchTab('ai');
  assert.equal([...env.effects][0].currentTime, 420, 'retoma su fase sin saltar');
  env.motion(0);
  assert.equal(env.effects.size, 0);
  env.motion(1);
  assert.equal(env.effects.size, 3);
  env.expand(false);
  assert.equal(env.effects.size, 0);
});

test('dos mil cambios de página y aperturas comparten un reloj y dejan de dibujar con el panel cerrado', () => {
  const env = setup();
  env.track(true, true);
  const tabs = ['home', 'ai', 'music', 'focus', 'clipboard', 'note'];
  for (let i = 0; i < 2000; i++) {
    env.expand(i % 3 !== 0);
    env.switchTab(tabs[i % tabs.length]);
    const tab = tabs[i % tabs.length];
    assert.equal(env.effects.size, env.state.isExpanded && (tab === 'ai' || tab === 'music') ? 3 : 0);
  }
  env.expand(false);
  env.switchTab('ai');
  assert.equal(env.ai.dataset.moving, undefined);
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
  env.track(true, true);
  assert.equal(env.music.dataset.playing, 'true');
});

test('acelerar un fondo visible conserva la fase compartida de las capas', () => {
  const env = setup();
  env.expand(true);
  env.switchTab('music');
  env.track(true);
  env.tick(1000);
  assert.deepEqual([...env.effects].map(effect => effect.currentTime), [320, 320, 320]);
  env.track(true, true);
  assert.deepEqual([...env.effects].map(effect => effect.currentTime), [320, 320, 320]);
  env.tick(2000);
  assert.deepEqual([...env.effects].map(effect => effect.currentTime), [1570, 1570, 1570]);
});
