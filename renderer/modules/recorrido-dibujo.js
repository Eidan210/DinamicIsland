// =============================================================================
//  renderer/modules/recorrido-dibujo.js — Lo que se ve en cada paso del recorrido Premium
// -----------------------------------------------------------------------------
//  Michi lo explica en su globo (`lines`) y a la derecha se ve: qué se descarga, una
//  muestra en bucle de lo que hace cada función con las teclas para probarla, y lo que
//  conseguiste. Cada vista: { lines(d), ok?, draw(c, b, t, p) }.
//  Los datos los pone recorrido.js; el escenario, michi-tarjeta.js.
// =============================================================================

import { cl, lerp, sm, eo } from './michi-mundo.js';
import { ui, SX, SW, T2, AMBER, GREEN, percent, glass, foot, tile, keys, keysW, bigKeys, knob, miniBtn, width, fit, cut, label, pop, ease, hit, rainbow, rainbowAt, wave, mic } from './tarjeta-piezas.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const { glowDot, sparkle, up, rnd, text, num, rrect, stroke, check, wipeText } = M?.H || {};

// --- Lo que se descarga ---
const TINT = { mic: [255, 70, 110], ai: [134, 98, 255] };
/** Una descarga: se llena de color mientras baja. */
function download(c, b, o, i, t, p) {
  const d = ui.d, k = pop(p, 0.3 + i * 0.1, 0.5), w = 208, h = 106, x = SX + i * (w + 12), y = 104, color = TINT[o.icon], v = o.done ? 1 : o.q;
  if (k <= 0) return;
  c.save();
  c.globalAlpha *= cl(k);
  c.translate(b.x + x + w / 2, b.y + y + h / 2);
  c.scale(0.9 + 0.1 * k, 0.9 + 0.1 * k);
  c.translate(-w / 2, -h / 2);
  glass(c, 0, 0, w, h, 22);
  c.save();
  rrect(c, 0.5, 0.5, w - 1, h - 1, 21.5); c.clip();
  let g = c.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, `rgba(${color},0.42)`); g.addColorStop(1, `rgba(${color},0.10)`);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  if (v != null) {
    c.beginPath();
    c.moveTo(0, h); c.lineTo(0, 0);
    for (let yy = 0; yy <= h; yy += 4) c.lineTo(w * v + (d.still || v >= 1 ? 0 : Math.sin(yy * 0.09 + t * 3.2 + i) * 4), yy);
    c.lineTo(0, h);
    c.closePath();
    g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, `rgba(${color},0.55)`); g.addColorStop(1, `rgba(${color.map((u) => Math.min(255, u + 60))},0.85)`);
    c.fillStyle = g;
    c.fill();
  } else if (!o.btn) {
    c.globalAlpha *= 0.55;
    if (i === 0) wave(c, 92, 27, 58, 12, t, 16);
    else for (let j = 0; j < 4; j++) { const an = t * 0.7 + j * 1.57; sparkle(c, 122 + Math.cos(an) * 22, 27 + Math.sin(an) * 9, 4.5 + 2 * Math.sin(t * 2 + j), 0, '#fff'); }
  }
  c.restore();
  const at = { x: 0, y: 0 };
  tile(c, 14, 13, 32, o.icon);
  text(c, o.name, 15, 66, 16, 700, '#fff', 'left');
  label(c, o.sub, 15, 86, 12, 500, o.warn ? AMBER : T2, w - 30);
  if (o.done) check(c, w - 26, 27, 11, '#fff', 1, 2.4);
  else if (v != null) { if (o.wait) text(c, o.wait, w - 14, 28, 13, 700, '#fff', 'right'); else num(c, percent(v), w - 14, 28, 20, 700, '#fff', 'right'); } else {
    if (o.size) text(c, o.size, w - 14, 66.5, 12, 600, T2, 'right');
    if (o.btn) miniBtn(c, at, `btn:${o.id}`, o.btn, w - 12, 27, `${o.btn} ${o.name}`);
    else if (o.on != null) knob(c, w - 14, 27, o.on);
  }
  c.restore();
  if (o.btn) Object.assign(ui.hits[ui.hits.length - 1], { x: x + ui.hits[ui.hits.length - 1].x, y: y + ui.hits[ui.hits.length - 1].y });
  else if (o.on != null) hit(`on:${o.id}`, `${o.name}, ${o.size}`, x, y, w, h, { on: o.on > 0.5, radius: 22 }); // toda la tarjeta enciende y apaga
}

