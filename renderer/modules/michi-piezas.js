// =============================================================================
//  renderer/modules/michi-piezas.js — Botones e iconos del panel dibujado
// -----------------------------------------------------------------------------
//  Piezas que comparten Audífonos, la conversación de la IA y las sesiones:
//  pastillas y botones redondos que se aclaran al pasar y se hunden al tocar,
//  y sus iconos. Cada botón apunta su sitio en `rects` (en coordenadas de la
//  isla) mientras se dibuja: así el clic cae siempre donde se ve.
// =============================================================================

const M = typeof window !== 'undefined' ? window.MichiIsla : null;

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
export const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const rgbs = (c, a) => (a == null ? `rgb(${c.join(',')})` : `rgba(${c.join(',')},${a})`);

export const over = (d, key) => clamp(d.hov?.[key] || 0, 0, 1);
export const down = (d, key) => clamp(d.prs?.[key] || 0, 0, 1);

export function widthOf(ctx, s, size, weight, font) {
  ctx.font = `${weight} ${size}px ${font || M.H.FONT}`;
  return ctx.measureText(s).width;
}

/** Dibuja algo que se hunde un poco mientras lo aprietas. */
export function pressed(ctx, d, key, x, y, w, h, paint) {
  const p = down(d, key), cx = x + w / 2, cy = y + h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1 - 0.06 * p, 1 - 0.06 * p);
  ctx.translate(-cx, -cy);
  paint();
  ctx.restore();
}

/**
 * Una pastilla con su texto.
 * @param o { white, size, enabled (0 a 1), icon, end (icono al final), soft (0 a 1: fondo tenue) }
 */
export function pill(ctx, d, rects, b, key, label, x, y, w, h, o = {}) {
  const { rrect, text } = M.H, on = o.enabled ?? 1, size = o.size || 12.5;
  pressed(ctx, d, key, x, y, w, h, () => {
    const k = over(d, key) * on, grey = 42 + 22 * k;
    ctx.fillStyle = o.white ? `rgba(255,255,255,${(0.28 + 0.72 * on) * (1 - 0.12 * k)})`
      : o.soft != null ? `rgba(255,255,255,${o.soft + 0.08 * k})` : `rgb(${grey},${grey},${grey + 3})`;
    rrect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    const color = o.white ? (on > 0.5 ? '#000' : 'rgba(0,0,0,0.6)') : o.color || `rgba(255,255,255,${on > 0.5 ? 1 : 0.4})`;
    const lw = widthOf(ctx, label, size, 600), ic = o.icon ? 18 : 0, end = o.end ? 13 : 0, x0 = x + (w - lw - ic - end) / 2;
    if (o.icon) o.icon(ctx, x0 + 6, y + h / 2, color);
    text(ctx, label, x0 + ic, y + h / 2 + 0.5, size, 600, color, 'left');
    if (o.end) o.end(ctx, x0 + ic + lw + 9, y + h / 2, color);
  });
  if (on > 0.5 || o.always) rects.push({ key, x: x - b.x, y: y - b.y, w, h });
}

export function round(ctx, d, rects, b, key, cx, cy, r, icon, on = 1) {
  pressed(ctx, d, key, cx - r, cy - r, r * 2, r * 2, () => {
    const k = over(d, key) * on;
    ctx.fillStyle = `rgba(255,255,255,${0.09 + 0.11 * k})`;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    icon(ctx, cx, cy, `rgba(255,255,255,${(0.8 + 0.2 * k) * (0.35 + 0.65 * on)})`);
  });
  if (on > 0.5) rects.push({ key, x: cx - r - b.x, y: cy - r - b.y, w: r * 2, h: r * 2 });
}

const line = (ctx, w, color) => { ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineCap = ctx.lineJoin = 'round'; };

