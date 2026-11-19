// Estilo Apple · Bloque 6: aviso de teclas en la isla (Bloq Mayús, Shift solo, copiar, cortar, pegar, seleccionar todo).
const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');

// --- main/keyboard.js con sus dependencias de Electron sustituidas -------------------------------
const sent = [];
const helperHandlers = new Map();
const stub = (rel, exports) => {
  const file = require.resolve(rel);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('../main/helper', { onHelperMessage: (type, fn) => helperHandlers.set(type, fn), sendToHelper: () => {} });
stub('../main/bridge', { sendToRenderer: (channel, payload) => sent.push({ channel, payload }) });
stub('../main/window', { toggleExpanded: () => {} });
const keyboard = require('../main/keyboard');

const press = (message) => helperHandlers.get('keyboard')({ type: 'keyboard', ...message });
const events = () => sent.map((s) => s.payload);

describe('main/keyboard.js: reenvía al instante lo que dice el helper', () => {
  before(() => keyboard.initKeyboard());
  beforeEach(() => {
    sent.length = 0;
  });

  it('copy y cut llegan con el confirmed del helper, sin esperar ni tocarlo', () => {
    press({ action: 'copy', confirmed: true });
    press({ action: 'cut', confirmed: false });
    assert.deepEqual(events(), [
      { type: 'keyboard', action: 'copy', confirmed: true },
      { type: 'keyboard', action: 'cut', confirmed: false },
    ]);
    assert.ok(sent.every((s) => s.channel === 'keyboard:event'));
  });

  it('paste, select-all, shift-alone y Bloq Mayús se reenvían tal cual', () => {
    press({ action: 'paste' });
    press({ action: 'select-all' });
    press({ action: 'shift-alone' });
    press({ action: 'caps-lock', active: true });
    assert.deepEqual(events().map((e) => e.action), ['paste', 'select-all', 'shift-alone', 'caps-lock']);
    assert.equal(events()[3].active, true);
  });

  it('ya no espera al portapapeles: ni temporizadores ni dependencia de clipboard.js', () => {
    assert.doesNotMatch(read('main/keyboard.js'), /setTimeout|require\('\.\/clipboard'\)|pendingCopy/);
    assert.doesNotMatch(read('main/clipboard.js'), /noteClipboardChange|isClipboardWatching/);
  });
});

// --- Lo que decide el helper (C#): se comprueba el código, el comportamiento se probó con teclas reales ----
describe('KeyboardModule.cs', () => {
  const cs = read('helpers/WinHelper/KeyboardModule.cs');

  it('copy y cut se confirman con el número de secuencia del portapapeles, leído al pulsar Ctrl (antes de la C)', () => {
    assert.match(cs, /_seqAtCtrl = GetClipboardSequenceNumber\(\);/);
    assert.match(cs, /changed = GetClipboardSequenceNumber\(\) != baseline;/);
    assert.match(cs, /action, confirmed = changed/);
    assert.ok(cs.indexOf('_seqAtCtrl = GetClipboardSequenceNumber();') < cs.indexOf('ConfirmClipboardChange(vkey'), 'la línea base va antes de la comprobación');
    assert.doesNotMatch(cs, /ReadText|GetClipboardData|Clipboard\.Get/, 'nunca se lee el contenido');
  });

  it('shift-alone solo sale con un toque corto, sin otra tecla y sin Ctrl, Alt o Win pulsados', () => {
    assert.match(cs, /_shiftUsed = ModifierHeld\(\);/);
    assert.match(cs, /if \(isDown && _shiftDown\) _shiftUsed = true;/);
    assert.match(cs, /if \(!_shiftUsed && now - _shiftDownAt <= ShiftTapMaxMs\) Program\.Send\(new \{ type = "keyboard", action = "shift-alone" \}\);/);
    assert.match(cs, /_shiftDownAt = now;/);
    for (const key of ['VkControl', 'VkMenu', 'VkLWin', 'VkRWin']) assert.match(cs, new RegExp(`KeyDown\\(${key}\\)`), key);
  });

  it('Ctrl+A no avisa con una terminal delante', () => {
    assert.match(cs, /if \(!ForegroundIsTerminal\(\)\) Program\.Send\(new \{ type = "keyboard", action = "select-all" \}\);/);
    for (const name of ['WindowsTerminal', 'powershell', 'pwsh', 'cmd']) assert.ok(cs.includes(`"${name}"`), name);
  });

  it('mantener C, X o A pulsada no repite la comprobación', () => {
    assert.ok(cs.split('if (vkey == _comboHeld) return;').length - 1 >= 2);
    assert.match(cs, /if \(!isDown && vkey == _comboHeld\) _comboHeld = 0;/);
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

  it('la isla se hace una píldora de 38 px y las de Bloq Mayús y Todo seleccionado son más anchas', () => {
    assert.match(block, /\.island\[data-shape="keys"\] \{\s*width: 208px;\s*height: 38px;/);
    assert.match(block, /:is\(\[data-cue\^="caps"\], \[data-cue="select-all"\]\) \{\s*width: 252px;/);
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

  it('Shift se enciende como Bloq Mayús activado: círculo blanco con la flecha negra', () => {
    assert.match(block, /:is\(\[data-cue="caps-on"\], \[data-cue="shift"\]\) \.key-chip \{\s*background: #fff;/);
  });

  it('cada tecla tiene su color: copiar azul, cortar rojo, pegar verde, seleccionar todo morado', () => {
    assert.match(block, /\[data-cue="select-all"\] \.key-alert \{\s*--key-tint: var\(--key-purple\);/);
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
    for (const text of ['Mayúsculas', 'Activadas', 'Desactivadas', 'Shift', 'Pulsada', 'Copiado', 'Cortado', 'Pegado', 'Todo seleccionado']) assert.ok(cue.includes(`'${text}'`), text);
    assert.match(cue, /event\.active \? 'caps-on' : 'caps-off'/);
  });

  it('copiar y cortar sin nada copiado (confirmed: false) no avisan de nada; sin sitio en la isla caen a la luz', () => {
    const body = cue.slice(cue.indexOf("case 'copy':"), cue.indexOf("case 'paste':"));
    assert.match(body, /if \(event\.confirmed === false\) return;\s*if \(!showKeyCue\(event\.action\)\) testLight\(event\.action\);/);
  });

  it('respeta los tres ajustes de teclado y no toca el contenido del portapapeles', () => {
    assert.match(cue, /settings\.keyboardCaps === false/);
    assert.match(cue, /settings\.keyboardShortcuts === false/);
    assert.match(cue, /settings\.keyboardShift !== false/);
    assert.doesNotMatch(cue.replace(/\/\/.*$/gm, ''), /readText|navigator\.clipboard|clipboard\.read/);
  });

  it('Shift solo y Ctrl+A tienen aviso pero no luz: sin sitio en la isla no hacen nada (el borde blanco molestaba)', () => {
    const body = (action) => cue.slice(cue.indexOf(`case '${action}':`), cue.indexOf('return;', cue.indexOf(`case '${action}':`)));
    assert.match(body('shift-alone'), /showKeyCue\('shift'\)/);
    assert.match(body('select-all'), /showKeyCue\('select-all'\)/);
    assert.doesNotMatch(body('shift-alone') + body('select-all'), /testLight/);
    assert.doesNotMatch(cue, /case 'shift':/, 'el Shift pulsado sin más (dentro de una mayúscula) ya no avisa');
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
    for (const key of ['keyboardCaps', 'keyboardShortcuts']) assert.equal(DEFAULT_SETTINGS[key], true, key);
    assert.equal(DEFAULT_SETTINGS.keyboardShift, false);
  });
});
