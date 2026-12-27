// =============================================================================
//  modules/michi-pila.js — La pila de la tarjeta grande del Inicio
//
//  Como la pila inteligente del iPhone: la misma tarjeta guarda la hora, el clima,
//  las horas de otras ciudades, la cuenta atrás, el agua y tus enlaces. Se pasa con
//  la rueda o con los puntos de la derecha, y se queda donde la dejaste. Solo salen
//  las que tienen algo que decir: sin ciudad no hay clima, sin fecha no hay cuenta.
// =============================================================================

import { state } from './state.js';
import { isMotionReduced } from './utils.js';
import { getLinks, onLinksChange } from './links.js';
import { askRepaint } from './michi-fotos.js';
import { drawSymbol } from './michi-simbolos.js';
import { hourCells } from '../widgets/weather-hours.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const KEY = 'michi-pila';
const PAD = 22;
const STEP = 60; // lo que hay que girar la rueda para pasar de tarjeta
const QUIET_MS = 180;
const DAY = 86_400_000;
export const HERO = { x: 18, y: 66, w: 262 };
const LINK = { cols: 4, max: 8, size: 40 };

const pile = { key: read(), x: null, v: 0, turn: 0, last: 0, done: false };
let water = null, asked = false;

function read() { try { return localStorage.getItem(KEY) || 'reloj'; } catch { return 'reloj'; } }
function remember(key) { pile.key = key; try { localStorage.setItem(KEY, key); } catch { /* sin guardar */ } }

function watchWater() {
  if (asked) return;
  asked = true;
  const take = (next) => { if (next) { water = next; askRepaint(); } };
  window.notch?.water?.onChange?.(take);
  window.notch?.water?.get?.().then(take).catch(() => {});
  onLinksChange(() => askRepaint());
}

const cityName = (zone) => ({ 'America/Bogota': 'Bogotá', 'America/Mexico_City': 'Ciudad de México', 'America/New_York': 'Nueva York', 'Europe/London': 'Londres', 'Europe/Paris': 'París', 'Asia/Tokyo': 'Tokio', 'America/Los_Angeles': 'Los Ángeles', 'Europe/Berlin': 'Berlín', 'Europe/Rome': 'Roma', 'America/Sao_Paulo': 'São Paulo' }[zone] || String(zone).split('/').pop().replace(/_/g, ' '));

/** Las otras ciudades: hora, diferencia contigo y si allí es de noche. */
export function worldRows(zones, now = new Date(), hour12 = false) {
  const minutes = (zone) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour12: false, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(now).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) / 60000;
  };
  const here = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes()) / 60000;
  const rows = [];
  for (const zone of zones || []) {
    let there;
    try { there = minutes(zone); } catch { continue; } // una zona mal escrita no se enseña
    const diff = there - here, day = Math.floor(there / 1440) - Math.floor(here / 1440);
    const h = Math.floor((((there % 1440) + 1440) % 1440) / 60), m = String(((there % 60) + 60) % 60).padStart(2, '0');
    const hours = Math.abs(diff) / 60, amount = Number.isInteger(hours) ? String(hours) : `${Math.floor(hours)}:${String(Math.abs(diff) % 60).padStart(2, '0')}`;
    rows.push({
      city: cityName(zone), diff, night: h < 6 || h >= 19,
      time: `${hour12 ? h % 12 || 12 : String(h).padStart(2, '0')}:${m}`,
      note: [diff === 0 ? 'Tu hora' : `${diff > 0 ? '+' : '−'}${amount} h`, day > 0 ? 'mañana' : day < 0 ? 'ayer' : ''].filter(Boolean).join(' · '),
    });
  }
  return rows;
}

/** Cuántos días faltan para la fecha (null: sin fecha). */
export function daysLeft(date, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return null;
  const [y, m, d] = date.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY);
}

const liters = (ml) => (ml / 1000).toLocaleString('es-ES', { minimumFractionDigits: ml % 1000 ? 1 : 0, maximumFractionDigits: 2 });

