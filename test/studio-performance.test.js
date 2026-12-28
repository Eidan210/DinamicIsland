'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('motion timing reuses stylesheet values and still honours live debug and accessibility changes', () => {
  const overrides = new Map();
  const defaults = { '--motion-scale': '1', '--ease-out': 'ease-out' };
  const root = { dataset: {}, style: { getPropertyValue: name => overrides.get(name) || '' } };
  let reads = 0;
  const context = vm.createContext({
    document: { documentElement: root },
    getComputedStyle: () => ({
      getPropertyValue(name) {
        reads++;
        return overrides.get(name) || defaults[name] || '';
      },
    }),
  });
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/utils.js'), 'utf8').replace(/^export /gm, '');
  vm.runInContext(source + '\nglobalThis.motion = { getMotionScale, cssEasing };', context);
  const { getMotionScale, cssEasing } = context.motion;

  for (let repeat = 0; repeat < 5; repeat++) {
    assert.equal(getMotionScale(), 1);
    assert.equal(cssEasing('--ease-out'), 'ease-out');
  }
  assert.equal(reads, 2);

  overrides.set('--motion-scale', '4');
  assert.equal(getMotionScale(), 4);
  root.dataset.reduceMotion = 'true';
  assert.equal(getMotionScale(), 0);
  root.dataset.reduceMotion = 'false';
  overrides.delete('--motion-scale');
  assert.equal(getMotionScale(), 1);
  assert.equal(reads, 3);
});

function clockHarness() {
  const timers = new Map(), listeners = {}, channels = {};
  let matched = [];
  let clock = 1000, nextId = 0;
  const document = { hidden: false, documentElement: { dataset: {} }, querySelectorAll: () => matched, addEventListener: (name, fn) => { listeners[name] = fn; } };
  const context = vm.createContext({
    document, window: { notch: { onFullscreenChange: fn => { channels.fullscreen = fn; }, onPausedChange: fn => { channels.paused = fn; } } },
    performance: { now: () => clock }, Date: { now: () => clock },
    isMotionReduced: () => document.documentElement.dataset.reduceMotion === 'true',
    setTimeout: (fn, ms) => { const id = ++nextId; timers.set(id, { fn, at: clock + ms }); return id; },
    clearTimeout: id => timers.delete(id),
  });
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/beat.js'), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  vm.runInContext(source + '\nglobalThis.api={runOnBeat,runOnFrames,stopOnBeat,setBeatSuspended,makeBeatSpinner};', context);
  function advance(ms, lateBy = 0) {
    const target = clock + ms;
    for (;;) {
      const due = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!due || due[1].at + lateBy > target) break;
      clock = due[1].at + lateBy; timers.delete(due[0]); due[1].fn();
    }
    clock = target;
  }
  return { ...context.api, document, timers, channels, advance, match: elements => matched = elements, visibility: hidden => { document.hidden = hidden; listeners.visibilitychange(); } };
}

test('late timer delivery does not starve beat animations when no frame animation is active', () => {
  const h = clockHarness(), beats = [];
  h.runOnBeat('waiting',step=>beats.push(step));
  h.advance(1000,30);
  assert.ok(beats.length>=8&&beats.length<=9,`expected 8–9 callbacks despite 30 ms jitter, got ${beats.length}`);
  assert.equal(h.timers.size,1);
  h.stopOnBeat('waiting');assert.equal(h.timers.size,0);
});

test('visible spinners advance by small angles on the shared 24 Hz clock and release it when removed', () => {
  const h = clockHarness(), angles = [];
  let cleared = false;
  const element = {style:{set rotate(value) { angles.push(parseFloat(value)); },removeProperty(name) { cleared = name === 'rotate'; }}};
  h.match([element]);const refresh = h.makeBeatSpinner('test-spinner','.visible');refresh();
  h.advance(1000);
  assert.ok(angles.length >= 24 && angles.length <= 27);
  assert.ok(angles.slice(1).every((angle,index) => angle - angles[index] <= 5.2));
  assert.equal(h.timers.size,1);
  h.visibility(true);const count = angles.length;h.advance(1000);
  assert.equal(angles.length,count);assert.equal(h.timers.size,0);
  h.visibility(false);h.match([]);refresh();
  assert.equal(cleared,true);assert.equal(h.timers.size,0);
});

