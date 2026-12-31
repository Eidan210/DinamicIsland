// =============================================================================
//  renderer/modules/tarjeta-piezas.js — Las piezas de la bienvenida y el recorrido
// -----------------------------------------------------------------------------
//  El globo donde habla Michi, las tarjetas de vidrio, las teclas, los iconos y los
//  botones. Cada botón dibujado apunta dónde quedó (`hit`) y michi-tarjeta.js pone
//  encima uno de verdad, transparente, para el ratón, el teclado y el lector.
//  `ui.d` son los datos del cuadro que se está pintando.
// =============================================================================

import { cl, lerp, sm, eo } from './michi-mundo.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const { glowDot, sparkle, up, text, rrect, stroke, kitten, check, moonGlyph, aiLogo } = M?.H || {};

export const FONT = 'Inter, "Segoe UI", sans-serif';
export const W = 680, H = 340; // toda la tarjeta
export const SX = 222, SR = 650, SW = SR - SX; // la columna de la derecha, donde se explica
export const FY = 306; // la línea de los botones y las estrellas
export const CAT_X = 114, CAT_H = 122; // Michi
export const T1 = '#fff', T2 = 'rgba(255,255,255,0.74)', T3 = 'rgba(255,255,255,0.56)', GREEN = '#30D158', AMBER = '#FFC27A';
const RAINBOW = ['#FF9A3C', '#FF5E8A', '#B36BFF', '#5B8CFF', '#36D1E6'];
const INK = [20, 18, 38];

export const ui = { d: null, hits: [], foot: null, talk: { lines: null, at: 0, p: 0 } };

export const percent = (k) => `${Math.floor(cl(k) * 100)} %`;
export const width = (c, s, z, w) => { c.font = `${w} ${z}px ${FONT}`; return c.measureText(s).width; };
/** El tamaño con el que `s` cabe en `max`: un nombre largo no se sale. */
export const fit = (c, s, z, w, max) => Math.min(z, Math.max(10, z * max / Math.max(1, width(c, s, z, w))));
/** Recorta con puntos suspensivos lo que ni achicado cabe. */
export function cut(c, s, z, w, max) {
  if (width(c, s, z, w) <= max) return s;
  let n = s.length;
  while (n > 1 && width(c, `${s.slice(0, n).trimEnd()}…`, z, w) > max) n -= 1;
  return `${s.slice(0, n).trimEnd()}…`;
}
export const label = (c, s, x, y, z, w, color, max = 0, align = 'left') => { const q = max ? fit(c, s, z, w, max) : z; text(c, max ? cut(c, s, q, w, max) : s, x, y, q, w, color, align); };
/** Aparece con un pequeño rebote / aparece suave. Sin animaciones, ya está puesto. */
export const pop = (p, a, dur) => (ui.d.still ? 1 : up(p, a, dur));
export const ease = (p, a, dur) => (ui.d.still ? 1 : eo((p - a) / dur));

export function hit(id, name, x, y, w, h, extra) { ui.hits.push({ id, label: name, x, y, w, h, ...extra }); }
const hot = (id) => ui.d.hover === id;

export const rainbow = (c, x, w) => { const g = c.createLinearGradient(x, 0, x + w, 0); RAINBOW.forEach((color, i) => g.addColorStop(i / 4, color)); return g; };
const parts = RAINBOW.map((s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)));
export const rainbowAt = (k) => { const j = cl(k) * 4, i = Math.min(3, Math.floor(j)); return `rgb(${parts[i].map((v, n) => Math.round(lerp(v, parts[i + 1][n], j - i))).join(',')})`; };

// --- El vidrio y el globo ---
export function glass(c, x, y, w, h, r, a = 1) {
  c.save();
  c.globalAlpha *= a;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.28)'; c.shadowBlur = 18; c.shadowOffsetY = 6;
  c.fillStyle = 'rgba(14,12,34,0.74)';
  rrect(c, x, y, w, h, r); c.fill();
  c.restore();
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(255,255,255,0.13)'); g.addColorStop(0.5, 'rgba(255,255,255,0.03)'); g.addColorStop(1, 'rgba(255,255,255,0.05)');
  c.fillStyle = g;
  rrect(c, x, y, w, h, r); c.fill();
  const edge = c.createLinearGradient(0, y, 0, y + h);
  edge.addColorStop(0, 'rgba(255,255,255,0.34)'); edge.addColorStop(1, 'rgba(255,255,255,0.08)');
  c.strokeStyle = edge;
  c.lineWidth = 1;
  rrect(c, x + 0.5, y + 0.5, w - 1, h - 1, r - 0.5); c.stroke();
  c.restore();
}

