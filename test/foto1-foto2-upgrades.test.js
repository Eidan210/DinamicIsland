const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockElement(tag = 'div', id = '') {
  const listeners = new Map();
  const attrs = new Map();
  const props = new Map();
  const classes = new Set();
  const children = [];
  const dataset = {};
  const capturedPointers = new Set();
  const animations = [];
  let textContentValue = '';

  const style = {
    setProperty: (name, value) => props.set(name, String(value)),
    getPropertyValue: (name) => props.get(name) || '',
    removeProperty: (name) => props.delete(name),
  };

  const el = {
    tagName: tag.toUpperCase(),
    id,
    hidden: false,
    dataset,
    style,
    children,
    classList: {
      add: (...list) => list.forEach((c) => classes.add(c)),
      remove: (...list) => list.forEach((c) => classes.delete(c)),
      toggle: (c, force) => {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      },
      contains: (c) => classes.has(c),
    },
    get className() {
      return [...classes].join(' ');
    },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    get textContent() {
      return textContentValue;
    },
    set textContent(v) {
      textContentValue = String(v ?? '');
    },
    setAttribute(name, value) {
      attrs.set(name, String(value));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    removeAttribute(name) {
      attrs.delete(name);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const evt = { target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...event };
      for (const fn of listeners.get(evt.type) || []) fn(evt);
    },
    querySelector(selector) {
      const clsPart = selector.startsWith('.') ? selector.slice(1).split(/[[\]:\s]/)[0] : '';
      const clsList = clsPart ? clsPart.split('.').filter(Boolean) : [];
      for (const child of children) {
        if (selector.startsWith('#') && child.id === selector.slice(1)) return child;
        if (clsList.length && clsList.every((c) => child.classList.contains(c))) return child;
        const deep = child.querySelector?.(selector);
        if (deep) return deep;
      }
      return null;
    },
    querySelectorAll(selector) {
      const out = [];
      const clsPart = selector.startsWith('.') ? selector.slice(1).split(/[[\]:\s]/)[0] : '';
      const clsList = clsPart ? clsPart.split('.').filter(Boolean) : [];
      const walk = (node) => {
        for (const child of node.children || []) {
          if (clsList.length && clsList.every((c) => child.classList.contains(c))) out.push(child);
          walk(child);
        }
      };
      walk(el);
      return out;
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    contains(other) {
      if (!other) return false;
      if (other === el) return true;
      return children.some((child) => child.contains?.(other));
    },
    closest() {
      return null;
    },
    getBoundingClientRect() {
      return { left: 100, right: 300, width: 200, top: 20, height: 22 };
    },
    setPointerCapture(pointerId) {
      capturedPointers.add(pointerId);
    },
    releasePointerCapture(pointerId) {
      capturedPointers.delete(pointerId);
    },
    hasPointerCapture(pointerId) {
      return capturedPointers.has(pointerId);
    },
    animate() {
      const anim = { cancel() {}, playState: 'running', finished: Promise.resolve() };
      animations.push(anim);
      return anim;
    },
    getAnimations() {
      return animations;
    },
    getContext() {
      return { font: '', measureText: (s) => ({ width: String(s || '').length * 7 }) };
    },
    _classes: classes,
    _attrs: attrs,
    _props: props,
    _capturedPointers: capturedPointers,
  };
  return el;
}

function buildDomEnv() {
  const byId = new Map();
  const make = (id, tag = 'div', cls = '') => {
    const el = createMockElement(tag, id);
    if (cls) el.className = cls;
    if (id) byId.set(id, el);
    return el;
  };

  const docListeners = new Map();
  const root = createMockElement('html');
  const stage = make('stage');
  const island = make('island');
  const panel = make('panel', 'div', 'panel');
  const tabbar = make('tabbar', 'nav', 'tabbar');
  const tabIndicator = make('tab-indicator', 'div', 'tab-indicator');
  const tabMusic = make('', 'button', 'tab is-active');
  tabMusic.dataset.tab = 'music';
  tabbar.appendChild(tabMusic);
  tabbar.appendChild(tabIndicator);
  panel.appendChild(tabbar);
  const bottomSpill = make('island-bottom-spill', 'div', 'island-bottom-spill');
  const halo = make('island-halo', 'div', 'island-halo');
  const haloCore = make('', 'div', 'halo-core');
  halo.appendChild(haloCore);
  const islandLight = make('island-light', 'div', 'island-light');
  islandLight.appendChild(make('', 'div', 'light-sweep'));
  islandLight.appendChild(make('', 'div', 'light-fill'));
  const islandSpill = make('island-spill', 'div', 'island-spill');
  islandSpill.appendChild(make('', 'div', 'spill-rim'));

  const player = make('player', 'div', 'player');
  const musicBackdrop = make('', 'div', 'music-backdrop');
  player.appendChild(musicBackdrop);
  const playerArtWrap = make('player-art-wrap', 'div', 'player-art-wrap');
  const playerArtGlow = make('player-art-glow', 'img', 'player-art-glow');
  const playerArt = make('player-art', 'img', 'player-art');
  const playerArtBadge = make('player-art-badge', 'span', 'player-art-badge');
  const playerArtBadgeIcon = make('player-art-badge-icon', 'use');
  const playerApp = make('player-app', 'span');
  const playerTitle = make('player-title', 'div', 'player-title');
  const playerTitleText = make('player-title-text', 'span', 'marquee-text');
  playerTitle.appendChild(playerTitleText);
  const playerArtist = make('player-artist', 'div', 'player-artist');
  const playerBar = make('player-bar', 'div', 'bar');
  const barTrack = make('', 'span', 'bar-progress-track');
  const playerFill = make('player-fill', 'span', 'bar-progress-fill');
  barTrack.appendChild(playerFill);
  playerBar.appendChild(barTrack);
  const playerWavePath = make('player-wave-path', 'path');
  const playerPlayhead = make('player-playhead', 'span', 'bar-playhead');
  const playerPlayheadGlide = make('player-playhead-glide', 'span', 'bar-playhead-glide');
  playerPlayhead.appendChild(playerPlayheadGlide);
  playerBar.appendChild(playerPlayhead);

  const playerElapsed = make('player-elapsed', 'span', 'time');
  const playerRemaining = make('player-remaining', 'span', 'time time-end');
  const mediaPrev = make('media-prev', 'button');
  const mediaNext = make('media-next', 'button');
  const mediaToggle = make('media-toggle', 'button');
  const mediaIsland = make('media-island', 'button');
  const mediaLyrics = make('media-lyrics', 'button');

  const bubbleMusic = make('bubble-music');
  const bubblePomodoro = make('bubble-pomodoro');
  make('computer-status');
  const bubbleArt = make('bubble-art', 'img');
  const activity = make('activity');
  const activityTitle = make('activity-title');
  const activityArt = make('activity-art', 'img');
  const musicBanner = make('banner');
  const bannerArtWrap = make('banner-art-wrap');
  const bannerArt = make('banner-art', 'img');
  const bannerLabel = make('banner-label');
  const bannerApp = make('banner-app');
  const bannerTitle = make('banner-title');
  const bannerArtist = make('banner-artist');
  const bannerText = make('', 'div', 'banner-text');
  bannerText.appendChild(bannerLabel);
  bannerText.appendChild(bannerApp);
  bannerText.appendChild(bannerTitle);
  bannerText.appendChild(bannerArtist);
  musicBanner.appendChild(bannerArtWrap);
  musicBanner.appendChild(bannerText);
  island.appendChild(musicBanner);
  const homeMusic = make('home-music');
  const homeArt = make('home-music-art', 'img');
  const homeTitle = make('home-music-title');
  const homeArtist = make('home-music-artist');
  const homeToggle = make('home-music-toggle');
  const homePrev = make('home-music-prev');
  const homeNext = make('home-music-next');
  const homeFill = make('home-music-fill');
  homeFill.style.transform = '';
  const liveMusic = make('live-music');
  const liveMusicLabel = make('live-music-label');
  const liveMusicBar = make('', 'i');
  liveMusic.appendChild(liveMusicBar);

  // Additional IDs queried by modules
  const clawd = make('clawd', 'div', 'clawd');
  clawd.appendChild(make('', 'div', 'clawd-all'));
  clawd.appendChild(make('', 'div', 'clawd-arm-r'));
  const face = make('face', 'div', 'face');
  face.appendChild(clawd);
  island.appendChild(face);
  make('panel-clawd');
  make('panel-clawd-stage');
  make('call-clawd-stage');
  make('song-progress');
  make('song-progress-fill');
  make('music-atmosphere');
  make('music-bg-1');
  make('music-bg-2');
  make('lyrics');
  make('quick-computer');
  const islandSongProgress = make('island-song-progress');
  islandSongProgress.appendChild(make('song-progress-fill', 'span', 'song-progress-fill'));
  const voiceBanner = make('voice-banner');
  voiceBanner.hidden = true;
  make('status-text');

  stage.appendChild(bottomSpill);
  stage.appendChild(island);
  island.appendChild(panel);
  island.appendChild(halo);
  island.appendChild(islandLight);
  island.appendChild(islandSpill);
  island.appendChild(islandSongProgress);
  island.appendChild(player);

  return {
    byId,
    document: {
      hidden: false,
      documentElement: root,
      getElementById: (id) => byId.get(id) || null,
      querySelector: (selector) => {
        if (selector.startsWith('#')) return byId.get(selector.slice(1)) || null;
        if (selector.startsWith('.')) {
          const cls = selector.slice(1).split(/[[\]:\s]/)[0];
          const hit = stage.querySelector(`.${cls}`);
          if (hit) return hit;
        }
        return createMockElement('div');
      },
      querySelectorAll: (selector) => stage.querySelectorAll(selector),
      createElement: (tag) => createMockElement(tag),
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener: (type, fn) => docListeners.get(type)?.delete(fn),
      dispatchEvent: (evt) => {
        for (const fn of docListeners.get(evt.type) || []) fn(evt);
      },
    },
  };
}

describe('song-wave.js — silueta continua determinista e insignias de app', () => {
  it('genera rutas SVG deterministas, diferenciadas por canción y dentro de [0..1]', async () => {
    const { buildSongWavePath } = await import('../renderer/modules/song-wave.js');

    const pathA1 = buildSongWavePath('Hunnids|Sainté|');
    const pathA2 = buildSongWavePath('Hunnids|Sainté|');
    const pathB = buildSongWavePath('Midnight City|M83|');
    const pathEmpty = buildSongWavePath('');

    assert.equal(pathA1, pathA2, 'La misma canción debe producir la misma silueta');
    assert.notEqual(pathA1, pathB, 'Canciones distintas deben producir siluetas distintas');

    for (const d of [pathA1, pathB, pathEmpty]) {
      assert.match(d, /^M 0 1 L 0 0\.\d+/, 'Debe arrancar desde la base izquierda');
      assert.match(d, / C /, 'Debe usar curvas suaves');
      assert.match(d, / L 1 1 Z$/, 'Debe cerrar sobre la base derecha');
      const coords = [...d.matchAll(/(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
      for (const n of coords) {
        assert.ok(n >= 0 && n <= 1, `Coordenada ${n} fuera de [0..1]`);
      }
    }
  });

  it('resuelve insignias para reproductores conocidos y todas existen en el sprite SVG', async () => {
    const { resolveMediaAppBadge } = await import('../renderer/modules/song-wave.js');
    const html = read('renderer/index.html');

    const cases = [
      ['Spotify', 'spotify', '#i-app-spotify'],
      ['Apple Music', 'apple-music', '#i-app-apple-music'],
      ['YouTube Music', 'youtube', '#i-app-youtube'],
      ['Microsoft Edge', 'browser', '#i-app-browser'],
      ['Google Chrome', 'browser', '#i-app-browser'],
      ['VLC media player', 'vlc', '#i-app-vlc'],
      ['Tidal', 'tidal', '#i-app-music'],
      ['Deezer', 'deezer', '#i-app-music'],
      ['', 'music', '#i-app-music'],
    ];

    for (const [input, expectedApp, expectedHref] of cases) {
      const badge = resolveMediaAppBadge(input);
      assert.equal(badge.app, expectedApp);
      assert.equal(badge.href, expectedHref);
      assert.ok(badge.label.length > 0);
      assert.ok(html.includes(`id="${expectedHref.slice(1)}"`), `Falta símbolo ${expectedHref}`);
    }
  });
});

describe('music.js & light.js — Foto 1 / Foto 2 comportamiento integrado', () => {
  const createScopedTimers = () => {
    const timers = new Set();
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    globalThis.setTimeout = (fn, ms, ...args) => {
      const id = origSetTimeout(() => {
        timers.delete(id);
        fn(...args);
      }, ms);
      timers.add(id);
      return id;
    };
    globalThis.clearTimeout = (id) => {
      timers.delete(id);
      return origClearTimeout(id);
    };
    return () => {
      for (const id of timers) origClearTimeout(id);
      timers.clear();
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    };
  };

  it('actualiza duración total sin signo menos, silueta por canción, insignia inferior derecha y drag scrubbing', async () => {
    const restoreTimers = createScopedTimers();
    const env = buildDomEnv();
    const seeks = [];
    const prevGlobals = {
      document: globalThis.document,
      window: globalThis.window,
      MutationObserver: globalThis.MutationObserver,
      ResizeObserver: globalThis.ResizeObserver,
      getComputedStyle: globalThis.getComputedStyle,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
      Image: globalThis.Image,
    };

    let mediaCallback = null;
    globalThis.document = env.document;
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    globalThis.getComputedStyle = () => ({ fontWeight: '500', fontSize: '14px', fontFamily: 'Inter', letterSpacing: '0px', getPropertyValue: () => '' });
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
    globalThis.Image = class { set src(_) {} };
    globalThis.window = {
      notch: {
        media: {
          onChange(cb) { mediaCallback = cb; },
          seek(pos) { seeks.push(pos); },
          toggle() {},
          next() {},
          previous() {},
          setActivity() {},
        },
        aiQuick: { onShow() {}, onHide() {}, close() {}, pasteToApp() {}, cancel() {} },
        voice: { onStatus() {}, onLevel() {}, onTranscript() {} },
        setCurrentTab() {},
        onFullscreenChange() {},
        onPausedChange() {},
      },
      addEventListener() {},
      removeEventListener() {},
    };

    try {
      const { state } = await import('../renderer/modules/state.js');
      state.isExpanded = true;
      state.shape = 'expanded';
      state.settings = { light: true, lightSpill: true, lightIntensity: 100, musicActivity: true, chatProvider: 'gemini' };

      const tabsMod = await import('../renderer/modules/tabs.js');
      const musicMod = await import('../renderer/modules/music.js');
      const lightMod = await import('../renderer/modules/light.js');
      lightMod.initLight();
      musicMod.initMusic();
      tabsMod.showTab('music');

      assert.equal(typeof mediaCallback, 'function');

      mediaCallback({
        available: 'ok',
        status: 'playing',
        title: 'Hunnids',
        artist: 'Sainté',
        album: 'Local',
        appName: 'Apple Music',
        duration: 166,
        position: 70,
        rate: 1,
        timestamp: Date.now(),
        canSeek: true,
        canPlayPause: true,
        canNext: true,
        canPrevious: true,
        art: null,
      });

      const remainingEl = env.byId.get('player-remaining');
      const elapsedEl = env.byId.get('player-elapsed');
      const badgeEl = env.byId.get('player-art-badge');
      const badgeIconEl = env.byId.get('player-art-badge-icon');
      const wavePathEl = env.byId.get('player-wave-path');
      const fillEl = env.byId.get('player-fill');
      const playheadGlideEl = env.byId.get('player-playhead-glide');
      const barEl = env.byId.get('player-bar');

      // Como en Música de Apple: a la derecha, lo que queda con signo menos (166 - 70 = 96 s).
      assert.equal(remainingEl.textContent, '-1:36', 'El extremo derecho muestra lo que queda con signo menos');
      assert.equal(elapsedEl.textContent, '1:10');
      assert.equal(badgeEl.hidden, false);
      assert.equal(badgeEl.dataset.app, 'apple-music');
      assert.equal(badgeIconEl.getAttribute('href'), '#i-app-apple-music');
      const firstPath = wavePathEl.getAttribute('d');
      assert.match(firstPath, /^M 0 1 .* L 1 1 Z$/);

      assert.ok(fillEl.style.translate.endsWith('% 0'));
      assert.equal(playheadGlideEl.style.translate, fillEl.style.translate);

      // Drag scrubbing: bar rect is left=100, width=200
      barEl.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 9, clientX: 150 });
      assert.equal(barEl.dataset.scrubbing, 'true');
      assert.ok(barEl._capturedPointers.has(9));

      barEl.dispatchEvent({ type: 'pointermove', pointerId: 9, clientX: 250 });
      // (250 - 100) / 200 = 0.75 -> 0.75 * 166 = 124.5s = 2:04
      assert.equal(elapsedEl.textContent, '2:04');
      assert.equal(playheadGlideEl.style.translate, '-25.000% 0');
      assert.equal(fillEl.style.translate, '-25.000% 0');

      barEl.dispatchEvent({ type: 'pointerup', pointerId: 9, clientX: 250 });
      assert.equal(barEl.dataset.scrubbing, undefined);
      assert.equal(seeks.length, 1);
      assert.ok(Math.abs(seeks[0] - 124.5) < 0.01);

      // Trailing click right after drag must be suppressed (no duplicate seek)
      barEl.dispatchEvent({ type: 'click', clientX: 120 });
      assert.equal(seeks.length, 1);

      // Cancelling drag restores position and does NOT seek
      barEl.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 10, clientX: 140 });
      barEl.dispatchEvent({ type: 'pointermove', pointerId: 10, clientX: 180 });
      barEl.dispatchEvent({ type: 'pointercancel', pointerId: 10, clientX: 180 });
      assert.equal(seeks.length, 1);
      assert.equal(barEl.dataset.scrubbing, undefined);

      // Clearing track hides badge
      mediaCallback({ available: 'ok', status: 'none', title: '', duration: 0, position: 0 });
      assert.equal(badgeEl.hidden, true);
      env.document.hidden = true;
      env.document.dispatchEvent({ type: 'visibilitychange' });
      const { stopOnBeat } = await import('../renderer/modules/beat.js');
      stopOnBeat('light-aura');
      stopOnBeat('ai-flow');
    } finally {
      restoreTimers();
      Object.assign(globalThis, prevGlobals);
    }
  });

  it('sincroniza color de proveedor (Gemini / Claude / Ambos) y respeta contención en light.js', async () => {
    const restoreTimers = createScopedTimers();
    const env = buildDomEnv();
    const prevGlobals = {
      document: globalThis.document,
      window: globalThis.window,
      MutationObserver: globalThis.MutationObserver,
      getComputedStyle: globalThis.getComputedStyle,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
    };

    globalThis.document = env.document;
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.getComputedStyle = () => ({ fontWeight: '500', fontSize: '14px', fontFamily: 'Inter', letterSpacing: '0px', getPropertyValue: () => '' });
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
    globalThis.window = { notch: { onFullscreenChange() {}, onPausedChange() {} } };

    try {
      const { state } = await import('../renderer/modules/state.js');
      const lightMod = await import('../renderer/modules/light.js');
      lightMod.initLight();

      const spill = env.byId.get('island-bottom-spill');
      const halo = env.byId.get('island-halo');

      state.settings = { light: true, lightSpill: true, lightIntensity: 100 };
      state.shape = 'ai-input';
      state.aiQuickOpen = true;

      state.quickProvider = 'gemini';
      lightMod.syncQuickAiLight('gemini', 'working');
      assert.equal(spill.dataset.active, 'true');
      assert.equal(spill.dataset.provider, 'gemini');
      assert.equal(spill.style.getPropertyValue('--spill-a'), '#669dff');
      assert.equal(halo.style.getPropertyValue('--voice-light-color'), '#669dff');
      lightMod.testLight('aiWorking');
      assert.equal(lightMod.getCurrentLight()?.color, '#669dff');

      state.quickProvider = 'claude';
      lightMod.syncQuickAiLight('claude', 'working');
      assert.equal(spill.dataset.provider, 'claude');
      assert.equal(spill.style.getPropertyValue('--spill-a'), '#e99560');
      assert.equal(halo.style.getPropertyValue('--voice-light-color'), '#e99560');
      lightMod.testLight('aiWorking');
      assert.equal(lightMod.getCurrentLight()?.color, '#e99560');

      state.quickProvider = 'both';
      lightMod.syncQuickAiLight('both', 'writing');
      assert.equal(spill.dataset.provider, 'both');
      assert.equal(spill.style.getPropertyValue('--spill-a'), '#669dff');
      assert.equal(spill.style.getPropertyValue('--spill-b'), '#e99560');
      lightMod.testLight('aiWorking');
      assert.equal(lightMod.getCurrentLight()?.color, '#a98bff');

      // Disabling lightSpill suppresses downward spill while leaving settings switch intact
      state.settings.lightSpill = false;
      lightMod.syncQuickAiLight('gemini', 'idle');
      assert.equal(spill.dataset.active, 'false');

      // Closing ai-input disables bottom spill
      state.settings.lightSpill = true;
      state.aiQuickOpen = false;
      state.shape = 'pill';
      lightMod.syncQuickAiLight('gemini', 'idle');
      assert.equal(spill.dataset.active, 'false');
      lightMod.stopLight();
      env.document.hidden = true;
      env.document.dispatchEvent({ type: 'visibilitychange' });
      const { stopOnBeat } = await import('../renderer/modules/beat.js');
      stopOnBeat('ai-flow');
      stopOnBeat('light-aura');
      stopOnBeat('listen-halo');
    } finally {
      restoreTimers();
      Object.assign(globalThis, prevGlobals);
    }
  });
});

describe('Reglas de contención Foto 1/Foto 2 en HTML/CSS', () => {
  it('mantiene el derrame inferior fuera de #island, suprime bordes de 4 lados en Dictado/IA y conserva estructura Foto 2', () => {
    const html = read('renderer/index.html');
    const styles = read('renderer/styles.css');
    const studio = read('renderer/studio.css');

    const spillIdx = html.indexOf('id="island-bottom-spill"');
    const islandIdx = html.indexOf('id="island" class="island"');
    assert.ok(spillIdx !== -1 && islandIdx !== -1 && spillIdx < islandIdx, 'island-bottom-spill debe vivir en #stage hermano anterior a #island');

    assert.match(styles, /\.stage:not\(\[data-shape="voice"\]\):not\(\[data-shape="ai-input"\]\)\s+\.island-bottom-spill[\s\S]*?opacity:\s*0\s*!important/);
    assert.match(styles, /\.island:is\(\[data-shape="voice"\],\s*\[data-shape="ai-input"\]\)\s+\.island-light[\s\S]*?opacity:\s*0\s*!important/);
    assert.match(styles, /\.island:is\(\[data-shape="voice"\],\s*\[data-shape="ai-input"\]\)::before[\s\S]*?box-shadow:\s*none\s*!important/);
    assert.match(styles, /\.voice-surface::before\s*\{\s*content:\s*none;\s*display:\s*none;\s*\}/);

    assert.ok(html.includes('id="voice-wave-svg"'));
    assert.ok(html.includes('id="voice-wave-ribbon"'));
    assert.ok(html.includes('id="player-wave-clip"'));
    assert.ok(html.includes('id="player-playhead-glide"'));
    assert.ok(html.includes('id="player-art-badge"'));

    const barIdx = html.indexOf('id="player-bar"');
    const timesIdx = html.indexOf('class="player-times"');
    assert.ok(barIdx !== -1 && timesIdx !== -1 && timesIdx > barIdx, 'Los tiempos de reproducción van debajo de la onda');

    assert.match(studio, /\.ai-input-view\[data-provider="gemini"\]/);
    assert.match(studio, /\.ai-input-view\[data-provider="claude"\]/);
    assert.match(studio, /\.ai-input-view\[data-provider="both"\]/);
  });
});

describe('Regresiones Foto 1 y Foto 2 (precedencia, scrollTop, seek corto y ripple)', () => {
  it('aplica precedencia de state.shape sobre flags obsoletos en light.js', async () => {
    const [{ state }, lightMod] = await Promise.all([
      import('../renderer/modules/state.js'),
      import('../renderer/modules/light.js'),
    ]);
    const prevDoc = globalThis.document;
    const prevGetComputedStyle = globalThis.getComputedStyle;
    const origGetById = prevDoc?.getElementById;
    const prevState = {
      shape: state.shape,
      isExpanded: state.isExpanded,
      aiQuickOpen: state.aiQuickOpen,
      aiProvider: state.aiProvider,
      quickProvider: state.quickProvider,
      settings: state.settings,
      voice: state.voice,
    };
    const makeNode = () => {
      const attrs = new Map();
      const classes = new Set();
      return {
        dataset: {},
        style: {
          setProperty(k, v) { this[k] = v; },
          removeProperty(k) { delete this[k]; },
        },
        classList: {
          add(...c) { c.forEach((x) => classes.add(x)); },
          remove(...c) { c.forEach((x) => classes.delete(x)); },
          toggle(c, f) {
            if (f === undefined) {
              if (classes.has(c)) classes.delete(c);
              else classes.add(c);
              return classes.has(c);
            }
            if (f) classes.add(c);
            else classes.delete(c);
            return f;
          },
          contains(c) { return classes.has(c); },
        },
        setAttribute(k, v) {
          attrs.set(k, String(v));
          if (k.startsWith('data-')) {
            const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            this.dataset[camel] = String(v);
          }
        },
        getAttribute(k) {
          if (k.startsWith('data-')) {
            const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            if (camel in this.dataset) return this.dataset[camel];
          }
          return attrs.has(k) ? attrs.get(k) : null;
        },
        removeAttribute(k) {
          attrs.delete(k);
          if (k.startsWith('data-')) {
            const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            delete this.dataset[camel];
          }
        },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        addEventListener() {},
      };
    };
    const fallbackById = new Map();
    const getNode = (id) => {
      const existing = origGetById ? origGetById.call(prevDoc, id) : null;
      if (existing) return existing;
      if (!fallbackById.has(id)) fallbackById.set(id, makeNode());
      return fallbackById.get(id);
    };

    try {
      if (typeof globalThis.getComputedStyle !== 'function') {
        globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
      }
      if (prevDoc && typeof prevDoc === 'object') {
        prevDoc.getElementById = getNode;
      } else {
        globalThis.document = {
          hidden: false,
          documentElement: makeNode(),
          getElementById: getNode,
          querySelector: () => null,
          querySelectorAll: () => [],
        };
      }

      state.settings = {
        ...(prevState.settings || {}),
        light: true,
        lightSpill: true,
        lightIntensity: 100,
        chatProvider: 'both',
      };
      state.aiProvider = 'both';
      state.quickProvider = 'both';
      state.isExpanded = true;
      state.aiQuickOpen = true;
      state.voice = { status: 'done', transcript: 'ok', error: null, duration: 2 };
      state.shape = 'expanded';

      lightMod.syncBottomLightState();
      lightMod.applyLightSettings();
      lightMod.syncQuickAiLight('both', 'working');
      lightMod.startListenHalo('recording');

      const spill = getNode('island-bottom-spill');
      const halo = getNode('island-halo');
      assert.notEqual(spill.dataset?.active, 'true', 'expanded no debe activar #island-bottom-spill');
      assert.notEqual(halo.dataset?.active, 'true', 'expanded no debe activar #island-halo');

      state.isExpanded = false;
      state.shape = 'voice';
      state.voice = { status: 'recording', transcript: '', error: null, duration: 1 };
      lightMod.syncBottomLightState();
      lightMod.syncQuickAiLight('both', 'working');
      assert.equal(spill.dataset?.active, 'true');
      assert.equal(spill.dataset?.provider, 'voice', 'voice debe conservar precedencia y no dejarse apagar por syncQuickAiLight');

      state.shape = 'ai-input';
      state.voice = { status: 'idle', transcript: '', error: null, duration: 0 };
      lightMod.syncBottomLightState();
      assert.equal(spill.dataset?.active, 'true');
      assert.equal(spill.dataset?.provider, 'both');
    } finally {
      Object.assign(state, prevState);
      lightMod.syncBottomLightState();
      if (prevDoc && typeof prevDoc === 'object') {
        prevDoc.getElementById = origGetById;
      } else if (prevDoc === undefined) {
        delete globalThis.document;
      } else {
        globalThis.document = prevDoc;
      }
      if (prevGetComputedStyle === undefined) {
        delete globalThis.getComputedStyle;
      } else {
        globalThis.getComputedStyle = prevGetComputedStyle;
      }
    }
  });

  it('garantiza contratos de scrollTop/focus, seek corto (<1.5s), no truncado de Dictado, tema claro y ripple escalonado', () => {
    const aiQuick = read('renderer/modules/ai-quick.js');
    const island = read('renderer/modules/island.js');
    const main = read('renderer/modules/main.js');
    const voice = read('renderer/modules/voice.js');
    const music = read('renderer/modules/music.js');
    const styles = read('renderer/styles.css');
    const studio = read('renderer/studio.css');

    assert.match(aiQuick, /focus\(\{\s*preventScroll:\s*true\s*\}\)/);
    assert.match(aiQuick, /islandEl\.scrollTop\s*=\s*0/);
    assert.match(aiQuick, /quickViewEl[\s\S]{0,60}addEventListener\('keydown'[\s\S]{0,150}Escape/);
    assert.match(island, /\.scrollTop\s*=\s*0/);
    assert.match(main, /onShapeChange\(syncBottomLightState\)/);
    assert.match(voice, /!state\.isExpanded/);

    const seekIdx = music.indexOf('function seekTo(');
    assert.ok(seekIdx !== -1);
    const seekSlice = music.slice(seekIdx, seekIdx + 500);
    assert.match(seekSlice, /barWave\.cancel\(\);[\s\S]*?playheadGlide\.cancel\(\);[\s\S]*?renderMediaProgress\(\);/);

    assert.match(styles, /\.player:not\(\[data-state="ok"\]\)\s*:is\(\.bar-playhead-wrap,\s*\.bar\s*>\s*\.bar-playhead\)\s*\{\s*opacity:\s*0;/);
    assert.match(styles, /:root\[data-theme="light"\][\s\S]{0,120}\.island-bottom-spill\[data-active="true"\][\s\S]{0,160}box-shadow:\s*none/);
    assert.match(studio, /\.voice-banner-left\s*\{[^}]*flex:\s*0\s+0\s+auto;/);
    assert.match(studio, /\.bar-progress-fill\s*\{[^}]*overflow:\s*hidden;/);
    assert.match(studio, /\.island\[data-shape="expanded"\]\s+\.view\.is-active\s+\.player\[data-state="ok"\]\[data-playing="true"\]\s+\.progress-ripple[\s\S]*?steps\(24,\s*end\)\s+infinite/);
    assert.match(studio, /\.progress-ripple\s*\{[^}]*repeating-linear-gradient/);
  });

  it('mantiene color de proveedor sin lila en #island-halo, animaciones vivas diferenciadas (working/writing/done), contraste claro en Dictado y oculta .player-source conservando el DOM', async () => {
    const html = read('renderer/index.html');
    const styles = read('renderer/styles.css');
    const studio = read('renderer/studio.css');
    const motion = read('renderer/motion.css');
    const companion = read('renderer/companion.css');

    // 1. #island-halo[data-phase="processing"] no fija lilas en IA Rápida y expira solo fuera de ella
    assert.match(styles, /\.island:not\(\[data-shape="ai-input"\]\)\s+\.island-halo\[data-phase="processing"\]/);
    assert.doesNotMatch(styles, /(?:^|\n)\.island-halo\[data-phase="processing"\]\s*\{/);
    assert.match(styles, /\.island\[data-shape="ai-input"\]\[data-quick-provider="gemini"\]\s+\.island-halo:not\(\[data-phase="error"\]\)/);
    assert.match(styles, /\.island\[data-shape="ai-input"\]\[data-quick-provider="claude"\]\s+\.island-halo:not\(\[data-phase="error"\]\)/);
    assert.match(styles, /\.island\[data-shape="ai-input"\]\[data-quick-provider="both"\]\s+\.island-halo:not\(\[data-phase="error"\]\)/);

    // 2. Animaciones continuas con steps() sin expirar en 3 ciclos, diferenciando working vs writing, pausables en oculto/reducido
    assert.doesNotMatch(studio, /studio-think[^\n;]*\s+3\s*;/);
    assert.match(studio, /\.ai-input-view\[data-phase="working"\]\s+\.ai-quick-glyph svg\s*\{[^}]*steps\(9,\s*end\)\s+infinite/);
    assert.match(studio, /\.stage\[data-shape="ai-input"\]\[data-quick-phase="working"\]\s+\.island-bottom-spill\[data-active="true"\]\s+\.bottom-spill-bloom[\s\S]*?steps\(12,\s*end\)\s+infinite/);
    assert.match(studio, /\.stage\[data-shape="ai-input"\]\[data-quick-phase="writing"\]\s+\.island-bottom-spill\[data-active="true"\]\s+\.bottom-spill-bloom[\s\S]*?steps\(16,\s*end\)\s+infinite/);
    assert.match(studio, /\.island\[data-shape="ai-input"\]\[data-quick-phase="working"\]\s+\.island-halo\[data-active="true"\]\[data-phase="processing"\]\s+\.halo-core[\s\S]*?steps\(12,\s*end\)\s+infinite/);
    assert.match(studio, /\.island\[data-shape="ai-input"\]\[data-quick-phase="writing"\]\s+\.island-halo\[data-active="true"\]\[data-phase="processing"\]\s+\.halo-core[\s\S]*?steps\(16,\s*end\)\s+infinite/);
    assert.match(studio, /\.ai-input-view\[data-phase="writing"\]\s+\.ai-input-response-wrap:not\(\[hidden\]\)::before[\s\S]*?steps\(16,\s*end\)\s+infinite/);
    assert.match(studio, /\.stage\[data-light-suspended="true"\]\s+:is\([^)]*\.bottom-spill-bloom[^)]*\.bottom-spill-core[^)]*\.island-halo::after[^)]*\.ai-input-response-wrap::before/);
    assert.match(motion, /\.stage\[data-shape="ai-input"\]\[data-quick-phase="writing"\][\s\S]*?steps\(16,\s*end\)\s+!important/);

    // 3. Dictado en tema claro: sin #ffffff fijo en los gradientes SVG de onda y con contraste oscuro en claro
    const fillGrad = html.match(/<linearGradient id="voice-wave-fill"[\s\S]*?<\/linearGradient>/)?.[0] || '';
    const strokeGrad = html.match(/<linearGradient id="voice-wave-stroke"[\s\S]*?<\/linearGradient>/)?.[0] || '';
    assert.ok(fillGrad.includes('class="voice-stop-center"') && !fillGrad.includes('#ffffff'));
    assert.ok(strokeGrad.includes('class="voice-stop-stroke-center"') && !strokeGrad.includes('#ffffff'));
    assert.match(studio, /:root\[data-theme="light"\]\s+\.voice-wave-svg[\s\S]*?--voice-wave-center-stroke:/);
    assert.doesNotMatch(companion, /:root\[data-theme="light"\]\s+\.voice-bar\s*\{[^}]*white/);

    // 4. Música Foto 2: oculta visualmente .player-source conservando #player-source y #player-app en DOM
    assert.match(studio, /\.player-source\s*\{\s*display:\s*none;\s*\}/);
    assert.ok(html.includes('class="player-source"') && html.includes('id="player-app"'));

    // 5. Runtime light.js conserva phase writing/done ante syncBottomLightState y limpia al cerrar
    const [{ state }, lightMod] = await Promise.all([
      import('../renderer/modules/state.js'),
      import('../renderer/modules/light.js'),
    ]);
    const prevState = {
      shape: state.shape,
      isExpanded: state.isExpanded,
      aiQuickOpen: state.aiQuickOpen,
      quickProvider: state.quickProvider,
      quickPhase: state.quickPhase,
      voice: { ...(state.voice || {}) },
      settings: { ...(state.settings || {}) },
    };
    const makeNode = (id = '') => {
      const styleMap = new Map();
      return {
        id,
        dataset: {},
        style: {
          setProperty(k, v) { styleMap.set(k, String(v)); },
          getPropertyValue(k) { return styleMap.get(k) || ''; },
          removeProperty(k) { styleMap.delete(k); },
        },
        querySelector() { return makeNode(); },
        querySelectorAll() { return []; },
        animate() { return { cancel() {}, onfinish: null, oncancel: null }; },
      };
    };
    const nodes = new Map([
      ['island', makeNode('island')],
      ['stage', makeNode('stage')],
      ['island-bottom-spill', makeNode('island-bottom-spill')],
      ['island-halo', makeNode('island-halo')],
      ['island-light', makeNode('island-light')],
      ['island-spill', makeNode('island-spill')],
      ['ai-input-view', makeNode('ai-input-view')],
    ]);
    const prevDoc = globalThis.document;
    const origGetById = prevDoc?.getElementById;
    const prevGetComputedStyle = globalThis.getComputedStyle;
    try {
      const getNode = (id) => nodes.get(id) || null;
      if (typeof globalThis.getComputedStyle !== 'function') {
        globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
      }
      if (prevDoc && typeof prevDoc === 'object') {
        prevDoc.getElementById = getNode;
      } else {
        globalThis.document = {
          hidden: false,
          documentElement: makeNode(),
          getElementById: getNode,
          querySelector: () => null,
          querySelectorAll: () => [],
        };
      }

      lightMod.initLight();
      state.settings = { ...(prevState.settings || {}), light: true, lightSpill: true, lightIntensity: 100, chatProvider: 'claude' };
      state.isExpanded = false;
      state.voice = { status: 'idle', transcript: '', error: null, duration: 0 };
      state.shape = 'ai-input';
      state.aiQuickOpen = true;
      state.quickProvider = 'claude';
      state.quickPhase = 'writing';
      nodes.get('ai-input-view').dataset.phase = 'writing';

      lightMod.syncBottomLightState();
      const halo = nodes.get('island-halo');
      const spill = nodes.get('island-bottom-spill');
      assert.equal(halo.dataset.phase, 'processing');
      assert.equal(halo.dataset.aiPhase, 'writing');
      assert.equal(halo.style.getPropertyValue('--voice-light-color'), '#e99560');
      assert.equal(spill.dataset.mode, 'ai-writing');
      assert.equal(spill.dataset.provider, 'claude');

      state.aiQuickOpen = false;
      state.quickPhase = 'idle';
      state.shape = 'pill';
      lightMod.syncQuickAiLight('claude', 'idle');
      assert.equal(halo.dataset.active, 'false');
      assert.equal(halo.dataset.aiPhase, undefined);
      assert.equal(halo.style.getPropertyValue('--voice-light-color'), '');
    } finally {
      Object.assign(state, prevState);
      lightMod.syncBottomLightState();
      if (prevDoc && typeof prevDoc === 'object') {
        prevDoc.getElementById = origGetById;
      } else if (prevDoc === undefined) {
        delete globalThis.document;
      } else {
        globalThis.document = prevDoc;
      }
      if (prevGetComputedStyle === undefined) {
        delete globalThis.getComputedStyle;
      } else {
        globalThis.getComputedStyle = prevGetComputedStyle;
      }
    }
  });

  it('evita caja de respuesta vacía en working, oculta acciones durante streaming, sincroniza glide/wave sin desfase de 1ms y contiene el spill dentro de las esquinas', async () => {
    const styles = read('renderer/styles.css');
    const studio = read('renderer/studio.css');
    const musicJs = read('renderer/modules/music.js');
    const glideJs = read('renderer/modules/glide.js');
    const waveJs = read('renderer/modules/wave.js');

    // 1. Spill contenido dentro del tramo plano inferior sin salirse bajo esquinas redondeadas
    assert.match(styles, /\.island-bottom-spill\s*\{[\s\S]*?width:\s*calc\(100% - 52px\);[\s\S]*?mask-image:\s*linear-gradient\(90deg,\s*transparent 0%/);
    assert.match(styles, /\.stage\[data-shape="voice"\]\s+\.island-bottom-spill\s*\{\s*width:\s*calc\(100% - 68px\);/);
    assert.match(studio, /\.island\[data-shape="ai-input"\]\[data-ai-expanded="true"\]\s*\{\s*height:\s*404px;/);
    assert.match(studio, /\.quick-provider:disabled\s*\{[^}]*opacity:\s*\.72/);
    assert.match(studio, /\.ai-input-actions\[hidden\],\s*\.ai-input-view:is\(\[data-phase="working"\],\s*\[data-phase="writing"\]\)\s+\.ai-input-actions\s*\{\s*display:\s*none;/);

    // 2. Sincronía exacta de timestamp compartido entre barWave y playheadGlide
    assert.match(glideJs, /function sync\(media,\s*\{\s*playing = true,\s*now = Date\.now\(\)\s*\}/);
    assert.match(waveJs, /getNow\s*\?\s*getNow\(\)\s*:\s*Date\.now\(\)/);
    assert.match(musicJs, /function refreshProgressGlides\(now = Date\.now\(\)\)/);
    assert.match(musicJs, /barWave\.refresh\(\);/);
    assert.match(musicJs, /syncMusicMotion\(\)[\s\S]*?refreshProgressGlides\(\);/);

    // 3. Flujo vivo de ai-quick.js: working (sin caja vacía), writing (acciones ocultas), done (acciones activas)
    const [{ initAiQuick }, { state }] = await Promise.all([
      import('../renderer/modules/ai-quick.js'),
      import('../renderer/modules/state.js'),
    ]);
    const prevState = {
      aiQuickOpen: state.aiQuickOpen,
      shape: state.shape,
      quickProvider: state.quickProvider,
      quickPhase: state.quickPhase,
      settings: { ...(state.settings || {}) },
    };
    const makeEl = (id = '', extra = {}) => {
      const attrs = new Map();
      const listeners = new Map();
      const styleMap = new Map();
      return {
        id,
        hidden: false,
        disabled: false,
        readOnly: false,
        value: '',
        textContent: '',
        checked: false,
        scrollTop: 0,
        scrollHeight: 0,
        dataset: {},
        style: {
          setProperty(k, v) { styleMap.set(k, String(v)); },
          getPropertyValue(k) { return styleMap.get(k) || ''; },
          removeProperty(k) { styleMap.delete(k); },
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        dispatchEvent(evt) {
          (listeners.get(evt.type) || []).forEach((fn) => fn(evt));
        },
        click() { this.dispatchEvent({ type: 'click', stopPropagation() {} }); },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) ?? null; },
        contains() { return false; },
        focus() {},
        blur() {},
        select() {},
        setSelectionRange() {},
        querySelector() { return extra.actionsEl || makeEl(); },
        querySelectorAll() { return []; },
        animate() { return { cancel() {}, onfinish: null, oncancel: null }; },
        ...extra,
      };
    };
    const actionsEl = makeEl('ai-input-actions');
    const copyBtnEl = makeEl('ai-btn-copy');
    const pasteBtnEl = makeEl('ai-btn-paste');
    const responseEl = makeEl('ai-input-response');
    const responseWrapEl = makeEl('ai-input-response-wrap', { actionsEl });
    const inputEl = makeEl('ai-quick-input', { value: 'Resume esto' });
    const submitBtnEl = makeEl('ai-quick-submit');
    const providerEl = makeEl('ai-quick-provider', { value: 'gemini' });
    const islandEl = makeEl('island');
    const stageEl = makeEl('stage');
    const viewEl = makeEl('ai-input-view');
    const statusEl = makeEl('ai-input-status');
    const statusTextEl = makeEl('ai-status-text');
    const els = new Map([
      ['ai-input-view', viewEl],
      ['ai-input-response-wrap', responseWrapEl],
      ['ai-input-response', responseEl],
      ['ai-btn-copy', copyBtnEl],
      ['ai-btn-paste', pasteBtnEl],
      ['ai-quick-input', inputEl],
      ['ai-quick-submit', submitBtnEl],
      ['ai-quick-provider', providerEl],
      ['island', islandEl],
      ['stage', stageEl],
      ['ai-input-status', statusEl],
      ['ai-status-text', statusTextEl],
      ['ai-input-model-badge', makeEl('ai-input-model-badge')],
      ['ai-input-close-btn', makeEl('ai-input-close-btn')],
      ['island-bottom-spill', makeEl('island-bottom-spill')],
      ['island-halo', makeEl('island-halo')],
      ['island-light', makeEl('island-light')],
      ['island-spill', makeEl('island-spill')],
    ]);

    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const prevMutationObserver = globalThis.MutationObserver;
    const prevGetComputedStyle = globalThis.getComputedStyle;
    const timers = new Set();
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    globalThis.setTimeout = (fn, ms, ...args) => {
      const id = origSetTimeout(() => {
        timers.delete(id);
        fn(...args);
      }, ms);
      timers.add(id);
      return id;
    };
    globalThis.clearTimeout = (id) => {
      timers.delete(id);
      return origClearTimeout(id);
    };
    const restoreTimers = () => {
      for (const id of timers) origClearTimeout(id);
      timers.clear();
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    };
    let onShowCb = null;
    let onHideCb = null;
    let onChatUpdateCb = null;
    const pastes = [];

    try {
      const mockDoc = {
        hidden: false,
        activeElement: null,
        documentElement: makeEl(),
        getElementById: (id) => els.get(id) || null,
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: () => makeEl(),
        addEventListener() {},
        removeEventListener() {},
      };
      globalThis.document = mockDoc;
      if (typeof globalThis.MutationObserver !== 'function') {
        globalThis.MutationObserver = class { observe() {} disconnect() {} };
      }
      if (typeof globalThis.getComputedStyle !== 'function') {
        globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
      }
      globalThis.window = {
        notch: {
          aiQuick: {
            onShow(fn) { onShowCb = fn; },
            onHide(fn) { onHideCb = fn; },
            pasteToApp(t) { pastes.push(t); },
            close() {},
          },
          chat: {
            onUpdate(fn) { onChatUpdateCb = fn; },
            send: async () => ({ ok: true }),
            cancel() {},
          },
          onFullscreenChange() {},
          onPausedChange() {},
        },
      };

      const { initLight, stopLightByName } = await import('../renderer/modules/light.js');
      initLight();
      state.settings = { ...(prevState.settings || {}), chatProvider: 'gemini', light: true, lightSpill: true };
      initAiQuick();
      onShowCb({ prompt: 'Resume esto' });
      submitBtnEl.click();

      // Al iniciar y mientras text === '' (working), no debe abrir respuesta vacía ni mostrar acciones
      assert.equal(viewEl.dataset.phase, 'working');
      assert.equal(responseWrapEl.hidden, true);
      assert.equal(actionsEl.hidden, true);
      assert.equal(copyBtnEl.disabled, true);
      assert.equal(pasteBtnEl.disabled, true);

      onChatUpdateCb({ busy: true, message: { id: 'u1', role: 'user', text: 'Resume esto' } });
      onChatUpdateCb({ busy: true, message: { id: 'a1', group: 'u1', role: 'assistant', provider: 'gemini', status: 'streaming', text: '', activity: 'Trabajando…' } });
      assert.equal(viewEl.dataset.phase, 'working');
      assert.equal(responseWrapEl.hidden, true);
      assert.equal(islandEl.dataset.aiExpanded, undefined);
      assert.equal(actionsEl.hidden, true);
      pasteBtnEl.click();
      assert.equal(pastes.length, 0, 'Pegar no debe ejecutarse mientras está working/vacío');

      // Al llegar texto real -> writing: muestra respuesta sin botones de acción todavía
      onChatUpdateCb({ busy: true, message: { id: 'a1', group: 'u1', role: 'assistant', provider: 'gemini', status: 'streaming', text: '1. Idea', activity: 'Escribiendo…' } });
      assert.equal(viewEl.dataset.phase, 'writing');
      assert.equal(responseWrapEl.hidden, false);
      assert.equal(islandEl.dataset.aiExpanded, 'true');
      assert.equal(actionsEl.hidden, true);
      assert.equal(pasteBtnEl.disabled, true);
      pasteBtnEl.click();
      assert.equal(pastes.length, 0, 'Pegar no debe ejecutarse antes de terminar');

      // Al terminar -> done: habilita y muestra Copiar / Pegar en la app
      onChatUpdateCb({ busy: false, message: { id: 'a1', group: 'u1', role: 'assistant', provider: 'gemini', status: 'done', text: '1. Idea completa.' } });
      assert.equal(viewEl.dataset.phase, 'done');
      assert.equal(actionsEl.hidden, false);
      assert.equal(copyBtnEl.disabled, false);
      assert.equal(pasteBtnEl.disabled, false);
      pasteBtnEl.click();
      assert.deepEqual(pastes, ['1. Idea completa.']);

      // También con chatProvider='both' si llega un solo mensaje final con busy: false no debe quedarse colgado en working/writing
      state.settings.chatProvider = 'both';
      onShowCb({ prompt: 'Prueba ambos' });
      submitBtnEl.click();
      onChatUpdateCb({ busy: true, message: { id: 'u2', role: 'user', text: 'Prueba ambos' } });
      onChatUpdateCb({ busy: false, message: { id: 'a2', group: 'u2', role: 'assistant', provider: 'both', status: 'done', text: 'Resultado listo.' } });
      assert.equal(viewEl.dataset.phase, 'done');
      assert.equal(actionsEl.hidden, false);
      assert.equal(pasteBtnEl.disabled, false);
      pasteBtnEl.click();
      assert.deepEqual(pastes, ['1. Idea completa.', 'Resultado listo.']);
      stopLightByName('aiWorking');
    } finally {
      onHideCb?.();
      restoreTimers();
      Object.assign(state, prevState);
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
      if (prevMutationObserver === undefined) delete globalThis.MutationObserver;
      else globalThis.MutationObserver = prevMutationObserver;
      if (prevGetComputedStyle === undefined) delete globalThis.getComputedStyle;
      else globalThis.getComputedStyle = prevGetComputedStyle;
    }
  });

  it('barra musical y widget Home animan la onda tipo ola al reproducir, paran al pausar/ocultar y permiten seek', async () => {
    const { buildSongWavePath, formatSongWavePath, sampleSongWave } = await import('../renderer/modules/song-wave.js');
    const samples = sampleSongWave('Hunnids|Sainté');
    assert.equal(formatSongWavePath(samples), buildSongWavePath('Hunnids|Sainté'));
    const waveA = formatSongWavePath(samples, { phase: 0.4, ripple: 0.062 });
    const waveB = formatSongWavePath(samples, { phase: 1.9, ripple: 0.062 });
    assert.notEqual(waveA, waveB);
    assert.ok(waveA.startsWith('M 0 1') && waveA.endsWith('L 1 1 Z'));

    const studioCss = fs.readFileSync(path.join(ROOT, 'renderer', 'studio.css'), 'utf8');
    const motionCss = fs.readFileSync(path.join(ROOT, 'renderer', 'motion.css'), 'utf8');
    const glassCss = fs.readFileSync(path.join(ROOT, 'renderer', 'liquid-glass.css'), 'utf8');
    const musicJs = fs.readFileSync(path.join(ROOT, 'renderer', 'modules', 'music.js'), 'utf8');
    const homeJs = fs.readFileSync(path.join(ROOT, 'renderer', 'modules', 'home.js'), 'utf8');
    assert.match(studioCss, /\.bar-progress-track::before/);
    assert.match(motionCss, /\.bar-progress-track::before[\s\S]*?steps\(24, end\)/);
    assert.match(glassCss, /\.widget-progress\.widget-wave-track\s*\{[^}]*height:\s*14px/);
    assert.match(musicJs, /runOnFrames\('music-wave'[\s\S]*?formatSongWavePath/);
    assert.match(homeJs, /\.widget-ctrl,\s*\.widget-art-btn,\s*\.widget-wave-bar/);

    const [{ state }, { trackKey }, { setBeatSuspended, stopOnBeat }] = await Promise.all([
      import('../renderer/modules/state.js'),
      import('../renderer/modules/music.js'),
      import('../renderer/modules/beat.js'),
    ]);
    const prevMedia = { ...(state.media || {}) };
    const makeEl = (id = '') => {
      const attrs = new Map();
      const listeners = new Map();
      const animCalls = [];
      return {
        id,
        hidden: false,
        disabled: false,
        textContent: '',
        src: '',
        dataset: {},
        style: {},
        attrs,
        animCalls,
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        dispatchEvent(evt) {
          (listeners.get(evt.type) || []).forEach((fn) => fn(evt));
        },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) ?? null; },
        removeAttribute(k) { attrs.delete(k); if (k === 'src') this.src = ''; },
        setPointerCapture() {},
        releasePointerCapture() {},
        getBoundingClientRect() { return { left: 100, width: 120, top: 0, height: 14 }; },
        animate(frames, opts) {
          animCalls.push({ frames, opts });
          return { cancel() {} };
        },
      };
    };

    const widgetEl = makeEl('home-music');
    widgetEl.dataset.size = '2x1';
    const badgeEl = makeEl('home-music-badge');
    const badgeIconEl = makeEl('home-music-badge-icon');
    const wavePathEl = makeEl('home-wave-path');
    const waveBarEl = makeEl('home-music-wave-bar');
    const progressEl = makeEl('home-music-progress');
    const playheadEl = makeEl('home-music-playhead-glide');
    const elapsedEl = makeEl('home-music-elapsed');
    const durationEl = makeEl('home-music-duration');
    const els = new Map([
      ['home-music', widgetEl],
      ['home-music-art-wrap', makeEl('home-music-art-wrap')],
      ['home-music-art', makeEl('home-music-art')],
      ['home-music-badge', badgeEl],
      ['home-music-badge-icon', badgeIconEl],
      ['home-music-title', makeEl('home-music-title')],
      ['home-music-artist', makeEl('home-music-artist')],
      ['home-music-toggle', makeEl('home-music-toggle')],
      ['home-music-prev', makeEl('home-music-prev')],
      ['home-music-play', makeEl('home-music-play')],
      ['home-music-next', makeEl('home-music-next')],
      ['home-music-progress', progressEl],
      ['home-music-wave-bar', waveBarEl],
      ['home-wave-path', wavePathEl],
      ['home-music-playhead-glide', playheadEl],
      ['home-music-elapsed', elapsedEl],
      ['home-music-duration', durationEl],
    ]);

    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const prevMut = globalThis.MutationObserver;
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    const activeTimers = new Set();
    const seeks = [];
    let visible = true;

    globalThis.setTimeout = (fn, ms, ...args) => {
      const id = origSetTimeout(() => {
        activeTimers.delete(id);
        fn(...args);
      }, ms);
      activeTimers.add(id);
      return id;
    };
    globalThis.clearTimeout = (id) => {
      activeTimers.delete(id);
      return origClearTimeout(id);
    };

    try {
      const docEl = makeEl('html');
      docEl.dataset.reduceMotion = 'false';
      globalThis.document = {
        hidden: false,
        documentElement: docEl,
        getElementById: (id) => els.get(id) || null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener() {},
        removeEventListener() {},
      };
      globalThis.MutationObserver = class { observe() {} disconnect() {} };
      globalThis.window = {
        notch: {
          media: {
            onChange() {},
            seek(sec) { seeks.push(sec); },
            toggle() {},
            next() {},
            previous() {},
            setActivity() {},
          },
        },
      };

      const { musicWidget } = await import(`../renderer/widgets/music.js?homeWaveTest=${Date.now()}`);
      for (const name of ['ai-quick-status', 'scene-aura', 'listen-halo', 'eq', 'lyrics', 'music-wave', 'home-music-wave', 'voice-wave', 'clawd']) {
        stopOnBeat(name);
      }
      setBeatSuspended(false, 'hidden');
      setBeatSuspended(false, 'paused');
      setBeatSuspended(false, 'fullscreen');
      musicWidget.init({ isVisible: () => visible });

      Object.assign(state.media, {
        available: 'ok',
        status: 'playing',
        title: 'Wave Song',
        artist: 'Sainté',
        album: 'Single',
        appName: 'Apple Music',
        duration: 200,
        position: 50,
        rate: 1,
        timestamp: Date.now(),
        canPlayPause: true,
        canPrevious: true,
        canNext: true,
        canSeek: true,
      });

      musicWidget.render();
      assert.equal(badgeEl.hidden, false);
      assert.equal(badgeEl.dataset.app, 'apple-music');
      assert.equal(badgeIconEl.getAttribute('href'), '#i-app-apple-music');
      assert.equal(widgetEl.dataset.hasProgress, 'true');
      assert.equal(widgetEl.dataset.canSeek, 'true');
      assert.equal(durationEl.textContent, '3:20');
      assert.ok(progressEl.animCalls.length > 0 && playheadEl.animCalls.length > 0);
      assert.ok(activeTimers.size > 0);

      const d1 = wavePathEl.getAttribute('d');
      await new Promise((r) => origSetTimeout(r, 150));
      const d2 = wavePathEl.getAttribute('d');
      assert.notEqual(d1, d2);

      // Pausa y reduce-motion congelan la onda y no dejan temporizadores
      state.media.status = 'paused';
      musicWidget.render();
      assert.equal(activeTimers.size, 0);
      assert.equal(wavePathEl.getAttribute('d'), buildSongWavePath(trackKey(state.media)));

      state.media.status = 'playing';
      state.media.timestamp = Date.now();
      docEl.dataset.reduceMotion = 'true';
      musicWidget.render();
      assert.equal(activeTimers.size, 0);
      docEl.dataset.reduceMotion = 'false';

      // Oculto no corre animación ni temporizadores
      visible = false;
      musicWidget.render();
      assert.equal(activeTimers.size, 0);

      // Scrubbing con puntero actualiza sin propagar al widget ni abrir edición
      visible = true;
      musicWidget.render();
      let stopped = false;
      waveBarEl.dispatchEvent({
        type: 'pointerdown',
        button: 0,
        pointerId: 1,
        clientX: 160,
        stopPropagation() { stopped = true; },
      });
      waveBarEl.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 190 });
      waveBarEl.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 190 });
      assert.equal(stopped, true);
      assert.deepEqual(seeks, [150]);
    } finally {
      visible = false;
      stopOnBeat('home-music-wave');
      for (const id of activeTimers) origClearTimeout(id);
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
      Object.assign(state.media, prevMedia);
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
      if (prevMut === undefined) delete globalThis.MutationObserver;
      else globalThis.MutationObserver = prevMut;
    }
  });
});

