// =============================================================================
//  renderer/modules/michi-mundo.js — El mundo de Michi en la bienvenida
// -----------------------------------------------------------------------------
//  El paisaje que llena la isla en la bienvenida y en el recorrido Premium: cielo,
//  luna, nubes, colinas, pinos y el suelo que pisa Michi. Cada paso tiene su luz y,
//  al pasar de uno a otro, la cámara avanza y Michi camina.
//  Solo dibuja: quién está y qué se dice lo pone michi-tarjeta.js.
// =============================================================================

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const { glowDot, rrect, stroke, rnd, kitten, glasses, catBounds } = M?.H || {};

export const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const sm = (x) => { const q = cl(x); return q * q * (3 - 2 * q); };
export const eo = (x) => 1 - (1 - cl(x)) ** 3;

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const mix = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
const rgb = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
const BLACK = [4, 4, 12], WHITE = [255, 255, 255];

// La luz de cada paso: arriba, medio, horizonte y brillo; y cuántas estrellas se ven
const LIGHT = {
  hola: ['#171a4a', '#553c88', '#c9688c', '#ffb27c'], nombre: ['#12143c', '#3a2f7c', '#8b4f9e', '#f39a90'], ciudad: ['#0c1a40', '#24427f', '#5b7cb8', '#f2b58d'],
  prep: ['#130f2e', '#3a2560', '#9a4a62', '#ff9f62'], copiar: ['#0a1336', '#1d3c8a', '#4d7bdc', '#a8cdff'], dictar: ['#1b0c2e', '#5c2058', '#c44c7a', '#ffa08f'],
  hey: ['#061a2c', '#0d4b5e', '#26938f', '#aeecc8'], ia: ['#0c0a2e', '#2b1e72', '#6b45cc', '#cda4ff'], fin: ['#04050e', '#0b0f33', '#231f63', '#4e40a0'],
};
const SKY = Object.fromEntries(Object.entries(LIGHT).map(([step, colors]) => [step, colors.map(hex)]));
const NIGHT = { hola: 0.35, nombre: 0.6, ciudad: 0.45, prep: 0.6, copiar: 0.55, dictar: 0.6, hey: 0.7, ia: 0.9, fin: 1.25 };

const PLACE = { hola: 0, nombre: 1, ciudad: 2, prep: 3, copiar: 4, dictar: 5, hey: 6, ia: 7, fin: 8 };
const STRIDE = 470; // lo que avanza la cámara de un paso al siguiente
export const cameraAt = (step) => PLACE[step] * STRIDE;
/** El suelo de Michi en ese punto del camino. */
export const ground = (x) => 274 + Math.sin(x * 0.0068 + 0.6) * 7 + Math.sin(x * 0.017 + 2) * 2.6;

function hills(c, b, cam, { base, amp, f, ph, top, low, far }) {
  c.beginPath();
  c.moveTo(b.x - 30, b.y + b.h + 30);
  for (let x = -30; x <= b.w + 30; x += 6) {
    const u = x + cam * far;
    c.lineTo(b.x + x, b.y + base - Math.sin(u * f + ph) * amp - Math.sin(u * f * 2.4 + ph * 2) * amp * 0.3);
  }
  c.lineTo(b.x + b.w + 30, b.y + b.h + 30);
  c.closePath();
  const g = c.createLinearGradient(0, b.y + base - amp, 0, b.y + base + 60);
  g.addColorStop(0, top); g.addColorStop(1, low);
  c.fillStyle = g;
  c.fill();
}

function pine(c, x, y, h, color) {
  c.fillStyle = color;
  c.beginPath();
  for (let i = 0; i < 3; i++) {
    const w = h * (0.2 + 0.09 * i), y0 = y - h + i * h * 0.24;
    c.moveTo(x, y0); c.lineTo(x + w, y0 + h * 0.4); c.lineTo(x - w, y0 + h * 0.4);
  }
  c.rect(x - h * 0.03, y - h * 0.16, h * 0.06, h * 0.17);
  c.fill();
}

