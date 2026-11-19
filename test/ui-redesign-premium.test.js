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

test('UI redesign geometry contract: 780x360/480 panel inside 880x538 window', () => {
  const windowJs = read('main/window.js');
  assert.match(windowJs, /\bconst\s+PANEL_WIDTH\s*=\s*780\b/);
  assert.match(windowJs, /\bconst\s+PANEL_HEIGHT\s*=\s*480\b/);
  assert.match(windowJs, /\bconst\s+TOP_GAP\s*=\s*8\b/);
  assert.match(windowJs, /\bconst\s+SHADOW_MARGIN\s*=\s*50\b/);

  const shellCss = stripCssComments(read('renderer/redesign-shell.css'));
  assert.match(shellCss, /--panel-width:\s*780px/);
  assert.match(shellCss, /--panel-height:\s*360px/);
  assert.match(shellCss, /--panel-chat-height:\s*480px/);
  assert.match(shellCss, /--panel-focus-height:\s*480px/);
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
  assert.match(sectionsCss, /\.panel\s+\.home\s+\.widget-remove[\s\S]*?top:\s*5px[\s\S]*?left:\s*5px/);
  assert.match(sectionsCss, /\.panel\s+\.home\s+\.widget-resize[\s\S]*?right:\s*5px[\s\S]*?bottom:\s*5px/);
  assert.match(quickCss, /:root\[data-theme="light"\]\s+#ai-ocr-pane[\s\S]*?background-color:\s*var\(--glass\)\s*!important/);
});
