// =============================================================================
//  renderer/modules/michi-texto.js — Las respuestas de la IA, en el lienzo
// -----------------------------------------------------------------------------
//  Reparte una respuesta (Markdown) en renglones, código y tablas para dibujarla,
//  con las mismas reglas que chat-markdown.js. Cada letra lleva su número de
//  orden: con él la respuesta se escribe poco a poco y se puede seleccionar.
// =============================================================================

import { INLINE, FENCE, HEADING, LIST_ITEM, QUOTE, tableCells, tableHeaders } from './chat-markdown.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
export const LINE = 22, CODE = 18;
const SIZE = 13.5, GAP = 8;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;

/** «**hola** `x`» → [{ s: 'hola', f: 'b' }, { s: ' ', f: '' }, { s: 'x', f: 'c' }] */
export function inline(text) {
  const out = [];
  let last = 0;
  for (const match of String(text).matchAll(INLINE)) {
    if (match.index > last) out.push({ s: text.slice(last, match.index), f: '' });
    const [all, code, bold, boldAlt, italic] = match;
    out.push({ s: code || bold || boldAlt || italic, f: code ? 'c' : italic ? 'i' : 'b' });
    last = match.index + all.length;
  }
  if (last < text.length) out.push({ s: text.slice(last), f: '' });
  return out;
}

const fontOf = (f, size, heavy) => (f === 'c' ? `500 ${size - 1.5}px ${M.H.MONO}` : `${f === 'i' ? 'italic ' : ''}${f === 'b' || heavy ? 650 : 450} ${size}px ${M.H.FONT}`);

/** Reparte trozos con estilo en renglones de `w` px: [[{ s, f, x, w, font }]] */
export function flow(ctx, parts, w, size = SIZE, heavy = false) {
  const lines = [[]];
  let x = 0;
  const measure = (s, font) => { ctx.font = font; return ctx.measureText(s).width; };
  // la pastilla del código sobresale 3 px por cada lado: se le deja su sitio
  const gap = (f) => { const prev = lines.at(-1).at(-1); return prev && prev.f !== f && (f === 'c' || prev.f === 'c') ? 3 : 0; };
  const put = (s, f, font, sw) => {
    const row = lines.at(-1), prev = row.at(-1);
    if (prev && prev.f === f) { prev.s += s; prev.w = measure(prev.s, font); x = prev.x + prev.w; } else { x += gap(f); row.push({ s, f, x, w: sw, font }); x += sw; }
  };
  const next = () => { lines.push([]); x = 0; };
  for (const { s, f } of parts) {
    const font = fontOf(f, size, heavy);
    for (const piece of s.split(/(\n|\s+)/)) {
      if (!piece) continue;
      if (piece === '\n') { next(); continue; }
      let rest = piece, sw = measure(rest, font);
      if (!rest.trim()) { if (x > 0) put(' ', f, font, measure(' ', font)); continue; }
      if (x > 0 && x + gap(f) + sw + (f === 'c' ? 3 : 0) > w) next();
      while (sw > w) { // una palabra más ancha que el renglón (una dirección, una ruta): se parte
        let n = Math.max(1, Math.floor(rest.length * (w / sw)));
        while (n > 1 && measure(rest.slice(0, n), font) > w) n -= 1;
        put(rest.slice(0, n), f, font, measure(rest.slice(0, n), font));
        next();
        rest = rest.slice(n);
        sw = measure(rest, font);
      }
      put(rest, f, font, sw);
    }
  }
  return lines;
}