/** Las tarjetas que tocan ahora, en orden. */
export function pileKeys({ settings = {}, weather = null, links = [], hasWater = false, now = new Date() } = {}) {
  const keys = ['reloj'];
  if (settings.weather === true && weather && weather.enabled !== false && weather.temp !== '--') keys.push('clima');
  if (worldRows(settings.worldClockCities, now).some((row) => row.diff !== 0)) keys.push('mundo');
  if (daysLeft(settings.countdownDate, now) != null) keys.push('cuenta');
  if (hasWater) keys.push('agua');
  if (links.length) keys.push('enlaces');
  return keys;
}

const currentKeys = () => pileKeys({ settings: state.settings || {}, weather: state.weather, links: getLinks(), hasWater: Boolean(water) });

/** Lo que el dibujo del Inicio necesita: dónde va la pila y cómo se pinta cada tarjeta. */
export function pileData(dt) {
  watchWater();
  const keys = currentKeys();
  const at = Math.max(0, keys.indexOf(pile.key));
  if (pile.x == null || isMotionReduced()) { pile.x = at; pile.v = 0; }
  else {
    pile.v += ((at - pile.x) * 210 - pile.v * 2 * 0.86 * Math.sqrt(210)) * dt;
    pile.x += pile.v * dt;
    if (Math.abs(at - pile.x) < 0.001 && Math.abs(pile.v) < 0.01) { pile.x = at; pile.v = 0; }
  }
  return { pos: pile.x, keys, at, draw: (key, ctx, w, h, t, d) => CARDS[key]?.(ctx, w, h, t, d) };
}

export const pileMoving = () => pile.v !== 0;
/** ¿Se ve la hora? (entonces la franja de abajo es la música) */
export const pileOnClock = () => currentKeys()[Math.max(0, currentKeys().indexOf(pile.key))] === 'reloj';

function go(index) {
  const keys = currentKeys();
  remember(keys[Math.max(0, Math.min(keys.length - 1, index))]);
  askRepaint();
}

/** La rueda sobre la tarjeta: una tarjeta por gesto. Devuelve si la usó. */
export function pileWheel(dy, now = performance.now()) {
  const keys = currentKeys();
  if (keys.length < 2 || !dy) return false;
  if (now - pile.last > QUIET_MS) { pile.turn = 0; pile.done = false; }
  pile.last = now;
  if (pile.done) return true;
  pile.turn += dy;
  if (Math.abs(pile.turn) >= STEP) { pile.done = true; go(Math.max(0, keys.indexOf(pile.key)) + Math.sign(pile.turn)); }
  return true;
}

/** Los puntos de la derecha, dentro de la tarjeta. */
export function pileDots(n, h) {
  const gap = 11, y0 = h / 2 - ((n - 1) * gap) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: HERO.w - 9, y: y0 + i * gap }));
}

const linkSpots = (n, w, h) => {
  const step = (w - PAD * 2 - 6 - LINK.size) / (LINK.cols - 1), rows = Math.ceil(n / LINK.cols);
  const top = 54 + (h - 54 - 18 - rows * 72 + 12) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: PAD + (i % LINK.cols) * step, y: top + Math.floor(i / LINK.cols) * 72 }));
};

/** Los botones de la tarjeta, en coordenadas de la isla. */
export function pileHits(h) {
  const keys = currentKeys(), key = keys[Math.max(0, keys.indexOf(pile.key))], out = [];
  if (keys.length > 1) pileDots(keys.length, h).forEach((dot, i) => out.push({ x: HERO.x + dot.x - 9, y: HERO.y + dot.y - 5.5, w: 18, h: 11, key: `pila:${i}`, fn: () => go(i) }));
  if (key === 'agua') out.push({ x: HERO.x + PAD, y: HERO.y + h - PAD - 34, w: 104, h: 34, key: 'pila:vaso', hl: 'pill', fn: () => window.notch?.water?.drink?.(water?.cupMl || 250) });
  if (key === 'enlaces') {
    const links = getLinks().slice(0, LINK.max);
    linkSpots(links.length, HERO.w, h).forEach((p, i) => out.push({ x: HERO.x + p.x, y: HERO.y + p.y, w: LINK.size, h: LINK.size, key: `pila:link:${i}`, hl: 'circle', fn: () => window.notch?.links?.open?.(i) }));
  }
  return out;
}