export const ICONS = {
  subir(ctx, x, y, c) {
    line(ctx, 1.6, c); ctx.beginPath(); ctx.moveTo(x - 3, y + 3); ctx.lineTo(x + 3, y - 3); ctx.moveTo(x - 1.6, y - 3); ctx.lineTo(x + 3, y - 3); ctx.lineTo(x + 3, y + 1.6); ctx.stroke();
  },
  vuelta(ctx, x, y, c, turn = 0) {
    const a = Math.PI * 1.72, ex = 5 * Math.cos(a), ey = 5 * Math.sin(a);
    ctx.save(); ctx.translate(x, y); ctx.rotate(turn); line(ctx, 1.5, c);
    ctx.beginPath(); ctx.arc(0, 0, 5, 0.35, a); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ex + 1.5, ey - 3.6); ctx.lineTo(ex + 0.5, ey + 0.4); ctx.lineTo(ex - 3.5, ey - 0.2); ctx.stroke(); ctx.restore();
  },
  atras(ctx, x, y, c) {
    line(ctx, 1.8, c); ctx.beginPath(); ctx.moveTo(x + 2, y - 4.6); ctx.lineTo(x - 2.6, y); ctx.lineTo(x + 2, y + 4.6); ctx.stroke();
  },
  nueva(ctx, x, y, c) {
    line(ctx, 1.5, c);
    ctx.beginPath(); ctx.moveTo(x + 1, y - 5.6); ctx.lineTo(x - 3.6, y - 5.6); ctx.quadraticCurveTo(x - 6, y - 5.6, x - 6, y - 3.2); ctx.lineTo(x - 6, y + 3.4); ctx.quadraticCurveTo(x - 6, y + 5.8, x - 3.6, y + 5.8); ctx.lineTo(x + 3, y + 5.8); ctx.quadraticCurveTo(x + 5.4, y + 5.8, x + 5.4, y + 3.4); ctx.lineTo(x + 5.4, y - 0.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 1.6, y + 1.6); ctx.lineTo(x - 1.1, y - 0.7); ctx.lineTo(x + 5, y - 6.8); ctx.lineTo(x + 6.8, y - 5); ctx.lineTo(x + 0.7, y + 1.1); ctx.closePath(); ctx.stroke();
  },
  copia(ctx, x, y, c) { ctx.save(); ctx.translate(x, y); ctx.scale(0.78, 0.78); M.H.ICON.copiar(ctx, 0, 0, c); ctx.restore(); },
  hecho(ctx, x, y, c) { line(ctx, 1.7, c); ctx.beginPath(); ctx.moveTo(x - 4, y + 0.4); ctx.lineTo(x - 1.2, y + 3.2); ctx.lineTo(x + 4.4, y - 3); ctx.stroke(); },
  reusar(ctx, x, y, c) {
    line(ctx, 1.4, c); ctx.beginPath(); ctx.moveTo(x - 1.5, y - 5); ctx.lineTo(x - 4.6, y - 2); ctx.lineTo(x - 1.5, y + 1); ctx.moveTo(x - 4.6, y - 2); ctx.lineTo(x + 1.6, y - 2); ctx.quadraticCurveTo(x + 5, y - 2, x + 5, y + 1.4); ctx.quadraticCurveTo(x + 5, y + 4.6, x + 1.6, y + 4.6); ctx.stroke();
  },
  archivo(ctx, x, y, c) {
    line(ctx, 1.5, c); ctx.beginPath(); ctx.moveTo(x + 4.6, y - 1.6); ctx.lineTo(x - 0.8, y + 3.8); ctx.bezierCurveTo(x - 3, y + 6, x - 6.4, y + 2.6, x - 4.2, y + 0.4); ctx.lineTo(x + 1.6, y - 5.4); ctx.bezierCurveTo(x + 3.2, y - 7, x + 5.8, y - 4.4, x + 4.2, y - 2.8); ctx.stroke();
  },
  terminal(ctx, x, y, c) {
    line(ctx, 1.4, c); M.H.rrect(ctx, x - 7, y - 5.5, 14, 11, 3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 4, y - 2.2); ctx.lineTo(x - 1.6, y); ctx.lineTo(x - 4, y + 2.2); ctx.moveTo(x + 0.6, y + 2.4); ctx.lineTo(x + 3.6, y + 2.4); ctx.stroke();
  },
  mas(ctx, x, y, c, turn = 0) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(turn); line(ctx, 1.8, c); ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.moveTo(0, -5); ctx.lineTo(0, 5); ctx.stroke(); ctx.restore();
  },
  cerrar(ctx, x, y, c) { line(ctx, 1.6, c); ctx.beginPath(); ctx.moveTo(x - 3, y - 3); ctx.lineTo(x + 3, y + 3); ctx.moveTo(x + 3, y - 3); ctx.lineTo(x - 3, y + 3); ctx.stroke(); },
  lapiz(ctx, x, y, c) { ctx.save(); ctx.translate(x, y); ctx.scale(0.8, 0.8); M.H.ICON.lapiz(ctx, 0, 0, c); ctx.restore(); },
  enlace(ctx, x, y, c) {
    line(ctx, 1.8, c); ctx.beginPath(); ctx.arc(x - 4, y + 4, 4.6, 0.9, Math.PI * 1.9); ctx.stroke(); ctx.beginPath(); ctx.arc(x + 4, y - 4, 4.6, Math.PI + 0.9, Math.PI * 2.9); ctx.stroke();
  },
  altavoz(ctx, x, y, c) {
    line(ctx, 1.7, c); ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(x - 7, y - 2.4); ctx.lineTo(x - 3.6, y - 2.4); ctx.lineTo(x + 0.6, y - 6); ctx.lineTo(x + 0.6, y + 6); ctx.lineTo(x - 3.6, y + 2.4); ctx.lineTo(x - 7, y + 2.4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 1.6, y, 4, -0.8, 0.8); ctx.stroke(); ctx.beginPath(); ctx.arc(x + 1.6, y, 7.4, -0.8, 0.8); ctx.stroke();
  },
  estuche(ctx, x, y, c) {
    line(ctx, 1.7, c); M.H.rrect(ctx, x - 8, y - 6.5, 16, 13, 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 8, y - 1.6); ctx.lineTo(x + 8, y - 1.6); ctx.stroke();
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y + 2, 1.2, 0, Math.PI * 2); ctx.fill();
  },
};

