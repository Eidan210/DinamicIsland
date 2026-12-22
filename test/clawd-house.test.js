'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { validateSettings } = require('../main/config');

test('el reloj se activa en configuraciones antiguas y respeta el apagado explícito', () => {
  assert.equal(validateSettings({}).islandClock, true);
  assert.equal(validateSettings({ islandClock: false }).islandClock, false);
  assert.equal(validateSettings({ islandClock: 'false' }).islandClock, false);
  assert.equal(validateSettings({ islandStyle: 'attached' }).islandStyle, 'attached');
  assert.equal(validateSettings({ islandStyle: 'floating' }).islandStyle, 'floating');
  assert.equal(validateSettings({ islandStyle: 'desconocido' }).islandStyle, 'floating', 'un valor desconocido vuelve al estilo por defecto: flotante');
  assert.equal(validateSettings({ closedIslandContent: 'clock', islandClock: false }).closedIslandContent, 'clock');
  assert.equal(validateSettings({ closedIslandContent: 'date', islandClock: false }).closedIslandContent, 'date');
  assert.equal(validateSettings({ closedIslandContent: 'desconocido' }).closedIslandContent, 'auto');
});

function surfaces() {
  const calls = [];
  const state = { settings: { voiceLanguage: 'es' }, isExpanded: true, aiQuickOpen: false,
    win: { isDestroyed: () => false, focus: () => calls.push(['focus']), setIgnoreMouseEvents: value => calls.push(['mouse', value]) } };
  let helperReady = true;
  let modelAvailable = true;
  const precise = { folder: '' }; // carpeta con Parakeet, si se simula que está descargado
  const helperHandlers = {};
  const mocks = {
    electron: { app: { isPackaged: false }, clipboard: {}, shell: {} },
    './state': { state, ROOT_DIR: 'C:\\notch-test' },
    './bridge': { sendToRenderer: (...args) => calls.push(['renderer', ...args]) },
    './helper': { sendToHelper: command => calls.push(['helper', command]), getHelperStatus: () => helperReady ? 'ok' : 'starting', onHelperMessage: (name, callback) => { helperHandlers[name] = callback; } },
    './notices': { addNotice() {}, clearNotice() {} },
    './local-ai': { syncLocalAiSection: () => calls.push(['ia-local', state.aiQuickOpen]) },
    './speech-models': { MODELS: { parakeet: { folder: 'parakeet' } }, isComplete: (_model, folder) => folder === precise.folder, speaksLanguage: language => language !== 'ja' },
    './window': { setExpanded: (value, options) => { state.isExpanded = value; calls.push(['expanded', value, options]); }, giveFocusBack: () => calls.push(['restore-focus']) },
    'node:fs': { existsSync: () => modelAvailable, statSync: () => ({ size: 2 * 1024 * 1024 }) },
    'node:child_process': { execFileSync: () => 'Value REG_SZ Allow', execFile: (...args) => args.at(-1)(null, 'Value REG_SZ Allow') },
  };
  function load(file) {
    const module = { exports: {} };
    const source = fs.readFileSync(path.join(__dirname, '..', 'main', file), 'utf8');
    vm.runInNewContext(`(function(require,module,exports){${source}\n})`, { console: { warn() {} }, setTimeout: () => 1, clearTimeout() {}, process, Buffer })(name => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      return require(name);
    }, module, module.exports);
    return module.exports;
  }
  const voice = load('voice.js');
  mocks['./voice'] = voice;
  const quick = load('ai-quick.js');
  mocks['./ai-quick'] = quick;
  return { state, calls, voice, quick, helperHandlers, precise,
    setHelperReady: value => { helperReady = value; }, setModelAvailable: value => { modelAvailable = value; } };
}

test('IA rápida cierra el panel sin devolver el foco y una segunda apertura conserva la consulta', () => {
  const { state, calls, quick } = surfaces();
  quick.openAiQuick();
  assert.equal(state.isExpanded, false);
  assert.equal(state.aiQuickOpen, true);
  assert.equal(calls.filter(call => call[1] === 'ai:quick-show').length, 1);
  quick.openAiQuick();
  assert.equal(calls.filter(call => call[1] === 'ai:quick-show').length, 1);
  assert.ok(calls.filter(call => call[0] === 'expanded').every(call => call[2].restoreFocus === false));
  assert.ok(!calls.some(call => call[0] === 'restore-focus'));
  quick.openAiQuick({ prompt: 'Texto del dictado' });
  assert.equal(calls.findLast(call => call[1] === 'ai:quick-show')[2].prompt, 'Texto del dictado');
});