const WORD = 0.085; // lo que tarda Michi en decir cada palabra
const words = (s) => String(s || '').split(' ').length;

/** Una frase que aparece palabra por palabra. */
export function speak(c, s, x, y, z, w, color, alpha, p, each = WORD) {
  const gap = width(c, ' ', z, w);
  let cx = x;
  s.split(' ').forEach((word, i) => {
    const k = ui.d.still ? 1 : cl((p - i * each) / 0.3), ww = width(c, word, z, w);
    if (k > 0) {
      c.save();
      c.globalAlpha *= sm(k);
      text(c, word, cx, y + (1 - eo(k)) * 7, z, w, `rgba(${color.join(',')},${alpha})`, 'left');
      c.restore();
    }
    cx += ww + gap;
  });
}

/** Cuánto mueve la boca (0 a 1) mientras dice esas dos frases. */
export function talking([head, line], p) {
  if (ui.d.still) return 0;
  const n = (words(head) + (line ? words(line) : 0)) * WORD + 0.45;
  return p > 0.25 && p < 0.25 + n ? sm((p - 0.25) / 0.1) * sm((0.25 + n - p) / 0.2) : 0;
}

/** El globo: vidrio claro con la punta hacia la boca de Michi. `lines`: [título, frase]. */
export function balloon(c, b, lines, p, { ok = false } = {}) {
  const k = pop(p, 0.06, 0.42);
  if (k <= 0) return;
  const x = b.x + SX, y = b.y + 22, h = lines[1] ? 68 : 48, w = SW, r = 22, ox = b.x + 186, oy = b.y + 134;
  c.save();
  c.translate(ox, oy);
  c.scale(0.6 + 0.4 * k, 0.6 + 0.4 * k);
  c.translate(-ox, -oy);
  c.globalAlpha *= cl(k * 1.4);
  c.shadowColor = 'rgba(0,0,0,0.3)'; c.shadowBlur = 22; c.shadowOffsetY = 8;
  c.fillStyle = '#F8F6FF';
  c.beginPath();
  c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r);
  c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r); c.lineTo(x + 40, y + h);
  c.bezierCurveTo(x + 18, y + h + 1, x - 6, y + h + 12, x - 34, y + h + 30);
  c.bezierCurveTo(x - 16, y + h + 10, x - 2, y + h - 12, x, y + h - 24);
  c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r);
  c.closePath();
  c.fill();
  c.restore();
  let tx = x + 22;
  if (ok) {
    const a = pop(p, 0.12, 0.45);
    c.save();
    c.translate(x + 33, y + h / 2);
    c.scale(a, a);
    check(c, 0, 0, 14, '#22B14C', ui.d.still ? 1 : cl((p - 0.24) / 0.35), 2.8);
    c.restore();
    tx = x + 60;
  }
  const max = x + w - 20 - tx, z1 = fit(c, lines[0], 19, 700, max), z2 = lines[1] ? fit(c, lines[1], 13.5, 500, max) : 0;
  speak(c, cut(c, lines[0], z1, 700, max), tx, y + (lines[1] ? 25 : 24.5), z1, 700, INK, 1, p - 0.22);
  if (lines[1]) speak(c, cut(c, lines[1], z2, 500, max), tx, y + 47, z2, 500, INK, 0.68, p - 0.3 - words(lines[0]) * WORD, 0.05);
}

// --- Botones ---
const mainW = (c, s) => Math.max(96, Math.ceil(width(c, s, 13.5, 600)) + 36);

/** Lo que lleva la línea de abajo en esta vista: { main, ghost }. Se pinta al final (drawFoot). */
export function foot(p, o) { ui.foot = { ...o, p }; }

/**
 * El botón blanco no parpadea al cambiar de paso: se queda en su sitio y cambia de palabra.
 * `was`: la palabra que tenía; `moving`: Michi va de un paso a otro; `age`: hace cuánto cambió la vista.
 */
