// =============================================================================
//  renderer/modules/recorrido-dibujo.js — Las tarjetas del recorrido Premium
// -----------------------------------------------------------------------------
//  Dibuja, en el mismo panel de la bienvenida (640 × 300), cada paso de
//  recorrido.js: a la izquierda lo que hace Michi, a la derecha el texto y los
//  botones, y abajo las cuatro estrellas que vas ganando. Al final esas estrellas
//  son las orejas y los ojos de su constelación.
//
//  Los botones se dibujan aquí, pero los que se pulsan son de verdad: drawTour
//  devuelve dónde quedó cada uno (`hits`) y recorrido.js pone encima un botón
//  transparente con su nombre, para el ratón, el teclado y el lector de pantalla.
// =============================================================================

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const { glowDot, starField, sparkle, dayStar, ambient, wipeText, up, rnd, text, num, rrect, stroke, check, kitten, kittenLaptop, michiHop, voiceRibbons, burst, glasses, aiLogo } = M?.H || {};

export const W = 640;
export const H = 300;
const B = { x: 0, y: 0, w: W, h: H };
const FONT = 'Inter, "Segoe UI", sans-serif';
const T1 = '#fff', T2 = 'rgba(255,255,255,0.62)', T3 = 'rgba(255,255,255,0.4)', SOFT = 'rgba(255,255,255,0.56)';
const GREEN = '#30D158', AMBER = '#FFB45E';
const RAINBOW = ['#FF9A3C', '#FF5E8A', '#B36BFF', '#5B8CFF', '#36D1E6'];
const LX = 116, LY = 150; // el centro de Michi
const RX = 226, RR = 602, RW = RR - RX, FY = 258; // la columna del texto y la línea de abajo
const STEP_HUE = { prep: [232, 131, 90], copiar: [84, 140, 255], dictar: [255, 94, 138], hey: [40, 196, 190], ia: [150, 104, 255], fin: [112, 92, 255] };

const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, k) => a + (b - a) * k;
const sm = (x) => { const q = cl(x); return q * q * (3 - 2 * q); };
const eo = (x) => 1 - (1 - cl(x)) ** 3;
export const smoothstep = sm;
export const percent = (k) => `${Math.floor(cl(k) * 100)} %`;

let hits = [];
let D = null; // lo que se dibuja en este cuadro (ver drawTour)

const width = (c, s, z, w) => { c.font = `${w} ${z}px ${FONT}`; return c.measureText(s).width; };
/** El tamaño con el que `s` cabe en `max`: un nombre largo no se sale. */
const fitSize = (c, s, z, w, max) => Math.min(z, Math.max(11, z * max / Math.max(1, width(c, s, z, w))));
const hit = (id, label, x, y, w, h, extra) => hits.push({ id, label, x, y, w, h, ...extra });
const hot = (id) => (D.hover === id ? 1 : 0);

function title(c, s, x, y, z = 25, max = RW) {
  c.save();
  c.letterSpacing = '-0.6px';
  text(c, s, x, y, fitSize(c, s, z, 700, max), 700, T1, 'left');
  c.restore();
}

function para(c, s, x, y, w, z = 13.5, col = T2, lh = 19.5) {
  c.font = `500 ${z}px ${FONT}`;
  const lines = [];
  let line = '';
  for (const word of s.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (c.measureText(next).width > w && line) { lines.push(line); line = word; } else line = next;
  }
  lines.push(line);
  lines.forEach((l, i) => text(c, l, x, y + i * lh, z, 500, col, 'left'));
}

function mainBtn(c, id, s, xr, cy) {
  const w = Math.max(96, Math.ceil(width(c, s, 13.5, 600)) + 36), k = 1 - 0.05 * (D.pressed(id));
  c.save();
  c.translate(xr - w / 2, cy);
  c.scale(k, k);
  c.fillStyle = hot(id) ? 'rgba(255,255,255,0.88)' : '#fff';
  rrect(c, -w / 2, -18, w, 36, 18); c.fill();
  text(c, s, 0, 0.5, 13.5, 600, '#000', 'center');
  c.restore();
  hit(id, s, xr - w, cy - 18, w, 36, { main: true });
  return w;
}

