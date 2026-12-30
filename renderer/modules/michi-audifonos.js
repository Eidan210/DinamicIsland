// =============================================================================
//  renderer/modules/michi-audifonos.js — Audífonos, en una sola pantalla
// -----------------------------------------------------------------------------
//  Los cuatro modos con su nombre y, si algo impide cambiarlos, una tarjeta
//  debajo que dice qué pasa y trae el botón que lo arregla (antes ese clic abría
//  la página de «Modos de escucha», con el diseño de antes). Las baterías y la
//  cabecera las dibuja vendor/michi-isla.js; los botones son los de airpods.js.
// =============================================================================

import { getAirPodsView } from './airpods.js';
import { pull } from './michi-rejilla.js';
import { ICONS, clamp, easeOut, lerp, over, down, pill, rgbs, round, smooth, spin, widthOf } from './michi-piezas.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const $ = (id) => document.getElementById(id);
const click = (id) => () => $(id)?.click();
const BASE_H = 300, HELP_H = 38;
export const MODES = ['off', 'cancellation', 'transparency', 'adaptive'];

const help = { x: 0, v: 0 }, busy = { x: 0, v: 0 }, turn = { x: 0, v: 0 };
const now = { msg: null, was: null, swapAt: null, mode: -2, modeAt: null, connectAt: null, noteAt: -9, turns: 0, refreshing: false };
let rects = [];
let still = false;

const ORANGE = [255, 154, 60], BLUE = [120, 170, 255], GREY = [200, 200, 210];

/** Qué falta y cómo se arregla (null si los modos se pueden usar y todo va bien). */
export function budsHelp(v) {
  if (!v.connected) {
    return {
      id: 'lejos', title: 'Conecta tus audífonos', icon: 'estuche', tone: GREY, btns: [['refresh', 'Buscar', 'Buscando…', true]],
      sub: v.failure || (v.ambiguous ? 'Hay varios AirPods cerca. Acerca tu estuche.' : v.nearby ? 'Están cerca. Conéctalos en el Bluetooth de Windows.' : 'Abre el estuche cerca del PC para leer la batería.'),
    };
  }
  if (v.failure) {
    return { id: 'fallo', title: v.canControl ? 'El modo no cambió' : 'No se pudo conectar', sub: v.failure, icon: 'enlace', tone: ORANGE, btns: v.canRepair ? [['repair', 'Reconectar', 'Reconectando…', true]] : [['refresh', 'Reintentar', 'Buscando…', true]] };
  }
  if (v.otherOutput) return { id: 'otro', title: /altavo|speaker|parlante/i.test(v.output) ? 'El sonido sale por los altavoces' : 'El sonido sale por otra salida', sub: v.output ? `Tu PC está usando «${v.output}».` : 'Tu PC está usando otra salida.', icon: 'altavoz', tone: BLUE, btns: [['use', 'Usar los AirPods', 'Cambiando…', true]] };
  if (v.canControl) return null;
  if (v.status === 'connecting' || v.status === 'syncing') return { id: 'enlazando', title: 'Conectando los controles…', sub: 'El sonido ya funciona. Falta leer el modo de ruido.', icon: 'enlace', tone: GREY, btns: v.canRepair ? [['repair', 'Reconectar', 'Reconectando…', true]] : [] };
  if (v.status === 'permission-denied') return { id: 'permiso', title: 'Windows bloqueó a NTPods', sub: 'Revisa que esté bien instalado y reintenta.', icon: 'ondas', tone: ORANGE, btns: [['refresh', 'Reintentar', 'Buscando…'], ['setup', 'Configurar', '', true, true]] };
  if (v.needsSetup) return { id: 'falta', title: 'Falta NTPods para cambiar el modo', sub: 'El sonido y la batería ya funcionan.', icon: 'ondas', tone: ORANGE, btns: [['refresh', 'Reintentar', 'Buscando…'], ['setup', 'Configurar', '', true, true]] };
  if (v.status === 'stale') return { id: 'enlace', title: 'Los controles perdieron el enlace', sub: 'El sonido sigue. Solo falta reconectar los modos.', icon: 'enlace', tone: ORANGE, btns: [['repair', 'Reconectar', 'Reconectando…', true]] };
  return { id: 'activar', title: 'Falta conectar los modos', sub: 'El sonido ya funciona.', icon: 'enlace', tone: ORANGE, btns: [['repair', 'Reconectar', 'Reconectando…', true]] };
}