function prep(c, b, t, p) {
  const q = ui.d.prep, x = b.x + SX, gem = q.rows[2];
  q.rows.slice(0, 2).forEach((o, i) => download(c, b, o, i, t, p));
  const k = ease(p, 0.5, 0.45);
  c.save();
  c.globalAlpha *= k;
  c.translate(0, (1 - k) * 8);
  glass(c, x, b.y + 220, SW, 42, 21);
  tile(c, x + 9, b.y + 228, 26, 'gem');
  text(c, gem.name, x + 45, b.y + 241.5, 13.5, 700, '#fff', 'left');
  const nx = 45 + width(c, gem.name, 13.5, 700) + 9;
  let bw = 0;
  if (gem.done) check(c, x + SW - 22, b.y + 241, 9, GREEN, 1, 2); else if (gem.btn) bw = miniBtn(c, b, `btn:${gem.id}`, gem.btn, SX + SW - 8, 241, `${gem.btn} Gemini`);
  label(c, gem.sub, x + nx, b.y + 241.5, 12, 500, gem.warn ? AMBER : T2, SW - nx - (bw || 26) - 18);
  c.restore();
  foot(p, { main: q.go, ghost: q.skip });
}

// --- Una prueba: la muestra a la izquierda y, a la derecha, las teclas para hacerlo tú ---
function tryIt(c, b, t, p, name, demo, note) {
  const x = b.x + SX, y = b.y + 106, w = 212, h = 154, k = pop(p, 0.3, 0.5);
  if (k > 0) {
    c.save();
    c.globalAlpha *= cl(k);
    c.translate(x + w / 2, y + h / 2);
    c.scale(0.88 + 0.12 * k, 0.88 + 0.12 * k);
    c.translate(-w / 2, -h / 2);
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.4)'; c.shadowBlur = 22; c.shadowOffsetY = 8;
    c.fillStyle = '#111';
    rrect(c, 0, 0, w, h, 20); c.fill();
    c.restore();
    c.save();
    rrect(c, 0, 0, w, h, 20); c.clip();
    demo(c, w, h, t, ui.d.still ? 1.9 : p);
    c.restore();
    stroke(c, 1, 'rgba(255,255,255,0.24)');
    rrect(c, 0.5, 0.5, w - 1, h - 1, 19.5); c.stroke();
    c.restore();
  }
  const kx = x + w + 12, kw = SW - w - 12, mid = kx + kw / 2, a = ease(p, 0.4, 0.45);
  c.save();
  c.globalAlpha *= a;
  glass(c, kx, y, kw, h, 22);
  text(c, 'Pruébalo tú', mid, y + 30, 15, 700, '#fff', 'center');
  note.forEach((s, i) => text(c, s, mid, y + (note.length > 1 ? 116 + i * 17 : 126), 12.5, 500, T2, 'center'));
  c.restore();
  bigKeys(c, ui.d.caps[name], mid, y + (note.length > 1 ? 74 : 78), kw - 16, p, ui.d.keys);
  foot(p, { ghost: 'Luego' });
}