// La aurora se pinta pequeña y se desenfoca una sola vez por cuadro
const AURORA = [[120, 255, 214], [150, 120, 255], [255, 120, 200]];
let veil = null;
function aurora(c, b, t, k) {
  veil ||= Object.assign(document.createElement('canvas'), { width: 380, height: 130 });
  const a = veil.getContext('2d');
  a.clearRect(0, 0, 380, 130);
  a.globalCompositeOperation = 'lighter';
  AURORA.forEach((color, j) => {
    for (let x = -20; x < b.w + 20; x += 14) {
      const y = 62 + j * 24 + Math.sin(x * 0.011 + t * 0.5 + j * 1.7) * 20 + Math.sin(x * 0.027 - t * 0.33 + j) * 8, h = 64 + 18 * Math.sin(x * 0.02 + t * 0.7 + j);
      const top = (y - h * 0.6 + 30) / 2, g = a.createLinearGradient(0, top, 0, (y + h * 0.5 + 30) / 2);
      g.addColorStop(0, rgb(color, 0)); g.addColorStop(0.7, rgb(color, 0.34 + 0.12 * Math.sin(x * 0.05 + t + j))); g.addColorStop(1, rgb(color, 0));
      a.fillStyle = g;
      a.fillRect((x + 40) / 2, top, 7.5, h * 0.55);
    }
  });
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.globalAlpha *= k * 0.5;
  c.filter = 'blur(9px)';
  c.drawImage(veil, b.x - 40, b.y - 30, 760, 260);
  c.restore();
}

/** Los edificios de tu ciudad: suben cuando se encuentra y encienden las ventanas. */
function town(c, b, t, cam, k, tones) {
  const x0 = 2 * STRIDE * 0.24 - cam * 0.24;
  if (Math.abs(x0) >= 700) return;
  for (let i = 0; i < 19; i++) {
    const w = 18 + rnd(i, 11) * 17, x = x0 + 196 + i * 25.5, h = 34 + rnd(i, 12) * 62 * (1 - Math.abs(i - 10) / 15), y = 262 - h * eo(k * 1.7 - i * 0.035);
    if (x < -40 || x > b.w + 20) continue;
    const g = c.createLinearGradient(0, b.y + y, 0, b.y + 264);
    g.addColorStop(0, tones[0]); g.addColorStop(1, tones[1]);
    c.fillStyle = g;
    c.fillRect(b.x + x, b.y + y, w, 270 - y);
    for (let r = 0; r < h / 8 - 1; r++) for (let e = 0; e < w / 7 - 1; e++) {
      if (rnd(i * 31 + r, e + 3) <= 0.45 || k * 2.4 - 1 <= rnd(i + r * 7, e + 9) * 1.2) continue;
      c.fillStyle = `rgba(255,${Math.floor(214 + rnd(i, e) * 30)},150,${0.62 + 0.2 * Math.sin(t * 0.8 + i + r)})`;
      c.fillRect(b.x + x + 4 + e * 7, b.y + y + 6 + r * 8, 3, 3.6);
    }
  }
}

