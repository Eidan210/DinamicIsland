'use strict';

// La sección Audífonos del panel (opción B): cabecera, tres tarjetas y los modos de ruido.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../renderer/vendor/michi-isla.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const { w: W, h: H } = M.SHAPES.panelAudifonos;

/** Un lienzo falso que apunta los textos y las fotos (con su sitio) y los colores de relleno. */
function fakeCtx() {
  const st = { globalAlpha: 1, font: '' }, seen = { texts: [], fills: [], photos: [] }, stack = [];
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'getTransform') return undefined;
      if (k === 'measureText') return (s) => ({ width: String(s).length * (parseFloat(String(st.font).split(' ')[1]) || 12) * 0.55 });
      if (/^create(Linear|Radial|Conic)Gradient$/.test(String(k))) return () => ({ addColorStop() {} });
      if (k === 'save') return () => { stack.push({ ...st }); };
      if (k === 'restore') return () => { Object.assign(st, stack.pop()); };
      if (k === 'fillText') return (s, x, y) => { seen.texts.push({ s: String(s), x, y, alpha: st.globalAlpha, color: st.fillStyle }); };
      if (k === 'drawImage') return (im, x, y) => { if (im.name) seen.photos.push([im.name, x, y]); };
      if (k === 'fill') return () => { seen.fills.push(st.fillStyle); };
      return k in st ? st[k] : () => {};
    },
    set: (_, k, v) => { st[k] = v; return true; },
    has: () => true,
  });
  return { ctx, seen };
}

/** El panel `seconds` después de abrirlo. now: el reloj de la isla (mueve lo que flota). */
function panelAt(seconds, data = {}, now = 40) {
  const isl = new M.Island(700, 6);
  isl.set('panelAudifonos');
  isl.snap(W, H, M.SHAPES.panelAudifonos.r);
  isl.prev = null; isl.t = now; isl.changedAt = 0;
  Object.assign(isl.data, { budsName: 'AirPods Pro 2', budsText: 'Audio conectado', budsL: 82, budsR: 79, budsCase: 64, budsCaseCharging: false, anc: 1, ancK: 1, stateAt: now - seconds }, data);
  const { ctx, seen } = fakeCtx();
  isl.draw(ctx);
  return { ...seen, words: seen.texts.map(t => t.s), find: (s) => seen.texts.find(t => t.s === s) };
}

