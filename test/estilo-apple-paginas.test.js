// Estilo Apple · Bloque 3: nombres de modelo legibles, copys sin separadores y estados vacíos planos.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const { shortModel } = require('../renderer/modules/utils.js');

describe('shortModel', () => {
  it('quita el nivel de esfuerzo de Gemini y capitaliza', () => {
    assert.equal(shortModel('gemini-3.8-flash-high'), 'Gemini 3.8 Flash');
    assert.equal(shortModel('gemini-4-argon-medium'), 'Gemini 4 Argon');
    assert.equal(shortModel('gemini-flash'), 'Gemini Flash');
  });

  it('sigue resumiendo Claude y respeta auto/vacío', () => {
    assert.equal(shortModel('claude-sonnet-4-6[1m]'), 'Sonnet 4.6');
    assert.equal(shortModel('auto'), '');
    assert.equal(shortModel(''), '');
    assert.equal(shortModel(undefined), '');
  });
});

describe('estilo Apple: textos y estados vacíos', () => {
  const css = read('renderer/styles.css');

  it('los copys del chat vacío no usan el separador "·"', () => {
    const chat = read('renderer/modules/chat.js');
    const block = chat.slice(chat.indexOf('const EMPTY_COPIES'), chat.indexOf('const ERRORS'));
    assert.ok(block.includes('gemini:') && !block.includes('·'), block);
    assert.ok(!read('renderer/index.html').includes('Sin guardar la conversación'));
  });

  it('la insignia del modelo no va en mayúsculas', () => {
    const rule = /\.ai-input-model-badge \{[^}]*\}/.exec(css)[0];
    assert.ok(!/uppercase/.test(rule), rule);
  });

  it('el icono del estado vacío del portapapeles es plano (sin círculo de color)', () => {
    const rule = /\.clip-empty-icon \{[^}]*\}/.exec(css)[0];
    assert.ok(!/border-radius|background/.test(rule), rule);
  });

  it('el selector segmentado usa los tokens de la barra de pestañas', () => {
    assert.match(css, /\.segmented \{[^}]*background: var\(--tab-track\)/);
    assert.match(css, /\.segmented-indicator \{[^}]*background: var\(--tab-thumb\)/);
  });
});