function ghost(c, id, s, xr, cy) {
  const w = width(c, s, 13.5, 600);
  text(c, s, xr - 18 - w, cy + 0.5, 13.5, 600, hot(id) ? '#fff' : 'rgba(255,255,255,0.6)', 'left');
  hit(id, s, xr - 36 - w, cy - 18, w + 36, 36);
}

function miniBtn(c, id, s, xr, cy, label) {
  const w = Math.ceil(width(c, s, 12.5, 600)) + 26, k = 1 - 0.05 * D.pressed(id);
  c.save();
  c.translate(xr - w / 2, cy);
  c.scale(k, k);
  c.fillStyle = hot(id) ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.14)';
  rrect(c, -w / 2, -14, w, 28, 14); c.fill();
  text(c, s, 0, 0.5, 12.5, 600, '#fff', 'center');
  c.restore();
  hit(id, label || s, xr - w, cy - 14, w, 28);
}

function toggle(c, id, xr, cy, k, label) {
  const w = 38, h = 22, x = xr - w;
  c.fillStyle = 'rgba(255,255,255,0.2)';
  rrect(c, x, cy - h / 2, w, h, h / 2); c.fill();
  if (k > 0) { c.save(); c.globalAlpha *= k; c.fillStyle = GREEN; rrect(c, x, cy - h / 2, w, h, h / 2); c.fill(); c.restore(); }
  c.fillStyle = '#fff';
  c.beginPath(); c.arc(x + 11 + 16 * k, cy, 9, 0, 7); c.fill();
  hit(id, label, x - 4, cy - 15, w + 8, 30, { on: k > 0.5 });
}

function mic(c, x, y, s) {
  const u = s / 24;
  c.save();
  c.translate(x - s / 2, y - s / 2);
  c.scale(u, u);
  stroke(c, 2.4, '#fff');
  c.lineCap = 'round';
  rrect(c, 9, 3, 6, 11, 3); c.stroke();
  c.beginPath(); c.arc(12, 11.5, 6.5, 0, Math.PI); c.moveTo(12, 18); c.lineTo(12, 21); c.stroke();
  c.restore();
}

const TILES = { mic: ['#FF6482', '#FF2D55'], ai: ['#A67CFF', '#5E5CE6'], gem: ['rgba(91,140,255,0.22)', 'rgba(91,140,255,0.22)'] };
function tile(c, x, y, s, kind) {
  const g = c.createLinearGradient(x, y, x + s, y + s), m = x + s / 2, n = y + s / 2;
  TILES[kind].forEach((col, i) => g.addColorStop(i, col));
  c.fillStyle = g;
  rrect(c, x, y, s, s, s * 0.29); c.fill();
  if (kind === 'mic') mic(c, m, n, s * 0.62);
  else if (kind === 'ai') { sparkle(c, m - 1.5, n + 1, s * 0.3, 0, '#fff'); sparkle(c, m + 6.5, n - 6, s * 0.13, 0, '#fff'); } else aiLogo(c, 'Gemini', m - s * 0.28, n - s * 0.28, s * 0.56);
}

// Teclas grandes: respiran en orden para invitarte y se llenan de blanco al pulsarlas de verdad
const capW = (c, s, h) => Math.max(h, Math.ceil(width(c, s, h * 0.36, 600)) + h * 0.62);
function caps(c, keys, x, cy, h, p, press) {
  let cx = x;
  keys.forEach((s, i) => {
    const w = capW(c, s, h), dn = press?.[i] || 0, q = ((p - 0.9 - i * 0.16) % 2.4 + 2.4) % 2.4;
    const inv = !D.still && p > 0.9 && dn <= 0 ? Math.sin(cl(q / 0.55) * Math.PI) : 0, a = D.still ? 1 : up(p, 0.18 + i * 0.07, 0.55);
    c.save();
    c.translate(cx + w / 2, cy + 2.5 * dn);
    c.scale(a * (1 - 0.05 * dn), a * (1 - 0.05 * dn));
    if (dn > 0 || inv > 0) glowDot(c, 0, 0, h * 1.5, [255, 255, 255], 0.2 * dn + 0.07 * inv);
    c.fillStyle = 'rgba(255,255,255,0.07)';
    rrect(c, -w / 2, -h / 2 + 3 * (1 - dn), w, h, h * 0.27); c.fill();
    const tone = Math.round(lerp(42 + 20 * inv, 255, dn));
    c.fillStyle = `rgb(${tone},${tone},${Math.round(lerp(46 + 20 * inv, 255, dn))})`;
    rrect(c, -w / 2, -h / 2, w, h, h * 0.27); c.fill();
    c.strokeStyle = `rgba(255,255,255,${0.1 + 0.1 * inv})`;
    c.lineWidth = 1;
    rrect(c, -w / 2 + 0.5, -h / 2 + 0.5, w - 1, h - 1, h * 0.27); c.stroke();
    text(c, s, 0, 0.5, h * 0.36, 600, dn > 0.5 ? '#000' : '#fff', 'center');
    c.restore();
    cx += w + h * 0.2;
  });
  return cx - h * 0.2 - x;
}

