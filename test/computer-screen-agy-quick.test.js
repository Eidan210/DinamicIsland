const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadFreshAiChat, readProjectFile } = require('./e2e/harness');

function makeElement(id = '', initial = {}, depth = 0) {
  const listeners = new Map();
  const attrs = new Map();
  const styleMap = new Map();
  const parent = depth < 2 ? {
    dataset: {},
    classList: { toggle: () => {}, add: () => {}, remove: () => {}, contains: () => false },
    style: { setProperty: () => {}, getPropertyValue: () => '' },
    append: () => {},
  } : null;
  return {
    id,
    hidden: false,
    disabled: false,
    readOnly: false,
    checked: false,
    value: '',
    textContent: '',
    title: '',
    scrollTop: 0,
    scrollHeight: 40,
    parentElement: parent,
    dataset: {},
    style: {
      setProperty: (k, v) => styleMap.set(k, String(v)),
      getPropertyValue: (k) => styleMap.get(k) || '',
      removeProperty: (k) => styleMap.delete(k),
    },
    classList: {
      toggle: () => {},
      add: () => {},
      remove: () => {},
      contains: () => false,
    },
    setAttribute(name, val) { attrs.set(name, String(val)); },
    getAttribute(name) { return attrs.get(name) ?? null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      const evt = { stopPropagation() {}, preventDefault() {}, ...event };
      for (const fn of listeners.get(event.type) || []) fn(evt);
    },
    click() { this.dispatchEvent({ type: 'click' }); },
    querySelector: (sel) => makeElement(sel, {}, depth + 1),
    querySelectorAll: () => [],
    contains: () => false,
    closest: () => ({ title: '' }),
    append: () => {},
    animate: () => ({ cancel() {}, onfinish: null, oncancel: null }),
    focus: () => {},
    blur: () => {},
    select: () => {},
    setSelectionRange: () => {},
    matches: () => false,
    ...initial,
  };
}