const PW = 470, PH = 286, PZ = 2;
let poster = null;
/** El cartel de muestra (la banda y el sitio son inventados). */
function samplePoster() {
  if (poster) return poster;
  poster = Object.assign(document.createElement('canvas'), { width: PW * PZ, height: PH * PZ });
  const c = poster.getContext('2d');
  c.scale(PZ, PZ);
  let g = c.createLinearGradient(0, 0, 0, PH);
  [['#1a1446', 0], ['#4b2a86', 0.45], ['#c2527f', 0.8], ['#ff9b63', 1]].forEach(([color, at]) => g.addColorStop(at, color));
  c.fillStyle = g;
  c.fillRect(0, 0, PW, PH);
  for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(255,255,255,${0.2 + 0.6 * rnd(i, 3)})`; c.beginPath(); c.arc(rnd(i, 1) * PW, rnd(i, 2) * PH * 0.6, 0.5 + rnd(i, 4) * 0.8, 0, 7); c.fill(); }
  glowDot(c, 376, 92, 150, [255, 214, 170], 0.5);
  g = c.createLinearGradient(330, 50, 420, 140);
  g.addColorStop(0, '#FFF3DC'); g.addColorStop(1, '#FFC48A');
  c.fillStyle = g;
  c.beginPath(); c.arc(376, 92, 46, 0, 7); c.fill();
  for (const [y, a, f, ph, color] of [[236, 20, 0.02, 1, '#5b2563'], [256, 14, 0.028, 3, '#2b1240']]) {
    c.beginPath();
    c.moveTo(0, PH);
    for (let x = 0; x <= PW; x += 4) c.lineTo(x, y - Math.sin(x * f + ph) * a);
    c.lineTo(PW, PH);
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  for (const [x, h] of [[318, 64], [352, 44], [404, 56], [438, 40]]) {
    stroke(c, 2, '#160a24');
    c.beginPath(); c.moveTo(x, PH); c.lineTo(x, PH - 26 - h); c.stroke();
    glowDot(c, x, PH - 30 - h, 24, [255, 206, 120], 0.9);
    c.fillStyle = '#FFE9B8';
    c.beginPath(); c.arc(x, PH - 30 - h, 5, 0, 7); c.fill();
  }
  c.save();
  c.letterSpacing = '-1px';
  text(c, 'Los Faroles', 26, 62, 46, 800, '#fff', 'left');
  c.restore();
  text(c, 'En vivo, bajo la luna llena', 28, 98, 15.5, 500, 'rgba(255,255,255,0.85)', 'left');
  text(c, 'Sábado 9 de enero · 7:00 p. m.', 28, 158, 17, 700, '#FFE3B8', 'left');
  text(c, 'Parque Central, entrada norte', 28, 194, 14.5, 500, 'rgba(255,255,255,0.85)', 'left');
  return poster;
}
/** Al cerrar se sueltan los lienzos y las fotos. */
export function dropPictures() { if (poster) poster.width = poster.height = 0; poster = null; }

function copyDemo(c, w, h, t, p) {
  const z = h / PH, u = (p + 0.4) % 3.2, y = -10 + cl(u / 1.5) * (h + 20);
  c.drawImage(samplePoster(), 0, 0, w / z * PZ, PH * PZ, 0, 0, w, h);
  for (const [bx, by, bw, bh] of [[18, 34, 268, 76], [18, 146, 272, 26], [18, 182, 226, 25]]) {
    const k = sm((y - z * (by + bh * 0.5)) / 10) * (1 - sm((u - 2.6) / 0.4));
    if (k > 0) { c.fillStyle = `rgba(200,218,255,${0.36 * k})`; rrect(c, z * bx - 3, z * by - 1, z * bw + 4, z * bh + 2, 5); c.fill(); }
  }
  if (u >= 1.6 || ui.d.still) return;
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.globalAlpha *= Math.sin(cl(u / 1.55) * Math.PI);
  c.fillStyle = rainbow(c, 0, w);
  c.filter = 'blur(5px)';
  c.fillRect(0, y - 5, w, 9);
  c.filter = 'none';
  c.fillStyle = 'rgba(255,255,255,0.85)';
  c.fillRect(0, y - 0.7, w, 1.4);
  c.restore();
}

/** Unas líneas que se van escribiendo: `n` letras en total. Devuelve dónde quedó el cursor. */
function typed(c, lines, n, x, y, step, z, color) {
  let left = n, at = [x, y];
  lines.forEach((line, i) => {
    const s = line.slice(0, Math.max(0, left));
    left -= line.length;
    if (s) text(c, s, x, y + i * step, z, 500, color, 'left');
    if (s || i === 0) at = [x + width(c, s, z, 500), y + i * step];
  });
  return at;
}

function dictateDemo(c, w, h, t, p) {
  const u = (p + 0.2) % 4.2, lines = ['Hola, Ana.', 'Hoy llego tarde,', 'guárdame un puesto.'];
  c.fillStyle = '#F7F6FB';
  c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(20,18,38,0.07)';
  c.fillRect(0, 24, w, 1);
  text(c, 'Mensaje', 12, 13, 11, 600, '#6d6a80', 'left');
  const [x, y] = typed(c, lines, Math.floor(cl((u - 0.4) / 2.3) * lines.join('').length), 12, 42, 19, 13, '#1b1930');
  c.fillStyle = '#FF3E6C';
  c.fillRect(x + 1.5, y - 8, 1.6, 16);
  c.fillStyle = 'rgba(255,62,108,0.10)';
  c.fillRect(0, h - 36, w, 36);
  wave(c, 38, h - 18, w - 52, 26, t, u > 0.4 && u < 2.9 ? 20 : 4, rainbowAt);
  c.fillStyle = '#FF3E6C';
  c.beginPath(); c.arc(20, h - 18, 10, 0, 7); c.fill();
  mic(c, 20, h - 18, 13);
}

function askDemo(c, w, h, t, p) {
  const g = c.createLinearGradient(0, 0, w, h), u = (p + 0.2) % 4.6, k = up(u, 0.3, 0.35), q = '¿Qué ceno hoy?';
  g.addColorStop(0, '#1a1440'); g.addColorStop(1, '#0d0a24');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  if (k > 0) {
    const qw = width(c, q, 12, 600) + 22;
    c.save();
    c.translate(w - 10, 24);
    c.scale(k, k);
    c.fillStyle = '#5E5CE6';
    rrect(c, -qw, -13, qw, 26, 13); c.fill();
    text(c, q, -qw / 2, 0.5, 12, 600, '#fff', 'center');
    c.restore();
  }
  if (u > 0.8 && u < 1.5) for (let i = 0; i < 3; i++) { c.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * Math.max(0, Math.sin(t * 8 - i * 0.9))})`; c.beginPath(); c.arc(20 + i * 10, 56, 3, 0, 7); c.fill(); }
  if (u > 1.5) { sparkle(c, 19, 54, 7, 0, '#C9A6FF'); typed(c, ['Pasta con tomate y', 'ajo: veinte minutos', 'y cuatro cosas.'], Math.floor((u - 1.5) / 1.2 * 50), 33, 54, 18, 12.5, 'rgba(255,255,255,0.92)'); }
}

