'use strict';

// El estuche de los audífonos: llega cerrado, se abre la tapa, salen los audífonos y se enciende la luz.

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../renderer/vendor/michi-isla.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

/** Un lienzo falso que apunta las imágenes, los óvalos y los textos que se le piden. */
function fakeCtx(scale = 1) {
  const st = { globalAlpha: 1 }, seen = { images: [], texts: [], fills: [], filters: 0 };
  let x = 0, y = 0, kx = scale, ky = scale; const stack = []; // dónde está el origen y cuánto se estira, en píxeles
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'getTransform') return () => ({ a: kx, b: 0, c: 0, d: ky, e: x, f: y });
      if (k === 'measureText') return (s) => ({ width: String(s).length * 7 });
      if (/^create(Linear|Radial|Conic)Gradient$/.test(String(k))) return () => ({ addColorStop() {} });
      if (k === 'save') return () => { stack.push([x, y, kx, ky, st.globalAlpha]); };
      if (k === 'restore') return () => { [x, y, kx, ky, st.globalAlpha] = stack.pop(); };
      if (k === 'translate') return (dx, dy) => { x += dx * kx; y += dy * ky; };
      if (k === 'scale') return (sx, sy) => { kx *= sx; ky *= sy; };
      if (k === 'drawImage') return (im, ...a) => { seen.images.push({ im, x: a[0] * kx + x, y: a[1] * ky + y, w: a[2] * kx, h: a[3] * ky, alpha: st.globalAlpha }); };
      if (k === 'fillText') return (s) => { seen.texts.push(String(s)); };
      if (k === 'fill') return () => { seen.fills.push(st.fillStyle); };
      return k in st ? st[k] : () => {};
    },
    set: (_, k, v) => { st[k] = v; if (k === 'filter' && v !== 'none') seen.filters++; return true; },
    has: () => true,
  });
  return { ctx, seen };
}

const photo = (name) => ({ name, complete: true, naturalWidth: 294, naturalHeight: 416 });
const DATA = { budsName: 'AirPods Pro 2', budsText: 'Conectados', budsL: 82, budsR: 79, budsCase: 64, budsCaseKnown: true, budsCaseCharging: false, budsHasCase: true };

