'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

describe('Mejoras visuales: Focus, Dictado, Usar mi PC y Pegar/Soltar documentos', () => {
  const html = read('renderer/index.html');
  const styles = read('renderer/styles.css');
  const studio = read('renderer/studio.css');
  const motion = read('renderer/motion.css');
  const companion = read('renderer/companion.css');

  it('conserva los interruptores semánticos #quick-computer y #chat-computer dentro de .computer-choice', () => {
    for (const id of ['quick-computer', 'chat-computer']) {
      const idx = html.indexOf(`id="${id}"`);
      assert.notEqual(idx, -1, `falta #${id} en renderer/index.html`);
      const labelStart = html.lastIndexOf('<label', idx);
      const labelEnd = html.indexOf('</label>', idx);
      const block = html.slice(labelStart, labelEnd);
      assert.match(block, /class="computer-choice"/, `#${id} debe vivir dentro de .computer-choice`);
      assert.match(block, /class="computer-choice-icon"[\s\S]*?#i-monitor/, `#${id} debe incluir el icono #i-monitor`);
      assert.match(block, /<span class="computer-choice-label">Usar mi PC<\/span>/, `#${id} debe conservar etiqueta visible`);
      assert.match(block, /type="checkbox"[^>]*\bswitch\b/, `#${id} debe conservar type="checkbox" y atributo switch`);
    }

    assert.match(companion, /\.computer-choice input\s*\{[\s\S]*?appearance:\s*none;/);
    assert.match(companion, /\.computer-choice input::after\s*\{/);
    assert.match(companion, /\.computer-choice:has\(:checked\)\s*\{/);
    assert.match(companion, /\.computer-choice:has\(:disabled\)\s*\{/);
    assert.match(companion, /\.ai\[data-provider="claude"\] \.computer-choice\s*\{/);
    assert.match(companion, /\.ai\[data-provider="both"\] \.computer-choice\s*\{/);
    assert.doesNotMatch(companion, /\.ai-input-view\[data-provider="claude"\] \.computer-choice/, 'IA rápida debe heredar --quick-accent por proveedor');
    assert.match(companion, /:root\[data-theme="light"\] \.computer-choice input:not\(:checked\)/);
    assert.match(companion, /:root\[data-theme="light"\] \.computer-choice input:checked/);
  });

  it('reorganiza Focus con protagonismo del temporizador, enlaces legibles y contraste claro', () => {
    assert.match(companion, /--panel-focus-height:\s*420px;/);
    assert.match(companion, /\.island\[data-shape="expanded"\]:has\(\.view\[data-view="focus"\]\.is-active\)/);
    assert.match(companion, /\.focus\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1\.48fr\)\s+minmax\(242px,\s*0\.88fr\);/);
    assert.match(companion, /\.focus \.pomo-core\s*\{[\s\S]*?min-height:\s*102px;/);
    assert.match(companion, /\.focus \.ring-wrap\s*\{[\s\S]*?width:\s*102px;\s*height:\s*102px;/);
    assert.match(companion, /\.focus \.pomo-side\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/);
    assert.match(companion, /\.focus \.links-grid\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);[\s\S]*?grid-auto-rows:\s*34px;/);
    assert.match(companion, /:root\[data-theme="light"\] \.focus \.pomo-actions \.btn-primary:not\(\.is-running\)\s*\{[\s\S]*?color:\s*#ffffff;/);
    assert.match(companion, /:root\[data-theme="light"\]\[data-island-style="floating"\] \.island:is\(\[data-shape="expanded"\], \[data-shape="voice"\], \[data-shape="ai-input"\]\)::after/);
  });

  it('ajusta el dictado en studio/styles/companion y oculta vistas ajenas en .island[data-shape="voice"]', () => {
    assert.match(studio, /\.island\[data-shape="voice"\]\s*\{\s*width:\s*508px;\s*height:\s*68px;\s*border-radius:\s*34px;/);
    assert.match(studio, /\.voice-banner-left\s*\{[^}]*flex:\s*0 0 auto;/);
    assert.match(studio, /\.island\[data-shape="voice"\]:has\(\.voice-banner\[data-state="done"\]\)\s*\{\s*width:\s*548px;\s*height:\s*var\(--voice-card-h,\s*173px\);/);
    assert.match(styles, /\.island\[data-shape="voice"\]\s*:is\([^)]*\.island-clock[^)]*\.song-progress[^)]*\.drop-overlay/);

    assert.match(companion, /\.island\[data-shape="voice"\]\s*\{\s*overflow:\s*hidden;/);
    assert.match(companion, /\.island\[data-shape="keys"\]\s*:is\(\.voice-banner,\s*\.ai-input-view,\s*\.drop-overlay\)/);
    assert.match(companion, /\.voice-banner\[data-state="recording"\] \.voice-waveform\s*\{[\s\S]*?margin-inline:\s*auto;/);
    assert.match(companion, /\.voice-banner\[data-state="transcribing"\] \.voice-waveform\s*\{[\s\S]*?border-radius:\s*999px;/);
    assert.match(companion, /\.voice-banner\[data-state="transcribing"\] \.voice-mic-icon::after\s*\{/);
  });

  it('agrega insignias y animaciones discretas/finitas para pegar y soltar documentos bajo presupuesto de movimiento', () => {
    assert.match(html, /class="drop-doc-badge"[\s\S]*?#i-doc/);
    assert.match(html, /class="drop-overlay-doc"[\s\S]*?#i-doc/);
    assert.match(html, /class="drop-overlay-tray"/);
    assert.match(html, /class="drop-overlay-hint">PDF, imágenes, código o carpetas<\/span>/);

    assert.match(motion, /\.island\[data-shape="drop"\] \.drop\[data-state="over"\] \.drop-doc-badge\s*\{[\s\S]*?steps\(8,\s*end\)\s*infinite;/);
    assert.match(motion, /\.island\[data-drop="over"\]\[data-shape="expanded"\] \.drop-overlay-doc\s*\{[\s\S]*?steps\(8,\s*end\)\s*infinite;/);
    assert.match(motion, /\.island\[data-drop="over"\]\[data-shape="expanded"\] \.drop-overlay-icon::before\s*\{[\s\S]*?steps\(8,\s*end\)\s*infinite;/);
    assert.match(motion, /\.island\[data-shape="voice"\] \.voice-banner\[data-state="transcribing"\] \.voice-mic-icon::after\s*\{\s*animation:\s*none;/);
    assert.match(read('renderer/modules/voice.js'), /runOnFrames\('voice-processing'/);

    for (const animName of ['drop-done-pop', 'drop-done-ring', 'file-drop-in', 'paste-sheen', 'paste-chip-stamp', 'paste-kbd-tap']) {
      assert.match(motion, new RegExp(`@keyframes\\s+${animName}\\b`), `falta @keyframes ${animName}`);
      assert.match(motion, new RegExp(`animation:\\s*${animName}\\s+calc\\([^)]*--motion-scale\\)`), `${animName} debe escalar con --motion-scale`);
    }

    assert.match(motion, /:root:is\(\[data-reduce-motion="true"\],\s*\[data-animations="off"\]\)\s*:is\(\.drop-doc-badge,\s*\.drop-overlay-doc,\s*\.drop-overlay-icon::before,\s*\.voice-banner\[data-state="transcribing"\] \.voice-mic-icon::after\)\s*\{\s*animation:\s*none\s*!important;/);
    assert.match(motion, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?animation:\s*none\s*!important;/);
  });
});