const smallW = (c, s) => Math.max(25, width(c, s, 12, 600) + 14);
const smallCapsW = (c, keys) => keys.reduce((w, s) => w + smallW(c, s) + 4, -4);
function smallCaps(c, keys, xr, cy) {
  let x = xr;
  for (const s of [...keys].reverse()) {
    const w = smallW(c, s);
    x -= w;
    c.fillStyle = 'rgba(255,255,255,0.13)';
    rrect(c, x, cy - 12.5, w, 25, 7); c.fill();
    text(c, s, x + w / 2, cy + 0.5, 12, 600, '#fff', 'center');
    x -= 4;
  }
}

function ring(c, x, y, r, k, col) {
  stroke(c, 2.4, 'rgba(255,255,255,0.16)');
  c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke();
  c.lineCap = 'round';
  stroke(c, 2.4, col);
  c.beginPath(); c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, k)); c.stroke();
}

const rainbow = (c, x, w) => { const g = c.createLinearGradient(x, 0, x + w, 0); RAINBOW.forEach((col, i) => g.addColorStop(i / 4, col)); return g; };

// La fila de una descarga: con interruptor, con botón o con su avance
function row(c, y, o, t, p, i, last) {
  const a = D.still ? 1 : eo((p - 0.22 - i * 0.08) / 0.4);
  if (a <= 0) return;
  c.save();
  c.globalAlpha *= a;
  c.translate(0, (1 - a) * 10);
  const x = RX + 12, xr = RR - 12, cy = y + 21;
  tile(c, x, cy - 14, 28, o.icon);
  text(c, o.name, x + 40, cy - 8, 13.5, 600, T1, 'left');
  if (o.q != null) {
    const w = xr - x - 40 - (o.wait ? 88 : 54), bx = x + 40;
    c.fillStyle = 'rgba(255,255,255,0.14)';
    rrect(c, bx, cy + 6, w, 4, 2); c.fill();
    c.save();
    rrect(c, bx, cy + 6, Math.max(4, w * o.q), 4, 2); c.clip();
    c.fillStyle = rainbow(c, bx, w);
    c.fillRect(bx, cy + 6, w, 4);
    if (!D.still) {
      const sx = bx + ((t * 0.55 + i * 0.3) % 1.5 - 0.25) * w, g = c.createLinearGradient(sx - 26, 0, sx + 26, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(sx - 26, cy + 6, 52, 4);
    }
    c.restore();
    if (o.wait) text(c, o.wait, xr, cy + 8, 12, 600, 'rgba(255,255,255,0.75)', 'right');
    else num(c, percent(o.q), xr, cy + 8, 12, 600, 'rgba(255,255,255,0.75)', 'right');
  } else {
    text(c, o.sub, x + 40, cy + 9.5, 12, 500, o.warn ? AMBER : SOFT, 'left');
    if (o.done) check(c, xr - 9, cy, 9, GREEN, 1, 2);
    else if (o.btn) miniBtn(c, `btn:${o.id}`, o.btn, xr, cy, `${o.btn} ${o.name}`);
    else if (o.on != null) toggle(c, `on:${o.id}`, xr, cy, o.on, o.name);
  }
  if (!last) { c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(x + 40, y + 42, xr - x - 40, 0.7); }
  c.restore();
}

const fadeIn = (c, k, draw) => { if (k <= 0) return; c.save(); c.globalAlpha *= D.still ? 1 : eo(k); draw(); c.restore(); };
const later = (c) => ghost(c, 'later', 'Luego', RR + 18, FY);

/** Título, una frase, las tres teclas y lo que las acompaña. */
function tryIt(c, p, { head, line, keys, aside, w = RW - 10 }) {
  title(c, head, RX, 58);
  para(c, line, RX, 86, w);
  const kw = caps(c, keys, RX, 164, 48, p, D.keys);
  const x = RX + kw + 18;
  if (x + 60 < RR) fadeIn(c, (p - 0.5) / 0.4, () => aside.forEach((s, i) => text(c, s, x, 165 + (aside.length > 1 ? i * 18 - 9 : 0), fitSize(c, s, 13, 500, RR - x), 500, T3, 'left')));
  later(c);
}

function done(c, p, head, line, keys) {
  const a = D.still ? 1 : up(p, 0.05, 0.5);
  c.save();
  c.translate(RX + 17, 96);
  c.scale(a, a);
  glowDot(c, 0, 0, 34, [48, 209, 88], 0.4);
  check(c, 0, 0, 15, GREEN, D.still ? 1 : cl((p - 0.18) / 0.4), 3);
  c.restore();
  title(c, head, RX + 46, 96, 27, RW - 46);
  para(c, line, RX, 136, RW - 10, 14.5);
  if (keys?.length) fadeIn(c, (p - 0.3) / 0.4, () => smallCaps(c, keys, RX + smallCapsW(c, keys), 170));
}

// --- El texto y los botones de cada paso ---
const VIEWS = {
  prep(c, t, p) {
    const q = D.prep;
    title(c, q.title, RX, 46);
    text(c, q.sub, RX, 72, fitSize(c, q.sub, 13.5, 500, RW), 500, q.warn ? AMBER : T2, 'left');
    c.fillStyle = 'rgba(255,255,255,0.055)';
    rrect(c, RX, 92, RW, 128, 14); c.fill();
    q.rows.forEach((o, i) => row(c, 92 + i * 42.7, o, t, p, i, i === q.rows.length - 1));
    const w = mainBtn(c, 'go', q.go, RR, FY);
    if (q.skip) ghost(c, 'later', q.skip, RR - w - 4, FY);
  },
  copiar: (c, t, p) => tryIt(c, p, { head: 'Copia texto de donde sea', line: 'De una foto, un video o un PDF. Lo leo en tu PC.', keys: D.caps.copiar, aside: ['Púlsalas ahora'], w: RW }),
  copiarOk: (c, t, p) => done(c, p, '¡Copiado!', 'Pégalo donde quieras.', ['Ctrl', 'V']),
  dictar: (c, t, p) => tryIt(c, p, { head: 'Habla y yo escribo', line: 'Pon el cursor donde escribas. Tu voz no sale del PC.', keys: D.caps.dictar, aside: ['El micrófono se abre', 'solo al pulsar'] }),
  dictarOk: (c, t, p) => done(c, p, 'Así de fácil', 'Sirve en cualquier app donde escribas.', D.caps.dictar),
  hey(c) {
    const h = D.hey;
    title(c, 'Llámame por mi nombre', RX, 58);
    para(c, 'Dices «Hey Michi» y lo que necesitas. Hasta oír mi nombre no grabo nada.', RX, 86, RW - 10);
    c.fillStyle = 'rgba(255,255,255,0.055)';
    rrect(c, RX, 138, RW, 54, 16); c.fill();
    text(c, 'Escuchar «Hey Michi»', RX + 16, 157, 13.5, 600, T1, 'left');
    text(c, h.text, RX + 16, 175, fitSize(c, h.text, 12, 500, RW - 80), 500, h.tone === 'ok' ? GREEN : h.tone === 'warn' ? AMBER : SOFT, 'left');
    toggle(c, 'hey', RX + RW - 16, 165, h.on, 'Escuchar «Hey Michi»');
    later(c);
  },
  heyDi(c, t, p) {
    title(c, 'Te escucho, dilo así', RX, 58);
    ['«Hey Michi, recuérdame comprar', 'boletas el viernes a las 5', 'de la tarde»'].forEach((l, i) => wipeText(c, l, RX, 100 + i * 25, 18, 600, [255, 255, 255], 0.92, D.still ? 1 : (p - 0.15 - i * 0.22) / 0.6));
    later(c);
  },
  heyOk: (c, t, p) => done(c, p, D.heyDone || 'Anotado', 'También pongo música y temporizadores.', null),
  ia: (c, t, p) => tryIt(c, p, { head: 'Pregúntame lo que sea', line: D.ai.line, keys: D.caps.ia, aside: ['Desde cualquier app'] }),
  iaOk: (c, t, p) => done(c, p, D.ai.local ? 'Y sin internet' : 'Así de rápido', 'También resumo, traduzco y mejoro tus textos.', null),
  micro(c) {
    title(c, 'No puedo oírte', RX, 72);
    para(c, D.noMic ? 'No encuentro un micrófono. Conecta uno y seguimos, o déjalo para luego.' : 'Windows tiene cerrado el micrófono para las apps. Ábrelo y seguimos, o déjalo para luego.', RX, 102, RW - 10);
    const w = mainBtn(c, 'go', D.micRetry ? 'Reintentar' : 'Abrir el permiso', RR, FY);
    ghost(c, 'later', 'Luego', RR - w - 4, FY);
  },
  espera(c, t, p) {
    const e = D.wait;
    title(c, `${e.name} va por el ${percent(e.q)}`, RX, 64);
    para(c, e.line, RX, 93, RW - 10);
    c.fillStyle = 'rgba(255,255,255,0.14)';
    rrect(c, RX, 146, RW, 8, 4); c.fill();
    c.fillStyle = rainbow(c, RX, RW);
    rrect(c, RX, 146, Math.max(8, RW * e.q * (D.still ? 1 : eo(p / 0.8))), 8, 4); c.fill();
    text(c, e.size, RX, 172, 12, 500, T3, 'left');
    mainBtn(c, 'go', e.go, RR, FY);
  },
  falta(c) {
    const m = D.missing;
    title(c, m.title, RX, 72);
    para(c, m.line, RX, 102, RW - 10);
    const w = mainBtn(c, 'go', m.go, RR, FY);
    ghost(c, 'later', 'Luego', RR - w - 4, FY);
  },
  fin(c, t, p) {
    const x = 318, w = RR - x;
    fadeIn(c, (p - 1.5) / 0.5, () => {
      c.translate(D.still ? 0 : (1 - eo((p - 1.5) / 0.5)) * 14, 0);
      title(c, D.name ? `Listo, ${D.name}` : 'Listo', x, 48, 25, w);
      text(c, 'Ya sabes lo principal.', x, 74, 13.5, 500, T2, 'left');
    });
    D.shortcuts.forEach(([name, keys], i) => fadeIn(c, (p - 1.75 - i * 0.1) / 0.45, () => {
      c.translate(D.still ? 0 : (1 - eo((p - 1.75 - i * 0.1) / 0.45)) * 14, 0);
      const y = 106 + i * 31;
      text(c, name, x, y, 13.5, 500, 'rgba(255,255,255,0.82)', 'left');
      if (keys) smallCaps(c, keys, RR, y); else text(c, '«Hey Michi»', RR, y + 0.5, 13, 600, '#fff', 'right');
    }));
    fadeIn(c, (p - 2.3) / 0.5, () => {
      mainBtn(c, 'go', 'Empezar', RR, FY);
      text(c, 'Repítelo en Ajustes, General', x, FY + 0.5, 11.5, 500, T3, 'left');
    });
  },
};

// --- Lo que hace Michi a la izquierda ---
const SCENES = {
  prep(c, x, y, t, p) {
    if (D.busy) {
      kittenLaptop(c, x, y + 4, 104, t, [255, 170, 90], D.allReady ? 'listo' : 'trabaja', 1);
      if (!D.still) {
        for (let i = 0; i < 9; i++) {
          const ph = (t * 0.62 + i / 9) % 1, a = Math.sin(ph * Math.PI);
          glowDot(c, x + (rnd(i, 1) - 0.5) * 120 * (1 - ph * 0.8), y - 104 + ph * 96, 5, i % 2 ? [255, 150, 90] : [150, 130, 255], 0.8 * a);
        }
      }
    } else if (D.sad) kitten(c, 'sentado', x, y + 4, 92, 0, { tilt: 0.12, look: -1 });
    else kitten(c, p < 2 ? 'saludando' : 'sentado', x, y + 4 + (D.still ? 0 : Math.sin(t * 2.2) * 1.2), 92, 0, p < 2 ? { tilt: !D.still && t % 4 < 1.9 ? Math.sin(t * 8) * 0.06 : 0 } : { look: 1 });
  },
  copiar(c, x, y, t) {
    kitten(c, 'sentado', x, y + 4, 92, 0, { breathe: 0.4, blink: false, look: Math.sin(t * 1.1) > 0 ? 1 : 0 });
    glasses(c, x, y + 4, 92, '#1c1c1f');
    if (D.still) return;
    const q = (t * 0.4) % 1, yy = y - 50 + q * 108, a = Math.sin(q * Math.PI), g = c.createLinearGradient(x - 62, 0, x + 62, 0);
    [[0, '255,154,60', 0], [0.25, '255,94,138', 1], [0.5, '179,107,255', 1], [0.75, '91,140,255', 1], [1, '54,209,230', 0]].forEach(([o, col, k]) => g.addColorStop(o, `rgba(${col},${k * a})`));
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = g;
    c.filter = 'blur(5px)';
    c.globalAlpha *= 0.8;
    c.fillRect(x - 62, yy - 4, 124, 8);
    c.filter = 'none';
    c.fillRect(x - 62, yy - 0.8, 124, 1.6);
    c.restore();
  },
  dictar(c, x, y, t) {
    const l = D.sad || D.still ? 0 : 0.45 + 0.35 * Math.sin(t * 2.3) * Math.sin(t * 1.1 + 1);
    if (!D.sad) voiceRibbons(c, x - 82, y + 4, 164, t, 0.55 + 0.3 * l);
    kitten(c, 'sentado', x, y + 4, 88, 0, D.sad ? { tilt: 0.14, look: 1 } : { tilt: -0.05 + (D.still ? 0 : Math.sin(t * 2) * 0.05), look: -1, squash: -0.03 * l });
  },
  hey(c, x, y, t) {
    const on = D.hey.on > 0.5;
    for (let i = 0; i < 3; i++) {
      const ph = D.still ? (i + 0.5) / 3 : (t * 0.42 + i / 3) % 1;
      stroke(c, 1.6, `rgba(90,230,215,${(on ? 0.55 : 0.26) * Math.sin(ph * Math.PI)})`);
      c.beginPath(); c.arc(x, y, 44 + ph * 42, 0, 7); c.stroke();
    }
    kitten(c, 'sentado', x, y + 4, 88, 0, { tilt: D.still ? 0 : Math.sin(t * 1.7) * 0.07, look: on ? 0 : 1 });
  },
  ia(c, x, y, t) {
    c.save();
    c.filter = 'blur(16px)';
    c.globalAlpha *= 0.55;
    const g = c.createConicGradient(D.still ? 0 : t * 0.9, x, y);
    [...RAINBOW, RAINBOW[0]].forEach((col, i) => g.addColorStop(i / 5, col));
    c.strokeStyle = g;
    c.lineWidth = 13;
    c.beginPath(); c.arc(x, y, 58, 0, 7); c.stroke();
    c.restore();
    kitten(c, 'sentado', x, y + 4, 86, 0, { look: 1, tilt: D.still ? 0 : Math.sin(t * 1.8) * 0.07 });
    for (let i = 0; i < 3; i++) {
      const k = D.still ? 1 : Math.max(0, Math.sin(t * 4 - i * 0.8));
      c.fillStyle = `rgba(255,255,255,${0.35 + 0.65 * k})`;
      c.beginPath(); c.arc(x + 42 + i * 10, y - 32 - i * 7 - k * 3, 2.6 + i * 1.1, 0, 7); c.fill();
    }
  },
  feliz(c, x, y, t, p) {
    if (!D.still && p < 0.75) michiHop(c, 'sentado', x, y + 4, 92, p / 0.75);
    else kitten(c, 'sentado', x, y + 4, 92, 0, { tilt: D.still ? 0 : Math.sin(t * 1.6) * 0.04 });
    if (!D.still) burst(c, x, y - 8, 74, p - 0.25, '#5BE08A');
  },
};
const sceneOf = (v) => (v.endsWith('Ok') ? 'feliz' : v === 'heyDi' ? 'hey' : v === 'micro' ? 'dictar' : v === 'espera' ? 'prep' : v === 'falta' ? D.missing.step : v);
const hueOf = (v) => STEP_HUE[v.replace('Ok', '')] || STEP_HUE[{ heyDi: 'hey', micro: 'dictar', espera: D.wait?.step, falta: D.missing?.step }[v]] || STEP_HUE.prep;

// --- La constelación de Michi: las cuatro estrellas que ganas son las orejas y los ojos ---
const PT = [[-0.72, -0.95], [-0.32, -0.5], [0.32, -0.5], [0.72, -0.95], [0.9, -0.05], [0.56, 0.56], [0, 0.8], [-0.56, 0.56], [-0.9, -0.05]];
const GOLD = [PT[0], PT[3], [-0.34, 0.04], [0.34, 0.04]];
const starX = (i) => RX + 9 + i * 27;

function constellation(c, t, p0) {
  const p = D.still ? 9 : p0, cx = 154, cy = 122, R = 82, at = ([x, y]) => [cx + x * R, cy + y * R], n = PT.length;
  ambient(c, B, cx, cy, 250, [112, 92, 255], 0.42 * sm(p / 0.8));
  c.save();
  c.shadowColor = 'rgba(180,165,255,0.9)';
  c.shadowBlur = 8;
  for (let i = 0; i < n; i++) { // las líneas, una tras otra
    const k = sm((p - 0.95) * 9 - i);
    if (k <= 0) continue;
    const [x0, y0] = at(PT[i]), [x1, y1] = at(PT[(i + 1) % n]);
    stroke(c, 1.3, 'rgba(214,206,255,0.62)');
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(lerp(x0, x1, k), lerp(y0, y1, k)); c.stroke();
  }
  c.restore();
  PT.forEach((q, i) => {
    if (i === 0 || i === 3) return;
    const k = up(p, 0.9 + i * 0.11, 0.4), [x, y] = at(q);
    if (k > 0) { glowDot(c, x, y, 9, [200, 190, 255], 0.55 * cl(k)); c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, 2 * k, 0, 7); c.fill(); }
  });
  const nose = up(p, 2, 0.5), [nx, ny] = at([0, 0.34]);
  if (nose > 0) { glowDot(c, nx, ny, 10, [242, 160, 182], 0.6); c.fillStyle = '#F2A0B6'; c.beginPath(); c.arc(nx, ny, 2.6 * nose, 0, 7); c.fill(); }
  GOLD.forEach((g, i) => {
    const q = (p - 0.12 - i * 0.13) / 0.75, k = sm(q), [x1, y1] = at(g), x0 = starX(i), y0 = FY, bend = 46 * (i % 2 ? -1 : 1);
    const spot = (kk) => [lerp(x0, x1, kk) - Math.sin(kk * Math.PI) * bend, lerp(y0, y1, kk)];
    const [x, y] = spot(k), won = D.stars[i] != null; // la que dejaste para luego también va a su sitio, sin encender
    if (won && q > 0 && q < 1) for (let j = 1; j < 9; j++) glowDot(c, ...spot(Math.max(0, k - j * 0.022)), 7 - j * 0.6, [255, 226, 160], 0.42 * (1 - j / 9));
    if (!won) { dayStar(c, x, y, 6.5 + 1.2 * k, t, 0, D.still); return; }
    const land = q >= 1 ? Math.exp(-(q - 1) * 5) : 0, s = (6.5 + 2.6 * k) * (D.still ? 1 : 0.9 + 0.1 * Math.sin(t * 2 + i * 1.7)) * (1 + 0.6 * land);
    glowDot(c, x, y, s * (2.6 + 2 * land), [255, 232, 180], 0.55 + 0.3 * land);
    sparkle(c, x, y, s, 0, '#FFF6DC');
  });
  const kk = up(p, 1.1, 0.6); // Michi la mira desde abajo
  if (kk > 0) kitten(c, 'sentado', cx, 246 + (1 - kk) * 30, 46 * Math.min(1, kk), 0, { tilt: D.still ? -0.06 : -0.06 + Math.sin(t * 1.3) * 0.03 });
}

