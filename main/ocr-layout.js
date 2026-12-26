// =============================================================================
//  main/ocr-layout.js — Orden de lectura de «Copiar texto»
// -----------------------------------------------------------------------------
//  Los lectores de texto devuelven renglones sueltos con su caja. Aquí se rehace
//  cómo se lee la pantalla: columnas una detrás de otra, párrafos (con los
//  renglones partidos unidos), tablas (celdas separadas por tabulador) y código
//  (con su sangría). Sirve para cualquier lector que dé cajas.
//
//  items: [{ text, x0, y0, x1, y1 }] en píxeles. padded: el lector da cajas con
//  margen alrededor de la letra (PaddleOCR) en vez de pegadas (Windows).
// =============================================================================

'use strict';

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function rows(items) {
  const sorted = [...items].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
  const out = [];
  for (const it of sorted) {
    const h = it.y1 - it.y0, cy = (it.y0 + it.y1) / 2;
    const r = out.find(r => Math.abs((r.y0 + r.y1) / 2 - cy) < 0.5 * Math.min(h, r.y1 - r.y0));
    if (r) { r.items.push(it); r.y0 = Math.min(r.y0, it.y0); r.y1 = Math.max(r.y1, it.y1); }
    else out.push({ y0: it.y0, y1: it.y1, items: [it] });
  }
  for (const r of out) r.items.sort((a, b) => a.x0 - b.x0);
  return out.sort((a, b) => a.y0 - b.y0);
}

/** Corta en columnas cuando un pasillo vertical sin texto cruza todo el alto (y los dos lados son renglones largos). */
function columns(items, H) {
  if (items.length < 2) return [items];
  const xs = [...items].sort((a, b) => a.x0 - b.x0);
  let best = null, right = xs[0].x1;
  for (const it of xs.slice(1)) {
    const gap = it.x0 - right;
    if (gap > 2.2 * H && (!best || gap > best.gap)) best = { gap, a: right, b: it.x0 };
    right = Math.max(right, it.x1);
  }
  if (!best) return [items];
  const cut = (best.a + best.b) / 2;
  const L = items.filter(i => i.x1 <= cut), R = items.filter(i => i.x0 >= cut);
  if (rows(L).length < 2 || rows(R).length < 2) return [items];
  // Una tabla tiene celdas cortas y sus filas van a la misma altura a los dos lados: no se corta.
  // Dos ventanas o columnas de texto: renglones largos, o filas que no coinciden.
  const long = median(L.map(i => i.x1 - i.x0)) >= 12 * H && median(R.map(i => i.x1 - i.x0)) >= 12 * H;
  const rl = rows(L), rr = rows(R);
  const matched = rl.filter(a => rr.some(b => Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) < 0.35 * H)).length;
  const sameRows = matched / Math.min(rl.length, rr.length) >= 0.6;
  if (!long && sameRows) return [items];
  return [...columns(L, H), ...columns(R, H)];
}

function aligned(a, b, H) {
  const sa = a.items.map(i => i.x0), sb = b.items.map(i => i.x0);
  return sa.length >= 2 && sb.length >= 2 && sa.filter(x => sb.some(y => Math.abs(x - y) < H)).length >= 2;
}

/** Bloques en orden de lectura: { kind: 'para' | 'table' | 'code', text, items }. */
function blocks(items, { padded = false } = {}) {
  const list = (items || []).filter(i => i && String(i.text || '').trim());
  if (!list.length) return [];
  const H = median(list.map(i => i.y1 - i.y0)) || 1;
  const gapLimit = (padded ? 0.3 : 0.75) * H;
  const out = [];
  for (const col of columns(list, H)) {
    const rs = rows(col);
    const cw = median(col.map(i => (i.x1 - i.x0) / Math.max(1, i.text.length))) || 1;
    // grupos separados por un hueco grande; las filas de una tabla se vuelven a juntar
    const groups = [];
    for (const r of rs) {
      const g = groups[groups.length - 1];
      if (g && (r.y0 - g[g.length - 1].y1 <= gapLimit || aligned(g[g.length - 1], r, H))) g.push(r);
      else groups.push([r]);
    }
    for (const g of groups) {
      const left = Math.min(...g.flatMap(r => r.items.map(i => i.x0)));
      let pairs = 0;
      for (let k = 1; k < g.length; k++) if (aligned(g[k - 1], g[k], H)) pairs++;
      const table = g.length >= 2 && pairs >= Math.max(1, g.length - 2);
      const indents = g.map(r => Math.round((r.items[0].x0 - left) / cw));
      const code = !table && g.length >= 3 && indents.some(i => i >= 2);
      const lines = g.map((r, k) => {
        if (table) return r.items.map(i => i.text).join('\t');
        let line = '', last = null;
        for (const it of r.items) {
          if (last !== null) line += code ? ' '.repeat(Math.max(1, Math.round((it.x0 - last) / cw))) : ' ';
          line += it.text; last = it.x1;
        }
        return code ? ' '.repeat(indents[k]) + line : line;
      });
      let text;
      if (code || table) text = lines.join('\n');
      else {
        text = '';
        for (const ln of lines) {
          // una palabra partida con guion al final del renglón se vuelve a unir
          if (/\p{L}-$/u.test(text)) text = text.slice(0, -1) + ln;
          else text = text ? `${text} ${ln}` : ln;
        }
      }
      out.push({ kind: code ? 'code' : table ? 'table' : 'para', text, items: g.flatMap(r => r.items) });
    }
  }
  return out;
}

/** Todo el texto, con una línea en blanco entre bloques. */
function rebuild(items, options) {
  return blocks(items, options).map(b => b.text).join('\n\n');
}

module.exports = { blocks, rebuild, rows };
