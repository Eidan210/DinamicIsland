'use strict';

// Punto 28: la bienvenida sale una vez a quien estrena Michi, y nunca a quien ya la usaba.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** Arranca `times` veces con ese settings.json y dice si toca la bienvenida. */
function pending(t, saved, { packaged = true, times = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-hola-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'config'), { recursive: true });
  if (saved !== undefined) fs.writeFileSync(path.join(dir, 'config', 'settings.json'), typeof saved === 'string' ? saved : JSON.stringify(saved));
  let out = '';
  for (let i = 0; i < times; i++) {
    out = execFileSync(process.execPath, ['-e', `
      const Module = require('node:module'); const load = Module._load;
      Module._load = function (id, ...rest) { return id === 'electron' ? { app: { isPackaged: ${packaged}, getPath: () => ${JSON.stringify(dir)}, commandLine: { hasSwitch: () => false } } } : load.call(this, id, ...rest); };
      process.resourcesPath = ${JSON.stringify(path.join(dir, 'recursos'))};
      const config = require(${JSON.stringify(path.join(ROOT, 'main', 'config.js'))});
      console.warn = console.log = () => {};
      config.keepOldDefaultsOnce(); config.applyDraftLookOnce();
      process.stdout.write('=' + config.loadSettings().welcomeDone);`], { encoding: 'utf8' });
  }
  return out.endsWith('=false');
}

test('quien la instala por primera vez la ve, también si la cerró a medias', (t) => {
  assert.equal(pending(t, undefined), true);
  assert.equal(pending(t, undefined, { times: 3 }), true);
});

test('quien ya usaba Michi no la ve', (t) => {
  const now = { michiRedesignLook: 1, michiEmptyDefaults: 1, michiCleanDefaults: 1, greetingName: 'Eidan' };
  assert.equal(pending(t, now), false);
  assert.equal(pending(t, now, { times: 2 }), false);
  assert.equal(pending(t, { volumeStep: 5 }), false, 'instalada, de antes del rediseño');
  assert.equal(pending(t, { ...now, welcomeDone: true }), false);
  assert.equal(pending(t, '{ roto'), false, 'con el archivo mal escrito, no se toca nada');
});

test('las teclas, el nombre y las ciudades repetidas', async () => {
  globalThis.document ||= { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], documentElement: { dataset: {} }, addEventListener() {} };
  const src = read('renderer/modules/bienvenida.js');
  const pure = src.slice(src.indexOf('/** «Control'), src.indexOf('let dialog = null')).replaceAll('export ', '');
  const { keyCaps, cleanName, choices } = new Function(`${pure} return { keyCaps, cleanName, choices };`)();
  assert.deepEqual(keyCaps('Control+Alt+T'), ['Ctrl', 'Alt', 'T']);
  assert.deepEqual(keyCaps(''), []);
  assert.equal(cleanName('  Eidan\n <b> '), 'Eidan b');
  assert.equal(cleanName('x'.repeat(60)).length, 24);
  const list = choices([{ name: 'Santiago', where: 'Chile' }, { name: 'Santiago', where: 'Chile' }, { name: 'Santiago', where: 'España' }, { name: 'Santiago', where: 'Cuba' }, { name: 'Santiago', where: 'Panamá' }]);
  assert.deepEqual(list.map((p) => p.where), ['Chile', 'España', 'Cuba']);
});

test('sale en lugar del saludo, se puede saltar y se puede volver a ver', () => {
  assert.match(read('renderer/modules/main.js'), /if \(welcomePending\(\)\) \{ window\.notch\.finishLaunchGreeting\(\); startWelcome\(\{ seen: relayed \}\); \}/);
  assert.match(read('renderer/casa-clawd.html'), /id="btn-welcome">Ver otra vez</);
  const src = read('renderer/modules/bienvenida.js');
  assert.match(src, /addEventListener\('cancel', \(event\) => \{ event\.preventDefault\(\); finish\(\); \}\)/);
  assert.match(src, /save\('weatherAsked', true\)/, 'si no quiere decir la ciudad, no se le vuelve a preguntar');
  assert.match(read('main/weather.js'), /settings\.welcomeDone !== false && !settings\.weatherAsked/);
});

test('si la isla se abre sola, la bienvenida crece con ella y no se llega a ver Inicio', () => {
  const src = read('renderer/modules/bienvenida.js');
  assert.match(src, /if \(expanded && wanted\) open\(\{ growing: true \}\);/);
  assert.match(src, /if \(growing\) followIsland\(dialog\);/);
  const draw = read('renderer/modules/michi-lienzo.js');
  assert.match(draw, /export function followIsland\(dialog\) \{\s*if \(!island \|\| isMotionReduced\(\)\) return;/, 'sin animaciones sale de una vez');
  assert.match(draw, /isl\.draw\(ctx\);\s*placeFollower\(\);/, 'al mismo paso que el dibujo');
  assert.match(draw, /follower\.dataset\.grows = 'done';/, 'al terminar no vuelve a correr la entrada: dejaba ver Inicio un instante');
  const css = read('renderer/michi-luces.css');
  assert.match(css, /\.michi-welcome\[data-grows=\"now\"\] \{[^}]*clip-path: var\(--grow-clip\)/);
  assert.match(css, /\.michi-welcome\[data-grows=\"now\"\]::backdrop \{ animation: none; background: transparent; \}/);
});

test('con el puntero encima, «Seguir» recibe el clic aunque la isla se estuviera abriendo', () => {
  const code = read('renderer/modules/island.js');
  const body = /function isPointerOnIsland\(\) \{([\s\S]*?)\n\}/.exec(code)[1];
  // un diálogo abierto va en su propia capa: la isla no queda en :hover aunque lo contenga
  const over = new Function('$', 'state', 'timerPill', 'island', 'bubbleEls', 'isBubbleVisible', body);
  const island = (hover, dialog) => ({ matches: () => hover, querySelector: (query) => (query === 'dialog[open]:hover' && dialog ? {} : null) });
  const ask = (hover, dialog) => over(() => null, { shape: 'expanded' }, null, island(hover, dialog), [], () => false);
  assert.equal(ask(false, true), true, 'sobre la bienvenida o el recorrido');
  assert.equal(ask(true, false), true, 'sobre el panel de siempre');
  assert.equal(ask(false, false), false, 'fuera: los clics pasan a tu ventana');
});

test('buscar la ciudad no deja «Seguir» apagado para siempre', () => {
  const code = read('renderer/modules/bienvenida.js');
  assert.match(code, /CITY_WAIT_MS = 5000/);
  assert.match(code, /if \(result === 'late'\) \{ go\(2\); return; \}/);
});