describe('estilo Apple: Casa de Clawd', () => {
  const css = read('renderer/casa-clawd.css');
  const html = read('renderer/casa-clawd.html');
  const js = read('renderer/casa-clawd.js');

  it('usa el verde de la isla como acento y deja el naranja solo para el logo', () => {
    assert.match(css, /--accent: #34d399;/);
    assert.match(read('renderer/studio.css'), /--accent: #b7e8d0;/);
    assert.match(css, /--clawd-orange: #f59e0b;/);
    assert.match(css, /data-theme="light"\] \{[^}]*--accent: #136f3e;/); // AA con texto blanco en el botón primario
    assert.match(css, /\.casa-clawd-icon \{[^}]*background: var\(--clawd-orange\)/);
    assert.ok(!/radial-gradient/.test(css), 'sin degradado decorativo de fondo');
  });

  it('la navegación y los títulos no están numerados', () => {
    assert.ok(!html.includes('nav-num') && !css.includes('nav-num'));
    assert.ok(!/<h3>\d+\./.test(html));
  });

  it('el estado del servidor usa los tokens y no colores sueltos ni brillos', () => {
    assert.ok(!/#22c55e|#ef4444|boxShadow/.test(js));
  });

  it('cumple el piso tipográfico >= 10px, sin blur, sin infinite y sin data-URI SVG en select', () => {
    const smallFonts = [...css.matchAll(/font-size:\s*([0-9]+(?:\.[0-9]+)?)px/g)]
      .filter((m) => Number(m[1]) < 10);
    assert.deepEqual(smallFonts, [], 'no debe haber font-size < 10px');
    assert.doesNotMatch(css, /blur\(/, 'sin backdrop-filter/filter blur');
    assert.doesNotMatch(css, /\binfinite\b/, 'sin animaciones infinite');
    assert.doesNotMatch(css, /data:image\/svg\+xml/, 'select-field usa SVG sprite en vez de data-URI');
    assert.ok(css.includes('.select-wrap') && css.includes('.select-chevron'));
  });

  it('unifica movimiento con motion-tokens.css, reduce-motion con ámbito y forced-colors completo', () => {
    assert.match(css, /var\(--spring-view\)/);
    assert.match(css, /var\(--spring-snappy\)/);
    assert.doesNotMatch(css, /--ease-pop|--ease-out/);
    assert.doesNotMatch(css, /(?<!-)\b(?:ease|ease-out|ease-in-out)\b(?!-)/);
    assert.match(css, /scale:\s*0\.96;\s*opacity:\s*0\.85;/);
    assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*:root:not\(\[data-reduce-motion="false"\]\)/);
    assert.match(css, /:root\[data-animations="off"\]/);
    assert.match(css, /@media \(forced-colors:\s*active\)/);
    assert.match(css, /:focus-visible/);
  });

  it('unifica el sprite SF Symbols 24x24 con geometricPrecision y conserva Clawd 18x10 crispEdges', () => {
    assert.doesNotMatch(html, /viewBox="0 0 20 20"/);
    assert.doesNotMatch(js, /viewBox['",\s=]*0 0 20 20/);
    assert.doesNotMatch(html, /[↕↗✓♪]/);
    assert.doesNotMatch(js, /[↕↗✓♪]/);

    const spriteStart = html.indexOf('<svg class="sprite"');
    const spriteEnd = html.indexOf('</svg>', spriteStart);
    assert.ok(spriteStart >= 0 && spriteEnd > spriteStart, 'debe incluir <svg class="sprite">');
    const sprite = html.slice(spriteStart, spriteEnd + 6);
    assert.match(sprite, /shape-rendering="geometricPrecision"/);

    const symbols = [...sprite.matchAll(/<symbol\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)];
    const ids = symbols.map((m) => m[1]);
    assert.ok(ids.length >= 25);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], 'sin ids repetidos');
    for (const [full, id, body] of symbols) {
      assert.match(full, /viewBox="0 0 24 24"/, `${id} debe usar viewBox 24x24`);
      assert.doesNotMatch(body, /\bstroke-width="/, `${id} no debe fijar stroke-width`);
    }
    const warnSym = symbols.find((m) => m[1] === 'i-warning');
    assert.ok(warnSym && /fill-rule="evenodd"/.test(warnSym[2]), 'i-warning debe usar fill-rule="evenodd"');

    const idSet = new Set(ids);
    const usedIds = new Set();
    for (const [, usedId] of html.matchAll(/<use[^>]*href="#(i-[a-z0-9-]+)"/g)) {
      assert.ok(idSet.has(usedId), `falta el símbolo ${usedId} usado en HTML`);
      usedIds.add(usedId);
    }
    const ias = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'casa-ias.js'), 'utf8'); // «Tus IAs»: pone su logo a cada fila
    for (const [, usedId] of `${js}${ias}`.matchAll(/['"`]#?(i-[a-z0-9-]+)['"`]/g)) {
      assert.ok(idSet.has(usedId), `falta el símbolo ${usedId} usado en JS`);
      usedIds.add(usedId);
    }
    assert.deepEqual(ids.filter((id) => !usedIds.has(id)), [], 'sin símbolos sin usar en casa-clawd.html');

    assert.match(html, /<svg viewBox="0 0 18 10">/);
    assert.match(css, /shape-rendering:\s*crispEdges;/);
    assert.match(js, /pagehide/);
    assert.match(js, /beforeunload/);
    assert.match(js, /finishMotion/);
  });

  it('evita sobrescritura por especificidad CSS, expone --border-focus y blinda búsqueda y ciclo de vida JS', () => {
    assert.match(css, /:where\(\.casa-app svg:not\(/, 'la regla base SVG debe usar :where() para no pisar Clawd ni los trazos ópticos');
    assert.match(css, /:where\(\.casa-app button,\s*\.casa-app input,\s*\.casa-app select,\s*\.casa-app textarea,\s*\.casa-app \[tabindex="0"\]\):focus-visible/, 'la regla universal :focus-visible debe usar :where()');
    const forcedFocusMatches = css.match(/:where\(\.casa-app button,[\s\S]*?\):focus-visible/g) || [];
    assert.ok(forcedFocusMatches.length >= 2, 'tanto el tema base como forced-colors deben usar :where() en :focus-visible');
    assert.match(css, /--border-focus:\s*var\(--focus-ring\);/);
    assert.match(css, /data-theme="light"\]\s*\{[^}]*--border-focus:\s*var\(--focus-ring\);/);
    assert.match(js, /res\?\.ok === false/);
    assert.match(js, /querySelector\('\[data-mascot-choice\]\[aria-pressed="true"\]'\)\s*\|\|\s*field\.row\.querySelector\('\[data-mascot-choice\]'\)/);
    assert.match(js, /querySelector\('\[data-island-choice\]\[aria-pressed="true"\]'\)\s*\|\|\s*field\.row\.querySelector\('button'\)/);
    assert.ok(js.indexOf("window.addEventListener?.('pagehide', cleanup)") >= 0 && js.indexOf("window.addEventListener?.('pagehide', cleanup)") < js.indexOf('await initialValues'), 'pagehide debe registrarse antes de await initialValues');
  });
});

describe('tarjeta del dictado', () => {
  const css = read('renderer/styles.css');
  const voice = read('renderer/modules/voice.js');

  it('el resultado es una tarjeta cuya altura sale del texto (--voice-card-h)', () => {
    assert.match(css, /data-voice-state="done"\][^{}]*\{[^}]*height: var\(--voice-card-h/);
    assert.match(voice, /setProperty\('--voice-card-h'/);
  });

  it('el texto completo se lee: sin tope de 2 líneas y con scroll a partir de 6 filas', () => {
    const rule = /\.voice-banner\[data-state="done"\] \.voice-transcript \{[^}]*\}/.exec(css)[0];
    assert.ok(/max-height: calc\(6 \* 1\.4em\)/.test(rule) && /overflow-y: auto/.test(rule), rule);
  });

  it('descartar la tarjeta le dice a main que vuelva a idle', () => {
    const fn = voice.slice(voice.indexOf('export function dismissVoice'), voice.indexOf('/** Manejo de cambios de estado'));
    const executable = fn.replace('export function', 'function');
    for (const status of ['recording', 'transcribing', 'done', 'error']) {
      let cancelled = 0;
      let animationsCancelled = 0;
      const stopped = [];
      const context = { state: { voice: { status } }, window: { notch: { voice: { cancel: () => cancelled++ } } },
        clearTimeout() {}, clearInterval() {}, errorDismissTimer: null, durationTimer: null,
        stopWaveformAnimation() {}, stopListenHalo() {}, stopOnBeat: name => stopped.push(name),
        cancelVoiceAnimations: () => animationsCancelled++, $: () => null, bannerEl: null, isRecording: false, updateShape() {} };
      require('node:vm').runInNewContext(executable + '\ndismissVoice();', context);
      assert.equal(cancelled, 1, status);
      assert.equal(context.state.voice.status, 'idle');
      assert.deepEqual(stopped, ['voice-processing']);
      assert.equal(animationsCancelled, 1);
    }
  });
});