/** Las estrellas, donde la bienvenida tiene sus puntos, y a su lado lo que sigue bajando. */
function footer(c, t) {
  D.stars.forEach((s, i) => {
    const lit = s == null ? 0 : D.still ? 1 : cl((t - s) / 0.9), now = D.cur === i && lit <= 0;
    c.save();
    c.globalAlpha *= lit > 0 || now ? 1 : 0.5;
    const beat = now && !D.still ? 0.5 + 0.5 * Math.sin(t * 3.2) : now ? 0.5 : 0;
    if (now) glowDot(c, starX(i), FY, 13, [255, 236, 190], 0.16 + 0.16 * beat);
    dayStar(c, starX(i), FY, 7.4 + 0.5 * beat, t, lit, D.still);
    c.restore();
  });
  const g = D.going;
  if (!g || g.alpha <= 0) return;
  const x = starX(4) + 12;
  c.save();
  c.globalAlpha *= g.alpha;
  if (g.tone === 'ok') check(c, x, FY, 8, GREEN, 1, 1.8); else ring(c, x, FY, 7, g.q, g.tone === 'warn' ? AMBER : g.color);
  text(c, g.text, x + 15, FY + 0.5, 12, 500, g.tone === 'warn' ? AMBER : T3, 'left');
  c.restore();
}

