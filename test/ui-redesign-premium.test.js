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

test('Coucou Notch morphing dimensions remain strictly inside 780x480 / 880x538 envelope', () => {
  const windowJs = read('main/window.js');
  assert.match(windowJs, /\bconst\s+PANEL_WIDTH\s*=\s*780\b/);
  assert.match(windowJs, /\bconst\s+PANEL_HEIGHT\s*=\s*480\b/);
  assert.match(windowJs, /\bconst\s+TOP_GAP\s*=\s*8\b/);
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
  assert.match(quickCss, /#island\[data-shape="ai-input"\][\s\S]*?width:\s*644px/);
  assert.match(quickCss, /#island\[data-shape="ai-input"\]\[data-ai-mode="translate"\][\s\S]*?width:\s*660px/);
  assert.match(quickCss, /#island\[data-shape="ai-input"\]\[data-ai-mode="ocr"\][\s\S]*?width:\s*560px/);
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
  assert.match(shellCss, /:root:not\(\[data-island-style="floating"\]\)\s+\.stage::before/);
  assert.match(shellCss, /@supports\s*\(position-area:\s*block-end\)/);
  assert.match(shellCss, /@starting-style\s*\{/);
  assert.match(shellCss, /transition-behavior:\s*allow-discrete;/);
  assert.match(shellCss, /color-mix\(in oklab,/);
  assert.match(shellCss, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(shellCss, /#island\[data-shape="pill"\]\[data-greeting="true"\][\s\S]*?width:\s*460px;[\s\S]*?height:\s*162px/);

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
  assert.match(studioJs, /cssEasing\('--ease-coucou'\)/);
});