// ---------- El dibujo de cada tarjeta (w × h, con su origen en la esquina) ----------
const SKY = {
  lluvia: ['#33507C', '#141A26'], tormenta: ['#3E3A73', '#15131F'], nieve: ['#4E6485', '#171B22'], frio: ['#2F5F8F', '#121A22'],
  calor: ['#8A4A22', '#1F1512'], sol: ['#2F6FB5', '#14202E'], noche: ['#2B2A5E', '#111019'], nubes: ['#46536A', '#16191F'],
};
const soft = 'rgba(255,255,255,0.62)';

function backdrop(ctx, w, h, [a, b]) {
  const g = ctx.createLinearGradient(0, 0, w * 0.35, h);
  g.addColorStop(0, a); g.addColorStop(1, b);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}

export function skyTone(weather) {
  const falling = weather.falls && !weather.falls.from ? weather.falls.kind : '';
  if (falling) return falling;
  const code = Number(weather.code);
  if (code >= 95) return 'tormenta';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'nieve';
  if (code >= 51) return 'lluvia';
  const clear = weather.code === 0 || weather.code === 1;
  if (clear) return weather.night === true ? 'noche' : weather.temp > 28 ? 'calor' : 'sol';
  return weather.temp < 12 ? 'frio' : 'nubes';
}