describe('estuche de los audífonos', () => {
  let made, before;
  beforeEach(() => {
    made = 0; before = globalThis.document;
    globalThis.document = { createElement: () => { made++; const c = fakeCtx(); return { pieza: true, width: 0, height: 0, getContext: () => c.ctx, seen: c.seen }; } };
    M.H.dropCaches();
    M.H.setBuds(photo('izq'), 'left'); M.H.setBuds(photo('der'), 'right');
  });
  afterEach(() => { M.H.dropCaches(); globalThis.document = before; M.H.setBuds(null, 'left'); M.H.setBuds(null, 'right'); });

  /** El aviso `seconds` después de conectar. */
  function alertAt(seconds, data = {}) {
    const isl = new M.Island(500, 6);
    isl.set('audifonos');
    isl.snap(M.SHAPES.audifonos.w, M.SHAPES.audifonos.h, M.SHAPES.audifonos.r);
    isl.prev = null; isl.t = 20; isl.changedAt = 0;
    Object.assign(isl.data, DATA, { stateAt: 20 - seconds }, data);
    const { ctx, seen } = fakeCtx();
    isl.draw(ctx);
    const buds = seen.images.filter(i => i.im.name);
    return { ...seen, buds, top: buds.length ? Math.min(...buds.map(b => b.y)) : null, isl };
  }

  it('llega cerrado y termina con los dos audífonos fuera', () => {
    assert.equal(alertAt(0.2).buds.length, 0, 'cerrado: no se ven');
    const inside = alertAt(0.7), rising = alertAt(1.1), out = alertAt(3);
    for (const step of [inside, rising, out]) assert.deepEqual(step.buds.map(b => b.im.name).sort(), ['der', 'izq']);
    assert.ok(rising.top < inside.top && out.top < rising.top, 'van subiendo');
    const box = out.isl.top;
    assert.ok(out.top >= box + 4, `no se salen por arriba (${out.top - box})`);
    for (const piece of out.images.filter(i => i.im.pieza)) assert.ok(piece.x > out.isl.box('audifonos').x + 8, `ni por la izquierda (${piece.x})`);
  });

  it('conserva nombre, batería y «Estuche %»', () => {
    const { texts } = alertAt(3);
    for (const want of ['AirPods Pro 2', 'Conectados', '79 %', 'Estuche 64 %']) assert.ok(texts.includes(want), `falta «${want}»: ${texts}`);
  });

  it('la luz es verde, ámbar si el estuche carga, y no se enciende antes de abrir', () => {
    const on = (list, color) => list.fills.includes(color);
    assert.ok(on(alertAt(3), '#34C759'));
    assert.ok(on(alertAt(3, { budsCaseCharging: true }), '#FFB800'));
    assert.equal(on(alertAt(0.3, { budsCaseCharging: true }), '#FFB800'), false);
  });

  it('sin animaciones aparece ya abierto y quieto', () => {
    const first = alertAt(0, { still: true }), later = alertAt(3, { still: true });
    assert.equal(first.buds.length, 2);
    assert.deepEqual(first.buds.map(b => [b.x, b.y]), later.buds.map(b => [b.x, b.y]));
    assert.ok(first.buds.every(b => b.alpha === 1));
  });

  it('otros audífonos no traen este estuche', () => {
    assert.equal(alertAt(3, { budsHasCase: false }).images.some(i => i.im.pieza), false);
    assert.match(read('renderer/modules/michi-lienzo.js'), /d\.budsHasCase = [^;]*dataset\.kind === 'airpods'/);
  });

  it('abierto y quieto, las piezas se pintan una vez y se reutilizan', () => {
    const { ctx, seen } = fakeCtx(1.25);
    const draw = () => M.H.budsCaseOpen(ctx, 60, 60, 52, { lid: 1, out: 1, on: 1, led: '#34C759' });
    draw();
    const pieces = made;
    assert.ok(pieces >= 3);
    for (let i = 0; i < 50; i++) draw();
    assert.equal(made, pieces);
    assert.equal(seen.filters, 0, 'los desenfoques solo se hacen al crear cada pieza');
    M.H.dropCaches(); draw();
    assert.equal(made, pieces * 2, 'al soltar la memoria se rehacen solas');
  });

  it('cada pieza cae en píxeles enteros, para verse nítida', () => {
    for (const scale of [1, 1.25, 1.5, 2]) {
      const { ctx, seen } = fakeCtx(scale);
      M.H.budsCase(ctx, 61.37, 48.91, 66, '#34C759');
      const [im] = seen.images;
      for (const v of [im.x, im.y]) assert.ok(Math.abs(v - Math.round(v)) < 1e-6, `escala ${scale}: ${v}`);
      assert.ok(Math.abs(im.w - im.im.width) < 1e-6 && im.im.width > 0);
      M.H.dropCaches();
    }
  });

  it('mientras cambia de tamaño estira la pieza; al quedarse quieta la rehace a la medida', () => {
    const at = (scale) => { const { ctx, seen } = fakeCtx(scale); M.H.budsCase(ctx, 60, 60, 66, null); return seen.images[0].im.width; };
    const first = at(1);
    assert.equal(at(1.1), first); assert.equal(at(1.2), first); assert.equal(at(1.25), first);
    assert.ok(at(1.25) > first);
    assert.equal(made, 1, 'y siempre en la misma imagen');
  });
});

describe('sin animaciones la isla no se queda a medias', () => {
  it('cada cambio se pinta ya terminado', () => {
    const source = read('renderer/modules/michi-lienzo.js');
    assert.match(source, /if \(isMotionReduced\(\)\) \{[\s\S]{0,600}?isl\.prev = null;\s*isl\.changedAt = isl\.data\.stateAt = isl\.t - 10;/);
    assert.match(source, /d\.checkAt = isMotionReduced\(\) \? t - 10 : t/);
  });
});
