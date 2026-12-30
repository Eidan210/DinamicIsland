// =============================================================================
//  modules/campo-dibujado.js — El cursor y la selección de los campos dibujados
//
//  En la isla dibujada el campo de verdad está encima, transparente: recibe las
//  teclas y guarda el texto, y el lienzo pinta lo que se lee. Como cada uno reparte
//  las líneas a su manera, aquí se lleva la cuenta de dónde cae cada letra del
//  dibujo, y con ella:
//   · el cursor se pinta donde está de verdad y se ve lo que seleccionas;
//   · un clic, un doble clic o arrastrar eligen las letras que ves;
//   · una nota larga se desplaza con la rueda y sigue al cursor;
//   · las flechas, Inicio y Fin van por las líneas que ves.
// =============================================================================

const views = new WeakMap(); // campo → su reparto y su desplazamiento
const ROW = 26;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

function viewOf(el) {
  let view = views.get(el);
  if (!view) {
    view = { rows: [], sx: 0, y: 0, target: 0, max: 0, seen: '', movedAt: -9, goal: null, lastT: 0 };
    views.set(el, view);
    bind(el, view);
  }
  return view;
}

/** Parte un texto en líneas de `room` px y dice qué letras lleva cada una. */
export function wrapRanges(measure, text, room) {
  const out = [];
  let start = 0;
  while (start < text.length) {
    if (measure(text.slice(start)) <= room) { out.push([start, text.length]); return out; }
    let lo = start + 1, hi = text.length;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (measure(text.slice(start, m)) <= room) lo = m; else hi = m - 1; }
    // el espacio que no cabe se queda en esta línea, sin verse
    const space = text[lo] === ' ' ? lo : text.lastIndexOf(' ', lo - 1);
    const end = space > start ? space + 1 : lo;
    out.push([start, end]);
    start = end;
  }
  if (!out.length) out.push([0, 0]);
  return out;
}