// Colores del código: comentarios, textos, números y las palabras de los lenguajes de siempre
const WORDS = 'abstract add alter and as async await boolean break by case catch char class const continue create def default delete do double drop elif else enum export extends false final finally float for foreach from func function go group having if implements import in index inner insert int interface into is join lambda let limit long new not null of on or order private protected public raise return select set static string struct super switch table then this throw throws true try type undefined union unique update using values var view void when where while with yield';
const KEYWORDS = new Set(WORDS.split(' '));
const TOKEN = /(\/\/.*$|--\s.*$|(?:^|\s)#\s.*$|\/\*.*?\*\/)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(\d+(?:\.\d+)?)\b|([A-Za-z_$][\w$]*)/g;
const INK = { word: '#FF9AC6', text: '#8FE3B0', num: '#8FB9FF', note: 'rgba(255,255,255,0.42)', '': 'rgba(255,255,255,0.86)' };

export function codeParts(line) {
  const out = [];
  let last = 0;
  const add = (s, c) => { if (s) out.push([s, c]); };
  for (const m of line.matchAll(TOKEN)) {
    const [all, note, text, num, word] = m, kind = note ? 'note' : text ? 'text' : num ? 'num' : KEYWORDS.has(word.toLowerCase()) && (word === word.toLowerCase() || word === word.toUpperCase()) ? 'word' : '';
    if (!kind) continue;
    add(line.slice(last, m.index), '');
    add(all, kind);
    last = m.index + all.length;
  }
  add(line.slice(last), '');
  return out;
}

/** Parte una línea de código larga en trozos de `n` letras (así nunca se corta). */
function codeRows(raw, n) {
  const rows = [];
  for (const line of raw.replace(/\t/g, '  ').split('\n')) {
    let left = n, row = [];
    for (let [s, c] of codeParts(line)) {
      while (s.length > left) { row.push([s.slice(0, left), c]); rows.push(row); s = s.slice(left); row = []; left = n; }
      if (s) { row.push([s, c]); left -= s.length; }
    }
    rows.push(row);
  }
  return rows;
}

/** Una respuesta entera repartida en `w` px: { items, h, n } (n: cuántas letras tiene). */
export function layout(ctx, text, w) {
  const items = [], lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  let y = 0, n = 0, i = 0;
  const gap = (px = GAP) => { if (items.length) y += px; };
  const row = (runs, x, h, extra) => {
    const item = { k: 'line', x, y, h, runs, off: n, ...extra };
    for (const run of runs) { run.off = n; n += run.s.length; }
    item.n = n - item.off;
    n += 1; // el cambio de renglón
    items.push(item);
    y += h;
  };
  const block = (parts, x, room, { size, heavy, h = LINE, color, mark, bar } = {}) => flow(ctx, parts, room, size, heavy).forEach((runs, j) => row(runs, x, h, { color, bar, mark: j ? null : mark }));
  while (i < lines.length) {
    const line = lines[i++];
    if (!line.trim()) continue;
    const fence = FENCE.exec(line);
    if (fence) {
      const end = new RegExp(`^\\s*${fence[1][0]}{${fence[1].length},}\\s*$`), start = i;
      while (i < lines.length && !end.test(lines[i])) i += 1;
      const raw = lines.slice(start, i).join('\n');
      i += 1;
      ctx.font = `500 12px ${M.H.MONO}`;
      const rows = codeRows(raw, Math.max(12, Math.floor((w - 28) / ctx.measureText('0').width)));
      const item = { k: 'code', x: 0, y, h: rows.length * CODE + 44, w, lang: fence[2] ? fence[2].toUpperCase() : 'Código', raw, rows: [], off: n };
      for (const parts of rows) { item.rows.push({ parts, off: n, s: parts.map(([s]) => s).join('') }); n += item.rows.at(-1).s.length + 1; }
      item.n = n - 1 - item.off;
      items.push(item);
      y += item.h;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) { gap(10); block(inline(heading[2].replace(/\s+#+$/, '')), 0, w, { size: heading[1].length < 3 ? 15 : 14, heavy: true, h: 24, color: '#fff' }); continue; }
    let item = LIST_ITEM.exec(line);
    if (item) {
      const ordered = item[1] !== undefined;
      gap(4);
      let at = ordered ? Number(item[1]) : 0;
      while (item && (item[1] !== undefined) === ordered) {
        const mark = ordered ? `${at}.` : '•';
        block(inline(item[2]), ordered ? 22 : 16, w - 22, { mark });
        at += 1;
        item = LIST_ITEM.exec(lines[i] || '');
        if (item && (item[1] !== undefined) === ordered) i += 1; else break;
      }
      y += 2;
      continue;
    }
    let quote = QUOTE.exec(line);
    if (quote) {
      const rows = [quote[1]];
      while ((quote = QUOTE.exec(lines[i] || ''))) { rows.push(quote[1]); i += 1; }
      gap();
      block(inline(rows.join('\n')), 14, w - 14, { bar: true, color: 'rgba(255,255,255,0.66)' });
      continue;
    }
    const head = tableHeaders(line, lines[i]);
    if (head) {
      const rows = [head];
      i += 1;
      while (lines[i]?.includes('|') && ![FENCE, HEADING, LIST_ITEM, QUOTE].some((p) => p.test(lines[i]))) rows.push(tableCells(lines[i++]));
      gap();
      table(rows, head.length);
      continue;
    }
    const rows = [line];
    while (lines[i]?.trim() && ![FENCE, HEADING, LIST_ITEM, QUOTE].some((p) => p.test(lines[i])) && !tableHeaders(lines[i], lines[i + 1])) rows.push(lines[i++]);
    if (items.length && items.at(-1).k !== 'code') y += GAP;
    block(inline(rows.join('\n')), 0, w);
  }

  function table(rows, cols) {
    // cada columna mide lo que su texto pide y, si no caben, se reparten el ancho
    const want = Array.from({ length: cols }, (_, c) => Math.max(...rows.map((r, j) => flow(ctx, inline(r[c] || ''), 1e6, 12.5, j === 0).at(0).reduce((s, run) => Math.max(s, run.x + run.w), 0))) + 21);
    const sum = want.reduce((a, b) => a + b, 0), cells = sum <= w ? want : want.map((q) => Math.max(48, (q / sum) * w)), k = Math.min(1, w / cells.reduce((a, b) => a + b, 0));
    rows.forEach((r, j) => {
      let x = 0, tall = 1;
      const top = y, made = cells.map((cw, c) => {
        const out = flow(ctx, inline(r[c] || ''), cw * k - 20, 12.5, j === 0).map((runs) => runs.map((run) => ({ ...run, x: run.x + x + 10 })));
        x += cw * k;
        tall = Math.max(tall, out.length);
        return out;
      });
      for (let q = 0; q < tall; q += 1) row(made.flatMap((cell) => cell[q] || []), 0, 19, { table: q === 0 ? { w: x, h: tall * 19 + 10, head: j === 0, top } : null, dy: 5, color: j ? undefined : '#fff' });
      y += 10;
    });
  }
  return { items, h: y, n: Math.max(0, n - 1) };
}

/** Hasta dónde llega lo escrito cuando ya salieron `shown` letras. */
export function heightAt(doc, shown) {
  if (shown >= doc.n) return doc.h;
  let h = LINE;
  for (const item of doc.items) if (item.off < shown) h = item.y + item.h;
  return h;
}

/**
 * Dibuja una respuesta con su esquina en (x, y).
 * @param o { shown (letras que ya salieron), fresh (color con que nace cada letra), top, bottom (lo que se ve), sel [a, b], copy (dibuja el «Copiar» de cada bloque de código) }
 */
export function drawText(ctx, doc, x, y, o = {}) {
  const { rrect, text, SURF, MONO } = M.H, shown = o.shown ?? Infinity, tint = o.fresh && shown < doc.n + 18 ? o.fresh : null, sel = o.sel;
  const mark = (off, len, at, width, cy) => { // lo que seleccionaste
    if (!sel || sel[1] <= off || sel[0] >= off + len) return;
    const a = width(clamp(sel[0] - off, 0, len)), b = width(clamp(sel[1] - off, 0, len));
    ctx.fillStyle = 'rgba(255,154,60,0.34)'; rrect(ctx, at + a - 0.5, cy - 9.5, Math.max(2, b - a + 1), 19, 4); ctx.fill();
  };
  const write = (s, off, at, cy, color, spread) => {
    const n = clamp(shown - off, 0, s.length);
    if (n <= 0) return;
    if (!tint || shown - off - s.length > 18) { ctx.fillStyle = color; ctx.fillText(n >= s.length ? s : s.slice(0, Math.floor(n)), at, cy); return; }
    // cada letra nace del color de la IA y se asienta en blanco
    for (let j = 0; j < n; j += 1) {
      const g = clamp((shown - off - j) / 18, 0, 1);
      ctx.fillStyle = g >= 1 ? color : `rgba(${tint.map((c) => Math.round(lerp(c, 255, g))).join(',')},${lerp(0.4, 0.9, g)})`;
      ctx.fillText(s[j], at + ctx.measureText(s.slice(0, j)).width, cy + (1 - g) * spread);
    }
  };
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  for (const item of o.items || doc.items) {
    if (item.off >= shown && item.off > 0) break;
    const iy = y + item.y;
    if (iy > o.bottom + 40) break;
    if (iy + item.h < o.top - 40) continue;
    if (item.k === 'code') {
      const seen = item.rows.filter((r) => r.off < shown).length, h = seen * CODE + 34, by = iy + 5;
      ctx.save(); rrect(ctx, x, by, item.w, h, 14); ctx.fillStyle = SURF; ctx.fill(); ctx.clip();
      text(ctx, item.lang, x + 14, by + 15, 11, 600, M.C.text3, 'left');
      if (shown >= item.off + item.n) o.copy?.(item, x, by);
      ctx.font = `500 12px ${MONO}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      item.rows.slice(0, seen).forEach((r, j) => {
        const cy = by + 36 + j * CODE;
        if (cy < o.top - 20 || cy > o.bottom + 20) return;
        mark(r.off, r.s.length, x + 14, (q) => ctx.measureText(r.s.slice(0, q)).width, cy);
        let cx = x + 14, off = r.off;
        for (const [s, c] of r.parts) { write(s, off, cx, cy, INK[c], 2); cx += ctx.measureText(s).width; off += s.length; }
      });
      ctx.restore();
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      continue;
    }
    if (item.table) { const T = item.table; if (T.head) { ctx.fillStyle = 'rgba(255,255,255,0.07)'; rrect(ctx, x, iy, T.w, T.h, 9); ctx.fill(); } else { ctx.fillStyle = 'rgba(255,255,255,0.09)'; ctx.fillRect(x + 6, iy, T.w - 12, 1); } }
    if (item.bar) { ctx.fillStyle = 'rgba(255,255,255,0.22)'; rrect(ctx, x + 1, iy + 2, 3, item.h - 4, 1.5); ctx.fill(); }
    const cy = iy + (item.dy || 0) + (item.dy ? 9.5 : item.h / 2);
    if (item.mark && shown > item.off) { ctx.font = `450 ${SIZE}px ${M.H.FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillText(item.mark, x + (item.mark === '•' ? 4 : 0), cy); }
    for (const run of item.runs) {
      const rx = x + item.x + run.x;
      ctx.font = run.font;
      if (run.f === 'c' && run.off < shown) { ctx.fillStyle = 'rgba(255,255,255,0.1)'; rrect(ctx, rx - 3, cy - 9, run.w + 6, 18, 5); ctx.fill(); }
      mark(run.off, run.s.length, rx, (q) => ctx.measureText(run.s.slice(0, q)).width, cy);
      write(run.s, run.off, rx, cy + (run.f === 'c' ? 0.5 : 0), item.color || 'rgba(255,255,255,0.9)', 3);
    }
  }
}

/** Qué letra hay en un punto (en coordenadas de la respuesta). */
export function charAt(ctx, doc, px, py) {
  let best = 0;
  const inRun = (s, font, x0) => { ctx.font = font; let j = 0; while (j < s.length && x0 + ctx.measureText(s.slice(0, j + 1)).width - 3 < px) j += 1; return j; };
  for (const item of doc.items) {
    if (py < item.y) return best;
    if (item.k === 'code') {
      if (py >= item.y + item.h) { best = item.off + item.n; continue; }
      const r = item.rows[clamp(Math.floor((py - item.y - 32) / CODE), 0, item.rows.length - 1)];
      return r.off + inRun(r.s, `500 12px ${M.H.MONO}`, 14);
    }
    if (py >= item.y + item.h) { best = item.off + item.n; continue; }
    const run = [...item.runs].reverse().find((r) => px >= item.x + r.x) || item.runs[0];
    return run ? run.off + inRun(run.s, run.font, item.x + run.x) : item.off;
  }
  return best;
}

/** El texto entre dos letras, como se lee (sin los signos de Markdown). */
export function textBetween(doc, a, b) {
  const out = [];
  for (const item of doc.items) {
    if (item.table !== undefined) { if (b > item.off && a <= item.off + item.n) out.push(item.runs.map((r) => r.s).join('\t')); continue; } // de una tabla, la fila entera
    const rows = item.k === 'code' ? item.rows : [{ s: item.runs.map((r) => r.s).join(''), off: item.off }];
    for (const r of rows) {
      const from = clamp(a - r.off, 0, r.s.length), to = clamp(b - r.off, 0, r.s.length);
      if (b > r.off && a <= r.off + r.s.length) out.push(r.s.slice(from, to));
    }
  }
  return out.join('\n');
}
