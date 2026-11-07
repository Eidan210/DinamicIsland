// Estilo Apple · Bloque 6: aviso de teclas en la isla (Bloq Mayús, copiar, cortar, pegar).
const { describe, it, before, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');

// --- main/keyboard.js con sus dependencias de Electron sustituidas -------------------------------
const sent = [];
const helperHandlers = new Map();
let watching = true;
const stub = (rel, exports) => {
  const file = require.resolve(rel);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('../main/helper', { onHelperMessage: (type, fn) => helperHandlers.set(type, fn), sendToHelper: () => {} });
stub('../main/bridge', { sendToRenderer: (channel, payload) => sent.push({ channel, payload }) });
stub('../main/window', { toggleExpanded: () => {} });
stub('../main/clipboard', { isClipboardWatching: () => watching });
const keyboard = require('../main/keyboard');

const press = (message) => helperHandlers.get('keyboard')({ type: 'keyboard', ...message });
const events = () => sent.map((s) => s.payload);

describe('main/keyboard.js: copiar y cortar esperan a que el portapapeles cambie', () => {
  before(() => {
    keyboard.initKeyboard();
    mock.timers.enable({ apis: ['setTimeout'] });
  });
  beforeEach(() => {
    watching = true;
    keyboard.noteClipboardChange(); // deja limpio lo pendiente de la prueba anterior
    sent.length = 0;
  });

  it('Ctrl+C no avisa hasta que el helper confirma el cambio, y entonces va con confirmed: true', () => {
    press({ action: 'copy' });
    assert.equal(sent.length, 0);
    keyboard.noteClipboardChange();
    assert.deepEqual(events(), [{ type: 'keyboard', action: 'copy', confirmed: true }]);
  });

  it('si en 500 ms nadie confirma (Ctrl+C en una terminal), va con confirmed: false', () => {
    press({ action: 'copy' });
    mock.timers.tick(keyboard.CONFIRM_MS - 1);
    assert.equal(sent.length, 0);
    mock.timers.tick(1);
    assert.deepEqual(events(), [{ type: 'keyboard', action: 'copy', confirmed: false }]);
    keyboard.noteClipboardChange(); // un cambio tardío ya no confirma nada
    assert.equal(sent.length, 1);
  });

  it('mantener Ctrl+C pulsado (el evento se repite) manda un solo aviso', () => {
    for (let i = 0; i < 10; i++) press({ action: 'copy' });
    keyboard.noteClipboardChange();
    mock.timers.tick(1000);
    assert.equal(sent.length, 1);
    assert.equal(events()[0].confirmed, true);
  });

  it('un Ctrl+X mientras espera un Ctrl+C sin confirmar cierra el primero como no confirmado', () => {
    press({ action: 'copy' });
    press({ action: 'cut' });
    assert.deepEqual(events(), [{ type: 'keyboard', action: 'copy', confirmed: false }]);
    keyboard.noteClipboardChange();
    assert.deepEqual(events()[1], { type: 'keyboard', action: 'cut', confirmed: true });
  });

  it('sin el historial del portapapeles escuchando no hay confirmación posible: va enseguida con confirmed: false', () => {
    watching = false;
    press({ action: 'copy' });
    assert.deepEqual(events(), [{ type: 'keyboard', action: 'copy', confirmed: false }]);
  });

  it('pegar, Bloq Mayús y Shift se reenvían tal cual y al instante', () => {
    press({ action: 'paste' });
    press({ action: 'caps-lock', active: true });
    press({ action: 'shift', down: true });
    assert.deepEqual(events(), [
      { type: 'keyboard', action: 'paste' },
      { type: 'keyboard', action: 'caps-lock', active: true },
      { type: 'keyboard', action: 'shift', down: true },
    ]);
  });

  it('un cambio del portapapeles sin Ctrl+C pendiente (copiar desde un menú) no inventa ningún aviso', () => {
    keyboard.noteClipboardChange();
    assert.equal(sent.length, 0);
  });
});

describe('clipboard.js avisa a keyboard.js solo cuando el historial está escuchando', () => {
  const clip = read('main/clipboard.js');
  it('exporta isClipboardWatching y llama a noteClipboardChange después de comprobar isWanted', () => {
    assert.match(clip, /function isClipboardWatching\(\) \{\s*return watch\.status === 'on';/);
    assert.match(clip, /isClipboardWatching,/);
    const handler = clip.slice(clip.indexOf("onHelperMessage('clipboard'"));
    assert.ok(handler.indexOf('isWanted()') < handler.indexOf('noteClipboardChange()'));
    assert.ok(handler.indexOf('noteClipboardChange()') < handler.indexOf('history.add'));
  });
});

// --- La forma 'keys' ---------------------------------------------------------------------------
describe('island.js: la forma keys', () => {
  const island = read('renderer/modules/island.js');

  it('va entre la carga y los avisos en SHAPE_ORDER', () => {
    assert.match(island, /'charging', 'keys', 'banner'/);
  });

  it('computeShape la pone debajo de avisos y decisión, y encima de la actividad', () => {
    const body = island.slice(island.indexOf('function computeShape'));
    const at = (needle) => body.indexOf(needle);
    assert.ok(at("return 'decision'") < at("return 'keys'"), 'la decisión gana');
    assert.ok(at("return 'alert'") < at("return 'keys'"), 'el aviso gana');
    assert.ok(at("return 'banner'") < at("return 'keys'"), 'el banner gana');
    assert.ok(at("return 'keys'") < at("return 'activity'"), 'gana a la actividad');
  });

  it('showKeys devuelve si ganó y, si no, se descarta (no aparece tarde)', () => {
    const fn = island.slice(island.indexOf('export function showKeys'), island.indexOf('export function showVolume'));
    assert.match(fn, /updateShape\(\);/);
    assert.match(fn, /if \(state\.shape === 'keys'\) return true;\s*keysUntil = 0;\s*return false;/);
  });

  it('el temporizador de formas y la apertura del panel la tienen en cuenta', () => {
    assert.match(island, /const upcoming = \[[^\]]*keysUntil/);
    assert.match(island, /volumeUntil = 0;\s*keysUntil = 0;/);
  });
});

describe('styles.css: aviso de teclas', () => {
  const css = read('renderer/styles.css');
  const start = css.indexOf('Estilo Apple · Bloque 6');
  const block = css.slice(start);

  it('la isla se hace una píldora de 38 px y la de Bloq Mayús es más ancha', () => {
    assert.match(block, /\.island\[data-shape="keys"\] \{\s*width: 208px;\s*height: 38px;/);
    assert.match(block, /\[data-cue\^="caps"\] \{\s*width: 252px;/);
  });

  it('el aviso no recibe el ratón y no tiene animaciones infinitas', () => {
    assert.match(block, /\.key-alert \{[^}]*pointer-events: none;/);
    assert.doesNotMatch(block, /infinite/);
  });

  it('todas las duraciones del bloque y del crecimiento respetan --motion-scale', () => {
    const grow = css.slice(css.indexOf('.island[data-motion="grow"][data-shape="keys"]'), css.indexOf('.island[data-motion="shrink"][data-shape="charging"]'));
    for (const text of [block, grow]) {
      for (const [, ms] of text.matchAll(/(\d+ms)/g)) {
        const occurrences = [...text.matchAll(new RegExp(`.*\\b${ms}\\b.*`, 'g'))].map((m) => m[0]);
        for (const line of occurrences) assert.match(line, /var\(--motion-scale\)/, `duración sin --motion-scale: ${line.trim()}`);
      }
    }
  });

  it('cada tecla tiene su color: copiar azul, cortar rojo, pegar verde', () => {
    assert.match(block, /\[data-cue="copy"\] \.key-alert \{\s*--key-tint: var\(--key-blue\);/);
    assert.match(block, /\[data-cue="cut"\] \.key-alert \{\s*--key-tint: var\(--key-red\);/);
    assert.match(block, /\[data-cue="paste"\] \.key-alert \{\s*--key-tint: var\(--key-green\);/);
  });

  it('las otras formas esconden el aviso donde esconden el de carga', () => {
    for (const shape of ['ai-input', 'voice']) {
      const line = css.split('\n').find((l) => l.startsWith(`.island[data-shape="${shape}"] :is(`) && l.includes('.charging-alert'));
      assert.ok(line && line.includes('.key-alert'), `${shape} debe esconder .key-alert`);
    }
    assert.match(css, /\[data-shape="charging"\], \[data-shape="keys"\]\) \.face \{/);
  });
});

describe('index.html y key-cue.js', () => {
  const html = read('renderer/index.html');
  const cue = read('renderer/modules/key-cue.js');

  it('el marcado del aviso está y sus iconos existen en el sprite', () => {
    for (const id of ['key-alert', 'key-icon', 'key-label', 'key-trailing']) assert.ok(html.includes(`id="${id}"`), id);
    const used = [...cue.matchAll(/icon: '(i-[a-z-]+)'/g)].map((m) => m[1]);
    assert.ok(used.length >= 4);
    for (const icon of used) assert.ok(html.includes(`<symbol id="${icon}"`), `falta el símbolo ${icon}`);
  });

  it('los textos son los de cada tecla y Bloq Mayús avisa al activar y al desactivar', () => {
    for (const text of ['Mayúsculas', 'Activadas', 'Desactivadas', 'Copiado', 'Cortado', 'Pegado']) assert.ok(cue.includes(`'${text}'`), text);
    assert.match(cue, /event\.active \? 'caps-on' : 'caps-off'/);
  });

  it('copiar y cortar solo muestran el aviso si main lo confirmó; si no, queda la luz', () => {
    assert.match(cue, /if \(!\(event\.confirmed && showKeyCue\(event\.action\)\)\) testLight\(event\.action\);/);
  });

  it('respeta los tres ajustes de teclado y no toca el contenido del portapapeles', () => {
    assert.match(cue, /settings\.keyboardCaps === false/);
    assert.match(cue, /settings\.keyboardShortcuts === false/);
    assert.match(cue, /settings\.keyboardShift === true/);
    assert.doesNotMatch(cue.replace(/\/\/.*$/gm, ''), /readText|navigator\.clipboard|clipboard\.read/);
  });

  it('mantener una tecla pulsada no rehace el aviso', () => {
    assert.match(cue, /const repeat = kind === lastKind && now - lastAt < REPEAT_MS;/);
    assert.match(cue, /if \(!repeat\) \{/);
  });

  it('main.js usa key-cue.js y ya no dispara las luces directamente', () => {
    const main = read('renderer/modules/main.js');
    assert.match(main, /from '\.\/key-cue\.js'/);
    assert.match(main, /onEvent\(handleKeyboardEvent\)/);
    assert.doesNotMatch(main, /testLight\('(copy|cut|paste)'\)/);
  });

  it('la Casa tiene los tres interruptores y sus claves existen en los ajustes', () => {
    const { DEFAULT_SETTINGS } = require('../main/config');
    const casa = read('renderer/casa-clawd.html');
    for (const key of ['keyboardCaps', 'keyboardShortcuts', 'keyboardShift']) assert.ok(casa.includes(`data-key="${key}"`), key);
    // Caps y atajos avisan por defecto; el destello de Shift va apagado (saltaba con cada mayúscula)
    assert.equal(DEFAULT_SETTINGS.keyboardCaps, true);
    assert.equal(DEFAULT_SETTINGS.keyboardShortcuts, true);
    assert.equal(DEFAULT_SETTINGS.keyboardShift, false);
  });
});