export function drawFoot(c, b, was, moving, age) {
  const now = ui.foot, keep = moving && was && (now?.main || !now), a = now ? ease(now.p, 0.3, 0.4) : 0, cy = b.y + FY, right = b.x + SR;
  const main = now?.main || (keep ? was : '');
  let w = 0;
  if (main) {
    const k = keep ? sm((age - 0.12) / 0.3) : 1, w1 = mainW(c, main), w0 = keep ? mainW(c, was) : w1, s = 1 - 0.05 * ui.d.pressed('go');
    w = lerp(w0, w1, k);
    c.save();
    c.globalAlpha *= keep ? 1 : a;
    c.translate(right - w / 2, cy);
    c.scale(s, s);
    c.save();
    c.shadowColor = 'rgba(255,255,255,0.35)'; c.shadowBlur = 14;
    c.fillStyle = hot('go') ? '#EFEDF7' : '#fff';
    rrect(c, -w / 2, -18, w, 36, 18); c.fill();
    c.restore();
    if (keep && was !== main) { c.save(); c.globalAlpha *= 1 - k; text(c, was, 0, 0.5, 13.5, 600, '#000', 'center'); c.restore(); c.globalAlpha *= k; }
    text(c, main, 0, 0.5, 13.5, 600, '#000', 'center');
    c.restore();
    if (now?.main) hit('go', main, SR - w, FY - 18, w, 36, { main: true });
  }
  if (now?.ghost && a > 0) {
    const gw = width(c, now.ghost, 13.5, 600), x = SR - (now.main ? w + 22 : 0) - gw;
    c.save();
    c.globalAlpha *= a;
    text(c, now.ghost, b.x + x, cy + 0.5, 13.5, 600, hot('later') ? '#fff' : 'rgba(255,255,255,0.82)', 'left');
    c.restore();
    hit('later', now.ghost, x - 14, FY - 18, gw + 28, 36);
  }
}

export function miniBtn(c, b, id, s, xr, cy, name) {
  const w = Math.ceil(width(c, s, 12.5, 600)) + 26, k = 1 - 0.05 * ui.d.pressed(id);
  c.save();
  c.translate(b.x + xr - w / 2, b.y + cy);
  c.scale(k, k);
  c.fillStyle = hot(id) ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.14)';
  rrect(c, -w / 2, -14, w, 28, 14); c.fill();
  text(c, s, 0, 0.5, 12.5, 600, '#fff', 'center');
  c.restore();
  hit(id, name || s, xr - w, cy - 14, w, 28);
  return w;
}

export function knob(c, xr, cy, k) {
  const w = 38, h = 22, x = xr - w;
  c.fillStyle = 'rgba(255,255,255,0.2)';
  rrect(c, x, cy - h / 2, w, h, h / 2); c.fill();
  if (k > 0) { c.save(); c.globalAlpha *= k; c.fillStyle = GREEN; rrect(c, x, cy - h / 2, w, h, h / 2); c.fill(); c.restore(); }
  c.fillStyle = '#fff';
  c.beginPath(); c.arc(x + 11 + 16 * k, cy, 9, 0, 7); c.fill();
}

// --- Teclas ---
const capW = (c, s, h) => Math.max(h, Math.ceil(width(c, s, h * 0.36, 600)) + h * 0.62);
const capsW = (c, keys, h) => keys.reduce((w, s) => w + capW(c, s, h) + h * 0.2, -h * 0.2);
/** Teclas grandes, centradas en `cx`: respiran en orden para invitarte y se llenan de blanco al pulsarlas de verdad. */
export function bigKeys(c, keys, cx, cy, max, p, press) {
  let h = 44;
  while (h > 22 && capsW(c, keys, h) > max) h -= 2;
  let x = cx - capsW(c, keys, h) / 2;
  keys.forEach((s, i) => {
    const w = capW(c, s, h), dn = press?.[i] || 0, q = ((p - 0.9 - i * 0.16) % 2.4 + 2.4) % 2.4;
    const glow = !ui.d.still && p > 0.9 && dn <= 0 ? Math.sin(cl(q / 0.55) * Math.PI) : 0, a = pop(p, 0.18 + i * 0.07, 0.55), tone = Math.round(lerp(42 + 20 * glow, 255, dn));
    c.save();
    c.translate(x + w / 2, cy + 2.5 * dn);
    c.scale(a * (1 - 0.05 * dn), a * (1 - 0.05 * dn));
    if (dn > 0 || glow > 0) glowDot(c, 0, 0, h * 1.5, [255, 255, 255], 0.2 * dn + 0.07 * glow);
    c.fillStyle = 'rgba(255,255,255,0.07)';
    rrect(c, -w / 2, -h / 2 + 3 * (1 - dn), w, h, h * 0.27); c.fill();
    c.fillStyle = `rgb(${tone},${tone},${Math.round(lerp(46 + 20 * glow, 255, dn))})`;
    rrect(c, -w / 2, -h / 2, w, h, h * 0.27); c.fill();
    c.strokeStyle = `rgba(255,255,255,${0.1 + 0.1 * glow})`;
    c.lineWidth = 1;
    rrect(c, -w / 2 + 0.5, -h / 2 + 0.5, w - 1, h - 1, h * 0.27); c.stroke();
    text(c, s, 0, 0.5, h * 0.36, 600, dn > 0.5 ? '#000' : '#fff', 'center');
    c.restore();
    x += w + h * 0.2;
  });
}

