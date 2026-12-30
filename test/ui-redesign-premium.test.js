'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('Coucou Notch morphing dimensions stay within the panel and the window reserves the largest offset', () => {
  const windowJs = read('main/window.js');
  assert.match(windowJs, /\bconst\s+PANEL_WIDTH\s*=\s*780\b/);
  assert.match(windowJs, /\bconst\s+PANEL_HEIGHT\s*=\s*480\b/);
  assert.match(windowJs, /\bconst\s+MAX_TOP_GAP\s*=\s*12\b/);
  assert.match(windowJs, /\bconst\s+WINDOW_HEIGHT\s*=\s*MAX_TOP_GAP\s*\+\s*FLOAT_OFFSET\s*\+\s*PANEL_HEIGHT\s*\+\s*SHADOW_MARGIN/);
  assert.match(windowJs, /\bconst\s+SHADOW_MARGIN\s*=\s*50\b/);

  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  assert.match(shellCss, /--coucou-home-width:\s*660px/);
  assert.match(shellCss, /--coucou-home-height:\s*248px/);
  assert.match(shellCss, /--coucou-music-width:\s*660px/);
  assert.match(shellCss, /--coucou-music-height:\s*268px/);
  assert.match(shellCss, /--coucou-deep-width:\s*740px/);
  assert.match(shellCss, /--coucou-deep-height:\s*432px/);
});

