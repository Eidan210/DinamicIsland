const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const vm = require('node:vm');
const fs = require('node:fs');

function setup(isMainFrame = true) {
  const ipc = new EventEmitter(), errors = [];let api;
  const context = { process: { isMainFrame }, console: { error: (...args) => errors.push(args) }, require(name) {
    if (name !== 'electron') throw new Error(name);
    return { ipcRenderer: ipc, contextBridge: { exposeInMainWorld: (_name, value) => api = value }, webUtils: {} };
  } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../preload'), 'utf8'), context);
  return { ipc, api, errors };
}

test('Notch solo expone su puente de escritorio en el documento principal', () => {
  assert.ok(setup(true).api);
  assert.equal(setup(false).api, undefined);
});

test('muchos módulos comparten un listener IPC y todos reciben fullscreen y pausa', () => {
  const { ipc, api } = setup();const received = [], remove = [];
  for (let index = 0; index < 30; index++) remove.push(api.onFullscreenChange(value => received.push([index, value])));
  assert.equal(ipc.listenerCount('notch:fullscreen'), 1);
  ipc.emit('notch:fullscreen', {}, true);assert.equal(received.length, 30);assert.ok(received.every(entry => entry[1] === true));
  remove.forEach(unsubscribe => unsubscribe());assert.equal(ipc.listenerCount('notch:fullscreen'), 0);
  const stopped = api.onPausedChange(value => received.push(['paused', value]));ipc.emit('notch:paused', {}, true);assert.deepEqual(received.at(-1), ['paused', true]);stopped();
});
test('cancelar dos veces una suscripción no afecta a una nueva del mismo canal', () => {
  const { ipc, api } = setup();let received = 0;
  const old = api.onFullscreenChange(() => received++);old();
  const current = api.onFullscreenChange(() => received++);old();ipc.emit('notch:fullscreen', {}, false);
  assert.equal(received, 1);assert.equal(ipc.listenerCount('notch:fullscreen'), 1);current();
});
test('el fallo de un módulo no bloquea otros y no se entregan eventos a suscriptores cancelados', () => {
  const { ipc, api, errors } = setup();let received = 0;
  const stopBroken = api.onFullscreenChange(() => { throw new Error('módulo fallido'); });
  const stopValid = api.onFullscreenChange(() => received++);
  ipc.emit('notch:fullscreen', {}, true);assert.equal(received, 1);assert.equal(errors.length, 1);
  stopBroken();stopValid();ipc.emit('notch:fullscreen', {}, false);assert.equal(received, 1);
});
test('registrar la misma función dos veces mantiene cancelaciones independientes', () => {
  const { ipc, api } = setup();let received = 0;const handler = () => received++;
  const first = api.calls.onChange(handler), second = api.calls.onChange(handler);
  first();ipc.emit('calls:state', {}, { status: 'ringing' });assert.equal(received, 1);second();assert.equal(ipc.listenerCount('calls:state'), 0);
});

test('Blink memory guard pauses when hidden, fullscreen, paused, or idle collapsed and resumes on activity', () => {
  const ipc = new EventEmitter();
  ipc.send = () => {};
  let api = null;
  let allocatedKb = 80 * 1024;
  let clearCacheCalls = 0;
  let clock = 1_000_000;
  let nextTimerId = 0;
  const intervals = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const document = {
    hidden: false,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
  };
  const windowObj = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
  };
  const DateProxy = class extends Date {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  };
  const context = {
    console,
    Date: DateProxy,
    document,
    window: windowObj,
    process: { isMainFrame: true, getBlinkMemoryInfo: () => ({ allocated: allocatedKb }) },
    setInterval(fn, ms) {
      const id = ++nextTimerId;
      intervals.set(id, { fn, ms, unref() {} });
      return id;
    },
    clearInterval(id) { intervals.delete(id); },
    require(name) {
      if (name !== 'electron') throw new Error(name);
      return {
        ipcRenderer: ipc,
        contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
        webUtils: {},
        webFrame: { clearCache: () => { clearCacheCalls++; } },
      };
    },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../preload'), 'utf8'), context);

  // Active initially -> 1 interval
  assert.equal(intervals.size, 1);
  const firstTick = [...intervals.values()][0].fn;
  firstTick();
  assert.equal(clearCacheCalls, 1);

  // Hidden -> clears interval & flushes cache
  document.hidden = true;
  for (const fn of docListeners.get('visibilitychange') || []) fn();
  assert.equal(intervals.size, 0);
  assert.equal(clearCacheCalls, 2);

  // Visible again -> restarts interval
  document.hidden = false;
  for (const fn of docListeners.get('visibilitychange') || []) fn();
  assert.equal(intervals.size, 1);

  // Subscribe to lifecycle channels via exposed API (no extra ipcRenderer listeners)
  const offExp = api.onExpandedChange(() => {});
  const offFs = api.onFullscreenChange(() => {});
  const offPaused = api.onPausedChange(() => {});
  const offSleep = api.clawd.onSleepChange(() => {});
  assert.equal(ipc.listenerCount('notch:fullscreen'), 1);

  // Fullscreen stops timer; exiting restores it
  ipc.emit('notch:fullscreen', {}, true);
  assert.equal(intervals.size, 0);
  ipc.emit('notch:fullscreen', {}, false);
  assert.equal(intervals.size, 1);

  // Paused stops timer; unpausing restores it
  ipc.emit('notch:paused', {}, true);
  assert.equal(intervals.size, 0);
  ipc.emit('notch:paused', {}, false);
  assert.equal(intervals.size, 1);

  // Idle collapsed + sleeping stops timer; expanding resumes it
  ipc.emit('notch:expanded', {}, false);
  ipc.emit('clawd:sleep', {}, true);
  assert.equal(intervals.size, 0);
  ipc.emit('clawd:sleep', {}, false);
  clock += 61_000;
  [...intervals.values()][0].fn();
  assert.equal(intervals.size, 0);

  // Activity resumes guard
  api.expand();
  assert.equal(intervals.size, 1);

  // Cleanup on unsubscribe leaves zero IPC listeners
  offExp(); offFs(); offPaused(); offSleep();
  assert.equal(ipc.listenerCount('notch:fullscreen'), 0);
  assert.equal(ipc.listenerCount('notch:paused'), 0);
  assert.equal(ipc.listenerCount('notch:expanded'), 0);
  assert.equal(ipc.listenerCount('clawd:sleep'), 0);
});

test('main/config.js stopConfigWatcher closes FSWatcher, handles watcher error, and cancels debounce timer', () => {
  const path = require('node:path');
  const timers = new Map();
  let nextTimer = 0;
  const watchers = [];
  let changes = 0;

  const fakeFs = {
    mkdirSync() {},
    watch(_dir, listener) {
      const w = new EventEmitter();
      w.closed = false;
      w.listener = listener;
      w.close = () => { w.closed = true; };
      watchers.push(w);
      return w;
    },
  };
  const mod = { exports: {} };
  const context = {
    module: mod,
    exports: mod.exports,
    console: { warn() {} },
    setTimeout(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    require(id) {
      if (id === 'electron') return { app: { getPath: () => 'C:\\mock' } };
      if (id === 'node:path') return path;
      if (id === 'node:fs') return fakeFs;
      if (id === './state') return { ROOT_DIR: 'C:\\mock', PAGES: ['home'] };
      if (id === './notices') return { addNotice() {}, clearNotice() {} };
      throw new Error(`Unexpected require: ${id}`);
    },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../main/config'), 'utf8'), context);
  const { watchConfigFolder, stopConfigWatcher } = mod.exports;

  watchConfigFolder(() => { changes++; });
  assert.equal(watchers.length, 1);
  watchers[0].listener('change', 'settings.json');
  assert.equal(timers.size, 1);
  assert.doesNotThrow(() => watchers[0].emit('error', new Error('EPERM')));
  assert.equal(watchers[0].closed, true);
  assert.equal(timers.size, 0);

  watchConfigFolder(() => { changes++; });
  assert.equal(watchers.length, 2);
  watchers[1].listener('change', 'links.json');
  assert.equal(timers.size, 1);
  stopConfigWatcher();
  assert.equal(watchers[1].closed, true);
  assert.equal(timers.size, 0);
  assert.equal(changes, 0);
});

test('main/water.js removes droplet emoji from reminder notice and stopWater clears active timer', async () => {
  const path = require('node:path');
  const powerMonitor = new EventEmitter();
  const notices = [];
  const timers = new Map();
  let nextTimer = 0;

  const mod = { exports: {} };
  const context = {
    module: mod,
    exports: mod.exports,
    console: { warn() {} },
    process: { env: {} },
    setTimeout(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    require(id) {
      if (id === 'electron') return { app: { getPath: () => 'C:\\mock-water' }, powerMonitor };
      if (id === 'node:path') return path;
      if (id === 'node:fs') return { promises: { readFile: async () => { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }, mkdir: async () => {}, writeFile: async () => {}, rename: async () => {} } };
      if (id === './bridge') return { sendToRenderer() {} };
      if (id === './notices') return { addNotice: (n) => notices.push(n), clearNotice() {} };
      if (id === './config') return { stripBom: (s) => s };
      throw new Error(`Unexpected require: ${id}`);
    },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../main/water'), 'utf8'), context);
  const { initWater, loadWater, stopWater } = mod.exports;

  initWater();
  await loadWater();
  assert.equal(powerMonitor.listenerCount('resume'), 1);
  // Trigger scheduled reminder directly to verify title
  const scheduled = [...timers.values()][0];
  assert.ok(scheduled, 'initWater/loadWater should schedule a reminder timer');
  scheduled.fn();
  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Hora de tomar agua');
  assert.ok(!notices[0].title.includes('💧'));

  stopWater();
  stopWater();
  assert.equal(timers.size, 0);
  assert.equal(powerMonitor.listenerCount('resume'), 0);
});