const keyW = (c, s) => Math.max(25, width(c, s, 12, 600) + 14);
export const keysW = (c, keys) => keys.reduce((w, s) => w + keyW(c, s) + 4, -4);
/** Teclas pequeñas desde `x`; si no caben en `max`, se achican juntas. */
export function keys(c, list, x, cy, max = 999) {
  const k = Math.min(1, max / keysW(c, list));
  c.save();
  c.translate(x, cy);
  c.scale(k, k);
  let cx = 0;
  for (const s of list) {
    const w = keyW(c, s);
    c.fillStyle = 'rgba(255,255,255,0.17)';
    rrect(c, cx, -12.5, w, 25, 7.5); c.fill();
    text(c, s, cx + w / 2, 0.5, 12, 600, '#fff', 'center');
    cx += w + 4;
  }
  c.restore();
}

export function ring(c, x, y, r, k, color) {
  stroke(c, 2.4, 'rgba(255,255,255,0.16)');
  c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke();
  c.lineCap = 'round';
  stroke(c, 2.4, color);
  c.beginPath(); c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, k)); c.stroke();
}

// --- Iconos ---
export function mic(c, x, y, s) {
  c.save();
  c.translate(x - s / 2, y - s / 2);
  c.scale(s / 24, s / 24);
  stroke(c, 2.4, '#fff');
  c.lineCap = 'round';
  rrect(c, 9, 3, 6, 11, 3); c.stroke();
  c.beginPath(); c.arc(12, 11.5, 6.5, 0, Math.PI); c.moveTo(12, 18); c.lineTo(12, 21); c.stroke();
  c.restore();
}

const TILES = { mic: ['#FF6482', '#FF2D55'], ai: ['#A67CFF', '#5E5CE6'], gem: ['rgba(91,140,255,0.22)', 'rgba(91,140,255,0.22)'], ocr: ['#5BB0FF', '#2F6BFF'], cat: ['#40D9C4', '#129B9B'], dia: ['#40D9C4', '#129B9B'], set: ['#9A9AA8', '#62626E'] };
export function tile(c, x, y, s, kind) {
  const g = c.createLinearGradient(x, y, x + s, y + s), m = x + s / 2, n = y + s / 2;
  TILES[kind].forEach((color, i) => g.addColorStop(i, color));
  c.fillStyle = g;
  rrect(c, x, y, s, s, s * 0.29); c.fill();
  if (kind === 'mic') { mic(c, m, n, s * 0.62); return; }
  if (kind === 'ai') { sparkle(c, m - 1.5, n + 1, s * 0.3, 0, '#fff'); sparkle(c, m + 6.5, n - 6, s * 0.13, 0, '#fff'); return; }
  if (kind === 'gem') { aiLogo(c, 'Gemini', m - s * 0.28, n - s * 0.28, s * 0.56); return; }
  if (kind === 'cat') { kitten(c, 'sentado', m + 0.5, n + 0.5, s * 0.74, 0, {}); return; }
  c.save();
  c.translate(m, n);
  c.scale(s / 28, s / 28);
  stroke(c, 1.9, '#fff');
  c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  if (kind === 'ocr') {
    for (const [a, e] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.moveTo(a * 8, e * 4); c.lineTo(a * 8, e * 8); c.lineTo(a * 4, e * 8); }
    c.moveTo(-3.5, -3.5); c.lineTo(3.5, -3.5); c.moveTo(0, -3.5); c.lineTo(0, 4);
  } else if (kind === 'dia') {
    c.roundRect(-7.5, -6, 15, 14, 3); c.moveTo(-7.5, -1.5); c.lineTo(7.5, -1.5); c.moveTo(-3.5, -8.5); c.lineTo(-3.5, -5); c.moveTo(3.5, -8.5); c.lineTo(3.5, -5);
  } else {
    c.moveTo(-8, -4); c.lineTo(8, -4); c.moveTo(-8, 4); c.lineTo(8, 4); c.moveTo(-1, -4); c.arc(-3, -4, 2.2, 0, 7); c.moveTo(6, 4); c.arc(4, 4, 2.2, 0, 7);
  }
  c.stroke();
  c.restore();
}

