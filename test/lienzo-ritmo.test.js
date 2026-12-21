// A qué ritmo se pinta la isla: fluida en uso (90) y ligera en reposo, sin perder la cadencia.
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

describe('ritmo del lienzo', () => {
  let r;
  before(async () => { r = await import('../renderer/modules/lienzo-ritmo.js'); });

  /** Un monitor de `hz`: cuenta los cuadros pintados y los avisos del navegador en `seconds`. */
  function simulate(hz, fps, seconds = 4) {
    const refresh = 1000 / hz;
    let due = 0, painted = 0, woke = 0, now = 0, worst = 0, last = 0;
    due = r.nextDue(0, 0, fps);
    while (now < seconds * 1000) {
      const wait = r.waitFor(due, now + 0.3, refresh);
      const asked = now + 0.3 + wait;
      const ms = (Math.floor(asked / refresh) + 1) * refresh; // el siguiente refresco tras pedirlo
      woke += 1;
      now = ms;
      if (!r.isDue(ms, due, refresh)) continue;
      painted += 1;
      worst = Math.max(worst, ms - last);
      last = ms;
      due = r.nextDue(due, ms, fps);
    }
    return { fps: painted / seconds, woke: woke / seconds, worst };
  }

  it('en uso pinta 90 por segundo de media en monitores rápidos y sin saltos', () => {
    for (const hz of [120, 144, 165, 240]) {
      const got = simulate(hz, r.SMOOTH);
      assert.ok(Math.abs(got.fps - 90) < 2.5, `${hz} Hz dio ${got.fps}`);
      assert.ok(got.worst <= 1000 / 90 + 1000 / hz + 0.1, `${hz} Hz tuvo un hueco de ${got.worst} ms`);
    }
  });

  it('en un monitor de 60 Hz manda el monitor', () => {
    assert.ok(Math.abs(simulate(60, r.SMOOTH).fps - 60) < 1);
  });

  it('en reposo mantiene su cadencia y casi no despierta de más', () => {
    for (const hz of [60, 144, 240]) {
      const got = simulate(hz, 45);
      assert.ok(Math.abs(got.fps - 45) < 2, `${hz} Hz dio ${got.fps}`);
      assert.ok(got.woke < 62, `${hz} Hz despertó ${got.woke} veces por segundo`);
    }
    assert.ok(Math.abs(simulate(240, 15).fps - 15) < 1);
  });

  it('en uso todo va a 90; solo la isla cerrada y en reposo baja', () => {
    for (const proto of ['reposo', 'musica', 'temporizador', 'claude', 'panelMusica', 'aviso']) assert.equal(r.calmFps(proto, {}), 90);
    assert.equal(r.calmFps('panelMusica', { resting: true }), 90);
    assert.equal(r.calmFps('musica', { resting: true }), 45);
    assert.equal(r.calmFps('musica', { resting: true, paused: true }), 15);
    assert.equal(r.calmFps('reposo', { resting: true }), 15);
    assert.equal(r.calmFps('reposo', { resting: true, awake: true }), 45);
    assert.ok(r.canShrink('musica') && !r.canShrink('panelInicio'));
  });

  it('tras una parada larga vuelve a contar desde el cuadro pintado', () => {
    assert.equal(r.nextDue(100, 5000, 50), 5020);
    assert.equal(r.nextDue(5020, 5022, 50), 5040);
  });

  it('aprende el refresco de la pantalla', () => {
    let ms = 1000 / 60;
    for (let i = 0; i < 5; i++) ms = r.learnRefresh(ms, 1000 / 240);
    assert.ok(Math.abs(ms - 1000 / 240) < 0.01);
    assert.equal(r.learnRefresh(ms, 400), ms, 'un hueco enorme no cuenta');
    for (let i = 0; i < 400; i++) ms = r.learnRefresh(ms, 1000 / 60);
    assert.ok(ms > 16, 'y se adapta al pasar a un monitor más lento');
  });

  it('el recuadro no se sale de la ventana', () => {
    assert.deepEqual(r.calmBox({ x: -5.5, y: 3.2, w: 100, h: 50 }, 90, 40), { x: 0, y: 3, w: 90, h: 37 });
  });
});

