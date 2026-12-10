const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Isolate the presentation model from Electron. The formatter exposes the
// remaining milliseconds so these checks exercise clock semantics, not styling.
const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/live-activities.js'), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
const context = vm.createContext({ formatCountdown: ms => String(ms), Date });
vm.runInContext(source + '\nglobalThis.describe = describeActivities;', context);
const snapshot = () => ({
  media: { available: 'ok', status: 'none', title: '', artist: '' },
  pomodoro: { status: 'idle', remainingMs: 1500000, endsAt: null, phase: 'focus' },
  ai: { sessions: [], pending: [] },
});

test('idle, ended tracks and completed sessions leave the subtitle free', () => {
  const state = snapshot();
  state.media = { status: 'none', title: 'Previous song' };
  state.ai.sessions = [{ status: 'done' }, { status: 'error' }];
  state.pomodoro.status = 'finished';
  assert.deepEqual(Object.keys(context.describe(state)), []);
});

test('simultaneous music, focus and agent work stay independently reachable', () => {
  const state = snapshot();
  state.media = { available: 'ok', status: 'playing', title: 'Song', artist: 'Artist' };
  state.pomodoro = { status: 'running', remainingMs: 90000, endsAt: 17000, phase: 'focus' };
  state.ai.sessions = [{ status: 'working' }, { status: 'waiting' }, { status: 'done' }];
  const before = JSON.stringify(state);
  const activities = context.describe(state, 10000);
  assert.deepEqual(Object.keys(activities), ['music', 'focus', 'ai']);
  assert.equal(activities.focus.label, '7000');
  assert.equal(activities.music.description, 'Sonando: Song · Artist');
  assert.equal(activities.ai.label, 'IA · 2');
  assert.equal(JSON.stringify(state), before);
});

test('pausing freezes the deadline and visibly identifies paused work', () => {
  const state = snapshot();
  state.media = { available: 'ok', status: 'paused', title: 'Song' };
  state.pomodoro = { status: 'paused', remainingMs: 25000, endsAt: 1, phase: 'break' };
  const activities = context.describe(state, 10000);
  assert.equal(activities.focus.label, '25000');
  assert.equal(activities.focus.status, 'paused');
  assert.equal(activities.focus.phase, 'break');
  assert.match(activities.focus.description, /Descanso en pausa/);
  assert.equal(activities.music.status, 'paused');
  assert.equal(activities.music.label, 'Song');
});

test('late or malformed timer snapshots never show negative or NaN time', () => {
  const state = snapshot();
  state.pomodoro = { status: 'running', endsAt: 1000, remainingMs: 5000 };
  assert.equal(context.describe(state, 2000).focus.label, '0');
  state.pomodoro.endsAt = null;
  state.pomodoro.remainingMs = NaN;
  assert.equal(context.describe(state, 2000).focus.label, '0');
});

test('a pending decision is visible even before its session arrives', () => {
  const state = snapshot();
  state.ai.pending = [{ id: 'one' }, { id: 'two' }];
  assert.equal(context.describe(state).ai.status, 'attention');
  assert.equal(context.describe(state).ai.label, 'Revisar · 2');
  state.ai.sessions = [{ status: 'working' }];
  state.ai.pending = [];
  assert.equal(context.describe(state).ai.status, 'running');
});

test('each activity preference takes effect while pending decisions stay visible', () => {
  const state = snapshot();
  state.media = { available: 'ok', status: 'playing', title: 'Song' };
  state.pomodoro.status = 'paused';
  state.ai.sessions = [{ status: 'working' }];

  for (const activity of ['music', 'focus', 'ai']) {
    state.settings = { [`${activity}Activity`]: false };
    assert.deepEqual(Object.keys(context.describe(state)), ['music', 'focus', 'ai'].filter(name => name !== activity));
  }

  state.settings = { musicActivity: false, focusActivity: false, aiActivity: false };
  assert.deepEqual(Object.keys(context.describe(state)), []);
  state.ai.pending = [{ id: 'choice' }];
  assert.deepEqual(Object.keys(context.describe(state)), ['ai']);
  assert.equal(context.describe(state).ai.status, 'attention');
});

test('waiting agents remain available without pretending to be working', () => {
  const state = snapshot();
  state.ai.sessions = [{ status: 'waiting' }];
  assert.equal(context.describe(state).ai.status, 'paused');
  assert.equal(context.describe(state).ai.label, 'En espera');
  state.media.status = 'playing';
  assert.equal(context.describe(state).music, undefined);
});

test('losing the media service does not present its cached track as live', () => {
  const state = snapshot();
  state.media = { available: 'error', status: 'playing', title: 'Stale track' };
  assert.equal(context.describe(state).music, undefined);
});