describe('sección Audífonos con tres tarjetas', () => {
  it('nada se sale del panel ni se pisa, con cualquier modo elegido', () => {
    for (const k of [0, 0.5, 1, 1.7, 2, 3, 3.08, -0.05]) {
      const L = M.H.audLayout(W, k), end = L.x + L.w;
      assert.equal(L.cards.length, 3); assert.equal(L.segs.length, 4);
      for (const row of [L.cards, L.segs]) {
        row.forEach((r, i) => { if (i) assert.ok(r.x >= row[i - 1].x + row[i - 1].w - 0.01); });
        assert.ok(row[0].x >= L.x - 0.01 && row.at(-1).x + row.at(-1).w <= end + 0.01, `modo ${k}`);
      }
      assert.ok(L.bt.y + L.bt.h <= L.cards[0].y && L.cards[0].y + L.cards[0].h <= L.seg.y && L.seg.y + L.seg.h < H - 16);
    }
    const [, on, off] = M.H.audLayout(W, 1).segs;
    assert.ok(Math.abs(on.w / off.w - 2.2) < 1e-9, 'el elegido es el ancho');
  });

  it('muestra cada batería, el estado y solo el nombre del modo elegido', () => {
    const { words } = panelAt(4);
    for (const want of ['AirPods Pro 2', 'Audio conectado', 'Bluetooth de Windows', '82 %', '79 %', '64 %', 'Izquierdo', 'Derecho', 'Estuche', 'Cancelación', 'Bloquea el ruido de afuera']) assert.ok(words.includes(want), `falta «${want}»`);
    for (const other of ['Apagado', 'Ambiente', 'Adaptativo']) assert.equal(words.includes(other), false);
    assert.ok(panelAt(4, { anc: 2, ancK: 2 }).words.includes('Ambiente'));
  });

  it('las tarjetas entran una tras otra y los números suben desde cero', () => {
    assert.equal(panelAt(0.02).words.includes('Izquierdo'), false);
    const early = panelAt(0.12).words;
    assert.ok(early.includes('Izquierdo') && !early.includes('Estuche'));
    const mid = parseInt(panelAt(0.6).texts.find(t => / %$/.test(t.s)).s, 10);
    assert.ok(mid > 0 && mid < 82, `a medio contar: ${mid}`);
  });

  it('sin dato pone «—»; con poca batería, en rojo; cargando, luz ámbar', () => {
    const empty = panelAt(4, { budsL: null, budsR: null, budsCase: null, budsText: 'Sin conexión' });
    assert.equal(empty.words.filter(s => s === '—').length, 3);
    assert.equal(empty.fills.includes(M.C.green), false, 'el punto del estado no es verde');
    assert.equal(panelAt(4, { budsL: 20 }).find('20 %').color, M.C.red);
    assert.equal(panelAt(4, { budsL: 21 }).find('21 %').color, M.C.text);
    assert.ok(panelAt(4, { budsCaseCharging: true }).fills.includes('#FFB800'));
    assert.equal(panelAt(4).fills.includes('#FFB800'), false);
  });

  it('un nombre largo se corta y no se mete debajo del botón', () => {
    const { texts } = panelAt(4, { budsName: 'Los audífonos nuevos de la sala de estudio de la casa', budsText: 'Control disponible' });
    const L = M.H.audLayout(W, 1), name = texts.find(t => t.s.startsWith('Los aud')), live = texts.find(t => t.s === 'Control disponible');
    assert.match(name.s, /…$/);
    assert.ok(live.x + live.s.length * 12 * 0.55 <= 700 - W / 2 + L.bt.x);
  });

  it('los clics usan las mismas medidas que el dibujo', () => {
    const panel = read('renderer/modules/michi-panel.js');
    const part = panel.slice(panel.indexOf("proto === 'panelAudifonos') {"));
    assert.match(part, /M\.H\.audLayout\(b\.w, isl\.data\.ancK \?\? isl\.data\.anc \?\? 1\)/);
    assert.match(part, /key: `aud:mode:\$\{i\}`, fn: click\(`\[data-airpods-mode="\$\{ANC_MODES\[i\]\}"\]`\)/);
    assert.match(part, /\.\.\.L\.bt, key: 'aud:bt', fn: click\('#airpods-bluetooth'\)/);
  });

  it('sin animaciones nada flota y el modo elegido salta a su sitio', () => {
    const photo = (name) => ({ name, complete: true, naturalWidth: 294, naturalHeight: 416 });
    M.H.setBuds(photo('izq'), 'left'); M.H.setBuds(photo('der'), 'right');
    const at = (now, still) => panelAt(4, { still }, now).photos;
    assert.equal(at(40, true).length, 2);
    assert.deepEqual(at(40, true), at(41, true));
    assert.notDeepEqual(at(40, false), at(41, false), 'con animaciones sí flotan');
    M.H.setBuds(null, 'left'); M.H.setBuds(null, 'right');
    const lienzo = read('renderer/modules/michi-lienzo.js');
    assert.match(lienzo, /d\.still = isMotionReduced\(\);/);
    assert.match(lienzo, /if \(d\.still\) d\.ancK = d\.anc;/);
  });
});

describe('hojita del modo eficiencia', () => {
  it('es verde, sale al empezar y a los 3 s se va', () => {
    const isl = new M.Island(500, 6);
    isl.set('reposo'); isl.snap(M.SHAPES.reposo.w, M.SHAPES.reposo.h, M.SHAPES.reposo.r);
    isl.prev = null; isl.t = 40; isl.changedAt = 0;
    Object.assign(isl.data, { eco: 1, clock: '7:11', showClock: true, stateAt: 0 });
    const at = (t) => { isl.t = t; const { ctx, seen } = fakeCtx(); isl.draw(ctx); return seen.fills; };
    at(40);
    assert.ok(at(41).includes('#30D158'));
    assert.equal(at(41).includes('#0A84FF'), false);
    assert.equal(at(44).includes('#30D158'), false, 'el modo sigue, pero la isla queda limpia');
    isl.data.eco = 0; at(45); isl.data.eco = 1; at(46);
    assert.ok(at(47).includes('#30D158'), 'la próxima vez vuelve a salir');
    isl.data.dots = true;
    assert.equal(at(47.2).includes('#30D158'), false, 'con el micrófono o la cámara en uso mandan sus puntos');
  });
});
