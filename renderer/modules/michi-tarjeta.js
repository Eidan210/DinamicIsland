// =============================================================================
//  renderer/modules/michi-tarjeta.js — El escenario de la bienvenida y del recorrido
// -----------------------------------------------------------------------------
//  Junta el paisaje (michi-mundo.js), a Michi, lo que dice en su globo y lo de cada
//  paso, y lo pinta dentro de la propia isla (estado «bienvenida» del dibujo): por eso
//  crece y se encoge con ella y nunca se ve un hueco negro.
//  bienvenida.js y recorrido.js comparten el escenario: al pasar de una al otro Michi
//  sigue caminando. Encima, su <dialog> es transparente y lleva los botones y los
//  campos de verdad.
// =============================================================================

import { state } from './state.js';
import { refreshLienzo } from './michi-lienzo.js';
import { drawWorld, drawMichi, ground, cameraAt, dropWorld, cl, lerp, sm } from './michi-mundo.js';
import { ui, W, CAT_X, CAT_H, FY, GREEN, AMBER, T2, balloon, talking, drawFoot, ring, hit } from './tarjeta-piezas.js';
import { WELCOME_VIEWS, starX, holaAt, holaWords, HOLA_AT } from './bienvenida-dibujo.js';
import { TOUR_VIEWS, dropPictures } from './recorrido-dibujo.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const { glowDot, dayStar, burst, voiceRibbons, kittenLaptop, rnd, rrect, stroke, text, check } = M?.H || {};

const VIEWS = { ...WELCOME_VIEWS, ...TOUR_VIEWS };
const STEP_OF = { copiarOk: 'copiar', dictarOk: 'dictar', heyDi: 'hey', heyOk: 'hey', iaOk: 'ia', micro: 'dictar' };
const WALK_S = 0.95; // lo que tarda Michi en llegar al paso siguiente

const T0 = typeof performance !== 'undefined' ? performance.now() : 0;
/** El reloj del dibujo, en segundos. */
export const now = () => (performance.now() - T0) / 1000;
export const still = () => document.documentElement.dataset.reduceMotion === 'true';

// Qué se ve, qué se veía y desde cuándo
const stage = { view: 'hola', step: 'hola', was: '', wasStep: '', viewAt: 0, wasAge: 9, main: '', wasMain: '', carry: null };
/** Desde cuándo se ve tu ciudad entre las colinas (null: aún no la has dicho). */
export const town = { at: null };
let owner = null; // quien pinta: { dialog, layer, frame(t) }
let mounted = '';

/** `step`: a qué paso pertenece la vista (las de espera sirven para dos). `fresh`: aparece sin venir de otra. `carry`: los datos de la vista anterior, si eran de otra ventana. */
export function setStage(view, { step = STEP_OF[view] || view, fresh = false, delay = 0, carry = null } = {}) {
  Object.assign(stage, { was: fresh ? '' : stage.view, wasStep: fresh ? '' : stage.step, wasMain: fresh ? '' : stage.main, view, step, wasAge: now() - stage.viewAt, viewAt: now() + delay, main: '', carry });
  ui.talk.lines = null;
}
export const stageView = () => stage.view;
/** Recién cambiada: un doble clic en «Seguir» no se salta un paso. */
export const justChanged = () => now() - stage.viewAt < 0.35;

// --- Michi en cada paso ---
function laptop(c, x, y, t, color, mode) {
  c.fillStyle = 'rgba(0,0,0,0.3)';
  c.beginPath(); c.ellipse(x, y, 60, 7, 0, 0, 7); c.fill();
  kittenLaptop(c, x, y - 60, 124, t, color, mode, 1);
}