/** Una nota en filas: el título (la primera línea con texto) y el resto con sus casillas y puntos. */
export function noteRows(value, { title, body, room }) {
  const lines = value.split('\n');
  const first = lines.findIndex((line) => line.trim());
  const rows = [];
  if (first < 0) return rows;
  let at = 0;
  lines.forEach((raw, i) => {
    const from = at;
    at += raw.length + 1;
    if (i < first) return;
    if (i === first) {
      const skip = raw.match(/^[#\-*\s]*/)[0].length;
      rows.push({ kind: 'title', from: 0, s: from + skip, e: from + raw.length, text: raw.slice(skip), indent: 0, mark: '', last: true, measure: title });
      return;
    }
    const task = raw.match(/^\s*[-*]\s*\[( |x|X)\]\s*/);
    const bullet = !task && raw.match(/^\s*[-*•]\s+/);
    const skip = (task || bullet || [''])[0].length;
    const text = raw.slice(skip);
    const indent = skip ? 26 : 0;
    const parts = text ? wrapRanges(body, text, room - indent) : [[0, 0]];
    parts.forEach(([a, b], n) => rows.push({
      kind: 'body', from: n ? from + skip + a : from, s: from + skip + a, e: from + skip + b, text: text.slice(a, b), indent, last: n === parts.length - 1, measure: body,
      mark: n ? '' : task ? (task[1].trim() ? 'done' : 'todo') : bullet ? 'dot' : '',
    }));
  });
  return rows;
}

/** En qué fila cae una posición del texto (al partirse una línea, el cursor va al principio de la siguiente). */
export function rowAt(rows, index) {
  let found = 0;
  for (let i = 0; i < rows.length; i++) if (rows[i].from <= index) found = i;
  return found;
}

const xIn = (row, index) => row.indent + row.measure(row.text.slice(0, clamp(index - row.s, 0, row.text.length)));

/** La posición del texto más cercana a `x` dentro de una fila (nunca en mitad de un emoji). */
export function indexIn(row, x) {
  const n = row.text.length;
  let lo = 0, hi = n;
  while (lo < hi) { const m = (lo + hi) >> 1; if (row.indent + row.measure(row.text.slice(0, m + 1)) < x) lo = m + 1; else hi = m; }
  if (lo < n) {
    const a = xIn(row, row.s + lo), b = xIn(row, row.s + lo + 1);
    if (x - a > b - x) lo += 1;
  }
  const code = row.text.charCodeAt(lo);
  if (lo > 0 && code >= 0xdc00 && code <= 0xdfff) lo += 1;
  // el final de una línea partida es también el principio de la siguiente: aquí se queda en la que tocaste
  if (!row.last && lo >= n) lo = Math.max(0, n - 1);
  return row.s + Math.min(lo, n);
}

/** La palabra (o el hueco) alrededor de una posición. */
export function wordAt(value, index) {
  const word = (c) => /[\p{L}\p{N}_]/u.test(c || '');
  const at = word(value[index]) ? index : word(value[index - 1]) ? index - 1 : index;
  if (!word(value[at])) return [Math.min(index, value.length), Math.min(index + 1, value.length)];
  let a = at, b = at + 1;
  while (a > 0 && word(value[a - 1])) a -= 1;
  while (b < value.length && word(value[b])) b += 1;
  return [a, b];
}

const caretIndex = (el) => (el.selectionDirection === 'backward' ? el.selectionStart : el.selectionEnd) ?? el.value.length;

/** ¿Cambió algo desde el último cuadro? Entonces el cursor se queda encendido un momento, sin parpadear. */
function track(view, el, t) {
  const now = `${el.value.length}|${el.selectionStart}|${el.selectionEnd}|${el.selectionDirection}`;
  const moved = now !== view.seen;
  if (moved) { view.seen = now; view.movedAt = t; }
  const dt = clamp(t - view.lastT, 0, 0.05);
  view.lastT = t;
  return { moved, dt, blink: t - view.movedAt < 0.5 || Math.floor((t - view.movedAt) * 1.9) % 2 === 0 };
}

/**
 * Un campo de una línea. Si no cabe, se corre para que el cursor se vea.
 * @param o { x, w, cy, size, font, color (cursor), select, fill, focused, still }
 */
export function drawLineField(ctx, el, t, o) {
  const view = viewOf(el);
  const { moved, blink } = track(view, el, t);
  const font = `450 ${o.size}px ${o.font}`;
  ctx.save();
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const value = el.value.replace(/[\n\t]/g, ' ');
  const measure = (s) => { ctx.font = font; return ctx.measureText(s).width; };
  const row = { kind: 'line', from: 0, s: 0, e: value.length, text: value, indent: 0, last: true, measure };
  const total = measure(value);
  const caret = measure(value.slice(0, caretIndex(el)));
  if (!o.focused) view.sx = 0;
  else if (moved || view.sx > total) {
    if (caret - view.sx > o.w - 2) view.sx = caret - o.w + 2;
    if (caret - view.sx < 0) view.sx = caret - Math.min(24, caret);
  }
  view.sx = clamp(view.sx, 0, Math.max(0, total - o.w + 2));
  Object.assign(view, { rows: [row], kind: 'line', x: o.x, w: o.w, top: o.cy, max: 0 });
  ctx.beginPath();
  ctx.rect(o.x - 1.5, o.cy - 14, o.w + 4, 28);
  ctx.clip();
  if (o.focused && el.selectionStart !== el.selectionEnd) {
    const a = measure(value.slice(0, el.selectionStart)) - view.sx, b = measure(value.slice(0, el.selectionEnd)) - view.sx;
    ctx.fillStyle = o.select;
    ctx.beginPath();
    ctx.roundRect(o.x + a - 0.5, o.cy - 10, b - a + 1, 20, 4);
    ctx.fill();
  }
  // las orillas se desvanecen cuando hay más texto a ese lado
  const before = view.sx > 1, after = total - view.sx > o.w + 1;
  if (before || after) {
    const g = ctx.createLinearGradient(o.x, 0, o.x + o.w, 0), k = 14 / o.w;
    g.addColorStop(0, before ? 'rgba(255,255,255,0)' : '#fff'); g.addColorStop(k, '#fff');
    g.addColorStop(1 - k, '#fff'); g.addColorStop(1, after ? 'rgba(255,255,255,0)' : '#fff');
    ctx.fillStyle = g;
  } else ctx.fillStyle = o.fill || '#fff';
  ctx.fillText(value, o.x - view.sx, o.cy);
  if (o.focused && el.selectionStart === el.selectionEnd && (o.still || blink)) {
    ctx.fillStyle = o.color;
    ctx.fillRect(o.x + caret - view.sx - (value ? 0.3 : 2), o.cy - 9, 1.6, 18);
  }
  ctx.restore();
}

/**
 * La nota: el título arriba (solo se pinta aquí mientras lo editas) y debajo las filas, que se desplazan.
 * @param o { x, w, titleY, top, h, font, color, select, focused, still }
 */
export function drawNoteField(ctx, el, t, o) {
  const view = viewOf(el);
  const { moved, dt, blink } = track(view, el, t);
  const measurer = (font) => (s) => { ctx.font = font; return ctx.measureText(s).width; };
  const key = `${o.w}|${el.value}`;
  const bodyFont = `450 13.5px ${o.font}`, titleFont = `700 18px ${o.font}`;
  ctx.save();
  if (view.key !== key) { view.key = key; view.rows = noteRows(el.value, { title: measurer(titleFont), body: measurer(bodyFont), room: o.w }); }
  const rows = view.rows;
  const body = rows.filter((row) => row.kind === 'body');
  const at = rowAt(rows, caretIndex(el)), caretRow = rows[at];
  const n = caretRow?.kind === 'body' ? body.indexOf(caretRow) : -1;
  view.max = Math.max(0, body.length * ROW - o.h);
  if (moved && o.focused) { // al escribir o mover el cursor, la nota lo sigue
    if (n < 0) view.target = 0;
    else if (n * ROW < view.target) view.target = n * ROW;
    else if ((n + 1) * ROW > view.target + o.h) view.target = (n + 1) * ROW - o.h;
  }
  view.target = clamp(view.target, 0, view.max);
  view.y = o.still || view.y > view.max || Math.abs(view.target - view.y) < 0.3 ? view.target : view.y + (view.target - view.y) * Math.min(1, dt * 16);
  Object.assign(view, { kind: 'note', x: o.x, w: o.w, titleY: o.titleY, top: o.top, h: o.h, row: ROW });
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const a = el.selectionStart, b = el.selectionEnd, selecting = o.focused && a !== b;
  const mark = (row, x, cy, tall) => {
    if (!selecting || b < row.from || a > row.e || (row === rows[0] ? b <= row.s : false)) return;
    const from = xIn(row, a), to = xIn(row, b) + (b > row.e && row.last ? 6 : 0);
    if (to - from < 0.5) return;
    ctx.fillStyle = o.select;
    ctx.beginPath();
    ctx.roundRect(x + from - 0.5, cy - tall / 2, to - from + 1, tall, 4);
    ctx.fill();
  };
  const caretAt = (row, x, cy, tall) => {
    if (!o.focused || a !== b || row !== caretRow || !(o.still || blink)) return;
    ctx.fillStyle = o.color;
    ctx.fillRect(x + xIn(row, a) + 0.5, cy - tall / 2, 1.8, tall);
  };
  const title = rows[0];
  if (title && noteTitleLive(el)) {
    ctx.save();
    ctx.beginPath(); ctx.rect(o.x - 2, o.titleY - 16, o.w + 6, 32); ctx.clip();
    const cx = title === caretRow ? xIn(title, caretIndex(el)) : 0, total = title.measure(title.text);
    view.tx = clamp(clamp(view.tx || 0, cx - o.w + 4, cx), 0, Math.max(0, total - o.w + 4));
    mark(title, o.x - view.tx, o.titleY, 24);
    ctx.font = titleFont; ctx.fillStyle = '#fff';
    ctx.fillText(title.text, o.x - view.tx, o.titleY);
    caretAt(title, o.x - view.tx, o.titleY, 22);
    ctx.restore();
  } else view.tx = 0;
  ctx.beginPath();
  ctx.rect(o.x - 6, o.top - 2, o.w + 26, o.h + 6);
  ctx.clip();
  body.forEach((row, i) => {
    const y = o.top + ROW / 2 + i * ROW - view.y;
    if (y < o.top - ROW || y > o.top + o.h + ROW) return;
    if (row.mark === 'done') {
      ctx.fillStyle = '#FFC94D'; ctx.beginPath(); ctx.arc(o.x + 9, y, 8, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 1.8; ctx.strokeStyle = '#000'; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(o.x + 5.5, y); ctx.lineTo(o.x + 8, y + 2.5); ctx.lineTo(o.x + 12.5, y - 2.5); ctx.stroke();
    } else if (row.mark === 'todo') {
      ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.beginPath(); ctx.arc(o.x + 9, y, 7.5, 0, Math.PI * 2); ctx.stroke();
    } else if (row.mark === 'dot') {
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.arc(o.x + 9, y, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    mark(row, o.x, y, 22);
    ctx.font = bodyFont;
    ctx.fillStyle = row.mark === 'done' ? 'rgba(255,255,255,0.6)' : '#fff';
    ctx.fillText(row.text, o.x + row.indent, y + 0.5);
    caretAt(row, o.x, y, 18);
  });
  if (!rows.length) {
    ctx.font = bodyFont;
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.fillText('Escribe aquí: la primera línea es el título', o.x, o.top + ROW / 2);
    if (o.focused && (o.still || blink)) { ctx.fillStyle = o.color; ctx.fillRect(o.x - 1, o.top + ROW / 2 - 9, 1.8, 18); }
  }
  if (view.max > 0) {
    // hay más: la orilla se oscurece y una barra fina dice por dónde vas
    const edge = (y0, y1, k) => {
      if (k <= 0) return;
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, `rgba(20,20,22,${0.96 * k})`); g.addColorStop(1, 'rgba(20,20,22,0)');
      ctx.fillStyle = g; ctx.fillRect(o.x - 4, Math.min(y0, y1), o.w + 8, Math.abs(y1 - y0));
    };
    edge(o.top - 2, o.top + 16, Math.min(1, view.y / 12));
    edge(o.top + o.h + 4, o.top + o.h - 16, Math.min(1, (view.max - view.y) / 12));
    const tall = Math.max(22, o.h * o.h / (o.h + view.max));
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.roundRect(o.x + o.w + 11, o.top + (o.h - tall) * (view.y / view.max), 3, tall, 1.5);
    ctx.fill();
  }
  ctx.restore();
}

/** Cuántos renglones pide un campo que crece al escribir. */
export function areaRows(ctx, el, w, font) {
  const measure = (s) => { ctx.font = `450 13.5px ${font}`; return ctx.measureText(s).width; };
  return el.value.split('\n').reduce((n, line) => n + wrapRanges(measure, line, w).length, 0);
}

/**
 * Un campo de varios renglones que crece al escribir (la conversación de la IA). Si no caben, sigue al cursor.
 * @param o { x, w, top, h, row (alto del renglón), font, color, select, focused, still }
 */
export function drawAreaField(ctx, el, t, o) {
  const view = viewOf(el);
  const { moved, dt, blink } = track(view, el, t);
  const font = `450 13.5px ${o.font}`, measure = (s) => { ctx.font = font; return ctx.measureText(s).width; };
  const key = `${o.w}|area|${el.value}`;
  ctx.save();
  if (view.key !== key) {
    view.key = key;
    let at = 0;
    view.rows = el.value.split('\n').flatMap((line) => {
      const from = at, parts = wrapRanges(measure, line, o.w);
      at += line.length + 1;
      return parts.map(([a, b], n) => ({ kind: 'body', from: from + a, s: from + a, e: from + b, text: line.slice(a, b), indent: 0, last: n === parts.length - 1, measure }));
    });
  }
  const rows = view.rows, n = rowAt(rows, caretIndex(el)), a = el.selectionStart, b = el.selectionEnd;
  view.max = Math.max(0, rows.length * o.row - o.h);
  if (moved && o.focused) {
    if (n * o.row < view.target) view.target = n * o.row;
    else if ((n + 1) * o.row > view.target + o.h) view.target = (n + 1) * o.row - o.h;
  }
  view.target = clamp(view.target, 0, view.max);
  view.y = o.still || view.y > view.max || Math.abs(view.target - view.y) < 0.3 ? view.target : view.y + (view.target - view.y) * Math.min(1, dt * 16);
  Object.assign(view, { kind: 'note', x: o.x, w: o.w, titleY: o.top, top: o.top, h: o.h, row: o.row });
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.beginPath(); ctx.rect(o.x - 3, o.top - 1, o.w + 8, o.h + 2); ctx.clip();
  rows.forEach((row, i) => {
    const y = o.top + o.row / 2 + i * o.row - view.y;
    if (y < o.top - o.row || y > o.top + o.h + o.row) return;
    if (o.focused && a !== b && b >= row.s && a <= row.e) {
      const from = xIn(row, a), to = xIn(row, b) + (b > row.e && row.last ? 5 : 0);
      if (to - from > 0.5) { ctx.fillStyle = o.select; ctx.beginPath(); ctx.roundRect(o.x + from - 0.5, y - o.row / 2, to - from + 1, o.row, 4); ctx.fill(); }
    }
    ctx.font = font; ctx.fillStyle = '#fff';
    ctx.fillText(row.text, o.x, y + 0.5);
    if (o.focused && a === b && i === n && (o.still || blink)) { ctx.fillStyle = o.color; ctx.fillRect(o.x + xIn(row, a) - (el.value ? 0.3 : 2), y - 9, 1.6, 18); }
  });
  ctx.restore();
}

/** ¿El cursor o la selección tocan el título? Entonces se pinta entero aquí, con su cursor. */
export function noteTitleLive(el) {
  const title = views.get(el)?.rows[0];
  return Boolean(title?.kind === 'title' && el.ownerDocument.activeElement === el && el.selectionStart <= title.e && el.value.trim());
}

/** La rueda sobre la nota. Devuelve si la usó. */
export function noteWheel(el, dy) {
  const view = el && views.get(el);
  if (!view || view.kind !== 'note' || view.max <= 0) return false;
  view.target = clamp(view.target + dy * 0.6, 0, view.max);
  return true;
}
export function noteScrolling(el) {
  const view = el && views.get(el);
  return Boolean(view?.kind === 'note' && Math.abs(view.target - view.y) > 0.3);
}

// ---------- El ratón y las flechas, sobre lo que se ve ----------

function indexAtPoint(view, px, py) {
  const rows = view.rows;
  if (!rows.length) return 0;
  if (view.kind === 'line') return indexIn(rows[0], px - view.x + view.sx);
  if (py < view.top - 2) return indexIn(rows[0], px - view.x + (view.tx || 0));
  const body = rows.filter((row) => row.kind === 'body');
  if (!body.length) return rows[0].e;
  const i = Math.floor((py - view.top + view.y) / (view.row || ROW));
  if (i >= body.length) return body.at(-1).e;
  return indexIn(body[Math.max(0, i)], px - view.x);
}

function bind(el, view) {
  const drawn = () => el.dataset.michiOverlay === 'on' && view.rows.length > 0;
  el.addEventListener('mousedown', (event) => {
    if (!drawn() || event.button > 0) return;
    event.preventDefault(); // el clic de verdad caería en otra letra: su reparto no es el que se ve
    el.focus({ preventScroll: true });
    const at = indexAtPoint(view, event.clientX, event.clientY);
    view.goal = null;
    let anchor = [at, at];
    const unit = event.detail % 3;
    const pick = (i) => {
      if (unit === 2) return wordAt(el.value, i);
      if (unit === 0) { const s = el.value.lastIndexOf('\n', i - 1) + 1, e = el.value.indexOf('\n', i); return [s, e < 0 ? el.value.length : e]; }
      return [i, i];
    };
    if (event.shiftKey) anchor = el.selectionDirection === 'backward' ? [el.selectionEnd, el.selectionEnd] : [el.selectionStart, el.selectionStart];
    else anchor = pick(at);
    const select = (i) => {
      const [a, b] = pick(i);
      if (a < anchor[0]) el.setSelectionRange(a, anchor[1], 'backward');
      else el.setSelectionRange(anchor[0], Math.max(b, anchor[1]), 'forward');
    };
    select(at);
    const win = el.ownerDocument.defaultView;
    const move = (e) => {
      if (!(e.buttons & 1)) return; // un movimiento sin el botón apretado no arrastra nada
      // arrastrar por debajo o por encima sigue la nota
      if (view.kind === 'note' && view.max > 0) {
        if (e.clientY > view.top + view.h) view.target = clamp(view.target + 10, 0, view.max);
        else if (e.clientY < view.top && view.y > 0) view.target = clamp(view.target - 10, 0, view.max);
      }
      select(indexAtPoint(view, e.clientX, view.kind === 'note' && view.y > 0 ? Math.max(view.top, e.clientY) : e.clientY));
    };
    const up = () => { win.removeEventListener('mousemove', move, true); win.removeEventListener('mouseup', up, true); };
    win.addEventListener('mousemove', move, true);
    win.addEventListener('mouseup', up, true);
  });
  el.addEventListener('keydown', (event) => {
    if (view.kind !== 'note' || !drawn() || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const { rows } = view;
    const here = caretIndex(el), n = rowAt(rows, here), row = rows[n];
    let to;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'PageUp' || event.key === 'PageDown') {
      const step = event.key.startsWith('Page') ? Math.max(1, Math.floor(view.h / (view.row || ROW)) - 1) : 1;
      const next = n + (event.key.endsWith('Up') ? -step : step);
      if (view.goal === null) view.goal = xIn(row, here);
      const goal = view.goal;
      to = next < 0 ? 0 : next >= rows.length ? el.value.length : indexIn(rows[next], goal);
      move(to);
      view.goal = goal;
      return;
    }
    if (event.key === 'Home') to = here > row.s || row.from === row.s ? row.s : row.from;
    else if (event.key === 'End') to = row.last ? row.e : row.e - 1;
    else { view.goal = null; return; }
    move(to);
    view.goal = null;
    function move(index) {
      event.preventDefault();
      if (!event.shiftKey) { el.setSelectionRange(index, index); return; }
      const fixed = el.selectionDirection === 'backward' ? el.selectionEnd : el.selectionStart;
      el.setSelectionRange(Math.min(fixed, index), Math.max(fixed, index), index < fixed ? 'backward' : 'forward');
    }
  });
}