test('UI redesign stylesheets load last in index.html and respect zero-blur / finite-motion budget', () => {
  const html = read('renderer/index.html');
  const idxWorkspaces = html.indexOf('href="workspaces.css"');
  const idxShell = html.indexOf('href="redesign-shell.css"');
  const idxSections = html.indexOf('href="redesign-sections.css"');
  const idxQuick = html.indexOf('href="redesign-quick.css"');

  assert.ok(idxWorkspaces > 0, 'workspaces.css link must exist');
  assert.ok(idxShell > idxWorkspaces, 'redesign-shell.css must load after workspaces.css');
  assert.ok(idxSections > idxShell, 'redesign-sections.css must load after redesign-shell.css');
  assert.ok(idxQuick > idxSections, 'redesign-quick.css must load after redesign-sections.css');

  for (const rel of ['renderer/redesign-shell.css', 'renderer/redesign-sections.css', 'renderer/redesign-quick.css']) {
    const css = stripCssComments(read(rel));
    assert.doesNotMatch(css, /backdrop-filter\s*:\s*[^;]*blur\s*\(/i, `${rel} must not use backdrop-filter: blur()`);
    assert.doesNotMatch(css, /filter\s*:\s*[^;]*blur\s*\(/i, `${rel} must not use filter: blur()`);
    assert.doesNotMatch(css, /\binfinite\b/i, `${rel} must not declare infinite animations`);
  }
});

test('UI redesign light-theme tokens, Smart OCR light parity, and non-overflowing edit badges', () => {
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));
  const quickCss = stripCssComments(read('renderer/redesign-quick.css'));

  assert.match(shellCss, /:root\[data-theme="light"\][\s\S]*?--ink:\s*0,\s*0,\s*0/);
  assert.match(shellCss, /:root\[data-theme="light"\]\s+\.bubbles[\s\S]*?--ink:\s*255,\s*255,\s*255/);
  assert.match(sectionsCss, /\.panel\s+\.home\[data-editing="true"\]\s+\.widgets[\s\S]*?padding:\s*6px/);
  assert.match(sectionsCss, /\.panel\s+\.home\s+\.widget-remove[\s\S]*?top:\s*-7px[\s\S]*?left:\s*-7px/);
  assert.match(sectionsCss, /\.panel\s+\.home\s+\.widget-resize[\s\S]*?right:\s*-7px[\s\S]*?bottom:\s*-7px/);
  assert.match(quickCss, /#island\s*\{\s*--quick-card-width:\s*644px/);
  assert.match(quickCss, /#island\[data-ai-mode="translate"\]\s*\{\s*--quick-card-width:\s*660px/);
  assert.match(quickCss, /#island\[data-ai-mode="ocr"\]\s*\{\s*--quick-card-width:\s*560px/);
  assert.match(quickCss, /#island\[data-shape="ai-input"\]\s*\{[^}]*\bwidth:\s*var\(--quick-card-width\)/);
  assert.match(quickCss, /#ai-input-view\s*\{[^}]*\bwidth:\s*var\(--quick-card-width\)/);
  assert.match(quickCss, /#island\[data-shape="voice"\][\s\S]*?width:\s*544px/);
  assert.match(quickCss, /textarea\.voice-transcript[\s\S]*?padding:\s*10px\s+14px/);
  assert.match(quickCss, /:root\[data-theme="light"\]\s+#ai-ocr-pane[\s\S]*?background-color:\s*transparent\s*!important/);
});

test('Coucou-inspired matte tokens, Split-Stage sessions & fenced chat code blocks', () => {
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));

  assert.match(shellCss, /--glass:\s*#000000;/);
  assert.match(shellCss, /--surface-1:\s*#141518;/);
  assert.match(shellCss, /--code-well-bg:\s*#0e0f11;/);
  assert.match(sectionsCss, /\.panel\s+\.session-stage\s*\{/);
  assert.match(sectionsCss, /\.panel\s+\.sessions\[data-count="1"\]\s+\.session\s*\{/);
  assert.match(sectionsCss, /\.panel\s+\.msg-code-block\s*\{/);
});

test('ai-logic extractDiff & applyEvent capture bounded live diffs and reset on UserPromptSubmit', () => {
  const aiLogic = require('../main/ai-logic');
  const session = aiLogic.createSession({ session_id: 's-diff', cwd: 'C:\\Repo' }, 'claude');
  assert.equal(session.diff, null);

  aiLogic.applyEvent(session, {
    hook_event_name: 'PreToolUse',
    tool_name: 'Edit',
    tool_input: {
      file_path: 'C:\\Repo\\renderer\\redesign-shell.css',
      old_string: '  --glass: #0e1015;\n  --stroke: rgba(255,255,255,0.12);',
      new_string: '  --glass: #070709;\n  --surface-1: #131418;\n  --stroke: rgba(255,255,255,0.075);',
    },
  });

  assert.ok(session.diff);
  assert.equal(session.diff.file, 'redesign-shell.css');
  assert.equal(session.diff.path, 'renderer/redesign-shell.css');
  assert.equal(session.diff.ext, 'CSS');
  assert.equal(session.diff.removed, 2);
  assert.equal(session.diff.added, 3);
  assert.ok(session.diff.lines.some((line) => line.kind === 'del' && line.text.includes('#0e1015')));
  assert.ok(session.diff.lines.some((line) => line.kind === 'add' && line.text.includes('#070709')));

  const multi = aiLogic.extractDiff(
    'MultiEdit',
    {
      file_path: 'C:\\Repo\\main\\app.js',
      edits: [
        { old_string: 'const a = 1;', new_string: 'const a = 2;' },
        { old_string: 'const b = 3;', new_string: 'const b = 4;\nconst c = 5;' },
      ],
    },
    'C:\\Repo'
  );
  assert.equal(multi.file, 'app.js');
  assert.equal(multi.ext, 'JS');
  assert.equal(multi.removed, 2);
  assert.equal(multi.added, 3);

  const manyLines = Array.from({ length: 140 }, (_, i) => `const x${i} = '${'k'.repeat(200)}';`).join('\n');
  const writeDiff = aiLogic.extractDiff(
    'Write',
    { file_path: 'C:\\Repo\\docs\\new.ts', content: manyLines },
    'C:\\Repo'
  );
  assert.equal(writeDiff.ext, 'TS');
  assert.equal(writeDiff.added, 140);
  assert.ok(writeDiff.lines.length <= 120);
  assert.ok(writeDiff.lines.every((line) => line.text.length <= 160));

  const oldHuge = Array.from({ length: 90 }, (_, i) => `old_${i}`).join('\n');
  const newHuge = Array.from({ length: 90 }, (_, i) => `new_${i}`).join('\n');
  const balancedDiff = aiLogic.extractDiff(
    'Edit',
    { file_path: 'C:\\Repo\\docs\\huge.md', old_string: oldHuge, new_string: newHuge },
    'C:\\Repo'
  );
  assert.equal(balancedDiff.removed, 90);
  assert.equal(balancedDiff.added, 90);
  assert.equal(balancedDiff.lines.length, 120);
  assert.ok(balancedDiff.lines.some((line) => line.kind === 'del'));
  assert.ok(balancedDiff.lines.some((line) => line.kind === 'add'));

  aiLogic.applyEvent(session, { hook_event_name: 'UserPromptSubmit', prompt: 'Nuevo turno' });
  assert.equal(session.diff, null);
  assert.deepEqual(session.diffs, []);
  assert.deepEqual(session.events, []);
});

test('Coucou spring curves, adapted Clawd/Kitten emotes, and upgraded Focus & Agenda', () => {
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));
  const companionCss = stripCssComments(read('renderer/companion.css'));
  const kittenCss = stripCssComments(read('renderer/kitten.css'));
  const html = read('renderer/index.html');
  const clawdJs = read('renderer/modules/clawd.js');

  assert.match(shellCss, /--ease-coucou:\s*cubic-bezier\(0\.3,\s*1\.2,\s*0\.4,\s*1\);/);
  assert.match(shellCss, /--ease-coucou-close:\s*cubic-bezier\(0\.45,\s*0,\s*0\.2,\s*1\);/);

  assert.match(html, /class="clawd-blush"/);
  assert.match(html, /class="clawd-hearts"/);
  assert.match(html, /class="section-calendar"/);
  assert.match(html, /id="agenda-progress-fill"/);

  assert.match(companionCss, /\[data-section="agenda"\]\s+\.section-calendar/);
  assert.match(companionCss, /\.clawd-blush\s*\{/);
  assert.match(companionCss, /\.clawd-hearts\s*\{/);
  assert.match(kittenCss, /\.clawd\[data-mascot="kitten"\]\s+\.clawd-blush/);
  assert.match(kittenCss, /\.clawd\[data-mascot="kitten"\]\s+\.clawd-hearts/);

  for (const fn of ['squash', 'loveEmote', 'proudEmote', 'approvalBounce', 'taskDone', 'focusStart']) {
    assert.match(clawdJs, new RegExp(`\\b${fn}\\b`), `clawd.js must define ${fn}`);
  }

  assert.match(sectionsCss, /\.panel\s+\.focus\s+\.link-btn\s*\{/);
  assert.doesNotMatch(sectionsCss, /\.panel\s+\.link-card\b/);
  assert.match(sectionsCss, /\.panel\s+\.agenda-progress-track\s*\{/);
});

test('Coucou Notch redesign, top bezel + overflow popover, Hero Home, and waving drop-down greeting', () => {
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const placementCss = read('renderer/island-placement.css');
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));
  const quickCss = stripCssComments(read('renderer/redesign-quick.css'));
  const html = read('renderer/index.html');
  const clawdJs = read('renderer/modules/clawd.js');
  const islandJs = read('renderer/modules/island.js');
  const tabsJs = read('renderer/modules/tabs.js');
  const homeJs = read('renderer/modules/home.js');
  const coucouHomeJs = read('renderer/modules/coucou-home.js');
  const mainJs = read('renderer/modules/main.js');
  const studioJs = read('renderer/modules/studio.js');

  assert.ok(fs.existsSync(path.join(ROOT, 'assets/fonts/PlusJakartaSansVariable.ttf')));
  assert.ok(fs.existsSync(path.join(ROOT, 'assets/fonts/PlusJakartaSans-LICENSE.txt')));
  assert.match(html, /PlusJakartaSansVariable\.ttf/);
  assert.match(html, /id="island-greeting"/);
  assert.match(html, /class="coucou-greeting-card"/);
  assert.match(html, /id="coucou-mini-dots"/);
  assert.match(html, /id="coucou-more-btn"[^>]*popovertarget="coucou-more-menu"/);
  assert.match(html, /id="coucou-more-menu"\s+popover="auto"/);
  assert.match(html, /id="coucou-home"/);
  assert.match(html, /id="home-clawd-stage"/);

  assert.match(shellCss, /@font-face\s*\{[^}]*font-family:\s*'Plus Jakarta Sans'/);
  assert.match(shellCss, /--font-display:\s*'Plus Jakarta Sans'/);
  assert.match(placementCss, /:root\[data-island-style="attached"\]\s+\.island-placement\s*\{[^}]*--notch-shoulders:\s*1/);
  assert.match(placementCss, /\[data-dock-idle="true"\]\s+\.island-placement\[data-shape="bar"\]\s*\{[^}]*--island-gap:\s*0px/);
  assert.doesNotMatch(placementCss, /data-shape="mini"/, 'la isla cerrada sigue la silueta elegida');
  assert.match(shellCss, /\.stage::before,\s*\.stage::after\s*\{[^}]*opacity:\s*var\(--notch-shoulders\)/);
  assert.match(shellCss, /@supports\s*\(position-area:\s*block-end\)/);
  assert.match(shellCss, /@starting-style\s*\{/);
  assert.match(shellCss, /transition-behavior:\s*allow-discrete;/);
  assert.match(shellCss, /color-mix\(in oklab,/);
  assert.match(shellCss, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(shellCss, /#island\[data-shape="pill"\]\[data-greeting="true"\][\s\S]*?width:\s*480px;[\s\S]*?height:\s*188px/);

  for (const css of [shellCss, sectionsCss, quickCss]) {
    assert.doesNotMatch(css, /\bfilter:\s*blur\(/i);
    assert.doesNotMatch(css, /\bbackdrop-filter:\s*blur\(/i);
    assert.doesNotMatch(css, /\binfinite\b/i);
  }

  assert.match(sectionsCss, /\.coucou-hero-card\b/);
  assert.match(sectionsCss, /\.coucou-pills-card\b/);
  assert.match(sectionsCss, /\.panel\s+\.clip\[data-kind="code"\]/);
  assert.match(sectionsCss, /color-mix\(in oklab,/);

  assert.match(clawdJs, /export function greetClawd\b/);
  assert.match(clawdJs, /export function syncClawdMount\b/);
  assert.match(islandJs, /export function startLaunchGreeting\b/);
  assert.match(islandJs, /greetingUntil\b/);
  assert.match(islandJs, /if\s*\(now\s*<\s*greetingUntil\)\s*return\s*'pill';/);
  assert.doesNotMatch(islandJs, /from ['"]\.\/clawd\.js['"]/);
  assert.match(tabsJs, /export function syncCoucouOverflow\b/);
  assert.match(tabsJs, /island\.dataset\.viewTab\s*=\s*tab/);
  assert.match(homeJs, /syncClawdMount\(\)/);
  assert.match(coucouHomeJs, /export function initCoucouHome\b/);
  assert.match(mainJs, /initCoucouHome\(\)/);
  assert.match(mainJs, /__notchGreeting\b/);
  assert.match(studioJs, /planPanelPiece\(pose/);
  assert.match(studioJs, /handoff\?\.delay/);
});

test('M3 main process stopIdleWatch, stopTasks, stopSchedule, stopPomodoro clean timers and listeners idempotently', () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const idleTarget = path.join(ROOT, 'main/idle.js');
  const tasksTarget = path.join(ROOT, 'main/tasks.js');
  const scheduleTarget = path.join(ROOT, 'main/schedule.js');
  const pomodoroTarget = path.join(ROOT, 'main/pomodoro.js');

  for (const p of [idleTarget, tasksTarget, scheduleTarget, pomodoroTarget]) {
    delete require.cache[p];
  }

  const listeners = new Map();
  const powerMonitorStub = {
    getSystemIdleTime: () => 0,
    on(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, new Set());
      listeners.get(evt).add(fn);
    },
    off(evt, fn) {
      listeners.get(evt)?.delete(fn);
    },
    removeListener(evt, fn) {
      listeners.get(evt)?.delete(fn);
    },
  };

  let closedNotifications = 0;
  function MockNotification() {}
  MockNotification.isSupported = () => true;
  MockNotification.prototype.on = () => {};
  MockNotification.prototype.show = () => {};
  MockNotification.prototype.close = () => { closedNotifications += 1; };

  const electronStub = {
    powerMonitor: powerMonitorStub,
    Notification: MockNotification,
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
    app: { getPath: () => ROOT, isPackaged: false },
  };

  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return electronStub;
    return originalLoad.apply(this, arguments);
  };

  try {
    const idle = require(idleTarget);
    const tasks = require(tasksTarget);
    const schedule = require(scheduleTarget);
    const pomodoro = require(pomodoroTarget);

    idle.startIdleWatch();
    assert.ok((listeners.get('lock-screen')?.size || 0) >= 1);
    assert.ok((listeners.get('resume')?.size || 0) >= 1);
    idle.stopIdleWatch();
    idle.stopIdleWatch();
    assert.equal(listeners.get('lock-screen')?.size || 0, 0);
    assert.equal(listeners.get('unlock-screen')?.size || 0, 0);
    assert.equal(listeners.get('suspend')?.size || 0, 0);

    tasks.stopTasks();
    tasks.stopTasks();
    schedule.stopSchedule();
    schedule.stopSchedule();

    const { state } = require(path.join(ROOT, 'main/state.js'));
    const prevMinutes = state.settings.pomodoroMinutes;
    state.settings.pomodoroMinutes = 25;
    try {
      pomodoro.startPomodoro();
      assert.equal(pomodoro.getPomodoroState().status, 'running');
      pomodoro.stopPomodoro();
      pomodoro.stopPomodoro();
      assert.equal(closedNotifications >= 0, true);
    } finally {
      state.settings.pomodoroMinutes = prevMinutes;
    }
  } finally {
    Module._load = originalLoad;
    for (const p of [idleTarget, tasksTarget, scheduleTarget, pomodoroTarget]) {
      delete require.cache[p];
    }
  }
});

test('M3 GPU battery progress, clean Spanish clipboard copy, popover guards & accessibility contracts', () => {
  const batteryJs = read('renderer/modules/battery.js');
  assert.match(batteryJs, /style\.setProperty\(\s*'--level'/);
  assert.doesNotMatch(batteryJs, /chargingBatteryLevel\.setAttribute\(\s*'width'/);

  const clipboardJs = read('renderer/modules/clipboard.js');
  assert.doesNotMatch(clipboardJs, /▶/);
  assert.match(clipboardJs, /No se guarda lo que copias\. Pulsa Reanudar para seguir\./);
  assert.match(clipboardJs, /claimPanelPopover/);
  assert.match(clipboardJs, /releasePanelPopover/);

  const homeJs = read('renderer/modules/home.js');
  const agendaJs = read('renderer/modules/agenda.js');
  assert.match(homeJs, /typeof claimPanelPopover === 'function'/);
  assert.match(agendaJs, /typeof claimPanelPopover === 'function'/);

  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));
  const quickCss = stripCssComments(read('renderer/redesign-quick.css'));

  assert.match(shellCss, /--panel-radius:\s*24px/);
  assert.match(shellCss, /--r-popover:\s*20px/);
  assert.match(shellCss, /--r-card:\s*16px/);
  assert.match(shellCss, /--r-nested:\s*10px/);
  assert.match(shellCss, /--r-control:\s*8px/);
  assert.match(shellCss, /@media\s*\(forced-colors:\s*active\)[\s\S]*?#bubbles[\s\S]*?#computer-status[\s\S]*?#home-empty-add/);
  assert.match(sectionsCss, /#island\[data-shape="game-prompt"\]/);
  assert.match(sectionsCss, /\.panel\s+#note-preview:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring\)/);
  assert.match(quickCss, /#computer-status/);
  assert.match(quickCss, /@media\s*\(forced-colors:\s*active\)[\s\S]*?#computer-status/);

  const m3Sheets = [
    'styles.css', 'studio.css', 'liquid-glass.css', 'companion.css', 'gaming.css',
    'battery-widget.css', 'file-tools.css', 'workspaces.css', 'christmas.css',
    'kitten.css', 'redesign-shell.css', 'redesign-sections.css', 'redesign-quick.css',
  ];
  for (const name of m3Sheets) {
    const css = stripCssComments(read(`renderer/${name}`));
    for (const m of css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/gi)) {
      assert.ok(parseFloat(m[1]) >= 10, `${name} contains < 10px font-size: ${m[0]}`);
    }
    assert.doesNotMatch(css, /\b(?:backdrop-)?filter:\s*[^;]*blur\(/i, `${name} must not contain blur()`);
  }
});

test('M3 Iteration 2 — panel.js mutual exclusion via MutationObserver under main.js init order & .link-edit', async () => {
  const { planPanelHandoff, planTabMarker } = await import('../renderer/modules/panel-motion.js');
  const vm = require('node:vm');
  const panelSrc = read('renderer/modules/panel.js');
  assert.doesNotMatch(panelSrc, /chat-model-close/, 'panel.js must not reference non-existent #chat-model-close');
  assert.match(panelSrc, /chat-model-menu-close/, 'panel.js must reference #chat-model-menu-close');
  assert.match(panelSrc, /typeof MutationObserver !== 'function'/, 'panel.js must guard MutationObserver');
  assert.doesNotMatch(panelSrc, /\$\('chat-model-trigger'\)\?\.addEventListener/, 'panel.js must not use click listener on #chat-model-trigger');
  assert.doesNotMatch(panelSrc, /\$\('link-add'\)\?\.addEventListener/, 'panel.js must not use click listener on #link-add');

  const observers = [];
  let pendingRecords = [];
  let flushScheduled = false;
  function scheduleFlush() {
    if (flushScheduled) return;
    flushScheduled = true;
    queueMicrotask(() => {
      flushScheduled = false;
      const batch = pendingRecords;
      pendingRecords = [];
      for (const obs of observers) {
        const matched = batch.filter((r) => obs.target === r.target && (!obs.filter || obs.filter.includes(r.attributeName)));
        if (matched.length) obs.cb(matched, obs.instance);
      }
    });
  }
  const flushMutations = () => new Promise((resolve) => queueMicrotask(() => queueMicrotask(resolve)));

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._entry = null;
    }
    observe(target, opts = {}) {
      this._entry = { target, filter: opts.attributeFilter || null, cb: this._cb, instance: this };
      observers.push(this._entry);
    }
    disconnect() {
      const idx = observers.indexOf(this._entry);
      if (idx >= 0) observers.splice(idx, 1);
    }
  }

  let activeEl = null;
  const byId = new Map();
  class FakeEl {
    constructor(tag, id = '') {
      this.tagName = tag.toUpperCase();
      this.id = id;
      this.children = [];
      this.parentElement = null;
      this.dataset = {};
      this.attrs = {};
      this._listeners = new Map();
      this._classes = new Set();
      this._hidden = false;
      this.inert = false;
      this.disabled = false;
      this.readOnly = false;
      this.value = '';
      this.textContent = '';
      this.title = '';
      this.tabIndex = 0;
      this._popoverOpen = false;
      this.classList = {
        add: (...c) => c.forEach((x) => this._classes.add(x)),
        remove: (...c) => c.forEach((x) => this._classes.delete(x)),
        toggle: (x, f) => (f === undefined ? (this._classes.has(x) ? this._classes.delete(x) : this._classes.add(x)) : (f ? this._classes.add(x) : this._classes.delete(x))),
        contains: (x) => this._classes.has(x),
      };
      this.style = { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' };
      this.options = [];
      if (id) byId.set(id, this);
    }
    get className() { return [...this._classes].join(' '); }
    set className(val) { this._classes = new Set(String(val || '').split(/\s+/).filter(Boolean)); }
    get hidden() { return this._hidden; }
    set hidden(val) {
      const next = Boolean(val);
      if (next === this._hidden) return;
      this._hidden = next;
      pendingRecords.push({ type: 'attributes', attributeName: 'hidden', target: this });
      scheduleFlush();
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === 'object') {
          n.parentElement = this;
          this.children.push(n);
        }
      }
    }
    appendChild(node) {
      this.append(node);
      return node;
    }
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const arr = this._listeners.get(type);
      if (arr) this._listeners.set(type, arr.filter((f) => f !== fn));
    }
    dispatchEvent(evt) {
      const event = { target: this, currentTarget: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...evt };
      for (const fn of this._listeners.get(event.type) || []) fn(event);
      return !event.defaultPrevented;
    }
    click() { this.dispatchEvent({ type: 'click' }); }
    animate() { return { cancel() {}, finish() {}, playState: 'finished', onfinish: null }; }
    focus() { activeEl = this; }
    blur() { if (activeEl === this) activeEl = null; }
    select() {}
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'hidden') this.hidden = true;
    }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) {
      delete this.attrs[k];
      if (k === 'hidden') this.hidden = false;
    }
    hasAttribute(k) { return Object.hasOwn(this.attrs, k); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) {
      if (sel === ':popover-open') return this._popoverOpen;
      return sel.split(',').some((part) => {
        const s = part.trim();
        if (!s) return false;
        const tokens = s.match(/(?:^[a-z0-9-]+|#[a-z0-9_-]+|\.[a-z0-9_-]+|\[[^\]]+\])/gi);
        if (!tokens || tokens.join('') !== s) return false;
        return tokens.every((tok) => {
          if (tok.startsWith('#')) return this.id === tok.slice(1);
          if (tok.startsWith('.')) return this._classes.has(tok.slice(1));
          if (tok.startsWith('[')) {
            const m = tok.slice(1, -1).match(/^([^\s=]+)(?:="([^"]*)")?$/);
            if (!m) return false;
            const [, attr, val] = m;
            if (attr === 'hidden') return val === undefined ? this._hidden : String(this._hidden) === val;
            if (attr.startsWith('data-')) {
              const key = attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
              const actual = this.dataset[key];
              return val === undefined ? actual !== undefined : actual === val;
            }
            return val === undefined ? this.hasAttribute(attr) : this.attrs[attr] === val;
          }
          return this.tagName.toLowerCase() === tok.toLowerCase();
        });
      });
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    showPopover() {
      this._popoverOpen = true;
      this.dispatchEvent({ type: 'toggle', newState: 'open' });
    }
    hidePopover() {
      this._popoverOpen = false;
      this.dispatchEvent({ type: 'toggle', newState: 'closed' });
    }
    reportValidity() { return true; }
    getBoundingClientRect() { return { top: 0, left: 0, right: 100, bottom: 40, width: 100, height: 40 }; }
  }

  const root = new FakeEl('div', 'root');
  const stage = new FakeEl('div', 'stage');
  const island = new FakeEl('div', 'island');
  const panelEl = new FakeEl('div');
  panelEl.classList.add('panel');
  const viewsEl = new FakeEl('div');
  viewsEl.classList.add('views');
  const tabbarEl = new FakeEl('nav', 'tabbar');
  const topbarNav = new FakeEl('div');
  topbarNav.append(tabbarEl);
  const tabIndicator = new FakeEl('span', 'tab-indicator');
  panelEl.append(topbarNav, tabIndicator, viewsEl);
  island.append(panelEl);
  stage.append(island);
  root.append(stage);

  for (const name of ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming']) {
    const view = new FakeEl('section');
    view.classList.add('view');
    view.dataset.view = name;
    viewsEl.append(view);
    const tab = new FakeEl('button');
    tab.classList.add('tab');
    tab.dataset.tab = name;
    tabbarEl.append(tab);
  }

  for (const id of [
    'panel-collapse', 'coucou-more-btn', 'coucou-more-menu',
    'notices-button', 'notices-count', 'notices', 'notices-list', 'notices-empty', 'notices-clear', 'status-dot',
    'alert', 'alert-icon', 'alert-app-img', 'alert-title', 'alert-body', 'alert-time',
    'chat-model-trigger', 'chat-model-current', 'chat-model-menu', 'chat-model-menu-title', 'chat-model-menu-close',
    'chat-gemini-models', 'chat-gemini-model-form', 'chat-gemini-model-id', 'chat-gemini-model-error', 'chat-model-gemini',
    'chat-claude-models', 'chat-claude-unavailable', 'chat-gemini-unavailable',
    'links-grid', 'links-empty', 'links-empty-text', 'links-total', 'links-search', 'link-add', 'link-editor',
    'link-editor-title', 'link-editor-close', 'link-cancel', 'link-name', 'link-url', 'link-save', 'link-delete', 'link-editor-error',
    'agenda-task-drawer', 'agenda-ical-drawer', 'agenda-task-form-title', 'agenda-task-title', 'agenda-task-time',
    'agenda-task-urgent', 'agenda-task-delete', 'agenda-task-when', 'agenda-task-feedback', 'agenda-ical-btn',
    'agenda-ical-input', 'agenda-ical-feedback', 'agenda-ical-close', 'agenda-task-save', 'agenda-task-cancel',
    'agenda-add-task-btn', 'agenda-edit-task-btn', 'agenda-task-form', 'agenda-ical-form',
    'agenda-prev-month', 'agenda-next-month', 'agenda-today-btn', 'agenda-grid', 'agenda-month-label',
    'agenda-day-label', 'agenda-day-sub', 'agenda-events-list', 'agenda-events-empty', 'agenda-todo-list',
    'agenda-todo-empty', 'agenda-todo-ratio', 'agenda-progress-fill', 'agenda-sync-meta', 'agenda-ical-dot',
    'agenda-date-weekday', 'agenda-date-label',
    'face', 'island-greeting', 'status-text', 'status-battery', 'status-dot-alt',
    'island-clock', 'island-song-progress', 'activity', 'activity-title', 'activity-sub',
    'island-bottom-spill', 'bubble-pomodoro',
  ]) {
    const tag = id.includes('form') || id === 'link-editor' ? 'form' : id.includes('input') || id === 'links-search' || id === 'link-name' || id === 'link-url' ? 'input' : id === 'chat-model-gemini' ? 'select' : 'div';
    const el = new FakeEl(tag, id);
    panelEl.append(el);
  }
  byId.get('chat-model-menu')._hidden = true;
  byId.get('link-editor')._hidden = true;
  byId.get('agenda-task-drawer')._hidden = true;
  byId.get('agenda-ical-drawer')._hidden = true;
  byId.get('chat-gemini-model-form').append(new FakeEl('button'));

  const docListeners = new Map();
  const mockDoc = {
    hidden: false,
    documentElement: new FakeEl('html'),
    get activeElement() { return activeEl; },
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => root.querySelector(sel),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    createElement: (tag) => new FakeEl(tag),
    createElementNS: (_ns, tag) => new FakeEl(tag),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (arr) docListeners.set(type, arr.filter((f) => f !== fn));
    },
  };

  let expandedCb = null;
  const mockWindow = {
    addEventListener() {},
    getSelection: () => ({ toString: () => '' }),
    notch: {
      setMouseInteractive() {},
      expand() {},
      collapse() {},
      setCurrentTab() {},
      onShowTab() {},
      onExpandedChange(cb) { expandedCb = cb; },
      onFullscreenChange() {},
      onPausedChange() {},
      showContextMenu() {},
      notices: { clear() {}, onAdd() {}, onRemove() {} },
      links: {
        onChange() {},
        open() {},
        details: async (id) => ({ id, name: 'GitHub', url: 'https://github.com', color: '#111111', local: false }),
        save: async () => ({ ok: true }),
        remove: async () => ({ ok: true }),
      },
      agenda: {
        getState: async () => ({ events: [], tasks: [], calendar: {} }),
        onChange() {},
      },
      tasks: { onChange() {} },
      calendar: { onChange() {} },
    },
  };

  function stripEsm(src) {
    return src
      .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
      .replace(/\bexport\s+default\s+/g, '')
      .replace(/\bexport\s+(?:const|let)\s+/g, 'var ')
      .replace(/\bexport\s+(?=(?:async\s+)?function\b|var\b|class\b)/g, '');
  }

  function loadModule(rel, deps) {
    const context = vm.createContext({
      console, Math, Number, String, Boolean, Array, Object, Map, Set, Promise, Date, RegExp, Error, JSON, Intl,
      setTimeout, clearTimeout, setInterval, clearInterval,
      document: mockDoc,
      window: mockWindow,
      Element: FakeEl,
      HTMLElement: FakeEl,
      MutationObserver: MockMutationObserver,
      ResizeObserver: class { observe() {} disconnect() {} },
      getComputedStyle: () => ({ opacity: '1', translate: '0 0', display: 'block', getPropertyValue: () => 'ease-out' }),
      ...deps,
    });
    vm.runInContext(stripEsm(read(rel)), context, { filename: rel });
    return context;
  }

  const utils = loadModule('renderer/modules/utils.js', {});
  const stateMod = loadModule('renderer/modules/state.js', {});
  const islandMod = loadModule('renderer/modules/island.js', {
    $: utils.$, getMotionScale: utils.getMotionScale, isMotionReduced: utils.isMotionReduced, state: stateMod.state,
    wakeEyes() {}, lookAt() {}, resetLook() {}, updateMood() {}, popEyes() {},
  });
  const tabsMod = loadModule('renderer/modules/tabs.js', {
    planPanelHandoff, planTabMarker,
    $: utils.$, animate: utils.animate, cssEasing: utils.cssEasing, prettyAccelerator: utils.prettyAccelerator,
    getMotionScale: utils.getMotionScale, isMotionReduced: utils.isMotionReduced, state: stateMod.state,
  });
  const panelMod = loadModule('renderer/modules/panel.js', {
    $: utils.$, state: stateMod.state, hasOwnControls: stateMod.hasOwnControls,
    getActivity: islandMod.getActivity, handlePanelToggle: islandMod.handlePanelToggle, updateShape: islandMod.updateShape,
    showTab: tabsMod.showTab, showTabByOffset: tabsMod.showTabByOffset, paintTabIndicator: tabsMod.paintTabIndicator, popEyes() {},
  });
  const linksMod = loadModule('renderer/modules/links.js', {
    $: utils.$, animate: utils.animate, state: stateMod.state, getCurrentTab: tabsMod.getCurrentTab,
  });
  const noticesMod = loadModule('renderer/modules/notices.js', {
    $: utils.$, animate: utils.animate, cssEasing: utils.cssEasing, setText: utils.setText, getMotionScale: utils.getMotionScale,
    state: stateMod.state, showAlert: islandMod.showAlert, updateShape: islandMod.updateShape,
    claimPanelPopover: panelMod.claimPanelPopover, releasePanelPopover: panelMod.releasePanelPopover,
    onPanelChange: panelMod.onPanelChange, onTabChange: tabsMod.onTabChange,
  });
  const chatModelsMod = loadModule('renderer/modules/chat-models.js', {
    $: utils.$, animate: utils.animate, cssEasing: utils.cssEasing, getMotionScale: utils.getMotionScale,
    setText: utils.setText, shortModel: utils.shortModel, state: stateMod.state, CLAUDE_NAMES: {}, geminiName: () => '', geminiPicks: () => [],
    onPanelChange: panelMod.onPanelChange, onTabChange: tabsMod.onTabChange, localAiName: () => 'Qwen3.5 4B',
  });
  const agendaMod = loadModule('renderer/modules/agenda.js', {
    $: utils.$, animate: utils.animate, createMotionGroup: utils.createMotionGroup, capitalize: utils.capitalize,
    cssEasing: utils.cssEasing, getMotionScale: utils.getMotionScale,
    setText: utils.setText, state: stateMod.state,
    claimPanelPopover: panelMod.claimPanelPopover, releasePanelPopover: panelMod.releasePanelPopover,
    onPanelChange: panelMod.onPanelChange, onTabChange: tabsMod.onTabChange, getCurrentTab: tabsMod.getCurrentTab,
    onClockTick() {}, reactClawd() {},
    syncNoteTasks() {},
  });

  // Exact main.js init order: initPanel -> initTabs -> initLinks -> initNotices -> initChatModels -> initAgenda
  panelMod.initPanel();
  tabsMod.initTabs();
  linksMod.initLinks();
  noticesMod.initNotices();
  chatModelsMod.initChatModels(() => {});
  agendaMod.initAgenda();
  expandedCb(true);
  stateMod.state.chat.provider = 'claude';

  const chatMenu = byId.get('chat-model-menu');
  const linkEditor = byId.get('link-editor');
  const noticesEl = byId.get('notices');
  const moreMenu = byId.get('coucou-more-menu');
  const taskDrawer = byId.get('agenda-task-drawer');

  // 1. Open #chat-model-menu, then open #notices -> #chat-model-menu closes
  byId.get('chat-model-trigger').click();
  await flushMutations();
  assert.equal(chatMenu.hidden, false);
  byId.get('notices-button').click();
  assert.equal(noticesEl.classList.contains('is-open'), true);
  assert.equal(chatMenu.hidden, true, 'Opening #notices must close #chat-model-menu via #chat-model-menu-close');

  // 2. Open #chat-model-menu, then open #coucou-more-menu -> #chat-model-menu closes
  byId.get('notices-button').click(); // close notices
  byId.get('chat-model-trigger').click();
  await flushMutations();
  assert.equal(chatMenu.hidden, false);
  moreMenu.showPopover();
  assert.equal(chatMenu.hidden, true, 'Opening #coucou-more-menu must close #chat-model-menu');
  moreMenu.hidePopover();

  // 3. Open #agenda-task-drawer on agenda, switch to focus, open #link-editor via #link-add -> #agenda-task-drawer closes
  tabsMod.showTab('agenda');
  agendaMod.openTaskDrawer('add');
  assert.equal(taskDrawer.hidden, false);
  tabsMod.showTab('focus');
  byId.get('link-add').click();
  await flushMutations();
  assert.equal(linkEditor.hidden, false);
  assert.equal(taskDrawer.hidden, true, 'Opening #link-editor via #link-add must close #agenda-task-drawer');

  // 4. Close #link-editor, focus #links-search, then open #notices -> focus NOT stolen to #link-add
  byId.get('link-cancel').click();
  await flushMutations();
  assert.equal(linkEditor.hidden, true);
  byId.get('links-search').focus();
  assert.equal(mockDoc.activeElement, byId.get('links-search'));
  byId.get('notices-button').click();
  assert.notEqual(mockDoc.activeElement, byId.get('link-add'), 'Opening #notices after #link-editor closed must not steal focus to #link-add');
  byId.get('notices-button').click(); // close notices

  // 5. Open #agenda-task-drawer, click .link-edit -> #agenda-task-drawer closes & #link-editor opens; then #notices closes #link-editor
  linksMod.setLinks([{ id: 'l1', name: 'GitHub', host: 'github.com', color: '#111111', textColor: '#ffffff', initial: 'G' }]);
  agendaMod.openTaskDrawer('add');
  assert.equal(taskDrawer.hidden, false);
  const editBtn = byId.get('links-grid').querySelector('.link-edit');
  assert.ok(editBtn, '.link-edit button must exist');
  editBtn.click();
  await flushMutations();
  assert.equal(linkEditor.hidden, false, 'Clicking .link-edit must open #link-editor');
  assert.equal(taskDrawer.hidden, true, 'Opening #link-editor via .link-edit must close #agenda-task-drawer');
  byId.get('notices-button').click();
  assert.equal(linkEditor.hidden, true, 'Opening #notices must close #link-editor opened via .link-edit');
  byId.get('notices-button').click(); // close notices to clear minute update timer
  expandedCb(false);

  // 6. Safe fallback when MutationObserver is unavailable
  const noMoMockDoc = {
    ...mockDoc,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };
  let noMoExpandedCb = null;
  const noMoWindow = {
    ...mockWindow,
    notch: {
      ...mockWindow.notch,
      onExpandedChange(cb) { noMoExpandedCb = cb; },
    },
  };
  const noMoContext = vm.createContext({
    console, Math, Number, String, Boolean, Array, Object, Map, Set, Promise,
    document: noMoMockDoc, window: noMoWindow, Element: FakeEl, HTMLElement: FakeEl,
    $: utils.$, state: stateMod.state, hasOwnControls: stateMod.hasOwnControls,
    getActivity: islandMod.getActivity, handlePanelToggle: islandMod.handlePanelToggle, updateShape: islandMod.updateShape,
    showTab: tabsMod.showTab, showTabByOffset: tabsMod.showTabByOffset, paintTabIndicator: tabsMod.paintTabIndicator, popEyes() {},
  });
  vm.runInContext(stripEsm(panelSrc), noMoContext, { filename: 'renderer/modules/panel.js' });
  assert.doesNotThrow(() => noMoContext.initPanel(), 'initPanel must handle missing MutationObserver');
  noMoExpandedCb?.(true);
  let fallbackClosed = false;
  noMoContext.claimPanelPopover(() => { fallbackClosed = true; });
  linkEditor.hidden = false;
  panelEl.click();
  await flushMutations();
  assert.equal(fallbackClosed, true, 'Fallback click listener must claim popover when #link-editor opens without MutationObserver');
  noMoExpandedCb?.(false);
});

test('M3 Iteration 2 — light #ai-input-view --quick-accent & .event-arc-points circle.is-past meet WCAG contrast >= 4.5:1', () => {
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const quickCss = stripCssComments(read('renderer/redesign-quick.css'));
  const stylesCss = stripCssComments(read('renderer/styles.css'));

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mixRgb(fg, bg, weight) {
    return fg.map((v, i) => v * weight + bg[i] * (1 - weight));
  }
  function relLum(rgb) {
    const c = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    const l1 = relLum(a);
    const l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  const lightBlockMatch = shellCss.match(/:root\[data-theme="light"\][^{]*\{([^}]*)\}/);
  assert.ok(lightBlockMatch, 'redesign-shell.css must define light theme tokens');
  const lightBlock = lightBlockMatch[1];
  const tokenVal = (name) => {
    const m = lightBlock.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
    assert.ok(m, `Missing light token ${name}`);
    return m[1];
  };
  const white = hexToRgb(tokenVal('--surface-1'));
  const glass = hexToRgb(tokenVal('--glass'));
  const tokens = {
    '--info': tokenVal('--info'),
    '--claude-color': tokenVal('--claude-color'),
    '--ai-color': tokenVal('--ai-color'),
  };

  function resolveAccent(raw) {
    const varMatch = raw.match(/var\(\s*(--[a-z-]+)(?:\s*,\s*(#[0-9a-fA-F]{6}))?\s*\)/i);
    if (varMatch) return tokens[varMatch[1]] || varMatch[2];
    return raw.trim();
  }

  const geminiMatch = quickCss.match(/:root\[data-theme="light"\]\s+#ai-input-view\[data-provider="gemini"\]\s*\{[^}]*--quick-accent:\s*([^;]+);/);
  const claudeMatch = quickCss.match(/:root\[data-theme="light"\]\s+#ai-input-view\[data-provider="claude"\]\s*\{[^}]*--quick-accent:\s*([^;]+);/);
  const bothMatch = quickCss.match(/:root\[data-theme="light"\]\s+#ai-input-view\[data-provider="both"\]\s*\{[^}]*--quick-accent:\s*([^;]+);/);
  assert.ok(geminiMatch && claudeMatch && bothMatch, 'redesign-quick.css must override light --quick-accent for gemini, claude, and both');

  for (const [provider, raw] of [['gemini', geminiMatch[1]], ['claude', claudeMatch[1]], ['both', bothMatch[1]]]) {
    const rgb = hexToRgb(resolveAccent(raw));
    const onWhite = contrast(rgb, white);
    const onGlass = contrast(rgb, glass);
    const onBadge13 = contrast(rgb, mixRgb(rgb, white, 0.13));
    const onGlyph16 = contrast(rgb, mixRgb(rgb, glass, 0.16));
    assert.ok(onWhite >= 4.5, `${provider} --quick-accent contrast on --surface-1 (${onWhite.toFixed(2)}) < 4.5`);
    assert.ok(onGlass >= 4.5, `${provider} --quick-accent contrast on --glass (${onGlass.toFixed(2)}) < 4.5`);
    assert.ok(onBadge13 >= 4.5, `${provider} --quick-accent contrast on 13% badge (${onBadge13.toFixed(2)}) < 4.5`);
    assert.ok(onGlyph16 >= 4.5, `${provider} --quick-accent contrast on 16% glyph (${onGlyph16.toFixed(2)}) < 4.5`);
  }

  const pastMatch = stylesCss.match(/:root\[data-theme="light"\]\s+\.event-arc-points\s+circle\.is-past\s*\{[^}]*fill:\s*rgba\(var\(--ink\),\s*([0-9.]+)\)/);
  assert.ok(pastMatch, 'styles.css must define light-theme .event-arc-points circle.is-past');
  const alpha = parseFloat(pastMatch[1]);
  assert.ok(alpha >= 0.54 && alpha < 0.85, `is-past alpha (${alpha}) must meet >= 4.5:1 while remaining distinct from .is-upcoming`);
  const pastRgb = mixRgb([0, 0, 0], white, alpha);
  const pastContrast = contrast(pastRgb, white);
  assert.ok(pastContrast >= 4.5, `.event-arc-points circle.is-past light contrast (${pastContrast.toFixed(2)}) < 4.5`);
});

test('M3 Iteration 2 — no transition:all on task controls, complete forced-colors borders, and motion/stroke polish', () => {
  const stylesCss = stripCssComments(read('renderer/styles.css'));
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));
  const quickCss = stripCssComments(read('renderer/redesign-quick.css'));

  for (const [name, css] of [['styles.css', stylesCss], ['redesign-shell.css', shellCss], ['redesign-sections.css', sectionsCss], ['redesign-quick.css', quickCss]]) {
    assert.doesNotMatch(css, /\btransition\s*:\s*all\b/i, `${name} must not use transition: all`);
  }

  assert.match(stylesCss, /\.tasks-urgent-btn\s*\{[^}]*transition:[^;]*var\(--motion-scale,\s*1\)/);
  assert.match(stylesCss, /\.task-checkbox\s*\{[^}]*transition:[^;]*var\(--motion-scale,\s*1\)/);
  assert.match(stylesCss, /\.agenda-cal-icon-btn\s+svg\s*\{[^}]*stroke-width:\s*1\.75;/);
  assert.match(stylesCss, /\.agenda-action-btn\s+svg\s*\{[^}]*stroke-width:\s*1\.9;/);

  assert.match(shellCss, /#island\[data-motion="shrink"\]:not\(\[data-shape="expanded"\]\),\s*#island\[data-panel-transition="closing"\]\s*\{[^}]*--morph-duration:\s*var\(--motion-contract,\s*calc\(340ms\s*\*\s*var\(--motion-scale,\s*1\)\)\);/);

  const fcMatch = shellCss.match(/@media\s*\(forced-colors:\s*active\)\s*\{([\s\S]*)\}\s*$/);
  assert.ok(fcMatch, 'redesign-shell.css must end with @media (forced-colors: active)');
  const fcBlock = fcMatch[1];
  for (const sel of [
    '.panel .player-main',
    '.panel .lyrics',
    '.panel .player-options',
    '.panel .composer',
    '.panel .gaming-hero',
    '.bar-progress-track',
    '.volume-track',
    '.topbar-volume-bar',
    '.focus-goal-track',
    '.panel .agenda-progress-track',
    '.focus-plan-phase',
    '.gaming-meter',
  ]) {
    assert.ok(fcBlock.includes(sel), `@media (forced-colors: active) must include border for ${sel}`);
  }
});

test('M3 Iteration 3 — .tasks-urgent-* dark & light WCAG >= 4.5:1 contrast while preserving styles.css #F43F5E', () => {
  const indexHtml = read('renderer/index.html');
  const stylesCss = stripCssComments(read('renderer/styles.css'));
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));

  assert.ok(stylesCss.includes('#F43F5E'), 'styles.css must preserve #F43F5E for fase12-tasks-water.test.js');
  assert.ok(
    indexHtml.indexOf('redesign-sections.css') > indexHtml.indexOf('styles.css'),
    'redesign-sections.css must load after styles.css in index.html cascade'
  );

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function srgbToLin(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function linToSrgb(c) {
    const cl = Math.max(0, Math.min(1, c));
    return 255 * (cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055);
  }
  function rgbToOklab([r, g, b]) {
    const lr = srgbToLin(r), lg = srgbToLin(g), lb = srgbToLin(b);
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
  }
  function oklabToRgb([L, a, b]) {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    return [
      linToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      linToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      linToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
    ];
  }
  function mixOklab(c1, c2, w) {
    const o1 = rgbToOklab(c1), o2 = rgbToOklab(c2);
    return oklabToRgb([o1[0] * w + o2[0] * (1 - w), o1[1] * w + o2[1] * (1 - w), o1[2] * w + o2[2] * (1 - w)]);
  }
  function mixRgb(fg, bg, weight) {
    return fg.map((v, i) => v * weight + bg[i] * (1 - weight));
  }
  function relLum(rgb) {
    const c = rgb.map(srgbToLin);
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    const l1 = relLum(a);
    const l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  const darkBlock = shellCss.match(/:root\s*\{([^}]*)\}/)?.[1] || '';
  const lightBlock = shellCss.match(/:root\[data-theme="light"\][^{]*\{([^}]*)\}/)?.[1] || '';
  const tokenVal = (block, name) => {
    const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
    assert.ok(m, `Missing token ${name}`);
    return hexToRgb(m[1]);
  };

  assert.match(
    sectionsCss,
    /\.panel\s+\.tasks-urgent-chip\s*\{[^}]*color:\s*var\(--danger\);[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);/s,
    'redesign-sections.css must override .panel .tasks-urgent-chip with var(--danger) and opaque var(--surface-1) 14% OKLab mix'
  );
  assert.match(
    sectionsCss,
    /\.panel\s+\.tasks-urgent-btn\[aria-pressed="true"\]\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*transparent\);[^}]*color:\s*var\(--danger\);[^}]*box-shadow:\s*inset 0 0 0 1px color-mix\(in oklab,\s*var\(--danger\)\s+35%,\s*transparent\);/s,
    'redesign-sections.css must override .panel .tasks-urgent-btn[aria-pressed="true"] with var(--danger)'
  );

  for (const [theme, block] of [['dark', darkBlock], ['light', lightBlock]]) {
    const danger = tokenVal(block, '--danger');
    const surface1 = tokenVal(block, '--surface-1');
    const codeWell = tokenVal(block, '--code-well-bg');
    const onSurface1 = contrast(danger, mixOklab(danger, surface1, 0.14));
    const onCodeWell = contrast(danger, mixRgb(danger, codeWell, 0.14));
    assert.ok(onSurface1 >= 4.5, `${theme} .tasks-urgent-chip contrast on opaque 14% OKLab --surface-1 (${onSurface1.toFixed(2)}) < 4.5`);
    assert.ok(onCodeWell >= 4.5, `${theme} .tasks-urgent-btn[aria-pressed="true"] contrast over actual parent --code-well-bg (${onCodeWell.toFixed(2)}) < 4.5`);
  }
});

test('M3 Iteration 3 — @media (forced-colors: active) SVG fill & missing progress tracks', () => {
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const fcBlock = shellCss.match(/@media\s*\(forced-colors:\s*active\)\s*\{([\s\S]*)\}\s*$/)?.[1] || '';
  assert.ok(fcBlock, 'redesign-shell.css must include @media (forced-colors: active)');

  const bgHighlightRule = fcBlock.match(/([^{}]*)\{\s*background:\s*Highlight\s*!important;\s*forced-color-adjust:\s*none;\s*\}/);
  assert.ok(bgHighlightRule, 'forced-colors must include background: Highlight !important rule');
  assert.ok(!bgHighlightRule[1].includes('.battery-device-fill'), '.battery-device-fill (<rect>) must use SVG fill, not CSS background');
  for (const fillSel of ['.song-progress-fill', '.widget-wave-fill', '.panel .agenda-time-fill']) {
    assert.ok(bgHighlightRule[1].includes(fillSel), `forced-colors background: Highlight rule must include ${fillSel}`);
  }

  const svgFillRule = fcBlock.match(/([^{}]*)\{\s*fill:\s*Highlight\s*!important;\s*forced-color-adjust:\s*none;\s*\}/);
  assert.ok(svgFillRule, 'forced-colors must include dedicated SVG fill: Highlight !important rule');
  assert.ok(svgFillRule[1].includes('.battery-device-fill'), 'SVG fill rule must include .battery-device-fill');
  assert.ok(svgFillRule[1].includes('.charging-battery-svg .battery-level'), 'SVG fill rule must include .charging-battery-svg .battery-level');

  const borderRule = fcBlock.match(/([^{}]*)\{\s*border:\s*1px solid CanvasText\s*!important;\s*box-shadow:\s*none\s*!important;\s*\}/);
  assert.ok(borderRule, 'forced-colors must include CanvasText border rule');
  for (const trackSel of ['.song-progress', '.widget-wave-track', '.panel .agenda-time-track']) {
    assert.ok(borderRule[1].includes(trackSel), `forced-colors CanvasText border rule must include ${trackSel}`);
  }
});

test('M3 Iteration 3 — panel.js prevents focus theft to triggers & hardens [noMO] capture fallback', async () => {
  const { planPanelHandoff, planTabMarker } = await import('../renderer/modules/panel-motion.js');
  const vm = require('node:vm');
  const flushMicrotasks = () => new Promise((resolve) => queueMicrotask(() => queueMicrotask(resolve)));

  async function runScenario({ useMO }) {
    let activeEl = null;
    const byId = new Map();
    const docCaptureListeners = new Map();
    const docBubbleListeners = new Map();
    let pendingRecords = [];
    const observers = [];
    let moScheduled = false;

    const flushMutations = async () => {
      await flushMicrotasks();
      const batch = pendingRecords.splice(0);
      if (batch.length) {
        for (const obs of observers) {
          const matched = batch.filter((r) => obs.target === r.target && (!obs.filter || obs.filter.includes(r.attributeName)));
          if (matched.length) obs.cb(matched, obs.instance);
        }
      }
      await flushMicrotasks();
    };

    class MockMO {
      constructor(cb) { this.cb = cb; this.instance = this; }
      observe(target, opts = {}) {
        this.target = target;
        this.filter = opts.attributeFilter || null;
        observers.push(this);
      }
      disconnect() {}
    }

    class PropEl {
      constructor(tag, id = '') {
        this.tagName = tag.toUpperCase();
        this.id = id;
        this.children = [];
        this.parentElement = null;
        this.dataset = {};
        this.attrs = {};
        this._cap = new Map();
        this._bub = new Map();
        this._classes = new Set();
        this._hidden = false;
        this.inert = false;
        this.disabled = false;
        this.readOnly = false;
        this.value = '';
        this.textContent = '';
        this.title = '';
        this.tabIndex = 0;
        this._popoverOpen = false;
        this.isConnected = true;
        this.classList = {
          add: (...c) => c.forEach((x) => this._classes.add(x)),
          remove: (...c) => c.forEach((x) => this._classes.delete(x)),
          toggle: (x, f) => (f === undefined ? (this._classes.has(x) ? this._classes.delete(x) : this._classes.add(x)) : (f ? this._classes.add(x) : this._classes.delete(x))),
          contains: (x) => this._classes.has(x),
        };
        this.style = { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' };
        this.options = [];
        if (id) byId.set(id, this);
      }
      get className() { return [...this._classes].join(' '); }
      set className(val) { this._classes = new Set(String(val || '').split(/\s+/).filter(Boolean)); }
      get hidden() { return this._hidden; }
      set hidden(val) {
        const next = Boolean(val);
        if (next === this._hidden) return;
        this._hidden = next;
        pendingRecords.push({ type: 'attributes', attributeName: 'hidden', target: this });
        if (!moScheduled) {
          moScheduled = true;
          Promise.resolve().then(() => { moScheduled = false; });
        }
      }
      append(...nodes) {
        for (const n of nodes) {
          if (n && typeof n === 'object') { n.parentElement = this; this.children.push(n); }
        }
      }
      appendChild(n) { this.append(n); return n; }
      replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
      addEventListener(type, fn, opts) {
        const cap = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        const map = cap ? this._cap : this._bub;
        if (!map.has(type)) map.set(type, []);
        map.get(type).push(fn);
      }
      removeEventListener(type, fn, opts) {
        const cap = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        const map = cap ? this._cap : this._bub;
        const arr = map.get(type);
        if (arr) map.set(type, arr.filter((f) => f !== fn));
      }
      dispatchEvent(evt) {
        const path = [];
        let cur = this;
        while (cur) { path.unshift(cur); cur = cur.parentElement; }
        let stopped = false;
        const event = {
          target: this,
          currentTarget: null,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { stopped = true; },
          ...evt,
        };
        for (const fn of docCaptureListeners.get(event.type) || []) {
          if (stopped) break;
          event.currentTarget = mockDoc;
          fn(event);
        }
        for (const node of path) {
          if (stopped) break;
          for (const fn of node._cap.get(event.type) || []) {
            if (stopped) break;
            event.currentTarget = node;
            fn(event);
          }
        }
        for (let i = path.length - 1; i >= 0 && !stopped; i--) {
          const node = path[i];
          for (const fn of node._bub.get(event.type) || []) {
            if (stopped) break;
            event.currentTarget = node;
            fn(event);
          }
        }
        for (const fn of docBubbleListeners.get(event.type) || []) {
          if (stopped) break;
          event.currentTarget = mockDoc;
          fn(event);
        }
        return !event.defaultPrevented;
      }
      click() { this.dispatchEvent({ type: 'click' }); }
      animate() { return { cancel() {}, finish() {}, playState: 'finished', onfinish: null }; }
      focus() { activeEl = this; }
      blur() { if (activeEl === this) activeEl = null; }
      select() {}
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'hidden') this.hidden = true; }
      getAttribute(k) { return this.attrs[k] ?? null; }
      removeAttribute(k) { delete this.attrs[k]; if (k === 'hidden') this.hidden = false; }
      hasAttribute(k) { return Object.hasOwn(this.attrs, k); }
      closest(sel) { let c = this; while (c) { if (c.matches(sel)) return c; c = c.parentElement; } return null; }
      contains(other) { let c = other; while (c) { if (c === this) return true; c = c.parentElement; } return false; }
      matches(sel) {
        if (sel === ':popover-open') return this._popoverOpen;
        return sel.split(',').some((part) => {
          const s = part.trim();
          const tokens = s.match(/(?:^[a-z0-9-]+|#[a-z0-9_-]+|\.[a-z0-9_-]+|\[[^\]]+\])/gi);
          if (!tokens || tokens.join('') !== s) return false;
          return tokens.every((tok) => {
            if (tok.startsWith('#')) return this.id === tok.slice(1);
            if (tok.startsWith('.')) return this._classes.has(tok.slice(1));
            if (tok.startsWith('[')) {
              const m = tok.slice(1, -1).match(/^([^\s=]+)(?:="([^"]*)")?$/);
              if (!m) return false;
              const [, attr, val] = m;
              if (attr === 'hidden') return val === undefined ? this._hidden : String(this._hidden) === val;
              if (attr.startsWith('data-')) {
                const key = attr.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
                return val === undefined ? this.dataset[key] !== undefined : this.dataset[key] === val;
              }
              return val === undefined ? this.hasAttribute(attr) : this.attrs[attr] === val;
            }
            return this.tagName.toLowerCase() === tok.toLowerCase();
          });
        });
      }
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => { for (const ch of n.children) { if (ch.matches(sel)) out.push(ch); walk(ch); } };
        walk(this);
        return out;
      }
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
      showPopover() { this._popoverOpen = true; this.dispatchEvent({ type: 'toggle', newState: 'open' }); }
      hidePopover() { this._popoverOpen = false; this.dispatchEvent({ type: 'toggle', newState: 'closed' }); }
      reportValidity() { return true; }
      getBoundingClientRect() { return { top: 0, left: 0, right: 100, bottom: 40, width: 100, height: 40 }; }
    }

    const root = new PropEl('div', 'root');
    const stage = new PropEl('div', 'stage');
    const island = new PropEl('div', 'island');
    const panelEl = new PropEl('div');
    panelEl.classList.add('panel');
    const viewsEl = new PropEl('div');
    viewsEl.classList.add('views');
    const tabbarEl = new PropEl('nav', 'tabbar');
    const topbarNav = new PropEl('div');
    topbarNav.append(tabbarEl);
    const tabIndicator = new PropEl('span', 'tab-indicator');
    panelEl.append(topbarNav, tabIndicator, viewsEl);
    island.append(panelEl);
    stage.append(island);
    root.append(stage);

    for (const name of ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming']) {
      const view = new PropEl('section');
      view.classList.add('view');
      view.dataset.view = name;
      viewsEl.append(view);
      const tab = new PropEl('button');
      tab.classList.add('tab');
      tab.dataset.tab = name;
      tabbarEl.append(tab);
    }

    for (const id of [
      'panel-collapse', 'coucou-more-btn', 'coucou-more-menu',
      'notices-button', 'notices-count', 'notices', 'notices-list', 'notices-empty', 'notices-clear', 'status-dot',
      'alert', 'alert-icon', 'alert-app-img', 'alert-title', 'alert-body', 'alert-time',
      'chat-model-trigger', 'chat-model-current', 'chat-model-menu', 'chat-model-menu-title', 'chat-model-menu-close',
      'chat-gemini-models', 'chat-gemini-model-form', 'chat-gemini-model-id', 'chat-gemini-model-error', 'chat-model-gemini',
      'chat-claude-models', 'chat-claude-unavailable', 'chat-gemini-unavailable',
      'links-grid', 'links-empty', 'links-empty-text', 'links-total', 'links-search', 'link-add', 'link-editor',
      'link-editor-title', 'link-editor-close', 'link-cancel', 'link-name', 'link-url', 'link-save', 'link-delete', 'link-editor-error',
      'agenda-task-drawer', 'agenda-ical-drawer', 'agenda-task-form-title', 'agenda-task-title', 'agenda-task-time',
      'agenda-task-urgent', 'agenda-task-delete', 'agenda-task-when', 'agenda-task-feedback', 'agenda-ical-btn',
      'agenda-ical-input', 'agenda-ical-feedback', 'agenda-ical-close', 'agenda-task-save', 'agenda-task-cancel',
      'agenda-add-task-btn', 'agenda-edit-task-btn', 'agenda-task-form', 'agenda-ical-form',
      'agenda-prev-month', 'agenda-next-month', 'agenda-today-btn', 'agenda-grid', 'agenda-month-label',
      'agenda-day-label', 'agenda-day-sub', 'agenda-events-list', 'agenda-events-empty', 'agenda-todo-list',
      'agenda-todo-empty', 'agenda-todo-ratio', 'agenda-progress-fill', 'agenda-sync-meta', 'agenda-ical-dot',
      'agenda-date-weekday', 'agenda-date-label',
      'face', 'island-greeting', 'status-text', 'status-battery', 'status-dot-alt',
      'island-clock', 'island-song-progress', 'activity', 'activity-title', 'activity-sub',
      'island-bottom-spill', 'bubble-pomodoro',
    ]) {
      const tag = id.includes('form') || id === 'link-editor' ? 'form' : id.includes('input') || id === 'links-search' || id === 'link-name' || id === 'link-url' ? 'input' : id === 'chat-model-gemini' ? 'select' : 'div';
      panelEl.append(new PropEl(tag, id));
    }
    byId.get('chat-model-menu').append(byId.get('chat-model-menu-close'));
    byId.get('link-editor').append(byId.get('link-name'), byId.get('link-editor-close'));
    byId.get('chat-model-menu')._hidden = true;
    byId.get('link-editor')._hidden = true;
    byId.get('agenda-task-drawer')._hidden = true;
    byId.get('agenda-ical-drawer')._hidden = true;
    byId.get('chat-gemini-model-form').append(new PropEl('button'));

    const mockDoc = {
      hidden: false,
      documentElement: new PropEl('html'),
      get activeElement() { return activeEl; },
      getElementById: (id) => byId.get(id) || null,
      querySelector: (sel) => root.querySelector(sel),
      querySelectorAll: (sel) => root.querySelectorAll(sel),
      createElement: (tag) => new PropEl(tag),
      createElementNS: (_ns, tag) => new PropEl(tag),
      addEventListener(type, fn, opts) {
        const cap = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        const map = cap ? docCaptureListeners : docBubbleListeners;
        if (!map.has(type)) map.set(type, []);
        map.get(type).push(fn);
      },
      removeEventListener(type, fn, opts) {
        const cap = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        const map = cap ? docCaptureListeners : docBubbleListeners;
        const arr = map.get(type);
        if (arr) map.set(type, arr.filter((f) => f !== fn));
      },
      dispatchEvent(evt) {
        const event = { target: mockDoc, currentTarget: mockDoc, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...evt };
        for (const fn of docCaptureListeners.get(event.type) || []) fn(event);
        for (const fn of docBubbleListeners.get(event.type) || []) fn(event);
      },
    };

    let expandedCb = null;
    const mockWindow = {
      addEventListener() {},
      getSelection: () => ({ toString: () => '' }),
      notch: {
        setMouseInteractive() {}, expand() {}, collapse() {}, setCurrentTab() {}, onShowTab() {},
        onExpandedChange(cb) { expandedCb = cb; },
        onFullscreenChange() {}, onPausedChange() {}, showContextMenu() {},
        notices: { clear() {}, onAdd() {}, onRemove() {} },
        links: { onChange() {}, open() {}, details: async () => null, save: async () => ({ ok: true }), remove: async () => ({ ok: true }) },
        agenda: { getState: async () => ({ events: [], tasks: [], calendar: {} }), onChange() {} },
        tasks: { onChange() {} },
        calendar: { onChange() {} },
      },
    };

    const stripEsm = (src) => src
      .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
      .replace(/\bexport\s+default\s+/g, '')
      .replace(/\bexport\s+(?:const|let)\s+/g, 'var ')
      .replace(/\bexport\s+(?=(?:async\s+)?function\b|var\b|class\b)/g, '');

    const loadMod = (rel, deps, withMO = true) => {
      const ctx = vm.createContext({
        console, Math, Number, String, Boolean, Array, Object, Map, Set, Promise, Date, RegExp, Error, JSON, Intl,
        setTimeout, clearTimeout, setInterval, clearInterval,
        document: mockDoc, window: mockWindow, Element: PropEl, HTMLElement: PropEl,
        ...(withMO ? { MutationObserver: MockMO } : {}),
        ResizeObserver: class { observe() {} disconnect() {} },
        getComputedStyle: () => ({ opacity: '1', translate: '0 0', display: 'block', getPropertyValue: () => 'ease-out' }),
        ...deps,
      });
      vm.runInContext(stripEsm(read(rel)), ctx, { filename: rel });
      return ctx;
    };

    const utils = loadMod('renderer/modules/utils.js', {});
    const stateMod = loadMod('renderer/modules/state.js', {});
    const islandMod = loadMod('renderer/modules/island.js', {
      $: utils.$, getMotionScale: utils.getMotionScale, isMotionReduced: utils.isMotionReduced, state: stateMod.state,
      wakeEyes() {}, lookAt() {}, resetLook() {}, updateMood() {}, popEyes() {},
    });
    const tabsMod = loadMod('renderer/modules/tabs.js', {
      planPanelHandoff, planTabMarker,
      $: utils.$, animate: utils.animate, cssEasing: utils.cssEasing, prettyAccelerator: utils.prettyAccelerator,
      getMotionScale: utils.getMotionScale, isMotionReduced: utils.isMotionReduced, state: stateMod.state,
    });
    const panelMod = loadMod('renderer/modules/panel.js', {
      $: utils.$, state: stateMod.state, hasOwnControls: stateMod.hasOwnControls,
      getActivity: islandMod.getActivity, handlePanelToggle: islandMod.handlePanelToggle, updateShape: islandMod.updateShape,
      showTab: tabsMod.showTab, showTabByOffset: tabsMod.showTabByOffset, paintTabIndicator: tabsMod.paintTabIndicator, popEyes() {},
    }, useMO);
    const linksMod = loadMod('renderer/modules/links.js', {
      $: utils.$, animate: utils.animate, state: stateMod.state, getCurrentTab: tabsMod.getCurrentTab,
    });
    const noticesMod = loadMod('renderer/modules/notices.js', {
      $: utils.$, animate: utils.animate, cssEasing: utils.cssEasing, setText: utils.setText, getMotionScale: utils.getMotionScale,
      state: stateMod.state, showAlert: islandMod.showAlert, updateShape: islandMod.updateShape,
      claimPanelPopover: panelMod.claimPanelPopover, releasePanelPopover: panelMod.releasePanelPopover,
      onPanelChange: panelMod.onPanelChange, onTabChange: tabsMod.onTabChange,
    });
    const chatModelsMod = loadMod('renderer/modules/chat-models.js', {
      $: utils.$, animate: utils.animate, cssEasing: utils.cssEasing, getMotionScale: utils.getMotionScale,
      setText: utils.setText, shortModel: utils.shortModel, state: stateMod.state, CLAUDE_NAMES: {}, geminiName: () => '', geminiPicks: () => [],
      onPanelChange: panelMod.onPanelChange, onTabChange: tabsMod.onTabChange,
    });
    const agendaMod = loadMod('renderer/modules/agenda.js', {
      $: utils.$, animate: utils.animate, createMotionGroup: utils.createMotionGroup, capitalize: utils.capitalize,
      cssEasing: utils.cssEasing, getMotionScale: utils.getMotionScale, setText: utils.setText, state: stateMod.state,
      claimPanelPopover: panelMod.claimPanelPopover, releasePanelPopover: panelMod.releasePanelPopover,
      onPanelChange: panelMod.onPanelChange, onTabChange: tabsMod.onTabChange, getCurrentTab: tabsMod.getCurrentTab,
      onClockTick() {}, reactClawd() {}, syncNoteTasks() {},
    });

    panelMod.initPanel();
    tabsMod.initTabs();
    linksMod.initLinks();
    noticesMod.initNotices();
    chatModelsMod.initChatModels(() => {});
    agendaMod.initAgenda();
    expandedCb(true);
    stateMod.state.chat.provider = 'claude';

    const chatMenu = byId.get('chat-model-menu');
    const chatTrigger = byId.get('chat-model-trigger');
    const linkEditor = byId.get('link-editor');
    const linkAdd = byId.get('link-add');
    const moreMenu = byId.get('coucou-more-menu');
    const noticesEl = byId.get('notices');
    const taskDrawer = byId.get('agenda-task-drawer');

    // 1. Focus theft prevention: opening #coucou-more-menu must not steal focus to #chat-model-trigger or #link-add
    chatTrigger.click();
    await flushMutations();
    assert.equal(chatMenu.hidden, false);
    moreMenu.showPopover();
    assert.equal(chatMenu.hidden, true);
    assert.notEqual(mockDoc.activeElement, chatTrigger, `[MO=${useMO}] opening #coucou-more-menu must not steal focus to #chat-model-trigger`);
    moreMenu.hidePopover();

    // Also verify clicking #coucou-more-btn (focus initially on #coucou-more-btn) preserves focus on #coucou-more-btn
    const moreBtn = byId.get('coucou-more-btn');
    chatTrigger.click();
    await flushMutations();
    assert.equal(chatMenu.hidden, false);
    moreBtn.focus();
    moreMenu.showPopover();
    assert.equal(chatMenu.hidden, true);
    assert.equal(mockDoc.activeElement, moreBtn, `[MO=${useMO}] clicking #coucou-more-btn must keep focus on #coucou-more-btn`);
    moreMenu.hidePopover();

    tabsMod.showTab('focus');
    linkAdd.click();
    await flushMutations();
    assert.equal(linkEditor.hidden, false);
    moreMenu.showPopover();
    assert.equal(linkEditor.hidden, true);
    assert.notEqual(mockDoc.activeElement, linkAdd, `[MO=${useMO}] opening #coucou-more-menu must not steal focus to #link-add`);
    moreMenu.hidePopover();

    // 2. ArrowDown on #chat-model-trigger (which calls stopPropagation) closes #notices even without MutationObserver
    byId.get('notices-button').click();
    assert.equal(noticesEl.classList.contains('is-open'), true);
    chatTrigger.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
    await flushMutations();
    assert.equal(chatMenu.hidden, false);
    assert.equal(noticesEl.classList.contains('is-open'), false, `[MO=${useMO}] ArrowDown with stopPropagation must close #notices`);

    // 3. Escape on #link-editor (capture stopPropagation) followed by #agenda-task-drawer then reopening #link-editor closes drawer
    linkAdd.click();
    await flushMutations();
    assert.equal(linkEditor.hidden, false);
    mockDoc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    await flushMutations();
    assert.equal(linkEditor.hidden, true);

    tabsMod.showTab('agenda');
    agendaMod.openTaskDrawer('add');
    assert.equal(taskDrawer.hidden, false);
    tabsMod.showTab('focus');
    linkAdd.click();
    await flushMutations();
    assert.equal(linkEditor.hidden, false);
    assert.equal(taskDrawer.hidden, true, `[MO=${useMO}] reopening #link-editor after Escape must close #agenda-task-drawer`);

    // Clean teardown of all popovers/timers
    expandedCb(false);
    assert.notEqual(mockDoc.activeElement, chatTrigger);
    assert.notEqual(mockDoc.activeElement, linkAdd);
  }

  await runScenario({ useMO: true });
  await runScenario({ useMO: false });
});

test('M3 Iteration 4 — Agenda drawer, Link delete & swept danger controls meet WCAG >= 4.5:1 contrast in dark & light', () => {
  const indexHtml = read('renderer/index.html');
  const stylesCss = stripCssComments(read('renderer/styles.css'));
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));
  const quickCss = stripCssComments(read('renderer/redesign-quick.css'));

  assert.ok(stylesCss.includes('#F43F5E'), 'styles.css must preserve #F43F5E for fase12-tasks-water.test.js');
  assert.ok(
    indexHtml.indexOf('redesign-sections.css') > indexHtml.indexOf('styles.css') &&
    indexHtml.indexOf('redesign-quick.css') > indexHtml.indexOf('redesign-sections.css'),
    'redesign-sections.css and redesign-quick.css must cascade after styles.css/studio.css/companion.css'
  );

  // Fix 1 & Fix 2 — Agenda urgent toggle & Agenda danger button
  assert.match(
    sectionsCss,
    /\.panel\s+\.agenda-urgent-toggle\[aria-pressed="true"\]\s*\{[^}]*color:\s*var\(--danger\);[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*transparent\);[^}]*border-color:\s*color-mix\(in oklab,\s*var\(--danger\)\s+55%,\s*var\(--stroke\)\);/s,
    'redesign-sections.css must override .panel .agenda-urgent-toggle[aria-pressed="true"] with >=4.5:1 danger contrast'
  );
  assert.match(
    sectionsCss,
    /\.panel\s+\.agenda-btn-danger\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*transparent\);[^}]*border:\s*1px solid color-mix\(in oklab,\s*var\(--danger\)\s+55%,\s*var\(--stroke\)\);[^}]*color:\s*var\(--danger\);/s,
    'redesign-sections.css must mix .panel .agenda-btn-danger over transparent instead of --surface-2'
  );

  // Swept siblings in redesign-sections.css
  assert.match(
    sectionsCss,
    /\.panel\s+#link-delete\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*transparent\);[^}]*border:\s*1px solid color-mix\(in oklab,\s*var\(--danger\)\s+55%,\s*var\(--stroke\)\);[^}]*color:\s*var\(--danger\);/s,
    'redesign-sections.css must mix .panel #link-delete over transparent instead of --surface-2'
  );
  assert.match(
    sectionsCss,
    /\.panel\s+\.home\s+\.widget-remove:hover\s*\{\s*background:\s*var\(--danger\);\s*color:\s*var\(--ctrl-main-fg\);\s*\}/,
    '.panel .home .widget-remove:hover must use var(--ctrl-main-fg) on var(--danger)'
  );
  assert.match(
    sectionsCss,
    /\.panel\s+\.widget-tasks\s+\.tasks-widget-count\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*transparent\);[^}]*color:\s*var\(--danger\);/s
  );
  assert.match(
    sectionsCss,
    /\.panel\s+\.clip-remove:hover,\s*\.panel\s+\.file-remove:hover\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);[^}]*color:\s*var\(--danger\);/s
  );
  assert.match(sectionsCss, /\.panel\s+\.agenda-item\.is-urgent\s+\.agenda-task-check\s*\{\s*border-color:\s*var\(--danger\);\s*\}/);
  assert.match(sectionsCss, /\.panel\s+\.agenda-ical-dot\[data-status="error"\]\s*\{\s*background:\s*var\(--danger\);\s*\}/);

  // Swept siblings in redesign-quick.css
  assert.match(
    quickCss,
    /#ai-btn-copy\[data-failed\]\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);[^}]*color:\s*var\(--danger\);/s
  );
  assert.match(
    quickCss,
    /#ai-ocr-pane\s+\.ai-ocr-btn\[data-failed\],[\s\S]*?:root\[data-theme="light"\]\s+#ai-ocr-pane\s+\.ai-ocr-btn\[data-failed\][^{]*\{[^}]*background-color:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\)\s*!important;[^}]*color:\s*var\(--danger\)\s*!important;/s
  );
  assert.match(
    quickCss,
    /:root\[data-theme="light"\]\s+#voice-banner\[data-state="error"\]\s*\{\s*--voice-tone:\s*var\(--danger\);\s*\}/
  );
  assert.match(
    quickCss,
    /#voice-banner\s+\.voice-mic-icon\s*\{\s*background:\s*color-mix\(in oklab,\s*var\(--voice-tone\)\s+14%,\s*var\(--surface-1\)\);\s*\}/
  );
  assert.match(
    quickCss,
    /:root\[data-theme="light"\]\s+#voice-banner\s+\.voice-btn\.is-close:hover\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);[^}]*color:\s*var\(--danger\);/s
  );
  assert.match(
    quickCss,
    /#computer-status\s+\.computer-badge[\s\S]*?\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--computer-accent\)\s+14%,\s*var\(--surface-1\)\);/s
  );
  assert.match(
    quickCss,
    /#computer-status\[data-state="active"\]\s+\.computer-stop:hover:not\(:disabled\)[\s\S]*?\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);[^}]*color:\s*var\(--danger\);/s
  );

  // Exact WCAG 2.1 OKLab/sRGB contrast verification across dark & light themes
  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function srgbToLin(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function linToSrgb(c) {
    const cl = Math.max(0, Math.min(1, c));
    return 255 * (cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055);
  }
  function rgbToOklab([r, g, b]) {
    const lr = srgbToLin(r), lg = srgbToLin(g), lb = srgbToLin(b);
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
  }
  function oklabToRgb([L, a, b]) {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    return [
      linToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      linToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      linToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
    ];
  }
  function mixOklab(c1, c2, w) {
    const o1 = rgbToOklab(c1), o2 = rgbToOklab(c2);
    return oklabToRgb([o1[0] * w + o2[0] * (1 - w), o1[1] * w + o2[1] * (1 - w), o1[2] * w + o2[2] * (1 - w)]);
  }
  function mixOklabRgbaOverBg(c1, a1, c2, a2, w1, bg) {
    const w2 = 1 - w1;
    const aOut = a1 * w1 + a2 * w2;
    const o1 = rgbToOklab(c1), o2 = rgbToOklab(c2);
    const rgb = oklabToRgb([
      (o1[0] * a1 * w1 + o2[0] * a2 * w2) / aOut,
      (o1[1] * a1 * w1 + o2[1] * a2 * w2) / aOut,
      (o1[2] * a1 * w1 + o2[2] * a2 * w2) / aOut,
    ]);
    return rgb.map((v, i) => v * aOut + bg[i] * (1 - aOut));
  }
  function relLum(rgb) {
    const [r, g, b] = rgb.map(srgbToLin);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  const darkBlock = shellCss.match(/:root\s*\{([^}]*)\}/)?.[1] || '';
  const lightBlock = shellCss.match(/:root\[data-theme="light"\][^{]*\{([^}]*)\}/)?.[1] || '';
  const hexToken = (block, name) => {
    const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
    assert.ok(m, `Missing hex token ${name}`);
    return hexToRgb(m[1]);
  };
  const rgbaToken = (block, name) => {
    const m = block.match(new RegExp(`${name}:\\s*rgba\\(\\s*(\\d+),\\s*(\\d+),\\s*(\\d+),\\s*([0-9.]+)\\s*\\)`));
    assert.ok(m, `Missing rgba token ${name}`);
    return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a: parseFloat(m[4]) };
  };

  for (const [theme, block] of [['dark', darkBlock], ['light', lightBlock]]) {
    const danger = hexToken(block, '--danger');
    const popBg = hexToken(block, '--popover-bg');
    const surface1 = hexToken(block, '--surface-1');
    const codeWell = hexToken(block, '--code-well-bg');
    const ctrlFg = hexToken(block, '--ctrl-main-fg');
    const stroke = rgbaToken(block, '--stroke');

    const onPop = contrast(danger, mixOklab(danger, popBg, 0.14));
    const onSurface1 = contrast(danger, mixOklab(danger, surface1, 0.14));
    const onCodeWell = contrast(danger, mixOklab(danger, codeWell, 0.14));
    const onSolidDanger = contrast(ctrlFg, danger);
    const borderOnPop = contrast(mixOklabRgbaOverBg(danger, 1, stroke.rgb, stroke.a, 0.55, popBg), popBg);

    assert.ok(onPop >= 4.5, `${theme} danger on 14%-tinted --popover-bg (${onPop.toFixed(2)}) < 4.5`);
    assert.ok(onSurface1 >= 4.5, `${theme} danger on 14%-tinted --surface-1 (${onSurface1.toFixed(2)}) < 4.5`);
    assert.ok(onCodeWell >= 4.5, `${theme} danger on 14%-tinted --code-well-bg (${onCodeWell.toFixed(2)}) < 4.5`);
    assert.ok(onSolidDanger >= 4.5, `${theme} --ctrl-main-fg on --danger (${onSolidDanger.toFixed(2)}) < 4.5`);
    assert.ok(borderOnPop >= 3.0, `${theme} 55% danger border over --popover-bg (${borderOnPop.toFixed(2)}) < 3.0`);
  }
});

test('M3 Iteration 5 — Light-mode specificity, danger/cancel contrast & all widget accents meet WCAG thresholds', () => {
  const indexHtml = read('renderer/index.html');
  const companionCss = stripCssComments(read('renderer/companion.css'));
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));
  const quickCss = stripCssComments(read('renderer/redesign-quick.css'));

  assert.ok(
    indexHtml.indexOf('redesign-quick.css') > indexHtml.indexOf('companion.css') &&
    indexHtml.indexOf('redesign-sections.css') > indexHtml.indexOf('redesign-shell.css'),
    'redesign-sections.css and redesign-quick.css must cascade after companion.css and redesign-shell.css'
  );

  // CSS Specificity comparator [a (ids), b (classes/attrs/pseudo-classes), c (types)]
  function selectorSpecificity(sel) {
    let s = sel.trim();
    let a = 0, b = 0, c = 0;
    // Handle :is(...) and :not(...) by taking max/argument specificity
    s = s.replace(/:(?:is|not)\(([^()]*)\)/g, (_, inner) => {
      const parts = inner.split(',').map((p) => selectorSpecificity(p));
      const best = parts.reduce((m, cur) => (compareSpec(cur, m) > 0 ? cur : m), [0, 0, 0]);
      a += best[0];
      b += best[1];
      c += best[2];
      return '';
    });
    const ids = s.match(/#[A-Za-z0-9_-]+/g) || [];
    a += ids.length;
    s = s.replace(/#[A-Za-z0-9_-]+/g, '');
    const attrs = s.match(/\[[^\]]+\]/g) || [];
    b += attrs.length;
    s = s.replace(/\[[^\]]+\]/g, '');
    const classes = s.match(/\.[A-Za-z0-9_-]+/g) || [];
    b += classes.length;
    s = s.replace(/\.[A-Za-z0-9_-]+/g, '');
    const pseudos = s.match(/:[A-Za-z0-9_-]+(\([^)]*\))?/g) || [];
    b += pseudos.length;
    s = s.replace(/:[A-Za-z0-9_-]+(\([^)]*\))?/g, '');
    const types = s.match(/\b[A-Za-z][A-Za-z0-9_-]*\b/g) || [];
    c += types.length;
    return [a, b, c];
  }
  function compareSpec(x, y) {
    for (let i = 0; i < 3; i++) {
      if (x[i] !== y[i]) return x[i] - y[i];
    }
    return 0;
  }

  // 1. #ai-cancel-btn resting & :hover in dark and light mode
  assert.match(
    quickCss,
    /#ai-input-view\s+\.ai-cancel-btn,\s*:root\[data-theme="light"\]\s+#ai-input-view\s+\.ai-cancel-btn\s*\{[^}]*background:\s*var\(--surface-2\);[^}]*color:\s*var\(--text-dim\);[^}]*border:\s*1px solid var\(--stroke\);/s
  );
  assert.match(
    quickCss,
    /#ai-input-view\s+\.ai-cancel-btn:hover:not\(:disabled\),\s*:root\[data-theme="light"\]\s+#ai-input-view\s+\.ai-cancel-btn:hover:not\(:disabled\)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);[^}]*border-color:\s*color-mix\(in oklab,\s*var\(--danger\)\s+55%,\s*var\(--stroke\)\);[^}]*color:\s*var\(--danger\);/s
  );

  // 2. .panel .clip-state error/helper badge
  assert.match(
    sectionsCss,
    /\.panel\s+\.clip-state:is\(\[data-status="old-helper"\],\s*\[data-status="no-helper"\],\s*\[data-status="error"\]\)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);[^}]*border:\s*1px solid color-mix\(in oklab,\s*var\(--danger\)\s+55%,\s*var\(--stroke\)\);[^}]*color:\s*var\(--danger\);/s
  );

  // 3. .panel .text-btn[data-confirm="true"] beats redesign-shell.css .panel .text-btn & :hover:not(:disabled)
  assert.match(
    sectionsCss,
    /\.panel\s+\.text-btn\[data-confirm="true"\],\s*\.panel\s+\.text-btn\[data-confirm="true"\]:hover:not\(:disabled\)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);[^}]*border:\s*1px solid color-mix\(in oklab,\s*var\(--danger\)\s+55%,\s*var\(--stroke\)\);[^}]*color:\s*var\(--danger\);/s
  );
  assert.ok(
    compareSpec(selectorSpecificity('.panel .text-btn[data-confirm="true"]'), selectorSpecificity('.panel .text-btn')) > 0,
    '.panel .text-btn[data-confirm="true"] must out-specify .panel .text-btn'
  );
  assert.ok(
    compareSpec(
      selectorSpecificity('.panel .text-btn[data-confirm="true"]:hover:not(:disabled)'),
      selectorSpecificity('.panel .text-btn:hover:not(:disabled)')
    ) > 0,
    '.panel .text-btn[data-confirm="true"]:hover:not(:disabled) must out-specify .panel .text-btn:hover:not(:disabled)'
  );

  // 4. .panel .session[data-status="error"] .session-badge opaque over .session-aura
  assert.match(
    sectionsCss,
    /\.panel\s+\.session\[data-status="error"\]\s+\.session-badge\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);[^}]*color:\s*var\(--danger\);/s
  );

  // 5. .panel .clip-remove:hover & .panel .file-remove:hover mix against var(--surface-1)
  assert.match(
    sectionsCss,
    /\.panel\s+\.clip-remove:hover,\s*\.panel\s+\.file-remove:hover\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);[^}]*color:\s*var\(--danger\);/s
  );

  // 6. #computer-status light-mode specificity victory over companion.css:501,522 & #ai-ocr-pane hover parity
  const compLightBadgeSel = companionCss.match(/(:root\[data-theme="light"\]\s+#computer-status\s+\.computer-badge)\s*\{/)?.[1];
  const compLightStopSel = companionCss.match(/(:root\[data-theme="light"\]\s+#computer-status\[data-state="active"\]\s+\.computer-stop:hover)\s*\{/)?.[1];
  assert.ok(compLightBadgeSel, 'Missing light .computer-badge rule in companion.css');
  assert.ok(compLightStopSel, 'Missing light active .computer-stop:hover rule in companion.css');
  const quickLightBadgeMatch = quickCss.match(
    /(#computer-status\s+\.computer-badge),\s*(:root\[data-theme="light"\]\s+#computer-status\s+\.computer-badge)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--computer-accent\)\s+14%,\s*var\(--surface-1\)\);/s
  );
  assert.ok(quickLightBadgeMatch, 'Missing #computer-status .computer-badge opaque light rule in redesign-quick.css');
  const quickLightStopMatch = quickCss.match(
    /(#computer-status\[data-state="active"\]\s+\.computer-stop:hover:not\(:disabled\)),\s*(:root\[data-theme="light"\]\s+#computer-status\[data-state="active"\]\s+\.computer-stop:hover:not\(:disabled\))\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\);[^}]*border-color:\s*color-mix\(in oklab,\s*var\(--danger\)\s+55%,\s*var\(--stroke\)\);[^}]*color:\s*var\(--danger\);/s
  );
  assert.ok(quickLightStopMatch, 'Missing #computer-status[data-state="active"] .computer-stop:hover light rule in redesign-quick.css');
  assert.ok(
    compareSpec(
      selectorSpecificity(quickLightBadgeMatch[2]),
      selectorSpecificity(compLightBadgeSel)
    ) >= 0,
    'redesign-quick.css light .computer-badge must tie or beat companion.css:501 later in cascade'
  );
  assert.ok(
    compareSpec(
      selectorSpecificity(quickLightStopMatch[2]),
      selectorSpecificity(compLightStopSel)
    ) > 0,
    'redesign-quick.css light .computer-stop:hover:not(:disabled) must strictly out-specify companion.css:522'
  );
  assert.match(
    quickCss,
    /#ai-ocr-pane\s+\.ai-ocr-btn\[data-failed\],\s*:root\[data-theme="light"\]\s+#ai-ocr-pane\s+\.ai-ocr-btn\[data-failed\],\s*:root\[data-theme="light"\]\s+#ai-ocr-pane\s+\.ai-ocr-btn\[data-failed\]:hover:not\(:disabled\)\s*\{[^}]*background-color:\s*color-mix\(in oklab,\s*var\(--danger\)\s+14%,\s*var\(--surface-1\)\)\s*!important;/s
  );

  // 7. Light-mode --widget-accent contrast in .widget-ai, #catalog, #layouts, .widget-icon & .coucou-pill-icon
  assert.match(sectionsCss, /\.panel\s+\.widget-ai\s*\{\s*--widget-accent:\s*var\(--ai-color\);\s*\}/);
  const iconMixMatch = sectionsCss.match(
    /:root\[data-theme="light"\]\s+\.panel\s+:is\(\.catalog-icon,\s*\.layout-block,\s*\.widget-icon\)\s*\{[^}]*color:\s*color-mix\(in oklab,\s*var\(--widget-accent\)\s+(\d+)%,\s*var\(--text-strong\)\);/s
  );
  assert.ok(iconMixMatch, 'Missing light-mode color-mix rule for .catalog-icon, .layout-block, .widget-icon');
  const iconAccentPct = Number(iconMixMatch[1]) / 100;

  const pillMixMatch = sectionsCss.match(
    /:root\[data-theme="light"\]\s+\.panel\s+\.coucou-pill-icon\s*\{[^}]*color:\s*color-mix\(in oklab,\s*var\(--pill-tone\)\s+(\d+)%,\s*var\(--text-strong\)\);/s
  );
  assert.ok(pillMixMatch, 'Missing light-mode color-mix rule for .coucou-pill-icon');
  const pillAccentPct = Number(pillMixMatch[1]) / 100;

  // Color math helpers (exact OKLab & sRGB IEC 61966-2-1)
  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function srgbToLin(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function linToSrgb(c) {
    const cl = Math.max(0, Math.min(1, c));
    return 255 * (cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055);
  }
  function rgbToOklab([r, g, b]) {
    const lr = srgbToLin(r), lg = srgbToLin(g), lb = srgbToLin(b);
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
  }
  function oklabToRgb([L, a, b]) {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    return [
      linToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      linToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      linToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
    ];
  }
  function mixOklab(c1, c2, w) {
    const o1 = rgbToOklab(c1), o2 = rgbToOklab(c2);
    return oklabToRgb([o1[0] * w + o2[0] * (1 - w), o1[1] * w + o2[1] * (1 - w), o1[2] * w + o2[2] * (1 - w)]);
  }
  function mixSrgb(c1, c2, w) {
    return [c1[0] * w + c2[0] * (1 - w), c1[1] * w + c2[1] * (1 - w), c1[2] * w + c2[2] * (1 - w)];
  }
  function relLum(rgb) {
    const [r, g, b] = rgb.map(srgbToLin);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  const darkBlock = shellCss.match(/:root\s*\{([^}]*)\}/)?.[1] || '';
  const lightBlock = shellCss.match(/:root\[data-theme="light"\][^{]*\{([^}]*)\}/)?.[1] || '';
  const hexToken = (block, name) => {
    const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
    assert.ok(m, `Missing hex token ${name}`);
    return hexToRgb(m[1]);
  };
  const resolveTokenOrHex = (block, raw) => {
    const t = raw.trim();
    if (t.startsWith('#')) return hexToRgb(t);
    const vm = t.match(/var\((--[a-z0-9-]+)/i);
    assert.ok(vm, `Unrecognized color expression: ${raw}`);
    return hexToken(block, vm[1]);
  };

  // Verify #ai-cancel-btn resting & hover contrast across both dark and light themes
  for (const [theme, block] of [['dark', darkBlock], ['light', lightBlock]]) {
    const textDim = hexToken(block, '--text-dim');
    const surface2 = hexToken(block, '--surface-2');
    const danger = hexToken(block, '--danger');
    const surface1 = hexToken(block, '--surface-1');
    const resting = contrast(textDim, surface2);
    const hover = contrast(danger, mixOklab(danger, surface1, 0.14));
    assert.ok(resting >= 4.5, `${theme} #ai-cancel-btn resting (${resting.toFixed(2)}) < 4.5`);
    assert.ok(hover >= 4.5, `${theme} #ai-cancel-btn:hover (${hover.toFixed(2)}) < 4.5`);
  }

  // Collect ALL widget accents from renderer/widgets/*.js and renderer/redesign-sections.css
  const lightPopBg = hexToken(lightBlock, '--popover-bg');
  const lightCodeWell = hexToken(lightBlock, '--code-well-bg');
  const lightSurface2 = hexToken(lightBlock, '--surface-2');
  const lightTextStrong = hexToken(lightBlock, '--text-strong');

  const widgetColors = new Map();
  const widgetFiles = fs.readdirSync(path.join(ROOT, 'renderer', 'widgets')).filter((f) => f.endsWith('.js'));
  for (const file of widgetFiles) {
    const src = read(path.join('renderer', 'widgets', file));
    const m = src.match(/\baccent:\s*'([^']+)'/);
    if (m) widgetColors.set(`widgets/${file}`, resolveTokenOrHex(lightBlock, m[1]));
  }
  const sectionAccentRe = /\.panel\s+\.(widget-[a-z-]+)\s*\{\s*--widget-accent:\s*([^;]+);/g;
  for (const m of sectionsCss.matchAll(sectionAccentRe)) {
    widgetColors.set(`sections.${m[1]}`, resolveTokenOrHex(lightBlock, m[2]));
  }
  assert.ok(widgetColors.size >= 15, `Expected >= 15 widget accent definitions, got ${widgetColors.size}`);

  for (const [label, rgb] of widgetColors.entries()) {
    const fg = mixOklab(rgb, lightTextStrong, iconAccentPct);
    const catContrast12 = contrast(fg, mixSrgb(rgb, lightPopBg, 0.12));
    const catContrast22 = contrast(fg, mixSrgb(rgb, lightPopBg, 0.22));
    const layContrast15 = contrast(fg, mixSrgb(rgb, lightCodeWell, 0.15));
    const layContrast28 = contrast(fg, mixSrgb(rgb, lightCodeWell, 0.28));
    const widContrast10 = contrast(fg, mixSrgb(rgb, lightCodeWell, 0.10));
    const minContrast = Math.min(catContrast12, catContrast22, layContrast15, layContrast28, widContrast10);
    assert.ok(minContrast >= 3.0, `Light ${label} UI contrast (${minContrast.toFixed(2)}) < 3.0`);
    assert.ok(minContrast >= 4.5, `Light ${label} contrast (${minContrast.toFixed(2)}) < 4.5`);
  }

  // Also verify all 6 .coucou-pill-icon accents in light mode
  const pillRe = /\.coucou-pill\[data-coucou-pill="([^"]+)"\]\s*\{\s*--pill-tone:\s*([^;]+);/g;
  let pillCount = 0;
  for (const m of sectionsCss.matchAll(pillRe)) {
    pillCount++;
    const rgb = resolveTokenOrHex(lightBlock, m[2]);
    const fg = mixOklab(rgb, lightTextStrong, pillAccentPct);
    const bg = mixOklab(rgb, lightSurface2, 0.15);
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= 4.5, `Light .coucou-pill[data-coucou-pill="${m[1]}"] icon contrast (${ratio.toFixed(2)}) < 4.5`);
  }
  assert.equal(pillCount, 6, 'Expected 6 .coucou-pill tone rules');
});

test('M3 Iteration 6 — Light-mode badge contrast, session-stage-ext, session-badge & computer-status hover specificity', () => {
  const stylesCss = stripCssComments(read('renderer/styles.css'));
  const companionCss = stripCssComments(read('renderer/companion.css'));
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));
  const quickCss = stripCssComments(read('renderer/redesign-quick.css'));

  function selectorSpecificity(sel) {
    let s = sel.trim();
    let a = 0, b = 0, c = 0;
    s = s.replace(/:(?:is|not)\(([^()]*)\)/g, (_, inner) => {
      const parts = inner.split(',').map((p) => selectorSpecificity(p));
      const best = parts.reduce((m, cur) => (compareSpec(cur, m) > 0 ? cur : m), [0, 0, 0]);
      a += best[0];
      b += best[1];
      c += best[2];
      return '';
    });
    a += (s.match(/#[A-Za-z0-9_-]+/g) || []).length;
    s = s.replace(/#[A-Za-z0-9_-]+/g, '');
    b += (s.match(/\[[^\]]+\]/g) || []).length;
    s = s.replace(/\[[^\]]+\]/g, '');
    b += (s.match(/\.[A-Za-z0-9_-]+/g) || []).length;
    s = s.replace(/\.[A-Za-z0-9_-]+/g, '');
    b += (s.match(/:[A-Za-z0-9_-]+(\([^)]*\))?/g) || []).length;
    s = s.replace(/:[A-Za-z0-9_-]+(\([^)]*\))?/g, '');
    c += (s.match(/\b[A-Za-z][A-Za-z0-9_-]*\b/g) || []).length;
    return [a, b, c];
  }
  function compareSpec(x, y) {
    for (let i = 0; i < 3; i++) {
      if (x[i] !== y[i]) return x[i] - y[i];
    }
    return 0;
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function srgbToLin(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function linToSrgb(c) {
    const cl = Math.max(0, Math.min(1, c));
    return 255 * (cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055);
  }
  function rgbToOklab([r, g, b]) {
    const lr = srgbToLin(r), lg = srgbToLin(g), lb = srgbToLin(b);
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
  }
  function oklabToRgb([L, a, b]) {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    return [
      linToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      linToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      linToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
    ];
  }
  function mixOklab(c1, c2, w) {
    const o1 = rgbToOklab(c1), o2 = rgbToOklab(c2);
    return oklabToRgb([o1[0] * w + o2[0] * (1 - w), o1[1] * w + o2[1] * (1 - w), o1[2] * w + o2[2] * (1 - w)]);
  }
  function relLum(rgb) {
    const [r, g, b] = rgb.map(srgbToLin);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  const darkBlock = shellCss.match(/:root\s*\{([^}]*)\}/)?.[1] || '';
  const lightBlock = shellCss.match(/:root\[data-theme="light"\][^{]*\{([^}]*)\}/)?.[1] || '';
  const hexToken = (block, name) => {
    const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
    assert.ok(m, `Missing hex token ${name}`);
    return hexToRgb(m[1]);
  };

  // 1. .panel .tasks-urgent-chip uses opaque var(--surface-1) OKLab mix (not transparent over --coucou-shell)
  const chipMatch = sectionsCss.match(
    /\.panel\s+\.tasks-urgent-chip\s*\{[^}]*color:\s*var\(--danger\);[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+(\d+)%,\s*var\(--surface-1\)\);/s
  );
  assert.ok(chipMatch, '.panel .tasks-urgent-chip must use opaque var(--surface-1) OKLab mix');
  const chipPct = Number(chipMatch[1]) / 100;

  // 2. .panel .session-stage-ext uses opaque var(--surface-1) OKLab mix across all --session-color states
  const stageExtMatch = sectionsCss.match(
    /\.panel\s+\.session-stage-ext\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--session-color\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--session-color\);/s
  );
  assert.ok(stageExtMatch, '.panel .session-stage-ext must use opaque var(--surface-1) OKLab mix');
  const stageExtPct = Number(stageExtMatch[1]) / 100;

  // 3. .panel .session .session-badge (base + waiting + done + error) block .session-aura bleed & beat styles.css
  const badgeSpecs = [
    { sel: /\.panel\s+\.session\s+\.session-badge/, legacy: /\.session-badge/, token: null, label: 'base/working' },
    { sel: /\.panel\s+\.session\[data-status="waiting"\]\s+\.session-badge/, legacy: /\.session\[data-status="waiting"\]\s+\.session-badge/, token: '--warning', label: 'waiting' },
    { sel: /\.panel\s+\.session\[data-status="done"\]\s+\.session-badge/, legacy: /\.session\[data-status="done"\]\s+\.session-badge/, token: '--accent', label: 'done' },
    { sel: /\.panel\s+\.session\[data-status="error"\]\s+\.session-badge/, legacy: /\.session\[data-status="error"\]\s+\.session-badge/, token: '--danger', label: 'error' },
  ];
  const badgePcts = new Map();
  for (const spec of badgeSpecs) {
    const legacySel = stylesCss.match(new RegExp(`(${spec.legacy.source})\\s*\\{`))?.[1];
    assert.ok(legacySel, `Expected legacy ${spec.label} .session-badge rule in styles.css`);
    const fgExpr = spec.token ? `var\\(${spec.token}\\)` : 'var\\(--session-color,\\s*var\\(--ai-color\\)\\)';
    const ruleRe = new RegExp(
      `(${spec.sel.source})\\s*\\{[^}]*background:\\s*color-mix\\(in oklab,\\s*${fgExpr}\\s+(\\d+)%,\\s*var\\(--surface-1\\)\\);\\s*color:\\s*${fgExpr};`,
      's'
    );
    const m = sectionsCss.match(ruleRe);
    assert.ok(m, `Missing opaque var(--surface-1) .session-badge override for ${spec.label}`);
    assert.ok(
      compareSpec(selectorSpecificity(m[1]), selectorSpecificity(legacySel)) > 0,
      `${m[1]} must strictly out-specify ${legacySel}`
    );
    badgePcts.set(spec.label, Number(m[2]) / 100);
  }

  // 4. Audited sibling badges/buttons in .panel (#clip-pause .round-btn & .clip-state)
  const roundBtnMatch = sectionsCss.match(
    /(\.panel\s+\.round-btn\[aria-pressed="true"\])[\s\S]*?\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--warning\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--warning\);/s
  );
  assert.ok(roundBtnMatch, 'Missing opaque .panel .round-btn[aria-pressed="true"] override');
  const legacyRoundBtn = stylesCss.match(/(\.round-btn\[aria-pressed="true"\])\s*\{/)?.[1];
  assert.ok(legacyRoundBtn && compareSpec(selectorSpecificity(roundBtnMatch[1]), selectorSpecificity(legacyRoundBtn)) > 0);
  const roundBtnPct = Number(roundBtnMatch[2]) / 100;

  const clipWarnMatch = sectionsCss.match(
    /(\.panel\s+\.clip-state)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--warning\)\s+(\d+)%,\s*var\(--surface-1\)\);[^}]*color:\s*var\(--warning\);/s
  );
  assert.ok(clipWarnMatch, 'Missing opaque .panel .clip-state warning override');
  const clipHintMatch = sectionsCss.match(
    /(\.panel\s+\.clip-state\[data-status="hint"\])\s*\{[^}]*background:\s*var\(--surface-2\);[^}]*color:\s*var\(--text-dim\);/s
  );
  assert.ok(clipHintMatch, 'Missing .panel .clip-state[data-status="hint"] override');
  const clipWarnPct = Number(clipWarnMatch[2]) / 100;

  // Verify exact OKLab WCAG 2.1 contrast across BOTH dark and light themes
  for (const [theme, block] of [['dark', darkBlock], ['light', lightBlock]]) {
    const surface1 = hexToken(block, '--surface-1');
    const surface2 = hexToken(block, '--surface-2');
    const textDim = hexToken(block, '--text-dim');
    const danger = hexToken(block, '--danger');
    const warning = hexToken(block, '--warning');
    const accent = hexToken(block, '--accent');
    const claude = hexToken(block, '--claude-color');
    const info = hexToken(block, '--info');
    const ai = hexToken(block, '--ai-color');

    const chipRatio = contrast(danger, mixOklab(danger, surface1, chipPct));
    assert.ok(chipRatio >= 4.5, `${theme} .tasks-urgent-chip (${chipRatio.toFixed(2)}) < 4.5`);

    for (const [statusName, col] of [['claude', claude], ['agy', info], ['ai', ai], ['done', accent], ['waiting', warning], ['error', danger]]) {
      const extRatio = contrast(col, mixOklab(col, surface1, stageExtPct));
      assert.ok(extRatio >= 4.5, `${theme} .session-stage-ext[${statusName}] (${extRatio.toFixed(2)}) < 4.5`);
    }

    for (const [label, col] of [
      ['base/working(claude)', claude],
      ['base/working(agy)', info],
      ['waiting', warning],
      ['done', accent],
      ['error', danger],
    ]) {
      const pct = badgePcts.get(label.startsWith('base/') ? 'base/working' : label);
      const badgeRatio = contrast(col, mixOklab(col, surface1, pct));
      assert.ok(badgeRatio >= 4.5, `${theme} .session-badge[${label}] (${badgeRatio.toFixed(2)}) < 4.5`);
    }

    const roundBtnRatio = contrast(warning, mixOklab(warning, surface1, roundBtnPct));
    assert.ok(roundBtnRatio >= 4.5, `${theme} .round-btn[aria-pressed="true"] (${roundBtnRatio.toFixed(2)}) < 4.5`);
    const clipWarnRatio = contrast(warning, mixOklab(warning, surface1, clipWarnPct));
    assert.ok(clipWarnRatio >= 4.5, `${theme} .clip-state[warning] (${clipWarnRatio.toFixed(2)}) < 4.5`);
    const clipHintRatio = contrast(textDim, surface2);
    assert.ok(clipHintRatio >= 4.5, `${theme} .clip-state[hint] (${clipHintRatio.toFixed(2)}) < 4.5`);
  }

  // 5. #computer-status light-mode hover specificity beats light base rules (742-747) & dark screenshot badge ties companion.css:409
  const lightBaseRule = quickCss.match(
    /(:root\[data-theme="light"\]\s+#computer-status\s+\.computer-action),\s*(:root\[data-theme="light"\]\s+#computer-status\s+\.computer-stop)\s*\{[^}]*background:\s*var\(--surface-2\);/s
  );
  assert.ok(lightBaseRule, 'Expected light base .computer-action / .computer-stop rule in redesign-quick.css');

  const lightHoverRule = quickCss.match(
    /#computer-status\s+\.computer-action:hover:not\(:disabled\),\s*#computer-status\s+\.computer-stop:hover:not\(:disabled\),\s*(:root\[data-theme="light"\]\s+#computer-status\s+\.computer-action:hover:not\(:disabled\)),\s*(:root\[data-theme="light"\]\s+#computer-status\s+\.computer-stop:hover:not\(:disabled\))\s*\{[^}]*background:\s*var\(--surface-3\);/s
  );
  assert.ok(lightHoverRule, 'Expected light :hover:not(:disabled) parity selectors for .computer-action and .computer-stop');

  const lightActiveStopHover = quickCss.match(
    /(:root\[data-theme="light"\]\s+#computer-status\[data-state="active"\]\s+\.computer-stop:hover:not\(:disabled\))\s*\{[^}]*color:\s*var\(--danger\);/s
  );
  assert.ok(lightActiveStopHover, 'Expected light active .computer-stop:hover:not(:disabled) danger rule');

  assert.ok(
    compareSpec(selectorSpecificity(lightHoverRule[1]), selectorSpecificity(lightBaseRule[1])) > 0,
    'Light .computer-action:hover:not(:disabled) must strictly out-specify light base .computer-action'
  );
  assert.ok(
    compareSpec(selectorSpecificity(lightHoverRule[2]), selectorSpecificity(lightBaseRule[2])) > 0,
    'Light .computer-stop:hover:not(:disabled) must strictly out-specify light base .computer-stop'
  );
  assert.ok(
    compareSpec(selectorSpecificity(lightActiveStopHover[1]), selectorSpecificity(lightHoverRule[2])) > 0,
    'Light [data-state="active"] .computer-stop:hover:not(:disabled) must strictly out-specify non-active .computer-stop:hover:not(:disabled)'
  );

  const compDarkShotBadge = companionCss.match(/(#computer-status\[data-state="active"\]\[data-action="screenshot"\]\s+\.computer-badge)\s*\{/)?.[1];
  const quickDarkShotBadge = quickCss.match(/(#computer-status\[data-state="active"\]\[data-action="screenshot"\]\s+\.computer-badge)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--computer-accent\)\s+14%,\s*var\(--surface-1\)\);/s)?.[1];
  assert.ok(compDarkShotBadge && quickDarkShotBadge, 'Expected dark screenshot .computer-badge parity in redesign-quick.css');
  assert.ok(
    compareSpec(selectorSpecificity(quickDarkShotBadge), selectorSpecificity(compDarkShotBadge)) >= 0,
    'redesign-quick.css screenshot .computer-badge must tie or beat companion.css:409 later in cascade'
  );
});

test('M3 Iteration 7 — Opaque surface-1 badge/step/glyph/pin/sweep WCAG >= 4.5 & specificity', () => {
  const stylesCss = stripCssComments(read('renderer/styles.css'));
  const studioCss = stripCssComments(read('renderer/studio.css'));
  const companionCss = stripCssComments(read('renderer/companion.css'));
  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  const sectionsCss = stripCssComments(read('renderer/redesign-sections.css'));
  const quickCss = stripCssComments(read('renderer/redesign-quick.css'));

  function compareSpec(x, y) {
    for (let i = 0; i < 3; i++) {
      if (x[i] !== y[i]) return x[i] - y[i];
    }
    return 0;
  }
  function selectorSpecificity(sel) {
    let s = sel.trim();
    let a = 0, b = 0, c = 0;
    s = s.replace(/:(?:is|not)\(([^()]*)\)/g, (_, inner) => {
      const parts = inner.split(',').map((p) => selectorSpecificity(p));
      const best = parts.reduce((m, cur) => (compareSpec(cur, m) > 0 ? cur : m), [0, 0, 0]);
      a += best[0];
      b += best[1];
      c += best[2];
      return '';
    });
    a += (s.match(/#[A-Za-z0-9_-]+/g) || []).length;
    s = s.replace(/#[A-Za-z0-9_-]+/g, '');
    b += (s.match(/\[[^\]]+\]/g) || []).length;
    s = s.replace(/\[[^\]]+\]/g, '');
    b += (s.match(/\.[A-Za-z0-9_-]+/g) || []).length;
    s = s.replace(/\.[A-Za-z0-9_-]+/g, '');
    b += (s.match(/:[A-Za-z0-9_-]+(\([^)]*\))?/g) || []).length;
    s = s.replace(/:[A-Za-z0-9_-]+(\([^)]*\))?/g, '');
    c += (s.match(/\b[A-Za-z][A-Za-z0-9_-]*\b/g) || []).length;
    return [a, b, c];
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function srgbToLin(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function linToSrgb(c) {
    const cl = Math.max(0, Math.min(1, c));
    return 255 * (cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055);
  }
  function rgbToOklab([r, g, b]) {
    const lr = srgbToLin(r), lg = srgbToLin(g), lb = srgbToLin(b);
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
  }
  function oklabToRgb([L, a, b]) {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    return [
      linToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      linToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      linToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
    ];
  }
  function mixOklab(c1, c2, w) {
    const o1 = rgbToOklab(c1), o2 = rgbToOklab(c2);
    return oklabToRgb([o1[0] * w + o2[0] * (1 - w), o1[1] * w + o2[1] * (1 - w), o1[2] * w + o2[2] * (1 - w)]);
  }
  function relLum(rgb) {
    const [r, g, b] = rgb.map(srgbToLin);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  const darkBlock = shellCss.match(/:root\s*\{([^}]*)\}/)?.[1] || '';
  const lightBlock = shellCss.match(/:root\[data-theme="light"\][^{]*\{([^}]*)\}/)?.[1] || '';
  const stylesRoot = stylesCss.match(/:root\s*\{([^}]*)\}/)?.[1] || '';
  const hexToken = (block, name) => {
    const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
    assert.ok(m, `Missing hex token ${name}`);
    return hexToRgb(m[1]);
  };

  // 1. .panel .widget-ai .widget-steps li[data-done="true"] & li[data-current="true"]
  const legacyStepDone = stylesCss.match(/(\.widget-steps\s+li\[data-done="true"\])\s*\{/)?.[1];
  const legacyStepCur = stylesCss.match(/(\.widget-steps\s+li\[data-current="true"\])\s*\{/)?.[1];
  const stepDoneMatch = sectionsCss.match(
    /(\.panel\s+\.widget-ai\s+\.widget-steps\s+li\[data-done="true"\])\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--accent\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--accent\);/s
  );
  const stepCurMatch = sectionsCss.match(
    /(\.panel\s+\.widget-ai\s+\.widget-steps\s+li\[data-current="true"\])\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--widget-accent,\s*var\(--claude-color\)\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--widget-accent,\s*var\(--claude-color\)\);/s
  );
  assert.ok(legacyStepDone && stepDoneMatch, 'Missing opaque .widget-steps li[data-done="true"] override');
  assert.ok(legacyStepCur && stepCurMatch, 'Missing opaque .widget-steps li[data-current="true"] override');
  assert.ok(compareSpec(selectorSpecificity(stepDoneMatch[1]), selectorSpecificity(legacyStepDone)) > 0);
  assert.ok(compareSpec(selectorSpecificity(stepCurMatch[1]), selectorSpecificity(legacyStepCur)) > 0);
  assert.ok(stepCurMatch.index > stepDoneMatch.index, 'li[data-current="true"] must come after li[data-done="true"]');
  const stepDonePct = Number(stepDoneMatch[2]) / 100;
  const stepCurPct = Number(stepCurMatch[2]) / 100;

  // 2. .panel .clip-pin[aria-pressed="true"]
  const legacyClipPin = stylesCss.match(/(\.clip-pin\[aria-pressed="true"\])\s*\{/)?.[1];
  const legacyClipHover = stylesCss.match(/(\.clip-action:hover)\s*\{/)?.[1];
  const clipPinMatch = sectionsCss.match(
    /(\.panel\s+\.clip-pin\[aria-pressed="true"\]),\s*(\.panel\s+\.clip-pin\[aria-pressed="true"\]:hover:not\(:disabled\))\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--warning\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--warning\);/s
  );
  assert.ok(legacyClipPin && legacyClipHover && clipPinMatch, 'Missing opaque .clip-pin[aria-pressed="true"] override');
  assert.ok(compareSpec(selectorSpecificity(clipPinMatch[1]), selectorSpecificity(legacyClipPin)) > 0);
  assert.ok(compareSpec(selectorSpecificity(clipPinMatch[2]), selectorSpecificity(legacyClipHover)) > 0);
  const clipPinPct = Number(clipPinMatch[3]) / 100;

  // 3. #ai-input-view .ai-quick-glyph (all providers & phases)
  const legacyGlyphDone = stylesCss.match(/(\.ai-input-view\[data-phase="done"\]\s+\.ai-quick-glyph)\s*\{/)?.[1];
  const legacyGlyphBoth = studioCss.match(/(\.ai-input-view\[data-provider="both"\]\s+\.ai-quick-glyph)\s*\{/)?.[1];
  const glyphBaseMatch = quickCss.match(
    /(#ai-input-view\s+\.ai-quick-glyph),\s*(#ai-input-view\[data-provider="both"\]\s+\.ai-quick-glyph)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--quick-accent,\s*var\(--info\)\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--quick-accent,\s*var\(--info\)\);/s
  );
  const glyphDoneMatch = quickCss.match(
    /(#ai-input-view\[data-phase="done"\]\s+\.ai-quick-glyph)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--accent\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--accent\);/s
  );
  const glyphErrorMatch = quickCss.match(
    /(#ai-input-view\[data-phase="error"\]\s+\.ai-quick-glyph)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--danger\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--danger\);/s
  );
  assert.ok(legacyGlyphDone && legacyGlyphBoth && glyphBaseMatch && glyphDoneMatch && glyphErrorMatch, 'Missing opaque #ai-input-view .ai-quick-glyph phase overrides');
  assert.ok(compareSpec(selectorSpecificity(glyphBaseMatch[1]), selectorSpecificity(legacyGlyphBoth)) > 0);
  assert.ok(compareSpec(selectorSpecificity(glyphDoneMatch[1]), selectorSpecificity(legacyGlyphDone)) > 0);
  assert.ok(glyphDoneMatch.index > glyphBaseMatch.index && glyphErrorMatch.index > glyphBaseMatch.index);

  // 4. 15-CSS sweep items: agenda-event-tag, ai-setup-badge, drop-overlay-icon/doc, home-focus break, widget-water-btn, ai-mode-toggle, ai-ocr-*
  const legacyAgendaTag = stylesCss.match(/(\.agenda-event-tag)\s*\{/)?.[1];
  const legacyAgendaSched = stylesCss.match(/(\.agenda-item\.is-schedule\s+\.agenda-event-tag)\s*\{/)?.[1];
  const agendaTagMatch = sectionsCss.match(
    /(\.panel\s+\.agenda-event-tag)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--info\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--info\);/s
  );
  const agendaSchedMatch = sectionsCss.match(
    /(\.panel\s+\.agenda-item\.is-schedule\s+\.agenda-event-tag)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--ai-color\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--ai-color\);/s
  );
  assert.ok(legacyAgendaTag && legacyAgendaSched && agendaTagMatch && agendaSchedMatch, 'Missing opaque .agenda-event-tag overrides');
  assert.ok(compareSpec(selectorSpecificity(agendaTagMatch[1]), selectorSpecificity(legacyAgendaTag)) > 0);
  assert.ok(compareSpec(selectorSpecificity(agendaSchedMatch[1]), selectorSpecificity(legacyAgendaSched)) > 0);

  const legacySetupAgy = stylesCss.match(/(\.ai-setup-badge\.is-agy)\s*\{/)?.[1];
  const setupClaudeMatch = sectionsCss.match(
    /(\.panel\s+\.ai-setup-badge\.is-claude)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--claude-color\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--claude-color\);/s
  );
  const setupAgyMatch = sectionsCss.match(
    /(\.panel\s+\.ai-setup-badge\.is-agy)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--info\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--info\);/s
  );
  assert.ok(legacySetupAgy && setupClaudeMatch && setupAgyMatch, 'Missing opaque .ai-setup-badge overrides');
  assert.ok(compareSpec(selectorSpecificity(setupAgyMatch[1]), selectorSpecificity(legacySetupAgy)) > 0);

  const legacyDropDoc = companionCss.match(/(\.drop-overlay-doc)\s*\{/)?.[1];
  const dropMatch = shellCss.match(
    /(\.panel\s+\.drop-overlay-icon),\s*(\.panel\s+\.drop-overlay-doc)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--accent\)\s+(\d+)%,\s*var\(--surface-1\)\);\s*color:\s*var\(--accent\);/s
  );
  assert.ok(legacyDropDoc && dropMatch, 'Missing opaque .drop-overlay-icon / .drop-overlay-doc override');
  assert.ok(compareSpec(selectorSpecificity(dropMatch[2]), selectorSpecificity(legacyDropDoc)) > 0);

  const legacyHomeFocusBreak = stylesCss.match(/(#home-focus\[data-phase="break"\]\s+\.widget-label)\s*\{/)?.[1];
  const homeFocusBreak = sectionsCss.match(/(\.panel\s+#home-focus\[data-phase="break"\]\s+\.widget-label)\s*\{\s*color:\s*var\(--info\);/s);
  assert.ok(legacyHomeFocusBreak && homeFocusBreak, 'Missing .panel #home-focus[data-phase="break"] .widget-label override');
  assert.ok(compareSpec(selectorSpecificity(homeFocusBreak[1]), selectorSpecificity(legacyHomeFocusBreak)) > 0);

  const legacyLightWater = stylesCss.match(/(:root\[data-theme="light"\]\s+\.widget-water-btn)\s*\{/)?.[1];
  const lightWaterMatch = sectionsCss.match(
    /(:root\[data-theme="light"\]\s+\.panel\s+\.widget-water\s+\.widget-water-btn),\s*(:root\[data-theme="light"\]\s+\.panel\s+\.widget-water\s+\.widget-water-btn:hover:not\(:disabled\))\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--info\)\s+(\d+)%,\s*var\(--surface-1\)\);[^}]*color:\s*var\(--info\);/s
  );
  assert.ok(legacyLightWater && lightWaterMatch, 'Missing light-mode .panel .widget-water .widget-water-btn override');
  assert.ok(compareSpec(selectorSpecificity(lightWaterMatch[1]), selectorSpecificity(legacyLightWater)) > 0);

  const modeToggleMatch = quickCss.match(
    /(#ai-input-view\s+\.ai-mode-toggle\[aria-pressed="true"\]),\s*(#ai-input-view\s+\.ai-mode-toggle\[aria-pressed="true"\]:hover:not\(:disabled\))\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--info\)\s+(\d+)%,\s*var\(--surface-1\)\);[^}]*color:\s*var\(--info\);/s
  );
  const ocrWarnMatch = quickCss.match(
    /(#ai-ocr-pane\s+\.ai-ocr-warning),\s*(:root\[data-theme="light"\]\s+#ai-ocr-pane\s+\.ai-ocr-warning)\s*\{[^}]*background:\s*color-mix\(in oklab,\s*var\(--warning\)\s+(\d+)%,\s*var\(--surface-1\)\);[^}]*color:\s*var\(--warning\);/s
  );
  const ocrLangMatch = quickCss.match(
    /(#ai-ocr-pane\s+\.ai-ocr-lang-btn),\s*#ai-ocr-pane\s+\.ai-ocr-lang-btn:hover:not\(:disabled\),\s*(:root\[data-theme="light"\]\s+#ai-ocr-pane\s+\.ai-ocr-lang-btn)/s
  );
  const ocrCopiedMatch = quickCss.match(
    /(#ai-ocr-pane\s+\.ai-ocr-btn\[data-copied\]),\s*(:root\[data-theme="light"\]\s+#ai-ocr-pane\s+\.ai-ocr-btn\[data-copied\])/s
  );
  assert.ok(modeToggleMatch && ocrWarnMatch && ocrLangMatch && ocrCopiedMatch, 'Missing #ai-input-view / #ai-ocr-pane sweep overrides');

  const geminiDark = hexToken(stylesRoot, '--gemini-color');
  for (const [theme, block] of [['dark', darkBlock], ['light', lightBlock]]) {
    const surface1 = hexToken(block, '--surface-1');
    const codeWell = hexToken(block, '--code-well-bg');
    const accent = hexToken(block, '--accent');
    const info = hexToken(block, '--info');
    const warning = hexToken(block, '--warning');
    const danger = hexToken(block, '--danger');
    const ai = hexToken(block, '--ai-color');
    const claude = hexToken(block, '--claude-color');

    assert.ok(contrast(accent, mixOklab(accent, surface1, stepDonePct)) >= 4.5, `${theme} .widget-steps li[data-done] < 4.5`);
    for (const [label, col] of [['ai', ai], ['claude', claude], ['info', info], ['accent', accent], ['warning', warning], ['danger', danger]]) {
      assert.ok(contrast(col, mixOklab(col, surface1, stepCurPct)) >= 4.5, `${theme} .widget-steps li[data-current] (${label}) < 4.5`);
    }
    assert.ok(contrast(warning, mixOklab(warning, surface1, clipPinPct)) >= 4.5, `${theme} .clip-pin[aria-pressed="true"] < 4.5`);

    const glyphPct = Number(glyphBaseMatch[3]) / 100;
    const glyphDonePct = Number(glyphDoneMatch[2]) / 100;
    const glyphErrorPct = Number(glyphErrorMatch[2]) / 100;
    assert.ok(contrast(accent, mixOklab(accent, surface1, glyphDonePct)) >= 4.5, `${theme} .ai-quick-glyph[done] < 4.5`);
    assert.ok(contrast(danger, mixOklab(danger, surface1, glyphErrorPct)) >= 4.5, `${theme} .ai-quick-glyph[error] < 4.5`);
    for (const [prov, col] of [['gemini', theme === 'dark' ? geminiDark : info], ['claude', claude], ['both', ai]]) {
      assert.ok(contrast(col, mixOklab(col, surface1, glyphPct)) >= 4.5, `${theme} .ai-quick-glyph (${prov}) < 4.5`);
    }

    assert.ok(contrast(info, mixOklab(info, surface1, Number(agendaTagMatch[2]) / 100)) >= 4.5, `${theme} .agenda-event-tag < 4.5`);
    assert.ok(contrast(ai, mixOklab(ai, surface1, Number(agendaSchedMatch[2]) / 100)) >= 4.5, `${theme} .agenda-item.is-schedule .agenda-event-tag < 4.5`);
    assert.ok(contrast(claude, mixOklab(claude, surface1, Number(setupClaudeMatch[2]) / 100)) >= 4.5, `${theme} .ai-setup-badge.is-claude < 4.5`);
    assert.ok(contrast(info, mixOklab(info, surface1, Number(setupAgyMatch[2]) / 100)) >= 4.5, `${theme} .ai-setup-badge.is-agy < 4.5`);
    assert.ok(contrast(accent, mixOklab(accent, surface1, Number(dropMatch[3]) / 100)) >= 4.5, `${theme} .drop-overlay-icon/doc < 4.5`);
    assert.ok(contrast(info, theme === 'light' ? codeWell : surface1) >= 4.5, `${theme} #home-focus[data-phase="break"] .widget-label < 4.5`);
    assert.ok(contrast(info, mixOklab(info, surface1, Number(lightWaterMatch[3]) / 100)) >= 4.5, `${theme} .widget-water-btn < 4.5`);
    assert.ok(contrast(info, mixOklab(info, surface1, Number(modeToggleMatch[3]) / 100)) >= 4.5, `${theme} .ai-mode-toggle[aria-pressed="true"] < 4.5`);
    assert.ok(contrast(warning, mixOklab(warning, surface1, Number(ocrWarnMatch[3]) / 100)) >= 4.5, `${theme} .ai-ocr-warning < 4.5`);
  }
});
