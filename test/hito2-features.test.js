// =============================================================================
//  test/hito2-features.test.js — Pruebas unitarias, de integración y regresión (Hito 2)
// -----------------------------------------------------------------------------
//  Cubre:
//    1. Smart OCR (Imagen 4): atajo global Ctrl+Alt+O editable en Casa de Clawd,
//       selector multi-monitor y motor OCR local en WinHelper (OcrModule.cs),
//       copia automática al portapapeles, tarjeta en Ask Notch con campo
//       "Ask about this text", botón 文A (enviar al Traductor), botón 🔍
//       (consultar con IA), indicador "Smart OCR · Copied to clipboard",
//       botones Copy y Close, y aviso claro si falta paquete de idioma OCR.
//    2. Notificaciones de Windows en la isla (Imagen 7): escucha híbrida
//       reactiva sin MSIX en WinHelper (NotificationsModule.cs) unificada con
//       FullscreenModule.cs, envío a main/renderer y visualización en píldora
//       compacta (icono/color de app, remitente, cuerpo y "ahora") respetando
//       ajustes de Avisos y No Molestar en Casa de Clawd.
// =============================================================================

'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');

async function importRenderer(relPath) {
  return import(`${pathToFileURL(path.join(ROOT, relPath)).href}?t=${Date.now()}_${Math.random()}`);
}

// -----------------------------------------------------------------------------
// 1. Configuración, atajos globales y Casa de Clawd
// -----------------------------------------------------------------------------