// --- Lo conseguiste: lo que copiaste, dictaste, pediste o preguntaste de verdad ---
/** Hasta dos renglones; lo que no cabe se corta. Si el texto ya viene partido («Sábado 9 · 7:00»), se respeta. */
function twoLines(c, s, z, max) {
  const halves = String(s).split(/\s*\n\s*|\s+·\s+/).filter(Boolean);
  if (halves.length === 2 && halves.every((l) => width(c, l, z, 700) <= max)) return halves;
  const lines = [''];
  for (const word of String(s).replace(/\s+/g, ' ').trim().split(' ')) {
    const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
    if (width(c, next, z, 700) <= max || !lines[lines.length - 1]) lines[lines.length - 1] = next; else lines.push(word);
  }
  return lines.length > 2 ? [lines[0], cut(c, lines.slice(1).join(' '), z, 700, max)] : lines.map((l) => cut(c, l, z, 700, max));
}

function done(c, b, t, p) {
  const d = ui.d, g = d.got, x = b.x + SX, k = pop(p, 0.32, 0.5), max = SW - 44 - { ocr: 124, mic: 0, dia: 96, ai: 92, cat: 0 }[g.icon];
  c.save();
  c.globalAlpha *= cl(k);
  c.translate(0, (1 - k) * 14);
  glass(c, x, b.y + 106, SW, 154, 26);
  tile(c, x + 22, b.y + 126, 34, g.icon);
  const room = SW - 90 - (g.keys?.length ? keysW(c, g.keys) + 10 : 0);
  label(c, g.head, x + 68, b.y + 143.5, 14, 600, T2, room);
  const lines = g.lines || twoLines(c, g.text, 22, max);
  lines.slice(0, 2).forEach((line, i) => { const z = fit(c, line, 22, 700, max); wipeText(c, cut(c, line, z, 700, max), x + 22, b.y + 186 + i * 28, z, 700, [255, 255, 255], 1, d.still ? 1 : (p - 0.5 - i * 0.15) / 0.55); });
  keepsake(c, x + SW - 84, b.y + 206, t, p, g);
  if (g.keys?.length) keys(c, g.keys, x + SW - 22 - keysW(c, g.keys), b.y + 143);
  c.restore();
  foot(p, {});
}