const CARDS = {
  clima(ctx, w, h) {
    const s = state.weather, { text, fit, C } = { ...M.H, C: M.C };
    if (!s) return;
    backdrop(ctx, w, h, SKY[skyTone(s)] || SKY.nubes);
    text(ctx, fit(ctx, s.city || 'Clima', w - PAD * 2 - 8, 13, 600), PAD, PAD + 8, 13, 600, C.text, 'left');
    text(ctx, `${Math.round(s.temp)}°`.replace('-', '−'), PAD - 3, PAD + 49, 58, 300, C.text, 'left');
    text(ctx, fit(ctx, s.label || '', 112, 12.5, 500), w - PAD - 8, PAD + 40, 12.5, 500, C.text, 'right');
    if (Number.isFinite(Number(s.max))) text(ctx, `Máx ${Math.round(s.max)}°  Mín ${Math.round(s.min)}°`, w - PAD - 8, PAD + 58, 11.5, 500, soft, 'right');
    const cells = hourCells(s.hours, 5);
    const y = h - 74, step = (w - PAD * 2 - 8) / Math.max(1, cells.length);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(PAD, y - 13, w - PAD * 2 - 8, 1);
    cells.forEach((cell, i) => {
      const x = PAD + step * (i + 0.5), hour = Number(cell.label.slice(0, 2));
      text(ctx, i === 0 ? 'Ahora' : state.settings.hour12 ? `${hour % 12 || 12} ${hour < 12 ? 'am' : 'pm'}` : cell.label.slice(0, 2), x, y + 6, 11, 500, soft, 'center');
      drawSymbol(ctx, cell.icon, x, y + 27, 19, cell.icon === 'i-w-weather' ? '#FFD36B' : '#FFFFFF');
      text(ctx, cell.temp, x, y + 50, 12.5, 600, C.text, 'center');
    });
  },
  mundo(ctx, w, h) {
    const { text, fit } = M.H, C = M.C;
    const rows = worldRows(state.settings.worldClockCities, new Date(), state.settings.hour12).slice(0, 4), step = (h - 20) / rows.length;
    const big = rows.length > 2 ? 24 : 34;
    rows.forEach((row, i) => {
      const cy = 10 + step * (i + 0.5);
      if (i) { ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(PAD, cy - step / 2, w - PAD * 2 - 8, 1); }
      text(ctx, fit(ctx, row.city, 104, 14, 600), PAD, cy - 9, 14, 600, C.text, 'left');
      drawSymbol(ctx, row.night ? 'i-w-moon' : 'i-w-weather', PAD + 6, cy + 10, 12, row.night ? '#B9B0FF' : '#FFD36B', 2.2);
      text(ctx, row.note, PAD + 17, cy + 10.5, 11.5, 500, C.text2, 'left');
      text(ctx, row.time, w - PAD - 8, cy + 1, big, 300, C.text, 'right');
    });
  },
  cuenta(ctx, w, h) {
    const { text, fit } = M.H, C = M.C, s = state.settings, n = daysLeft(s.countdownDate) ?? 0;
    const title = s.countdownTitle || 'Tu fecha';
    const [y, m, d] = String(s.countdownDate).split('-').map(Number);
    text(ctx, n > 0 ? (n === 1 ? 'Falta' : 'Faltan') : n === 0 ? 'Llegó el día' : 'Ya pasó', PAD, PAD + 8, 13, 500, C.text2, 'left');
    const big = n === 0 ? 'Hoy' : String(Math.abs(n)), size = big.length > 3 ? 66 : 84;
    text(ctx, big, PAD - 4, PAD + 62, size, 300, C.text, 'left');
    if (n !== 0) { ctx.font = `300 ${size}px ${M.H.FONT}`; text(ctx, n < 0 ? (n === -1 ? 'día atrás' : 'días atrás') : n === 1 ? 'día' : 'días', PAD + ctx.measureText(big).width + 4, PAD + 84, 15, 500, C.text2, 'left'); }
    text(ctx, fit(ctx, title, w - PAD * 2 - 8, 14, 600), PAD, h - PAD - 25, 14, 600, C.text, 'left');
    text(ctx, new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }), PAD, h - PAD - 6, 12, 450, C.text2, 'left');
  },
  agua(ctx, w, h, t, d) {
    const { text } = M.H, C = M.C, ml = water?.consumedMl || 0, goal = water?.targetMl || 2000, k = Math.min(1, ml / goal);
    pile.level = pile.level == null || d.still ? k : pile.level + (k - pile.level) * 0.08; // el agua sube despacio
    const top = h - (h - 8) * pile.level * 0.94;
    if (pile.level > 0.004) for (const [phase, speed, alpha] of [[0, 0.9, 0.35], [2.1, 1.3, 0.6]]) {
      const g = ctx.createLinearGradient(0, top, 0, h);
      g.addColorStop(0, `rgba(64,176,255,${alpha})`); g.addColorStop(1, `rgba(18,84,190,${alpha})`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(0, h);
      for (let x = 0; x < w + 6; x += 6) ctx.lineTo(x, top + Math.sin(x / 34 + phase + (d.still ? 0 : t * speed)) * 3.2);
      ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
    }
    text(ctx, 'Agua de hoy', PAD, PAD + 8, 13, 500, 'rgba(255,255,255,0.72)', 'left');
    text(ctx, liters(ml), PAD - 2, PAD + 56, 64, 300, C.text, 'left');
    ctx.font = `300 64px ${M.H.FONT}`;
    text(ctx, 'L', PAD + ctx.measureText(liters(ml)).width + 4, PAD + 74, 18, 500, C.text, 'left');
    text(ctx, ml >= goal ? 'Meta cumplida' : `de ${liters(goal)} L`, PAD, PAD + 102, 12.5, 500, 'rgba(255,255,255,0.72)', 'left');
    const bw = 104, y = h - PAD - 34;
    ctx.fillStyle = 'rgba(255,255,255,0.2)'; M.H.rrect(ctx, PAD, y, bw, 34, 17); ctx.fill();
    text(ctx, `+ ${water?.cupMl || 250} ml`, PAD + bw / 2, y + 17.5, 13, 600, C.text, 'center');
  },
  enlaces(ctx, w, h) {
    const { text, fit } = M.H, C = M.C, links = getLinks().slice(0, LINK.max), r = LINK.size / 2;
    text(ctx, 'Enlaces', PAD, PAD + 8, 13, 500, C.text2, 'left');
    linkSpots(links.length, w, h).forEach((p, i) => {
      const link = links[i], cx = p.x + r, cy = p.y + r;
      ctx.fillStyle = link.color || '#3A3A3D'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      if (link.logo?.path) {
        ctx.save(); ctx.translate(cx - 10, cy - 10); ctx.scale(20 / 24, 20 / 24); ctx.fillStyle = link.textColor || '#fff';
        ctx.fill(new Path2D(link.logo.path)); ctx.restore();
      } else text(ctx, link.initial || '·', cx, cy + 0.5, 17, 600, link.textColor || '#fff', 'center');
      text(ctx, fit(ctx, link.name || '', 54, 10.5, 500), cx, p.y + LINK.size + 11, 10.5, 500, C.text2, 'center');
    });
  },
};