/** `o`: { from, to, k, cam, aurora, moon, town } — de qué paso a cuál, cuánto va (0 a 1) y dónde está la cámara. */
export function drawWorld(c, b, t, o) {
  const [s0, s1, s2, s3] = SKY[o.from].map((v, i) => mix(v, SKY[o.to][i], o.k)), night = lerp(NIGHT[o.from], NIGHT[o.to], o.k), cam = o.cam;
  const px = b.x - 30, pw = b.w + 60;
  let g = c.createLinearGradient(0, b.y, 0, b.y + 262);
  [[0, mix(s0, BLACK, 0.55)], [0.3, s0], [0.62, s1], [0.87, s2], [1, s3]].forEach(([at, color]) => g.addColorStop(at, rgb(color)));
  c.fillStyle = g;
  c.fillRect(px, b.y - 30, pw, b.h + 60);
  const sun = b.x + 470 - cam * 0.03; // el resplandor del horizonte
  g = c.createRadialGradient(sun, b.y + 246, 0, sun, b.y + 246, 330);
  g.addColorStop(0, rgb(s3, 0.6)); g.addColorStop(0.4, rgb(s3, 0.2)); g.addColorStop(1, rgb(s3, 0));
  c.fillStyle = g;
  c.fillRect(px, b.y, pw, 280);
  for (let i = 0; i < 130; i++) { // estrellas
    const z = 0.3 + 0.7 * rnd(i, 7), x = ((rnd(i, 1) * 760 - cam * 0.05 * z) % 760 + 760) % 760 - 40, y = rnd(i, 2) * 205;
    const a = cl(night * 1.25 - rnd(i, 5) * 0.75) * (1 - y / 215) * (0.55 + 0.45 * Math.sin(t * (0.6 + rnd(i, 3) * 1.5) + i));
    if (a <= 0.02) continue;
    c.fillStyle = `rgba(255,255,255,${cl(a)})`;
    c.beginPath(); c.arc(b.x + x, b.y + y, 0.5 + z * 0.75, 0, 7); c.fill();
  }
  if (o.aurora > 0) aurora(c, b, t, o.aurora);
  if (o.moon > 0) {
    const x = b.x + 62 - cam * 0.004, y = b.y + 58;
    glowDot(c, x, y, 54, [255, 236, 205], 0.32 * o.moon);
    g = c.createLinearGradient(x - 14, y - 14, x + 14, y + 14);
    g.addColorStop(0, '#FFF8E8'); g.addColorStop(1, '#FFD9A8');
    c.save();
    c.globalAlpha *= o.moon;
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, 15, 0, 7); c.fill();
    c.restore();
  }
  for (let i = 0; i < 5; i++) { // nubes
    const x = ((i * 190 + 40 + t * (3 + i % 2 * 2) - cam * 0.09) % 900 + 900) % 900 - 120, y = 112 + (i * 37) % 72, w = 66 + i % 3 * 26;
    c.save();
    c.globalAlpha *= 0.13 + 0.05 * (i % 2);
    c.fillStyle = rgb(mix(s3, WHITE, 0.5));
    rrect(c, b.x + x, b.y + y, w, 9, 4.5); c.fill();
    rrect(c, b.x + x + w * 0.22, b.y + y - 6, w * 0.46, 10, 5); c.fill();
    c.restore();
  }
  hills(c, b, cam, { base: 226, amp: 20, f: 0.0125, ph: 0.4, top: rgb(mix(s2, s1, 0.42)), low: rgb(mix(s2, s1, 0.7)), far: 0.1 });
  if (o.town != null) town(c, b, t, cam, o.town, [rgb(mix(s1, BLACK, 0.42)), rgb(mix(s1, s2, 0.35))]);
  hills(c, b, cam, { base: 250, amp: 15, f: 0.0105, ph: 2.2, top: rgb(mix(mix(s1, s2, 0.25), BLACK, 0.3)), low: rgb(mix(s0, BLACK, 0.4)), far: 0.42 });
  for (let i = -1; i < 34; i++) {
    const x = i * 122 + rnd(i + 9, 21) * 70 - cam * 0.42;
    if (x < -40 || x > b.w + 40 || rnd(i + 5, 8) < 0.3) continue;
    pine(c, b.x + x, b.y + 262 + rnd(i + 3, 4) * 8, 22 + rnd(i + 2, 6) * 20, rgb(mix(mix(s1, s0, 0.6), BLACK, 0.42)));
  }
  // el suelo: tierra, el filo de luz, pasto y flores
  c.beginPath();
  c.moveTo(px, b.y + b.h + 30);
  for (let x = -30; x <= b.w + 30; x += 6) c.lineTo(b.x + x, b.y + ground(x + cam));
  c.lineTo(b.x + b.w + 30, b.y + b.h + 30);
  c.closePath();
  g = c.createLinearGradient(0, b.y + 264, 0, b.y + b.h);
  g.addColorStop(0, rgb(mix(mix(s0, s1, 0.45), BLACK, 0.32))); g.addColorStop(0.35, rgb(mix(s0, BLACK, 0.62))); g.addColorStop(1, rgb(mix(s0, BLACK, 0.86)));
  c.fillStyle = g;
  c.fill();
  c.save();
  stroke(c, 1.2, rgb(mix(s3, WHITE, 0.2), 0.34));
  c.beginPath();
  for (let x = -30; x <= b.w + 30; x += 6) c[x === -30 ? 'moveTo' : 'lineTo'](b.x + x, b.y + ground(x + cam));
  c.stroke();
  for (let i = 0; i < 46; i++) {
    const x = ((i * 31 + rnd(i, 41) * 22 - cam) % 1440 + 1440) % 1440 - 60;
    if (x > b.w + 20) continue;
    const y = b.y + ground(x + cam) + 1, h = 4 + rnd(i, 42) * 5, sway = Math.sin(t * 1.3 + i) * 1.2;
    stroke(c, 1.3, rgb(mix(s1, s2, 0.3), 0.55));
    c.beginPath(); c.moveTo(b.x + x, y); c.quadraticCurveTo(b.x + x + sway * 0.4, y - h * 0.6, b.x + x + sway, y - h); c.stroke();
    if (i % 6 === 0) { c.fillStyle = rgb(mix(s3, WHITE, 0.35), 0.9); c.beginPath(); c.arc(b.x + x + sway, y - h - 1, 1.7, 0, 7); c.fill(); }
  }
  c.restore();
  for (let i = 0; i < 9; i++) { // luciérnagas
    const x = 40 + ((rnd(i, 51) * 640 - cam * 0.7) % 640 + 640) % 640 + Math.sin(t * 0.5 + i * 2) * 14, y = 214 + rnd(i, 52) * 54 + Math.sin(t * 0.8 + i) * 8;
    glowDot(c, b.x + x, b.y + y, 5.5, [255, 226, 150], 0.6 * (0.5 + 0.5 * Math.sin(t * 1.7 + i * 2.3)) * (0.4 + 0.6 * cl(night)));
  }
  g = c.createLinearGradient(0, b.y, 0, b.y + 46); // hacia el borde de arriba se funde con el negro de la isla
  g.addColorStop(0, 'rgba(0,0,0,0.62)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(px, b.y - 30, pw, 76);
}

