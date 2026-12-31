// =============================================================================
//  renderer/modules/bienvenida-dibujo.js — Lo que se ve en cada paso de la bienvenida
// -----------------------------------------------------------------------------
//  hola: Michi cae en su mundo y cuenta lo que hace · nombre · ciudad · fin: su
//  constelación y tus atajos (también cierra el recorrido Premium).
//  Cada vista: { lines(d), draw(c, b, t, p) }. `p`: segundos desde que apareció.
//  Los datos los ponen bienvenida.js y recorrido.js; el escenario, michi-tarjeta.js.
// =============================================================================

import { cl, lerp, sm, eo } from './michi-mundo.js';
import { ui, W, SX, SR, SW, FY, T2, T3, GREEN, FONT, glass, speak, foot, tile, keys, width, fit, label, pop, ease, hit, rainbow, rainbowAt, weatherIcon, cloud, drops, cover, wave } from './tarjeta-piezas.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const { glowDot, sparkle, dayStar, up, text, rrect, stroke, check, kitten } = M?.H || {};

// --- 1. Hola ---
const HOLA = (d) => ['Vivo aquí arriba, en tu pantalla', 'Te digo cómo está el día', 'Pongo tu música', 'Escribo lo que me dictas', d.premium ? 'Y te respondo, hasta sin internet' : 'Y te respondo lo que preguntes'];
export const HOLA_AT = [1, 2.35, 3.5, 4.6, 5.8];
/** Qué frase va y si la está diciendo. */
export function holaAt(p) { let i = 0; while (i < 4 && p > HOLA_AT[i + 1]) i += 1; return i; }
export const holaWords = (d, i) => HOLA(d)[i].split(' ').length;
const TILE_AT = [[34, 102], [34, 184], [492, 102], [492, 184]], TILE_GLOW = [[255, 205, 120], [255, 120, 160], [255, 110, 140], [160, 120, 255]];

function hola(c, b, t, p) {
  const d = ui.d, cx = b.x + W / 2, i = holaAt(p), a = ease(p, 0.35, 0.5);
  c.save();
  c.globalAlpha *= a;
  c.translate(0, (1 - a) * 10);
  c.letterSpacing = '-1px';
  text(c, 'Hola, soy Michi', cx, b.y + 46, 34, 800, '#fff', 'center');
  c.restore();
  const q = p - HOLA_AT[i];
  if (q > 0 || i) {
    const s = HOLA(d)[i];
    c.save();
    if (i < 4) c.globalAlpha *= 1 - sm((p - HOLA_AT[i + 1] + 0.16) / 0.16);
    speak(c, s, cx - width(c, s, 16, 600) / 2, b.y + 78, 16, 600, [255, 255, 255], 0.86, q, 0.07);
    c.restore();
  }
  TILE_AT.forEach(([x, y], j) => {
    const k = pop(p, 0.55 + j * 0.09, 0.55);
    if (k <= 0) return;
    const on = d.still ? 0 : i === j + 1 ? sm((p - HOLA_AT[j + 1]) / 0.25) : i > j + 1 ? 1 - sm((p - HOLA_AT[j + 2]) / 0.4) : 0, w = 154, h = 70;
    const z = (0.7 + 0.3 * k) * (1 + 0.055 * on);
    c.save();
    c.translate(b.x + x + w / 2, b.y + y + h / 2 + (d.still ? 0 : Math.sin(t * 1.1 + j * 1.6) * 2.4));
    c.scale(z, z);
    c.translate(-w / 2, -h / 2);
    c.globalAlpha *= cl(k) * (0.9 + 0.1 * on);
    if (on > 0) glowDot(c, w / 2, h / 2, 120, TILE_GLOW[j], 0.42 * on);
    glass(c, 0, 0, w, h, 20);
    if (j === 0) {
      const wx = d.weather || { temp: 24, label: 'Algo de nubes', icon: 'cloud-sun' };
      weatherIcon(c, 32, 37, 19, t, wx.icon, wx.night);
      text(c, `${wx.temp}°`, 62, 28, 23, 700, '#fff', 'left');
      label(c, wx.label, 62, 50, 11.5, 500, T2, 84);
    } else if (j === 1) {
      cover(c, 12, 12, 46, 11);
      text(c, 'Luna nueva', 68, 26, 13, 600, '#fff', 'left');
      wave(c, 68, 48, 72, 13, t, 17, rainbowAt);
    } else if (j === 2) {
      const s = 'Llego en diez minutos', n = p > HOLA_AT[3] ? Math.floor(cl((p - HOLA_AT[3] - 0.1) / 0.95) * s.length) : 0;
      tile(c, 12, 12, 28, 'mic');
      text(c, 'Dictado', 48, 26.5, 13, 600, '#fff', 'left');
      if (n) text(c, s.slice(0, n), 13, 54, 12, 500, T2, 'left'); else wave(c, 13, 54, 128, 24, t, 9);
    } else {
      const s = 'Resume esto', n = p > HOLA_AT[4] ? Math.floor(cl((p - HOLA_AT[4] - 0.1) / 0.7) * s.length) : 0;
      tile(c, 12, 12, 28, 'ai');
      text(c, d.premium ? 'IA local' : 'IA rápida', 48, 26.5, 13, 600, '#fff', 'left');
      c.fillStyle = 'rgba(255,255,255,0.12)';
      rrect(c, 12, 45, 130, 17, 8.5); c.fill();
      text(c, n ? s.slice(0, n) : 'Pregúntame algo', 20, 54, 11, 500, n ? '#fff' : T3, 'left');
    }
    c.restore();
  });
  foot(p, { main: 'Seguir', ghost: 'Saltar' });
}

