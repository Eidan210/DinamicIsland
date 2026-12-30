'use strict';

// Lo común de las pruebas de lo que se dibuja en la isla: cargar un módulo de la
// página sin navegador y dibujar un estado en un lienzo falso para leer qué dice.

const fs = require('node:fs');
const path = require('node:path');
const M = require('../renderer/vendor/michi-isla.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

/** Un módulo de la página sin sus imports: lo que necesita llega en `given`. */
function pageModule(file, given, out) {
  const source = read(file).replace(/^import [^;]*;\n/gm, '').replace(/^export (?=async function|function|const)/gm, '').replace(/^export \{[^}]*\};\n?/gm, '');
  return new Function(...Object.keys(given), `${source}\nreturn { ${out.join(', ')} };`)(...Object.values(given));
}

// los trazados (el logo de GitHub, la llama) solo existen en el navegador
globalThis.Path2D ||= class {};

/** Un lienzo falso: apunta cada texto con su transparencia. */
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
      if (k === 'fillText') return (s) => { texts.push({ s: String(s), alpha: st.globalAlpha }); };
      return k in st ? st[k] : () => {};
    },
    set: (_, k, v) => { st[k] = v; return true; },
    has: () => true,
  });
  return { ctx, texts };
}

/** Dibuja un estado ya asentado y devuelve los textos que se leen. */
function drawn(proto, data) {
  const { ctx, texts } = fakeCtx();
  const isl = new M.Island(700, 6);
  Object.assign(isl.data, { clock: '10:42', showClock: true, liveFor: proto, liveT: 9, ...data });
  const S = M.SHAPES[proto];
  const w = M.H.fitWidth(ctx, proto, isl.data) || S.w;
  S.w = w;
  isl.set(proto);
  isl.snap(w, S.h, S.r);
  isl.prev = null;
  for (let i = 0; i < 90; i++) isl.step(1 / 30);
  texts.length = 0;
  isl.draw(ctx);
  return { w, h: S.h, words: texts.filter((t) => t.alpha > 0.5).map((t) => t.s), hits: M.H.actButtons(proto, w, S.h, isl.data) };
}

module.exports = { M, read, pageModule, fakeCtx, drawn };