/** El arco que gira mientras algo está en marcha. */
export function spin(ctx, x, y, r, t, color, still, w = 1.8) {
  line(ctx, w, color);
  const a = still ? -Math.PI / 2 : t * 5;
  ctx.beginPath(); ctx.arc(x, y, r, a, a + Math.PI * 1.4); ctx.stroke();
}

/** Un texto con un brillo que lo recorre (quieto si no hay animaciones). */
export function shimmer(ctx, s, x, y, size, weight, t, low = 0.5, still = false) {
  const w = widthOf(ctx, s, size, weight);
  if (still) ctx.fillStyle = 'rgba(255,255,255,0.75)';
  else {
    const at = x + ((t * 0.8) % 1.4) * (w + 60) - 30, g = ctx.createLinearGradient(at - 30, 0, at + 30, 0);
    g.addColorStop(0, `rgba(255,255,255,${low})`); g.addColorStop(0.5, '#fff'); g.addColorStop(1, `rgba(255,255,255,${low})`);
    ctx.fillStyle = g;
  }
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

/** El círculo de cada paso: hecho, falló, espera por ti o en marcha. */
export function stateDot(ctx, kind, x, y, r, t, color, still) {
  if (kind === 'ok') {
    ctx.fillStyle = 'rgba(52,210,123,0.18)'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    M.H.check(ctx, x, y, r * 0.95, M.C.green, 1, 1.6);
  } else if (kind === 'err') {
    ctx.fillStyle = 'rgba(255,90,79,0.2)'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    line(ctx, 1.6, '#FF5A4F'); const q = r * 0.33; ctx.beginPath(); ctx.moveTo(x - q, y - q); ctx.lineTo(x + q, y + q); ctx.moveTo(x + q, y - q); ctx.lineTo(x - q, y + q); ctx.stroke();
  } else if (kind === 'wait') { ctx.fillStyle = '#F7C04A'; ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0, Math.PI * 2); ctx.fill(); } else spin(ctx, x, y, r * 0.8, t, color, still);
}