// --- 2. Tu nombre ---
const NAME_Z = 70;
const blink = (t) => ui.d.still || Math.sin(t * 6) > -0.25;
/** El trozo elegido con el ratón o el teclado, detrás de las letras. */
function selection(c, field, x, y0, h, at) {
  if (!field.focused || field.end <= field.start) return;
  c.fillStyle = 'rgba(255,255,255,0.26)';
  rrect(c, x + at(field.start), y0, at(field.end) - at(field.start), h, 5); c.fill();
}

function nombre(c, b, t, p) {
  const d = ui.d, f = d.name, s = f.text, x = b.x + SX, y = b.y + 150, a = ease(p, 0.35, 0.45);
  c.save();
  c.globalAlpha *= a;
  c.letterSpacing = '-2px';
  let z = NAME_Z;
  while (z > 24 && width(c, s || 'Tu nombre', z, 800) > SW - 16) z -= 2;
  const at = (n) => width(c, s.slice(0, n), z, 800);
  ui.field = { x: SX, y: 112, w: SW, h: 76, size: z, spacing: -2, weight: 800, left: 2 };
  if (!s) text(c, 'Tu nombre', x + 2, y, z, 800, 'rgba(255,255,255,0.30)', 'left');
  selection(c, f, x + 2, y - z * 0.5, z, at);
  [...s].forEach((letter, i) => {
    const since = d.still ? 9 : t - (f.at[i] ?? -9), k = d.still ? 1 : up(since, 0, 0.42), left = at(i), w = at(i + 1) - left, cx = x + 2 + left + w / 2, l = 1 - cl(since / 0.6);
    const g = c.createLinearGradient(0, -z * 0.45, 0, z * 0.45);
    g.addColorStop(0, '#fff'); g.addColorStop(1, '#FFD3E2');
    c.save();
    c.translate(cx, y);
    c.scale(k, k);
    if (l > 0) glowDot(c, 0, 0, 54, [255, 190, 220], 0.7 * l);
    c.shadowColor = 'rgba(255,150,200,0.55)'; c.shadowBlur = 16;
    c.fillStyle = g;
    c.font = `800 ${z}px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(letter, 0, 0);
    c.restore();
    if (l > 0 && l < 1) for (let j = 0; j < 5; j++) { const an = j * 1.26 + i, r = (1 - l) * 46; sparkle(c, cx + Math.cos(an) * r, y + Math.sin(an) * r * 0.8, 5 * l, an, '#FFF1D6'); }
  });
  if (f.focused && f.end === f.start && blink(t)) {
    c.fillStyle = '#FF8FB6';
    rrect(c, s ? x + 2 + at(f.start) + (f.start === s.length ? 3 : -1.5) : x - 4, y - z * 0.42, 3, z * 0.84, 1.5); c.fill();
  }
  c.letterSpacing = '0px';
  c.fillStyle = 'rgba(255,255,255,0.22)';
  rrect(c, x, b.y + 196, SW, 1.5, 0.7); c.fill();
  c.fillStyle = rainbow(c, x, SW);
  rrect(c, x, b.y + 195.5, SW * f.line, 2.5, 1.2); c.fill();
  c.restore();
  const k = ease(p, 0.6, 0.45);
  c.save();
  c.globalAlpha *= k;
  c.translate(0, (1 - k) * 8);
  glass(c, x, b.y + 209, SW, 54, 27);
  text(c, 'Así se verá en tu isla', x + 22, b.y + 236.5, 13, 600, '#fff', 'left');
  const h = s.trim() ? `${d.hello}, ${s.trim()}` : d.hello, max = SW - 22 - width(c, 'Así se verá en tu isla', 13, 600) - 22 - 62 - 7, hz = fit(c, h, 14, 600, max), w = Math.min(max, width(c, h, hz, 600)) + 62, ix = b.x + SR - w - 7;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 16;
  c.fillStyle = '#000';
  rrect(c, ix, b.y + 216, w, 40, 20); c.fill();
  c.restore();
  kitten(c, 'sentado', ix + 25, b.y + 236, 25, 0, {});
  label(c, h, ix + 44, b.y + 236.5, 14, 600, '#fff', max);
  c.restore();
  foot(p, { main: 'Seguir', ghost: 'Saltar' });
}

// --- 3. Tu ciudad ---
const cityLines = (d) => {
  if (d.city.state === 'unknown') return ['No encuentro esa ciudad', 'Prueba a escribirla de otra forma.'];
  if (d.city.state === 'offline') return ['Ahora no hay internet', 'Puedes ponerla después en Ajustes, en Widgets de Inicio.'];
  if (d.city.state === 'many') return ['Hay más de una', '¿Cuál es la tuya? Elígela y seguimos.'];
  return d.who ? [`Mucho gusto, ${d.who}`, '¿En qué ciudad estás? Ese nombre va solo a Open-Meteo.'] : ['¿En qué ciudad estás?', 'Es para el clima. Ese nombre va solo a Open-Meteo.'];
};

function ciudad(c, b, t, p) {
  const d = ui.d, f = d.city, s = f.text, x = b.x + SX, a = ease(p, 0.35, 0.45), got = f.state === 'found' || f.state === 'many', q = !got ? -1 : d.still ? 9 : t - f.at;
  c.save();
  c.globalAlpha *= a;
  c.translate(0, (1 - a) * 8);
  glass(c, x, b.y + 106, SW, 44, 22);
  stroke(c, 1.8, q > 0 ? GREEN : 'rgba(255,255,255,0.8)');
  c.save();
  c.translate(x + 24, b.y + 126);
  if (f.state === 'busy' && !d.still) { c.lineCap = 'round'; c.beginPath(); c.arc(0, 2, 7, t * 6, t * 6 + 4.2); c.stroke(); } else {
    c.beginPath(); c.arc(0, -1, 6, Math.PI * 0.86, Math.PI * 0.14); c.quadraticCurveTo(4, 5, 0, 9); c.quadraticCurveTo(-4, 5, -5.5, 1.5); c.stroke();
    c.beginPath(); c.arc(0, -1.5, 1.9, 0, 7); c.stroke();
  }
  c.restore();
  ui.field = { x: SX, y: 106, w: SW, h: 44, size: 16, spacing: 0, weight: 600, left: 42 };
  const at = (n) => width(c, s.slice(0, n), 16, 600), w = width(c, s, 16, 600), over = Math.max(0, w - (SW - 90));
  c.save();
  c.beginPath(); c.rect(x + 40, b.y + 106, SW - 78, 44); c.clip();
  c.translate(-Math.min(over, f.scroll || 0), 0);
  selection(c, f, x + 42, b.y + 118, 21, at);
  text(c, s || 'Tu ciudad', x + 42, b.y + 128.5, 16, 600, s ? '#fff' : 'rgba(255,255,255,0.42)', 'left');
  if (f.focused && f.end === f.start && !(got && f.start === s.length) && blink(t)) { c.fillStyle = '#fff'; c.fillRect(x + (s ? 43 + at(f.start) : 40), b.y + 119, 2, 19); }
  c.restore();
  if (q > 0) {
    const k = d.still ? 1 : eo(q / 0.35), room = SW - 50 - w - 44;
    c.save();
    c.globalAlpha *= k;
    if (room > 40 && f.place?.where) label(c, f.place.where, x + 50 + w + (1 - k) * 8, b.y + 129, 13, 500, T2, room);
    check(c, x + SW - 24, b.y + 128, 10, GREEN, d.still ? 1 : cl(q / 0.35), 2.2);
    c.restore();
  }
  c.restore();
  if (q > 0 && (f.weather || f.state === 'many')) forecast(c, b, t, q); else teaser(c, b, t, p);
  foot(p, { main: f.wait ? 'Buscando…' : 'Seguir', ghost: 'Ahora no' });
}

/** El clima de tu ciudad: ahora y las próximas horas (o, si hay varias que se llaman igual, cuál es la tuya). */
function forecast(c, b, t, q) {
  const d = ui.d, f = d.city, wx = f.weather, x = b.x + SX, k = pop(q, 0.1, 0.5);
  c.save();
  c.globalAlpha *= cl(k);
  c.translate(0, (1 - k) * 14);
  glass(c, x, b.y + 160, SW, 100, 22);
  c.fillStyle = 'rgba(16,20,48,0.55)';
  rrect(c, x + 1, b.y + 161, SW - 2, 98, 21); c.fill();
  if (wx) {
    weatherIcon(c, x + 42, b.y + 206, 27, t, wx.icon, wx.night);
    c.save();
    c.letterSpacing = '-1.5px';
    text(c, `${Math.round(wx.temp * (d.still ? 1 : eo((q - 0.1) / 0.7)))}°`, x + 80, b.y + 197, 42, 700, '#fff', 'left');
    c.restore();
    label(c, wx.label, x + 82, b.y + 225, 12.5, 600, '#fff', 118);
    text(c, `Máx. ${wx.max}°  Mín. ${wx.min}°`, x + 82, b.y + 242, 11.5, 500, T2, 'left');
  } else { weatherIcon(c, x + 60, b.y + 200, 30, t); text(c, 'Mirando el clima…', x + 100, b.y + 211, 12.5, 600, T2, 'left'); }
  c.fillStyle = 'rgba(255,255,255,0.14)';
  c.fillRect(x + 206, b.y + 176, 1, 68);
  if (f.state === 'many') {
    f.places.forEach((place, i) => {
      const y = 166 + i * 30 + (3 - f.places.length) * 15, on = f.pick === i, a = ease(q, 0.3 + i * 0.08, 0.35), id = `place:${i}`;
      c.save();
      c.globalAlpha *= a;
      if (on || d.hover === id) { c.fillStyle = on ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.1)'; rrect(c, x + 214, b.y + y, SW - 222, 28, 14); c.fill(); }
      label(c, place.where || place.name, x + 226, b.y + y + 14.5, 12.5, 600, '#fff', SW - 222 - (on ? 40 : 24));
      if (on) check(c, x + SW - 24, b.y + y + 14, 7, GREEN, 1, 1.7);
      c.restore();
      hit(id, [place.name, place.where].filter(Boolean).join(', '), SX + 214, y, SW - 222, 28, { on, radio: true });
    });
  } else if (wx) {
    [{ hour: 'Ahora', temp: wx.temp, icon: wx.icon, night: wx.night }, ...(wx.hours || []).slice(0, 3)].forEach((o, j) => {
      const a = ease(q, 0.35 + j * 0.08, 0.4), cx = x + 236 + j * 52;
      c.save();
      c.globalAlpha *= a;
      c.translate(0, (1 - a) * 8);
      text(c, o.hour, cx, b.y + 181, 11.5, 600, j ? T2 : '#fff', 'center');
      weatherIcon(c, cx, b.y + 209, 11, t + j, o.icon, o.night);
      text(c, `${o.temp}°`, cx, b.y + 239, 13, 600, '#fff', 'center');
      c.restore();
    });
  }
  c.restore();
}

/** Lo que tendrás al decirla: tres muestras que se mueven. */
function teaser(c, b, t, p) {
  const x = b.x + SX, k = ease(p, 0.6, 0.5);
  c.save();
  c.globalAlpha *= k * 0.9;
  ['Clima', 'Lluvia', 'Salida del sol'].forEach((name, j) => {
    const x0 = x + j * 146, cx = x0 + 68;
    glass(c, x0, b.y + 162, 136, 96, 20, 0.8);
    if (j === 0) weatherIcon(c, cx, b.y + 199, 22, t);
    if (j === 1) { cloud(c, cx, b.y + 193, 22, 0.95); drops(c, cx, b.y + 206, 22, t); }
    if (j === 2) {
      const y = b.y + 214 - 14 * (ui.d.still ? 1 : 0.5 + 0.5 * Math.sin(t * 0.9));
      c.save();
      c.beginPath(); c.rect(x0 + 30, b.y + 168, 76, 45); c.clip();
      glowDot(c, cx, y, 34, [255, 190, 100], 0.6);
      c.fillStyle = '#FFC45C';
      c.beginPath(); c.arc(cx, y, 14, 0, 7); c.fill();
      c.restore();
      stroke(c, 2, 'rgba(255,255,255,0.7)');
      c.lineCap = 'round';
      c.beginPath(); c.moveTo(x0 + 42, b.y + 214); c.lineTo(x0 + 94, b.y + 214); c.stroke();
    }
    text(c, name, cx, b.y + 239, 12.5, 600, '#fff', 'center');
  });
  c.restore();
}

// --- El final: la constelación de Michi y tus atajos ---
const PT = [[-0.72, -0.95], [-0.32, -0.5], [0.32, -0.5], [0.72, -0.95], [0.9, -0.05], [0.56, 0.56], [0, 0.8], [-0.56, 0.56], [-0.9, -0.05]];
const GOLD = [PT[0], PT[3], [-0.34, 0.04], [0.34, 0.04]]; // las cuatro estrellas: las orejas y los ojos
export const starX = (i) => 43 + i * 25;

function constellation(c, b, t, p) {
  const d = ui.d, cx = b.x + 196, cy = b.y + 116, R = 86, at = ([x, y]) => [cx + x * R, cy + y * R], n = PT.length;
  c.save();
  c.shadowColor = 'rgba(190,175,255,0.95)'; c.shadowBlur = 9;
  for (let i = 0; i < n; i++) { // las líneas, una tras otra
    const k = sm((p - 0.95) * 9 - i);
    if (k <= 0) continue;
    const [x0, y0] = at(PT[i]), [x1, y1] = at(PT[(i + 1) % n]);
    stroke(c, 1.5, 'rgba(222,215,255,0.75)');
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(lerp(x0, x1, k), lerp(y0, y1, k)); c.stroke();
  }
  c.restore();
  PT.forEach((q, i) => {
    if (i === 0 || i === 3) return;
    const k = up(p, 0.9 + i * 0.11, 0.4), [x, y] = at(q);
    if (k > 0) { glowDot(c, x, y, 10, [200, 190, 255], 0.6 * cl(k)); c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, 2.3 * k, 0, 7); c.fill(); }
  });
  const nose = up(p, 2, 0.5), [nx, ny] = at([0, 0.34]);
  if (nose > 0) { glowDot(c, nx, ny, 12, [242, 160, 182], 0.7); c.fillStyle = '#F2A0B6'; c.beginPath(); c.arc(nx, ny, 3 * nose, 0, 7); c.fill(); }
  GOLD.forEach((g, i) => {
    const q = (p - 0.12 - i * 0.13) / 0.75, k = sm(q), [x1, y1] = at(g), bend = 46 * (i % 2 ? -1 : 1);
    // en el recorrido salen de tus cuatro estrellas; sin él, caen del cielo
    const x0 = d.stars ? b.x + starX(i) : b.x + 100 + i * 160, y0 = d.stars ? b.y + FY : b.y - 10;
    const spot = (kk) => [lerp(x0, x1, kk) - Math.sin(kk * Math.PI) * bend, lerp(y0, y1, kk)], [x, y] = spot(k);
    if (!d.stars && q <= 0) return;
    if (d.stars && d.stars[i] == null) { dayStar(c, x, y, 8 + 1.4 * k, t, 0, d.still); return; } // la que dejaste para luego va a su sitio, sin encender
    if (q > 0 && q < 1) for (let j = 1; j < 9; j++) glowDot(c, ...spot(Math.max(0, k - j * 0.022)), 7 - j * 0.6, [255, 226, 160], 0.42 * (1 - j / 9));
    const land = q >= 1 ? Math.exp(-(q - 1) * 5) : 0, s = (7 + 3 * k) * (d.still ? 1 : 0.9 + 0.1 * Math.sin(t * 2 + i * 1.7)) * (1 + 0.6 * land);
    glowDot(c, x, y, s * (2.6 + 2 * land), [255, 232, 180], 0.55 + 0.3 * land);
    sparkle(c, x, y, s, 0, '#FFF6DC');
  });
}

function fin(c, b, t, p) {
  const d = ui.d, x = b.x + 376, max = SR - 376;
  constellation(c, b, t, p);
  const a = ease(p, 1.3, 0.5);
  c.save();
  c.globalAlpha *= a;
  c.translate((1 - a) * 14, 0);
  c.letterSpacing = '-.8px';
  label(c, d.who ? `Listo, ${d.who}` : 'Listo', x, b.y + 50, 31, 800, '#fff', max);
  c.letterSpacing = '0px';
  text(c, 'Aquí arriba estoy si me necesitas.', x, b.y + 79, 14, 500, T2, 'left');
  c.restore();
  d.shortcuts.forEach(([name, list, icon], i) => {
    const k = pop(p, 1.6 + i * 0.1, 0.5), w = 134, h = 78;
    if (k <= 0) return;
    c.save();
    c.globalAlpha *= cl(k);
    c.translate(x + (i % 2) * 140 + w / 2, b.y + 104 + (i >> 1) * 86 + h / 2);
    c.scale(0.8 + 0.2 * k, 0.8 + 0.2 * k);
    c.translate(-w / 2, -h / 2);
    glass(c, 0, 0, w, h, 20);
    tile(c, 12, 11, 26, icon);
    text(c, name, 45, 24.5, 13, 600, '#fff', 'left');
    keys(c, list, 12, 56, w - 24);
    c.restore();
  });
  foot(p - 2, { main: 'Empezar' });
  const k = ease(p, 2.3, 0.5);
  c.save();
  c.globalAlpha *= k;
  text(c, 'La repites en Ajustes, General', b.x + 34, b.y + FY + 0.5, 12, 500, T3, 'left');
  c.restore();
}

export const WELCOME_VIEWS = {
  hola: { draw: hola },
  nombre: { lines: () => ['¿Cómo te llamas?', 'Así te saludo cada mañana, tarde y noche.'], draw: nombre },
  ciudad: { lines: cityLines, draw: ciudad },
  fin: { draw: fin },
};
