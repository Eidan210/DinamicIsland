'use strict';

// La pestaña Música sin nada sonando enseñaba la canción de ejemplo del borrador («Luz de la tarde»,
// «Michi Band», 0:00 y «En vivo»). Ahora dice «Nada sonando» y Michi duerme.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../renderer/vendor/michi-isla.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function pick(file, name, given = {}) {
  const source = read(file);
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `falta ${name} en ${file}`);
  return new Function(...Object.keys(given), `${source.slice(start, source.indexOf('\n}\n', start) + 2)}\nreturn ${name};`)(...Object.values(given));
}

/** Un lienzo falso que apunta los textos que se ven. */
function fakeCtx() {
  const st = { globalAlpha: 1, font: '10px x' };
  const texts = [];
  const stack = [];
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'getTransform') return undefined;
      if (k === 'measureText') return (s) => ({ width: String(s).length * (parseFloat(String(st.font).match(/([\d.]+)px/)?.[1]) || 12) * 0.55 });
      if (/^create(Linear|Radial|Conic)Gradient$/.test(String(k))) return () => ({ addColorStop() {} });
      if (k === 'save') return () => { stack.push({ ...st }); };
      if (k === 'restore') return () => { Object.assign(st, stack.pop()); };
      if (k === 'fillText') return (s) => { if (st.globalAlpha > 0.5) texts.push(String(s)); };
      return k in st ? st[k] : () => {};
    },
    set: (_, k, v) => { st[k] = v; return true; },
    has: () => true,
  });
  return { ctx, texts };
}

function drawMusic(data) {
  globalThis.window = { MICHI_REAL: true };
  try {
    const isl = new M.Island(700, 6);
    isl.set('panelMusica');
    const s = M.SHAPES.panelMusica;
    isl.snap(s.w, s.h, s.r);
    isl.prev = null; isl.t = 30; isl.changedAt = 0;
    Object.assign(isl.data, { mk: 0, songPos: 0, songLen: 1 }, data);
    const { ctx, texts } = fakeCtx();
    isl.draw(ctx);
    return texts;
  } finally { delete globalThis.window; }
}

describe('Música sin nada sonando', () => {
  const musicData = (media) => {
    const fn = pick('renderer/modules/michi-panel.js', 'musicData', { state: { media }, getMediaPosition: () => 42, getMediaArt: () => null, artPalette: () => null });
    const d = {}; fn(d); return d;
  };

  it('sin canción no hay «En vivo» ni posición', () => {
    const d = musicData({ status: 'none', title: '', artist: '', album: '', duration: 0 });
    assert.equal(d.empty, true);
    assert.equal(d.live, false);
    assert.equal(d.songPos, 0);
  });

  it('una radio sin duración sigue siendo «En vivo»', () => {
    const d = musicData({ status: 'playing', title: 'Radio', artist: 'Directo', album: '', duration: 0 });
    assert.equal(d.empty, false);
    assert.equal(d.live, true);
  });

  it('dibuja «Nada sonando» y no la canción de ejemplo', () => {
    const texts = drawMusic({ empty: true, title: '', artist: '', paused: true, live: false });
    assert.ok(texts.includes('Nada sonando'), texts.join(' | '));
    for (const demo of ['Luz de la tarde', 'Michi Band', 'En vivo', '0:00']) assert.ok(!texts.includes(demo), `sale «${demo}»`);
  });

  it('con una canción sigue igual', () => {
    const texts = drawMusic({ title: 'Mi canción', artist: 'Mi banda', songPos: 62, songLen: 214, paused: false, live: false });
    assert.ok(texts.includes('Mi canción') && texts.includes('Mi banda'), texts.join(' | '));
    assert.ok(!texts.includes('Nada sonando'));
  });
});