test('los accesos rápidos alternan IA y voz sin dejar dos superficies activas', () => {
  const { state, calls, voice, quick } = surfaces();
  quick.openAiQuick();
  calls.length = 0;
  assert.equal(voice.startVoice(), true);
  assert.equal(state.aiQuickOpen, false);
  assert.ok(calls.some(call => call[0] === 'ia-local' && call[1] === false), 'al cerrarse suelta el motor local');
  assert.equal(voice.getVoiceStatus().state, 'recording');
  assert.ok(!calls.some(call => call[0] === 'mouse' && call[1] === true), 'cambiar a voz conserva los botones interactivos');
  assert.equal(voice.startVoice(), false);
  assert.equal(calls.filter(call => call[0] === 'helper' && call[1].startsWith('voice start')).length, 1);
  assert.equal(voice.stopVoice(), true);
  assert.equal(voice.getVoiceStatus().state, 'transcribing');
  quick.openAiQuick();
  assert.equal(state.aiQuickOpen, true);
  assert.equal(voice.getVoiceStatus().state, 'idle');
  assert.ok(calls.some(call => call[1] === 'voice cancel'));
  assert.ok(!calls.some(call => call[0] === 'restore-focus'));
});

test('un fallo de preparación del dictado permite reintentar y expone su causa', () => {
  const { voice, calls, setHelperReady, setModelAvailable } = surfaces();
  setHelperReady(false);
  assert.equal(voice.startVoice(), false);
  assert.equal(calls.findLast(call => call[1] === 'voice:status')[2].error, 'helper_not_ready');
  assert.equal(voice.getVoiceStatus().helperReady, false);
  setHelperReady(true);
  setModelAvailable(false);
  assert.equal(voice.startVoice(), false);
  assert.equal(calls.findLast(call => call[1] === 'voice:status')[2].error, 'model_missing');
  setModelAvailable(true);
  assert.equal(voice.startVoice(), true);
});

test('el dictado usa el modelo preciso cuando está, y respeta el idioma y lo que elija la persona', () => {
  const { state, calls, voice, precise, setModelAvailable } = surfaces();
  const started = () => JSON.parse(calls.findLast(call => call[0] === 'helper' && call[1].startsWith('voice start'))[1].slice('voice start '.length));
  assert.equal(voice.dictationModel().engine, 'whisper', 'sin descargar nada sigue como siempre');

  precise.folder = path.join('C:\\notch-test', 'models', 'parakeet');
  assert.deepEqual({ ...voice.dictationModel() }, { engine: 'precise', path: precise.folder });
  assert.match(voice.resolveModelPath(), /ggml-base\.bin$/, 'los subtítulos y las reuniones siguen con Whisper');
  setModelAvailable(false);
  assert.equal(voice.startVoice(), true, 'con el preciso no hace falta Whisper');
  assert.equal(started().modelPath, precise.folder);
  voice.cancelVoice();
  setModelAvailable(true);

  state.settings.voiceLanguage = 'ja';
  assert.equal(voice.dictationModel().engine, 'whisper', 'Parakeet no habla japonés');
  state.settings.voiceLanguage = 'es';
  state.settings.voiceModelPath = 'D:\\modelos\\ggml-large.bin';
  assert.deepEqual({ ...voice.dictationModel() }, { engine: 'whisper', path: 'D:\\modelos\\ggml-large.bin' }, 'manda el modelo que eligió la persona');
});

test('una orden de Hey Michi sigue con el micrófono que ya estaba abierto; un dictado normal, no', () => {
  const { calls, voice, helperHandlers } = surfaces();
  voice.initVoice();
  const last = () => JSON.parse(calls.findLast(call => call[0] === 'helper' && call[1].startsWith('voice start'))[1].slice('voice start '.length));
  let heard = '';
  assert.equal(voice.captureCommand({ onTranscript: text => { heard = text; } }).ok, true);
  assert.equal(last().afterWake, true);
  helperHandlers.voice({ event: 'transcript', text: 'Eimichi, pon música.' });
  assert.equal(heard, 'Eimichi, pon música.');
  assert.equal(voice.startVoice(), true);
  assert.equal(last().afterWake, undefined);
});

