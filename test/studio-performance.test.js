'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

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