/** Una vez por cuadro: los datos de la pantalla, su alto y lo que se anima. */
export function feedBuds(d, t, dt) {
  const v = getAirPodsView();
  still = d.still;
  d.budsName = v.name;
  d.budsText = v.isOutput ? 'Tu salida de audio' : v.connected ? 'Conectados' : v.nearby ? 'Cerca de tu PC' : 'Sin conexión';
  const show = v.connected || v.nearby, level = (key) => (show && Number.isFinite(v.battery?.[key]?.level) ? v.battery[key].level : null);
  d.budsL = level('left');
  d.budsR = level('right');
  d.budsCase = level('case');
  d.budsCaseCharging = show && v.battery?.case?.charging === true;
  d.budsCharging = { left: show && v.battery?.left?.charging === true, right: show && v.battery?.right?.charging === true };
  // mientras los audífonos confirman el cambio, el botón ya está en el modo que tocaste
  const mode = v.canControl ? MODES.indexOf(v.pending || v.mode) : -1;
  d.anc = mode;
  if (mode !== now.mode) {
    if (mode >= 0) { now.modeAt = now.mode > -2 ? t : null; if (now.mode === -1) now.connectAt = t; }
    now.mode = mode;
  }
  const next = budsHelp(v);
  if (next?.id !== now.msg?.id && next) { now.was = help.x > 0.4 ? now.msg : null; now.swapAt = now.was ? t : null; }
  if (next) now.msg = next;
  if (v.refreshing && !now.refreshing) now.turns += 1;
  now.refreshing = v.refreshing;
  const doing = v.refreshing ? 'refresh' : v.repairing ? 'repair' : v.switching ? 'use' : '';
  if (still) { help.x = next ? 1 : 0; busy.x = doing ? 1 : 0; turn.x = now.turns; help.v = busy.v = turn.v = 0; } else {
    pull(help, next ? 1 : 0, dt, 230, 0.86);
    pull(busy, doing ? 1 : 0, dt, 260, 0.9);
    pull(turn, now.turns, dt, 60, 0.9);
  }
  if (M?.SHAPES?.panelAudifonos) M.SHAPES.panelAudifonos.h = BASE_H + (next ? HELP_H : 0);
  d.ancHint = '';
  d.au = { v, doing, age: v.age, draw };
}

/** «Apagado» no se puede tocar si está desactivado en los ajustes de los AirPods: el clic lo explica. */
export const offLocked = (d) => Boolean(d.au?.v.canControl && !d.au.v.allowOff && d.anc !== 0);
export function explainOff() { now.noteAt = now.t; }

/** Los botones de esta pantalla, además de los modos y el Bluetooth. */
export function budsHits() {
  const FN = { refresh: click('airpods-refresh'), repair: click('airpods-repair'), use: click('airpods-use'), setup: click('airpods-setup') };
  return rects.map((r) => ({ ...r, fn: FN[r.key.slice(4)] })).filter((r) => r.fn);
}

/** Nada de esto se repinta solo si las animaciones están apagadas. */
export function resetBuds() {
  help.x = busy.x = help.v = busy.v = 0;
  Object.assign(now, { msg: null, was: null, swapAt: null, mode: -2, modeAt: null, connectAt: null, noteAt: -9 });
  if (M?.SHAPES?.panelAudifonos) M.SHAPES.panelAudifonos.h = BASE_H;
}