const POSES = {
  hola(c, b, t, p, d, floor) { // cae desde arriba, rebota y mira cada cosa que nombra
    const x = b.x + W / 2, y = floor(W / 2) + 4, f = d.still ? 1 : cl((p - 0.12) / 0.42), land = d.still ? 9 : p - 0.54, i = holaAt(p), waves = p > 0.75 && p < 2.2 && !d.still;
    if (!d.still && p < 0.12) return;
    const squash = land > 0 ? 0.24 * Math.exp(-land * 7) * Math.cos(land * 20) : f > 0 ? -0.06 : 0, look = d.still ? 0 : [0, -1, -1, 1, 1][i];
    const talk = !d.still && HOLA_AT.some((at, j) => p > at && p < at + holaWords(d, j) * 0.07 + 0.4) ? 1 : 0;
    glowDot(c, x, y - 67.5, 170, [255, 214, 170], 0.3 * cl(land * 2));
    drawMichi(c, x, y, 150, t, { pose: waves ? 'saludando' : 'sentado', dy: -(1 - f * f) * 260, squash, look: p > 2.2 ? look : 0, talk, tilt: waves ? Math.sin(t * 9) * 0.05 : look * 0.03, shadow: f });
  },
  fin: (c, b, t, p, d, floor) => drawMichi(c, b.x + 196, floor(196) + 2, 66, t, { tilt: -0.05 + (d.still ? 0 : Math.sin(t * 1.3) * 0.03) }),
  nombre(c, x, y, t, d, o) { // un saltito con cada letra
    const last = d.still ? 9 : t - Math.max(-9, ...d.name.at), hop = last < 0.26 ? Math.sin(last / 0.26 * Math.PI) * 9 : 0;
    drawMichi(c, x, y, CAT_H, t, { ...o, dy: -hop, look: 1 });
  },
  ciudad(c, x, y, t, d, o) {
    const got = ['found', 'many'].includes(d.city.state), sad = ['unknown', 'offline'].includes(d.city.state);
    drawMichi(c, x, y, CAT_H, t, { ...o, look: sad || (got && t - d.city.at < 2.6) ? 1 : 0, tilt: sad ? 0.1 : got ? -0.04 : 0 });
  },
  micro: (c, x, y, t, d, o) => drawMichi(c, x, y, CAT_H, t, { ...o, tilt: 0.1, look: 1 }),
  espera: (c, x, y, t) => laptop(c, x, y, t, [196, 150, 255], 'trabaja'),
  prep(c, x, y, t, d, o, b) {
    const k = d.still ? (d.busyAt != null ? 1 : 0) : d.busyAt == null ? 0 : sm((t - d.busyAt - 0.25) / 0.3);
    if (k < 1) { c.save(); c.globalAlpha *= 1 - k; drawMichi(c, x, y, CAT_H, t, d.sad ? { ...o, tilt: 0.1, look: 1 } : { ...o, look: d.settled ? 1 : 0 }); c.restore(); }
    if (k <= 0) return;
    c.save();
    c.globalAlpha *= k;
    laptop(c, x, y, t, [255, 170, 90], d.allReady ? 'listo' : 'trabaja');
    if (!d.still && !d.allReady) for (let i = 0; i < 14; i++) { // lo que baja le cae en el portátil
      const ph = (t * 0.55 + i / 14) % 1, a = Math.sin(ph * Math.PI), xx = x + (rnd(i, 1) - 0.5) * 170 * (1 - ph * 0.85), yy = b.y + 20 + ph * (y - b.y - 86);
      glowDot(c, xx, yy, 6, i % 2 ? [255, 110, 140] : [160, 130, 255], 0.85 * a);
      c.fillStyle = `rgba(255,255,255,${0.8 * a})`;
      c.beginPath(); c.arc(xx, yy, 1.3, 0, 7); c.fill();
    }
    c.restore();
  },
  copiar: (c, x, y, t, d, o) => drawMichi(c, x, y, CAT_H, t, { ...o, glasses: true, look: Math.sin(t * 1.1) > 0 ? 1 : 0 }),
  dictar(c, x, y, t, d, o, b) {
    voiceRibbons(c, b.x + 6, y - 52, 216, t, 0.66 + 0.16 * Math.abs(Math.sin(t * 2.3)));
    drawMichi(c, x, y, CAT_H, t, { ...o, tilt: -0.05 + (d.still ? 0 : Math.sin(t * 2) * 0.05) });
    // el micrófono de pie
    stroke(c, 3, '#23202f');
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(x + 66, y + 4); c.lineTo(x + 66, y - 52); c.lineTo(x + 50, y - 60); c.moveTo(x + 54, y + 5); c.lineTo(x + 78, y + 5); c.stroke();
    c.save();
    c.translate(x + 43, y - 64);
    c.rotate(-0.5);
    const g = c.createLinearGradient(-8, 0, 8, 0);
    g.addColorStop(0, '#e9e6f5'); g.addColorStop(1, '#8b86a3');
    c.fillStyle = g;
    rrect(c, -8, -11, 16, 21, 8); c.fill();
    stroke(c, 1, 'rgba(30,26,50,0.5)');
    for (let i = -6; i < 8; i += 4) { c.beginPath(); c.moveTo(-7, i); c.lineTo(7, i); c.stroke(); }
    c.fillStyle = '#FF3E6C';
    c.fillRect(-8, 3, 16, 3);
    c.restore();
  },
  hey(c, x, y, t, d, o, b) {
    const on = stage.view === 'heyDi' || d.hey.on > 0.5;
    c.save();
    c.beginPath(); c.rect(b.x - 30, b.y - 30, W + 60, y - b.y + 26); c.clip();
    for (let i = 0; i < 4; i++) {
      const ph = d.still ? (i + 0.5) / 4 : (t * 0.4 + i / 4) % 1;
      stroke(c, 2, `rgba(130,245,225,${(on ? 0.75 : 0.34) * Math.sin(ph * Math.PI)})`);
      c.beginPath(); c.arc(x, y - CAT_H * 0.52, 54 + ph * 62, 0, 7); c.stroke();
    }
    c.restore();
    drawMichi(c, x, y, CAT_H, t, { ...o, tilt: d.still ? 0 : Math.sin(t * 1.7) * 0.07, look: on ? 0 : 1 });
  },
  ia(c, x, y, t, d, o) {
    for (let i = 0; i < 3; i++) {
      c.fillStyle = `rgba(255,255,255,${0.4 + 0.5 * (0.5 + 0.5 * Math.sin(t * 3 - i * 0.9))})`;
      c.beginPath(); c.arc(x + 34 + i * 11, y - CAT_H - 2 - i * 10, 3 + i * 1.6, 0, 7); c.fill();
    }
    drawMichi(c, x, y, CAT_H, t, { ...o, look: 1, tilt: d.still ? 0 : Math.sin(t * 1.8) * 0.05 });
  },
};