describe('lo que no se ve no gasta', () => {
  it('con la isla en el lienzo no se escucha la música ni se anima su HTML', () => {
    assert.match(read('renderer/modules/music-pulse.js'), /function shouldListen\(\) \{[^}]*if \(islandOnCanvas\(\)\) return false;/);
    assert.match(read('renderer/modules/eq.js'), /isMotionReduced\(\) \|\| islandOnCanvas\(\)/);
    assert.match(read('renderer/modules/music.js'), /getActivity\(\) === 'music' && !islandOnCanvas\(\)/);
    assert.match(read('renderer/modules/clawd.js'), /function isVisible\(\) \{\s*return [^;]*!drawnByCanvas\(\)/);
  });
});

describe('la memoria en reposo no sube y baja sola', () => {
  const Module = require('node:module');
  const original = Module._load;
  Module._load = function (request, ...rest) { return request === 'electron' ? { app: { getAppMetrics: () => [] } } : original.call(this, request, ...rest); };
  const { needsTrim } = require('../main/memory-rest');
  Module._load = original;
  const MIN = 60 * 1000;

  it('recorta al entrar y no repite cada minuto', () => {
    assert.equal(needsTrim({ now: 0, lastTrimAt: 0, baseMb: 0, nowMb: 300, entering: true }), true);
    for (let m = 1; m < 60; m++) assert.equal(needsTrim({ now: 1 + m * MIN, lastTrimAt: 1, baseMb: m > 2 ? 160 : 0, nowMb: 170, entering: false }), false);
  });

  it('vuelve a recortar solo si creció de verdad', () => {
    const at = { lastTrimAt: 1, baseMb: 160 };
    assert.equal(needsTrim({ ...at, now: 12 * MIN, nowMb: 260, entering: false }), true);
    assert.equal(needsTrim({ ...at, now: 5 * MIN, nowMb: 260, entering: false }), false, 'aún es pronto');
    assert.equal(needsTrim({ ...at, now: 5 * MIN, nowMb: 260, entering: true }), true, 'al volver a reposo tras usarla');
    assert.equal(needsTrim({ ...at, now: 5 * MIN, nowMb: 190, entering: true }), false, 'solo pasó el puntero cerca');
  });
});

describe('los dos puntos del cronómetro no se mueven', () => {
  // un lienzo de mentira con letra proporcional: el 1 es estrecho y el 0 ancho, como en Inter
  const widths = { 0: 10, 1: 5, 2: 9, 3: 9.4, 4: 9.8, 5: 9.2, 6: 9.5, 7: 8.4, 8: 9.6, 9: 9.5, ':': 4, '-': 6 };
  function fakeCtx() {
    const drawn = [];
    return {
      drawn, font: '', fillStyle: '', textAlign: '', textBaseline: '',
      measureText: (text) => ({ width: [...text].reduce((sum, c) => sum + (widths[c] ?? 8), 0) }),
      fillText: (text, x) => drawn.push([text, x]),
    };
  }
  const { H } = require('../renderer/vendor/michi-isla.js');
  const colonAt = (label, align) => {
    const ctx = fakeCtx();
    H.num(ctx, label, 100, 0, 26, 300, '#fff', align);
    return ctx.drawn.find(([c]) => c === ':')[1];
  };

  it('en ningún segundo, ni centrado, ni a la izquierda, ni a la derecha', () => {
    for (const align of ['left', 'center', 'right']) {
      const spots = new Set();
      for (let sec = 600; sec < 3600; sec += 1) spots.add(colonAt(H.fmt(sec), align).toFixed(4));
      assert.equal(spots.size, 1, `${align}: ${[...spots].slice(0, 4)}`);
    }
  });

  it('las etiquetas de Focus usan las casillas fijas', () => {
    const source = read('renderer/vendor/michi-isla.js');
    assert.doesNotMatch(source, /[^a-z]text\(ctx, fmt\(/, 'queda un cronómetro con letra proporcional');
    assert.match(source, /num\(ctx, fmt\(left\)\.padStart\(5, '0'\), cx/);
  });
});