test('el reloj compacto comparte el programador y duerme cuando no se muestra', () => {
  const state = { settings: { islandClock: true, locale: 'es-ES', hour12: false }, shape: 'mini', isExpanded: false };
  const elements = new Map(['date', 'clock-main', 'clock-seconds', 'island-clock'].map(id => [id, { setAttribute() {} }]));
  const root = { dataset: {} };
  const events = {};
  const timers = new Map();
  let timerId = 0;
  let panelChange, shapeChange, fullscreen, paused;
  let now = new Date(2026, 11, 2, 22, 15, 30, 250).getTime();
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/clock.js'), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  const { createClosedDateFormatter, getClosedIslandContent } = require('../renderer/modules/island-appearance.js');
  const context = vm.createContext({ state, Date: ClockDate, Intl, console,
    createClosedDateFormatter, getClosedIslandContent,
    $: id => elements.get(id), setText: (el, value) => { el.textContent = value; }, setRollingText: (el, value) => { el.textContent = value; }, capitalize: text => text,
    document: { hidden: false, documentElement: root, addEventListener: (name, fn) => { events[name] = fn; } },
    window: { notch: { onFullscreenChange: fn => { fullscreen = fn; }, onPausedChange: fn => { paused = fn; } } },
    onPanelChange: fn => { panelChange = fn; }, onShapeChange: fn => { shapeChange = fn; },
    setTimeout: (fn, delay) => { timers.set(++timerId, { fn, delay }); return timerId; }, clearTimeout: id => timers.delete(id),
  });
  vm.runInContext(`${source}\ninitClock(); applyClockSettings();`, context);
  assert.match(elements.get('island-clock').textContent, /^\d{2}:\d{2}$/);
  assert.equal(root.dataset.islandClock, 'true');
  assert.equal(timers.size, 1);
  state.settings.islandClock = false;
  vm.runInContext('applyClockSettings()', context);
  assert.equal(timers.size, 0);
  state.settings.closedIslandContent = 'clock';
  vm.runInContext('applyClockSettings()', context);
  assert.equal(timers.size, 1, 'la isla cerrada puede mostrar la hora aunque la píldora no la muestre');
  state.shape = 'pill'; shapeChange();
  assert.equal(timers.size, 0);
  state.settings.closedIslandContent = 'auto';
  state.isExpanded = true; panelChange();
  assert.equal(timers.size, 1);
  assert.ok([...timers.values()][0].delay <= 1005);
  state.isExpanded = false; state.settings.islandClock = true; state.shape = 'mini'; shapeChange();
  assert.equal(timers.size, 1);
  fullscreen(true); assert.equal(timers.size, 0);
  fullscreen(false); assert.equal(timers.size, 1);
  paused(true); assert.equal(timers.size, 0);
  paused(false); assert.equal(timers.size, 1);
  state.shape = 'ai-input'; shapeChange(); assert.equal(timers.size, 0);
  state.shape = 'mini'; shapeChange(); assert.equal(timers.size, 1);
  context.document.hidden = true; events.visibilitychange(); assert.equal(timers.size, 0);

  state.settings.locale = 'en-US';
  state.settings.closedIslandContent = 'date';
  vm.runInContext('applyClockSettings()', context);
  context.document.hidden = false;
  events.visibilitychange();
  const compact = elements.get('island-clock');
  assert.match(compact.textContent, /Wed.*Dec.*2/);
  assert.equal(compact.dateTime, '2026-12-02');
  assert.equal(timers.size, 1);
  const [[midnightId, midnightTimer]] = timers;
  assert.equal(midnightTimer.delay, new Date(2026, 11, 3).getTime() - now + 5);
  now = new Date(2026, 11, 3, 0, 0, 0, 5).getTime();
  timers.delete(midnightId);
  midnightTimer.fn();
  assert.match(compact.textContent, /Thu.*Dec.*3/);
  state.shape = 'pill'; shapeChange();
  assert.match(compact.textContent, /^\d{2}:\d{2}$/);
  state.shape = 'mini'; shapeChange();
  assert.match(compact.textContent, /Thu.*Dec.*3/);
});