function pose(c, b, t, p, d, cam) {
  const v = stage.view, floor = (x) => b.y + ground(x + cam) + 3;
  if (v === 'hola' || v === 'fin') { POSES[v](c, b, t, p, d, floor); return; }
  const x = b.x + CAT_X, y = floor(CAT_X) + 2, said = ui.talk.lines, talk = said ? talking(said, Math.min(p, t - ui.talk.at)) : 0;
  if (VIEWS[v].ok) { // ¡lo lograste!: un salto con chispas
    const k = d.still ? 1 : cl(p / 0.7), jump = Math.sin(k * Math.PI);
    drawMichi(c, x, y, CAT_H, t, { dy: -jump * 34, squash: d.still ? 0 : k < 1 ? -0.06 * jump : 0.14 * Math.exp(-(p - 0.7) * 8) * Math.cos((p - 0.7) * 22), talk, shadow: 1 - 0.4 * jump, tilt: d.still ? 0 : Math.sin(t * 1.6) * 0.03 });
    if (!d.still) burst(c, x, y - CAT_H * 0.6, 92, p - 0.22, '#7CF5A6');
    return;
  }
  const land = !d.still && p < 0.5 ? 0.12 * Math.exp(-p * 9) * Math.cos(p * 22) : 0;
  (POSES[v] || POSES[stage.step])(c, x, y, t, { ...d, settled: p > 1.8 }, { talk, squash: land }, b);
}

/** Va caminando: de un paso al siguiente, del centro a su sitio al salir de «Hola», o hacia su constelación. */
function walk(c, b, t, p, cam) {
  const from = stage.wasStep === 'hola' ? [W / 2, 150] : [CAT_X, CAT_H], to = stage.view === 'fin' ? [196, 66] : [CAT_X, CAT_H], k = sm(p / (stage.view === 'fin' ? 0.6 : 0.9));
  const x = lerp(from[0], to[0], k), h = lerp(from[1], to[1], k), back = cameraAt(stage.step) < cameraAt(stage.wasStep);
  drawMichi(c, b.x + x, b.y + ground(x + cam) + 4.5, h, t, { pose: `caminando_${1 + Math.floor(t * 9) % 4}`, dy: -Math.abs(Math.sin(t * 14)) * 3, flip: back });
}

// --- La línea de abajo, a la izquierda ---
function dots(c, b, n, a = 1) {
  for (let i = 0; i < 3; i++) { c.fillStyle = `rgba(255,255,255,${(i === n ? 1 : 0.4) * a})`; rrect(c, b.x + 36 + i * 13 + (i > n ? 12 : 0), b.y + FY - 3, i === n ? 18 : 6, 6, 3); c.fill(); }
}

