'use strict';

// En reposo Michi gasta menos sin que se note: el ratón lejos de la isla no la despierta,
// ningún cuadro se pide para tirarlo y solo se pinta deprisa cuando Michi se mueve de verdad.

const { describe, it, before, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const cursor = { x: 0, y: 0 };
const electron = {
  app: { getAppMetrics: () => [], getPath: () => '/datos', on() {}, isPackaged: false },
  screen: { getCursorScreenPoint: () => ({ ...cursor }), getAllDisplays: () => [], getPrimaryDisplay: () => null },
  BrowserWindow: class {}, Menu: {},
};
const load = Module._load;
Module._load = function (request, ...rest) { return request === 'electron' ? electron : load.call(this, request, ...rest); };
const windowModule = require('../main/window');
const { state } = require('../main/state');
Module._load = load;

describe('el ratón lejos de la isla no la despierta en reposo', () => {
  const BOUNDS = { x: 520, y: 0, width: 880, height: 556 }; // pantalla de 1920: el centro es 960
  let modes, sent, saved;
  const move = (x, y) => { cursor.x = x; cursor.y = y; };
  const pass = (ms) => { for (let left = ms; left > 0; left -= 10) mock.timers.tick(Math.min(left, 10)); }; // a pasitos: los temporizadores se encadenan

  beforeEach(() => {
    mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1_000_000 });
    modes = []; sent = [];
    saved = { win: state.win, isExpanded: state.isExpanded, aiQuickOpen: state.aiQuickOpen, settings: state.settings };
    state.win = {
      isDestroyed: () => false, getBounds: () => ({ ...BOUNDS }),
      setIgnoreMouseEvents: (ignore, options) => modes.push(!ignore ? 'recibe' : options?.forward ? 'escucha' : 'nada'),
      webContents: { sendInputEvent: (event) => sent.push(event) },
    };
    state.isExpanded = false; state.aiQuickOpen = false; state.settings = { scale: 100 };
    windowModule.setMouseInteractive(false);
    modes.length = 0;
  });
  afterEach(() => { windowModule.setPointerResting(false); mock.timers.reset(); Object.assign(state, saved); });

  it('lejos deja de pasar los movimientos y la página da el ratón por ido', () => {
    move(300, 900);
    windowModule.setPointerResting(true);
    pass(1000);
    assert.deepEqual(modes, [], 'primero espera un momento');
    pass(1000);
    assert.deepEqual(modes, ['nada']);
    assert.equal(sent[0].type, 'mouseLeave');
    pass(60_000);
    assert.equal(modes.length, 1, 'y no lo repite');
  });

  it('al acercarte vuelve a escuchar y sabe dónde está el puntero', () => {
    move(300, 900);
    windowModule.setPointerResting(true);
    pass(3000);
    sent.length = 0;
    move(980, 40); // un gesto rápido que ya acaba encima
    pass(120); // con el ratón parado se mira 8 veces por segundo
    assert.deepEqual(modes, ['nada', 'escucha']);
    assert.deepEqual(sent, [{ type: 'mouseMove', x: 460, y: 40 }]);
  });

  it('con el ratón parado no pregunta nada más', () => {
    let asked = 0;
    const bounds = state.win.getBounds;
    state.win.getBounds = () => { asked++; return bounds(); };
    move(300, 900);
    windowModule.setPointerResting(true);
    pass(3000);
    asked = 0;
    pass(60_000);
    assert.equal(asked, 0);
    move(310, 900); pass(250);
    assert.equal(asked, 1);
  });

  it('oculta por un juego a pantalla completa no vigila; al volver, sí', () => {
    let visible = false;
    state.win.isVisible = () => visible;
    move(300, 900);
    windowModule.setPointerResting(true);
    pass(10_000);
    assert.deepEqual(modes, []);
    visible = true;
    pass(3000);
    assert.deepEqual(modes, ['nada']);
  });

  it('cerca de la isla nunca deja de escuchar', () => {
    move(960 + 300, 200);
    windowModule.setPointerResting(true);
    pass(30_000);
    assert.deepEqual(modes, []);
  });

  it('con la isla en uso, manda la página', () => {
    windowModule.setMouseInteractive(true);
    modes.length = 0;
    move(300, 900);
    windowModule.setPointerResting(true);
    pass(5000);
    assert.deepEqual(modes, []);
    windowModule.setMouseInteractive(false);
    state.aiQuickOpen = true;
    modes.length = 0;
    pass(5000);
    assert.deepEqual(modes, []);
  });

  it('al salir del reposo todo vuelve a como estaba', () => {
    move(300, 900);
    windowModule.setPointerResting(true);
    pass(3000);
    windowModule.setPointerResting(false);
    assert.deepEqual(modes, ['nada', 'escucha']);
    pass(10_000);
    assert.equal(modes.length, 2, 'y ya no vigila');
  });

  it('la zona cubre la isla cerrada más grande, también con la escala cambiada', () => {
    const M = require('../renderer/vendor/michi-isla.js');
    const closed = Object.entries(M.SHAPES).filter(([name]) => !name.startsWith('panel') && name !== 'bienvenida').map(([, s]) => s);
    const w = Math.max(...closed.map(s => s.w)), h = Math.max(...closed.map(s => s.h));
    for (const scale of [0.8, 1, 1.4]) {
      const bounds = { x: 0, y: 0, width: 880 * scale, height: 556 * scale };
      const cx = bounds.width / 2;
      for (const side of [-1, 1]) {
        // 26 px de margen de arriba y 48 de cortesía alrededor (nearIsland en michi-lienzo.js)
        const corner = { x: cx + side * (w / 2 + 48) * scale, y: (26 + h + 48) * scale };
        assert.ok(windowModule.pointerNearIsland(corner, bounds, scale), `escala ${scale}`);
      }
      assert.equal(windowModule.pointerNearIsland({ x: cx, y: 500 * scale }, bounds, scale), false);
    }
  });

  it('el reposo lo enciende y usar la isla lo apaga', () => {
    const source = read('main/memory-rest.js');
    assert.match(source, /function restMemory[\s\S]*?setPointerResting\(true\)/);
    assert.match(source, /function endRest[\s\S]*?setPointerResting\(false\)/);
  });
});