/**
 * Pinta un cuadro y devuelve los botones que se ven: [{ id, label, x, y, w, h, main?, on? }].
 * `d`: { view, viewAt, was, stars, cur, still, night, … } y lo que use cada paso (ver recorrido.js).
 */
export function drawTour(c, t, d) {
  D = d;
  hits = [];
  const v = d.view, p = d.still ? 9 : t - d.viewAt, fin = v === 'fin', was = d.still ? null : d.was;
  const hue = hueOf(v), from = was ? hueOf(was) : hue, k = was ? sm(p / 0.45) : 1;
  ambient(c, B, 120, 158, 235, hue.map((x, i) => lerp(from[i], x, k)), 0.36);
  // el cielo nunca pasa por encima del texto
  const sx = fin ? 304 : RX - 14, sy = fin ? 28 : 32;
  c.save();
  c.beginPath(); c.rect(-9, -9, W + 18, H + 18); c.rect(sx, sy, RR + 10 - sx, FY + 24 - sy); c.clip('evenodd');
  starField(c, B, t, d.night, d.still, fin ? 90 : 70, RX - 10);
  c.restore();
  const view = (name, pp, a, dx) => { if (a <= 0) return; c.save(); c.globalAlpha *= a; c.translate(dx, 0); VIEWS[name](c, t, pp); c.restore(); };
  const scene = (name, pp, a) => { const s = SCENES[sceneOf(name)]; if (a <= 0 || !s) return; c.save(); c.globalAlpha *= a; s(c, LX, LY, t, pp); c.restore(); };
  if (was && p < 0.13) { view(was, p + 9, 1 - p / 0.13, -18 * sm(p / 0.13)); hits = []; }
  const a = d.still ? 1 : eo((p - (was ? 0.12 : 0.05)) / 0.38);
  view(v, Math.max(0, p - 0.08), a, 18 * (1 - a));
  if (was && sceneOf(was) !== sceneOf(v)) {
    if (p < 0.24) scene(was, p + 9, 1 - sm(p / 0.22));
    scene(v, Math.max(0, p - 0.12), sm((p - 0.12) / 0.26));
  } else scene(v, p, 1);
  if (fin) constellation(c, t, p); else footer(c, t);
  return hits;
}

/** Al cerrar, la constelación vuelve a la isla como una estrella. `q`: segundos desde que se cerró. False: terminó. */
export function drawFarewell(c, q, cx, top) {
  const k = (q - 0.02) / 0.85, glow = q - 0.8;
  if (k > 0 && k < 1) {
    const e = 1 - (1 - k) ** 2, a = Math.sin(k * Math.PI), spot = (j) => [lerp(cx + 470, cx + 30, j), lerp(top + 398, top + 18, j) - Math.sin(j * Math.PI) * 26];
    for (let j = 26; j >= 0; j--) glowDot(c, ...spot(Math.max(0, e - j * 0.012)), 13 * (1 - j / 30), [235, 226, 255], 0.5 * a * (1 - j / 27));
    const [x, y] = spot(e);
    glowDot(c, x, y, 34, [210, 196, 255], 0.75 * a);
    sparkle(c, x, y, 9, k * 3, '#fff');
  }
  if (glow > 0 && glow < 1.1) glowDot(c, cx + 34, top + 18, 80, [200, 185, 255], 0.6 * Math.sin(cl(glow / 1.1) * Math.PI));
  return q < 1.95;
}