test('agy-settings permite leer capturas en ~/.gemini/antigravity-cli/brain y bloquea el resto del PC', () => {
  const { aiChat } = loadFreshAiChat();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-agy-sec-'));
  try {
    const fakeHome = path.join(root, 'home');
    const brainDir = path.join(fakeHome, '.gemini', 'antigravity-cli', 'brain');
    const stepImgDir = path.join(brainDir, 'conv-1', '.system_generated', 'steps', '4');
    const jobDir = path.join(root, 'job');
    const desktopDir = path.join(fakeHome, 'Desktop');
    const secretFolder = path.join(fakeHome, 'PrivateVault');
    const agyData = path.join(fakeHome, '.gemini', 'antigravity');
    const cliDir = path.join(fakeHome, '.gemini', 'antigravity-cli');

    fs.mkdirSync(stepImgDir, { recursive: true });
    fs.mkdirSync(jobDir, { recursive: true });
    fs.mkdirSync(desktopDir, { recursive: true });
    fs.mkdirSync(secretFolder, { recursive: true });
    fs.mkdirSync(agyData, { recursive: true });
    fs.writeFileSync(path.join(cliDir, 'settings.json'), '{}');

    const cfg = aiChat.buildAgyComputerSettings(jobDir, { homeDir: fakeHome, brainDir });

    assert.equal(cfg.toolPermission, 'request-review');
    assert.deepEqual(cfg.trustedWorkspaces, [path.resolve(jobDir)]);
    assert.ok(cfg.permissions.allow.includes('mcp(notch-computer/computer)'));
    assert.ok(cfg.permissions.allow.includes(`read_file(${path.resolve(brainDir)})`));

    assert.equal(cfg.permissions.deny.includes('read_file(*)'), false, 'read_file(*) global bloquearía media_0.jpg');
    for (const forbiddenTool of ['command(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)']) {
      assert.ok(cfg.permissions.deny.includes(forbiddenTool), `debe bloquear ${forbiddenTool}`);
    }

    for (const mustBlock of [
      jobDir,
      desktopDir,
      secretFolder,
      agyData,
      path.join(cliDir, 'settings.json'),
      path.join(fakeHome, 'Documents'),
      path.join(fakeHome, 'Downloads'),
    ]) {
      assert.ok(
        cfg.permissions.deny.includes(`read_file(${path.resolve(mustBlock)})`),
        `debe negar lectura en ${mustBlock}`
      );
    }

    if (process.platform === 'win32') {
      const homeDrive = path.parse(path.resolve(brainDir)).root[0].toUpperCase();
      const otherDrive = homeDrive === 'D' ? 'C' : 'D';
      assert.ok(cfg.permissions.deny.includes(`read_file(${otherDrive}:\\)`));
      assert.equal(cfg.permissions.deny.includes(`read_file(${homeDrive}:\\)`), false);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  const aiChatSrc = readProjectFile('main/ai-chat.js');
  assert.match(aiChatSrc, /agyFallback[\s\S]{0,420}if\s*\(control\)\s*agyArgs\.push\('--settings',\s*control\.settingsFile\)/);
});

test('main/computer-control.js publica "Viendo tu pantalla" antes de ocultar IA rápida e incluye endedReason', () => {
  const src = readProjectFile('main/computer-control.js');
  assert.match(src, /screenshot:\s*'Viendo tu pantalla'/);
  assert.match(src, /publish\(\{\s*active:\s*true,\s*provider:\s*session\.provider,\s*action:\s*args\.action,\s*detail/);
  assert.match(src, /endedReason:\s*reason\s*\|\|\s*''/);
  const pubIdx = src.indexOf('publish({ active: true, provider: session.provider, action: args.action');
  const hideIdx = src.indexOf('closeAiQuick({ restoreFocus: true })');
  assert.ok(pubIdx !== -1 && hideIdx !== -1 && pubIdx < hideIdx, 'publish debe ocurrir antes de cerrar IA rápida');
});

test('computer.js y ai-quick.js muestran "Gemini está viendo tu pantalla", recuperan resultados y permiten "Ver respuesta"', async () => {
  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    MutationObserver: globalThis.MutationObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    navigator: globalThis.navigator,
    getComputedStyle: globalThis.getComputedStyle,
  };

  const els = new Map([
    ['stage', makeElement('stage')],
    ['island', makeElement('island')],
    ['computer-status', makeElement('computer-status', { hidden: true })],
    ['computer-eyebrow', makeElement('computer-eyebrow')],
    ['computer-detail', makeElement('computer-detail')],
    ['computer-shortcut', makeElement('computer-shortcut')],
    ['computer-action', makeElement('computer-action', { hidden: true })],
    ['computer-stop', makeElement('computer-stop')],
    ['computer-provider-use', makeElement('computer-provider-use')],
    ['chat-status', makeElement('chat-status')],
    ['ai-input-view', makeElement('ai-input-view')],
    ['ai-quick-input', makeElement('ai-quick-input')],
    ['ai-quick-submit', makeElement('ai-quick-submit')],
    ['ai-quick-provider', makeElement('ai-quick-provider', { value: 'gemini' })],
    ['ai-input-status', makeElement('ai-input-status', { hidden: true })],
    ['ai-status-text', makeElement('ai-status-text')],
    ['ai-cancel-btn', makeElement('ai-cancel-btn')],
    ['ai-input-response-wrap', makeElement('ai-input-response-wrap', { hidden: true })],
    ['ai-input-response', makeElement('ai-input-response')],
    ['ai-btn-copy', makeElement('ai-btn-copy')],
    ['ai-btn-paste', makeElement('ai-btn-paste')],
    ['ai-input-close-btn', makeElement('ai-input-close-btn')],
    ['ai-input-model-badge', makeElement('ai-input-model-badge')],
    ['quick-computer', makeElement('quick-computer', { checked: true })],
    ['island-light', makeElement('island-light')],
    ['island-spill', makeElement('island-spill')],
    ['island-bottom-spill', makeElement('island-bottom-spill')],
  ]);

  let onStatusCb = null;
  let onShowCb = null;
  let onHideCb = null;
  let onChatUpdateCb = null;
  let stopCount = 0;
  let cancelCount = 0;
  let openCalls = 0;

  globalThis.document = {
    hidden: false,
    activeElement: null,
    documentElement: { dataset: { reduceMotion: 'true', theme: 'dark' } },
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, makeElement(id));
      return els.get(id);
    },
    querySelector: (sel) => makeElement(sel),
    querySelectorAll: () => [],
    addEventListener: () => {},
    createElement: (tag) => makeElement(tag),
  };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.navigator = { clipboard: { writeText: () => {} } };
  globalThis.window = {
    notch: {
      setMouseInteractive: () => {},
      onFullscreenChange: () => {},
      onPausedChange: () => {},
      computer: {
        onStatus: (cb) => { onStatusCb = cb; },
        getState: () => Promise.resolve({ active: false }),
        stop: () => { stopCount++; },
      },
      aiQuick: {
        onShow: (cb) => { onShowCb = cb; },
        onHide: (cb) => { onHideCb = cb; },
        open: () => { openCalls++; },
        close: () => {},
        pasteToApp: () => {},
        captureScreen: async () => null,
      },
      chat: {
        send: async () => {
          onChatUpdateCb({ message: { id: 'u1', role: 'user', text: 'Abre el reloj' }, busy: true });
          return { ok: true };
        },
        cancel: () => { cancelCount++; },
        onUpdate: (cb) => { onChatUpdateCb = cb; },
      },
    },
  };

  try {
    const [{ initComputer, clearComputerOutcome }, { initAiQuick }, { state }] = await Promise.all([
      import('../renderer/modules/computer.js'),
      import('../renderer/modules/ai-quick.js'),
      import('../renderer/modules/state.js'),
    ]);

    state.settings = { chatProvider: 'gemini', geminiModel: 'gemini-4-hydrogen-xhigh', geminiCli: 'agy', claudeModel: 'sonnet', light: false };
    state.isExpanded = false;
    state.aiQuickOpen = false;
    state.shape = 'mini';
    state.computer = { active: false };

    initComputer();
    initAiQuick();

    // 1. Estado activo: Gemini viendo tu pantalla vs Claude haciendo clic
    onStatusCb({ active: true, provider: 'gemini', action: 'screenshot', detail: 'Viendo tu pantalla', stopShortcut: 'Ctrl+Alt+Esc' });
    const banner = els.get('computer-status');
    assert.equal(banner.hidden, false);
    assert.equal(banner.dataset.provider, 'gemini');
    assert.equal(banner.dataset.state, 'active');
    assert.equal(banner.dataset.action, 'screenshot');
    assert.equal(els.get('computer-detail').textContent, 'Gemini está viendo tu pantalla');
    assert.equal(els.get('computer-eyebrow').textContent, 'Visión de pantalla · En vivo');
    assert.equal(els.get('computer-provider-use').getAttribute('href'), '#i-gemini');
    assert.equal(els.get('computer-shortcut').hidden, false);
    assert.equal(els.get('computer-action').hidden, true);
    assert.equal(els.get('computer-stop').textContent, 'Detener');

    onStatusCb({ active: true, provider: 'claude', action: 'click', detail: 'Haciendo clic' });
    assert.equal(banner.dataset.provider, 'claude');
    assert.equal(els.get('computer-detail').textContent, 'Claude está haciendo clic');
    assert.equal(els.get('computer-provider-use').getAttribute('href'), '#i-claude');

    els.get('computer-stop').click();
    assert.equal(stopCount, 1);

    onStatusCb({ active: false, provider: 'gemini', endedReason: 'Retomaste el control del mouse' });
    assert.equal(banner.hidden, false);
    assert.equal(banner.dataset.state, 'stopped');
    assert.equal(els.get('computer-detail').textContent, 'Retomaste el control del mouse');
    clearComputerOutcome();

    // 2. Flujo IA rápida -> ocultar al usar el PC -> finalizar mostrando resultado y restaurando al pulsar "Ver respuesta"
    onShowCb({});
    assert.equal(state.aiQuickOpen, true);
    els.get('ai-quick-input').value = 'Abre el reloj y revisa la hora';
    els.get('ai-quick-input').dispatchEvent({ type: 'input' });
    els.get('ai-quick-submit').click();
    await new Promise((r) => setTimeout(r, 10));

    onStatusCb({ active: true, provider: 'gemini', action: 'screenshot', detail: 'Viendo tu pantalla' });
    onHideCb();
    assert.equal(state.aiQuickOpen, false);

    onStatusCb({ active: false, provider: 'gemini', endedReason: '' });
    onChatUpdateCb({
      message: { id: 'a1', group: 'u1', role: 'assistant', provider: 'gemini', status: 'done', text: 'Listo, abrí el reloj y son las 09:30.' },
      busy: false,
    });

    assert.equal(banner.hidden, false);
    assert.equal(banner.dataset.state, 'done');
    assert.equal(els.get('computer-eyebrow').textContent, 'Listo en tu equipo');
    assert.match(els.get('computer-detail').textContent, /Listo, abrí el reloj/);
    assert.equal(els.get('computer-action').hidden, false);
    assert.equal(els.get('computer-action').textContent, 'Ver respuesta');

    els.get('computer-action').click();
    assert.equal(openCalls, 1);
    onShowCb({});
    assert.equal(els.get('ai-quick-input').value, 'Abre el reloj y revisa la hora');
    assert.equal(els.get('ai-input-response').textContent, 'Listo, abrí el reloj y son las 09:30.');
    assert.equal(els.get('ai-input-response-wrap').hidden, false);

    // 3. Cancelación manual con Esc limpia sin volver a abrir aviso
    els.get('ai-quick-input').dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(cancelCount, 0);
    assert.equal(banner.hidden, true);
    clearComputerOutcome();
  } finally {
    globalThis.document = prev.document;
    globalThis.window = prev.window;
    globalThis.MutationObserver = prev.MutationObserver;
    globalThis.requestAnimationFrame = prev.requestAnimationFrame;
    globalThis.cancelAnimationFrame = prev.cancelAnimationFrame;
    globalThis.navigator = prev.navigator;
    globalThis.getComputedStyle = prev.getComputedStyle;
  }
});

test('HTML y CSS del aviso #computer-status cubren tema claro, reduced-motion y presupuesto de pasos', () => {
  const html = readProjectFile('renderer/index.html');
  const css = readProjectFile('renderer/companion.css');

  for (const id of ['computer-status', 'computer-eyebrow', 'computer-detail', 'computer-shortcut', 'computer-action', 'computer-stop', 'computer-provider-use', 'quick-computer']) {
    assert.ok(html.includes(`id="${id}"`), `index.html debe contener #${id}`);
  }
  assert.match(css, /:root\[data-theme="light"\]\s+#computer-status/);
  assert.match(css, /steps\(\d+,\s*end\)\s+infinite/);
  assert.match(css, /:root\[data-reduce-motion="true"\]\s+#computer-status/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});