describe('lo que quedó animándose en el panel cerrado', () => {
  let finishHiddenAnimations;
  before(async () => { ({ finishHiddenAnimations } = await import('../renderer/modules/hidden-animations.js')); });
  const animation = (playState, visible, endTime = 150) => {
    const it = { playState, finished: 0, finish() { it.finished++; }, effect: { target: { checkVisibility: () => visible }, getComputedTiming: () => ({ endTime }) } };
    return it;
  };

  it('termina las ocultas y no toca las demás', () => {
    const stuck = animation('finished', false), half = animation('running', false);
    const seen = animation('running', true), paused = animation('paused', false), endless = animation('running', false, Infinity);
    const gone = { ...animation('running', false), finish() { throw new Error('InvalidStateError'); } };
    const count = finishHiddenAnimations({ getAnimations: () => [stuck, half, seen, paused, endless, gone, { playState: 'running', effect: null }] });
    assert.equal(count, 2);
    assert.deepEqual([stuck, half, seen, paused, endless].map(a => a.finished), [1, 1, 0, 0, 0]);
    assert.equal(finishHiddenAnimations({}), 0);
  });

  it('se hace al cerrar el panel, al entrar en reposo y durante el reposo', () => {
    const source = read('renderer/modules/michi-lienzo.js');
    assert.match(source, /closeTrim = setTimeout\(\(\) => \{ if \(quietIsland\(\)\) \{ finishHiddenAnimations\(\);/);
    assert.match(source, /if \(!quietIsland\(\)\) markUse\(\);\s*else finishHiddenAnimations\(\);/);
    assert.match(source, /resting = true;\s*finishHiddenAnimations\(\);/);
  });
});

describe('Michi en reposo', () => {
  const M = require('../renderer/vendor/michi-isla.js');

  it('pinta deprisa todo lo que se mueve y despacio cuando solo respira', () => {
    // qué se dibuja en cada instante, sin contar la respiración (décimas de píxel)
    const shot = (isl) => {
      const log = [];
      const ctx = new Proxy({}, {
        get: (_, k) => k === 'measureText' ? (s) => ({ width: String(s).length * 7 })
          : /^create(Linear|Radial)Gradient$/.test(String(k)) ? () => ({ addColorStop() {} })
          : (...a) => { if (k === 'fillRect') log.push(a.map(v => Math.round(v * 2) / 2).join()); },
        set: () => true, has: () => true,
      });
      isl.draw(ctx);
      return log.join('|');
    };
    for (let turn = 0; turn < 4; turn++) {
      const isl = new M.Island(500, 6);
      isl.set('reposo'); isl.data.clock = '7:11';
      isl.t = turn * 24;
      let last = null, calm = 0, missed = 0, frames = 0, run = 0;
      for (let f = 0; f < 24 * 30; f++) {
        isl.step(1 / 30);
        const now = shot(isl), awake = M.H.idleAwake(isl.t);
        frames++;
        if (!awake) calm++;
        // Un cambio suelto (girar la mirada) se ve igual a cualquier ritmo; varios seguidos son un
        // movimiento, y sin darse Michi por despierto iría a tirones.
        run = last !== null && now !== last && !awake ? run + 1 : 0;
        if (run > 1) missed++;
        last = now;
      }
      assert.equal(missed, 0, `vuelta ${turn}: ${missed} movimientos sin pintar deprisa`);
      assert.ok(calm / frames > 0.5, `vuelta ${turn}: solo ${Math.round(calm / frames * 100)} % en calma`);
    }
  });

  it('tras esperar, el cuadro se pinta; no se pide otro', () => {
    const source = read('renderer/modules/michi-lienzo.js');
    assert.match(source, /waited = true; if \(!raf && !suspended\) raf = requestAnimationFrame\(frame\)/);
    assert.match(source, /const onTime = waited \|\| isDue\(ms, due, refreshMs\);\s*waited = false;/);
  });
});