function stars(c, b, t, d) {
  const e = d.still ? 1 : sm((t - d.starsAt) / 0.4);
  if (e > 0) d.stars.forEach((s, i) => {
    const lit = s == null ? 0 : d.still ? 1 : cl((t - s) / 0.9), here = d.cur === i && lit <= 0, beat = here && !d.still ? 0.5 + 0.5 * Math.sin(t * 3.2) : 0, x = b.x + starX(i), y = b.y + FY;
    c.save();
    c.globalAlpha *= e * (lit > 0 || here ? 1 : 0.62);
    if (here) glowDot(c, x, y, 14, [255, 236, 190], 0.2 + 0.18 * beat);
    dayStar(c, x, y, 8 + 0.5 * beat, t, lit, d.still);
    c.restore();
  });
  const g = d.going; // lo que sigue bajando mientras pruebas
  if (!g || g.alpha <= 0) return;
  const x = b.x + starX(4) + 10, y = b.y + FY;
  if (g.tone === 'warn') hit('going', 'Descarga en pausa. Volver a las descargas', starX(4), FY - 15, 160, 30);
  c.save();
  c.globalAlpha *= g.alpha;
  if (g.tone === 'ok') check(c, x, y, 8, GREEN, 1, 1.8); else ring(c, x, y, 7, g.q, g.tone === 'warn' ? AMBER : g.color);
  text(c, g.text, x + 15, y + 0.5, 12, 600, g.tone === 'warn' ? AMBER : T2, 'left');
  c.restore();
}

/**
 * Pinta un cuadro y devuelve los botones que se ven: [{ id, label, x, y, w, h, main?, on? }].
 * `d`: los datos del paso (bienvenida.js o recorrido.js) con { still, hover, pressed(id) }.
 */
export function drawCard(c, b, t, d) {
  ui.d = d;
  ui.hits = [];
  ui.field = null;
  const v = stage.view, view = VIEWS[v], p = d.still ? 9 : t - stage.viewAt, was = d.still ? '' : stage.was, moving = Boolean(was) && stage.wasStep !== stage.step, fin = v === 'fin';
  const k = moving ? sm(p / WALK_S) : 1, from = moving ? stage.wasStep : stage.step, cam = lerp(cameraAt(from), cameraAt(stage.step), k), is = (step) => (step === 'ia' ? 1 : 0);
  // lo que dice: si cambia a media vista, lo dice de nuevo
  const lines = view.lines?.(d) || null, talk = ui.talk;
  if (!talk.lines) talk.at = stage.viewAt; else if (lines && !view.steady && lines.join() !== talk.lines.join()) talk.at = t;
  talk.lines = lines;
  if (stage.step === 'prep') town.at ??= t; // sin ciudad elegida, los edificios suben al llegar aquí
  // y suben o bajan mientras Michi camina: nunca aparecen ni se van de golpe
  const urban = (step) => step === 'ciudad' || step === 'prep', up = town.at == null ? 0 : d.still ? 1.6 : (t - town.at) / 1.6;
  drawWorld(c, b, t, {
    from, to: stage.step, k, cam, aurora: Math.max(lerp(is(from), is(stage.step), k), fin ? 0.35 * k : 0), moon: fin ? 1 - k : 1,
    town: urban(from) || urban(stage.step) ? Math.min(up, urban(from) && urban(stage.step) ? 9 : 1.6 * (urban(from) ? 1 - k : k)) : null,
  });
  if (moving && p < (fin ? 0.6 : 0.9)) walk(c, b, t, p, cam); else pose(c, b, t, moving && !fin ? p - 0.9 : p, d, cam);
  const paint = (name, pp, a, dx) => {
    if (a <= 0) return;
    c.save();
    c.globalAlpha *= a;
    c.translate(dx, 0);
    const past = name !== v;
    if (past) ui.d = { ...d, ...stage.carry };
    const said = past ? VIEWS[name].lines?.(ui.d) : lines;
    if (said) balloon(c, b, said, past ? pp : Math.min(pp, d.still ? 9 : t - talk.at), { ok: VIEWS[name].ok });
    VIEWS[name].draw(c, b, t, pp);
    ui.d = d;
    c.restore();
  };
  if (was && was !== v && p < 0.18) { paint(was, stage.wasAge + p, 1 - p / 0.18, -40 * sm(p / 0.18)); ui.hits = []; ui.field = null; }
  ui.foot = null;
  const wait = d.still ? 0 : moving ? (fin ? 0.15 : 0.36) : 0.1;
  paint(v, Math.max(0, p - wait), d.still ? 1 : sm((p - wait) / 0.2), 0);
  drawFoot(c, b, stage.wasMain, moving && p < WALK_S, p);
  if (ui.foot?.main) stage.main = ui.foot.main;
  if (v === 'hola') dots(c, b, 0, d.still ? 1 : sm((p - 0.5) / 0.4));
  else if (d.stars && !fin) stars(c, b, t, d);
  else if (v === 'nombre' || v === 'ciudad') dots(c, b, v === 'nombre' ? 1 : 2);
  return ui.hits;
}

