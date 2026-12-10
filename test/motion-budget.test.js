// Presupuesto de fotogramas (motion.css): lo que dura va a saltos. En una pantalla de 240 Hz una
// animación continua redibuja la ventana 240 veces por segundo (medido: más de un núcleo de CPU).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const rules = (css) => [...strip(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));

const motion = read('renderer/motion.css');
const sheets = ['renderer/styles.css', 'renderer/studio.css', 'renderer/motion.css'].map(read);
// Selectores a los que motion.css les impone una curva a saltos.
const stepped = new Set(rules(motion)
  .filter((rule) => /animation-timing-function:[^;]*steps\(/.test(rule.body))
  .flatMap((rule) => rule.selector.split(/,\s*(?![^(]*\))/).map((part) => part.trim())));

async function loadTabIndicator() {
  const { planTabMarker } = await import('../renderer/modules/panel-motion.js');
  const properties = new Map();
  const harness = {
    activeButton: { offsetLeft: 8, offsetWidth: 48 },
    reduced: false,
    visible: null,
    animations: [],
    classes: new Set(),
  };
  harness.indicator = {
    style: {
      getPropertyValue: (name) => properties.get(name) || '',
      setProperty: (name, value) => properties.set(name, value),
    },
    classList: {
      toggle: (name, enabled) => enabled ? harness.classes.add(name) : harness.classes.delete(name),
    },
  };
  const tabbar = { querySelector: () => harness.activeButton };
  const context = {
    document: { querySelector: () => null, querySelectorAll: () => [] },
    $: (id) => ({ tabbar, 'tab-indicator': harness.indicator })[id],
    isMotionReduced: () => harness.reduced,
    getMotionScale: () => harness.reduced ? 0 : 1,
    planTabMarker,
    getComputedStyle: (element) => {
      assert.equal(element, harness.indicator);
      assert.equal(harness.animations.at(-1).cancelled, false, 'sample the visible lens before cancelling');
      assert.ok(harness.visible, 'the test must supply the in-flight computed style');
      return harness.visible;
    },
    animate: (element, keyframes) => {
      assert.equal(element, harness.indicator);
      const animation = {
        keyframes: Array.from(keyframes, (frame) => ({ ...frame })),
        cancelled: false,
        get playState() { return this.cancelled ? 'idle' : 'running'; },
        cancel() { this.cancelled = true; },
      };
      harness.animations.push(animation);
      return animation;
    },
  };
  // Run the actual module, replacing only its ESM bindings with the mocks above.
  const source = read('renderer/modules/tabs.js').replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
  vm.runInNewContext(source, context, { filename: 'renderer/modules/tabs.js' });
  harness.move = context.moveTabIndicator;
  return harness;
}

describe('presupuesto de fotogramas', () => {
  it('toda animación CSS infinita va a saltos (en su regla o en motion.css)', () => {
    const smooth = [];
    for (const css of sheets) {
      for (const { selector, body } of rules(css)) {
        for (const [, value] of body.matchAll(/animation:\s*([^;]+);/g)) {
          for (const part of value.split(/,(?![^(]*\))/)) {
            if (!/\binfinite\b/.test(part) || /steps\(/.test(part)) continue;
            if (!selector.split(/,\s*(?![^(]*\))/).every((one) => stepped.has(one.trim()))) smooth.push(`${selector} → ${part.trim()}`);
          }
        }
      }
    }
    assert.deepEqual(smooth, []);
  });

  it('los colores de la carátula (heredados por toda la página) cambian a saltos', () => {
    assert.match(strip(motion), /:root \{\s*transition-timing-function: steps\(\d+, end\);/);
  });

  it('Clawd conserva los píxeles y limita la interpolación de sus grupos a tres pasos', () => {
    assert.match(read('renderer/styles.css'), /\.clawd-svg \* \{\s*transition-timing-function: steps\(1, start\) !important;/);
    assert.match(read('renderer/companion.css'), /\.clawd\[data-motion-active="true"\] :is\([^}]+transition-timing-function: steps\(3, end\) !important;/);
  });

  it('el progreso de la canción avanza a saltos y el puntero se atiende 30 veces por segundo', () => {
    assert.match(read('renderer/modules/glide.js'), /easing: `steps\(\$\{/);
    assert.match(read('renderer/modules/fx.js'), /event\.timeStamp - last < POINTER_MS/);
  });

  it('la página libera la memoria que Blink acumula', () => {
    assert.match(read('preload.js'), /getBlinkMemoryInfo\(\)\.allocated > BLINK_LIMIT_KB\) webFrame\.clearCache\(\)/);
  });
});

describe('navegación', () => {
  it('la barra de pestañas queda centrada también en Home', () => {
    assert.match(read('renderer/styles.css'), /\.tabbar \{[^}]*margin: 0 auto;/);
    for (const css of sheets) assert.doesNotMatch(strip(css), /\.tabbar \{[^}]*margin-left: 0/);
  });

  it('cada pestaña tiene su gesto', () => {
    for (const tab of ['home', 'music', 'ai', 'focus', 'clipboard', 'note']) {
      assert.match(motion, new RegExp(`\\.tab\\[data-tab="${tab}"\\]\\.is-active svg \\{ animation: tab-`), tab);
    }
  });

  it('el indicador limita el estiramiento a 22px de Home a una pestaña lejana', async () => {
    const h = await loadTabIndicator();
    h.move(false);
    assert.equal(h.animations.length, 0);

    h.activeButton = { offsetLeft: 328, offsetWidth: 48 };
    h.move(true);

    assert.equal(h.animations.length, 1);
    assert.equal(h.classes.has('no-animation'), false);
    const frames = h.animations[0].keyframes;
    assert.equal(frames[0].translate, '8px 0px');
    assert.equal(frames[0].scale, '1 1');
    assert.deepEqual(frames.at(-1), { translate: '328px 0px', scale: '1 1', opacity: 1, offset: 1 });
    assert.ok(frames.every((frame) => !Object.hasOwn(frame, 'width')));
    const widths = frames.map((frame) => parseFloat(frame.scale) * 48);
    assert.equal(Math.max(...widths), 70, 'a long jump stretches the 48px lens by at most 22px');
    assert.ok(Number(frames[1].scale.split(' ')[1]) < 1, 'the indicator compresses vertically along the way');
    for (const frame of frames.slice(1, -1)) {
      assert.ok(parseFloat(frame.translate) >= 8 && parseFloat(frame.translate) <= 328);
    }
    assert.equal(h.indicator.style.getPropertyValue('--indicator-x'), '328px');
    assert.equal(h.indicator.style.getPropertyValue('--indicator-width'), '48px');
  });

  it('un cambio interrumpido continúa desde la posición y anchura visibles', async () => {
    const h = await loadTabIndicator();
    h.move(false);
    h.activeButton = { offsetLeft: 328, offsetWidth: 48 };
    h.move(true);
    const interrupted = h.animations[0];

    h.visible = { translate: '137.5px 0px', scale: `${63.25 / 48} 0.94` };
    h.activeButton = { offsetLeft: 72, offsetWidth: 52 };
    h.move(true);

    assert.equal(interrupted.cancelled, true);
    assert.equal(h.animations.length, 2);
    const resumed = h.animations[1];
    assert.equal(resumed.cancelled, false);
    assert.equal(resumed.keyframes[0].translate, '137.5px 0px');
    assert.ok(Math.abs(parseFloat(resumed.keyframes[0].scale) * 52 - 63.25) < .001);
    assert.equal(resumed.keyframes[0].scale.split(' ')[1], '0.94');
    assert.deepEqual(resumed.keyframes.at(-1), { translate: '72px 0px', scale: '1 1', opacity: 1, offset: 1 });
    assert.equal(h.indicator.style.getPropertyValue('--indicator-x'), '72px');
    assert.equal(h.indicator.style.getPropertyValue('--indicator-width'), '52px');
  });

  it('el movimiento reducido coloca el indicador de inmediato y cancela el viaje pendiente', async () => {
    const h = await loadTabIndicator();
    h.move(false);
    h.reduced = true;
    h.activeButton = { offsetLeft: 328, offsetWidth: 48 };
    h.move(true);

    assert.equal(h.animations.length, 0);
    assert.equal(h.classes.has('no-animation'), true);
    assert.equal(h.indicator.style.getPropertyValue('--indicator-x'), '328px');
    assert.equal(h.indicator.style.getPropertyValue('--indicator-width'), '48px');

    h.reduced = false;
    h.activeButton = { offsetLeft: 8, offsetWidth: 48 };
    h.move(true);
    assert.equal(h.animations.length, 1);
    h.visible = { translate: '200px 0px', scale: String(70 / 48) };
    h.reduced = true;
    h.activeButton = { offsetLeft: 72, offsetWidth: 52 };
    h.move(true);

    assert.equal(h.animations[0].cancelled, true);
    assert.equal(h.animations.length, 1, 'reduced motion must not start a replacement animation');
    assert.equal(h.classes.has('no-animation'), true);
    assert.equal(h.indicator.style.getPropertyValue('--indicator-x'), '72px');
    assert.equal(h.indicator.style.getPropertyValue('--indicator-width'), '52px');
  });
});