/** El recuerdo de la derecha: la foto, la onda de tu voz, la hoja del calendario o la luz de la IA. */
function keepsake(c, x, y, t, p, g) {
  const k = pop(p, 0.6, 0.5);
  if (k <= 0) return;
  c.save();
  c.globalAlpha *= cl(k);
  c.translate(x, y);
  c.scale(k, k);
  if (g.icon === 'ocr') {
    const im = g.image || samplePoster(), w = 116, h = 72, iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, z = Math.max(w / iw, h / ih);
    c.rotate(0.05);
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 14;
    c.fillStyle = '#000';
    rrect(c, -w / 2, -h / 2, w, h, 12); c.fill();
    c.restore();
    c.save();
    rrect(c, -w / 2, -h / 2, w, h, 12); c.clip();
    if (iw && ih) c.drawImage(im, 0, 0, w / z, h / z, -w / 2, -h / 2, w, h);
    c.restore();
    stroke(c, 1, 'rgba(255,255,255,0.35)');
    rrect(c, -w / 2 + 0.5, -h / 2 + 0.5, w - 1, h - 1, 11.5); c.stroke();
  } else if (g.icon === 'mic') wave(c, -262, 36, 322, 44, t, 18, rainbowAt);
  else if (g.icon === 'dia') {
    c.rotate(0.05);
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 14;
    c.fillStyle = '#fff';
    rrect(c, -36, -38, 72, 76, 16); c.fill();
    c.restore();
    c.save();
    rrect(c, -36, -38, 72, 76, 16); c.clip();
    c.fillStyle = '#FF453A';
    c.fillRect(-36, -38, 72, 22);
    c.restore();
    text(c, g.weekday, 0, -26.5, 12, 700, '#fff', 'center');
    text(c, String(g.day), 0, 12, 40, 700, '#17162a', 'center');
  } else if (g.icon === 'ai') {
    glowDot(c, 0, 0, 52, [170, 110, 255], 0.7);
    const cone = c.createConicGradient(t * 0.8, 0, 0), shine = c.createRadialGradient(-9, -11, 2, 0, 0, 31);
    for (let i = 0; i <= 5; i++) cone.addColorStop(i / 5, rainbowAt((i % 5) / 4));
    c.fillStyle = cone;
    c.beginPath(); c.arc(0, 0, 31, 0, 7); c.fill();
    shine.addColorStop(0, 'rgba(255,255,255,0.75)'); shine.addColorStop(0.5, 'rgba(255,255,255,0.08)'); shine.addColorStop(1, 'rgba(20,0,60,0.35)');
    c.fillStyle = shine;
    c.fill();
    sparkle(c, 0, 0, 14, 0, '#fff');
  }
  c.restore();
}