// --- Dentro de la isla ---
/** Desde ahora la isla abierta enseña la tarjeta de `next`, no el panel. Se pide antes de abrirla: así crece ya con ella. Devuelve lo que enseñaba la anterior. */
export function takeStage(next) {
  if (state.card === next) return null;
  const last = state.card?.frame(now()) || null;
  state.card = owner = next;
  mounted = '';
  refreshLienzo();
  return last;
}

/** La suelta: si la isla sigue abierta vuelve el panel; si se cierra, la tarjeta se queda hasta que termina de encoger. */
export function leaveStage(who) {
  if (state.card !== who) return;
  state.card = null;
  Object.assign(stage, { was: '', wasStep: '', wasMain: '' });
  refreshLienzo();
  setTimeout(() => { if (!state.card) { dropWorld(); dropPictures(); } }, 1200);
}

export const repaint = () => refreshLienzo();

if (M?.setContent) {
  M.setContent('bienvenida', (c, b, t, data) => {
    data.hits = []; // los botones de la isla no cuentan aquí
    if (!owner) return;
    const at = still() ? 1.2 : now(), hits = drawCard(c, b, at, owner.frame(at));
    if (state.card === owner && owner.dialog.open) mount(owner, hits);
  });
}

/** Un botón de verdad, transparente, sobre cada botón dibujado, y los campos sobre su texto. */
function mount({ dialog, layer, fields = {}, focusMain }, hits) {
  const place = (el, q) => { el.style.left = `${q.x.toFixed(1)}px`; el.style.top = `${q.y.toFixed(1)}px`; el.style.width = `${q.w.toFixed(1)}px`; el.style.height = `${q.h.toFixed(1)}px`; };
  const key = JSON.stringify([hits.map(({ id, label, x, y, w, h, on }) => [id, label, Math.round(x), Math.round(y), Math.round(w), Math.round(h), on]), ui.field]);
  if (key === mounted) return;
  mounted = key;
  const old = new Map([...layer.children].map((el) => [el.dataset.id, el]));
  hits.forEach((q, i) => {
    const el = old.get(q.id) || document.createElement('button');
    old.delete(q.id);
    if (!el.dataset.id) { el.type = 'button'; el.dataset.id = q.id; }
    if (q.main) el.dataset.main = 'true';
    if (q.on === undefined) { el.removeAttribute('role'); el.removeAttribute('aria-checked'); } else { el.setAttribute('role', q.radio ? 'radio' : 'switch'); el.setAttribute('aria-checked', String(q.on)); }
    if (el.getAttribute('aria-label') !== q.label) el.setAttribute('aria-label', q.label);
    el.style.borderRadius = `${q.radius || 18}px`;
    place(el, q);
    if (layer.children[i] !== el) layer.insertBefore(el, layer.children[i] || null); // sin moverlo de más: perdería el foco
  });
  const lost = [...old.values()].some((el) => el === document.activeElement);
  for (const el of old.values()) el.remove();
  for (const [id, el] of Object.entries(fields)) {
    if (el.hidden !== (id !== stage.view)) el.hidden = id !== stage.view;
    const q = ui.field;
    if (el.hidden || !q) continue; // aún está entrando: el teclado ya es suyo
    place(el, q);
    Object.assign(el.style, { fontSize: `${q.size}px`, fontWeight: q.weight, letterSpacing: `${q.spacing}px`, paddingLeft: `${q.left}px` });
  }
  if (lost || [document.body, dialog].includes(document.activeElement)) focusMain?.();
}