// Ondas alrededor de cada audífono al cambiar de modo: la cancelación las cierra y el ambiente las abre
function waves(ctx, b, t, d, L) {
  const q = t - (now.modeAt ?? -9);
  if (still || q < 0 || q > 1.9 || d.anc <= 0) return;
  const mode = MODES[d.anc], col = mode === 'cancellation' ? [150, 190, 255] : mode === 'transparency' ? [255, 214, 150] : [190, 160, 255];
  const env = Math.sin((q / 1.9) * Math.PI);
  for (const r of L.cards.slice(0, 2)) {
    const cx = b.x + r.x + 52, cy = b.y + r.y + r.h / 2 - 8;
    ctx.save(); M.H.rrect(ctx, b.x + r.x, b.y + r.y, r.w, r.h, 22); ctx.clip();
    for (let j = 0; j < 4; j++) {
      let ph = (q * 0.75 + j / 4) % 1;
      if (mode === 'cancellation') ph = 1 - ph;
      else if (mode === 'adaptive') ph = 0.5 + 0.5 * Math.sin(q * 3 + j * 1.6);
      ctx.lineWidth = 1.6; ctx.strokeStyle = rgbs(col, 0.42 * env * Math.sin(clamp(ph, 0.02, 0.98) * Math.PI));
      ctx.beginPath(); ctx.arc(cx, cy, 34 + ph * 74, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }
}

/** Lo que va debajo de las baterías. L: las medidas (audLayout) · p: segundos desde que se abrió. */
function draw(ctx, b, t, d, L, p) {
  const { rrect, text, ANC, ancIcon, SURF } = M.H, C = M.C, A = d.au, ox = b.x, oy = b.y, rise = (k) => (1 - k) * 10;
  rects = [];
  now.t = t;
  { // cuándo se leyó la batería y el botón para leerla otra vez
    const k = easeOut(p / 0.35), cx = ox + L.bt.x - 22, cy = oy + L.bt.y + L.bt.h / 2;
    ctx.save(); ctx.globalAlpha *= k; ctx.translate(0, rise(k));
    round(ctx, d, rects, b, 'aud:refresh', cx, cy, 14, (c, x, y, col) => ICONS.vuelta(c, x, y, col, turn.x * Math.PI * 2), A.v.refreshing ? 0.4 : 1);
    text(ctx, A.age, cx - 22, cy + 0.5, 11.5, 450, C.text3, 'right');
    ctx.restore();
  }
  waves(ctx, b, t, d, L);
  const ks = easeOut((p - 0.06) / 0.34), S = L.seg, at = d.ancK ?? d.anc, none = clamp(-at, 0, 1), sx = ox + S.x, sy = oy + S.y;
  ctx.save(); ctx.globalAlpha *= ks; ctx.translate(0, rise(ks));
  ctx.fillStyle = SURF; rrect(ctx, sx, sy, S.w, S.h, 22); ctx.fill();
  // al conectarse, una luz recorre los modos y los enciende
  const lit = now.connectAt == null || still ? 9 : t - now.connectAt;
  if (lit > 0 && lit < 0.9) {
    ctx.save(); rrect(ctx, sx, sy, S.w, S.h, 22); ctx.clip();
    const gx = sx + (S.w + 240) * easeOut(lit / 0.9) - 120, g = ctx.createLinearGradient(gx - 120, 0, gx + 120, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, `rgba(255,255,255,${0.3 * (1 - lit / 0.9)})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(sx, sy, S.w, S.h); ctx.restore();
  }
  L.segs.forEach((r, i) => {
    const [icon, name] = ANC[i], on = r.on, locked = i === 0 && A.v.canControl && !A.v.allowOff, key = `aud:mode:${i}`;
    const hk = over(d, key) * (1 - on) * (1 - none) * (locked ? 0 : 1), pk = down(d, key), x = ox + r.x, y = oy + r.y;
    if (hk > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.07 * hk})`; rrect(ctx, x + 4, y + 4, r.w - 8, r.h - 8, 18); ctx.fill(); }
    if (on > 0.01) { const s = 4 + 1.5 * pk; ctx.fillStyle = `rgba(255,255,255,${0.15 * on})`; rrect(ctx, x + s, y + s, r.w - s * 2, r.h - s * 2, 18); ctx.fill(); }
    // sin control se leen los cuatro nombres; con control, el del elegido (cuando el botón ya tiene su ancho)
    const show = Math.max(on, none), la = smooth((show - 0.55) / 0.45), lw = (widthOf(ctx, name, 12.5, 600) + 8) * smooth(show), gx = x + r.w / 2 - (18 + lw) / 2, cy = y + r.h / 2;
    ancIcon(ctx, gx + 9, cy, 9, icon, on > 0.5 && !still ? t : 0, `rgba(255,255,255,${lerp((0.55 + 0.45 * Math.max(on, hk * 0.6)) * (locked && on < 0.5 ? 0.5 : 1), 0.34, none)})`);
    if (la > 0.01) { ctx.save(); ctx.globalAlpha *= la; ctx.beginPath(); ctx.rect(x + 4, y, r.w - 8, r.h); ctx.clip(); text(ctx, name, gx + 26, cy + 0.5, 12.5, 600, `rgba(255,255,255,${lerp(1, 0.42, none)})`, 'left'); ctx.restore(); }
  });
  const by = sy + S.h, hk = clamp(help.x, 0, 1);
  if (none < 0.6) {
    const note = t - now.noteAt < 3.4 ? 'Enciende «Apagado» en los ajustes de tus AirPods para usarlo' : A.v.pending ? 'Aplicando el modo en tus AirPods…' : ANC[Math.round(clamp(at, 0, 3))][2];
    ctx.save(); ctx.globalAlpha *= clamp(1 - none * 1.7, 0, 1) * clamp(1 - hk * 5, 0, 1);
    text(ctx, note, sx + S.w / 2, by + 16, 11.5, 500, C.text2, 'center'); ctx.restore();
  }
  if (hk > 0.01 && now.msg) helpCard(ctx, b, t, d, A, sx, by + 10, S.w, hk);
  ctx.restore();
}

function helpCard(ctx, b, t, d, A, x, y, w, hk) {
  const { rrect, text, wrap, fit, ancIcon, SURF } = M.H, C = M.C, h = 58, live = rects;
  const one = (H, k, dy, hot) => {
    if (k <= 0.01) return;
    const cx = x + 29, cy = y + h / 2, tone = rgbs(H.tone), out = hot ? live : [];
    ctx.save(); ctx.globalAlpha *= k; ctx.translate(0, dy);
    ctx.fillStyle = rgbs(H.tone, 0.16); ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.fill();
    if (H.icon === 'ondas') ancIcon(ctx, cx, cy, 9, 'cancel', still ? 0 : t, tone); else ICONS[H.icon](ctx, cx, cy, tone);
    let bx = x + w - 14;
    [...H.btns].reverse().forEach(([key, label, doing, white, away]) => {
      const on = hot && A.doing === key && doing, lab = on ? doing : label, bw = widthOf(ctx, lab, 12.5, 600) + 28 + (away ? 13 : 0) + (on ? 16 : 0);
      bx -= bw;
      pill(ctx, d, out, b, `aud:${key}`, lab, bx, y + 14, bw, 30, { white, end: away ? ICONS.subir : null, icon: on ? (c, xx, yy, col) => spin(c, xx, yy, 5, t, col, still, 1.7) : null });
      bx -= 8;
    });
    // una explicación larga ocupa dos renglones en vez de cortarse
    const room = bx - x - 62;
    ctx.font = `450 12px ${M.H.FONT}`;
    const rows = wrap(ctx, H.sub, room), two = rows.length > 1;
    text(ctx, fit(ctx, H.title, room, 13.5, 600), x + 58, y + (two ? 14 : 21), 13.5, 600, C.text, 'left');
    text(ctx, rows[0], x + 58, y + (two ? 30 : 39), 12, 450, C.text2, 'left');
    if (two) text(ctx, fit(ctx, rows.slice(1).join(' '), room, 12, 450), x + 58, y + 45, 12, 450, C.text2, 'left');
    ctx.restore();
  };
  ctx.save(); ctx.globalAlpha *= smooth(hk); ctx.translate(0, (1 - hk) * -14);
  ctx.fillStyle = SURF; rrect(ctx, x, y, w, h, 22); ctx.fill();
  ctx.save(); rrect(ctx, x, y, w, h, 22); ctx.clip();
  const k = now.swapAt == null || still ? 1 : clamp((t - now.swapAt) / 0.34, 0, 1), inK = easeOut((k - 0.25) / 0.75);
  if (k < 1 && now.was) one(now.was, 1 - easeOut(k * 1.8), -14 * easeOut(k), false);
  one(now.msg, k < 1 ? inK : 1, k < 1 ? 14 * (1 - inK) : 0, true);
  ctx.restore();
  ctx.restore();
}