// --- Hey Michi ---
const ORDERS = [['Recuérdame el pan', 'day'], ['Pon música tranquila', 'note'], ['Diez minutos de pasta', 'clock'], ['¿Llueve mañana?', 'cloud']];
function orderIcon(c, kind) {
  stroke(c, 1.7, '#9FF0DE');
  c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  if (kind === 'day') { c.roundRect(-7, -6, 14, 13, 3); c.moveTo(-7, -2); c.lineTo(7, -2); c.moveTo(-3.5, -8); c.lineTo(-3.5, -5); c.moveTo(3.5, -8); c.lineTo(3.5, -5); }
  else if (kind === 'note') { c.moveTo(-3, 5); c.lineTo(-3, -6); c.lineTo(6, -8); c.lineTo(6, 3); c.moveTo(-3, 5); c.arc(-5, 5, 2, 0, 7); c.moveTo(6, 3); c.arc(4, 3, 2, 0, 7); }
  else if (kind === 'clock') { c.arc(0, 1, 7, 0, 7); c.moveTo(0, 1); c.lineTo(0, -3); c.moveTo(-2, -8); c.lineTo(2, -8); }
  else { c.arc(-3, 1, 4, 1.6, 5); c.arc(2, -2, 4.5, 3.6, 6); c.arc(5, 2, 3.5, 5, 1.6); c.closePath(); }
  c.stroke();
}

function hey(c, b, t, p) {
  const d = ui.d, h = d.hey, x = b.x + SX, y = b.y + 206;
  ORDERS.forEach(([s, icon], i) => {
    const k = pop(p, 0.35 + i * 0.08, 0.45), w = 208, ch = 40;
    if (k <= 0) return;
    c.save();
    c.globalAlpha *= cl(k) * (d.still ? 1 : 0.86 + 0.14 * Math.sin(t * 1.2 - i * 1.5));
    c.translate(x + (i % 2) * 220 + w / 2, b.y + 106 + (i >> 1) * 48 + ch / 2);
    c.scale(0.85 + 0.15 * k, 0.85 + 0.15 * k);
    c.translate(-w / 2, -ch / 2);
    glass(c, 0, 0, w, ch, 20);
    c.save(); c.translate(22, 20); orderIcon(c, icon); c.restore();
    text(c, `«${s}»`, 38, 20.5, 12.5, 600, '#fff', 'left');
    c.restore();
  });
  const k = ease(p, 0.6, 0.45);
  c.save();
  c.globalAlpha *= k;
  c.translate(0, (1 - k) * 8);
  glass(c, x, y, SW, 54, 22);
  if (h.on > 0) {
    c.save();
    c.globalAlpha *= h.on;
    c.shadowColor = 'rgba(64,232,205,0.8)'; c.shadowBlur = 14;
    stroke(c, 1.6, 'rgba(120,240,220,0.9)');
    rrect(c, x + 0.8, y + 0.8, SW - 1.6, 52.4, 21.5); c.stroke();
    c.restore();
  }
  text(c, 'Escuchar «Hey Michi»', x + 20, y + 19, 14.5, 700, '#fff', 'left');
  label(c, h.text, x + 20, y + 38, 12, 500, h.tone === 'ok' ? '#6CF09A' : h.tone === 'warn' ? AMBER : T2, SW - 96);
  knob(c, x + SW - 18, y + 27, h.on);
  hit('hey', 'Escuchar «Hey Michi»', SX, 206, SW, 54, { on: h.on > 0.5, radius: 22 });
  c.restore();
  foot(p, { ghost: 'Luego' });
}