export function cloud(c, x, y, s, a = 1) {
  c.fillStyle = `rgba(255,255,255,${a})`;
  c.beginPath();
  c.arc(x - s * 0.42, y + s * 0.1, s * 0.34, 0, 7); c.arc(x + 0.02 * s, y - s * 0.14, s * 0.46, 0, 7); c.arc(x + s * 0.5, y + s * 0.12, s * 0.32, 0, 7);
  c.rect(x - s * 0.42, y + s * 0.08, s * 0.92, s * 0.36);
  c.fill();
}

const sunAt = (c, x, y, r) => { glowDot(c, x, y, r * 2.4, [255, 205, 110], 0.5); c.fillStyle = '#FFD15C'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
export function drops(c, x, y, s, t, n = 4) {
  for (let i = 0; i < n; i++) {
    const ph = (t * 1.4 + i * 0.27) % 1;
    stroke(c, s * 0.082, `rgba(130,190,255,${Math.sin(ph * Math.PI)})`);
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(x + (i - (n - 1) / 2) * s * 0.36, y + ph * s * 0.55); c.lineTo(x + (i - (n - 1) / 2) * s * 0.36 - s * 0.045, y + (0.23 + ph * 0.55) * s); c.stroke();
  }
}
/** El tiempo que hace, con los nombres de main/weather.js: sun, cloud-sun, cloud, rain, snow, thunder. */
export function weatherIcon(c, x, y, s, t, icon = 'cloud-sun', night = false) {
  const drift = Math.sin(t * 0.8) * 1.2 * Math.min(1, s / 19);
  if (icon === 'sun') { if (night) moonGlyph(c, x, y, s * 0.6, -0.6); else sunAt(c, x, y, s * 0.6); return; }
  if (icon === 'cloud-sun') {
    if (night) moonGlyph(c, x + s * 0.25, y - s * 0.2, s * 0.48, -0.6); else sunAt(c, x + s * 0.28, y - s * 0.26, s * 0.46);
    cloud(c, x - s * 0.08 + drift, y + s * 0.24, s, 0.96);
    return;
  }
  if (icon === 'cloud') { cloud(c, x + s * 0.24, y - s * 0.16, s * 0.72, 0.5); cloud(c, x - s * 0.06 + drift, y + s * 0.14, s, 0.96); return; }
  cloud(c, x + drift * 0.5, y - s * 0.16, s, 0.95);
  if (icon === 'snow') {
    for (let i = 0; i < 4; i++) { const ph = (t * 0.6 + i * 0.27) % 1; c.fillStyle = `rgba(255,255,255,${Math.sin(ph * Math.PI)})`; c.beginPath(); c.arc(x + (i - 1.5) * s * 0.34 + Math.sin(t + i) * 0.8, y + s * (0.34 + ph * 0.55), s * 0.075, 0, 7); c.fill(); }
    return;
  }
  if (icon === 'thunder') { c.fillStyle = '#FFD15C'; c.beginPath(); [[0.1, 0.2], [-0.2, 0.62], [0.02, 0.62], [-0.08, 0.98], [0.26, 0.48], [0.04, 0.48], [0.2, 0.2]].forEach(([dx, dy], i) => c[i ? 'lineTo' : 'moveTo'](x + dx * s, y + dy * s)); c.closePath(); c.fill(); return; }
  drops(c, x, y + s * 0.42, s, t);
}

export function wave(c, x, cy, w, n, t, k, color) {
  for (let i = 0; i < n; i++) {
    const q = Math.abs(Math.sin(t * 4.4 + i * 0.75) * Math.sin(t * 1.7 + i * 0.33)), h = 3 + q * k * Math.sin((i + 0.5) / n * Math.PI), bw = w / n * 0.52;
    c.fillStyle = color ? color(i / n) : '#fff';
    rrect(c, x + i * w / n, cy - h / 2, bw, h, bw / 2); c.fill();
  }
}

/** La carátula de muestra. */
export function cover(c, x, y, s, r) {
  c.save();
  rrect(c, x, y, s, s, r); c.clip();
  const g = c.createLinearGradient(x, y, x + s, y + s);
  g.addColorStop(0, '#26206b'); g.addColorStop(0.55, '#b1467f'); g.addColorStop(1, '#ffb06b');
  c.fillStyle = g;
  c.fillRect(x, y, s, s);
  c.fillStyle = '#FFE9C4';
  c.beginPath(); c.arc(x + s * 0.62, y + s * 0.4, s * 0.2, 0, 7); c.fill();
  c.fillStyle = '#1c123f';
  c.beginPath(); c.moveTo(x, y + s); c.lineTo(x, y + s * 0.72); c.quadraticCurveTo(x + s * 0.4, y + s * 0.5, x + s, y + s * 0.8); c.lineTo(x + s, y + s); c.fill();
  c.restore();
}