test('the animation clock has no timers without visible activity and releases the final timer', () => {
  const h = clockHarness();
  assert.equal(h.timers.size, 0);
  let frames = 0;
  h.runOnFrames('wave', () => frames++);
  h.advance(1000);
  assert.ok(frames >= 24 && frames <= 26);
  assert.equal(h.timers.size, 1);
  h.stopOnBeat('wave');
  assert.equal(h.timers.size, 0);
  const stopped = frames; h.advance(5000); assert.equal(frames, stopped);
});

test('leaving fullscreen cannot restart animation while the app is paused or hidden', () => {
  const h = clockHarness(); let ticks = 0;
  h.runOnBeat('clawd', () => ticks++);
  h.channels.fullscreen(true); h.channels.paused(true); h.visibility(true);
  const before = ticks;
  h.channels.fullscreen(false); h.advance(1000);
  assert.equal(ticks, before); assert.equal(h.timers.size, 0);
  h.channels.paused(false); h.advance(1000);
  assert.equal(ticks, before);
  h.visibility(false); h.advance(1000);
  assert.ok(ticks > before);
  assert.equal(h.timers.size, 1);
  assert.equal(h.document.documentElement.dataset.animationSuspended, 'false');
});

test('registering activity while hidden neither renders nor schedules a wakeup', () => {
  const h = clockHarness(); let ticks = 0;
  h.visibility(true);
  h.runOnBeat('agent', () => ticks++);
  h.runOnFrames('meter', () => ticks++);
  h.advance(5000);
  assert.equal(ticks, 0); assert.equal(h.timers.size, 0);
  h.visibility(false); h.advance(125);
  assert.ok(ticks > 0); assert.equal(h.timers.size, 1);
});

test('a timed effect that expires while suspended never resumes drawing', () => {
  const h = clockHarness(); let ticks = 0, stopped = 0;
  h.runOnBeat('brief', () => ticks++, { forMs: 400, onStop: () => stopped++ });
  h.visibility(true); h.advance(2000); h.visibility(false); h.advance(125);
  assert.equal(ticks, 1); assert.equal(stopped, 1); assert.equal(h.timers.size, 0);
});

test('reduced motion retires all animation subscriptions', () => {
  const h = clockHarness();
  h.runOnBeat('clawd', () => {}); h.runOnFrames('meter', () => {});
  h.document.documentElement.dataset.reduceMotion = 'true'; h.advance(125);
  assert.equal(h.timers.size, 0);
});

test('music progress responds to pause and hiding without a frame loop or geometry reads', () => {
  const syncs = []; let cancels = 0, visible = true, playing = true, reduced = false;
  const media = { title: 'Studio', duration: 240, position: 80 };
  const callbacks = {};
  const context = vm.createContext({
    isMotionReduced: () => reduced,
    createGlide: () => ({ sync: (value, options) => syncs.push({ value, options }), cancel: () => cancels++ }),
    MutationObserver: class { constructor(fn) { callbacks.motion = fn; } observe() {} },
    document: { documentElement: {}, addEventListener: (name, fn) => { callbacks[name] = fn; } },
  });
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/wave.js'), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  vm.runInContext(source + '\nglobalThis.createProgress=createWave;', context);
  const bar = { querySelector: () => ({ style: {} }), get clientWidth() { throw Error('Progress must not measure layout'); } };
  const progress = context.createProgress(bar, { getMedia: () => media, isPlaying: () => playing, isVisible: () => visible });
  progress.init(); assert.equal(syncs.length, 1); assert.equal(syncs[0].options.playing, true);
  playing = false; progress.refresh(); assert.equal(syncs.at(-1).options.playing, false);
  visible = false; callbacks.visibilitychange(); assert.equal(cancels, 1); assert.equal(syncs.length, 2);
  visible = true; reduced = true; callbacks.motion(); assert.equal(cancels, 2); assert.equal(syncs.length, 3);
});