function heyDi(c, b, t, p) {
  const x = b.x + SX, k = pop(p, 0.3, 0.5);
  c.save();
  c.globalAlpha *= cl(k);
  c.translate(0, (1 - k) * 12);
  glass(c, x, b.y + 106, SW, 154, 26);
  ['«Hey Michi, recuérdame', 'comprar boletas el viernes', 'a las 5 de la tarde»'].forEach((s, i) => wipeText(c, s, x + 24, b.y + 134 + i * 29, 22, 700, [255, 255, 255], 1, ui.d.still ? 1 : (p - 0.4 - i * 0.24) / 0.6));
  wave(c, x + 24, b.y + 236, SW - 48, 52, t, 26, rainbowAt);
  c.restore();
  foot(p, { ghost: 'Luego' });
}

// --- Cuando algo falta ---
const card = (c, b, p, draw) => { const k = pop(p, 0.3, 0.5); c.save(); c.globalAlpha *= cl(k); c.translate(b.x + SX, b.y + 106 + (1 - k) * 12); glass(c, 0, 0, SW, 154, 26); draw(); c.restore(); };
function headline(c, icon, title, sub, warn) {
  tile(c, 22, 20, 38, icon);
  text(c, title, 74, 31, 16, 700, '#fff', 'left');
  label(c, sub, 74, 51, 12.5, 500, warn ? AMBER : T2, SW - 74 - 70);
  c.fillStyle = 'rgba(255,255,255,0.12)';
  c.fillRect(22, 78, SW - 44, 1);
}
/** Los pasos, repartidos en una fila y numerados. */
function numbered(c, list) {
  const free = SW - 44 - list.reduce((w, s) => w + 33 + width(c, s, 13, 600), 0), gap = Math.min(27, free / Math.max(1, list.length - 1));
  let x = 22;
  list.forEach((s, i) => {
    c.fillStyle = 'rgba(255,255,255,0.16)';
    c.beginPath(); c.arc(x + 13, 116, 13, 0, 7); c.fill();
    text(c, String(i + 1), x + 13, 116.5, 12.5, 700, '#fff', 'center');
    text(c, s, x + 33, 116.5, 13, 600, '#fff', 'left');
    x += 33 + width(c, s, 13, 600) + gap;
  });
}

function micro(c, b, t, p) {
  const d = ui.d;
  card(c, b, p, () => {
    headline(c, 'mic', d.noMic ? 'Micrófono' : 'Acceso al micrófono', d.noMic ? 'No hay ninguno conectado' : 'Desactivado en Windows', true);
    if (!d.noMic) { const q = (p * 0.5) % 1.6; knob(c, SW - 22, 39, d.still ? 1 : sm((q - 0.5) / 0.12) * (1 - sm((q - 1.4) / 0.12))); }
    numbered(c, d.noMic ? ['Conecta uno', 'Dale a Reintentar'] : ['Abre el permiso', 'Actívalo', 'Vuelve aquí']);
  });
  foot(p, { main: d.micRetry ? 'Reintentar' : 'Abrir el permiso', ghost: 'Luego' });
}

function espera(c, b, t, p) {
  const e = ui.d.wait, voice = e.step === 'dictar';
  card(c, b, p, () => {
    c.save();
    rrect(c, 0.5, 0.5, SW - 1, 153, 25.5); c.clip();
    const lx = SW * e.q * (ui.d.still ? 1 : eo(p)), g = c.createLinearGradient(0, 0, SW, 0);
    c.beginPath();
    c.moveTo(0, 154); c.lineTo(0, 0);
    for (let y = 0; y <= 154; y += 4) c.lineTo(lx + (ui.d.still ? 0 : Math.sin(y * 0.07 + t * 3) * 6), y);
    c.lineTo(lx, 154);
    c.closePath();
    g.addColorStop(0, voice ? 'rgba(255,45,85,0.55)' : 'rgba(94,92,230,0.55)'); g.addColorStop(1, voice ? 'rgba(255,150,170,0.95)' : 'rgba(200,150,255,0.95)');
    c.fillStyle = g;
    c.fill();
    c.restore();
    tile(c, 22, 20, 36, voice ? 'mic' : 'ai');
    text(c, voice ? 'Dictado' : 'IA local', 72, 38.5, 17, 700, '#fff', 'left');
    c.save();
    c.letterSpacing = '-2px';
    text(c, percent(e.q), 22, 100, 52, 800, '#fff', 'left');
    c.restore();
    text(c, e.size, 22, 137, 13, 600, 'rgba(255,255,255,0.88)', 'left');
  });
  foot(p, { main: e.go });
}