/**
 * Michi de pie en su mundo; `y` es el suelo que pisa. Mientras habla (`talk`, 0 a 1) se le mueve la boca.
 * `o`: { pose, talk, tilt, look, squash, dy, shadow, glasses, flip }
 */
export function drawMichi(c, x, y, h, t, o = {}) {
  const pose = o.pose || 'sentado', dy = o.dy || 0;
  c.save();
  c.fillStyle = 'rgba(0,0,0,0.32)';
  c.beginPath(); c.ellipse(x, y, h * 0.42 * (o.shadow ?? 1), h * 0.055, 0, 0, 7); c.fill();
  c.restore();
  if (pose.startsWith('caminando')) { kitten(c, pose, x, y - h * 0.36 + dy, h * 0.74, 0, { breathe: 0, flip: o.flip }); return; }
  const talk = o.talk || 0, open = talk > 0 ? Math.max(0, Math.sin(t * 17) * Math.sin(t * 5.3 + 1)) : 0, tilt = (o.tilt || 0) + talk * Math.sin(t * 3.1) * 0.025;
  kitten(c, pose, x, y - h / 2 + dy, h, 0, { tilt, look: o.look, squash: (o.squash || 0) - 0.02 * open * talk });
  if (open > 0.12) { // la boca: un cuadrito entre las dos comisuras
    const u = h / 19, box = catBounds(pose);
    c.save();
    c.translate(x, y + dy);
    c.rotate(tilt);
    c.fillStyle = '#7c2f3f';
    c.fillRect(-box.w * u / 2 + (15 - box.x0) * u - 0.2, -h + (10 - box.y0) * u + u * 0.15, u + 0.4, u * (0.45 + open));
    c.restore();
  }
  if (o.glasses) glasses(c, x, y - h / 2 + dy, h, '#1c1c1f');
}

/** Al cerrar se sueltan los lienzos de apoyo. */
export function dropWorld() { if (veil) veil.width = veil.height = 0; veil = null; }