test('notices.js does not run minute timer when closed and cancels on close/hide', () => {
  const timers = new Map();
  let nextTimer = 0;
  const docListeners = new Map();
  let fsHandler = null;
  let pausedHandler = null;
  const classes = new Set();
  const makeEl = () => ({
    hidden: false,
    inert: true,
    disabled: false,
    textContent: '',
    style: { setProperty() {}, removeProperty() {} },
    dataset: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
    },
    setAttribute() {},
    addEventListener() {},
    replaceChildren() {},
    focus() {},
    contains: () => false,
  });
  const bellEl = makeEl();
  const popEl = makeEl();
  const elements = {
    island: makeEl(),
    'notices-button': bellEl,
    'notices-count': makeEl(),
    notices: popEl,
    'notices-list': makeEl(),
    'notices-empty': makeEl(),
    'notices-clear': makeEl(),
    'status-dot': makeEl(),
    alert: makeEl(),
    'alert-icon': makeEl(),
    'alert-app-img': makeEl(),
    'alert-title': makeEl(),
    'alert-body': makeEl(),
    'alert-time': makeEl(),
  };
  let bellClick = null;
  bellEl.addEventListener = (type, fn) => { if (type === 'click') bellClick = fn; };

  const context = vm.createContext({
    $: (id) => elements[id] || makeEl(),
    animate: () => null,
    cssEasing: () => 'ease-out',
    setText: (el, t) => { el.textContent = t; },
    getMotionScale: () => 1,
    state: { isExpanded: true, shape: 'expanded', settings: { locale: 'es-ES' } },
    showAlert: () => {},
    updateShape: () => {},
    claimPanelPopover: () => {},
    releasePanelPopover: () => {},
    onPanelChange: () => {},
    onTabChange: () => {},
    document: {
      hidden: false,
      addEventListener: (t, fn) => docListeners.set(t, fn),
      createElement: () => makeEl(),
      createElementNS: () => makeEl(),
    },
    window: {
      notch: {
        notices: { onAdd: () => {}, onRemove: () => {}, clear: () => {} },
        onFullscreenChange: (fn) => { fsHandler = fn; },
        onPausedChange: (fn) => { pausedHandler = fn; },
      },
    },
    setTimeout: (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => timers.delete(id),
  });
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/notices.js'), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace(/^export /gm, '');
  vm.runInContext(source + '\nglobalThis.api = { initNotices, scheduleMinuteUpdate };', context);
  context.api.initNotices();
  assert.equal(timers.size, 0, 'initNotices must not start minute timer when closed');

  bellClick({ stopPropagation() {} });
  assert.equal(timers.size, 1, 'opening notices arms minute timer');

  docListeners.get('visibilitychange')();
  assert.equal(timers.size, 1);
  context.document.hidden = true;
  docListeners.get('visibilitychange')();
  assert.equal(timers.size, 0, 'document.hidden cancels minute timer');
  context.document.hidden = false;
  docListeners.get('visibilitychange')();
  assert.equal(timers.size, 1, 'returning visible restarts minute timer while open');

  fsHandler(true);
  assert.equal(timers.size, 0, 'fullscreen stops minute timer');
  fsHandler(false);
  assert.equal(timers.size, 1);

  pausedHandler(true);
  assert.equal(timers.size, 0, 'paused stops minute timer');
  pausedHandler(false);
  assert.equal(timers.size, 1);

  bellClick({ stopPropagation() {} });
  assert.equal(timers.size, 0, 'closing notices clears minute timer');
});