function falta(c, b, t, p) {
  const m = ui.d.missing;
  card(c, b, p, () => { headline(c, m.icon, m.title, m.sub); numbered(c, m.steps); });
  foot(p, { main: m.go, ghost: 'Luego' });
}

export const TOUR_VIEWS = {
  prep: { lines: (d) => [d.prep.title, d.prep.sub], draw: prep },
  copiar: { lines: () => ['Copio texto de cualquier imagen', 'Una foto, un video o un PDF. Lo leo en tu PC.'], draw: (c, b, t, p) => tryIt(c, b, t, p, 'copiar', copyDemo, ['Púlsalas ahora']) },
  copiarOk: { ok: true, lines: () => ['¡Copiado!', 'Pégalo donde quieras.'], draw: done },
  dictar: { lines: () => ['Habla y yo escribo', 'Pon el cursor donde escribas. Tu voz no sale del PC.'], draw: (c, b, t, p) => tryIt(c, b, t, p, 'dictar', dictateDemo, ['El micrófono se abre', 'solo al pulsar']) },
  dictarOk: { ok: true, lines: () => ['Así de fácil', 'Sirve en cualquier app donde escribas.'], draw: done },
  hey: { lines: () => ['Llámame por mi nombre', 'Hasta oír «Hey Michi» no grabo nada.'], draw: hey },
  heyDi: { lines: () => ['Te escucho, dilo así', 'En voz alta, como si estuviera a tu lado.'], draw: heyDi },
  heyOk: { ok: true, lines: (d) => [d.heyDone || 'Anotado', 'También pongo música y temporizadores.'], draw: done },
  ia: { lines: (d) => ['Pregúntame lo que sea', d.ai.line], draw: (c, b, t, p) => tryIt(c, b, t, p, 'ia', askDemo, ['Desde cualquier app']) },
  iaOk: { ok: true, lines: (d) => [d.ai.local ? 'Y todo sin internet' : 'Así de rápido', 'También resumo, traduzco y mejoro tus textos.'], draw: done },
  micro: { lines: (d) => ['No puedo oírte', d.noMic ? 'No encuentro un micrófono. Conecta uno y seguimos.' : 'Windows tiene cerrado el micrófono para las apps.'], draw: micro },
  espera: { steady: true, lines: (d) => [`${d.wait.name} va por el ${percent(d.wait.q)}`, d.wait.line], draw: espera },
  falta: { lines: (d) => d.missing.lines, draw: falta },
};

/** Al cerrar, la constelación vuelve a la isla como una estrella. `q`: segundos desde que se cerró. False: terminó. */
export function drawFarewell(c, q, cx, top) {
  const k = (q - 0.02) / 0.85, glow = q - 0.8;
  if (k > 0 && k < 1) {
    const e = 1 - (1 - k) ** 2, a = Math.sin(k * Math.PI), spot = (j) => [lerp(cx - 144, cx + 30, j), lerp(top + 116, top + 18, j) - Math.sin(j * Math.PI) * 26];
    for (let j = 26; j >= 0; j--) glowDot(c, ...spot(Math.max(0, e - j * 0.012)), 13 * (1 - j / 30), [235, 226, 255], 0.5 * a * (1 - j / 27));
    const [x, y] = spot(e);
    glowDot(c, x, y, 34, [210, 196, 255], 0.75 * a);
    sparkle(c, x, y, 9, k * 3, '#fff');
  }
  if (glow > 0 && glow < 1.1) glowDot(c, cx + 34, top + 18, 80, [200, 185, 255], 0.6 * Math.sin(cl(glow / 1.1) * Math.PI));
  return q < 1.95;
}