describe('Hito 2 · Configuración, atajos globales y Casa de Clawd', () => {
  it('DEFAULT_SETTINGS y validateSettings incluyen ocrShortcut (Control+Alt+O), ocrLanguage, windowsNotifications, doNotDisturb y respectSystemDnd', () => {
    const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');

    assert.equal(DEFAULT_SETTINGS.ocrShortcut, 'Control+Alt+O');
    assert.equal(DEFAULT_SETTINGS.ocrLanguage, 'auto');
    assert.equal(DEFAULT_SETTINGS.windowsNotifications, true);
    assert.equal(DEFAULT_SETTINGS.doNotDisturb, false);
    assert.equal(DEFAULT_SETTINGS.respectSystemDnd, true);

    const custom = validateSettings({
      ocrShortcut: ' Control+Alt+S ',
      ocrLanguage: ' es-MX ',
      windowsNotifications: false,
      doNotDisturb: true,
      respectSystemDnd: false,
    });
    assert.equal(custom.ocrShortcut, 'Control+Alt+S');
    assert.equal(custom.ocrLanguage, 'es-MX');
    assert.equal(custom.windowsNotifications, false);
    assert.equal(custom.doNotDisturb, true);
    assert.equal(custom.respectSystemDnd, false);

    const invalid = validateSettings({
      ocrShortcut: '   ',
      ocrLanguage: '',
      windowsNotifications: 'yes',
      doNotDisturb: 'no',
    });
    assert.equal(invalid.ocrShortcut, 'Control+Alt+O');
    assert.equal(invalid.ocrLanguage, 'auto');
    assert.equal(invalid.windowsNotifications, true);
    assert.equal(invalid.doNotDisturb, false);
  });

  it('Casa de Clawd expone controles editables para Smart OCR y Notificaciones / No Molestar', () => {
    const html = fs.readFileSync(path.join(ROOT, 'renderer', 'casa-clawd.html'), 'utf8');
    for (const key of ['ocrShortcut', 'ocrLanguage', 'windowsNotifications', 'doNotDisturb', 'respectSystemDnd']) {
      assert.ok(html.includes(`data-key="${key}"`), `casa-clawd.html debe incluir control data-key="${key}"`);
    }
    const shortcuts = html.match(/<section\b[^>]*id="sec-atajos"[^>]*>[\s\S]*?<\/section>/)?.[0] || '';
    assert.match(shortcuts, /<input\b[^>]*data-key="ocrShortcut"[^>]*placeholder="Ctrl\+Alt\+O"/);
  });

  it('shortcuts.js registra el atajo global ocrShortcut (Control+Alt+O) hacia ocr.startOcrCapture()', () => {
    const registered = new Map();
    let ocrTriggered = 0;
    const state = {
      settings: {
        shortcut: 'Control+Alt+T',
        aiShortcut: 'Control+Alt+I',
        voiceShortcut: 'Control+Alt+D',
        ocrShortcut: 'Control+Alt+O',
        pageShortcuts: {},
      },
    };
    const mocks = {
      electron: {
        globalShortcut: {
          unregisterAll() { registered.clear(); },
          register(acc, fn) { registered.set(acc, fn); return true; },
        },
      },
      './state': { PAGES: [], state },
      './window': { toggleExpanded() {}, togglePage() {} },
      './notices': { addNotice() {}, clearNotice() {} },
      './computer-control': { stopComputer() {} },
      './ai-quick': { toggleAiQuick() {} },
      './voice': { toggleVoice() {} },
      './ocr': { startOcrCapture() { ocrTriggered++; } },
    };

    const src = fs.readFileSync(path.join(ROOT, 'main', 'shortcuts.js'), 'utf8');
    const mod = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${src}\n})`, { console })(
      (name) => mocks[name] || require(name),
      mod,
      mod.exports
    );

    mod.exports.registerShortcuts();
    assert.ok(registered.has('Control+Alt+O'), 'Debe registrar Control+Alt+O');
    registered.get('Control+Alt+O')();
    assert.equal(ocrTriggered, 1);
  });
});

// -----------------------------------------------------------------------------
// 2. WinHelper real compilado (OcrModule.cs + NotificationsModule.cs)
// -----------------------------------------------------------------------------

describe('Hito 2 · WinHelper.exe en vivo (OcrModule y NotificationsModule)', () => {
  // Necesita WinHelper.exe compilado con .NET: solo corre en Windows, como gaming-bridge.
  it('ejecuta OCR offline real, detecta paquete de idioma faltante y parsea notificaciones Toast XML', { skip: process.platform !== 'win32' }, async () => {
    const helperExe = path.join(ROOT, 'helpers', 'WinHelper', 'publish', 'WinHelper.exe');
    assert.ok(fs.existsSync(helperExe), 'WinHelper.exe debe estar compilado en publish/');

    const child = spawn(helperExe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const rl = readline.createInterface({ input: child.stdout });
    const events = [];
    const waiters = [];

    rl.on('line', (line) => {
      try {
        const msg = JSON.parse(line);
        events.push(msg);
        for (let i = waiters.length - 1; i >= 0; i--) {
          if (waiters[i].predicate(msg)) {
            const w = waiters.splice(i, 1)[0];
            clearTimeout(w.timer);
            w.resolve(msg);
          }
        }
      } catch {}
    });

    const waitFor = (predicate, timeoutMs = 8000) => {
      const existing = events.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timeout esperando evento de WinHelper')), timeoutMs);
        waiters.push({ predicate, resolve, timer });
      });
    };

    try {
      await waitFor((m) => m.type === 'ready');

      // 1. Consultar paquetes de idioma OCR instalados
      child.stdin.write('ocr languages\n');
      const langEvent = await waitFor((m) => m.type === 'ocr' && m.event === 'languages');
      assert.ok(Array.isArray(langEvent.languages));

      // 2. Ejecutar OCR real sobre bitmap sintético con texto de la Imagen 4
      child.stdin.write('ocr selftest {"text":"Iced coffee latte 18K","language":"auto"}\n');
      const ocrRes = await waitFor((m) => m.type === 'ocr' && (m.event === 'result' || m.event === 'error'));
      if (langEvent.languages.length > 0) {
        assert.equal(ocrRes.event, 'result');
        assert.equal(ocrRes.ok, true);
        assert.equal(ocrRes.hasVisualContent, true);
        assert.match(ocrRes.text, /Iced|coffee|latte|18K/i);
      } else {
        assert.equal(ocrRes.error, 'ocr_no_language_pack');
      }

      // 3. Solicitar un idioma inexistente ("zz-ZZ") debe emitir error claro ocr_language_missing
      if (langEvent.languages.length > 0) {
        child.stdin.write('ocr selftest {"text":"Test","language":"zz-ZZ"}\n');
        const missingLang = await waitFor(
          (m) => m.type === 'ocr' && m.event === 'error' && m.requestedLanguage === 'zz-ZZ'
        );
        assert.equal(missingLang.error, 'ocr_language_missing');
        assert.match(missingLang.message, /Falta el paquete de idioma OCR en Windows/i);
      }

      // 4. Probar NotificationsModule (encendido/apagado + parseo de Toast XML real)
      child.stdin.write('notifications on\n');
      const statusOn = await waitFor((m) => m.type === 'notifications-status' && m.state === 'on');
      assert.equal(statusOn.state, 'on');

      const toastPayload = JSON.stringify({
        appId: '5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App',
        xml: '<toast><visual><binding template="ToastGeneric"><text>Sherly</text><text>See you at 3 PM!</text></binding><binding template="ToastText02"><text id="1">Sherly</text><text id="2">See you at 3 PM!</text></binding></visual></toast>',
      });
      child.stdin.write(`notifications selftest ${toastPayload}\n`);
      const parsedToast = await waitFor((m) => m.type === 'notifications-selftest' && m.title === 'Sherly');
      assert.equal(parsedToast.ok, true);
      assert.equal(parsedToast.appName, 'WhatsApp');
      assert.equal(parsedToast.title, 'Sherly');
      assert.equal(parsedToast.body, 'See you at 3 PM!');
      assert.equal(parsedToast.suppressPopup, false);

      const attrPayload = JSON.stringify({
        appId: 'Microsoft.Teams_8wekyb3d8bbwe!App',
        xml: '<toast><visual><binding template="ToastGeneric"><text placement="attribution">Llamada entrante</text></binding></visual></toast>',
      });
      child.stdin.write(`notifications selftest ${attrPayload}\n`);
      const parsedAttr = await waitFor((m) => m.type === 'notifications-selftest' && m.title === 'Llamada entrante');
      assert.equal(parsedAttr.ok, true);
      assert.equal(parsedAttr.appName, 'Microsoft Teams');
      assert.equal(parsedAttr.title, 'Llamada entrante');

      child.stdin.write('notifications off\n');
      const statusOff = await waitFor((m) => m.type === 'notifications-status' && m.state === 'off');
      assert.equal(statusOff.state, 'off');
    } finally {
      rl.close();
      try { child.kill(); } catch {}
    }
  });
});

// -----------------------------------------------------------------------------
// 3. Proceso principal: main/ocr.js y main/windows-notifications.js
// -----------------------------------------------------------------------------

describe('Hito 2 · Proceso principal (main/ocr.js y main/windows-notifications.js)', () => {
  it('main/ocr.js copia automáticamente al portapapeles, abre Ask Notch en modo OCR y avisa si falta paquete de idioma', () => {
    const helperCmds = [];
    const rendererEvents = [];
    const notices = [];
    const quickOpens = [];
    let clipboardText = '';
    let helperStatus = 'ok';

    const state = {
      isExpanded: true,
      aiQuickOpen: false,
      settings: { ocrShortcut: 'Control+Alt+O', ocrLanguage: 'auto' },
    };

    const mocks = {
      electron: {
        clipboard: {
          writeText: (t) => { clipboardText = t; },
          readText: () => clipboardText,
        },
        shell: { openExternal: () => {} },
      },
      './state': { state },
      './bridge': { sendToRenderer: (ch, data) => rendererEvents.push([ch, data]) },
      './helper': {
        sendToHelper: (cmd) => helperCmds.push(cmd),
        onHelperMessage: () => {},
        onHelperStatus: () => {},
        getHelperStatus: () => helperStatus,
      },
      './notices': {
        addNotice: (n) => { notices.push(n); return n; },
        clearNotice: () => {},
      },
      './window': { setExpanded: (v) => { state.isExpanded = v; } },
      './ai-quick': {
        openAiQuick: (data) => { state.aiQuickOpen = true; quickOpens.push(data); },
        closeAiQuick: () => { state.aiQuickOpen = false; },
      },
      './voice': { cancelVoice: () => {} },
      // aquí se prueba el lector de Windows; el preciso (PaddleOCR) tiene su propia prueba
      './ocr-paddle/client': { isAvailable: () => false },
      './ocr-select': { isOpen: () => false, close: () => {}, initIpc: () => {}, open: async () => false },
    };

    const src = fs.readFileSync(path.join(ROOT, 'main', 'ocr.js'), 'utf8');
    const mod = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${src}\n})`, { console })(
      (name) => mocks[name] || require(name),
      mod,
      mod.exports
    );

    const ocr = mod.exports;

    // 1. Iniciar captura cierra el panel expandido y envía orden a WinHelper
    const startRes = ocr.startOcrCapture();
    assert.equal(startRes.ok, true);
    assert.equal(state.isExpanded, false);
    assert.ok(helperCmds.some((c) => c.startsWith('ocr capture')));

    // 2. Resultado OCR con texto copia al portapapeles y abre Ask Notch en modo OCR
    const sampleMenu = 'Iced coffee latte 18K\nMatcha milk 24K\nButter croissant 15K';
    ocr.handleOcrMessage({
      type: 'ocr',
      event: 'result',
      ok: true,
      text: sampleMenu,
      language: 'en-US',
      languageName: 'English (United States)',
      availableLanguages: [{ tag: 'en-US', name: 'English (United States)' }],
    });

    assert.equal(clipboardText, sampleMenu);
    assert.equal(quickOpens.length, 1);
    assert.equal(quickOpens[0].mode, 'ocr');
    assert.equal(quickOpens[0].ocr.ok, true);
    assert.equal(quickOpens[0].ocr.copied, true);
    assert.equal(quickOpens[0].ocr.text, sampleMenu);

    // 3. Error de paquete de idioma OCR faltante genera aviso y abre tarjeta con advertencia
    ocr.handleOcrMessage({
      type: 'ocr',
      event: 'error',
      error: 'ocr_language_missing',
      requestedLanguage: 'ja-JP',
      message: 'Falta el paquete de idioma OCR en Windows para «ja-JP».',
      availableLanguages: [{ tag: 'es-ES', name: 'Español' }],
    });

    assert.equal(notices.length, 1);
    assert.equal(notices[0].key, 'ocr-language-pack');
    assert.match(notices[0].title, /Falta paquete de idioma OCR/i);
    assert.equal(quickOpens.at(-1).ocr.ok, false);
    assert.equal(quickOpens.at(-1).ocr.error, 'ocr_language_missing');
  });

  it('main/windows-notifications.js formatea notificaciones con color/icono/ahora y respeta No Molestar', () => {
    const helperCmds = [];
    const addedNotices = [];
    const state = {
      paused: false,
      fullscreenHidden: false,
      settings: {
        windowsNotifications: true,
        doNotDisturb: false,
        respectSystemDnd: true,
      },
    };

    const mocks = {
      './state': { state },
      './helper': {
        sendToHelper: (cmd) => helperCmds.push(cmd),
        onHelperMessage: () => {},
        onHelperStatus: () => {},
        getHelperStatus: () => 'ok',
      },
      './notices': {
        addNotice: (n) => { addedNotices.push(n); return n; },
      },
    };

    const src = fs.readFileSync(path.join(ROOT, 'main', 'windows-notifications.js'), 'utf8');
    const mod = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${src}\n})`, { console })(
      (name) => mocks[name] || require(name),
      mod,
      mod.exports
    );

    const winNotif = mod.exports;

    // 1. Notificación normal (Sherly / See you at 3 PM!)
    const n1 = winNotif.handleWindowsNotification({
      type: 'windows-notification',
      id: 101,
      appId: '5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App',
      appName: 'WhatsApp',
      title: 'Sherly',
      body: 'See you at 3 PM!',
      icon: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      dndActive: false,
      appMuted: false,
    });

    assert.ok(n1);
    assert.equal(n1.kind, 'windows-notification');
    assert.equal(n1.variant, 'notification');
    assert.equal(n1.title, 'Sherly');
    assert.equal(n1.text, 'See you at 3 PM!');
    assert.equal(n1.timeLabel, 'ahora');
    assert.equal(n1.appColor, '#30d158');
    assert.equal(n1.alert, true);

    // 2. Si el sistema tiene DND activo y respectSystemDnd es true, no lanza popup (alert: false)
    const n2 = winNotif.handleWindowsNotification({
      type: 'windows-notification',
      id: 102,
      appName: 'Slack',
      title: ' Alex ',
      body: 'Revisión lista',
      dndActive: true,
      appMuted: false,
    });
    assert.ok(n2);
    assert.equal(n2.alert, false);

    // 3. Si el título viene vacío pero hay body, usa appName como remitente y conserva el body
    const nBodyOnly = winNotif.handleWindowsNotification({
      type: 'windows-notification',
      id: 1025,
      appName: 'WhatsApp',
      title: '',
      body: 'See you at 3 PM!',
      dndActive: false,
      appMuted: false,
    });
    assert.ok(nBodyOnly);
    assert.equal(nBodyOnly.title, 'WhatsApp');
    assert.equal(nBodyOnly.text, 'See you at 3 PM!');

    // 4. Si state.isPaused es true (Pausar isla en bandeja), ignora la notificación
    state.isPaused = true;
    assert.equal(
      winNotif.handleWindowsNotification({
        type: 'windows-notification',
        id: 1026,
        appName: 'WhatsApp',
        title: 'Sherly',
        body: 'Pausada',
      }),
      null
    );
    state.isPaused = false;

    // 5. Si doNotDisturb en Casa de Clawd está activo, ignora por completo
    state.settings.doNotDisturb = true;
    winNotif.onSettingsChanged({ windowsNotifications: true, doNotDisturb: false });
    assert.ok(helperCmds.includes('notifications off'));

    const n3 = winNotif.handleWindowsNotification({
      type: 'windows-notification',
      id: 103,
      appName: 'WhatsApp',
      title: 'Sherly',
      body: 'Mensaje durante DND',
    });
    assert.equal(n3, null);
  });
});

// -----------------------------------------------------------------------------
// 4. Renderer: Tarjeta Smart OCR en Ask Notch y Píldora de Notificaciones
// -----------------------------------------------------------------------------

describe('Hito 2 · Renderer: Smart OCR en Ask Notch y Píldora de Notificaciones', () => {
  const originalGlobals = {};
  const createdTimers = new Set();

  function installQuickDomMock() {
    const elements = new Map();
    const makeEl = (id) => {
      if (elements.has(id)) return elements.get(id);
      const elListeners = new Map();
      const el = {
        id,
        hidden:
          id.includes('wrap') ||
          id.includes('calc-card') ||
          id.includes('translate-pane') ||
          id.includes('ocr-pane') ||
          id.includes('ocr-warning') ||
          id.includes('detected') ||
          id.includes('title'),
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
        removeAttribute(k) { delete this.attributes[k]; },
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
    const chatSent = [];
    const translatedCalls = [];
    let closedCount = 0;
    let langSettingsOpened = 0;

    originalGlobals.document = global.document;
    originalGlobals.window = global.window;
    originalGlobals.navigator = global.navigator;
    originalGlobals.MutationObserver = global.MutationObserver;
    originalGlobals.requestAnimationFrame = global.requestAnimationFrame;
    originalGlobals.getComputedStyle = global.getComputedStyle;
    originalGlobals.setTimeout = global.setTimeout;
    originalGlobals.clearTimeout = global.clearTimeout;

    const realSetTimeout = global.setTimeout;
    const realClearTimeout = global.clearTimeout;
    global.setTimeout = (fn, ms, ...args) => {
      const id = realSetTimeout(fn, ms, ...args);
      createdTimers.add(id);
      return id;
    };
    global.clearTimeout = (id) => {
      createdTimers.delete(id);
      return realClearTimeout(id);
    };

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
          close() { closedCount++; },
          pasteToApp() {},
          captureScreen: async () => null,
          getActiveApp: async () => null,
          getCurrencyRates: async () => null,
          translate: async (req) => {
            translatedCalls.push(req);
            return {
              ok: true,
              text: `TRAD:${req.text}`,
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
        ocr: {
          start: async () => ({ ok: true }),
          cancel() {},
          copy: async (t) => ({ ok: true, text: t }),
          openLanguageSettings() { langSettingsOpened++; },
          onStatus: (cb) => { callbacks.ocrStatus = cb; },
          onResult: (cb) => { callbacks.ocrResult = cb; },
        },
        chat: {
          send: async (text, opts) => { chatSent.push({ text, opts }); return { ok: true }; },
          cancel() {},
          onUpdate(cb) { callbacks.chatUpdate = cb; },
        },
      },
    };

    return {
      makeEl,
      callbacks,
      copiedTexts,
      chatSent,
      translatedCalls,
      getClosedCount: () => closedCount,
      getLangSettingsOpened: () => langSettingsOpened,
    };
  }

  afterEach(() => {
    if (originalGlobals.clearTimeout) {
      for (const id of createdTimers) originalGlobals.clearTimeout(id);
      createdTimers.clear();
      global.setTimeout = originalGlobals.setTimeout;
      global.clearTimeout = originalGlobals.clearTimeout;
    }
    global.document = originalGlobals.document;
    global.window = originalGlobals.window;
    if (originalGlobals.navigator !== undefined) {
      Object.defineProperty(global, 'navigator', { configurable: true, value: originalGlobals.navigator });
    }
    global.MutationObserver = originalGlobals.MutationObserver;
    global.requestAnimationFrame = originalGlobals.requestAnimationFrame;
    global.getComputedStyle = originalGlobals.getComputedStyle;
  });

  it('muestra la tarjeta Smart OCR en Ask Notch, permite Copiar, enviar a Traductor (文A), consultar con IA (🔍) y Cerrar', async () => {
    const env = installQuickDomMock();
    const { initAiQuick } = await importRenderer('renderer/modules/ai-quick.js');
    initAiQuick();

    const menuText = 'Iced coffee latte 18K\nMatcha milk 24K\nButter croissant 15K';
    env.callbacks.show({
      mode: 'ocr',
      ocr: {
        ok: true,
        empty: false,
        text: menuText,
        copied: true,
        language: 'en-US',
        languageName: 'English',
      },
    });

    const viewEl = env.makeEl('ai-input-view');
    const ocrPane = env.makeEl('ai-ocr-pane');
    const askPane = env.makeEl('ai-ask-pane');
    const ocrText = env.makeEl('ai-ocr-text');
    const ocrStatus = env.makeEl('ai-ocr-status');
    const ocrAskInput = env.makeEl('ai-ocr-ask-input');

    assert.equal(viewEl.dataset.mode, 'ocr');
    assert.equal(ocrPane.hidden, false);
    assert.equal(askPane.hidden, true);
    assert.equal(ocrText.textContent, menuText);
    assert.equal(ocrStatus.textContent, 'Texto copiado');

    // 1. Botón Copy vuelve a copiar el texto extraído
    env.makeEl('ai-ocr-copy').emit('click');
    assert.equal(env.copiedTexts[0], menuText);

    // 2. Traducir (como el borrador de Leer pantalla): la vista completa con la traducción, en la misma tarjeta
    env.makeEl('ai-ocr-translate-btn').emit('click');
    assert.equal(viewEl.dataset.mode, 'ocr');
    assert.equal(ocrPane.dataset.view, 'full');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(env.translatedCalls.at(-1)?.text, menuText.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));

    // el traductor de siempre sigue a mano: Tab lo abre con el texto, y una consulta en modo ask pone isWorking=true
    env.makeEl('ai-input-view').emit('keydown', { key: 'Tab', preventDefault() {}, stopPropagation() {} });
    assert.equal(viewEl.dataset.mode, 'translate');
    assert.equal(env.makeEl('ai-translate-source').value, menuText);

    env.makeEl('ai-translate-toggle').emit('click');
    assert.equal(viewEl.dataset.mode, 'ask');
    env.makeEl('ai-quick-input').value = 'Consulta en curso';
    env.makeEl('ai-quick-input').emit('input');
    env.makeEl('ai-quick-submit').emit('click');
    assert.equal(env.chatSent.length, 1);

    // 3. Reabrir en modo OCR mientras una consulta anterior estaba en curso (isWorking=true)
    //    debe cancelar la consulta previa y permitir usar 🔍 inmediatamente
    env.callbacks.ocrResult?.({
      ok: true,
      empty: false,
      text: menuText,
      copied: true,
    });
    assert.equal(viewEl.dataset.mode, 'ocr');
    ocrAskInput.value = '¿Cuál es el producto más barato?';
    ocrAskInput.emit('input');
    env.callbacks.editAction?.('undo');
    assert.equal(ocrAskInput.value, '');
    env.callbacks.editAction?.('redo');
    assert.equal(ocrAskInput.value, '¿Cuál es el producto más barato?');
    env.makeEl('ai-ocr-ask-btn').emit('click');
    await new Promise((resolve) => setImmediate(resolve));

    // la respuesta sale en la misma tarjeta (vista completa), no en otra vista
    assert.equal(viewEl.dataset.mode, 'ocr');
    assert.equal(ocrPane.dataset.view, 'full');
    assert.equal(env.chatSent.length, 2);
    assert.match(env.chatSent[1].text, /¿Cuál es el producto más barato\?/);
    assert.match(env.chatSent[1].text, /Butter croissant 15K/);

    // 4. Mostrar aviso claro cuando falta el paquete de idioma OCR en Windows
    env.callbacks.show({
      mode: 'ocr',
      ocr: {
        ok: false,
        error: 'ocr_no_language_pack',
        message: 'No hay paquetes de idioma OCR instalados en Windows.',
      },
    });
    assert.equal(env.makeEl('ai-ocr-warning').hidden, false);
    assert.match(env.makeEl('ai-ocr-warning-text').textContent, /paquetes de idioma OCR/i);
    assert.match(ocrStatus.textContent, /paquete de idioma/i);

    env.makeEl('ai-ocr-lang-settings').emit('click');
    assert.equal(env.getLangSettingsOpened(), 1);

    // 5. Botón Close cierra la tarjeta
    env.makeEl('ai-ocr-close').emit('click');
    assert.ok(env.getClosedCount() >= 1);
    env.callbacks.hide?.();
  });

  it('notices.js clasifica windows-notification como variante notification y muestra icono, remitente, cuerpo y "ahora" respetando DND', () => {
    const elements = new Map();
    const getEl = (id) => {
      if (!elements.has(id)) {
        elements.set(id, {
          id,
          hidden: false,
          disabled: false,
          textContent: '',
          src: '',
          dataset: {},
          attributes: {},
          style: {
            props: {},
            setProperty(k, v) { this.props[k] = v; },
            removeProperty(k) { delete this.props[k]; },
          },
          classList: {
            classes: new Set(),
            toggle(c, v) { if (v) this.classes.add(c); else this.classes.delete(c); },
            add(c) { this.classes.add(c); },
            remove(c) { this.classes.delete(c); },
            contains(c) { return this.classes.has(c); },
          },
          addEventListener() {},
          setAttribute(k, v) { this.attributes[k] = v; },
          removeAttribute(k) { delete this.attributes[k]; },
          replaceChildren() {},
          contains() { return false; },
          blur() {},
        });
      }
      return elements.get(id);
    };

    const state = {
      isExpanded: false,
      shape: 'mini',
      settings: { locale: 'es-ES', windowsNotifications: true, doNotDisturb: false },
    };
    const shownAlerts = [];
    let onAddCb = null;

    const rawSrc = fs
      .readFileSync(path.join(ROOT, 'renderer', 'modules', 'notices.js'), 'utf8')
      .replace(/^import .*;\r?\n/gm, '')
      .replace(/^export /gm, '');

    const ctx = vm.createContext({
      state,
      Date,
      Math,
      Number,
      String,
      Array,
      console,
      $: getEl,
      animate: () => {},
      setText: (el, v) => { if (el) el.textContent = v; },
      getMotionScale: () => 1,
      showAlert: (duration, opts) => shownAlerts.push({ duration, opts }),
      updateShape: () => {},
      onPanelChange: () => {},
      onTabChange: () => {},
      claimPanelPopover: () => {},
      releasePanelPopover: () => {},
      setTimeout: () => 1,
      clearTimeout: () => {},
      document: {
        addEventListener() {},
        createElement: () => getEl(`el_${Math.random()}`),
        createElementNS: () => getEl(`svg_${Math.random()}`),
      },
      window: {
        notch: {
          notices: {
            clear() {},
            onAdd(cb) { onAddCb = cb; },
            onRemove() {},
          },
        },
      },
    });

    vm.runInContext(`${rawSrc}\ninitNotices();`, ctx);

    assert.equal(ctx.getAlertVariant({ kind: 'windows-notification' }), 'notification');
    assert.equal(ctx.getAlertDuration('notification'), 4200);
    assert.equal(ctx.timeAgo(Date.now()), 'ahora');

    // Emitir notificación de Windows (Sherly / See you at 3 PM!)
    const sampleIcon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    onAddCb({
      id: 'w-1',
      kind: 'windows-notification',
      tone: 'info',
      variant: 'notification',
      title: 'Sherly',
      text: 'See you at 3 PM!',
      appName: 'WhatsApp',
      appIcon: sampleIcon,
      appColor: '#30d158',
      timeLabel: 'ahora',
      alert: true,
      time: Date.now(),
    });

    assert.equal(shownAlerts.length, 1);
    assert.equal(shownAlerts[0].duration, 4200);
    assert.equal(shownAlerts[0].opts.variant, 'notification');
    assert.equal(getEl('alert').dataset.kind, 'windows-notification');
    assert.equal(getEl('alert').style.props['--app-color'], '#30d158');
    assert.equal(getEl('alert-app-img').hidden, false);
    assert.equal(getEl('alert-app-img').src, sampleIcon);
    assert.equal(getEl('alert-title').textContent, 'Sherly');
    assert.equal(getEl('alert-body').textContent, 'See you at 3 PM!');
    assert.equal(getEl('alert-time').hidden, false);
    assert.equal(getEl('alert-time').textContent, 'ahora');

    // Con doNotDisturb activo no debe presentar la píldora emergente
    state.settings.doNotDisturb = true;
    onAddCb({
      id: 'w-2',
      kind: 'windows-notification',
      tone: 'info',
      variant: 'notification',
      title: 'Otro remitente',
      text: 'No debe interrumpir',
      alert: true,
      time: Date.now(),
    });
    assert.equal(shownAlerts.length, 1);
  });
});