test('lyrics.js avoids synchronous offsetWidth reflow and skips completed/zero-span words in paintFill', () => {
  const lyricsSrc = fs.readFileSync(path.join(__dirname, '../renderer/modules/lyrics.js'), 'utf8');
  assert.doesNotMatch(lyricsSrc, /\.offsetWidth/, 'lyrics.js must not force reflow via offsetWidth');

  let frameCb = null;
  let clock = 1000;
  let fillWrites = 0;
  const makeWord = (text) => ({
    textContent: text,
    style: {
      setProperty(k, v) { if (k === '--fill') { fillWrites++; this._fill = v; } },
      removeProperty() {},
      translate: '',
    },
  });
  const wordA = makeWord('hola');
  const wordB = makeWord('mundo');
  const lineEl = {
    classList: { contains: () => false, toggle: () => {}, remove: () => {}, add: () => {} },
    style: { setProperty() {}, removeProperty() {} },
    dataset: {},
    querySelectorAll: () => [wordA, wordB],
  };
  const lyricsEl = { dataset: {}, classList: { toggle() {}, add() {}, remove() {} } };
  const linesEl = { replaceChildren() {}, classList: { toggle() {} }, style: { setProperty() {} } };
  const context = vm.createContext({
    $: (id) => ({ lyrics: lyricsEl, 'lyrics-viewport': { clientHeight: 200, scrollTop: 0 }, 'lyrics-lines': linesEl, 'lyrics-mode': { hidden: false }, 'lyrics-message-text': {}, 'lyrics-retry': { hidden: true } })[id] || {},
    animate: () => null,
    isMotionReduced: () => false,
    setText: () => {},
    SPRING: 'ease-out',
    state: { isExpanded: true, media: { title: 'Song', artist: 'Art', album: 'Alb', status: 'playing', rate: 1 }, settings: { lyricsVisible: true } },
    runOnFrames: (_name, fn) => { frameCb = fn; },
    stopOnBeat: () => { frameCb = null; },
    onPanelChange: () => {},
    getCurrentTab: () => 'music',
    onTabChange: () => {},
    getMediaPosition: () => 0,
    onMediaChange: () => {},
    seekTo: () => {},
    islandOnCanvas: () => false,
    onIslandCanvasChange: () => {},
    performance: { now: () => clock },
    document: { hidden: false, createElement: () => lineEl, addEventListener() {} },
    window: { notch: { lyrics: { onChange: () => {}, retry: () => {} } } },
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  const source = lyricsSrc.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  vm.runInContext(source + '\nglobalThis.api = { paintFill, setFillWords: (w) => { fillWords = w; } };', context);
  context.api.setFillWords([
    { element: wordA, from: 1000, to: 1000, fill: null, lift: null, done: false },
    { element: wordB, from: 2000, to: 3000, fill: null, lift: null, done: false },
  ]);
  context.api.paintFill(1000);
  assert.equal(wordA.style._fill, '114%', 'zero-span word completes cleanly without NaN');
  assert.equal(wordB.style._fill, '-14%', 'initial paint sets pre-start word once');
  const writesAfterInit = fillWrites;
  context.api.paintFill(1500);
  assert.equal(fillWrites, writesAfterInit, 'done word and pre-start word produce zero redundant --fill writes');
});

test('voice.js animates bars via GPU scaleY without inline height writes', () => {
  const voiceSrc = fs.readFileSync(path.join(__dirname, '../renderer/modules/voice.js'), 'utf8');
  assert.doesNotMatch(voiceSrc, /\.style\.height\s*=\s*['"]22px['"]/, 'voice.js must not write bar.style.height = 22px');
});

test('ai-quick.js coalesces container height measurement via rAF and skips redundant scrollHeight reads', () => {
  let rafQueue = [];
  let scrollReads = 0;
  let offsetReads = 0;
  const props = new Map();
  const makeNode = (h = 30) => ({
    hidden: false,
    style: {
      height: '',
      setProperty: (k, v) => props.set(k, v),
      removeProperty: (k) => props.delete(k),
    },
    dataset: {},
    classList: { contains: () => false },
    get offsetHeight() { offsetReads++; return h; },
    addEventListener() {},
    setAttribute() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  const islandEl = makeNode(200);
  const inputEl = {
    value: 'hola',
    style: { height: '' },
    get scrollHeight() { scrollReads++; return 42; },
    addEventListener() {},
  };
  const quickViewEl = makeNode(200);
  quickViewEl.querySelector = (sel) => ({ '.ai-input-head': makeNode(30), '.ai-quick-compose': makeNode(42), '.quick-options': makeNode(28) })[sel] || null;
  const elements = {
    island: islandEl,
    'ai-input-view': quickViewEl,
    'ai-quick-input': inputEl,
    'ai-quick-submit': makeNode(28),
    'ai-input-status': makeNode(24),
    'ai-calc-card': makeNode(40),
    'ai-screen-preview-wrap': makeNode(44),
  };
  elements['ai-input-status'].hidden = true;
  elements['ai-calc-card'].hidden = true;
  elements['ai-screen-preview-wrap'].hidden = true;

  const context = vm.createContext({
    $: (id) => elements[id] || null,
    shortModel: (x) => x || '',
    createMotionGroup: () => ({ play() {}, cancel() {} }),
    cssEasing: () => 'ease-out',
    getMotionScale: () => 1,
    state: { aiQuickOpen: true, shape: 'ai-input', settings: {} },
    setQuickAnswers() {},
    updateShape: () => {},
    onShapeChange: () => {},
    testLight: () => {},
    stopLightByName: () => {},
    syncQuickAiLight: () => {},
    runOnBeat: () => {},
    stopOnBeat: () => {},
    showComputerOutcome: () => {},
    clearComputerOutcome: () => {},
    evaluateQuickExpression: () => null,
    TRANSLATE_LANGUAGES: [],
    languageLabelByCode: () => 'es',
    createUndoHistory: () => ({ setValueProgrammatic() {}, applyAction: () => false }),
    createFocusKeeper: () => ({ hold() {}, stop() {} }),
    playClipboardMotion: () => {},
    initOcrCard: () => {}, showOcrCard: () => {}, hideOcrCard: () => {}, ocrCardCopyText: () => '', ocrCardTranslate: () => {}, ocrCardAsk: () => {}, ocrCardShowing: () => false,
    stopClipboardMotion: () => {},
    showPasteHandoff: () => {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => { rafQueue = []; },
    document: { hidden: false, addEventListener() {} },
    window: { notch: { aiQuick: { onShow() {}, onHide() {}, onEditAction() {} }, ocr: {}, chat: { onUpdate() {} } } },
    MutationObserver: class { observe() {} },
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/ai-quick.js'), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace(/^export /gm, '');
  vm.runInContext(source + '\nglobalThis.api = { initAiQuick, syncQuickInput };', context);
  context.api.initAiQuick();

  context.api.syncQuickInput();
  context.api.syncQuickInput();
  context.api.syncQuickInput();
  assert.equal(scrollReads, 1, 'repeated syncQuickInput with unchanged text skips scrollHeight reads');
  assert.equal(offsetReads, 0, 'offsetHeight reads are deferred into a single rAF pass');
  assert.equal(rafQueue.length, 1, 'multiple height syncs coalesce into one rAF');
  rafQueue.shift()();
  assert.ok(props.get('--ai-quick-h'), 'rAF pass writes --ai-quick-h');
});

test('ai-quick.js restores --ai-quick-h after ask -> translate -> ask and ask -> ocr -> ask with unchanged height', async () => {
  const { transientCue } = await import('../renderer/modules/transient-motion.js');
  let rafQueue = [];
  let cancelCount = 0;
  const props = new Map();
  const makeNode = (h = 30) => ({
    hidden: false,
    value: '',
    textContent: '',
    title: '',
    style: {
      height: '',
      setProperty: (k, v) => props.set(k, v),
      removeProperty: (k) => props.delete(k),
    },
    dataset: {},
    classList: { contains: () => false },
    get offsetHeight() { return h; },
    addEventListener() {},
    setAttribute() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  const islandEl = makeNode(200);
  const inputEl = {
    value: '',
    style: { height: '' },
    get scrollHeight() { return 38; },
    addEventListener() {},
    focus() {},
  };
  const quickViewEl = makeNode(200);
  quickViewEl.querySelector = (sel) => ({
    '.ai-input-head': makeNode(30),
    '.ai-quick-compose': makeNode(42),
    '.quick-options': makeNode(28),
  })[sel] || null;
  const elements = {
    island: islandEl,
    'ai-input-view': quickViewEl,
    'ai-quick-input': inputEl,
    'ai-quick-submit': makeNode(28),
    'ai-input-status': makeNode(24),
    'ai-calc-card': makeNode(40),
    'ai-screen-preview-wrap': makeNode(44),
    'ai-ask-pane': makeNode(100),
    'ai-translate-pane': makeNode(100),
    'ai-ocr-pane': makeNode(100),
  };
  elements['ai-input-status'].hidden = true;
  elements['ai-calc-card'].hidden = true;
  elements['ai-screen-preview-wrap'].hidden = true;
  elements['ai-translate-pane'].hidden = true;
  elements['ai-ocr-pane'].hidden = true;

  const context = vm.createContext({
    $: (id) => elements[id] || null,
    shortModel: (x) => x || '',
    createMotionGroup: () => ({ play() {}, cancel() {} }),
    transientCue,
    getMotionScale: () => 1,
    state: { aiQuickOpen: true, shape: 'ai-input', settings: {} },
    setQuickAnswers() {},
    updateShape: () => {},
    onShapeChange: () => {},
    testLight: () => {},
    stopLightByName: () => {},
    syncQuickAiLight: () => {},
    runOnBeat: () => {},
    stopOnBeat: () => {},
    showComputerOutcome: () => {},
    clearComputerOutcome: () => {},
    evaluateQuickExpression: () => null,
    TRANSLATE_LANGUAGES: [],
    languageLabelByCode: () => 'es',
    createUndoHistory: () => ({ setValueProgrammatic() {}, applyAction: () => false }),
    createFocusKeeper: () => ({ hold() {}, stop() {} }),
    playClipboardMotion: () => {},
    initOcrCard: () => {}, showOcrCard: () => {}, hideOcrCard: () => {}, ocrCardCopyText: () => '', ocrCardTranslate: () => {}, ocrCardAsk: () => {}, ocrCardShowing: () => false,
    stopClipboardMotion: () => {},
    showPasteHandoff: () => {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => { cancelCount++; rafQueue = []; },
    document: { hidden: false, addEventListener() {} },
    window: { notch: { aiQuick: { onShow() {}, onHide() {}, onEditAction() {}, cancelTranslate() {} }, ocr: {}, chat: { onUpdate() {} } } },
    MutationObserver: class { observe() {} },
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/ai-quick.js'), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace(/^export /gm, '');
  vm.runInContext(source + '\nglobalThis.api = { initAiQuick, syncQuickInput, setMode };', context);
  context.api.initAiQuick();

  const flushRaf = () => {
    while (rafQueue.length) rafQueue.shift()();
  };

  context.api.syncQuickInput();
  flushRaf();
  assert.equal(props.get('--ai-quick-h'), '168px');

  context.api.setMode('translate', { focus: false });
  assert.equal(props.has('--ai-quick-h'), false, 'translate mode clears --ai-quick-h');

  context.api.setMode('ask', { focus: false });
  flushRaf();
  assert.equal(props.get('--ai-quick-h'), '168px', 'ask -> translate -> ask restores --ai-quick-h');

  context.api.setMode('ocr', { focus: false });
  assert.equal(props.has('--ai-quick-h'), false, 'ocr mode clears --ai-quick-h');

  context.api.setMode('ask', { focus: false });
  flushRaf();
  assert.equal(props.get('--ai-quick-h'), '168px', 'ask -> ocr -> ask restores --ai-quick-h');

  // Also ensure switching away before rAF flushes cancels the pending ask rAF
  context.api.syncQuickInput({ forceMeasure: true });
  assert.ok(rafQueue.length >= 1);
  const cancelsBefore = cancelCount;
  context.api.setMode('translate', { focus: false });
  assert.ok(cancelCount > cancelsBefore, 'switching to translate cancels pending askHeightRaf');
});
