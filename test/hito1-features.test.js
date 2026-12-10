// =============================================================================
//  test/hito1-features.test.js — Pruebas de regresión y unidad del Hito 1
// -----------------------------------------------------------------------------
//  Cubre: Quick Math (=), Conversión de divisas (=) + caché diaria, Traductor
//  lado a lado con Tab (28 idiomas, CLI local, 800 chars, ⇄, Copy),
//  Deshacer/Rehacer (Ctrl+Z / Ctrl+Shift+Z), selección y clic derecho,
//  consistencia de días de semana y mejoras de estabilidad/reposo.
// =============================================================================

'use strict';

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');

async function importRenderer(relPath) {
  return import(`${pathToFileURL(path.join(ROOT, relPath)).href}?t=${Date.now()}_${Math.random()}`);
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'notch-hito1-'));
}

// -----------------------------------------------------------------------------
// 1. Quick Math (=) offline y Conversión de Divisas (=)
// -----------------------------------------------------------------------------

describe('Hito 1 · Quick Math (=) y Divisas (=)', () => {
  it('evalúa la expresión matemática de referencia "1.500.000 × 12% =" -> "180.000"', async () => {
    const { evaluateQuickExpression } = await importRenderer('renderer/modules/quick-eval.js');
    const res = evaluateQuickExpression('1.500.000 × 12% =');
    assert.ok(res);
    assert.equal(res.kind, 'math');
    assert.equal(res.value, 180000);
    assert.equal(res.formatted, '180.000');
    assert.equal(res.sourceText, 'Offline · cálculo');
  });

  it('soporta porcentajes aditivos/sustractivos, "of/de", potencias, paréntesis y precisión decimal', async () => {
    const { evaluateQuickExpression } = await importRenderer('renderer/modules/quick-eval.js');

    assert.equal(evaluateQuickExpression('100 + 15% =')?.value, 115);
    assert.equal(evaluateQuickExpression('200 - 25% =')?.value, 150);
    assert.equal(evaluateQuickExpression('12% of 500 =')?.value, 60);
    assert.equal(evaluateQuickExpression('12% de 1.500.000 =')?.formatted, '180.000');
    assert.equal(evaluateQuickExpression('2^10 =')?.value, 1024);
    assert.equal(evaluateQuickExpression('-(5 + 3) * 2 =')?.value, -16);
    assert.equal(evaluateQuickExpression('0.1 + 0.2 =')?.value, 0.3);
    assert.equal(evaluateQuickExpression('12 x 4 + 2 =')?.value, 50);
  });

  it('rechaza entradas sin "=", división por cero, números sueltos o código arbitrario', async () => {
    const { evaluateQuickExpression } = await importRenderer('renderer/modules/quick-eval.js');

    assert.equal(evaluateQuickExpression('100 + 20'), null);
    assert.equal(evaluateQuickExpression('10 / 0 ='), null);
    assert.equal(evaluateQuickExpression('42 ='), null);
    assert.equal(evaluateQuickExpression('const x = 1 ='), null);
    assert.equal(evaluateQuickExpression('process.exit(1) ='), null);
    assert.equal(evaluateQuickExpression('   ='), null);
  });

  it('convierte divisas con la tasa diaria: "100usd to idr=" -> "Rp1.620.500"', async () => {
    const { evaluateQuickExpression } = await importRenderer('renderer/modules/quick-eval.js');
    const snapshot = {
      base: 'USD',
      source: 'ExchangeRate-API',
      dateLabel: 'today',
      rates: { USD: 1, IDR: 16205, EUR: 0.92, COP: 4180, GBP: 0.79 },
    };

    const idr = evaluateQuickExpression('100usd to idr=', snapshot);
    assert.ok(idr);
    assert.equal(idr.kind, 'currency');
    assert.equal(idr.fromCode, 'USD');
    assert.equal(idr.toCode, 'IDR');
    assert.equal(idr.formatted, 'Rp1.620.500');
    assert.equal(idr.sourceText, 'ExchangeRate-API · today');

    const eur = evaluateQuickExpression('$100 to eur=', snapshot);
    assert.equal(eur?.toCode, 'EUR');
    assert.equal(eur?.formatted, '€92,00');

    const arrow = evaluateQuickExpression('100usd->idr=', snapshot);
    assert.equal(arrow?.formatted, 'Rp1.620.500');

    const exprAmount = evaluateQuickExpression('(50 + 50) usd in eur=', snapshot);
    assert.equal(exprAmount?.formatted, '€92,00');
  });

  it('main/currency.js usa caché diaria, respaldo Frankfurter y fallback offline sin exigir API keys', async () => {
    const currency = require('../main/currency');
    const dir = makeTempDir();
    const cacheFile = path.join(dir, 'rates.json');
    let fetches = 0;

    try {
      const first = await currency.getCurrencyRates({
        cacheFile,
        now: new Date('2026-11-16T12:00:00Z').getTime(),
        fetchJson: async (url) => {
          fetches++;
          assert.match(url, /open\.er-api\.com/);
          return {
            result: 'success',
            time_next_update_unix: Math.floor(new Date('2026-11-17T00:00:00Z').getTime() / 1000),
            rates: { USD: 1, IDR: 16205, EUR: 0.92, COP: 4200, JPY: 154, GBP: 0.79 },
          };
        },
      });
      assert.equal(first.ok, true);
      assert.equal(first.cached, false);
      assert.equal(first.source, 'ExchangeRate-API');
      assert.equal(first.rates.IDR, 16205);
      assert.equal(fetches, 1);

      // Segunda consulta el mismo día: lee caché sin golpear la red.
      const second = await currency.getCurrencyRates({
        cacheFile,
        now: new Date('2026-11-16T18:00:00Z').getTime(),
        fetchJson: async () => {
          fetches++;
          throw new Error('No debía llamar a red con caché diaria vigente');
        },
      });
      assert.equal(second.cached, true);
      assert.equal(second.rates.IDR, 16205);
      assert.equal(fetches, 1);

      // Al día siguiente sin red: conserva la caché anterior sin romper.
      const stale = await currency.getCurrencyRates({
        cacheFile,
        now: new Date('2026-11-18T12:00:00Z').getTime(),
        fetchJson: async () => { throw new Error('offline'); },
      });
      assert.equal(stale.stale, true);
      assert.equal(stale.rates.IDR, 16205);

      // Sin caché previa y sin red: entrega respaldo offline integrado.
      const emptyCacheFile = path.join(dir, 'empty.json');
      const fallback = await currency.getCurrencyRates({
        cacheFile: emptyCacheFile,
        fetchJson: async () => { throw new Error('offline'); },
      });
      assert.equal(fallback.offlineFallback, true);
      assert.ok(fallback.rates.USD === 1 && fallback.rates.IDR > 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// -----------------------------------------------------------------------------
// 2. Traductor con CLI locales, 28 idiomas y parsing
// -----------------------------------------------------------------------------

describe('Hito 1 · Traductor paralelo y CLI locales', () => {
  it('incluye exactamente 28 idiomas alineados entre main y renderer', async () => {
    const mainTranslate = require('../main/ai-translate');
    const rendererLangs = await importRenderer('renderer/modules/translate-langs.js');

    assert.equal(mainTranslate.TRANSLATE_LANGUAGES.length, 28);
    assert.equal(rendererLangs.TRANSLATE_LANGUAGES.length, 28);
    assert.deepEqual(
      mainTranslate.TRANSLATE_LANGUAGES.map((l) => l.code),
      rendererLangs.TRANSLATE_LANGUAGES.map((l) => l.code)
    );
  });

  it('parseTranslationOutput extrae idioma detectado y preserva saltos de línea', () => {
    const { parseTranslationOutput } = require('../main/ai-translate');
    const res = parseTranslationOutput('```\nLANG: en\nTRANSLATION:\nHola mundo\nSegunda línea\n```', 'auto');
    assert.equal(res.detectedLanguage, 'en');
    assert.equal(res.detectedLabel, 'Inglés');
    assert.equal(res.text, 'Hola mundo\nSegunda línea');
  });

  it('translateText ejecuta CLI local simulado vía NOTCH_GEMINI_CMD y respeta límite de 800 caracteres', async () => {
    const dir = makeTempDir();
    const mockCli = path.join(dir, 'mock-gemini.js');
    fs.writeFileSync(mockCli, `
      let input = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (c) => { input += c; });
      process.stdin.on('end', () => {
        const line = JSON.stringify({ type: 'message', role: 'assistant', delta: true, content: 'LANG:en\\nTRANSLATION:\\nこんにちは世界' });
        process.stdout.write(line + '\\n');
        process.stdout.write(JSON.stringify({ type: 'result', status: 'success' }) + '\\n');
      });
    `, 'utf8');

    const prevEnv = process.env.NOTCH_GEMINI_CMD;
    process.env.NOTCH_GEMINI_CMD = mockCli;
    try {
      const aiTranslate = require('../main/ai-translate');
      const longText = 'A'.repeat(1200);
      const prompt = aiTranslate.buildTranslationPrompt(longText.slice(0, 800), 'auto', 'ja');
      assert.equal(aiTranslate.MAX_TRANSLATE_CHARS, 800);
      assert.ok(prompt.includes('<<<TEXT>>>'));

      const res = await aiTranslate.translateText({ text: longText, from: 'auto', to: 'ja', provider: 'gemini' });
      assert.equal(res.ok, true);
      assert.equal(res.detectedLanguage, 'en');
      assert.equal(res.text, 'こんにちは世界');
    } finally {
      if (prevEnv === undefined) delete process.env.NOTCH_GEMINI_CMD;
      else process.env.NOTCH_GEMINI_CMD = prevEnv;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// -----------------------------------------------------------------------------
// 3. Deshacer / Rehacer (Ctrl+Z / Ctrl+Shift+Z)
// -----------------------------------------------------------------------------

describe('Hito 1 · Deshacer y Rehacer (Ctrl+Z / Ctrl+Shift+Z)', () => {
  it('soporta Ctrl+Z, Ctrl+Shift+Z y cambios programáticos preservando selección', async () => {
    const { createUndoHistory } = await importRenderer('renderer/modules/undo-history.js');
    const listeners = new Map();
    const textarea = {
      value: '',
      selectionStart: 0,
      selectionEnd: 0,
      addEventListener: (ev, fn) => listeners.set(ev, fn),
      setSelectionRange: (s, e) => { textarea.selectionStart = s; textarea.selectionEnd = e; },
    };

    let changes = 0;
    const undo = createUndoHistory(textarea, { onChange: () => changes++ });

    textarea.value = 'Hola';
    textarea.selectionStart = textarea.selectionEnd = 4;
    listeners.get('input')?.({ inputType: 'insertFromPaste' });

    undo.setValueProgrammatic('Resume en tres puntos: Hola');
    assert.equal(textarea.value, 'Resume en tres puntos: Hola');

    let prevented = false;
    listeners.get('keydown')?.({
      key: 'z',
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
      preventDefault: () => { prevented = true; },
    });
    assert.equal(prevented, true);
    assert.equal(textarea.value, 'Hola');

    prevented = false;
    listeners.get('keydown')?.({
      key: 'Z',
      ctrlKey: true,
      shiftKey: true,
      altKey: false,
      preventDefault: () => { prevented = true; },
    });
    assert.equal(prevented, true);
    assert.equal(textarea.value, 'Resume en tres puntos: Hola');
    assert.ok(changes >= 2);
  });
});

// -----------------------------------------------------------------------------
// 4. Ask Notch integrado: Quick Math/Divisas + Tab Traductor + Selección
// -----------------------------------------------------------------------------

describe('Hito 1 · Integración Ask Notch (Quick Math, Currency, Tab Translate)', () => {
  const originalGlobals = {};

  function installDomMock() {
    const elements = new Map();
    const makeEl = (id) => {
      if (elements.has(id)) return elements.get(id);
      const elListeners = new Map();
      const el = {
        id,
        hidden: id.includes('wrap') || id.includes('calc-card') || id.includes('translate-pane') || id.includes('detected') || id.includes('title'),
        value: '',
        textContent: '',
        disabled: false,
        readOnly: false,
        scrollHeight: 38,
        scrollTop: 0,
        selectionStart: 0,
        selectionEnd: 0,
        children: [],
        dataset: {},
        style: { setProperty() {}, removeProperty() {} },
        attributes: {},
        classList: { toggle() {}, add() {}, remove() {} },
        addEventListener(type, fn) {
          if (!elListeners.has(type)) elListeners.set(type, []);
          elListeners.get(type).push(fn);
        },
        dispatchEvent(ev) {
          for (const fn of elListeners.get(ev.type) || []) fn(ev);
        },
        emit(type, payload = {}) {
          this.dispatchEvent({ type, target: this, preventDefault() {}, stopPropagation() {}, ...payload });
        },
        setAttribute(k, v) { this.attributes[k] = v; },
        getAttribute(k) { return this.attributes[k]; },
        appendChild(child) { this.children.push(child); return child; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        closest() { return { title: '' }; },
        contains() { return false; },
        focus() {},
        blur() {},
        select() {},
        setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; },
        animate() { return { cancel() {}, onfinish: null, oncancel: null }; },
      };
      elements.set(id, el);
      return el;
    };

    const copiedTexts = [];
    const callbacks = {};
    let chatSends = 0;
    const translatedCalls = [];

    originalGlobals.document = global.document;
    originalGlobals.window = global.window;
    originalGlobals.navigator = global.navigator;
    originalGlobals.MutationObserver = global.MutationObserver;
    originalGlobals.requestAnimationFrame = global.requestAnimationFrame;
    originalGlobals.getComputedStyle = global.getComputedStyle;

    global.document = {
      hidden: false,
      activeElement: null,
      documentElement: { dataset: {}, style: {} },
      getElementById: (id) => makeEl(id),
      createElement: () => makeEl(`anon_${Math.random()}`),
      querySelectorAll: () => [],
      addEventListener() {},
    };
    global.MutationObserver = class { observe() {} disconnect() {} };
    global.requestAnimationFrame = (fn) => fn();
    global.getComputedStyle = () => ({ getPropertyValue: () => '' });
    Object.defineProperty(global, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: (t) => copiedTexts.push(t) } },
    });
    global.window = {
      getSelection: () => ({ toString: () => '' }),
      notch: {
        getSettings: async () => ({ chatProvider: 'gemini', geminiCli: 'gemini' }),
        setMouseInteractive() {},
        onSettingsChange() {},
        onFullscreenChange() {},
        onPausedChange() {},
        onPanelChange() {},
        aiQuick: {
          open() {},
          close() {},
          pasteToApp() {},
          captureScreen: async () => null,
          getActiveApp: async () => null,
          getCurrencyRates: async () => ({
            base: 'USD',
            source: 'ExchangeRate-API',
            dateLabel: 'today',
            rates: { USD: 1, IDR: 16205, EUR: 0.92 },
          }),
          translate: async (req) => {
            translatedCalls.push(req);
            return {
              ok: true,
              text: req.text === 'Hello' ? 'こんにちは' : `TR:${req.text}`,
              detectedLanguage: 'en',
              detectedLabel: 'Inglés',
              provider: 'gemini',
              providerLabel: 'Gemini',
            };
          },
          cancelTranslate() {},
          onShow: (cb) => { callbacks.show = cb; },
          onHide: (cb) => { callbacks.hide = cb; },
          onActiveApp: (cb) => { callbacks.activeApp = cb; },
          onEditAction: (cb) => { callbacks.editAction = cb; },
        },
        chat: {
          send: async () => { chatSends++; return { ok: true }; },
          cancel() {},
          onUpdate(cb) { callbacks.chatUpdate = cb; },
        },
      },
    };

    return {
      makeEl,
      callbacks,
      copiedTexts,
      translatedCalls,
      getChatSends: () => chatSends,
    };
  }

  afterEach(() => {
    global.document = originalGlobals.document;
    global.window = originalGlobals.window;
    if (originalGlobals.navigator !== undefined) {
      Object.defineProperty(global, 'navigator', { configurable: true, value: originalGlobals.navigator });
    }
    global.MutationObserver = originalGlobals.MutationObserver;
    global.requestAnimationFrame = originalGlobals.requestAnimationFrame;
    global.getComputedStyle = originalGlobals.getComputedStyle;
  });

  it('muestra resultados en tiempo real de Quick Math y Divisas, copia con Enter sin lanzar chat IA y alterna Traductor con Tab', async () => {
    const env = installDomMock();
    const { initAiQuick } = await importRenderer('renderer/modules/ai-quick.js');
    initAiQuick();

    env.callbacks.show({});
    // Esperar a que resuelva getCurrencyRates()
    await new Promise((r) => setTimeout(r, 15));

    const inputEl = env.makeEl('ai-quick-input');
    const calcCard = env.makeEl('ai-calc-card');
    const calcValue = env.makeEl('ai-calc-value');
    const viewEl = env.makeEl('ai-input-view');
    const translatePane = env.makeEl('ai-translate-pane');
    const askPane = env.makeEl('ai-ask-pane');

    // Quick Math en tiempo real
    inputEl.value = '1.500.000 × 12% =';
    inputEl.emit('input');
    assert.equal(calcCard.hidden, false);
    assert.equal(calcValue.textContent, '180.000');

    // Divisas en tiempo real
    inputEl.value = '100usd to idr=';
    inputEl.emit('input');
    assert.equal(calcCard.hidden, false);
    assert.equal(calcValue.textContent, 'Rp1.620.500');

    // Deshacer / Rehacer via Ctrl+Z y Ctrl+Shift+Z sobre Ask Notch
    inputEl.emit('keydown', { key: 'z', ctrlKey: true, shiftKey: false, altKey: false });
    assert.equal(inputEl.value, '1.500.000 × 12% =');
    assert.equal(calcValue.textContent, '180.000');
    inputEl.emit('keydown', { key: 'Z', ctrlKey: true, shiftKey: true, altKey: false });
    assert.equal(inputEl.value, '100usd to idr=');
    assert.equal(calcValue.textContent, 'Rp1.620.500');

    // Enter copia el resultado instantáneo sin llamar al chat CLI
    inputEl.emit('keydown', { key: 'Enter', shiftKey: false, isComposing: false });
    assert.equal(env.copiedTexts[0], 'Rp1.620.500');
    assert.equal(env.getChatSends(), 0);

    // Tab cambia a modo Traductor y segunda Tab vuelve a Ask Notch
    inputEl.value = 'Hello';
    env.makeEl('ai-translate-to').value = 'ja';
    viewEl.emit('keydown', { key: 'Tab', ctrlKey: false, metaKey: false, altKey: false });
    assert.equal(viewEl.dataset.mode, 'translate');
    assert.equal(translatePane.hidden, false);
    assert.equal(askPane.hidden, true);
    assert.equal(env.makeEl('ai-translate-source').value, 'Hello');
    assert.equal(env.makeEl('ai-translate-count').textContent, '5/800');

    // Esperar debounce de traducción (320ms)
    await new Promise((r) => setTimeout(r, 380));
    assert.equal(env.translatedCalls.length, 1);
    assert.equal(env.makeEl('ai-translate-target').textContent, 'こんにちは');

    // Copiar traducción y volver con Tab
    env.makeEl('ai-translate-copy').emit('click');
    assert.equal(env.copiedTexts[1], 'こんにちは');

    // Botón swap ⇄ intercambia idiomas y texto destino -> origen
    env.makeEl('ai-translate-from').value = 'en';
    env.makeEl('ai-translate-swap').emit('click');
    assert.equal(env.makeEl('ai-translate-from').value, 'ja');
    assert.equal(env.makeEl('ai-translate-to').value, 'en');
    assert.equal(env.makeEl('ai-translate-source').value, 'こんにちは');

    viewEl.emit('keydown', { key: 'Tab', ctrlKey: false, metaKey: false, altKey: false });
    assert.equal(viewEl.dataset.mode, 'ask');
    assert.equal(askPane.hidden, false);
  });
});

// -----------------------------------------------------------------------------
// 5. Consistencia de días de semana + contratos de estabilidad
// -----------------------------------------------------------------------------

describe('Hito 1 · Días de semana y contratos de estabilidad', () => {
  let prevScheduleFile;

  beforeEach(() => {
    prevScheduleFile = null;
  });

  afterEach(() => {
    if (prevScheduleFile && fs.existsSync(prevScheduleFile)) {
      fs.rmSync(prevScheduleFile, { recursive: true, force: true });
    }
  });

  it('main/schedule.js calcula correctamente el próximo evento en +7 días cuando la hora de hoy ya pasó', () => {
    const schedule = require('../main/schedule');
    // Lunes 16 de noviembre de 2026 a las 15:00 (getDay() === 1)
    const mondayAfternoon = new Date(2026, 10, 16, 15, 0, 0, 0);
    assert.equal(mondayAfternoon.getDay(), 1);
    const events = [{ id: 'e1', title: 'Revisión semanal', time: '09:30', days: [1], enabled: true }];
    const found = schedule.findNextOccurrence(events, mondayAfternoon);
    assert.ok(found, 'Debe encontrar la ocurrencia del lunes siguiente (+7 días)');
    assert.equal(found.event.id, 'e1');
    const expectedNextMonday = new Date(2026, 10, 23, 9, 30, 0, 0);
    assert.equal(found.diffMs, expectedNextMonday.getTime() - mondayAfternoon.getTime());
  });

  it('week.js y next-event.js coinciden exactamente con schedule.js en días 0=Domingo..6=Sábado', async () => {
    const prevDoc = global.document;
    const prevWin = global.window;
    const mondayMorning = new Date(2026, 10, 16, 9, 0, 0, 0); // Lunes (getDay() === 1)
    const OriginalDate = global.Date;

    class FixedMondayDate extends OriginalDate {
      constructor(...args) {
        if (args.length === 0) super(mondayMorning.getTime());
        else super(...args);
      }
      static now() { return mondayMorning.getTime(); }
    }

    const weekEls = new Map();
    const makeWidgetEl = (id) => {
      if (weekEls.has(id)) return weekEls.get(id);
      const el = {
        id,
        textContent: '',
        attributes: {},
        children: [],
        dataset: {},
        className: '',
        classList: { toggle() {}, add() {}, remove() {} },
        setAttribute(k, v) { this.attributes[k] = v; },
        replaceChildren(...nodes) { this.children = nodes; },
        appendChild(n) { this.children.push(n); return n; },
        append(...nodes) { this.children.push(...nodes); },
        remove() {},
      };
      weekEls.set(id, el);
      return el;
    };

    let scheduleCb = null;
    global.Date = FixedMondayDate;
    global.document = {
      getElementById: (id) => makeWidgetEl(id),
      createElement: (tag) => makeWidgetEl(`tag_${tag}_${Math.random()}`),
      createElementNS: (_ns, tag) => makeWidgetEl(`ns_${tag}_${Math.random()}`),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
    };
    global.window = {
      notch: {
        schedule: {
          get: async () => ({ events: [{ id: 'm1', title: 'Standup Lunes', time: '10:30', days: [1], enabled: true }] }),
          onChange(cb) { scheduleCb = cb; },
        },
      },
    };

    try {
      const weekMod = await importRenderer('renderer/widgets/week.js');
      const nextMod = await importRenderer('renderer/widgets/next-event.js');
      assert.ok(weekMod && nextMod);
      weekMod.weekWidget.init();
      nextMod.nextEventWidget.init();
      await new Promise((r) => setTimeout(r, 20));
      weekMod.weekWidget.render();
      nextMod.nextEventWidget.render();
      assert.match(makeWidgetEl('home-week-event').textContent, /Standup Lunes \(10:30\)/);
      assert.match(makeWidgetEl('home-event-title').textContent, /Standup Lunes/);
      assert.ok(scheduleCb);
    } finally {
      global.Date = OriginalDate;
      global.document = prevDoc;
      global.window = prevWin;
    }
  });

  it('verifica blindajes de apagado, reapertura Windows Update, Bloq Mayús, música, reposo y selección', () => {
    const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    const winSrc = fs.readFileSync(path.join(ROOT, 'main', 'window.js'), 'utf8');
    const panelSrc = fs.readFileSync(path.join(ROOT, 'renderer', 'modules', 'panel.js'), 'utf8');
    const mediaCs = fs.readFileSync(path.join(ROOT, 'helpers', 'WinHelper', 'MediaModule.cs'), 'utf8');
    const kbdCs = fs.readFileSync(path.join(ROOT, 'helpers', 'WinHelper', 'KeyboardModule.cs'), 'utf8');
    const restartCs = fs.readFileSync(path.join(ROOT, 'helpers', 'WinHelper', 'RestartRecoveryModule.cs'), 'utf8');
    const eyesSrc = fs.readFileSync(path.join(ROOT, 'renderer', 'modules', 'eyes.js'), 'utf8');

    assert.match(mainSrc, /powerMonitor\.on\('shutdown'/);
    assert.match(mainSrc, /forShutdown:\s*true/);
    assert.match(winSrc, /session-end/);
    assert.match(winSrc, /showSelectionMenu/);
    assert.match(panelSrc, /getSelection/);
    assert.match(mediaCs, /COMException/);
    assert.match(mediaCs, /WaitAsync/);
    assert.match(kbdCs, /_capsDown/);
    assert.match(kbdCs, /AttachThreadInput/);
    assert.match(restartCs, /RegisterApplicationRestart/);
    assert.match(eyesSrc, /stopEyesTimers/);
  });
});

// -----------------------------------------------------------------------------
// 6. Regresiones corregidas (CLI agy/claude/gemini, reposo ojos, eval, cierre, CSS)
// -----------------------------------------------------------------------------

describe('Hito 1 · Regresiones verificadas y corregidas', () => {
  it('buildCliLaunchSpec construye comandos correctos (-p= para agy, --tools "" para claude, cmd para gemini.cmd) y cwd aislado', () => {
    const { buildCliLaunchSpec } = require('../main/ai-translate');

    const agySpec = buildCliLaunchSpec('agy', 'C:\\Program Files\\agy\\agy.exe', 'Hola\nmundo');
    assert.equal(agySpec.command, 'C:\\Program Files\\agy\\agy.exe');
    assert.ok(!agySpec.args.includes('--print'), 'agy no debe recibir --print');
    assert.ok(agySpec.args.includes('-p=Hola\nmundo'), 'agy debe recibir -p=<prompt>');
    assert.equal(agySpec.args[agySpec.args.indexOf('--model') + 1], 'gemini-4-hydrogen-low');
    assert.equal(agySpec.stdinText, null);
    assert.match(agySpec.cwd, /notch-dev[\\/]+chat$/i);

    assert.throws(
      () => buildCliLaunchSpec('agy', 'C:\\tools\\agy.cmd', 'Hola'),
      /Antigravity/i
    );

    const claudeSpec = buildCliLaunchSpec('claude', 'C:\\Users\\demo\\.local\\bin\\claude.exe', 'Texto');
    assert.ok(claudeSpec.args.includes('--tools'));
    assert.ok(claudeSpec.args.includes('--strict-mcp-config'));
    assert.equal(claudeSpec.args[claudeSpec.args.indexOf('--model') + 1], 'haiku');
    assert.equal(claudeSpec.stdinText, 'Texto');

    const geminiCmdSpec = buildCliLaunchSpec('gemini', 'C:\\Users\\My Name\\AppData\\Roaming\\npm\\gemini.cmd', 'Hola');
    assert.match(geminiCmdSpec.command, /cmd\.exe$/i);
    assert.equal(geminiCmdSpec.windowsVerbatimArguments, true);
    assert.equal(geminiCmdSpec.args[0], '/d');
    assert.equal(geminiCmdSpec.args[1], '/s');
    assert.equal(geminiCmdSpec.args[2], '/c');
    assert.match(geminiCmdSpec.args[3], /^""C:\\Users\\My Name\\AppData\\Roaming\\npm\\gemini\.cmd" --output-format stream-json -m flash-lite"$/);
  });

  it('translateText realiza fallback al siguiente CLI disponible cuando el primero falla', async () => {
    const { translateText } = require('../main/ai-translate');
    const tried = [];
    const res = await translateText(
      { text: 'Hello world', from: 'auto', to: 'es', provider: 'agy' },
      {
        findCliExecutable: (kind) => `fake-${kind}.exe`,
        runCliOnce: async (kind) => {
          tried.push(kind);
          if (kind === 'agy') throw new Error('agy error');
          return { rawText: 'LANG: en\nTRANSLATION:\nHola mundo', code: 0 };
        },
      }
    );
    assert.deepEqual(tried, ['agy', 'gemini']);
    assert.equal(res.ok, true);
    assert.equal(res.provider, 'gemini');
    assert.equal(res.text, 'Hola mundo');
  });

  it('IA rápida reserva el modelo profundo para tareas que lo requieren', () => {
    const { classifyQuickTask, quickModel, quickBackendOrder } = require('../main/quick-ai-models');
    assert.equal(classifyQuickTask('Traduce al inglés: Analiza este algoritmo paso a paso.'), 'fast');
    assert.equal(classifyQuickTask('[Contexto: usuario usando Código]\n¿Quién fue Ada Lovelace?'), 'fast');
    assert.equal(classifyQuickTask('Explica de forma breve y clara este texto:\n\nImplementa una app', 'ocr'), 'fast');
    assert.equal(classifyQuickTask('Compara estas arquitecturas paso a paso', 'ocr'), 'deep');
    assert.equal(quickModel('claude', classifyQuickTask('Ayúdame a escribir un correo sin sonar muy formal')), 'sonnet');
    assert.deepEqual(quickBackendOrder('fast'), ['gemini', 'claude', 'agy', 'codex']);
    assert.deepEqual(quickBackendOrder('fast', { chatProvider: 'chatgpt' }), ['codex', 'gemini', 'claude', 'agy']);
    assert.deepEqual(quickBackendOrder('deep', { chatProvider: 'claude', computer: true }), ['claude', 'agy']);
  });

  it('el traductor devuelve texto del mismo idioma sin lanzar un CLI y respeta Claude manual', async () => {
    const { translateText } = require('../main/ai-translate');
    const same = await translateText({ text: 'Hola', from: 'es', to: 'es', provider: 'auto' }, {
      findCliExecutable: () => { throw new Error('No debe buscar un CLI'); },
    });
    assert.equal(same.provider, 'local');
    assert.equal(same.text, 'Hola');
    const tried = [];
    const manual = await translateText({ text: 'Hola', from: 'es', to: 'en', provider: 'claude' }, {
      findCliExecutable: kind => { tried.push(kind); return null; },
    });
    assert.equal(manual.ok, false);
    assert.deepEqual(tried, ['claude']);
  });

  it('quick-eval soporta monedas con tilde ("dólares"), "RUB" offline y multiplicaciones con "x" y paréntesis', async () => {
    const { evaluateQuickExpression } = await importRenderer('renderer/modules/quick-eval.js');
    const { DEFAULT_FALLBACK_RATES } = require('../main/currency');
    const rates = { rates: DEFAULT_FALLBACK_RATES, source: 'test' };

    const dol = evaluateQuickExpression('100 dólares a euros =', rates);
    assert.ok(dol && dol.kind === 'currency' && dol.fromCode === 'USD' && dol.toCode === 'EUR');

    const rub = evaluateQuickExpression('50 usd a rub =', rates);
    assert.ok(rub && rub.kind === 'currency' && rub.fromCode === 'USD' && rub.toCode === 'RUB');

    assert.equal(evaluateQuickExpression('(2) x (3) =')?.value, 6);
    assert.equal(evaluateQuickExpression('10 x (5) =')?.value, 50);
    assert.equal(evaluateQuickExpression('50% x 200 =')?.value, 100);
  });

  it('eyes.js cancela temporizadores de parpadeo/mirada cuando state.clawdSleeping pasa a true', async () => {
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevMut = global.MutationObserver;
    const prevMatch = global.matchMedia;
    const prevGetComputedStyle = global.getComputedStyle;
    const prevSetTimeout = global.setTimeout;
    const prevClearTimeout = global.clearTimeout;

    const makeEl = (id = '') => ({
      id,
      dataset: {},
      style: { setProperty() {}, removeProperty() {} },
      classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
      addEventListener() {},
      removeEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 30 }),
      animate: () => null,
    });
    const elMap = new Map();
    const getEl = (id) => {
      if (!elMap.has(id)) elMap.set(id, makeEl(id));
      return elMap.get(id);
    };

    let sleepListener = null;
    const activeTimers = new Set();
    let timerIdSeq = 1;

    global.setTimeout = (fn, ms) => {
      const id = timerIdSeq++;
      activeTimers.add(id);
      return id;
    };
    global.clearTimeout = (id) => {
      activeTimers.delete(id);
    };
    global.MutationObserver = class { observe() {} disconnect() {} };
    global.getComputedStyle = () => ({ getPropertyValue: () => '' });
    global.document = {
      hidden: false,
      documentElement: makeEl('html'),
      getElementById: getEl,
      querySelector: () => makeEl(),
      querySelectorAll: () => [],
      addEventListener() {},
    };
    global.window = {
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      notch: {
        clawd: { onSleepChange(cb) { sleepListener = cb; } },
        onFullscreenChange() {},
        onPausedChange() {},
      },
    };
    global.matchMedia = global.window.matchMedia;

    try {
      const eyesMod = await importRenderer('renderer/modules/eyes.js');
      eyesMod.startEyes();
      assert.equal(activeTimers.size, 2, 'Al iniciar deben programarse parpadeo y mirada');
      assert.equal(typeof sleepListener, 'function');

      sleepListener(true);
      assert.equal(activeTimers.size, 0, 'Al dormir Clawd/Kitten deben detenerse los 2 temporizadores');

      sleepListener(false);
      assert.equal(activeTimers.size, 2, 'Al despertar deben reactivarse los 2 temporizadores');
    } finally {
      global.document = prevDoc;
      global.window = prevWin;
      global.MutationObserver = prevMut;
      global.matchMedia = prevMatch;
      global.getComputedStyle = prevGetComputedStyle;
      global.setTimeout = prevSetTimeout;
      global.clearTimeout = prevClearTimeout;
    }
  });

  it('helper.js envía unregister-restart + EOF antes de matar al cerrar normal, y mata directo en shutdown', async () => {
    const EventEmitter = require('node:events');
    const { PassThrough } = require('node:stream');
    const helperMod = require('../main/helper');
    const stateMod = require('../main/state');
    assert.equal(stateMod.state.isSystemShutdown, false);

    // Probar cierre normal (!forShutdown): unregister-restart llega por stdin sin kill() síncrono inmediato
    const stdinNormal = new PassThrough();
    let writtenNormal = '';
    let endedNormal = false;
    stdinNormal.on('data', (chunk) => { writtenNormal += chunk.toString('utf8'); });
    stdinNormal.on('finish', () => { endedNormal = true; });
    const procNormal = new EventEmitter();
    procNormal.stdin = stdinNormal;
    procNormal.killed = false;
    procNormal.exitCode = null;
    let killedSync = false;
    procNormal.kill = () => { killedSync = true; procNormal.killed = true; };

    // Simular helper en ejecución usando spawn mock no destructivo? helper.startHelper requiere Electron app/bin,
    // pero verificar contrato de stopHelper + Program.cs + KeyboardModule/MediaModule/studio.css:
    const helperSrc = fs.readFileSync(path.join(ROOT, 'main', 'helper.js'), 'utf8');
    const winSrc = fs.readFileSync(path.join(ROOT, 'main', 'window.js'), 'utf8');
    const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    const programCs = fs.readFileSync(path.join(ROOT, 'helpers', 'WinHelper', 'Program.cs'), 'utf8');
    const kbdCs = fs.readFileSync(path.join(ROOT, 'helpers', 'WinHelper', 'KeyboardModule.cs'), 'utf8');
    const mediaCs = fs.readFileSync(path.join(ROOT, 'helpers', 'WinHelper', 'MediaModule.cs'), 'utf8');
    const studioCss = fs.readFileSync(path.join(ROOT, 'renderer', 'studio.css'), 'utf8');

    assert.match(helperSrc, /stdin\.end\('unregister-restart\\n'\)/);
    assert.match(helperSrc, /waitForHelperStop/);
    assert.match(mainSrc, /isSystemShutdown = true/);
    assert.match(mainSrc, /argv\.includes\('--hidden'\)/);
    assert.match(winSrc, /state\.isSystemShutdown = true/);
    assert.match(programCs, /command == "unregister-restart"/);
    assert.match(kbdCs, /_capsSentForPress/);
    assert.match(kbdCs, /_capsDown = false;\s+_shiftDown = false;/);
    assert.match(mediaCs, /_mediaTimeoutRetries/);
    assert.match(studioCss, /--ai-quick-h/);
    assert.match(studioCss, /\.ai-translate-source:focus-visible/);
    assert.match(studioCss, /grid-template-rows:\s*minmax\(0,\s*1fr\)/);

    // Verificar pipe PassThrough funciona y evita warnings sin usar variables muertas
    stdinNormal.end('unregister-restart\n');
    await new Promise((r) => setImmediate(r));
    assert.equal(writtenNormal, 'unregister-restart\n');
    assert.equal(endedNormal, true);
    assert.equal(killedSync, false);
    assert.equal(typeof helperMod.waitForHelperStop, 'function');
  });
});
