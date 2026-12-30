/* Michi · el dibujo de la isla (el mismo del borrador aprobado, ahora con datos reales).
   renderer/modules/michi-lienzo.js le pasa el estado de la app; aquí solo se dibuja.
   Mismo dibujo en el navegador (canvas) y en Node (@napi-rs/canvas).
   Forma: píldora negra flotante, esquinas continuas, sin bordes ni brillos.
   Movimiento: muelles (masa-resorte) para tamaño y esquinas; el contenido
   aparece con desenfoque + escala y se va rápido. */
(function (root) {
  'use strict';

  const FONT = 'Inter, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif';
  const MONO = '"Cascadia Code", Consolas, "DejaVu Sans Mono", monospace';

  // Paleta: negro puro, blanco y grises; un solo acento por actividad.
  const C = {
    island: '#000000',
    text: '#FFFFFF',
    text2: 'rgba(255,255,255,0.56)',
    text3: 'rgba(255,255,255,0.36)',
    fill: 'rgba(255,255,255,0.12)',
    fill2: '#1C1C1E',
    button: '#2A2A2D',
    orange: '#FF9A3C',
    green: '#34D27B',
    red: '#FF5A4F',
    music: '#F7A35C',
  };

  // Tamaños (px lógicos) de cada estado.
  const SHAPES = {
    reposo: { w: 176, h: 36, r: 18 },
    musica: { w: 152, h: 36, r: 18 }, // mide lo que lleva (FIT.musica), con el mismo margen en las dos orillas
    // los avisos chicos se ajustan a lo que muestran (FIT, más abajo); estos son sus tamaños de siempre
    temporizador: { w: 184, h: 36, r: 18 },
    focoVivo: { w: 264, h: 64, r: 32 },
    claude: { w: 208, h: 36, r: 18 },
    hecho: { w: 176, h: 36, r: 18 },
    musicaAbierta: { w: 372, h: 152, r: 44 },
    permiso: { w: 372, h: 136, r: 40 },
    panelInicio: { w: 640, h: 300, r: 46 },
    panelMusica: { w: 640, h: 300, r: 46 },
    panelFocus: { w: 640, h: 300, r: 46 },
    panelIA: { w: 640, h: 362, r: 46 },
    panelGaming: { w: 640, h: 300, r: 46 },
    panelNotas: { w: 640, h: 300, r: 46 },
    panelAudifonos: { w: 640, h: 300, r: 46 },
    audifonos: { w: 380, h: 88, r: 40 },
    audifonosMini: { w: 236, h: 36, r: 18 },
    soltar: { w: 380, h: 118, r: 44 },
    llamada: { w: 384, h: 84, r: 42 },
    llamadaActiva: { w: 176, h: 36, r: 18 }, // mismo ancho que en reposo, como la música
    aviso: { w: 216, h: 36, r: 18 },
    nivel: { w: 248, h: 36, r: 18 },
    bandejaMini: { w: 236, h: 36, r: 18 },
    panelBandeja: { w: 640, h: 300, r: 46 },
    modoRuido: { w: 256, h: 36, r: 18 },
    panelPortapapeles: { w: 640, h: 300, r: 46 },
    panelAgenda: { w: 640, h: 300, r: 46 },
    panelSesiones: { w: 640, h: 300, r: 46 },
    panelSesionesVacio: { w: 640, h: 300, r: 46 },
    panelAjustes: { w: 640, h: 300, r: 46 },
    dictado: { w: 344, h: 76, r: 30 },
    // Hey Michi terminó: lo que hizo (hasta 2 líneas) y, debajo, lo que dijiste
    heyEscucha: { w: 316, h: 116, r: 40 },
    heyRespuesta: { w: 340, h: 120, r: 40 },
    avisoJuego: { w: 476, h: 92, r: 46 }, // mide lo que lleva (FIT.avisoJuego)
    iaRapida: { w: 452, h: 150, r: 38 },
    leyendo: { w: 400, h: 96, r: 34 },
    controlPC: { w: 384, h: 40, r: 20 },
    // «Usar mi PC»: usándolo, cerrando, cerrado, sin responder y «no pude cerrarlo»
    pcVivo: { w: 412, h: 56, r: 28 },
    pcCierra: { w: 300, h: 56, r: 28 },
    pcListo: { w: 312, h: 56, r: 28 },
    pcColgado: { w: 420, h: 132, r: 36 },
    pcFalla: { w: 420, h: 132, r: 36 },
    // actividades (borradores de docs/borradores/ideas-isla): todas miden lo que muestran (FIT)
    actividad: { w: 184, h: 36, r: 18 },
    actividadAbierta: { w: 340, h: 64, r: 32 },
    actividadLista: { w: 320, h: 64, r: 32 },
    reunion: { w: 212, h: 36, r: 18 },
    reunionAbierta: { w: 352, h: 76, r: 38 },
    cuenta: { w: 184, h: 36, r: 18 },
    cuentaAbierta: { w: 286, h: 64, r: 32 },
    cuentaFin: { w: 340, h: 64, r: 32 },
    cuentaAviso: { w: 300, h: 56, r: 28 },
    rachaAviso: { w: 340, h: 72, r: 36 },
    rachaAbierta: { w: 400, h: 116, r: 46 },
    commitNuevo: { w: 360, h: 72, r: 36 },
    pensando: { w: 178, h: 36, r: 18 }, // la IA sigue respondiendo con la isla cerrada
    pensandoAbierta: { w: 348, h: 64, r: 32 },
    respuesta: { w: 372, h: 82, r: 38 },
    climaAbierto: { w: 360, h: 72, r: 36 }, // 90 con el renglón del commit
  };

  // ---------- Muelles ----------
  // Abrir: algo de rebote (zeta 0.74). Cerrar: sin rebote (zeta 1).
  function Spring(v) { this.x = v; this.v = 0; this.target = v; }
  Spring.prototype.step = function (dt, k, zeta) {
    const c = 2 * Math.sqrt(k) * zeta;
    // integración en subpasos para estabilidad
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = -k * (this.x - this.target) - c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
  };

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  // como easeOut, pero se pasa un poquito y vuelve (el rebote suave de iOS)
  const backOut = (t) => { const x = clamp(t, 0, 1) - 1; return 1 + 2.2 * x * x * x + 1.2 * x * x; };
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  // luces de IA que entran y salen suave: sube en 'inn' s desde 'a' y baja en 'out' s desde 'b'
  const glowEnv = (p, a, inn, b, out) => smooth((p - a) / inn) * (b == null ? 1 : 1 - smooth((p - b) / out));
  const easeInOut = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

  // ---------- Esquinas continuas (suavizado tipo «squircle») ----------
  function cornerParams(r, s, maxP) {
    let p = (1 + s) * r;
    if (p > maxP) { s = Math.max(0, maxP / r - 1); p = Math.min(p, maxP); }
    const arcMeasure = 90 * (1 - s);
    const arcLen = Math.sin((arcMeasure / 2) * Math.PI / 180) * r * Math.SQRT2;
    const alpha = (90 - arcMeasure) / 2;
    const p3p4 = r * Math.tan((alpha / 2) * Math.PI / 180);
    const beta = 45 * s;
    const c = p3p4 * Math.cos(beta * Math.PI / 180);
    const d = c * Math.tan(beta * Math.PI / 180);
    const b = (p - arcLen - c - d) / 3;
    const a = 2 * b;
    return { p, a, b, c, d, arcLen, r, alpha };
  }

  function squirclePath(ctx, x, y, w, h, r, smoothing) {
    r = Math.min(r, w / 2, h / 2);
    const maxP = Math.min(w, h) / 2;
    const q = cornerParams(r, smoothing, maxP);
    const { p, a, b, c, d, arcLen } = q;
    ctx.beginPath();
    // arriba
    ctx.moveTo(x + p, y);
    ctx.lineTo(x + w - p, y);
    // esquina sup. der.
    let cx = x + w - p, cy = y;
    ctx.bezierCurveTo(cx + a, cy, cx + a + b, cy, cx + a + b + c, cy + d);
    cx += a + b + c; cy += d;
    arcPts(ctx, x + w - r, y + r, r, -Math.PI / 2 + toRad(q.alpha), -toRad(q.alpha));
    cx += arcLen; cy += arcLen;
    ctx.bezierCurveTo(cx + d, cy + c, cx + d, cy + b + c, cx + d, cy + a + b + c);
    // derecha
    ctx.lineTo(x + w, y + h - p);
    cx = x + w; cy = y + h - p;
    ctx.bezierCurveTo(cx, cy + a, cx, cy + a + b, cx - d, cy + a + b + c);
    cx -= d; cy += a + b + c;
    arcPts(ctx, x + w - r, y + h - r, r, toRad(q.alpha), Math.PI / 2 - toRad(q.alpha));
    cx -= arcLen; cy += arcLen;
    ctx.bezierCurveTo(cx - c, cy + d, cx - b - c, cy + d, cx - a - b - c, cy + d);
    // abajo
    ctx.lineTo(x + p, y + h);
    cx = x + p; cy = y + h;
    ctx.bezierCurveTo(cx - a, cy, cx - a - b, cy, cx - a - b - c, cy - d);
    cx -= a + b + c; cy -= d;
    arcPts(ctx, x + r, y + h - r, r, Math.PI / 2 + toRad(q.alpha), Math.PI - toRad(q.alpha));
    cx -= arcLen; cy -= arcLen;
    ctx.bezierCurveTo(cx - d, cy - c, cx - d, cy - b - c, cx - d, cy - a - b - c);
    // izquierda
    ctx.lineTo(x, y + p);
    cx = x; cy = y + p;
    ctx.bezierCurveTo(cx, cy - a, cx, cy - a - b, cx + d, cy - a - b - c);
    cx += d; cy -= a + b + c;
    arcPts(ctx, x + r, y + r, r, Math.PI + toRad(q.alpha), 1.5 * Math.PI - toRad(q.alpha));
    ctx.bezierCurveTo(x + p - a - b, y, x + p - a, y, x + p, y);
    ctx.closePath();
  }
  function toRad(d) { return d * Math.PI / 180; }
  function arcPts(ctx, cx, cy, r, a0, a1) {
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * (i / n);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  }

  function rrect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ---------- Piezas pequeñas (dibujadas a mano, originales) ----------
  // La carátula de verdad (la pone michi-lienzo.js); sin carátula, un cuadro gris con una nota
  let ART = null;
  function setArt(img) { ART = img && img.complete && img.naturalWidth ? img : null; }
  function albumArt(ctx, x, y, s, r) {
    if (ART) { ctx.save(); rrect(ctx, x, y, s, s, r); ctx.clip(); ctx.drawImage(ART, x, y, s, s); ctx.restore(); return; }
    if (typeof window !== 'undefined' && window.MICHI_REAL) {
      ctx.save(); ctx.fillStyle = '#2A2A2D'; rrect(ctx, x, y, s, s, r); ctx.fill();
      note(ctx, x + s * 0.4, y + s * 0.68, s * 0.24, 'rgba(255,255,255,0.6)'); ctx.restore(); return;
    }
    ctx.save();
    rrect(ctx, x, y, s, s, r); ctx.clip();
    const g = ctx.createLinearGradient(x, y, x, y + s);
    g.addColorStop(0, '#F2795A'); g.addColorStop(0.55, '#F6B26B'); g.addColorStop(1, '#7A4B8C');
    ctx.fillStyle = g; ctx.fillRect(x, y, s, s);
    ctx.fillStyle = 'rgba(255,236,190,0.95)';
    ctx.beginPath(); ctx.arc(x + s * 0.5, y + s * 0.6, s * 0.17, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3B2A52';
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.78); ctx.lineTo(x + s * 0.3, y + s * 0.6); ctx.lineTo(x + s * 0.55, y + s * 0.76);
    ctx.lineTo(x + s * 0.78, y + s * 0.62); ctx.lineTo(x + s, y + s * 0.8); ctx.lineTo(x + s, y + s); ctx.lineTo(x, y + s);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function waveBars(ctx, x, cy, t, color, n, gap, bw, hmax) {
    ctx.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const ph = t * (5.2 + i * 0.9) + i * 1.7;
      const v = 0.28 + 0.72 * Math.abs(Math.sin(ph) * 0.6 + Math.sin(ph * 0.53 + i) * 0.4);
      const hh = Math.max(bw, hmax * v);
      rrect(ctx, x + i * (bw + gap), cy - hh / 2, bw, hh, bw / 2); ctx.fill();
    }
  }

  function ring(ctx, cx, cy, r, frac, color, lw) {
    ctx.lineWidth = lw; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,154,60,0.28)';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
  }

  function spinner(ctx, cx, cy, r, t, color) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * 5.4);
    ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 0.62); ctx.stroke();
    ctx.restore();
  }

  function check(ctx, cx, cy, r, color, k, lw) {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#000'; ctx.lineWidth = lw || 1.9; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const p0 = [cx - r * 0.42, cy + r * 0.02], p1 = [cx - r * 0.1, cy + r * 0.34], p2 = [cx + r * 0.46, cy - r * 0.32];
    k = clamp(k == null ? 1 : k, 0, 1);
    ctx.beginPath(); ctx.moveTo(p0[0], p0[1]);
    if (k < 0.4) { const u = k / 0.4; ctx.lineTo(lerp(p0[0], p1[0], u), lerp(p0[1], p1[1], u)); }
    else { ctx.lineTo(p1[0], p1[1]); const u = (k - 0.4) / 0.6; ctx.lineTo(lerp(p1[0], p2[0], u), lerp(p1[1], p2[1], u)); }
    ctx.stroke();
  }

  function terminalGlyph(ctx, x, y, s) {
    ctx.fillStyle = C.button; rrect(ctx, x, y, s, s, s * 0.28); ctx.fill();
    ctx.strokeStyle = C.text; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x + s * 0.28, y + s * 0.34); ctx.lineTo(x + s * 0.46, y + s * 0.5); ctx.lineTo(x + s * 0.28, y + s * 0.66); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + s * 0.54, y + s * 0.68); ctx.lineTo(x + s * 0.74, y + s * 0.68); ctx.stroke();
  }

  function playerIcons(ctx, cx, cy, playing) {
    ctx.fillStyle = C.text;
    // anterior
    const tri = (x, y, dir, s) => { ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + dir * s * 1.25, y); ctx.lineTo(x, y + s); ctx.closePath(); ctx.fill(); };
    tri(cx - 52, cy, -1, 7); tri(cx - 62, cy, -1, 7);
    tri(cx + 52, cy, 1, 7); tri(cx + 62, cy, 1, 7);
    if (playing) { rrect(ctx, cx - 8, cy - 10, 5.5, 20, 1.6); ctx.fill(); rrect(ctx, cx + 2.5, cy - 10, 5.5, 20, 1.6); ctx.fill(); }
    else tri(cx - 6, cy, 1, 11);
  }

  function battery(ctx, x, y, frac, color) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.4;
    rrect(ctx, x, y, 28, 14, 4); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; rrect(ctx, x + 29.5, y + 4.5, 2.4, 5, 1); ctx.fill();
    ctx.fillStyle = color; rrect(ctx, x + 2.5, y + 2.5, Math.max(3, 23 * frac), 9, 2); ctx.fill();
  }

  function text(ctx, s, x, y, size, weight, color, align, font) {
    ctx.font = `${weight} ${size}px ${font || FONT}`;
    ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  }

  // Números que cambian solos (cronómetros): cada cifra va centrada en una casilla del mismo ancho.
  // En Inter el 1 es bastante más estrecho que el 0, y al pasar los segundos el texto cambiaba de
  // ancho y empujaba los dos puntos de un lado a otro. Así se quedan clavados en su sitio.
  const DIGITS = new Map();
  function digitCell(ctx, size, weight, font) {
    ctx.font = `${weight} ${size}px ${font || FONT}`;
    // el ancho del 0 va en la clave: si la letra termina de cargar después, se vuelve a medir
    const key = `${ctx.font}|${ctx.measureText('0').width}`;
    let m = DIGITS.get(key);
    if (!m) {
      const w = Array.from('0123456789', (c) => ctx.measureText(c).width);
      m = { w, cell: Math.max(...w) };
      if (DIGITS.size > 60) DIGITS.clear();
      DIGITS.set(key, m);
    }
    return m;
  }
  const isDigit = (c) => c >= '0' && c <= '9';
  function numWidth(ctx, s, size, weight, font) {
    const m = digitCell(ctx, size, weight, font);
    let w = 0;
    for (const c of String(s)) w += isDigit(c) ? m.cell : ctx.measureText(c).width;
    return w;
  }
  function num(ctx, s, x, y, size, weight, color, align, font) {
    const m = digitCell(ctx, size, weight, font), total = numWidth(ctx, s, size, weight, font);
    let at = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
    ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (const c of String(s)) {
      const w = isDigit(c) ? m.cell : ctx.measureText(c).width;
      ctx.fillText(c, isDigit(c) ? at + (m.cell - m.w[+c]) / 2 : at, y);
      at += w;
    }
  }

  // ---------- Gatito (el dibujo de Michi, en píxeles) ----------
  let KIT = null;
  function kit() {
    if (KIT) return KIT;
    KIT = (typeof root !== 'undefined' && root.MichiKitten) || null;
    if (!KIT && typeof require === 'function') { try { KIT = require('./michi-gatito.js'); } catch (e) { KIT = null; } }
    return KIT;
  }
  const kitBounds = {};
  function bounds(pose) {
    if (kitBounds[pose]) return kitBounds[pose];
    const rows = kit().poses[pose]; let x0 = 99, y0 = 99, x1 = -1, y1 = -1;
    rows.forEach((r, y) => [...r].forEach((c, x) => { if (c !== '.' && c !== 'Z') { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }));
    return (kitBounds[pose] = { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  // Reloj global del dibujo: lo fija Island.draw para que el gatito parpadee y respire solo
  let NOW = 0;
  // parpadeo: cada ~3,7 s, a veces doble
  const blinking = (t, seed) => { const bp = (t + seed) % 3.7; return bp < 0.11 || (Math.floor((t + seed) / 3.7) % 3 === 0 && bp > 0.24 && bp < 0.34); };
  const catSeed = (cx) => (cx * 0.0137) % 5;
  // Cada pose como tramos horizontales del mismo color: [color, columna, largo, fila, ¿ojo?]. Se calcula una vez.
  const kitRuns = {};
  function runsOf(pose) {
    if (kitRuns[pose]) return kitRuns[pose];
    const rows = kit().poses[pose], runs = []; let lastEye = -1;
    rows.forEach((r, y) => {
      const eyeRow = r.indexOf('E') >= 0; if (eyeRow) lastEye = y;
      for (let x = 0; x < r.length;) {
        const c = r[x]; let e = x + 1;
        while (e < r.length && r[e] === c) e++;
        if (c !== '.') runs.push([c, x, e - x, y, eyeRow && (c === 'E' || c === 'L')]);
        x = e;
      }
    });
    return (kitRuns[pose] = { runs, lastEye });
  }
  // Dibuja el gatito centrado en (cx, cy) con alto h. zAlpha: opacidad de las Z al dormir.
  // o: { blink: forzar ojos cerrados, look: mirar a un lado (-1..1), flip, breathe (0 = quieto), squash, tilt }
  let CAT = null, CAT_MUTE = false; // dónde quedó Michi en este cuadro; callado, no se pinta (viaja entre dos escenas)
  function kitten(ctx, pose, cx, cy, h, zAlpha, o) {
    const K = kit(); if (!K) return;
    o = o || {};
    if (!o.travel) { CAT = { pose, x: cx, y: cy, h, o }; if (CAT_MUTE) return; }
    const bb = bounds(pose), px = h / bb.h;
    const ox = cx - (bb.w * px) / 2, oy = cy - (bb.h * px) / 2;
    const pal = Object.assign({ E: '#2a1f1c' }, K.palette);
    const seed = catSeed(cx);
    const closed = o.blink != null ? o.blink : (pose !== 'durmiendo' && blinking(NOW, seed));
    const look = o.look || 0;
    // respirar: se hincha un poco por abajo; dormido, más lento y más hondo
    const br = o.breathe == null ? (pose.startsWith('caminando') ? 0 : 1) : o.breathe;
    const sl = pose === 'durmiendo', bs = br * Math.sin((NOW + seed) * (sl ? 1.7 : 2.4)) * (sl ? 0.04 : 0.022);
    const sq = o.squash || 0;
    ctx.save();
    ctx.translate(cx, oy + bb.h * px);
    if (o.tilt) ctx.rotate(o.tilt);
    ctx.scale((o.flip ? -1 : 1) * (1 - bs * 0.5 + sq * 0.5), 1 + bs - sq);
    ctx.translate(-cx, -(oy + bb.h * px));
    // con un leve solape para que no se vean costuras
    const { runs, lastEye } = runsOf(pose);
    for (const [c, x, len, y, isEye] of runs) {
      if (c === 'Z' && !zAlpha) continue;
      ctx.fillStyle = c === 'Z' ? `rgba(200,210,230,${0.9 * zAlpha})` : (isEye && (closed || look) ? pal.B : (pal[c] || '#fff'));
      ctx.fillRect(ox + (x - bb.x0) * px - 0.25, oy + (y - bb.y0) * px - 0.25, len * px + 0.5, px + 0.5);
      if (isEye && !closed && look) { ctx.fillStyle = pal[c]; ctx.fillRect(ox + (x - bb.x0 + look * 0.4) * px, oy + (y - bb.y0) * px, len * px, px); }
      if (isEye && closed && y === lastEye && c === 'E') { ctx.fillStyle = pal.E; ctx.fillRect(ox + (x - bb.x0) * px - px * 0.15, oy + (y - bb.y0) * px + px * 0.1, len * px + px * 0.3, px * 0.42); }
    }
    ctx.restore();
  }
  // «z» que suben despacio desde la cabeza del gatito dormido
  function sleepZ(ctx, x, y, s, t, n = 3) {
    if (CAT_MUTE) return;
    for (let i = 0; i < n; i++) {
      const ph = (t * 0.32 + i / 3) % 1;
      ctx.save(); ctx.globalAlpha *= Math.sin(ph * Math.PI) * 0.85;
      text(ctx, 'z', x + ph * s * 0.9 + Math.sin(ph * 6 + i) * s * 0.12, y - ph * s * 1.3, s * (0.45 + ph * 0.45), 700, '#C8D2E6', 'center');
      ctx.restore();
    }
  }
  // Michi en reposo: duerme y, cada rato, se despierta a hacer algo distinto (vuelta de 24 s):
  // da un paseíto, persigue una luciérnaga, se estira con un bostezo o se lava la patita.
  // con los puntos de micrófono o cámara a la vista, Michi no se pasea ni caza luciérnagas hacia el centro
  let IDLE_CALM = false, idleSeed = 0;
  function michiIdle(ctx, cx, cy, h, t, zs = 3) { // zs: cuántas «z» suben mientras duerme
    idleSeed = catSeed(cx);
    const L = 24, p = t % L;
    let n = Math.floor(t / L) % 4;
    if (IDLE_CALM && n < 2) n += 2;
    const sleep = () => { kitten(ctx, 'durmiendo', cx, cy, h, 0); sleepZ(ctx, cx + h * 0.35, cy - h * 0.2, h * 0.55, t, zs); };
    if (p < 9) return sleep();
    if (p < 9.5) { const k = (p - 9) / 0.5; kitten(ctx, 'acostado', cx, cy + 1, h * 0.92, 0, { squash: -0.12 * Math.sin(k * Math.PI), breathe: 0 }); return; }
    const q = p - 9.5; // 0 → 10,5 s de actividad
    if (q < 10.5) {
      if (n === 0) {
        // paseíto: mira a los lados, camina un poco y vuelve
        if (q < 1.7) { kitten(ctx, 'sentado', cx, cy - 1, h * 1.04, 0, { look: q < 0.6 ? 0 : q < 1.1 ? -1 : 1, squash: q < 0.25 ? 0.12 * (1 - q / 0.25) : 0 }); return; }
        if (q < 4.1) {
          const w = q - 1.7, out = w < 1.2, k = out ? w / 1.2 : (w - 1.2) / 1.2, dx = -16 * (out ? k : 1 - k);
          kitten(ctx, 'caminando_' + (1 + Math.floor(t * 9) % 4), cx + dx, cy - 1 - Math.abs(Math.sin(t * 18)) * 0.6, h * 0.98, 0, { flip: out });
          return;
        }
        kitten(ctx, 'sentado', cx, cy - 1, h * 1.04, 0, { look: Math.sin(q * 1.3) > 0.6 ? 1 : 0 });
      } else if (n === 1) {
        // una luciérnaga pasa cerca: la sigue con la mirada y salta a atraparla
        const fx = cx - h * 0.9 + Math.sin(q * 1.9) * h * 0.55, fy = cy - h * 0.28 + Math.sin(q * 3.1) * h * 0.16;
        const caught = q > 6.2, glowA = caught ? clamp(1 - (q - 6.2) / 0.5, 0, 1) : clamp(q / 0.6, 0, 1);
        if (glowA > 0.01) {
          ctx.save(); ctx.globalAlpha *= glowA * (0.75 + 0.25 * Math.sin(q * 9));
          const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, h * 0.32);
          g.addColorStop(0, 'rgba(255,236,140,0.95)'); g.addColorStop(0.3, 'rgba(255,214,90,0.45)'); g.addColorStop(1, 'rgba(255,200,60,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(fx, fy, h * 0.32, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#FFF6C8'; ctx.beginPath(); ctx.arc(fx, fy, h * 0.05, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        if (q > 5.4 && q < 6.4) { michiHop(ctx, 'sentado', cx - 4 * Math.sin((q - 5.4) * Math.PI), cy - 1, h * 1.04, (q - 5.4) / 1); return; }
        kitten(ctx, 'sentado', cx, cy - 1, h * 1.04, 0, { look: fx < cx - 2 ? -1 : 1, flip: caught && q < 8 });
        if (caught && q < 7.4) burst(ctx, cx - h * 0.35, cy - h * 0.35, h * 0.6, (q - 6.2) / 1.2, '#FFD60A');
      } else if (n === 2) {
        // se estira (largo y bajito), bosteza y se sienta
        if (q < 2.4) { const k = Math.sin(clamp(q / 2.4, 0, 1) * Math.PI); kitten(ctx, 'acostado', cx - 2 * k, cy + 1, h * 0.92, 0, { squash: 0.2 * k, breathe: 0 }); return; }
        if (q < 4.4) { const k = Math.sin(clamp((q - 2.4) / 2, 0, 1) * Math.PI); kitten(ctx, 'sentado', cx, cy - 1, h * 1.04, 0, { squash: -0.1 * k, blink: k > 0.3 });
          if (k > 0.3) { ctx.save(); ctx.globalAlpha *= (k - 0.3) / 0.7; ctx.fillStyle = '#F2A0B6'; ctx.beginPath(); ctx.ellipse(cx - h * 0.02, cy - h * 0.12, h * 0.07, h * 0.08 * k, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
          return; }
        kitten(ctx, 'sentado', cx, cy - 1, h * 1.04, 0, { look: (q % 3) < 1 ? -1 : 0 });
      } else {
        // se lava: levanta la patita varias veces, se peina y queda contento
        const lick = q > 0.8 && q < 6 && Math.floor(q * 2.6) % 2 === 0;
        kitten(ctx, lick ? 'saludando' : 'sentado', cx, cy - 1 + (lick ? 0.4 : 0), h * 1.04, 0, { tilt: lick ? -0.06 : 0, blink: lick });
        if (q > 6 && q < 7.6) burst(ctx, cx, cy - h * 0.45, h * 0.55, (q - 6) / 1.6, '#FFD3B0');
      }
      return;
    }
    if (p < L - 2.5) { kitten(ctx, 'acostado', cx, cy + 1, h * 0.92, 0, { squash: 0.08 * Math.sin((p - 20) / 1.5 * Math.PI) }); return; }
    sleep();
  }
  // ¿Michi está despierto haciendo algo en el reposo? Dormido basta con pintarlo pocas veces por segundo.
  // Sentado y quieto solo respira (décimas de píxel), igual que dormido; el parpadeo sí es rápido.
  const IDLE_BUSY = [4.3, 8.1, 4.6, 7.8]; // segundos con movimiento de cada actividad (paseo, luciérnaga, estirón, baño)
  const idleAwake = (t) => {
    const p = t % 24;
    if (p <= 8.9 || p >= 21.6) return false;
    if (p < 9.6 || p > 19.9) return true; // se despierta y se vuelve a tumbar
    let n = Math.floor(t / 24) % 4;
    if (IDLE_CALM && n < 2) n += 2;
    return p - 9.5 < IDLE_BUSY[n] || blinking(t + 0.08, idleSeed) || blinking(t, idleSeed);
  };
  // Saltito de alegría: sube, se estira y cae aplastándose un poco
  function michiHop(ctx, pose, cx, cy, h, k) {
    k = clamp(k, 0, 1);
    const up = Math.sin(k * Math.PI), land = k > 0.85 ? Math.sin((k - 0.85) / 0.15 * Math.PI) : 0;
    kitten(ctx, up > 0.5 ? 'saludando' : pose, cx, cy - up * h * 0.32, h, 0, { squash: k < 0.12 ? 0.14 * Math.sin(k / 0.12 * Math.PI) : land * 0.12 - up * 0.06 });
  }
  // Michi en Focus: sentado muy quieto, con los ojos cerrados, flota un poquito con un aura naranja que respira.
  // En el descanso: se tumba a jugar con un ovillo verde que rueda de un lado a otro.
  function michiFocus(ctx, cx, cy, h, t, mode) {
    if (mode === 'break') {
      const ph = t * 1.3, bx = cx - h * 0.95 + Math.sin(ph) * h * 0.38, near = Math.sin(ph) > 0.75;
      const br = h * 0.16, by = cy + h * 0.33 - br;
      ctx.save(); ctx.translate(bx, by); ctx.rotate(ph * 3);
      ctx.fillStyle = '#30D158'; ctx.beginPath(); ctx.arc(0, 0, br, 0, Math.PI * 2); ctx.fill();
      stroke(ctx, 1, 'rgba(0,60,20,0.55)'); ctx.beginPath(); ctx.arc(0, 0, br * 0.6, 0.4, 2.6); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, br * 0.6, 3.5, 5.6); ctx.stroke();
      ctx.restore();
      kitten(ctx, near ? 'saludando' : 'acostado', cx, cy + (near ? -1 : 1), near ? h : h * 0.86, 0, { look: -1, flip: false, tilt: near ? -0.05 : 0 });
      return;
    }
    if (mode === 'focus') {
      const fl = Math.sin(t * 1.4) * h * 0.04, pulse = 0.5 + 0.5 * Math.sin(t * 1.6);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, h * 0.75);
      g.addColorStop(0, `rgba(255,159,10,${0.2 + 0.12 * pulse})`); g.addColorStop(1, 'rgba(255,159,10,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, h * 0.75, 0, Math.PI * 2); ctx.fill();
      kitten(ctx, 'sentado', cx, cy - 1 + fl, h, 0, { blink: true, breathe: 0.6 });
      return;
    }
    kitten(ctx, 'acostado', cx, cy + 1, h * 0.82, 0, { look: (t % 6) < 2 ? -1 : 0, flip: true });
  }
  // chispitas que salen del gatito cuando algo termina bien
  function burst(ctx, cx, cy, s, k, col) {
    if (k <= 0 || k >= 1) return;
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2 + 0.3, r = s * (0.4 + easeOut(k) * 0.8);
      ctx.save(); ctx.globalAlpha *= (1 - k);
      ctx.fillStyle = i % 2 ? col : '#FFD3B0'; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, s * 0.06 * (1 - k * 0.5), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  const bob = (t, f, a) => -Math.abs(Math.sin(t * f)) * a;

  // Lavado de color de la carátula (solo en Música).
  // recorta un texto con «…» para que quepa en w
  function fit(ctx, str, w, size, weight, family) {
    ctx.font = `${weight} ${size}px ${family || FONT}`;
    if (ctx.measureText(str).width <= w) return str;
    let lo = 0, hi = str.length;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ctx.measureText(str.slice(0, m) + '…').width <= w) lo = m; else hi = m - 1; }
    return str.slice(0, lo).trimEnd() + '…';
  }
  // Un texto que no cabe (la canción, el artista) no se corta: espera un momento, pasa despacio hacia la
  // izquierda con los bordes desvanecidos y vuelve al principio. `key`: su sitio, para que cada uno lleve su cuenta.
  const SLIDES = new Map(), SLIDE_GAP = 36, SLIDE_WAIT = 2.4, SLIDE_SPEED = 32;
  function slideOffset(since, width) {
    const go = (width + SLIDE_GAP) / SLIDE_SPEED + 0.5, at = Math.max(0, since) % (SLIDE_WAIT + go) - SLIDE_WAIT;
    if (at <= 0) return 0;
    const k = clamp(at / go, 0, 1), e = 0.12; // arranca y llega suave; en medio, siempre a la misma velocidad
    const s = k < e ? k * k / (2 * e) : k > 1 - e ? 1 - e - (1 - k) * (1 - k) / (2 * e) : k - e / 2;
    return (width + SLIDE_GAP) * s / (1 - e);
  }
  function slideText(ctx, key, str, x, y, w, size, weight, color, t, still, family) {
    const s = String(str || '');
    ctx.font = `${weight} ${size}px ${family || FONT}`;
    const width = ctx.measureText(s).width;
    if (width <= w) { SLIDES.delete(key); text(ctx, s, x, y, size, weight, color, 'left', family); return; }
    if (still) { text(ctx, fit(ctx, s, w, size, weight, family), x, y, size, weight, color, 'left', family); return; }
    let m = SLIDES.get(key);
    // otra canción, o llevaba un rato sin verse: empieza desde el principio
    if (!m || m.s !== s || t - m.seen > 0.6 || t < m.seen) SLIDES.set(key, m = { s, at: t });
    m.seen = t;
    const off = slideOffset(t - m.at, width), edge = Math.min(16, w * 0.15), l = clamp(off / 8, 0, 1) * clamp((width + SLIDE_GAP - off) / 8, 0, 1);
    const c = /^#/.test(color) ? [1, 3, 5].map((i) => parseInt(color.length < 7 ? color[(i + 1) / 2].repeat(2) : color.slice(i, i + 2), 16)) : (color.match(/[\d.]+/g) || [255, 255, 255]).map(Number);
    const ink = (a) => `rgba(${c[0]},${c[1]},${c[2]},${(c[3] == null ? 1 : c[3]) * a})`;
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, ink(1 - l)); g.addColorStop(edge / w, ink(1)); g.addColorStop(1 - edge / w, ink(1)); g.addColorStop(1, ink(0));
    ctx.save(); ctx.beginPath(); ctx.rect(x - 1, y - size, w + 1, size * 2); ctx.clip();
    text(ctx, s, x - off, y, size, weight, g, 'left', family);
    if (off > 0) text(ctx, s, x - off + width + SLIDE_GAP, y, size, weight, g, 'left', family);
    ctx.restore();
  }
  function artWash(ctx, b, strength, tint) {
    const g = ctx.createRadialGradient(b.x + b.h * 0.35, b.y + b.h * 0.25, 0, b.x + b.h * 0.35, b.y + b.h * 0.25, Math.max(b.w, b.h) * 0.85);
    const c1 = tint || [242, 121, 90];
    g.addColorStop(0, `rgba(${c1.join(',')},${0.42 * strength})`);
    g.addColorStop(0.45, `rgba(180,80,110,${0.18 * strength})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(b.x, b.y, b.w, b.h);
    const g2 = ctx.createRadialGradient(b.x + b.w, b.y + b.h, 0, b.x + b.w, b.y + b.h, b.w * 0.6);
    g2.addColorStop(0, `rgba(122,75,140,${0.3 * strength})`); g2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g2; ctx.fillRect(b.x, b.y, b.w, b.h);
  }
  function compactWash(ctx, b, tint) {
    const c = tint || [242, 121, 90];
    const g = ctx.createLinearGradient(b.x, 0, b.x + b.w * 0.55, 0);
    g.addColorStop(0, rgbs(c, 0.30)); g.addColorStop(1, rgbs(c, 0));
    ctx.fillStyle = g; ctx.fillRect(b.x, b.y, b.w, b.h);
  }

  const fmt = (sec) => { sec = Math.max(0, Math.floor(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };


  // ---------- agentes de código: nombre, color y logo de cada IA ----------
  // Logos sin modificar (Claude, OpenAI y Gemini: Simple Icons; Antigravity: Google Antigravity Press Assets),
  // dibujados en el color de cada marca. Si no se puede dibujar el logo, se usa la inicial.
  const AGENTS = { Claude: { name: 'Claude Code', c: [232, 131, 90], i: 'C' }, Gemini: { name: 'Gemini CLI', c: [91, 140, 255], i: 'G' }, ChatGPT: { name: 'Codex', c: [63, 207, 142], i: 'X' }, Antigravity: { name: 'Antigravity', c: [91, 140, 255], i: 'A' } };
  const INITIAL = { Claude: 'C', Gemini: 'G', ChatGPT: 'X', Local: 'L', Antigravity: 'A' };
  const LOGO_D = {
    Claude: "m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z",
    ChatGPT: "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z",
    Gemini: "M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81",
    Antigravity: "M144.248 149.062C151.748 154.688 162.998 150.938 152.685 140.625C121.748 110.625 128.31 28.125 89.8727 28.125C51.4352 28.125 57.9977 110.625 27.0602 140.625C15.8102 151.875 27.9977 154.688 35.4977 149.062C64.5602 129.375 62.6852 94.6875 89.8727 94.6875C117.06 94.6875 115.185 129.375 144.248 149.062Z",
  };
  const LOGO_BOX = { Antigravity: [6, 6, 168] }; // [x, y, lado] del dibujo original; los demás usan 24x24
  const LOGO_CACHE = {};
  const logoPath = (m) => {
    if (!LOGO_D[m] || typeof Path2D === 'undefined') return null;
    return LOGO_CACHE[m] || (LOGO_CACHE[m] = new Path2D(LOGO_D[m]));
  };
  function logoFill(ctx, m, x, y, s) {
    if (m === 'Claude') return '#D97757';
    if (m === 'Gemini' || m === 'Antigravity') {
      const g = ctx.createLinearGradient(x, y + s, x + s, y);
      g.addColorStop(0, '#4796E3'); g.addColorStop(0.55, '#9177C7'); g.addColorStop(1, '#CA6673');
      return g;
    }
    return '#fff';
  }
  // dibuja el logo de la IA en un cuadro de lado s con esquina en (x, y); devuelve false si no hay logo
  function aiLogo(ctx, m, x, y, s) {
    const p = logoPath(m);
    if (!p) return false;
    const box = LOGO_BOX[m] || [0, 0, 24];
    ctx.save();
    ctx.translate(x, y); ctx.scale(s / box[2], s / box[2]); ctx.translate(-box[0], -box[1]);
    ctx.fillStyle = logoFill(ctx, m, box[0], box[1], box[2]);
    ctx.fill(p);
    ctx.restore();
    return true;
  }
  const agentOf = (d) => AGENTS[(d && d.agent) || 'Claude'] || AGENTS.Claude;
  const agentKey = (ag) => Object.keys(AGENTS).find((k) => AGENTS[k] === ag) || 'Claude';
  const rgbs = (c, a) => a == null ? `rgb(${c.join(',')})` : `rgba(${c.join(',')},${a})`;
  // insignia del agente: cuadrito oscuro con el logo de la IA en su color
  function agentBadge(ctx, x, y, s, c, ini, model) {
    if (logoPath(model || 'Claude')) {
      ctx.fillStyle = 'rgba(255,255,255,0.09)'; rrect(ctx, x, y, s, s, s * 0.3); ctx.fill();
      ctx.strokeStyle = rgbs(c, 0.35); ctx.lineWidth = 1; rrect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, s * 0.3); ctx.stroke();
      aiLogo(ctx, model || 'Claude', x + s * 0.2, y + s * 0.2, s * 0.6);
      return;
    }
    ctx.fillStyle = rgbs(c); rrect(ctx, x, y, s, s, s * 0.3); ctx.fill();
    text(ctx, ini || 'C', x + s / 2, y + s / 2 + 0.5, s * 0.52, 800, '#fff', 'center');
  }
  // el logo de la IA en el lugar del punto redondo (si no hay logo, la inicial)
  /** Aviso de que algo falló: un círculo naranja con su signo. */
  // «Memoria actualizada» (IA): los botones, de derecha a izquierda, y la línea entera
  const MEM_BUTTONS = [['ia:mem:all', 'Ver todo'], ['ia:mem:undo', 'Deshacer']];
  function memoryButtons(ctx, w, mem) {
    let right = w;
    return MEM_BUTTONS.filter(([key]) => !mem.undone && (key !== 'ia:mem:undo' || mem.undo)).map(([key, label]) => {
      ctx.font = `600 12px ${FONT}`; const bw = ctx.measureText(label).width + 22; right -= bw;
      const r = { key, label, x: right, w: bw }; right -= 6; return r;
    });
  }
  function memorySpark(ctx, x, y, r, color) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x + r * 0.16, y - r * 0.16, x + r, y); ctx.quadraticCurveTo(x + r * 0.16, y + r * 0.16, x, y + r);
    ctx.quadraticCurveTo(x - r * 0.16, y + r * 0.16, x - r, y); ctx.quadraticCurveTo(x - r * 0.16, y - r * 0.16, x, y - r); ctx.fill();
  }
  function memoryLine(ctx, x, y, w, mem, k) {
    const cy = y + 13, e = smooth(clamp(k, 0, 1)), turn = (1 - e) * 1.2;
    ctx.save(); ctx.globalAlpha *= e * e; ctx.translate(0, 9 * (1 - e));
    ctx.save(); ctx.translate(x + 9, cy); ctx.rotate(turn); ctx.scale(0.5 + 0.5 * e, 0.5 + 0.5 * e);
    if (mem.undone) { stroke(ctx, 1.8, C.text2); ctx.beginPath(); ctx.moveTo(-4, 0.5); ctx.lineTo(-1, 3.5); ctx.lineTo(4.5, -3); ctx.stroke(); }
    else { memorySpark(ctx, -1.2, 0.8, 6.6, '#FF9F0A'); memorySpark(ctx, 5.4, -4.8, 2.9, '#FFC94D'); }
    ctx.restore();
    ctx.font = `650 13px ${FONT}`; const tw = ctx.measureText(mem.title).width;
    text(ctx, mem.title, x + 24, cy + 0.5, 13, 650, C.text, 'left');
    const buttons = memoryButtons(ctx, w, mem), end = buttons.length ? Math.min(...buttons.map((r) => r.x)) : w, tx = 24 + tw + 9;
    if (mem.text) text(ctx, fit(ctx, mem.text, end - 12 - tx, 13, 450), x + tx, cy + 0.5, 13, 450, C.text2, 'left');
    for (const r of buttons) { ctx.fillStyle = SURF; rrect(ctx, x + r.x, y, r.w, 26, 13); ctx.fill(); text(ctx, r.label, x + r.x + r.w / 2, cy + 0.5, 12, 600, C.text, 'center'); }
    ctx.restore();
  }
  function warnDot(ctx, x, y, r) {
    ctx.fillStyle = '#FF9F0A'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#000'; ctx.lineWidth = r * 0.24; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y - r * 0.48); ctx.lineTo(x, y + r * 0.1); ctx.stroke();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(x, y + r * 0.5, r * 0.14, 0, Math.PI * 2); ctx.fill();
  }
  function aiDot(ctx, x, y, r, model, c) {
    if (aiLogo(ctx, model, x - r * 1.05, y - r * 1.05, r * 2.1)) return;
    ctx.fillStyle = rgbs(c); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    text(ctx, INITIAL[model] || 'C', x, y + 0.5, r * 1.1, 800, '#fff', 'center');
  }
  // El gatito detrás de un portátil: asoma la cabeza, teclea con las patitas y en la pantalla corre código del color del agente
  // El portátil nos da la espalda: vemos la tapa, Michi detrás mirando su pantalla con la cara iluminada
  function kittenLaptop(ctx, cx, cy, h, t, c, mode, hopK) {
    const lw = h * 0.92, lh = h * 0.5, by = cy + h * 0.44; // tapa: ancho, alto, borde de abajo
    const typing = mode === 'trabaja', ask = mode === 'pregunta';
    const hk = hopK == null ? 1 : hopK, up = mode === 'listo' && hk < 1 ? Math.sin(clamp(hk, 0, 1) * Math.PI) : 0;
    const ky = cy - h * 0.22 - up * h * 0.14 + (typing ? bob(t, 9, h * 0.018) : 0);
    // símbolos de código que salen de detrás de la tapa mientras trabaja
    if (typing) {
      const gl = ['{ }', '</>', '( )', '=>'];
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.55 + i / 3) % 1, side = i % 2 ? 1 : -1;
        ctx.save(); ctx.globalAlpha *= Math.sin(ph * Math.PI) * 0.9;
        text(ctx, gl[(i + Math.floor(t * 0.55)) % gl.length], cx + side * lw * (0.42 + ph * 0.2), by - lh - ph * h * 0.45, h * 0.2, 700, rgbs(c), 'center', MONO);
        ctx.restore();
      }
    }
    kitten(ctx, up > 0.5 ? 'saludando' : 'sentado', cx, ky, h * 0.9, 0, { tilt: ask ? Math.sin(t * 2.2) * 0.14 : 0 });
    // la luz de la pantalla le da en la cara
    ctx.save();
    const fl = ctx.createRadialGradient(cx, by - lh, 0, cx, by - lh, h * 0.55);
    const fa = typing ? 0.34 + 0.12 * Math.sin(t * 7) : 0.28;
    fl.addColorStop(0, rgbs(mode === 'listo' ? [52, 199, 89] : c, fa)); fl.addColorStop(1, rgbs(c, 0));
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = fl; ctx.fillRect(cx - h * 0.6, by - lh - h * 0.55, h * 1.2, h * 0.6);
    ctx.restore();
    // la tapa, vista por detrás: aluminio oscuro con un brillo arriba
    const lg = ctx.createLinearGradient(0, by - lh, 0, by);
    lg.addColorStop(0, '#5B5B63'); lg.addColorStop(1, '#3A3A41');
    ctx.fillStyle = lg; rrect(ctx, cx - lw / 2, by - lh, lw, lh, h * 0.07); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; rrect(ctx, cx - lw / 2 + h * 0.05, by - lh + 0.6, lw - h * 0.1, Math.max(0.8, h * 0.025), 1); ctx.fill();
    // luz de estado en el centro de la tapa, del color del agente
    const lc = mode === 'listo' ? [52, 199, 89] : c, pul = typing ? 0.6 + 0.4 * Math.sin(t * 4) : ask ? 0.5 + 0.5 * Math.sin(t * 6) : 1;
    ctx.save(); ctx.shadowColor = rgbs(lc); ctx.shadowBlur = h * 0.25 * pul;
    ctx.fillStyle = rgbs(lc, 0.55 + 0.45 * pul); ctx.beginPath(); ctx.arc(cx, by - lh / 2, h * 0.07, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    // borde de la base
    ctx.fillStyle = '#26262B'; rrect(ctx, cx - lw * 0.56, by - h * 0.005, lw * 1.12, h * 0.05, h * 0.025); ctx.fill();
    // terminó: burbuja con check; pregunta: burbuja con «?»
    if (mode === 'listo' || ask) {
      const bx = cx + lw * 0.5, byy = by - lh, br = h * 0.17;
      const pop = mode === 'listo' ? easeOut(clamp(hk - 0.4, 0, 1) * 2) : 0.85 + 0.15 * Math.sin(t * 4);
      ctx.save(); ctx.translate(bx, byy); ctx.scale(pop, pop);
      ctx.fillStyle = mode === 'listo' ? C.green : rgbs(c); ctx.beginPath(); ctx.arc(0, 0, br, 0, Math.PI * 2); ctx.fill();
      if (mode === 'listo') { stroke(ctx, Math.max(1.2, br * 0.28), '#fff'); ctx.beginPath(); ctx.moveTo(-br * 0.45, 0); ctx.lineTo(-br * 0.1, br * 0.35); ctx.lineTo(br * 0.48, -br * 0.35); ctx.stroke(); }
      else text(ctx, '?', 0, br * 0.06, br * 1.4, 800, '#fff', 'center');
      ctx.restore();
    }
  }
  // gafitas para cuando Michi lee tu pantalla
  function glasses(ctx, cx, cy, h, col) {
    const bb = bounds('sentado'), px = h / bb.h, ox = cx - (bb.w * px) / 2, oy = cy - (bb.h * px) / 2;
    stroke(ctx, Math.max(1, px * 0.55), col || '#1c1c1f');
    [13, 18].forEach((ex) => { ctx.beginPath(); ctx.arc(ox + (ex - bb.x0) * px, oy + (8 - bb.y0) * px, px * 1.45, 0, Math.PI * 2); ctx.stroke(); });
    ctx.beginPath(); ctx.moveTo(ox + (14.45 - bb.x0) * px, oy + (7.7 - bb.y0) * px); ctx.lineTo(ox + (16.55 - bb.x0) * px, oy + (7.7 - bb.y0) * px); ctx.stroke();
  }

  // Barra de progreso: brillo que la recorre despacio y una bolita que late con la música
  function progressBar(ctx, x, y, w, frac, t) {
    frac = Number.isFinite(frac) ? clamp(frac, 0, 1) : 0; // nunca se sale de su carril (en vivo, sin duración, etc.)
    const fw = w * frac, beat = Math.pow(Math.abs(Math.sin(t * 4.4)), 2);
    ctx.fillStyle = 'rgba(255,255,255,0.2)'; rrect(ctx, x, y, w, 4, 2); ctx.fill();
    ctx.save(); rrect(ctx, x, y, fw, 4, 2); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.fillRect(x, y, fw, 4);
    const sx = x + (((t * 0.4) % 1.5) - 0.25) * fw, sg = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0);
    sg.addColorStop(0, 'rgba(255,214,176,0)'); sg.addColorStop(0.5, 'rgba(255,214,176,1)'); sg.addColorStop(1, 'rgba(255,214,176,0)');
    ctx.fillStyle = sg; ctx.fillRect(x, y, fw, 4);
    ctx.restore();
    ctx.save(); ctx.shadowColor = `rgba(247,163,92,${0.5 + 0.5 * beat})`; ctx.shadowBlur = 8 + 8 * beat;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + fw, y + 2, 4.5 + 1.2 * beat, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }

  // ---------- Actividades: descargas, comandos, reuniones, cuentas atrás, racha y clima ----------
  // Un color por actividad (el de los borradores): c el del anillo, t el del número, i el del icono sobre su círculo.
  const TRACK = 'rgba(255,255,255,0.14)';
  const ACT = {
    download: { c: [91, 140, 255], t: '#7FA6FF', i: '#8FB0FF' },
    copy: { c: [48, 209, 88], t: '#5BE08A', i: '#7DE8A0' },
    task: { c: [255, 154, 60], t: '#FFB37A', i: '#FFBE8C' },
  };
  const TEAL = [64, 200, 224], GIT = ['#0E4429', '#006D32', '#26A641', '#39D353'];
  // lo que se ve en el borrador (la app siempre pone lo suyo)
  const ACT_DEMO = { kind: 'download', state: 'running', name: 'michi-setup.exe', frac: 0.62, value: '62 %', sub: '42 de 68 MB · queda 1 min' };
  const FIN_DEMO = { ok: true, title: 'Descarga lista', sub: 'michi-setup.exe · 68 MB', buttons: [{ id: 'open', label: 'Abrir', main: true }] };
  const MEET_DEMO = { phase: 'soon', c: [52, 168, 83], title: 'Daily del equipo', sub: '4:30 – 4:45 p. m. · Google Meet', status: 'Empieza en 8 min', value: 'en 8 min', join: true };
  const COUNT_DEMO = { left: 347, frac: 347 / 600, label: 'Pasta · 10 min' };
  const NOTE_DEMO = { title: 'Temporizador de 10 min', sub: 'Te aviso a las 4:28' };
  // `heat`: el nivel de cada día (0 a 4), de domingo a sábado y hasta hoy, como los cuadritos de tu perfil
  const GIT_HEAT = Array.from({ length: 13 * 7 + 3 }, (_, i) => (i * 7 + (i >> 2) * 5) % 11 < 4 && i < 80 ? 0 : 1 + (i * 5 + (i >> 1)) % 4);
  const GIT_DEMO = { show: true, today: 3, days: 12, heat: GIT_HEAT, sub: 'Hoy: 3 commits en DinamicIsland', last: { title: 'La isla enseña la racha de commits', repo: 'DinamicIsland', added: 124, removed: 18 }, left: '2 h 45 min', leftFrac: 0.115, first: true };
  const SKY_DEMO = { temp: '17°', wear: 'paraguas', rain: 1, tone: 'lluvia', title: 'Floridablanca · Lluvia', sub: 'Máx 22° · Mín 15° · llueve hasta las 6' };
  const daysText = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;
  // «5:47» y, a partir de una hora, «1:05:47»
  const long = (sec) => { sec = Math.max(0, Math.floor(sec)); return sec < 3600 ? fmt(sec) : `${Math.floor(sec / 3600)}:${String(Math.floor(sec % 3600 / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`; };
  // El commit de hoy, en palabras. Solo dice lo que Michi sabe: mira git en este PC, no lo que esté subido a GitHub sin bajar.
  const dayLine = (d) => {
    const g = d.streak; if (!g || !g.show) return null;
    const days = g.days > 0 ? `racha de ${daysText(g.days)}` : '';
    if (g.known === false) return { state: 'nose', main: 'No pude leer tus commits en este PC', rest: '' };
    return g.today > 0 ? { state: 'si', main: 'Commit de hoy hecho', rest: days } : { state: 'no', main: 'Hoy sin commit en este PC', rest: days };
  };
  const DAY_X = 17; // de la estrella a sus palabras
  const dayLineW = (ctx, g) => DAY_X + tw(ctx, g.main, 12, 600) + (g.rest ? tw(ctx, ` · ${g.rest}`, 12, 500) : 0) + (g.state === 'nose' ? 0 : 14);
  const CLIMA_X = (ctx, w) => Math.max(78, 21 + tw(ctx, w.temp || '', 30, 300) + 18);
  // la luz de cada cielo: su color, su fuerza y si sale del lado de la temperatura o del de Michi
  const SKY_LIGHT = {
    lluvia: { c: [64, 122, 255], a: 0.42 }, tormenta: { c: [120, 92, 255], a: 0.42 }, nieve: { c: [150, 190, 255], a: 0.3 }, frio: { c: [84, 160, 255], a: 0.3 },
    calor: { c: [255, 138, 36], a: 0.42, left: true }, sol: { c: [255, 184, 60], a: 0.3, left: true }, noche: { c: [112, 92, 255], a: 0.34 }, nubes: { c: [130, 150, 185], a: 0.24 },
  };

  // Los botones de las actividades: el dibujo y los clics (michi-lienzo.js) usan estas mismas medidas.
  const PILL_W = { Abrir: 66, Ver: 66, Mostrar: 80, 'No se pudo': 92 };
  // «Unirse» se estira al contar cómo va
  const joinW = (m, w) => w + ({ 'Abriendo…': 18, 'No se pudo': 26 }[m.label] || 0);
  const simpleBtnW = (label) => Math.round(String(label).length * 7.2 + 26);
  const simpleSide = (n) => (n.buttons || []).reduce((w, label) => w + simpleBtnW(label) + 6, 0);
  const ACT_BTN = {
    actividadAbierta: (w, h, d) => ((d.act || ACT_DEMO).canStop === false ? [] : [{ id: 'cancel', x: w - 45, y: h / 2 - 15, w: 30, h: 30 }]),
    actividadLista(w, h, d) {
      let x = w - 24;
      return ((d.fin || FIN_DEMO).buttons || []).map((bt) => {
        const bw = bt.icon ? 30 : PILL_W[bt.label] || 66; x -= bw;
        const r = { ...bt, x, y: h / 2 - 15, w: bw, h: 30 }; x -= 8; return r;
      });
    },
    reunion: (w, h, d) => { const m = d.meet || MEET_DEMO, jw = joinW(m, 66); return m.phase === 'on' && m.join ? [{ id: 'join', x: w - 8 - jw, y: h / 2 - 13, w: jw, h: 26 }] : []; },
    reunionAbierta: (w, h, d) => { const m = d.meet || MEET_DEMO, jw = joinW(m, 78); return m.join ? [{ id: 'join', x: w - 14 - jw, y: h / 2 - 16, w: jw, h: 32 }] : []; },
    // una alarma es a una hora fija: no se pausa ni se le suman minutos
    cuentaAbierta: (w, h, d) => [...((d.count || COUNT_DEMO).alarm ? [] : [{ id: 'more', x: w - 136, y: h / 2 - 13, w: 44, h: 26 }, { id: 'pause', x: w - 84, y: h / 2 - 16, w: 32, h: 32 }]), { id: 'stop', x: w - 44, y: h / 2 - 16, w: 32, h: 32 }],
    pensandoAbierta: (w, h) => [{ id: 'stop', x: w - 48, y: h / 2 - 16, w: 32, h: 32 }],
    // en la tarjeta del clima, el renglón del commit abre la racha entera
    climaAbierto: (w, h, d) => { const g = dayLine(d); return g && g.state !== 'nose' ? [{ id: 'racha', x: (d.dayX || 78) - 8, y: h - 37, w: (d.dayW || 180) + 14, h: 25 }] : []; },
    respuesta(w, h, d) {
      let x = w - 18;
      return ((d.bg || BG_DEMO).buttons || []).map((bt) => { const bw = bt.id === 'retry' ? 94 : 56; x -= bw; return { ...bt, x, y: h / 2 - 15, w: bw, h: 30 }; });
    },
    // avisos vivos: «Ya tomé» y los botones que traiga cada uno
    avisoAgua: (w, h, d) => { const n = av(d, 'avisoAgua'); return n.button && n.pressAt == null ? [{ id: 'drink', x: w - 98, y: h / 2 - 16, w: 82, h: 32 }] : []; },
    bateria: (w, h, d) => { const n = av(d, 'bateria'); return n.button ? [{ id: 'aviso:0', x: w - 146, y: h / 2 - 16, w: 132, h: 32 }] : []; },
    avisoSimple(w, h, d) {
      let x = w - 14;
      return (av(d, 'avisoSimple').buttons || []).map((label, i) => ({ id: `aviso:${i}`, label, w: simpleBtnW(label) })).reverse()
        .map((r) => { x -= r.w; const q = { ...r, x, y: h / 2 - 15, h: 30 }; x -= 6; return q; }).reverse();
    },
    cuentaFin: (w, h) => [{ id: 'repeat', x: w - 170, y: h / 2 - 15, w: 74, h: 30 }, { id: 'done', x: w - 88, y: h / 2 - 15, w: 68, h: 30 }],
  };
  // El panel de Focus crece con una fila de temporizadores: el dibujo y los clics (michi-panel.js) usan estas medidas.
  const CHIPS_H = 58;
  function timerChips(w, n) {
    const x = 22, gap = 8, cw = (w - x * 2 - gap * (n - 1)) / n;
    return Array.from({ length: n }, (_, i) => ({ x: x + i * (cw + gap), y: 290, w: cw, h: 42 }));
  }
  function drawTimerChips(ctx, b, chips, k) {
    ctx.save(); ctx.globalAlpha *= clamp(k * 1.4 - 0.4, 0, 1);
    timerChips(b.w, chips.length).forEach((r, i) => {
      const q = chips[i], x = b.x + r.x, y = b.y + r.y + (1 - clamp(k, 0, 1)) * 8, my = y + r.h / 2, x2 = x + r.w - 22;
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; rrect(ctx, x, y, r.w, r.h, r.h / 2); ctx.fill();
      if (q.more) { text(ctx, q.more, x + r.w / 2, my + 0.5, 12.5, 600, C.text, 'center'); return; }
      progressRing(ctx, x + 22, my, 9, 2.6, q.frac, rgbs(TEAL, q.paused ? 0.5 : 1), 0); hourglass(ctx, x + 22, my, 0.68, C.text, 1.45);
      const room = r.w - 40 - (q.pause ? 70 : 42), name = fit(ctx, q.name, room, 12, 600);
      text(ctx, name === q.name ? name : fit(ctx, q.short || q.name, room, 12, 600), x + 40, my - 7, 12, 600, C.text, 'left');
      num(ctx, q.text, x + 40, my + 8.5, 12, 600, q.paused ? C.text2 : rgbs(TEAL), 'left');
      if (q.pause) {
        ctx.fillStyle = rgbs(TEAL, 0.2); ctx.beginPath(); ctx.arc(x2 - 29, my, 12, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = rgbs(TEAL);
        if (q.paused) { ctx.beginPath(); ctx.moveTo(x2 - 31.6, my - 4.6); ctx.lineTo(x2 - 24.2, my); ctx.lineTo(x2 - 31.6, my + 4.6); ctx.closePath(); ctx.fill(); }
        else { rrect(ctx, x2 - 32.8, my - 4.6, 2.6, 9.2, 1.2); ctx.fill(); rrect(ctx, x2 - 27.8, my - 4.6, 2.6, 9.2, 1.2); ctx.fill(); }
      }
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.arc(x2, my, 12, 0, Math.PI * 2); ctx.fill();
      stroke(ctx, 1.7, C.text); ctx.beginPath(); ctx.moveTo(x2 - 3.2, my - 3.2); ctx.lineTo(x2 + 3.2, my + 3.2); ctx.moveTo(x2 + 3.2, my - 3.2); ctx.lineTo(x2 - 3.2, my + 3.2); ctx.stroke();
    });
    ctx.restore();
  }
  const BG_WORDS = { thinking: 'Pensando…', writing: 'Escribiendo…', ready: 'Respuesta lista', error: 'No respondió' };
  const BG_DEMO = { phase: 'thinking', model: 'Gemini', prompt: '¿Por qué el cielo es azul?', text: 'Porque el aire reparte la luz azul por todas partes.', title: 'Gemini respondió', secs: 4, buttons: [{ id: 'open', label: 'Ver', main: true }] };
  const actButtons = (state, w, h, d) => (ACT_BTN[state] ? ACT_BTN[state](w, h, d || {}) : []);

  // Entrada escalonada, como la de Focus abierto: cada pieza con su retraso y un pequeño rebote.
  // Fuera de su turno (la isla ya pasó a otra cosa) todo se queda en su sitio y se desvanece entero.
  function entrance(d, state) {
    const lt = d.liveT == null || (d.liveFor && d.liveFor !== state) ? 9 : d.liveT;
    return {
      lt,
      pop: (dl, dur) => { const x = clamp((lt - dl) / (dur || 0.45), 0, 1); return x <= 0 ? 0 : 1 - Math.exp(-6 * x) * Math.cos(9 * x); },
      fade: (dl, dur) => easeOut(clamp((lt - dl) / (dur || 0.3), 0, 1)),
    };
  }
  // un botón: se aclara al pasar el puntero y se hunde al tocarlo
  function actButton(ctx, b, r, i, d, k, bg, paint) {
    if (k <= 0) return;
    const hv = clamp((d.hov || {})['c:' + i] || 0, 0, 1), pr = clamp((d.prs || {})['c:' + i] || 0, 0, 1), s = clamp(k, 0, 1.2) * (1 + 0.03 * hv - 0.07 * pr);
    ctx.save(); ctx.translate(b.x + r.x + r.w / 2, b.y + r.y + r.h / 2); ctx.scale(s, s); ctx.globalAlpha *= clamp(k * 1.4, 0, 1);
    ctx.fillStyle = bg; rrect(ctx, -r.w / 2, -r.h / 2, r.w, r.h, r.h / 2); ctx.fill();
    paint(); ctx.restore();
  }
  // pastilla con texto: blanca (la principal), gris o del color de la app
  function pillButton(ctx, b, r, i, d, k, label, bg, color, size) {
    actButton(ctx, b, r, i, d, k, bg, () => text(ctx, label, 0, 0.5, size || 13, 600, color, 'center'));
  }
  // la IA que responde: su icono, o el destello de siempre si aún no se sabe cuál es
  const BG_INK = { Claude: [232, 131, 90], Gemini: [91, 140, 255], ChatGPT: [63, 207, 142], Local: [200, 200, 210] };
  function bgMark(ctx, x, y, r, model) {
    if (BG_INK[model]) { aiDot(ctx, x, y, r, model, BG_INK[model]); return; }
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * 0.16, -r * 0.16, r, 0); ctx.quadraticCurveTo(r * 0.16, r * 0.16, 0, r); ctx.quadraticCurveTo(-r * 0.16, r * 0.16, -r, 0); ctx.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r); ctx.fill(); ctx.restore();
  }
  function edgeGlow(ctx, b, d, t, k, sc) { const e = d.edge || b; draftGlow(ctx, e, Math.min(e.r || 38, e.h / 2), t, k, sc); }
  // Michi pensando, como en la IA rápida: mira hacia arriba, ladea la cabeza y le salen tres puntos
  function thinkingCat(ctx, cx, cy, h, t, model, still) {
    kitten(ctx, 'sentado', cx, cy, h, 0, { look: 1, tilt: still ? 0 : Math.sin(t * 1.8) * 0.08 });
    const s = h / 26, c = rgbs(BG_INK[model] || BG_INK.Gemini);
    for (let i = 0; i < 3; i++) {
      const k = still ? 0.6 : Math.max(0, Math.sin(t * 4 - i * 0.8));
      ctx.save(); ctx.globalAlpha *= 0.4 + 0.6 * k; ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(cx + (13 + i * 4.2) * s, cy - (8 + i * 2.6 + k * 1.4) * s, (1.4 + i * 0.45) * s, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
  }
  // algo falló: círculo rojo con su signo de exclamación
  function failMark(ctx, x, y, r) {
    ctx.save(); ctx.translate(x, y); ctx.scale(r / 15, r / 15);
    ctx.fillStyle = '#FF453A'; ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#000'; rrect(ctx, -1.1, -8, 2.2, 10.2, 1.1); ctx.fill(); ctx.beginPath(); ctx.arc(0, 6.3, 1.45, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // anillo de avance con la pista gris; sin avance conocido, un tramo que da vueltas despacio
  function progressRing(ctx, cx, cy, r, lw, frac, color, t) {
    stroke(ctx, lw, TRACK); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    const from = frac == null ? t * 2.8 : -Math.PI / 2, span = frac == null ? Math.PI * 0.55 : Math.PI * 2 * clamp(frac, 0, 1);
    if (span < 0.02) return;
    ctx.strokeStyle = color; ctx.beginPath(); ctx.arc(cx, cy, r, from, from + span); ctx.stroke();
  }
  // resplandor del color de la actividad que entra por la izquierda
  function sideGlow(ctx, b, cx, c, a) {
    if (a <= 0.003) return;
    const cy = b.y + b.h / 2, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 160);
    g.addColorStop(0, rgbs(c, a)); g.addColorStop(1, rgbs(c, 0)); ctx.fillStyle = g; ctx.fillRect(b.x - 24, b.y - 24, b.w + 48, b.h + 48); // más allá de su caja: la isla rebota
  }
  // barrita de luz que recorre el borde de abajo mientras no se sabe cuánto falta (la isla recorta lo que sobra).
  // Sigue el contorno: esquina izquierda, tramo recto y esquina derecha, y se apaga sola antes de subir por los lados.
  function edgeLight(ctx, b, t, c, still) {
    const R = b.h / 2, x0 = b.x + R, x1 = b.x + b.w - R, y = b.y + R, arc = R * Math.PI / 2, len = x1 - x0 + arc * 2, half = 42;
    const ph = still ? 0.45 : (t / 2.8) % 1, at = lerp(-half * 0.5, len + half * 0.5, 0.65 * ph + 0.35 * smooth(ph));
    const f = (s) => smooth(1 - Math.abs(s - at) / half) * clamp(Math.min(s, len - s) / (arc * 0.8), 0, 1);
    const part = (g, n, from, to, end, draw) => {
      if (Math.max(from, to) < at - half || Math.min(from, to) > at + half) return;
      for (let i = 0; i <= n; i++) g.addColorStop(end * i / n, rgbs(c, f(lerp(from, to, i / n))));
      ctx.strokeStyle = g; ctx.beginPath(); draw(); ctx.stroke();
    };
    ctx.save(); ctx.lineWidth = 5; ctx.lineCap = 'butt';
    part(ctx.createConicGradient(Math.PI / 2, x0, y), 8, arc, 0, 0.25, () => ctx.arc(x0, y, R, Math.PI / 2, Math.PI));
    part(ctx.createLinearGradient(x0, 0, x1, 0), 16, arc, len - arc, 1, () => { ctx.moveTo(x0, b.y + b.h); ctx.lineTo(x1, b.y + b.h); });
    part(ctx.createConicGradient(0, x1, y), 8, len, len - arc, 0.25, () => ctx.arc(x1, y, R, 0, Math.PI / 2));
    ctx.restore();
  }
  // iconos de cada actividad (s = 1: el que va dentro del anillo pequeño)
  const ACT_ICON = {
    download(ctx, x, y, s, col, lw) {
      stroke(ctx, lw || 1.5, col); ctx.beginPath();
      ctx.moveTo(x, y - 3.5 * s); ctx.lineTo(x, y + 1.9 * s);
      ctx.moveTo(x - 2.3 * s, y - 0.4 * s); ctx.lineTo(x, y + 1.95 * s); ctx.lineTo(x + 2.3 * s, y - 0.4 * s);
      ctx.moveTo(x - 2.85 * s, y + 3.4 * s); ctx.lineTo(x + 2.85 * s, y + 3.4 * s); ctx.stroke();
    },
    copy(ctx, x, y, s, col) {
      ctx.fillStyle = col; rrect(ctx, x - 4.05 * s, y - 2 * s, 8.1 * s, 5.9 * s, 1.1 * s); ctx.fill();
      rrect(ctx, x - 4.05 * s, y - 3.1 * s, 3.9 * s, 3 * s, 1 * s); ctx.fill();
    },
    task(ctx, x, y, s, col, lw) {
      stroke(ctx, lw || 1.5, col); ctx.beginPath();
      ctx.moveTo(x - 3.2 * s, y - 2.4 * s); ctx.lineTo(x - 0.7 * s, y); ctx.lineTo(x - 3.2 * s, y + 2.4 * s);
      ctx.moveTo(x + 0.7 * s, y + 2.5 * s); ctx.lineTo(x + 3.4 * s, y + 2.5 * s); ctx.stroke();
    },
  };
  // la ventanita de terminal del borrador: solo el contorno y su «>_»
  function terminalOutline(ctx, x, y, col) {
    stroke(ctx, 1.6, col); rrect(ctx, x - 7.5, y - 6, 15, 12, 3); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - 4.2, y - 2.1); ctx.lineTo(x - 1.2, y + 0.7); ctx.lineTo(x - 4.2, y + 3.5);
    ctx.moveTo(x + 0.6, y + 3); ctx.lineTo(x + 4.1, y + 3); ctx.stroke();
  }
  // cámara de las reuniones (s = 1: 11 px de ancho)
  function camGlyph(ctx, x, y, s, col) {
    ctx.fillStyle = col; rrect(ctx, x - 5.55 * s, y - 3.3 * s, 7.55 * s, 6.6 * s, 1.45 * s); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x + 2.45 * s, y - s); ctx.lineTo(x + 5.5 * s, y - 2.85 * s); ctx.lineTo(x + 5.5 * s, y + 2.85 * s); ctx.lineTo(x + 2.45 * s, y + s); ctx.closePath(); ctx.fill();
  }
  // un evento sin videollamada: una hojita de calendario
  function calGlyph(ctx, x, y, s, col) {
    ctx.fillStyle = col; rrect(ctx, x - 4.6 * s, y - 3.6 * s, 9.2 * s, 8.2 * s, 1.9 * s); ctx.fill();
    rrect(ctx, x - 2.95 * s, y - 5 * s, 1.3 * s, 2.6 * s, 0.6 * s); ctx.fill(); rrect(ctx, x + 1.65 * s, y - 5 * s, 1.3 * s, 2.6 * s, 0.6 * s); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.62)'; ctx.fillRect(x - 3.2 * s, y - 1.3 * s, 6.4 * s, 0.95 * s);
    ctx.beginPath(); ctx.arc(x + 1.7 * s, y + 2.1 * s, 0.95 * s, 0, Math.PI * 2); ctx.fill();
  }
  const meetGlyph = (ctx, x, y, s, m) => (m.icon === 'cal' ? calGlyph : camGlyph)(ctx, x, y, s, rgbs(m.c));
  // reloj de arena (s = 1: 10×14), con su montoncito abajo
  function hourglass(ctx, x, y, s, col, lw) {
    stroke(ctx, lw, col); ctx.beginPath();
    for (const v of [-1, 1]) {
      ctx.moveTo(x - 4.2 * s, y + v * 6 * s); ctx.lineTo(x + 4.2 * s, y + v * 6 * s);
      ctx.moveTo(x - 3.25 * s, y + v * 5.8 * s); ctx.bezierCurveTo(x - 3.2 * s, y + v * 2.6 * s, x - 1.7 * s, y + v * 0.6 * s, x, y + v * 0.6 * s);
      ctx.bezierCurveTo(x + 1.7 * s, y + v * 0.6 * s, x + 3.2 * s, y + v * 2.6 * s, x + 3.25 * s, y + v * 5.8 * s);
    }
    ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x, y + 2.9 * s); ctx.lineTo(x + 2.6 * s, y + 5.7 * s); ctx.lineTo(x - 2.6 * s, y + 5.7 * s); ctx.closePath(); ctx.fill();
  }
  // cuadrito de la racha: 0 = gris (día sin commit), 1 a 4 los cuatro verdes
  function gitSquare(ctx, x, y, s, r, level, gray) { ctx.fillStyle = level > 0 ? GIT[level - 1] : `rgba(255,255,255,${gray})`; rrect(ctx, x, y, s, s, r); ctx.fill(); }

  // La luz de una tarjeta, desde su icono. Se apaga antes de llegar al borde.
  function ambient(ctx, b, x, y, r, c, a) {
    if (a <= 0.004) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, k] of [[0, 1], [0.25, 0.66], [0.5, 0.31], [0.75, 0.09], [1, 0]]) g.addColorStop(at, rgbs(c, a * k));
    // un poco más allá de su caja: al rebotar la isla se pasa de su tamaño (lo de fuera lo recorta su contorno)
    const m = 24, x0 = Math.max(b.x - m, x - r), x1 = Math.min(b.x + b.w + m, x + r);
    ctx.fillStyle = g; ctx.fillRect(x0, b.y - m, x1 - x0, b.h + 2 * m);
  }
  // Un texto que aparece de izquierda a derecha, con el borde suave
  function wipeText(ctx, str, x, y, size, weight, rgb, alpha, k) {
    if (k <= 0) return;
    if (k >= 1) { text(ctx, str, x, y, size, weight, rgbs(rgb, alpha), 'left'); return; }
    const w = tw(ctx, str, size, weight), soft = 70, edge = x + (w + soft) * k, g = ctx.createLinearGradient(edge - soft, 0, edge, 0);
    g.addColorStop(0, rgbs(rgb, alpha)); g.addColorStop(0.5, rgbs(rgb, alpha * 0.45)); g.addColorStop(1, rgbs(rgb, 0));
    text(ctx, str, x, y + (1 - easeOut(k)) * 3, size, weight, g, 'left');
  }
  // La cuadrícula de las semanas, como la de tu perfil: una ola la enciende y lo más viejo queda más apagado
  const HEAT_S = 9, HEAT_G = 2.6;
  const heatWidth = (g) => Math.ceil((g.heat || []).length / 7) * (HEAT_S + HEAT_G) - HEAT_G;
  function heatGrid(ctx, x, y, g, lt, t, still) {
    const heat = g.heat || [], step = HEAT_S + HEAT_G, cols = Math.ceil(heat.length / 7);
    heat.forEach((lv, i) => {
      const c = Math.floor(i / 7), r = i % 7, today = i === heat.length - 1, e = (lt - 0.12 - c * 0.032 - r * 0.018) / 0.42, k = easeOut(clamp(e, 0, 1)), cx = x + c * step + HEAT_S / 2, cy = y + r * step + HEAT_S / 2;
      if (k <= 0) return;
      const old = 0.42 + 0.58 * smooth((c + 1) / (cols * 0.6)), flash = lv && e < 1.6 ? Math.sin(clamp(e / 1.6, 0, 1) * Math.PI) : 0, q = HEAT_S * (0.4 + 0.6 * k) * (1 + 0.1 * flash);
      ctx.save(); ctx.globalAlpha *= k * Math.max(old, flash * 0.95);
      if (today && lv) { // hoy: con su luz
        const glow = 0.5 + (still ? 0.25 : 0.25 * (1 + Math.sin(t * 2.2))), G = ctx.createRadialGradient(cx, cy, 3, cx, cy, 11); G.addColorStop(0, `rgba(57,211,83,${0.6 * glow})`); G.addColorStop(1, 'rgba(57,211,83,0)'); ctx.fillStyle = G; ctx.fillRect(cx - 11, cy - 11, 22, 22);
      }
      if (today && !lv) { stroke(ctx, 1.2, 'rgba(255,255,255,0.5)'); rrect(ctx, cx - q / 2 + 0.6, cy - q / 2 + 0.6, q - 1.2, q - 1.2, 2.2); ctx.stroke(); } else gitSquare(ctx, cx - q / 2, cy - q / 2, q, 2.6, lv, 0.085);
      if (flash > 0.02) { ctx.fillStyle = `rgba(98,246,128,${0.62 * flash})`; rrect(ctx, cx - q / 2, cy - q / 2, q, q, 2.6); ctx.fill(); }
      ctx.restore();
    });
  }
  // La onda de un commit: los cuadritos de toda la isla se encienden al pasar y se apagan detrás
  function commitWave(ctx, b, x, y, lt, words) {
    const k = lt / 1.25; if (k <= 0 || k >= 1) return;
    const step = 9, s0 = 6.4, R = (1 - Math.pow(1 - k, 2.1)) * (b.w + 40), life = Math.pow(1 - k, 0.75), cols = Math.floor((b.w - 6) / step), rows = Math.floor((b.h - 4) / step), ox = b.x + (b.w - (cols - 1) * step) / 2, oy = b.y + (b.h - (rows - 1) * step) / 2;
    ctx.save();
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const cx = ox + i * step, cy = oy + j * step, D = Math.hypot(cx - x, (cy - y) * 1.15), q = D - R;
      // el frente es nítido y la cola, larga
      const v = (q > 0 ? Math.exp(-q * q / 170) : Math.exp(-q * q / 2600)) * life * (0.55 + 0.45 * Math.abs(Math.sin(i * 12.9898 + j * 78.233)));
      if (v < 0.03) continue;
      const s = s0 * (0.55 + 0.45 * Math.min(1, v * 1.5)), behind = words.some((w) => cx > w[0] - 5 && cx < w[1] + 5 && Math.abs(cy - w[2]) < w[3]);
      ctx.globalAlpha = Math.min(1, v * (behind ? 0.4 : 0.95)); ctx.fillStyle = v > 0.62 ? '#7CF09A' : v > 0.4 ? GIT[3] : v > 0.2 ? GIT[2] : GIT[1];
      rrect(ctx, cx - s / 2, cy - s / 2, s, s, 1.9); ctx.fill();
    }
    ctx.restore();
  }
  // El logo de GitHub, tal cual es el suyo (Octicons): blanco y sin adornos
  let githubPath = null;
  function githubMark(ctx, cx, cy, h) {
    githubPath = githubPath || new Path2D('M10.226 17.284c-2.965-.36-5.054-2.493-5.054-5.256 0-1.123.404-2.336 1.078-3.144-.292-.741-.247-2.314.09-2.965.898-.112 2.111.36 2.83 1.01.853-.269 1.752-.404 2.853-.404 1.1 0 1.999.135 2.807.382.696-.629 1.932-1.1 2.83-.988.315.606.36 2.179.067 2.942.72.854 1.101 2 1.101 3.167 0 2.763-2.089 4.852-5.098 5.234.763.494 1.28 1.572 1.28 2.807v2.336c0 .674.561 1.056 1.235.786 4.066-1.55 7.255-5.615 7.255-10.646C23.5 6.188 18.334 1 11.978 1 5.62 1 .5 6.188.5 12.545c0 4.986 3.167 9.12 7.435 10.669.606.225 1.19-.18 1.19-.786V20.63a2.9 2.9 0 0 1-1.078.224c-1.483 0-2.359-.808-2.987-2.313-.247-.607-.517-.966-1.034-1.033-.27-.023-.359-.135-.359-.27 0-.27.45-.471.898-.471.652 0 1.213.404 1.797 1.235.45.651.921.943 1.483.943.561 0 .92-.202 1.437-.719.382-.381.674-.718.944-.943');
    ctx.save(); ctx.translate(cx, cy); ctx.scale(h / 23, h / 23); ctx.translate(-12, -12.2); ctx.fillStyle = '#fff'; ctx.fill(githubPath); ctx.restore();
  }
  // La llama de la racha: por fuera de rojo a naranja, por dentro amarilla, y se mueve despacio. `lit` 0: apagada, en gris.
  let flamePaths = null;
  function flame(ctx, cx, cy, h, t, lit) {
    flamePaths = flamePaths || [new Path2D('M12.9 2.2C13.4 5.5 16.1 7.2 17.7 9.9c1 1.7 1.5 3.4 1.5 5.1 0 3.9-3.1 6.8-7.2 6.8s-7.2-2.8-7.2-6.6c0-2.6 1.3-4.6 2.9-6.1.2 1.5.8 2.5 1.8 3.1-.3-3.8.8-7.6 3.4-10Z'), new Path2D('M12.1 11.4c2.1 1.5 3.7 3.2 3.7 5.4 0 2.3-1.6 3.9-3.8 3.9s-3.8-1.6-3.8-3.7c0-1.6.8-2.8 1.8-3.8.3.8.7 1.3 1.3 1.6.1-1.2.3-2.3.8-3.4Z')];
    const s = h / 19.6, sway = (f, p) => 0.05 * Math.sin(t * f + p) + 0.025 * Math.sin(t * f * 1.9 + p * 2), lick = (f, p) => 1 + 0.028 * Math.sin(t * f + p);
    const paint = (path, sk, sy, fill) => { ctx.save(); ctx.translate(cx, cy + h / 2); ctx.transform(1, 0, -sk, sy, 0, 0); ctx.scale(s, s); ctx.translate(-12, -21.8); ctx.fillStyle = fill; ctx.fill(path); ctx.restore(); };
    if (!lit) { paint(flamePaths[0], 0, 1, 'rgba(255,255,255,0.24)'); return; }
    const o = ctx.createLinearGradient(0, 2, 0, 22); o.addColorStop(0, '#FF453A'); o.addColorStop(0.42, '#FF7A1A'); o.addColorStop(1, '#FFB21E');
    const i = ctx.createLinearGradient(0, 11, 0, 21); i.addColorStop(0, '#FFC53A'); i.addColorStop(1, '#FFF1B0');
    paint(flamePaths[0], sway(3.1, 0), lick(5.3, 0), o); paint(flamePaths[1], sway(3.7, 1.4), lick(6.1, 1), i);
  }
  // Un número que cambia cifra a cifra: solo se mueven las que son distintas
  function rollNumber(ctx, from, to, x, y, size, k, align) {
    const b = String(to), a = String(from).padStart(b.length, ' '), w = tw(ctx, b, size, 600); let at = align === 'center' ? x - w / 2 : x;
    for (let i = 0; i < b.length; i++) {
      const cw = tw(ctx, b[i], size, 600), cx = at + cw / 2, move = size * 0.62;
      if (k >= 1 || a[i] === b[i]) text(ctx, b[i], cx, y, size, 600, C.text, 'center');
      else {
        const q = clamp(k, 0, 1), e = 1 - Math.pow(1 - q, 3);
        ctx.save(); ctx.globalAlpha *= 1 - smooth(q * 1.7); text(ctx, a[i], cx, y - move * e, size * (1 - 0.2 * e), 600, C.text, 'center'); ctx.restore();
        ctx.save(); ctx.globalAlpha *= smooth(q * 1.7 - 0.35); text(ctx, b[i], cx, y + move * (1 - e), size * (0.8 + 0.2 * e), 600, C.text, 'center'); ctx.restore();
      }
      at += cw;
    }
    return w;
  }
  // Una cifra con su palabra debajo, centrada en el arco de la derecha
  function countBlock(ctx, cx, cy, n, word, k, from) {
    rollNumber(ctx, from == null ? n : from, n, cx, cy - 7, n > 999 ? 17 : n > 99 ? 20 : 25, k, 'center');
    text(ctx, word, cx, cy + 13, 11, 500, C.text2, 'center');
  }
  const dayWord = (n) => (n === 1 ? 'día' : 'días');
  const diffParts = (m) => [m.added && ['+' + m.added, '#30D158'], m.removed && ['−' + m.removed, '#FF6961']].filter(Boolean);
  const diffWidth = (ctx, m) => diffParts(m).reduce((w, [p]) => w + 7 + tw(ctx, p, 12.5, 500), 0);
  const nightText = (g) => ({ title: 'Aún no hay commit hoy', sub: g.days > 0 ? `Tu racha acaba en ${g.left}` : `Quedan ${g.left} para empezar una racha` });

  // paraguas de cinco gajos con su borde de ondas; (x, y) es el centro de la base
  function umbrella(ctx, x, y, r, tilt) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
    stroke(ctx, r * 0.11, '#C9CEDC'); ctx.beginPath(); ctx.moveTo(0, -r * 0.2); ctx.lineTo(0, r * 1.2); ctx.stroke();
    ctx.fillStyle = '#3D5FB8'; for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(-r + (i + 0.5) * r * 0.4, 0, r * 0.2, 0, Math.PI); ctx.fill(); }
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? '#8FB0FF' : '#5B8CFF';
      ctx.beginPath(); ctx.moveTo(0, 0.2); ctx.arc(0, 0.2, r, Math.PI + i * Math.PI / 5, Math.PI + (i + 1) * Math.PI / 5); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  // lugar y momento de cada gota o copo: siempre el mismo reparto parejo, sin azar
  const fallX = (i) => (0.5 + i * 0.7548777) % 1, fallT = (i) => (0.5 + i * 0.5698403) % 1;
  // El viento: ráfagas lentas que inclinan la lluvia, mecen el paraguas y la bufanda (−1…1)
  const gust = (t) => Math.sin(t * 0.37) * 0.6 + Math.sin(t * 0.91 + 1.3) * 0.4;
  // Gotas solo alrededor de Michi (zone: de x0 a x1), en dos capas: las de atrás más finas, tenues y lentas.
  // No pasan por debajo del paraguas (dm: su base, radio e inclinación): chocan contra la tela y salpican,
  // y las que llegan abajo dejan un circulito en el suelo. A la izquierda se desvanecen antes de los grados.
  function rainDrops(ctx, zone, cy, H, t, a, speed, dm, wind) {
    if (a <= 0.01) return;
    const top = cy - H / 2, floor = cy + H * 0.36, span = floor - top + 8, slant = -0.26 - 0.1 * wind, zw = zone.x1 - zone.x0;
    const edge = (x) => smooth((x - zone.x0) / 9) * (1 - smooth((x - zone.x1 + 4) / 6));
    const surf = (x) => { const u = (x - dm.x) / dm.r; return Math.abs(u) < 1 ? dm.y - dm.r * Math.sqrt(1 - u * u) + Math.tan(dm.tilt) * (x - dm.x) : null; };
    ctx.save(); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.rect(zone.x0, top - 2, zw, H + 4); ctx.clip();
    const layers = [[8, 0.72, 4.2, 0.85, 0.3], [9, 1, 6.6, 1.2, 0.62]]; // cuántas, velocidad, largo, grosor, opacidad
    let n0 = 0;
    for (const [n, sp, len, lw, op] of layers) {
      for (let i = n0; i < n0 + n; i++) {
        const k = (t * speed * sp + fallT(i)) % 1, yy = top - 8 + k * span, bx = zone.x0 + fallX(i) * (zw + 14), xx = bx + slant * (yy - top);
        // dónde se para: la tela del paraguas o el suelo (solo las de delante salpican)
        const sx = bx + slant * (dm.y - dm.r * 0.6 - top), hit = sp === 1 && dm ? surf(sx) : null, stop = hit != null ? hit : floor;
        const ea = edge(xx) * a;
        if (yy < stop && ea > 0.01) {
          const y0 = Math.max(top - 8, yy - len), x0 = bx + slant * (y0 - top);
          if (!(hit == null && dm && surf(xx) != null && yy > dm.y - dm.r)) { stroke(ctx, lw, `rgba(160,190,255,${op * ea})`); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(xx, Math.min(yy, stop)); ctx.stroke(); }
        } else if (sp === 1) {
          // salpicadura: dos gotitas que saltan, o un circulito en el suelo
          const after = (yy - stop) / span, q = after / 0.07;
          if (q >= 0 && q < 1) {
            const px = bx + slant * (stop - top), sa = (1 - q) * 0.7 * edge(px) * a;
            if (hit != null) { ctx.fillStyle = `rgba(190,210,255,${sa})`; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(px + s * (1 + 3 * q), stop - 2.6 * Math.sin(q * Math.PI) - 0.5, 0.65, 0, Math.PI * 2); ctx.fill(); } }
            else { stroke(ctx, 0.8, `rgba(160,190,255,${sa * 0.8})`); ctx.beginPath(); ctx.ellipse(px, stop + 1, 0.8 + 3.2 * q, 0.5 + 0.8 * q, 0, 0, Math.PI * 2); ctx.stroke(); }
          }
        }
      }
      n0 += n;
    }
    ctx.restore();
  }
  // gotas que se forman en las puntas del paraguas y caen
  function umbrellaDrips(ctx, dm, floor, t, a) {
    if (a <= 0.01) return;
    ctx.save();
    [[-1, 0], [1, 0.55]].forEach(([s, off]) => {
      const ph = (t / 1.8 + off) % 1, tx = dm.x + s * dm.r * Math.cos(dm.tilt), ty = dm.y + s * dm.r * Math.sin(dm.tilt) + 0.6;
      ctx.fillStyle = `rgba(170,198,255,${0.75 * a})`;
      if (ph < 0.75) { const r = 0.4 + 0.75 * (ph / 0.75); ctx.beginPath(); ctx.arc(tx, ty + r * 0.6, r, 0, Math.PI * 2); ctx.fill(); }
      else { const q = (ph - 0.75) / 0.25, y = ty + (floor - ty) * q * q; ctx.globalAlpha *= 1 - smooth((q - 0.8) / 0.2); ctx.beginPath(); ctx.ellipse(tx, y, 0.85, 1.4, 0, 0, Math.PI * 2); ctx.fill(); }
    });
    ctx.restore();
  }
  // Nieve en tres capas (cerca: copos más grandes y rápidos), meciéndose con el viento
  function snowFlakes(ctx, zone, cy, H, t, a, wind) {
    if (a <= 0.01) return;
    const top = cy - H / 2, zw = zone.x1 - zone.x0, edge = (x) => smooth((x - zone.x0) / 9) * (1 - smooth((x - zone.x1 + 4) / 6));
    ctx.save(); ctx.beginPath(); ctx.rect(zone.x0, top - 2, zw, H + 4); ctx.clip();
    const layers = [[5, 0.1, 0.75, 0.42], [5, 0.14, 1.05, 0.7], [4, 0.19, 1.45, 0.92]];
    let n0 = 0;
    for (const [n, sp, r, op] of layers) {
      for (let i = n0; i < n0 + n; i++) {
        const k = (t * sp + fallT(i)) % 1, yy = top - 3 + k * (H + 6), xx = zone.x0 + fallX(i) * zw + Math.sin(t * 0.9 + i * 1.7) * 2.4 + wind * 3 * k;
        const ea = edge(xx) * a; if (ea < 0.01) continue;
        ctx.fillStyle = `rgba(255,255,255,${op * ea})`; ctx.beginPath(); ctx.arc(xx, yy, r, 0, Math.PI * 2); ctx.fill();
      }
      n0 += n;
    }
    ctx.restore();
  }
  // la pose «sentado» en cuadritos, para vestirla a la medida: (columna, fila) → punto
  function seatGrid(cx, cy, h) { const bb = bounds('sentado'), px = h / bb.h, ox = cx - (bb.w * px) / 2, oy = cy - (bb.h * px) / 2; return { px, at: (c, f) => [ox + (c - bb.x0) * px, oy + (f - bb.y0) * px] }; }
  function scarf(ctx, cx, cy, h, t, wind) {
    const g = seatGrid(cx, cy, h), px = g.px, [x, y] = g.at(9.6, 10.5), sway = Math.sin(t * 1.5) * 0.06 + (wind || 0) * 0.14;
    ctx.save(); ctx.translate(x + 7.6 * px, y + 1.2 * px); ctx.rotate(sway);
    ctx.fillStyle = '#E2483D'; rrect(ctx, 0, 0, 2.3 * px, 4.3 * px, 0.5 * px); ctx.fill();
    ctx.fillStyle = '#B9362E'; ctx.fillRect(0, 2.9 * px, 2.3 * px, 0.7 * px); ctx.restore();
    ctx.fillStyle = '#E2483D'; rrect(ctx, x, y, 10.4 * px, 2 * px, 0.8 * px); ctx.fill();
    ctx.fillStyle = '#B9362E'; for (let i = 0; i < 5; i++) ctx.fillRect(x + (1 + i * 2) * px, y, 0.7 * px, 2 * px);
  }
  function sunglasses(ctx, cx, cy, h, shine) {
    const g = seatGrid(cx, cy, h), px = g.px, r = px * 1.75;
    const eyes = [g.at(13, 8), g.at(18, 8)];
    ctx.fillStyle = '#14141A'; for (const [x, y] of eyes) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    stroke(ctx, Math.max(0.9, px * 0.6), '#14141A'); ctx.beginPath(); ctx.moveTo(eyes[0][0] + r * 0.8, eyes[0][1] - px * 0.4); ctx.lineTo(eyes[1][0] - r * 0.8, eyes[1][1] - px * 0.4);
    ctx.moveTo(eyes[0][0] - r * 0.8, eyes[0][1] - px * 0.5); ctx.lineTo(eyes[0][0] - r * 1.7, eyes[0][1] - px * 1); ctx.stroke();
    // el reflejo de los cristales; de vez en cuando pasa un brillo
    ctx.save(); ctx.beginPath(); for (const [x, y] of eyes) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); } ctx.clip();
    stroke(ctx, px * 0.55, 'rgba(255,255,255,0.5)'); ctx.beginPath(); for (const [x, y] of eyes) { ctx.moveTo(x - r * 0.62, y + r * 0.1); ctx.lineTo(x + r * 0.1, y - r * 0.62); } ctx.stroke();
    if (shine > 0 && shine < 1) { const sx = lerp(eyes[0][0] - r * 2, eyes[1][0] + r * 2, shine); stroke(ctx, px * 1.1, 'rgba(255,255,255,0.75)'); ctx.beginPath(); ctx.moveTo(sx - r * 0.6, eyes[0][1] + r); ctx.lineTo(sx + r * 0.6, eyes[0][1] - r); ctx.stroke(); }
    ctx.restore();
  }
  // Michi según el clima. En modo eficiencia (rest = 1) la lluvia y la nieve caen un rato y escampan: así el dibujo
  // puede ir despacio el resto del tiempo, igual que cuando duerme.
  const SKY_LOOP = 24, SKY_BUSY = [2, 10.4];
  const skyFalls = (sky) => !!(sky && (sky.rain || sky.snow));
  const skyAwake = (t, sky) => { const p = t % SKY_LOOP; return (p > SKY_BUSY[0] - 0.1 && p < (skyFalls(sky) ? SKY_BUSY[1] : 5)) || blinking(t + 0.08, idleSeed) || blinking(t, idleSeed); };
  // nieve que se le va juntando en la cabeza; al tiritar se la sacude (u: segundos desde la sacudida anterior)
  function snowCap(ctx, cx, cy, h, u, still) {
    const g = seatGrid(cx, cy, h), px = g.px, c = still ? 0.6 : clamp((u - 1) / 16, 0, 1);
    if (c > 0.02) {
      const [x, y] = g.at(15, 2.2), w = (4 + 6 * c) * px, hh = (0.5 + 0.9 * c) * px;
      ctx.fillStyle = 'rgba(250,252,255,0.95)'; rrect(ctx, x - w / 2, y - hh, w, hh + px * 0.4, hh); ctx.fill();
      for (const col of [11.5, 18.5]) { const [ex, ey] = g.at(col, 0.4); ctx.beginPath(); ctx.arc(ex, ey, px * (0.3 + 0.45 * c), 0, Math.PI * 2); ctx.fill(); }
    }
  }
  function capBurst(ctx, cx, cy, h, q) {
    if (q <= 0 || q >= 1) return;
    const g = seatGrid(cx, cy, h), [x, y] = g.at(15, 1.6);
    ctx.save(); ctx.fillStyle = `rgba(255,255,255,${0.9 * (1 - q)})`;
    for (let i = 0; i < 6; i++) { const a = -Math.PI * (0.15 + 0.7 * (i / 5)), d = h * 0.42 * q; ctx.beginPath(); ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d + h * 0.6 * q * q, 0.75, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  // vaho que sale y sube despacio
  function breath(ctx, cx, cy, h, vk) {
    if (vk <= 0 || vk >= 1) return;
    ctx.save(); ctx.globalAlpha *= 0.42 * Math.sin(vk * Math.PI); ctx.fillStyle = '#DCE6F5';
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(cx - h * (0.14 + vk * 0.14 + i * 0.05), cy - h * (0.04 + vk * 0.3 + i * 0.07), h * (0.035 + 0.03 * vk + i * 0.008), 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  // un soplo de aire frío que cruza de derecha a izquierda
  function coldGust(ctx, zone, cy, h, q, a) {
    if (q <= 0 || q >= 1 || a <= 0.01) return;
    ctx.save(); ctx.lineCap = 'round';
    [[-0.28, 0], [0.12, 0.12]].forEach(([dy, d]) => {
      const len = h * 0.5, k = clamp((q - d) / 0.85, 0, 1), x = zone.x1 - 6 - (zone.x1 - 6 - zone.x0 - len) * k;
      stroke(ctx, 0.9, `rgba(210,225,255,${0.45 * a * Math.sin(k * Math.PI)})`);
      ctx.beginPath(); ctx.moveTo(x, cy + dy * h); ctx.quadraticCurveTo(x + len * 0.5, cy + dy * h - 1.4, x + len, cy + dy * h); ctx.stroke();
    });
    ctx.restore();
  }
  // calor: una luz cálida muy suave que respira detrás de Michi y dos ondas de aire que suben sobre su cabeza
  function heatHaze(ctx, cx, cy, h, t, a) {
    if (a <= 0.01) return;
    const r = h * 0.85, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(255,186,92,${(0.11 + 0.035 * Math.sin(t * 1.2)) * a})`); g.addColorStop(1, 'rgba(255,186,92,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.lineCap = 'round';
    [[-0.2, 0], [0.24, 0.5]].forEach(([dx, off]) => {
      const ph = (t * 0.55 + off) % 1, x = cx + dx * h, y = cy - h * 0.5 - ph * h * 0.32;
      stroke(ctx, 0.8, `rgba(255,214,150,${0.5 * a * Math.sin(ph * Math.PI)})`);
      ctx.beginPath(); for (let s = 0; s <= 5; s++) { const yy = y - s * 0.9, xx = x + Math.sin(t * 6 + s * 1.1 + off * 6) * 0.7; s ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); } ctx.stroke();
    });
    ctx.restore();
  }
  // relámpago: un rayo pequeño y finito al fondo, a la derecha de Michi
  function skyBolt(ctx, x, top, h, k) {
    if (k <= 0.02) return;
    ctx.save(); ctx.lineJoin = 'round'; stroke(ctx, 1.1, `rgba(235,240,255,${0.85 * k})`);
    ctx.beginPath(); ctx.moveTo(x, top + 2); ctx.lineTo(x - 2.4, top + h * 0.32); ctx.lineTo(x + 0.6, top + h * 0.34); ctx.lineTo(x - 2.2, top + h * 0.62); ctx.stroke();
    ctx.restore();
  }
  // zone: dónde puede caer la lluvia o la nieve (en la isla cerrada, solo desde los grados hasta el borde)
  let WEAR_K = 1; // lo que lleva puesto aparece cuando ya llegó a su sitio
  function michiSky(ctx, cx, cy, h, t, sky, H, rest, still, zone) {
    if (CAT_MUTE) { kitten(ctx, 'sentado', cx, cy + (sky.wear === 'paraguas' ? h * 0.1 : 0), sky.wear === 'paraguas' ? h * 0.82 : h, 0); return; }
    idleSeed = catSeed(cx);
    if (still) t = 4.4;
    zone = zone || { x0: cx - h * 1.25 - 12, x1: cx + h * 1.25 + 12 };
    const end = skyFalls(sky) ? SKY_BUSY[1] : 5, p = t % SKY_LOOP, burstK = smooth((p - SKY_BUSY[0]) / 0.9) * (1 - smooth((p - end + 1.1) / 1)), falls = (still ? 1 : 1 - clamp(rest || 0, 0, 1) * (1 - burstK)) * WEAR_K;
    const wind = still ? 0 : gust(t) * falls, look = still ? 0 : p > 5.2 && p < 6.4 ? -1 : p > 7 && p < 8 ? 1 : 0;
    if (sky.wear === 'paraguas') {
      // bajo el paraguas Michi se encoge un poco para que quepan los dos; el viento lo mece
      const ch = h * 0.82, ky = cy + h * 0.1, tilt = still ? 0 : (Math.sin(t * 1.1) * 0.04 + wind * (sky.storm ? 0.09 : 0.06)) * falls, dm = { x: cx + ch * 0.18, y: ky - ch * 0.31, r: ch * 0.515 * WEAR_K, tilt };
      // la tormenta: más rápida y, muy de vez en cuando, un relámpago (Michi se asusta y cierra los ojos)
      let fk = 0;
      if (sky.storm && !still) { const f = (t % 11) - 4.2; fk = f > 0 && f < 0.5 ? Math.max(0, Math.sin(f / 0.5 * Math.PI * 3)) * (1 - f / 0.5) : 0;
        if (fk > 0) { const g = ctx.createRadialGradient(cx, cy - H / 2, 0, cx, cy - H / 2, H); g.addColorStop(0, `rgba(190,205,255,${0.3 * fk * falls})`); g.addColorStop(1, 'rgba(190,205,255,0)'); ctx.fillStyle = g; ctx.fillRect(cx - H, cy - H / 2 - 2, H * 2, H + 4); }
        skyBolt(ctx, cx + h * 0.95, cy - H / 2, H, f > 0 && f < 0.28 ? fk * falls : 0); }
      const startle = sky.storm && !still ? (() => { const f = (t % 11) - 4.2; return f > 0 && f < 0.7 ? Math.sin(f / 0.7 * Math.PI) : 0; })() : 0;
      rainDrops(ctx, zone, cy - 1, H, t, falls, sky.storm ? 1.75 : 1.2, dm, sky.storm ? wind * 1.6 : wind);
      umbrella(ctx, dm.x, dm.y - startle * 1.2, dm.r, tilt);
      if (!still) umbrellaDrips(ctx, { ...dm, y: dm.y - startle * 1.2 }, cy - 1 + H * 0.36, t, falls);
      kitten(ctx, 'sentado', cx, ky - startle * 1.2, ch, 0, { look, blink: startle > 0.15 ? true : undefined, squash: -0.08 * startle });
      return;
    }
    if (sky.snow) snowFlakes(ctx, zone, cy - 1, H, t, falls, wind);
    if (sky.wear === 'bufanda') {
      // un soplo de aire frío, un escalofrío y vaho; con nieve, se le junta en la cabeza y se la sacude al tiritar
      const sh = !still && p > 2.4 && p < 3.2 ? Math.sin(t * 46) * 0.35 : 0, vk = clamp((p - 3.2) / 1.5, 0, 1);
      if (!still && !sky.snow) coldGust(ctx, zone, cy, h, (p - 1.6) / 1.1, falls);
      // sin parpadear ni respirar por su cuenta la ropa no se despega: respira muy poco
      kitten(ctx, 'sentado', cx + sh, cy, h, 0, { look, breathe: 0.35 }); ctx.save(); ctx.globalAlpha *= WEAR_K; scarf(ctx, cx + sh, cy, h, still ? 0 : t, wind); ctx.restore();
      if (sky.snow) { const u = (p - 2.4 + SKY_LOOP) % SKY_LOOP; if (u > 0.15 || still) snowCap(ctx, cx + sh, cy, h, u, still); if (!still) capBurst(ctx, cx, cy, h, (p - 2.45) / 0.8); }
      if (!still) breath(ctx, cx, cy, h, vk);
      return;
    }
    if (sky.wear === 'gafas') heatHaze(ctx, cx, cy, h, t, still ? 0.6 : falls);
    // las gafas: un brillo que cruza y, al rato, se las acomoda con un saltito
    const nudge = !still && p > 4.0 && p < 4.6 ? Math.sin((p - 4.0) / 0.6 * Math.PI) : 0;
    kitten(ctx, 'sentado', cx, cy - nudge * 0.6, h, 0, { blink: false, breathe: 0.35 });
    if (sky.wear === 'gafas') { ctx.save(); ctx.globalAlpha *= WEAR_K; ctx.translate(0, -nudge * 1.6); sunglasses(ctx, cx, cy - nudge * 0.6, h, still ? 0 : (p - 2.6) / 0.9); ctx.restore(); }
  }
  // La isla cerrada: la hora, un hueco (los puntos de micrófono y cámara miden 12,4 px) y el sitio de Michi, siempre
  // igual de ancho: el clima, la racha y las señales no la cambian de tamaño. SKY_W: lo que ocupa ese sitio.
  const REST_EDGE = 18.5, REST_MID = 21, REST_GAP = 20, SKY_W = 41, SKY_EDGE = 15;
  // la hora se mide con sus horas de verdad y los minutos como «88»: la isla solo puede cambiar de ancho al cambiar la hora, no cada minuto
  const clockRef = (c) => { const i = c.lastIndexOf(':'); return i < 0 ? as8(c) : c.slice(0, i + 1) + as8(c.slice(i + 1)); };
  // dónde se escribe la hora para que su primer trazo quede justo en el margen, sea cual sea el primer número
  // (medido siempre alineado a la izquierda: con otra alineación el lienzo da otra medida)
  const inkLeft = (ctx, s, size, weight) => { ctx.save(); ctx.textAlign = 'left'; ctx.font = `${weight} ${size}px ${FONT}`; const m = ctx.measureText(s); ctx.restore(); return Number.isFinite(m.actualBoundingBoxLeft) ? m.actualBoundingBoxLeft : 0; };
  // media luna de símbolo, limpia, con su degradado
  function moonGlyph(ctx, x, y, r, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.clip();
    ctx.beginPath(); ctx.rect(-r - 1, -r - 1, r * 2 + 2, r * 2 + 2); ctx.arc(r * 0.5, -r * 0.32, r * 0.84, 0, Math.PI * 2); ctx.clip('evenodd');
    const g = ctx.createLinearGradient(-r, -r, r, r); g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, '#C8BEFF');
    ctx.fillStyle = g; ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }
  // destello de cuatro puntas (lados curvos), como los de los símbolos de Apple
  function sparkle(ctx, x, y, s, rot, col) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = col; ctx.beginPath();
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; ctx.lineTo(Math.cos(a) * s, Math.sin(a) * s); ctx.quadraticCurveTo(Math.cos(a + Math.PI / 4) * s * 0.18, Math.sin(a + Math.PI / 4) * s * 0.18, Math.cos(a + Math.PI / 2) * s, Math.sin(a + Math.PI / 2) * s); }
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  // ---------- Michi vive en el cielo: en la isla cerrada el clima es el sitio donde está ----------
  // De noche duerme en la luna, con sol delante del sol, nublado sobre una nube y, si llueve o nieva, con lo que lleva puesto.
  const SKY_GLOW = { noche: [[112, 92, 255], 0.5], lluvia: [[52, 110, 255], 0.5], tormenta: [[110, 84, 255], 0.5], sol: [[255, 172, 48], 0.44], calor: [[255, 122, 30], 0.5], frio: [[84, 160, 255], 0.38], nieve: [[150, 190, 255], 0.38], nubes: [[120, 146, 190], 0.36] };
  const skyKey = (s) => (s ? [s.tone, s.wear || '', s.snow ? 1 : ''].join() : '');
  const dressed = (s) => !!(s && (s.wear || s.snow));
  // En el cielo Michi se sienta un rato en cada vuelta de 24 s: [se despierta, se vuelve a tumbar]
  const SKY_SIT = [10, 15.6];
  function skyPose(ctx, x, yLie, yWake, ySit, hLie, hSit, t, still) {
    const p = still ? 0 : t % 24, [a, z] = SKY_SIT;
    if (p > a - 0.4 && p < a || p > z && p < z + 0.4) { const k = Math.sin((p < a ? (p - a + 0.4) : (p - z)) / 0.4 * Math.PI); kitten(ctx, 'acostado', x, yWake, hLie * 0.92, 0, { squash: -0.14 * k, breathe: 0 }); }
    else if (p >= a && p <= z) kitten(ctx, 'sentado', x, ySit, hSit, 0, { look: p < a + 1.6 ? -1 : p > z - 1.8 ? 1 : 0, squash: p < a + 0.25 ? 0.12 * (1 - (p - a) / 0.25) : 0 });
    else kitten(ctx, 'durmiendo', x, yLie, hLie, 0);
  }
  /** ¿Hay algo que se mueva deprisa en el cielo? (si no, basta con pintarlo pocas veces por segundo) */
  const skySceneAwake = (t, sky) => { if (!sky) return idleAwake(t); if (dressed(sky)) return skyAwake(t, sky); const p = t % 24; return p > SKY_SIT[0] - 0.5 && p < SKY_SIT[0] + 0.4 || p > SKY_SIT[1] - 0.1 && p < SKY_SIT[1] + 0.5 || p > SKY_SIT[0] && p < SKY_SIT[1] && (blinking(t + 0.08, idleSeed) || blinking(t, idleSeed)); };
  // Un decorado con Michi. (mx, cy): el centro; k: cuánto ha subido (al cambiar el tiempo el de antes baja y sube el nuevo,
  // como en un teatro: nada se transparenta). H y x1: el alto de la isla y su borde derecho. rest: modo eficiencia.
  function skyScene(ctx, mx, cy, H, x1, t, s, k, o) {
    if (k <= 0.01) return;
    const still = o.still, st = still ? 0 : t;
    ctx.save(); ctx.translate(0, (1 - k) * (H + 2));
    if (!s) michiIdle(ctx, mx - (o.star ? 3 : 0), cy + 1, 22, t, o.star ? 0 : 1); // la estrella no le pisa la oreja
    else if (dressed(s)) { const w = WEAR_K; WEAR_K = Math.min(w, o.wear == null ? 1 : o.wear); michiSky(ctx, mx - 0.5, cy + 1, 23, t, s, H, o.rest || 0, still, { x0: mx - 23, x1 }); WEAR_K = w; }
    else if (s.moon) {
      const rock = still ? 0 : Math.sin(st * 0.7) * 0.05, x = mx + 1, r = 14.2;
      MOON = { x, y: cy, r, rot: -0.62 + rock, a: 1 }; if (!MOON_MUTE) moonGlyph(ctx, x, cy, r, -0.62 + rock);
      ctx.save(); ctx.translate(x, cy); ctx.rotate(rock); ctx.translate(-x, -cy);
      skyPose(ctx, x + 2.2, cy + 1.6, cy + 2.4, cy - 2.8, 15, 17, t, still);
      ctx.restore();
    } else if (s.tone === 'sol') {
      const x = mx + 1, r = 13.2; glowDot(ctx, x, cy, r * 1.9, [255, 196, 96], 0.34 + (still ? 0 : 0.04 * Math.sin(st * 0.8)));
      const g = ctx.createLinearGradient(x - r, cy - r, x + r, cy + r); g.addColorStop(0, '#FFE9A8'); g.addColorStop(1, '#FFA733'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, cy, r, 0, 7); ctx.fill();
      skyPose(ctx, x + 1, cy + 5.6, cy + 6.4, cy + 2.8, 15, 19, t, still);
    } else {
      const bob = Math.sin(st * 0.9) * 0.6, x = mx + 1; cloud(ctx, x, cy + 8 + bob, 1.18, 0.92);
      skyPose(ctx, x, cy - 1.8 + bob, cy - 0.8 + bob, cy - 3.6 + bob, 14.5, 18, t, still);
    }
    ctx.restore();
  }
  // La estrella del día, en el cielo de Michi: encendida si hoy ya hubo commit; si no, solo su contorno. Sin racha no hay estrella.
  // No depende del color: llena o vacía. lit: 0 → 1 al encenderse, con un destello.
  const STAR = { x: 18.5, y: -10.5 };
  function dayStar(ctx, x, y, s, t, lit, still) {
    if (lit < 1) {
      ctx.save(); ctx.globalAlpha *= 1 - lit; ctx.translate(x, y); stroke(ctx, s * 0.26, 'rgba(255,255,255,0.74)'); ctx.beginPath();
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, q = s * 0.86; ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q); ctx.quadraticCurveTo(Math.cos(a + Math.PI / 4) * q * 0.2, Math.sin(a + Math.PI / 4) * q * 0.2, Math.cos(a + Math.PI / 2) * q, Math.sin(a + Math.PI / 2) * q); }
      ctx.closePath(); ctx.stroke(); ctx.restore();
    }
    if (lit > 0.01) {
      const e = still || lit >= 1 ? 1 : easeSpring(lit), fl = still || lit >= 1 ? 0 : Math.sin(clamp(lit * 1.3, 0, 1) * Math.PI);
      glowDot(ctx, x, y, s * (1.9 + 2.2 * fl), [255, 236, 190], (0.4 + (still ? 0 : 0.08 * Math.sin(t * 1.1)) + 0.4 * fl) * clamp(lit * 2, 0, 1));
      sparkle(ctx, x, y, s * 1.06 * e, still ? 0 : (1 - clamp(lit, 0, 1)) * -2.4, '#FFF6DC');
      if (fl > 0) burst(ctx, x, y, s * 3, lit, '#FFE9B0');
    }
  }
  // Las señales que solo salen cuando pasan, en el hueco tras la hora: la hojita al entrar en modo eficiencia (3 s).
  // Los puntos de micrófono y cámara los pinta la app ahí mismo y mandan: con ellos no sale la hojita.
  const LEAF_S = 3.4;
  const leafK = (u) => smooth(u / 0.35) * (1 - smooth((u - LEAF_S + 0.45) / 0.45));
  // ---------- Avisos chicos a la medida ----------
  // Cada aviso mide lo que va a mostrar y la isla toma ese ancho: sin huecos vacíos.
  // Los números se miden como «8» para que la isla no baile cuando cambia un segundo.
  const GAP = 14;
  const as8 = (s) => String(s).replace(/\d/g, '8');
  const tw = (ctx, s, size, weight) => { ctx.font = `${weight} ${size}px ${FONT}`; return ctx.measureText(s).width; };
  // Focus abierto: medidas compartidas con los botones de la app (michi-lienzo.js)
  const FOCO = { P: 12, R: 17, TX: 59, BR: 16, BG: 8, CAT: 22, G: GAP };
  const focoLabel = (d) => (d.timerPaused ? 'En pausa' : d.timerBreak ? 'Descanso' : (d.blocks > 1 ? `Focus · ${d.block} de ${d.blocks}` : 'Focus'));
  const FIT_L = {
    temporizador(ctx, d) {
      const clockOn = d.showClock !== false, left = clockOn ? 36 + tw(ctx, as8(d.clock || '7:11'), 15, 600) : 29;
      const tm = numWidth(ctx, fmt(Math.max(600, d.timerLeft || 0)), 15, 600), w = left + GAP + 22 + GAP + tm + 15;
      return { w, clock: clockOn, cat: (left + (w - 15 - tm)) / 2 };
    },
    claude(ctx, d, bw) { return laptopFit(ctx, d, d.claudeWaiting ? 'Te espera' : 'Trabajando', bw); },
    hecho(ctx, d, bw) { return laptopFit(ctx, d, 'Listo', bw); },
  };
  function laptopFit(ctx, d, label, bw) {
    const left = 36 + tw(ctx, label, 13, 500), tm = numWidth(ctx, fmt(d.claudeElapsed || 0), 14, 600);
    const w = left + GAP + 30 + GAP + tm + 15, W = bw || w;
    return { w, cat: (left + (W - 15 - tm)) / 2 };
  }
  // Cerradas: icono · hora · Michi · valor. `slot` es lo más ancho que puede llegar a ser el valor.
  function rowFit(ctx, d, value, slot, catW, gap, x0, size) {
    const clockOn = d.showClock !== false, x = x0 || 36, left = clockOn ? x + tw(ctx, as8(d.clock || '7:11'), 15, 600) : x - 7;
    const now = numWidth(ctx, value, size || 15, 600), w = left + gap + catW + gap + Math.max(now, numWidth(ctx, slot, size || 15, 600)) + 15;
    return { w, clock: clockOn, x, cat: (left + w - 15 - now) / 2 };
  }
  Object.assign(FIT_L, {
    actividad(ctx, d) {
      const a = d.act || ACT_DEMO, task = a.kind === 'task';
      return rowFit(ctx, d, a.value || '', a.end ? '' : a.frac != null ? '100 %' : task ? '88:88' : as8(a.value || ''), task ? 28 : 22, task ? GAP + 7 : GAP);
    },
    reunion(ctx, d) {
      const m = d.meet || MEET_DEMO;
      if (m.phase === 'on' && m.join) {
        const L = rowFit(ctx, d, '', '', 22, GAP + 2, 38);
        return { ...L, w: L.w - 15 + 8 + joinW(m, 66), cat: (L.w - 15) - (GAP + 2) - 11 };
      }
      return rowFit(ctx, d, m.value, m.phase === 'last' ? '0:88' : m.phase === 'soon' ? 'en 88 min' : as8(m.value), 22, m.phase === 'last' ? 24 : 18, 38, 14);
    },
    cuenta(ctx, d) { const c = d.count || COUNT_DEMO; return rowFit(ctx, d, long(c.left), long(Math.max(600, c.left)), 22, GAP + 2); },
    // La IA de fondo: su icono · lo que hace · (el hueco de los puntos de privacidad) · Michi. Pensar y escribir miden lo mismo.
    pensando(ctx, d) {
      const a = d.bg || BG_DEMO, busy = a.phase === 'thinking' || a.phase === 'writing';
      const left = 34 + tw(ctx, busy ? 'Escribiendo…' : (BG_WORDS[a.phase] || BG_WORDS.writing), 13, 500);
      return { w: Math.round(left + REST_MID + 13 + (busy ? 34 : 29)), free: left + (REST_MID + 4) / 2, cat: left + REST_MID + 13 };
    },
    // Reposo: la hora y el cielo de Michi. `free`: el centro del hueco (los puntos de privacidad, la hojita); `cat`: el centro de su sitio.
    reposo(ctx, d) {
      if (d.showClock === false) return { w: 104, clock: false, clockX: 0, free: 20, cat: 52 };
      const c = d.clock || '7:11', x = REST_EDGE - 0.7 + inkLeft(ctx, c, 15, 600);
      // el ancho mide los minutos como «8»: la isla no cambia cada minuto, ni con el clima, la racha o las señales
      const w = Math.round(REST_EDGE + tw(ctx, clockRef(c), 15, 600) + REST_GAP + SKY_W + SKY_EDGE);
      return { w, clock: true, clockX: x, free: (x + tw(ctx, c, 15, 600) + w - SKY_EDGE - SKY_W) / 2 + 1.4, cat: w - SKY_EDGE - SKY_W / 2 };
    },
  });
  // La respuesta de la IA: cuánto texto cabe a la derecha de Michi y en cuántos renglones
  const BG_X = 66, BG_TEXT = 246;
  function answerFit(ctx, d) {
    const a = d.bg || BG_DEMO, bs = ACT_BTN.respuesta(0, 82, d), right = bs.length ? -bs[bs.length - 1].x + 14 : 24;
    if (a.fit && a.fit.of === a.text + a.title) return a.fit;
    ctx.font = `450 13px ${FONT}`;
    let lines = wrap(ctx, a.text || '', BG_TEXT);
    if (lines.length > 2) lines = [lines[0], fit(ctx, lines.slice(1).join(' '), BG_TEXT, 13, 450)];
    lines = lines.map((l) => fit(ctx, l, BG_TEXT, 13, 450));
    const tx = clamp(Math.max(tw(ctx, a.title || '', 13.5, 600), ...lines.map((l) => tw(ctx, l, 13, 450))), 120, BG_TEXT);
    return (a.fit = { of: a.text + a.title, lines, tx, w: Math.ceil(BG_X + tx + right), h: lines.length > 1 ? 82 : 64 });
  }
  // ================= Michi con música: «Calma» (isla cerrada y tarjeta con controles) =================
  // Michi lleva audífonos del color de la canción y es lo único que sigue el ritmo, con un cabeceo suave.
  // La carátula, su luz, el fondo y la luz a sus pies se quedan quietos: la luz brilla una vez al empezar
  // o cambiar de canción y baja despacio hasta quedar fija. Las barritas suben y bajan sin golpes.
  const MM_BPM = 112, MM_PAUSE = [150, 150, 154];
  const mmMix = (a, b, k) => a.map((v, i) => Math.round(lerp(v, b[i], k)));
  // 1 sonando, 0 en pausa, con medio segundo de paso
  function mmPlay(d, t) { if (d.still || d.pauseAt == null) return d.paused ? 0 : 1; const k = smooth((t - d.pauseAt) / 0.45); return d.paused ? 1 - k : k; }
  // dónde queda el centro de lo que se ve (Michi + audífonos) respecto al punto donde se dibuja, y cuánto mide
  function mmCatBox(h) { const bb = bounds('sentado'), px = h / bb.h, ox = -(bb.w * px) / 2, X = (c) => ox + (c - bb.x0) * px, cw = px * 2.6; return [Math.min(ox, X(8) - cw * 0.55), Math.max(ox + bb.w * px, X(22) + cw * 0.55)]; }
  const mmCatDx = (h) => { const [l, r] = mmCatBox(h); return (l + r) / 2; };
  const mmCatW = (h) => { const [l, r] = mmCatBox(h); return r - l; };
  // la carátula de ahora (ART) o la que se está yendo al cambiar de canción
  function mmCover(ctx, img, x, y, s, r) {
    if (!img) return albumArt(ctx, x, y, s, r);
    ctx.save(); rrect(ctx, x, y, s, s, r); ctx.clip(); ctx.drawImage(img, x, y, s, s); ctx.restore();
  }
  // la luz brilla una vez al empezar o cambiar de canción (sube en 0,3 s y baja en ~1,4 s)
  function mmEnv(d, t) {
    if (d.still) return 0;
    const at = Math.max(d.songAt != null ? d.songAt : -1e9, d.startAt != null ? d.startAt : -1e9), u = t - at;
    return u < 0 || u > 12 ? 0 : clamp(u / 0.3, 0, 1) * Math.exp(-Math.max(0, u - 0.3) / 1.4);
  }
  // cuánto se mueve cada cosa: luz fija (con su brillo al empezar) y Michi que cabecea suave
  function mmFeel(d, t, ph, pk) {
    const env = mmEnv(d, t);
    if (d.still) return { env: 0, lt: 0, nod: 0, wp: 0, sc: 0 };
    return { env, lt: (0.45 + 0.55 * env) * pk, nod: (0.5 - 0.5 * Math.cos(ph * Math.PI * 2)) * 0.55 * pk, wp: 0.6 * env * pk, sc: env * pk };
  }
  // el color de la canción pasa al nuevo en medio segundo (la app avisa con d.tintAt; el borrador, con d.songAt)
  function mmColor(d, t) {
    const tint = d.tint || [242, 121, 90], at = d.tintAt != null ? d.tintAt : d.songAt;
    if (d.still || at == null || !d.tintWas) return tint;
    const k = smooth((t - at - (d.tintAt != null ? 0 : 0.22)) / 0.55);
    return k >= 1 ? tint : mmMix(d.tintWas, tint, k);
  }
  // cambio de canción: 0 → 1 en 1,1 s
  const mmChange = (d, t) => (d.songAt == null || d.still ? 1 : clamp((t - d.songAt) / 1.1, 0, 1));
  // ¿el color de la canción se parece al naranja de las manchas de Michi (#ec9248)?
  function mmNearFur(c) { const [r, g, b2] = c.map((v) => v / 255), mx = Math.max(r, g, b2), mn = Math.min(r, g, b2); if (mx - mn < 0.15) return false; let h = mx === r ? ((g - b2) / (mx - mn)) % 6 : mx === g ? (b2 - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4; h = (h * 60 + 360) % 360; return h > 5 && h < 52; }
  // los audífonos del panel de Música, del color de la canción (en pausa, grises)
  function mmPhones(ctx, kx, ky, h, c, lit) {
    const bb = bounds('sentado'), px = h / bb.h, ox = kx - (bb.w * px) / 2, oy = ky - (bb.h * px) / 2;
    const X = (k) => ox + (k - bb.x0) * px, Y = (r) => oy + (r - bb.y0) * px;
    const hx = X(15), left = X(8), right = X(22), cupY = Y(7.6), cw = px * 2.6, ch = px * 4.6, rr = px * 1.2;
    // con carátulas de tonos naranjas el audífono se perdía en las manchas de Michi: se oscurece y lleva un filo oscuro
    const cup = mmNearFur(c) ? mmMix(c, [26, 20, 24], 0.58) : mmMix(c, [30, 30, 34], 0.25);
    const band = () => { ctx.beginPath(); ctx.ellipse(hx, cupY - ch * 0.35, (right - left) / 2 + px * 0.2, cupY - ch * 0.35 - Y(0.9), 0, Math.PI, Math.PI * 2); ctx.stroke(); };
    ctx.save(); ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(14,10,12,0.9)'; ctx.lineWidth = px * 2.1; band();
    ctx.strokeStyle = rgbs(mmMix(c, [20, 20, 24], 0.55)); ctx.lineWidth = px * 1.35; band();
    [[left - cw * 0.55, -1], [right - cw * 0.45, 1]].forEach(([x, side]) => {
      ctx.fillStyle = 'rgba(14,10,12,0.9)'; rrect(ctx, x - px * 0.4, cupY - ch / 2 - px * 0.4, cw + px * 0.8, ch + px * 0.8, rr + px * 0.4); ctx.fill();
      ctx.fillStyle = rgbs(cup); rrect(ctx, x, cupY - ch / 2, cw, ch, rr); ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${0.18 + 0.3 * lit})`; rrect(ctx, x + (side < 0 ? cw * 0.18 : cw * 0.52), cupY - ch / 2 + px * 0.5, cw * 0.3, ch - px, rr * 0.6); ctx.fill();
    });
    ctx.restore();
  }
  // la carátula que se ve: la que se va (al dar la vuelta), la que se sostiene mientras carga la nueva, o la de ahora
  function mmImg(d, ch) {
    const now = d.art !== undefined ? d.art : d.artHold || ART;
    if (ch >= 1) return { fx: 1, img: now };
    const f = smooth(ch / 0.62);
    return { fx: Math.abs(Math.cos(f * Math.PI)), img: f < 0.5 ? d.artWas : now };
  }
  // Isla cerrada: carátula, hora, Michi con audífonos y barritas, con el mismo margen (8 px) en las dos orillas
  const MM_E = 8, MM_G = 16, MM_BARS = 21, MM_CAT = 22;
  function mmClosedW(ctx, d) { const on = d.showClock !== false; return MM_E + 24 + (on ? 7 + tw(ctx, clockRef(d.clock || '7:11'), 14, 600) : 0) + MM_G + mmCatW(MM_CAT) + MM_G + MM_BARS + MM_E; }
  function mmClosed(ctx, b, t, d) {
    const cy = b.y + b.h / 2, st = !!d.still, pk = mmPlay(d, t), ch = mmChange(d, t), col = mmColor(d, t);
    const ph = t * MM_BPM / 60, FE = mmFeel(d, t, ph, pk);
    // el fondo de siempre, del color de la carátula; al empezar brilla una vez
    compactWash(ctx, b, col);
    if (FE.wp > 0.02) { ctx.save(); ctx.globalAlpha *= 0.4 * FE.wp; compactWash(ctx, b, col); ctx.restore(); }
    // la carátula con una luz quieta de su color detrás; da la vuelta al cambiar de canción
    const ax = b.x + MM_E, ay = b.y + 6, as = 24, cxA = ax + as / 2, cyA = ay + as / 2;
    if (!st && pk > 0.02) {
      const g = ctx.createRadialGradient(cxA, cyA, 6, cxA, cyA, 24);
      g.addColorStop(0, rgbs(col, 0.42 * (0.3 + 0.7 * FE.lt) * pk)); g.addColorStop(1, rgbs(col, 0));
      ctx.fillStyle = g; ctx.fillRect(b.x, b.y, 56, b.h);
    }
    const { fx, img } = mmImg(d, ch), sc = 1 + 0.045 * FE.sc;
    ctx.save(); ctx.translate(cxA, cyA); ctx.scale(sc * Math.max(0.03, fx), sc); ctx.translate(-cxA, -cyA);
    mmCover(ctx, img, ax, ay, as, 7);
    if (ch < 1 && fx < 0.9) { ctx.fillStyle = `rgba(255,255,255,${0.35 * (1 - fx)})`; rrect(ctx, ax, ay, as, as, 7); ctx.fill(); }
    if (pk < 1) { ctx.fillStyle = `rgba(0,0,0,${0.3 * (1 - pk)})`; rrect(ctx, ax, ay, as, as, 7); ctx.fill(); }
    ctx.restore();
    // la hora (se puede apagar en Ajustes)
    const on = d.showClock !== false, clk = d.clock || '7:11';
    if (on) text(ctx, clk, b.x + MM_E + 31, cy + 0.5, 14, 600, C.text, 'left');
    // Michi justo en el centro del hueco entre la hora (o la carátula) y las barritas
    const left = on ? b.x + MM_E + 31 + tw(ctx, clk, 14, 600) : ax + as, barsX = b.x + b.w - MM_E - MM_BARS, H = MM_CAT;
    const mx = (left + barsX) / 2 - mmCatDx(H);
    const hk = st || d.hopAt == null ? 1 : clamp((t - d.hopAt) / 0.55, 0, 1), up = hk < 1 && hk > 0 ? Math.sin(hk * Math.PI) : 0;
    const land = hk > 0.82 && hk < 1 ? Math.sin((hk - 0.82) / 0.18 * Math.PI) : 0;
    const sq = st ? 0 : 0.07 * FE.nod + 0.1 * land - 0.06 * up, sway = st ? 0 : Math.sin(ph * Math.PI) * 0.03 * pk;
    const ky = cy + 1 - up * 4, foot = ky + H / 2, pz = d.paused && !st && d.pauseAt != null ? t - d.pauseAt : -1;
    const bliss = !st && pk > 0.6 && Math.floor(ph) % 8 >= 6; // cierra los ojos y lo disfruta
    const look = pz > 0.5 && pz < 2.3 ? -1 : 0;              // en pausa mira la carátula…
    const rest = pz >= 2.5;                                  // …y la espera con los ojos cerrados
    // un poco de luz quieta de la canción a sus pies, como en un escenario
    if (!st && pk > 0.02) {
      const fx0 = mx + mmCatDx(H), g = ctx.createRadialGradient(fx0, cy + 11, 1, fx0, cy + 11, 17);
      g.addColorStop(0, rgbs(col, 0.34 * (0.45 + 0.55 * FE.lt) * pk)); g.addColorStop(1, rgbs(col, 0));
      ctx.save(); ctx.translate(0, cy + 11); ctx.scale(1, 0.42); ctx.translate(0, -(cy + 11)); ctx.fillStyle = g; ctx.fillRect(mx - 30, cy - 10, 60, 42); ctx.restore();
    }
    ctx.save(); ctx.translate(mx, foot); ctx.rotate(sway); ctx.scale(1 + sq * 0.5, 1 - sq); ctx.translate(-mx, -foot);
    kitten(ctx, 'sentado', mx, ky, H, 0, { breathe: pk > 0.5 ? 0 : 1, blink: bliss || rest ? true : undefined, look });
    mmPhones(ctx, mx, ky, H, mmMix(MM_PAUSE, col, pk), pk * FE.env);
    ctx.restore();
    // una nota sale de Michi cada ocho tiempos (y tres al cambiar de canción)
    if (!st && pk > 0.05) {
      const per = 8 * 60 / MM_BPM, q = ((t + per * 0.3) % per) / 1.7;
      if (q < 1) { ctx.save(); ctx.globalAlpha *= Math.sin(q * Math.PI) * pk; note(ctx, mx + 10 + q * 7, cy - 4 - q * 9, 3.1, rgbs(col)); ctx.restore(); }
    }
    if (!st && ch < 1) for (let i = 0; i < 3; i++) {
      const q = clamp((ch - 0.25 - i * 0.08) / 0.6, 0, 1); if (q <= 0 || q >= 1) continue;
      ctx.save(); ctx.globalAlpha *= Math.sin(q * Math.PI); note(ctx, mx - 6 + i * 8 + (i - 1) * q * 6, cy - 2 - q * 11, 2.8, rgbs(col)); ctx.restore();
    }
    // las barritas suben y bajan sin golpes; en pausa las del medio se vuelven el ‖ de siempre
    const barC = mmMix(col, [255, 255, 255], 0.35), q = 1 - pk, STILL_H = [9, 14, 11, 7];
    for (let i = 0; i < 4; i++) {
      const v = clamp(0.2 + 0.8 * (0.5 + 0.5 * Math.sin(t * (1.7 + i * 0.5) + i * 1.9)) * (0.75 + 0.25 * Math.sin(t * 0.8 + i * 2.3)), 0, 1);
      const ph0 = st ? STILL_H[i] : 5 + 11 * v;
      const mid = i === 1 || i === 2, px0 = barsX + i * 6, px1 = mid ? barsX + (i === 1 ? 2 : 9) : px0 + 1.5;
      const w = lerp(3, mid ? 3.5 : 0, q), hh = lerp(ph0, mid ? 12 : 0, q), x = lerp(px0, px1, q);
      if (w < 0.2 || hh < 0.2) continue;
      ctx.fillStyle = rgbs(mmMix(barC, MM_PAUSE, q), mid ? 1 : 1 - q);
      rrect(ctx, x, cy - hh / 2, w, hh, Math.min(w, hh) / 2); ctx.fill();
    }
  }

  // Tarjeta con controles (372 × 152): carátula, título por partes, Michi con audífonos, barra y botones centrados
  const TJ = { P: 20, A: 60, G: 14, CAT: 34, PY: 101, CY: 127, BR: 16, BX: 57 };
  // la hora de una canción o de un video largo: 3:07, 47:10 o 1:19:37
  const hms = (sec) => { sec = Math.max(0, Math.floor(sec || 0)); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = String(sec % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
  // Títulos y autores largos: nunca se deslizan (una palabra partida a los lados se lee mal). Se reparten en
  // páginas de palabras enteras: el título en dos renglones, el autor en uno; si no cabe todo, la página termina
  // en «…», a los 4,5 s pasa a la siguiente con un fundido corto y vuelve a empezar.
  const TJ_PAGE = 4.5, TJ_FADE = 0.5, tjStart = new Map(), tjCache = new Map();
  function tjWrap(ctx, words, w, size, weight) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    const lines = []; let a = '';
    for (const wd of words) { const n = a ? a + ' ' + wd : wd; if (a && ctx.measureText(n).width > w) { lines.push(a); a = wd; } else a = n; }
    if (a) lines.push(a);
    return lines;
  }
  function tjPagesRaw(ctx, s, w, size, weight, rows) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    if (ctx.measureText(s).width <= w * rows || rows > 1) { const L = tjWrap(ctx, s.split(' '), w, size, weight); if (L.length <= rows) return [L]; }
    const ell = ctx.measureText('… ').width, words = s.split(' '), pages = [];
    let i = 0;
    while (i < words.length) {
      const first = pages.length === 0, page = [];
      for (let r = 0; r < rows && i < words.length; r++) {
        let line = first || r ? '' : '…'; const lim = w - (r === rows - 1 ? ell : 0) - (!first && !r ? ell : 0);
        let j = i;
        while (j < words.length) { const n = (line && line !== '…' ? line + ' ' : line) + words[j]; ctx.font = `${weight} ${size}px ${FONT}`; if (line && line !== '…' && ctx.measureText(n).width > lim) break; line = n; j++; if (ctx.measureText(line).width > lim) break; }
        if (j === i) { line += words[j]; j++; }
        i = j; page.push(line);
      }
      if (i < words.length) page[page.length - 1] += '…';
      pages.push(page);
    }
    // la última página no se queda a medias: se llena con las últimas palabras que quepan
    const last = pages[pages.length - 1];
    if (pages.length > 1 && last.length < rows) {
      let best = null;
      for (let k = 1; k <= words.length; k++) { const L = tjWrap(ctx, ('… ' + words.slice(-k).join(' ')).split(' ').filter(Boolean).reduce((a, b) => (a.length && a[a.length - 1] === '…' ? (a[a.length - 1] = '…' + b, a) : (a.push(b), a)), []), w, size, weight); if (L.length > rows) break; best = L; }
      if (best) pages[pages.length - 1] = best;
    }
    return pages;
  }
  // se mide una vez por texto (no en cada cuadro)
  function tjPages(ctx, s, w, size, weight, rows) {
    const k = `${s}|${Math.round(w)}|${size}|${weight}|${rows}`;
    let p = tjCache.get(k);
    if (!p) { if (tjCache.size > 24) tjCache.clear(); tjCache.set(k, (p = tjPagesRaw(ctx, s, w, size, weight, rows))); }
    return p;
  }
  function tjPaged(ctx, key, s, x, y, w, size, weight, color, rows, lh, t, still) {
    const P = tjPages(ctx, s, w, size, weight, rows);
    const draw = (pg, a) => { if (a <= 0.01) return; ctx.save(); ctx.globalAlpha *= a; pg.forEach((l, r) => text(ctx, l, x, y + r * lh, size, weight, color, 'left')); ctx.restore(); };
    if (P.length < 2 || still) return draw(P[0], 1);
    // otra canción, o llevaba un rato sin verse: empieza por la primera página
    let m = tjStart.get(key); if (!m || t - m.seen > 0.6 || t < m.seen) { if (tjStart.size > 8) tjStart.clear(); tjStart.set(key, (m = { at: t })); } m.seen = t;
    const u = Math.max(0, t - m.at), n = Math.floor(u / TJ_PAGE), f = u - n * TJ_PAGE, cur = P[n % P.length], nxt = P[(n + 1) % P.length];
    const k = smooth((f - (TJ_PAGE - TJ_FADE)) / TJ_FADE);
    // primero se va una página y luego entra la otra: nunca se ven dos textos encima
    draw(cur, 1 - smooth(k * 2)); draw(nxt, smooth(k * 2 - 1));
  }
  function tjText(ctx, d, x, cy, w, t, k, dy) {
    const demo = !(typeof window !== 'undefined' && window.MICHI_REAL);
    const title = d.title || (demo ? 'Luz de la tarde' : 'Nada sonando'), artist = d.artist || (demo && !d.title ? 'Michi Band' : '');
    ctx.font = `600 16px ${FONT}`;
    const one = ctx.measureText(title).width <= w, size = one ? 16 : 15, lh = 19;
    const rows = one ? 1 : 2, y0 = cy + (rows > 1 ? (artist ? -18 : -9.5) : artist ? -9 : 0) + dy;
    ctx.save(); ctx.globalAlpha *= k;
    tjPaged(ctx, 'tj-t-' + d.songKey, title, x, y0, w, size, 600, C.text, rows, lh, t, d.still);
    if (artist) tjPaged(ctx, 'tj-a-' + d.songKey, artist, x, y0 + (rows > 1 ? 40 : 21), w, 13.5, 500, C.text2, 1, 0, t, d.still);
    ctx.restore();
  }
  // atrás, play/pausa y adelante, cada dibujo centrado en su círculo (el círculo al pasar el puntero lo pinta la app)
  function tjIcons(ctx, cx, cy, pk, hov, prs) {
    const tri = (x, y, dir, s) => { ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + dir * s * 1.25, y); ctx.lineTo(x, y + s); ctx.closePath(); ctx.fill(); };
    const sk = (i) => 1 + 0.06 * (hov[i] || 0) - 0.1 * (prs[i] || 0);
    if (!(typeof window !== 'undefined' && window.MICHI_REAL)) [-TJ.BX, 0, TJ.BX].forEach((dx, i) => { const h = hov[i] || 0; if (h > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.12 * h})`; ctx.beginPath(); ctx.arc(cx + dx, cy, TJ.BR, 0, 7); ctx.fill(); } });
    ctx.fillStyle = C.text;
    ctx.save(); ctx.translate(cx - TJ.BX, cy); ctx.scale(sk(0), sk(0)); tri(9.375, 0, -1, 7); tri(-0.625, 0, -1, 7); ctx.restore(); // de -9,4 a 9,4: centrado de verdad
    ctx.save(); ctx.translate(cx + TJ.BX, cy); ctx.scale(sk(2), sk(2)); tri(-9.375, 0, 1, 7); tri(0.625, 0, 1, 7); ctx.restore();
    // pausa ↔ play con un cruce corto
    ctx.save(); ctx.translate(cx, cy); ctx.scale(sk(1), sk(1));
    if (pk > 0.01) { ctx.save(); ctx.globalAlpha *= pk; ctx.scale(0.7 + 0.3 * pk, 0.7 + 0.3 * pk); rrect(ctx, -8, -10, 5.5, 20, 1.6); ctx.fill(); rrect(ctx, 2.5, -10, 5.5, 20, 1.6); ctx.fill(); ctx.restore(); }
    if (pk < 0.99) { ctx.save(); ctx.globalAlpha *= 1 - pk; const s = 0.7 + 0.3 * (1 - pk); ctx.scale(s, s); tri(-6.1, 0, 1, 11); ctx.restore(); } // el triángulo pesa a la izquierda: se corre 0,7 px a la derecha, como el play de Apple
    ctx.restore();
  }
  function tjCard(ctx, b, t, d) {
    const st = !!d.still, pk = mmPlay(d, t), P = TJ.P, ch = mmChange(d, t), col = mmColor(d, t);
    const ph = t * MM_BPM / 60, FE = mmFeel(d, t, ph, pk);
    // el fondo de siempre (color de la carátula); al empezar brilla una vez
    artWash(ctx, b, 1, col);
    if (FE.wp > 0.02) { ctx.save(); ctx.globalAlpha *= 0.22 * FE.wp; artWash(ctx, b, 1, col); ctx.restore(); }
    // carátula con una luz quieta de su color detrás; da la vuelta al cambiar de canción
    const ax = b.x + P, ay = b.y + P, A = TJ.A, cxA = ax + A / 2, cyA = ay + A / 2;
    if (!st && pk > 0.02) { const g = ctx.createRadialGradient(cxA, cyA, 10, cxA, cyA, 58); g.addColorStop(0, rgbs(col, 0.4 * (0.35 + 0.65 * FE.lt) * pk)); g.addColorStop(1, rgbs(col, 0)); ctx.fillStyle = g; ctx.fillRect(b.x, b.y, 130, 110); }
    const { fx, img } = mmImg(d, ch), sc = 1 + 0.025 * FE.sc;
    ctx.save(); ctx.translate(cxA, cyA); ctx.scale(sc * Math.max(0.03, fx), sc); ctx.translate(-cxA, -cyA);
    if (d.noArt) { ctx.fillStyle = '#2A2A2D'; rrect(ctx, ax, ay, A, A, 14); ctx.fill(); note(ctx, ax + A * 0.4, ay + A * 0.68, A * 0.24, 'rgba(255,255,255,0.6)'); }
    else mmCover(ctx, img, ax, ay, A, 14);
    if (ch < 1 && fx < 0.9) { ctx.fillStyle = `rgba(255,255,255,${0.3 * (1 - fx)})`; rrect(ctx, ax, ay, A, A, 14); ctx.fill(); }
    if (pk < 1) { ctx.fillStyle = `rgba(0,0,0,${0.28 * (1 - pk)})`; rrect(ctx, ax, ay, A, A, 14); ctx.fill(); }
    ctx.restore();
    // Michi a la derecha, a la altura de la carátula, con sus audífonos
    const H = TJ.CAT, W = mmCatW(H), cyR = cyA, vcx = b.x + b.w - P - W / 2, mx = vcx - mmCatDx(H);
    const hv = d.hov || {}, pr = d.prs || {}, hov = d.tjHov || [hv['c:0'], hv['c:1'], hv['c:2']], prs = d.tjPrs || [pr['c:0'], pr['c:1'], pr['c:2']];
    const hk = st || d.hopAt == null ? 1 : clamp((t - d.hopAt) / 0.55, 0, 1), up = hk < 1 && hk > 0 ? Math.sin(hk * Math.PI) : 0;
    const land = hk > 0.82 && hk < 1 ? Math.sin((hk - 0.82) / 0.18 * Math.PI) : 0;
    const sq = st ? 0 : 0.06 * FE.nod + 0.1 * land - 0.06 * up, sway = st ? 0 : Math.sin(ph * Math.PI) * 0.028 * pk;
    const ky = cyR - up * 7, foot = ky + H / 2, pz = d.paused && !st && d.pauseAt != null ? t - d.pauseAt : -1;
    // mira lo que vas a tocar: el botón de atrás o el de adelante
    const lookAt = d.scrub ? 0 : (hov[0] || 0) > 0.5 ? -1 : (hov[2] || 0) > 0.5 ? 1 : 0;
    const look = lookAt || (pz > 0.5 && pz < 2.3 ? -1 : 0);
    const bliss = !st && pk > 0.6 && !lookAt && Math.floor(ph) % 8 >= 6, rest = pz >= 2.5 && !lookAt;
    if (!st && pk > 0.02) { const g = ctx.createRadialGradient(vcx, foot, 1, vcx, foot, 26); g.addColorStop(0, rgbs(col, 0.32 * (0.45 + 0.55 * FE.lt) * pk)); g.addColorStop(1, rgbs(col, 0)); ctx.save(); ctx.translate(0, foot); ctx.scale(1, 0.38); ctx.translate(0, -foot); ctx.fillStyle = g; ctx.fillRect(vcx - 40, foot - 30, 80, 60); ctx.restore(); }
    ctx.save(); ctx.translate(mx, foot); ctx.rotate(sway); ctx.scale(1 + sq * 0.5, 1 - sq); ctx.translate(-mx, -foot);
    kitten(ctx, 'sentado', mx, ky, H, 0, { breathe: pk > 0.5 ? 0 : 1, blink: bliss || rest ? true : undefined, look });
    mmPhones(ctx, mx, ky, H, mmMix(MM_PAUSE, col, pk), pk * FE.env);
    ctx.restore();
    // una nota cada ocho tiempos, hacia arriba y hacia dentro (la esquina redonda no la corta)
    if (!st && pk > 0.05) { const per = 8 * 60 / MM_BPM, q = ((t + per * 0.3) % per) / 1.7; if (q < 1) { ctx.save(); ctx.globalAlpha *= Math.sin(q * Math.PI) * pk; note(ctx, vcx - 8 - q * 10, cyR - 20 - q * 12, 4, rgbs(col)); ctx.restore(); } }
    if (!st && ch < 1) for (let i = 0; i < 3; i++) { const q = clamp((ch - 0.25 - i * 0.08) / 0.6, 0, 1); if (q <= 0 || q >= 1) continue; ctx.save(); ctx.globalAlpha *= Math.sin(q * Math.PI); note(ctx, vcx - 14 + i * 12 + (i - 1) * q * 8, cyR - 16 - q * 16, 3.6, rgbs(col)); ctx.restore(); }
    // título y autor entre la carátula y Michi; al cambiar de canción el viejo sube y el nuevo entra
    const tx = ax + A + TJ.G, tw2 = vcx - W / 2 - TJ.G - tx;
    if (ch < 1 && d.was) { const q = smooth(ch / 0.45), q2 = smooth((ch - 0.2) / 0.45); tjText(ctx, d.was, tx, cyA, tw2, t, 1 - q, -8 * q); tjText(ctx, d, tx, cyA, tw2, t, q2, 8 * (1 - q2)); }
    else tjText(ctx, d, tx, cyA, tw2, t, 1, 0);
    // la barra: tiempos a los lados, del color de la canción; en un video largo se ven las horas
    const py = b.y + TJ.PY, live = !!d.live, pos = d.songPos || 0, len = d.songLen || 1, left = hms(pos), right = live ? 'En vivo' : '-' + hms(Math.max(0, len - pos));
    const lw = numWidth(ctx, left, 11, 500), rw = live ? tw(ctx, right, 11, 600) + 11 : numWidth(ctx, right, 11, 500), side = Math.max(lw, rw, 26);
    num(ctx, left, b.x + P, py, 11, 500, C.text3, 'left');
    if (live) { const on = st ? 1 : 0.55 + 0.45 * Math.cos(t * 3); ctx.fillStyle = `rgba(255,69,58,${on})`; ctx.beginPath(); ctx.arc(b.x + b.w - P - rw + 3, py, 3, 0, 7); ctx.fill(); text(ctx, right, b.x + b.w - P, py, 11, 600, C.text2, 'right'); }
    else num(ctx, right, b.x + b.w - P, py, 11, 500, C.text3, 'right');
    const bx = b.x + P + side + 10, bw = b.w - 2 * (P + side + 10), frac = live ? 1 : clamp(pos / len, 0, 1), fw = bw * frac, sk = clamp(d.scrubK || 0, 0, 1), bh = 4 + 2 * sk;
    d.tjBar = { x: bx - b.x, w: bw, y: TJ.PY };
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; rrect(ctx, bx, py - bh / 2, bw, bh, bh / 2); ctx.fill();
    ctx.save(); rrect(ctx, bx, py - bh / 2, Math.max(bh, fw), bh, bh / 2); ctx.clip();
    const fg = ctx.createLinearGradient(bx, 0, bx + Math.max(1, fw), 0); fg.addColorStop(0, rgbs(mmMix(col, [255, 255, 255], 0.25))); fg.addColorStop(1, rgbs(mmMix(col, [255, 255, 255], 0.7)));
    ctx.fillStyle = pk > 0.01 ? fg : 'rgba(255,255,255,0.6)'; ctx.fillRect(bx, py - bh / 2, fw, bh);
    if (live && !st) { const sx = bx + ((t * 0.35) % 1.3 - 0.15) * bw, g = ctx.createLinearGradient(sx - 40, 0, sx + 40, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(bx, py - bh / 2, bw, bh); }
    ctx.restore();
    // la bolita no late: su luz es la de la canción, quieta
    if (!live) { const kr = 4.5 + 2.5 * sk; ctx.save(); ctx.shadowColor = rgbs(col, 0.5 + 0.5 * FE.lt); ctx.shadowBlur = 6 + 8 * FE.lt; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(bx + fw, py, kr, 0, 7); ctx.fill(); ctx.restore(); }
    tjIcons(ctx, b.x + b.w / 2, b.y + TJ.CY, pk, hov, prs);
  }

  const FIT = {
    pensando: (ctx, d) => FIT_L.pensando(ctx, d).w,
    musica: (ctx, d) => mmClosedW(ctx, d),
    respuesta: (ctx, d) => answerFit(ctx, d).w,
    temporizador: (ctx, d) => FIT_L.temporizador(ctx, d).w,
    actividad: (ctx, d) => FIT_L.actividad(ctx, d).w,
    reunion: (ctx, d) => FIT_L.reunion(ctx, d).w,
    cuenta: (ctx, d) => FIT_L.cuenta(ctx, d).w,
    reposo: (ctx, d) => FIT_L.reposo(ctx, d).w,
    actividadAbierta(ctx, d) {
      const a = d.act || ACT_DEMO;
      return 148 + clamp(Math.max(tw(ctx, a.name || '', 13.5, 600), numWidth(ctx, as8(a.sub || ''), 11.5, 500)) + 8, 192, 236);
    },
    actividadLista(ctx, d) {
      const f = d.fin || FIN_DEMO, bs = ACT_BTN.actividadLista(0, 64, d), right = bs.length ? -bs[bs.length - 1].x : 24;
      return 60 + clamp(Math.max(tw(ctx, f.title || '', 14, 600), tw(ctx, f.sub || '', 11.5, 500)), 102, 200) + 12 + 28 + 14 + right;
    },
    reunionAbierta(ctx, d) {
      const m = d.meet || MEET_DEMO, txt = Math.max(tw(ctx, m.title || '', 14, 600), tw(ctx, m.sub || '', 11.5, 500), numWidth(ctx, as8(m.status || ''), 11.5, 600));
      return 70 + clamp(txt, 120, 210) + (m.join ? 16 + joinW(m, 78) + 14 : 30);
    },
    cuentaAbierta(ctx, d) {
      const c = d.count || COUNT_DEMO;
      return 59 + clamp(Math.max(tw(ctx, c.label || '', 11.5, 500), numWidth(ctx, long(Math.max(600, c.left)), 26, 300)), 76, 170) + GAP + (c.alarm ? 52 : 136);
    },
    cuentaFin(ctx, d) { const c = d.count || COUNT_DEMO; return Math.max(336, 58 + clamp(Math.max(tw(ctx, c.title || '¡Tiempo!', 15, 700), tw(ctx, c.label || '', 11.5, 500)), 70, 170) + 24 + 170); },
    cuentaAviso(ctx, d) { const n = d.note || NOTE_DEMO; return clamp(52 + Math.max(tw(ctx, n.title, 13.5, 600), tw(ctx, n.sub, 11.5, 500)) + (n.done === false ? 28 : 91), 240, 400); },
    rachaAviso(ctx, d) { const g = d.streak || GIT_DEMO, L = nightText(g); return clamp(74 + Math.max(tw(ctx, L.title, 15.5, 600), tw(ctx, L.sub, 12.5, 500)) + (g.days > 0 ? 84 : 36), 280, 420); },
    rachaAbierta(ctx, d) { const g = d.streak || GIT_DEMO; return clamp(28 + Math.max(32 + tw(ctx, String(g.days), 34, 600) + 8 + tw(ctx, dayWord(g.days), 16, 600), tw(ctx, g.sub, 13, 500), tw(ctx, g.last?.title || '', 12.5, 500)) + 26 + heatWidth(g) + 28, 350, 450); },
    commitNuevo(ctx, d) { const m = (d.commit || GIT_DEMO).last || {}; return clamp(74 + Math.max(tw(ctx, m.title || 'Commit guardado', 15.5, 600), tw(ctx, m.repo || '', 12.5, 500) + diffWidth(ctx, m)) + 84, 280, 430); },
    climaAbierto(ctx, d) {
      const w = d.sky || SKY_DEMO, g = dayLine(d), S = SHAPES.climaAbierto; S.h = g ? 90 : 72; S.r = g ? 40 : 36; // con la racha, un renglón más
      const x = CLIMA_X(ctx, w) + 104; // hasta dónde llegan las palabras y lo que ocupa el cielo de Michi
      return Math.max(clamp(x + Math.max(tw(ctx, w.title, 14, 600), tw(ctx, w.sub, 12, 500)), 300, 480), g ? Math.min(x + dayLineW(ctx, g), 520) : 0);
    },
    claude: (ctx, d) => FIT_L.claude(ctx, d).w,
    hecho: (ctx, d) => FIT_L.hecho(ctx, d).w,
    focoVivo(ctx, d) {
      const txt = Math.max(numWidth(ctx, fmt(d.timerLeft || 0), 26, 300), tw(ctx, focoLabel(d), 11.5, 600), numWidth(ctx, '88:88', 26, 300));
      return FOCO.TX + txt + GAP + FOCO.CAT + GAP + FOCO.BR * 4 + FOCO.BG + FOCO.P;
    },
    aviso(ctx, d) {
      const cu = CUE[d.cue || 'caps-on'] || CUE.copy;
      let rw = 0;
      if (Array.isArray(cu[1])) { ctx.font = `600 11px ${FONT}`; cu[1].forEach((k) => { rw += Math.max(20, ctx.measureText(k).width + 12) + 4; }); rw += 8; }
      else rw = cu[1] ? tw(ctx, cu[1], 12.5, 500) + 16 : 0;
      return Math.max(176, 44 + tw(ctx, cu[0], 13, 600) + 20 + rw);
    },
    modoRuido(ctx, d) {
      const m = ANC[d.anc == null ? 1 : d.anc];
      const label = m[0] === 'off' ? 'Control de ruido apagado' : m[1] === 'Cancelación' ? 'Cancelación de ruido' : m[1];
      return Math.max(176, 42 + tw(ctx, label, 13, 600) + GAP + 42);
    },
    audifonos(ctx, d) {
      const txt = Math.max(tw(ctx, d.budsName || 'Tus audífonos', 16, 600), tw(ctx, d.budsText || 'Conectados', 13, 500));
      if (d.budsL == null || d.budsR == null) return clamp(98 + txt + GAP + 60, 300, 380);
      const pct = Math.round(Math.min(d.budsL, d.budsR)) + ' %';
      const right = Math.max(38 + tw(ctx, pct, 17, 600), d.budsCaseKnown !== false ? tw(ctx, 'Estuche ' + d.budsCase + ' %', 11.5, 500) + (d.budsCaseCharging ? 14 : 0) : 0);
      return clamp(98 + txt + GAP * 2 + right + 26, 300, 380);
    },
  };
  // ancho justo para el aviso (null: el de SHAPES)
  function fitWidth(ctx, state, d) {
    const f = FIT[state]; if (!f) return null;
    ctx.save(); const w = Math.ceil(f(ctx, d || {})); ctx.restore();
    return Number.isFinite(w) ? w : null;
  }

  // Medidas de la sección Audífonos (las comparte michi-panel.js para los clics). k: el modo elegido con su resorte.
  function audLayout(W, k) {
    const x = 22, w = W - 44, head = 64, btLabel = 'Bluetooth de Windows';
    const btW = 172, cw = (w - 20) / 3, cy = head + 32, ch = 100, sy = cy + ch + 10, sh = 46, wide = 2.2;
    const grow = [0, 1, 2, 3].map((i) => 1 + (wide - 1) * Math.max(0, 1 - Math.abs(k - i)));
    const unit = w / grow.reduce((a, g) => a + g, 0);
    let px = x; const segs = grow.map((g, i) => { const r = { x: px, y: sy, w: unit * g, h: sh, on: Math.max(0, 1 - Math.abs(k - i)) }; px += r.w; return r; });
    return { x, w, head, btLabel, bt: { x: x + w - btW, y: head - 2, w: btW, h: 28 }, cards: [0, 1, 2].map((i) => ({ x: x + i * (cw + 10), y: cy, w: cw, h: ch })), seg: { x, y: sy, w, h: sh }, segs };
  }

  // ---------- Contenido de cada estado (dibujado en su caja final) ----------
  const CONTENT = {
    reposo(ctx, b, t, d) {
      // la hora a la izquierda, como en los teléfonos, y a la derecha Michi, que vive en el cielo de ahora
      const L = FIT_L.reposo(ctx, d), cy = b.y + b.h / 2, sky = d.sky || null, mx = b.x + L.cat, x1 = b.x + b.w, still = d.still;
      // ¿cambió el tiempo mientras se veía? el decorado de antes baja y sube el nuevo
      const seen = d.restAt != null && t - d.restAt < 0.5 && t >= d.restAt; d.restAt = t;
      if (d.skyKey !== skyKey(sky)) { d.skyWas = d.skyNow; d.skyAt = seen && !still && d.skyKey != null ? t : null; d.skyKey = skyKey(sky); }
      d.skyNow = sky;
      const q = d.skyAt == null ? 1 : clamp((t - d.skyAt) / 0.9, 0, 1), out = 1 - Math.pow(clamp(q / 0.42, 0, 1), 2), come = q < 1 ? easeSpring((q - 0.36) / 0.64) : 1;
      for (const [s, k] of [[q < 1 ? d.skyWas : null, out], [sky, come]]) { const G = s && SKY_GLOW[s.tone]; if (G) ambient(ctx, b, mx + 4, cy + 3, 48, G[0], G[1] * clamp(k, 0, 1) * (still ? 1 : 0.95 + 0.05 * Math.sin(t * 0.8))); }
      const git = d.streak && d.streak.show && d.streak.known !== false, o = { still, rest: clamp(d.eco || 0, 0, 1), star: git };
      if (q < 1) skyScene(ctx, mx, cy, b.h, x1, t, d.skyWas, out, o);
      skyScene(ctx, mx, cy, b.h, x1, t, sky, come, { ...o, wear: q < 1 ? clamp((q - 0.4) / 0.6, 0.01, 1) : 1 });
      // la estrella del día se enciende delante de ti: si el commit llegó con otra tarjeta a la vista, al volver
      if (git) {
        const done = d.streak.today > 0;
        if (d.starOn === false && done && !still) d.starAt = Math.max(t, (d.stateAt == null ? t : d.stateAt) + 0.45);
        d.starOn = done;
        dayStar(ctx, mx + STAR.x, cy + STAR.y, 4.1, t, !done ? 0 : d.starAt == null || still ? 1 : clamp((t - d.starAt) / 0.9, 0, 1), still);
      } else d.starOn = null;
      if (L.clock) text(ctx, d.clock || '7:11', b.x + L.clockX, cy + 0.5, 15, 600, C.text, 'left');
      // la hojita del modo eficiencia: sale al empezar y se va
      if (!(d.eco > 0)) d.ecoAt = null; else if (d.ecoAt == null || d.ecoAt > t) d.ecoAt = t;
      const lk = d.ecoAt == null || d.dots ? 0 : leafK(t - d.ecoAt);
      if (lk > 0.01) ecoLeaf(ctx, b.x + L.free, cy - 0.5, (0.7 + 0.3 * lk) * 0.95, lk);
    },
    // Una descarga, una copia o un comando en marcha: anillo (o la terminal), la hora, Michi y cuánto va
    actividad(ctx, b, t, d) {
      const a = d.act || ACT_DEMO, K = ACT[a.kind] || ACT.task, L = FIT_L.actividad(ctx, d), cy = b.y + b.h / 2, task = a.kind === 'task';
      // terminó y no salió su aviso (No molestar): se queda aquí unos segundos con el check o el signo rojo
      if (a.end === 'ok') check(ctx, b.x + 19, cy, 9, '#30D158', 1, 1.7);
      else if (a.end) failMark(ctx, b.x + 19, cy, 9);
      else if (task && a.frac == null) { edgeLight(ctx, b, t, K.c, d.still); terminalOutline(ctx, b.x + 20, cy, C.text); }
      else { progressRing(ctx, b.x + 19, cy, 8, 2.6, a.frac, rgbs(K.c), d.still ? 0 : t); (ACT_ICON[a.kind] || ACT_ICON.task)(ctx, b.x + 19, cy, task ? 0.95 : 1, C.text, 1.5); }
      if (L.clock) text(ctx, d.clock || '7:11', b.x + L.x, cy + 0.5, 15, 600, C.text, 'left');
      const lk = d.still ? 0 : t % 9;
      if (a.end === 'fail') kitten(ctx, 'acostado', b.x + L.cat, cy + 2, 17, 0, {});
      else if (task && !a.end) kittenLaptop(ctx, b.x + L.cat, cy + 1, 26, d.still ? 0 : t, K.c, 'trabaja');
      else kitten(ctx, 'sentado', b.x + L.cat, cy + 1, 22, 0, { look: lk > 4 && lk < 5.4 ? 1 : lk > 6.2 && lk < 7 ? -1 : 0 });
      num(ctx, a.value || '', b.x + b.w - 15, cy + 0.5, 15, 600, a.end === 'ok' ? '#5BE08A' : a.end ? '#FF6961' : K.t, 'right');
    },
    // La misma al pasar el puntero: qué es, cuánto va, cuánto falta y la ✕
    actividadAbierta(ctx, b, t, d) {
      const a = d.act || ACT_DEMO, K = ACT[a.kind] || ACT.task, cy = b.y + b.h / 2, E = entrance(d, 'actividadAbierta'), task = a.kind === 'task';
      const ki = E.pop(0.1), kt = E.fade(0.18), dy = (1 - kt) * 6, ix = b.x + 34, tx = b.x + 64, bw = b.w - 148;
      if (ki > 0) { ctx.save(); ctx.translate(ix, cy); ctx.scale(ki, ki); ctx.fillStyle = rgbs(K.c, 0.2); ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill(); (ACT_ICON[a.kind] || ACT_ICON.task)(ctx, 0, 0, a.kind === 'copy' ? 2.1 : 2, K.i, 2); ctx.restore(); }
      ctx.save(); ctx.globalAlpha *= kt;
      text(ctx, fit(ctx, a.name || '', bw + 6, 13.5, 600), tx, b.y + 19.5 + dy, 13.5, 600, C.text, 'left');
      text(ctx, fit(ctx, a.sub || '', bw + 8, 11.5, 500), tx, b.y + 35 + dy, 11.5, 500, C.text2, 'left');
      // barra: lo que va; si no se sabe cuánto falta, una luz que la recorre
      const by = b.y + 47, frac = a.frac == null ? null : clamp(a.frac, 0, 1) * E.fade(0.22, 0.5);
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; rrect(ctx, tx, by, bw, 4, 2); ctx.fill();
      ctx.beginPath(); ctx.save(); rrect(ctx, tx, by, bw, 4, 2); ctx.clip(); ctx.fillStyle = rgbs(K.c);
      if (frac != null) { if (frac > 0) { rrect(ctx, tx, by, Math.max(4, bw * frac), 4, 2); ctx.fill(); } }
      else { const sw = bw * 0.34, sx = tx - sw + (bw + sw) * (d.still ? 0.45 : (t / 1.9) % 1), g = ctx.createLinearGradient(sx, 0, sx + sw, 0); g.addColorStop(0, rgbs(K.c, 0)); g.addColorStop(0.5, rgbs(K.c)); g.addColorStop(1, rgbs(K.c, 0)); ctx.fillStyle = g; ctx.fillRect(sx, by, sw, 4); }
      ctx.restore(); ctx.restore();
      const km = E.pop(0.24), bs = ACT_BTN.actividadAbierta(b.w, b.h, d), mx = b.x + b.w - (bs.length ? 66 : 42);
      if (km > 0) { ctx.save(); ctx.globalAlpha *= clamp(km, 0, 1); if (task) kittenLaptop(ctx, mx, cy + 1, 28, d.still ? 0 : t, K.c, 'trabaja'); else kitten(ctx, 'sentado', mx, cy + 1, 22 * (0.85 + 0.15 * clamp(km, 0, 1.1)), 0, { look: d.still ? 0 : (t % 7) > 5 ? -1 : 0 }); ctx.restore(); }
      bs.forEach((r, i) => actButton(ctx, b, r, i, d, E.pop(0.3), 'rgba(255,255,255,0.14)', () => { stroke(ctx, 2.1, C.text); ctx.beginPath(); ctx.moveTo(-4.3, -4.3); ctx.lineTo(4.3, 4.3); ctx.moveTo(4.3, -4.3); ctx.lineTo(-4.3, 4.3); ctx.stroke(); }));
    },
    // La IA sigue respondiendo con la isla cerrada: Michi pensando y la luz de la IA por dentro del borde
    pensando(ctx, b, t, d) {
      let a = d.bg || BG_DEMO;
      if (d.liveFor === 'respuesta' && a.phase === 'ready') a = { ...a, phase: 'writing' }; // se está yendo para dejar paso al aviso: que no cambie de palabra al irse
      const cy = b.y + b.h / 2, L = FIT_L.pensando(ctx, d), busy = a.phase === 'thinking' || a.phase === 'writing', st = d.still ? 0 : t;
      if ((d.bgGlow == null ? 1 : d.bgGlow) > 0.01) edgeGlow(ctx, b, d, st, 0.8 * (d.bgGlow == null ? 1 : d.bgGlow), 0.34);
      if (a.phase === 'error') warnDot(ctx, b.x + 20, cy, 7.5); else bgMark(ctx, b.x + 20, cy, 7.5, a.model);
      if (busy) heyStatus(ctx, (BG_WORDS[a.phase] || BG_WORDS.writing), b.x + 34, cy + 0.5, st, !d.still, 'left', 13); else text(ctx, (BG_WORDS[a.phase] || BG_WORDS.writing), b.x + 34, cy + 0.5, 13, 500, C.text, 'left');
      if (busy) thinkingCat(ctx, b.x + L.cat, cy + 1, 22, st, a.model, d.still);
      else kitten(ctx, a.phase === 'error' ? 'acostado' : 'sentado', b.x + L.cat + 2, cy + (a.phase === 'error' ? 3 : 1), a.phase === 'error' ? 15 : 22, 0, { look: d.still ? 0 : (t % 5) > 3.8 ? -1 : 0 });
    },
    // …y con el puntero encima: qué preguntaste, lo último que escribió y el botón de detener
    pensandoAbierta(ctx, b, t, d) {
      const a = d.bg || BG_DEMO, cy = b.y + b.h / 2, E = entrance(d, 'pensandoAbierta'), st = d.still ? 0 : t, r = ACT_BTN.pensandoAbierta(b.w, b.h)[0], room = r.x - 66 - 12;
      edgeGlow(ctx, b, d, st, 0.8, 0.42);
      const ki = E.pop(0.04); if (ki > 0) { ctx.save(); ctx.globalAlpha *= clamp(ki, 0, 1); thinkingCat(ctx, b.x + 34, cy + 1, 30 * (0.8 + 0.2 * ki), st, a.model, d.still); ctx.restore(); }
      const kt = E.fade(0.12), dy = (1 - kt) * 5;
      ctx.save(); ctx.globalAlpha *= kt;
      text(ctx, fit(ctx, a.prompt, room, 14, 600), b.x + 66, b.y + 23.5 + dy, 14, 600, C.text, 'left');
      const says = a.phase === 'writing' && a.text;
      if (says) { // el final de lo que lleva escrito: lo nuevo entra por la derecha
        ctx.save(); ctx.beginPath(); ctx.rect(b.x + 66, b.y + 32, room, 22); ctx.clip();
        const over = Math.max(0, tw(ctx, a.text, 12.5, 450) - room);
        text(ctx, a.text, b.x + 66 - over, b.y + 43 + dy, 12.5, 450, 'rgba(255,255,255,0.72)', 'left');
        if (over > 0) { const g = ctx.createLinearGradient(b.x + 66, 0, b.x + 88, 0); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(b.x + 66, b.y + 33, 22, 20); }
        ctx.restore();
      } else heyStatus(ctx, `${a.model || 'Michi'} está pensando · ${a.secs} s`, b.x + 66, b.y + 43 + dy, st, !d.still, 'left', 12.5);
      ctx.restore();
      actButton(ctx, b, r, 0, d, E.pop(0.2), 'rgba(255,255,255,0.14)', () => { ctx.fillStyle = '#fff'; rrect(ctx, -4.6, -4.6, 9.2, 9.2, 2.2); ctx.fill(); });
    },
    // Ya respondió (o no pudo): Michi salta, el comienzo de la respuesta entra naciendo del color de la IA y un botón
    respuesta(ctx, b, t, d) {
      const a = d.bg || BG_DEMO, cy = b.y + b.h / 2, E = entrance(d, 'respuesta'), L = answerFit(ctx, d), bad = a.phase === 'error', mc = BG_INK[a.model] || BG_INK.Gemini;
      SHAPES.respuesta.h = L.h;
      if (!bad && !d.still && a.fresh !== false) edgeGlow(ctx, b, d, t, 0.9 * glowEnv(E.lt, 0, 0.35, 1.5, 1), 0.5); // una vuelta de luz y se apaga
      const ki = E.pop(0.06), mx = b.x + 36;
      if (ki > 0) { ctx.save(); ctx.globalAlpha *= clamp(ki, 0, 1);
        if (bad) { kitten(ctx, 'acostado', mx, cy + 4, 20, 0, { look: d.still ? 0 : (t % 6) > 4.6 ? 1 : 0 }); warnDot(ctx, mx + 15, cy - 11, 6.5); }
        else { michiHop(ctx, 'sentado', mx, cy + 1, 32, d.still ? 1 : (E.lt - 0.3) / 0.7); if (!d.still) burst(ctx, mx, cy - 6, 32, (E.lt - 0.5) / 0.9, rgbs(mc)); const kb = E.pop(0.34); if (kb > 0) { ctx.save(); ctx.translate(mx + 14, cy + 12); ctx.scale(kb, kb); ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(0, 0, 8.6, 0, Math.PI * 2); ctx.fill(); bgMark(ctx, 0, 0, 6.6, a.model); ctx.restore(); } }
        ctx.restore(); }
      const kt = E.fade(0.14), top = cy - (L.lines.length > 1 ? 21 : 10), dy = (1 - kt) * 6;
      ctx.save(); ctx.globalAlpha *= kt; text(ctx, fit(ctx, a.title || '', L.tx, 13.5, 600), b.x + BG_X, top + dy, 13.5, 600, C.text, 'left'); ctx.restore();
      let n = 0; const shown = (E.lt - 0.26) * 110;
      ctx.save(); ctx.font = `450 13px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      L.lines.forEach((line, li) => {
        const y = top + 20 + li * 18, chars = Array.from(line);
        if (shown >= n + chars.length + 14) { ctx.fillStyle = 'rgba(255,255,255,0.72)'; ctx.fillText(line, b.x + BG_X, y); n += chars.length; return; }
        let x = b.x + BG_X;
        for (const ch of chars) {
          const m = clamp((shown - n) / 14, 0, 1); n += 1;
          if (m > 0) { ctx.fillStyle = `rgba(${mc.map((v) => Math.round(lerp(bad ? 255 : v, 255, m))).join(',')},${0.72 * Math.min(1, m * 3)})`; ctx.fillText(ch, x, y); }
          x += ctx.measureText(ch).width;
        }
      });
      ctx.restore();
      ACT_BTN.respuesta(b.w, b.h, d).forEach((r, i) => pillButton(ctx, b, r, i, d, E.pop(0.3), r.label, r.main ? '#fff' : '#2A2A2D', r.main ? '#000' : C.text));
    },
    // Terminó (Michi salta) o falló (se tumba): qué fue y el botón que lo abre
    actividadLista(ctx, b, t, d) {
      const f = d.fin || FIN_DEMO, cy = b.y + b.h / 2, E = entrance(d, 'actividadLista'), bs = ACT_BTN.actividadLista(b.w, b.h, d), end = bs.length ? bs[bs.length - 1].x : b.w - 24;
      const ki = E.pop(0.08), kt = E.fade(0.18), dy = (1 - kt) * 6, mx = b.x + end - 14 - 14, tw0 = end - 14 - 28 - 12 - 60 + 4;
      if (ki > 0) { ctx.save(); ctx.translate(b.x + 34, cy); ctx.scale(ki, ki); if (f.ok) check(ctx, 0, 0, 15, '#30D158', E.fade(0.24, 0.35), 2.3);
        else failMark(ctx, 0, 0, 15); ctx.restore(); }
      ctx.save(); ctx.globalAlpha *= kt;
      text(ctx, fit(ctx, f.title || '', tw0, 14, 600), b.x + 60, b.y + 24 + dy, 14, 600, C.text, 'left');
      text(ctx, fit(ctx, f.sub || '', tw0, 11.5, 500), b.x + 60, b.y + 43 + dy, 11.5, 500, C.text2, 'left'); ctx.restore();
      const km = E.pop(0.2);
      if (km > 0) { ctx.save(); ctx.globalAlpha *= clamp(km, 0, 1);
        if (f.ok) { michiHop(ctx, 'sentado', mx, cy + 3, 24, clamp((E.lt - 0.35) / 0.7, 0, 1) < 1 ? (E.lt - 0.35) / 0.7 : (E.lt - 1.25) / 0.7); burst(ctx, mx, cy - 2, 26, (E.lt - 0.5) / 0.9, '#30D158'); }
        else kitten(ctx, 'acostado', mx, cy + 5, 17, 0, { look: d.still ? 0 : (t % 6) > 4.6 ? 1 : 0 });
        ctx.restore(); }
      bs.forEach((r, i) => {
        const k = E.pop(0.3 + i * 0.06);
        if (r.icon) actButton(ctx, b, r, i, d, k, 'rgba(255,255,255,0.14)', () => ACT_ICON.copy(ctx, 0, 0, 1.55, 'rgba(255,255,255,0.86)'));
        else pillButton(ctx, b, r, i, d, k, r.label, r.main ? '#fff' : '#2A2A2D', r.main ? '#000' : C.text);
      });
    },
    // Próxima reunión: la cámara del color de la app y cuánto falta; en el último minuto late; ya empezada, «Unirse»
    reunion(ctx, b, t, d) {
      const m = d.meet || MEET_DEMO, L = FIT_L.reunion(ctx, d), cy = b.y + b.h / 2, on = m.phase === 'on' && m.join, wave = !d.still && t % 6 < 1.8;
      ctx.fillStyle = rgbs(m.c, 0.24); ctx.beginPath(); ctx.arc(b.x + 19, cy, 11, 0, Math.PI * 2); ctx.fill(); meetGlyph(ctx, b.x + 19, cy, 1, m);
      if (L.clock) text(ctx, d.clock || '7:11', b.x + L.x, cy + 0.5, 15, 600, C.text, 'left');
      kitten(ctx, on ? 'saludando' : 'sentado', b.x + L.cat, cy + 1, 22, 0, on ? { tilt: wave ? Math.sin(t * 9) * 0.07 : 0 } : { look: d.still ? 0 : (t % 8) > 5 && (t % 8) < 6.4 ? 1 : 0 });
      if (on) { pillButton(ctx, b, ACT_BTN.reunion(b.w, b.h, d)[0], 0, d, 1, m.label || 'Unirse', rgbs(m.c), '#fff', 12.5); return; }
      const last = m.phase === 'last';
      ctx.save(); if (last && !d.still) ctx.globalAlpha *= 0.62 + 0.38 * (0.5 + 0.5 * Math.cos(t * Math.PI * 2));
      num(ctx, m.value, b.x + b.w - 15, cy + 0.5, 14, 600, last ? '#FF9F0A' : rgbs(m.t || m.c), 'right'); ctx.restore();
    },
    reunionAbierta(ctx, b, t, d) {
      const m = d.meet || MEET_DEMO, cy = b.y + b.h / 2, E = entrance(d, 'reunionAbierta'), ki = E.pop(0.1), kt = E.fade(0.18), dy = (1 - kt) * 6, bs = ACT_BTN.reunionAbierta(b.w, b.h, d), tx = b.x + 70;
      const tw0 = b.w - 70 - (bs.length ? 30 + joinW(m, 78) : 30) + 4;
      if (m.now) sideGlow(ctx, b, b.x + 36, m.c, 0.34 * E.fade(0.05, 0.6) * (d.still ? 1 : 0.86 + 0.14 * Math.sin(t * 2.4)));
      if (ki > 0) { ctx.save(); ctx.translate(b.x + 36, cy); ctx.scale(ki, ki); ctx.fillStyle = rgbs(m.c, m.now ? 0.3 : 0.22); rrect(ctx, -22, -22, 44, 44, 13); ctx.fill(); meetGlyph(ctx, 0, 0, 1.82, m); ctx.restore(); }
      ctx.save(); ctx.globalAlpha *= kt;
      text(ctx, fit(ctx, m.title || '', tw0, 14, 600), tx, b.y + 23.7 + dy, 14, 600, C.text, 'left');
      text(ctx, fit(ctx, m.sub || '', tw0, 11.5, 500), tx, b.y + 41.8 + dy, 11.5, 500, C.text2, 'left');
      (m.phase === 'last' ? num : text)(ctx, m.status || '', tx, b.y + 59 + dy, 11.5, 600, m.phase === 'last' ? '#FF9F0A' : rgbs(m.now ? m.t2 || m.c : m.t || m.c), 'left'); ctx.restore();
      bs.forEach((r, i) => pillButton(ctx, b, r, i, d, E.pop(0.28), m.label || 'Unirse', rgbs(m.c), '#fff', 13));
    },
    // Temporizador o alarma: el anillo turquesa con su reloj de arena
    cuenta(ctx, b, t, d) {
      const c = d.count || COUNT_DEMO, L = FIT_L.cuenta(ctx, d), cy = b.y + b.h / 2, tl = t % 10;
      progressRing(ctx, b.x + 19, cy, 8, 2.6, c.frac, rgbs(TEAL, c.paused ? 0.5 : 1), 0); hourglass(ctx, b.x + 19, cy, 0.64, C.text, 1.45);
      if (L.clock) text(ctx, d.clock || '7:11', b.x + L.x, cy + 0.5, 15, 600, C.text, 'left');
      if (c.paused) kitten(ctx, 'acostado', b.x + L.cat, cy + 2, 18, 0, { flip: true }); else kitten(ctx, 'sentado', b.x + L.cat, cy + 1, 22, 0, { look: d.still ? 0 : tl > 6 && tl < 7.4 ? 1 : tl > 8.2 && tl < 9 ? -1 : 0 });
      const hot = !c.paused && c.left <= 10 && !d.still ? 0.62 + 0.38 * (0.5 + 0.5 * Math.cos(t * Math.PI * 2)) : 1;
      num(ctx, long(c.left), b.x + b.w - 15, cy + 0.5, 15, 600, c.paused ? C.text2 : rgbs(TEAL, hot), 'right');
    },
    cuentaAbierta(ctx, b, t, d) {
      const c = d.count || COUNT_DEMO, cy = b.y + b.h / 2, E = entrance(d, 'cuentaAbierta'), kr = E.pop(0.12), kt = E.fade(0.2), dy = (1 - kt) * 6, bs = ACT_BTN.cuentaAbierta(b.w, b.h, d);
      if (kr > 0) { ctx.save(); ctx.globalAlpha *= clamp(kr, 0, 1); progressRing(ctx, b.x + 30, cy, 17 * (0.8 + 0.2 * clamp(kr, 0, 1.1)), 4, c.frac * E.fade(0.12, 0.5), rgbs(TEAL, c.paused ? 0.5 : 1), 0); ctx.restore(); }
      ctx.save(); ctx.globalAlpha *= kt;
      text(ctx, fit(ctx, c.label || '', b.w - 59 - (bs.length > 1 ? 144 : 60), 11.5, 500), b.x + 59, b.y + 20 + dy, 11.5, 500, C.text2, 'left');
      num(ctx, long(c.left), b.x + 58, b.y + 40 + dy, 26, 300, rgbs(TEAL, c.paused ? 0.55 : 1), 'left'); ctx.restore();
      bs.forEach((r, i) => {
        const k = E.pop(0.24 + i * 0.06);
        if (r.id === 'more') pillButton(ctx, b, r, i, d, k, '+1', 'rgba(255,255,255,0.14)', C.text, 13);
        else if (r.id === 'pause') actButton(ctx, b, r, i, d, k, rgbs(TEAL, 0.22), () => {
          ctx.fillStyle = rgbs(TEAL);
          if (c.paused) { ctx.beginPath(); ctx.moveTo(-3.6, -6.4); ctx.lineTo(6.6, 0); ctx.lineTo(-3.6, 6.4); ctx.closePath(); ctx.fill(); }
          else { rrect(ctx, -5.1, -6.4, 3.6, 12.8, 1.6); ctx.fill(); rrect(ctx, 1.5, -6.4, 3.6, 12.8, 1.6); ctx.fill(); }
        });
        else actButton(ctx, b, r, i, d, k, 'rgba(255,255,255,0.16)', () => { ctx.fillStyle = '#FF453A'; rrect(ctx, -4.5, -4.5, 9, 9, 2); ctx.fill(); });
      });
    },
    // Llegó a cero: brillo turquesa y la isla vibra (michi-lienzo.js) hasta que la tocas
    cuentaFin(ctx, b, t, d) {
      const c = d.count || COUNT_DEMO, cy = b.y + b.h / 2, E = entrance(d, 'cuentaFin'), kr = E.pop(0.08), kt = E.fade(0.16), dy = (1 - kt) * 6, bs = ACT_BTN.cuentaFin(b.w, b.h, d);
      sideGlow(ctx, b, b.x + 30, TEAL, 0.32 * E.fade(0.02, 0.5) * (d.still ? 1 : 0.8 + 0.2 * Math.cos(t * 3.4)));
      // el reloj de arena se sacude al compás del timbre y de la vibración (cada 1,6 s)
      const beat = d.liveT == null ? t : E.lt;
      if (kr > 0) { ctx.save(); ctx.translate(b.x + 30, cy); ctx.scale(kr, kr); progressRing(ctx, 0, 0, 17, 4, 1, rgbs(TEAL), 0); if (!d.still && !c.quiet) ctx.rotate(Math.sin(beat * 9) * 0.12 * (beat % 1.6 < 0.7 ? 1 : 0)); hourglass(ctx, 0, 0, 1.12, C.text, 1.8); ctx.restore(); }
      ctx.save(); ctx.globalAlpha *= kt;
      text(ctx, c.title || '¡Tiempo!', b.x + 58, b.y + 23.5 + dy, 15, 700, C.text, 'left');
      text(ctx, fit(ctx, c.label || '', b.w - 58 - 178, 11.5, 500), b.x + 58, b.y + 42.8 + dy, 11.5, 500, C.text2, 'left'); ctx.restore();
      bs.forEach((r, i) => pillButton(ctx, b, r, i, d, E.pop(0.26 + i * 0.07), i ? 'Listo' : c.again || 'Repetir', i ? '#fff' : '#2A2A2D', i ? '#000' : C.text, 13));
    },
    // Al pedirlo: qué entendió y a qué hora avisa
    cuentaAviso(ctx, b, t, d) {
      const n = d.note || NOTE_DEMO, cy = b.y + b.h / 2, E = entrance(d, 'cuentaAviso'), ki = E.pop(0.08), kt = E.fade(0.16), dy = (1 - kt) * 5, kc = E.pop(0.34), room = b.w - 52 - (n.done === false ? 20 : 46);
      if (ki > 0) { ctx.save(); ctx.translate(b.x + 28, cy); ctx.scale(ki, ki); ctx.fillStyle = rgbs(TEAL, 0.2); ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill(); ctx.rotate((1 - E.fade(0.2, 0.7)) * -Math.PI); hourglass(ctx, 0, 0, 1, rgbs(TEAL), 1.55); ctx.restore(); }
      ctx.save(); ctx.globalAlpha *= kt;
      text(ctx, fit(ctx, n.title, room, 13.5, 600), b.x + 52, b.y + 21 + dy, 13.5, 600, C.text, 'left');
      text(ctx, fit(ctx, n.sub, room, 11.5, 500), b.x + 52, b.y + 38 + dy, 11.5, 500, C.text2, 'left'); ctx.restore();
      // sin check si lo que contesta es que no se pudo
      if (kc > 0 && n.done !== false) { ctx.save(); ctx.translate(b.x + b.w - 26, cy); ctx.scale(kc, kc); check(ctx, 0, 0, 11, '#30D158', E.fade(0.44, 0.3), 2.2); ctx.restore(); }
    },
    // De noche, si hoy todavía no hubo commit: la llama dentro de lo que queda de día
    rachaAviso(ctx, b, t, d) {
      const g = d.streak || GIT_DEMO, cy = b.y + b.h / 2, E = entrance(d, 'rachaAviso'), T = nightText(g), ki = E.pop(0.06, 0.6), kn = E.fade(0.42), x = b.x + 36, R = 22, breath = d.still ? 0.5 : 0.5 + 0.5 * Math.sin(t * 2.1);
      ambient(ctx, b, x, cy + 4, 150, [255, 122, 26], (0.24 + 0.08 * breath) * E.fade(0.1, 0.7));
      if (ki > 0) {
        ctx.save(); ctx.globalAlpha *= clamp(ki, 0, 1); ctx.translate(x, cy); ctx.scale(0.7 + 0.3 * ki, 0.7 + 0.3 * ki);
        const span = Math.PI * 2 * clamp(g.leftFrac * E.fade(0.2, 1), 0.012, 1), c = ctx.createConicGradient(-Math.PI / 2 - 0.12, 0, 0); c.addColorStop(0, '#FFB21E'); c.addColorStop(clamp(span / 6.283 + 0.04, 0.05, 0.98), '#FF453A'); c.addColorStop(1, '#FFB21E');
        stroke(ctx, 3.2, 'rgba(255,255,255,0.13)'); ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke(); ctx.strokeStyle = c; ctx.beginPath(); ctx.arc(0, 0, R, -Math.PI / 2, -Math.PI / 2 + span); ctx.stroke();
        flame(ctx, 0, -0.5, 24, d.still ? 0 : t, true); ctx.restore();
      }
      wipeText(ctx, T.title, b.x + 74, b.y + 27, 15.5, 600, [255, 255, 255], 1, d.still ? 1 : (E.lt - 0.16) / 0.55); wipeText(ctx, T.sub, b.x + 74, b.y + 47.5, 12.5, 500, [255, 255, 255], 0.6, d.still ? 1 : (E.lt - 0.26) / 0.55);
      if (g.days > 0) { ctx.save(); ctx.globalAlpha *= kn; countBlock(ctx, b.x + b.w - 40, cy, g.days, dayWord(g.days), 1); ctx.restore(); }
    },
    // El puntero sobre el cuadrito: la racha, lo último que hiciste y tus últimas semanas
    rachaAbierta(ctx, b, t, d) {
      const g = d.streak || GIT_DEMO, E = entrance(d, 'rachaAbierta'), kf = E.pop(0.06, 0.55), kt = E.fade(0.1), x = b.x + 28, gx = b.x + b.w - 28 - heatWidth(g), room = gx - 26 - x, lit = g.today > 0, y = b.y + 35;
      if (lit) ambient(ctx, b, x + 10, y, 130, [255, 122, 26], 0.22 * E.fade(0.1, 0.7) * (d.still ? 0.85 : 0.85 + 0.15 * Math.sin(t * 2.1)));
      if (kf > 0) { ctx.save(); ctx.globalAlpha *= clamp(kf, 0, 1); flame(ctx, x + 10.5, y - 0.5, 27 * (0.7 + 0.3 * kf), d.still ? 0 : t, lit); ctx.restore(); }
      ctx.save(); ctx.globalAlpha *= kt; const up = d.still ? 1 : E.fade(0.08, 0.8), n = Math.round(g.days * up), w = tw(ctx, String(g.days), 34, 600); text(ctx, String(n), x + 31, y + 0.5, 34, 600, C.text, 'left'); text(ctx, dayWord(g.days), x + 31 + w + 7, y + 6.6, 16, 600, C.text2, 'left'); ctx.restore();
      wipeText(ctx, fit(ctx, g.sub, room, 13, 500), x, b.y + 69, 13, 500, [255, 255, 255], 0.95, d.still ? 1 : (E.lt - 0.18) / 0.5);
      if (g.last?.title) wipeText(ctx, fit(ctx, g.last.title, room, 12.5, 500), x, b.y + 88.5, 12.5, 500, [255, 255, 255], 0.56, d.still ? 1 : (E.lt - 0.26) / 0.5);
      heatGrid(ctx, gx, b.y + (b.h - 7 * HEAT_S - 6 * HEAT_G) / 2, g, E.lt, t, d.still);
    },
    // Acabas de hacer un commit: una onda recorre la isla y queda su mensaje, dónde y cuántas líneas; a la derecha, la racha
    // (el primero del día) o los de hoy
    commitNuevo(ctx, b, t, d) {
      const g = d.commit || GIT_DEMO, m = g.last || {}, cy = b.y + b.h / 2, E = entrance(d, 'commitNuevo'), ki = E.pop(0.04, 0.6), kn = E.fade(0.36), x = b.x + 74, room = b.w - 74 - 78, ix = b.x + 36, beat = clamp(1 - Math.abs(E.lt - 0.75) / 0.45, 0, 1);
      ambient(ctx, b, ix, cy, 170, [48, 209, 88], (0.2 + 0.22 * smooth(beat)) * E.fade(0.15, 0.5));
      if (!d.still && E.lt < 1.8) commitWave(ctx, b, ix, cy, E.lt - 0.5, [[x, x + Math.min(room, tw(ctx, m.title || '', 15.5, 600)), b.y + 27, 10], [x, x + Math.min(room, tw(ctx, m.repo || '', 12.5, 500) + diffWidth(ctx, m)), b.y + 47.5, 8], [b.x + b.w - 58, b.x + b.w - 22, cy, 22]]);
      // el logo llega a media luz y se enciende al salir la onda
      if (ki > 0) { ctx.save(); ctx.globalAlpha *= clamp(ki * 1.4, 0, 1) * (d.still ? 1 : 0.62 + 0.38 * smooth((E.lt - 0.38) / 0.24)); githubMark(ctx, ix, cy, 46 * (0.6 + 0.4 * ki) * (1 + 0.06 * Math.sin(beat * Math.PI / 2))); ctx.restore(); }
      wipeText(ctx, fit(ctx, m.title || 'Commit guardado', room, 15.5, 600), x, b.y + 27, 15.5, 600, [255, 255, 255], 1, d.still ? 1 : (E.lt - 0.18) / 0.55);
      const repo = fit(ctx, m.repo || '', room - diffWidth(ctx, m), 12.5, 500), k2 = d.still ? 1 : (E.lt - 0.28) / 0.55; let at = x + tw(ctx, repo, 12.5, 500);
      wipeText(ctx, repo, x, b.y + 47.5, 12.5, 500, [255, 255, 255], 0.6, k2);
      ctx.save(); ctx.globalAlpha *= clamp(k2 * 1.6 - 0.6, 0, 1); for (const [part, col] of diffParts(m)) { text(ctx, part, at + 7, b.y + 47.5, 12.5, 500, col, 'left'); at += 7 + tw(ctx, part, 12.5, 500); } ctx.restore();
      const n = g.first ? g.days : g.today;
      ctx.save(); ctx.globalAlpha *= kn; countBlock(ctx, b.x + b.w - 40, cy, n, g.first ? dayWord(n) : 'hoy', d.still ? 1 : clamp((E.lt - 0.72) / 0.5, 0, 1), n > 1 ? n - 1 : null); ctx.restore();
    },
    // El puntero sobre la isla en reposo: el tiempo que hace, el cielo de Michi más grande y si hoy ya hay commit
    climaAbierto(ctx, b, t, d) {
      const w = d.sky || SKY_DEMO, g = dayLine(d), cy = b.y + b.h / 2, E = entrance(d, 'climaAbierto'), km = E.pop(0.06, 0.6), x = CLIMA_X(ctx, w), mx = b.x + b.w - 54, room = b.w - x - 96, L = SKY_LIGHT[w.tone] || SKY_LIGHT.nubes, top = g ? b.y + 34 : cy;
      // la luz del cielo de ahora: azul si llueve, cálida con sol, violeta de noche
      const on = E.fade(0.04, 0.7);
      ambient(ctx, b, mx, cy + 4, 170, L.c, L.a * on * (d.still ? 0.9 : 0.9 + 0.1 * Math.sin(t * 1.3)));
      if (km > 0) {
        const z = 1.62 * (0.72 + 0.28 * km);
        ctx.save(); ctx.globalAlpha *= clamp(km * 1.6, 0, 1); ctx.translate(mx, cy); ctx.scale(z, z);
        skyScene(ctx, 0, 0, b.h / z, 54 / z, t, d.sky || w, 1, { still: d.still, star: true });
        ctx.restore();
      }
      wipeText(ctx, w.temp || '', b.x + 24, cy + 1.3, 30, 300, [255, 255, 255], 1, d.still ? 1 : (E.lt - 0.06) / 0.5);
      wipeText(ctx, fit(ctx, w.title || '', room, 14, 600), b.x + x, top - 9, 14, 600, [255, 255, 255], 1, d.still ? 1 : (E.lt - 0.14) / 0.5);
      wipeText(ctx, fit(ctx, w.sub || '', room, 12, 500), b.x + x, top + 10.5, 12, 500, [255, 255, 255], 0.6, d.still ? 1 : (E.lt - 0.22) / 0.5);
      if (!g) return;
      // el commit de hoy, con la misma estrella de la isla cerrada; al tocarlo se abre la racha con sus semanas
      const y = b.y + b.h - 24.5, k = d.still ? 1 : (E.lt - 0.3) / 0.5, h = clamp((d.hov || {})['c:0'] || 0, 0, 1); d.dayX = x; d.dayW = Math.min(room, dayLineW(ctx, g));
      ctx.save(); ctx.globalAlpha *= clamp(k * 2, 0, 1);
      if (g.state === 'nose') warnDot(ctx, b.x + x + 4.5, y, 5); else dayStar(ctx, b.x + x + 5, y - 0.5, 5.4, t, g.state === 'si' ? 1 : 0, true);
      ctx.restore();
      const main = fit(ctx, g.main, room - DAY_X, 12, 600), tx = b.x + x + DAY_X, mw = tw(ctx, main, 12, 600); let end = tx + mw;
      wipeText(ctx, main, tx, y, 12, 600, [255, 255, 255], 0.95, k);
      if (g.rest) { const r = fit(ctx, ` · ${g.rest}`, Math.max(0, room - DAY_X - mw - 14), 12, 500); wipeText(ctx, r, end, y, 12, 500, [255, 255, 255], 0.6, k); end += tw(ctx, r, 12, 500); }
      if (g.state !== 'nose' && k > 0) { ctx.save(); ctx.globalAlpha *= clamp(k, 0, 1) * (0.45 + 0.5 * h); stroke(ctx, 1.5, '#fff'); const cx = end + 8 + 1.5 * h; ctx.beginPath(); ctx.moveTo(cx - 1.8, y - 3.4); ctx.lineTo(cx + 1.8, y); ctx.lineTo(cx - 1.8, y + 3.4); ctx.stroke(); ctx.restore(); }
    },
    // Michi con música, «Calma»: solo Michi lleva el ritmo (más arriba, mmClosed)
    musica(ctx, b, t, d) { mmClosed(ctx, b, t, d); },
    // Focus abierto como Actividad en vivo: anillo a la izquierda, etiqueta y tiempo, Michi y los botones a la derecha.
    // Las partes entran escalonadas con un pequeño rebote (d.liveT: segundos desde que se abrió).
    focoVivo(ctx, b, t, d) {
      const lt = d.liveT == null || (d.liveFor && d.liveFor !== 'focoVivo') ? 9 : d.liveT;
      const pop = (dl, dur) => { const x = clamp((lt - dl) / dur, 0, 1); return x <= 0 ? 0 : 1 - Math.exp(-6 * x) * Math.cos(9 * x); };
      const fade = (dl, dur) => easeOut(clamp((lt - dl) / dur, 0, 1));
      const acc = d.timerBreak ? '#30D158' : '#FF9F0A', paused = !!d.timerPaused, cy = b.y + b.h / 2, L = FOCO, BR = L.BR;
      // anillo limpio
      const kr = pop(0.12, 0.45), R = L.R * (0.8 + 0.2 * clamp(kr, 0, 1.1)), rx = b.x + L.P + L.R;
      if (kr > 0) {
        ctx.save(); ctx.globalAlpha *= clamp(kr, 0, 1);
        stroke(ctx, 4, 'rgba(255,255,255,0.1)'); ctx.beginPath(); ctx.arc(rx, cy, R, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha *= paused ? 0.5 : 1; stroke(ctx, 4, acc); ctx.lineCap = 'round';
        const fr = clamp(d.timerFrac || 0, 0, 1) * fade(0.12, 0.5);
        if (fr > 0.002) { ctx.beginPath(); ctx.arc(rx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * fr); ctx.stroke(); }
        ctx.restore();
      }
      // etiqueta y tiempo
      const kt = fade(0.2, 0.3), tx = b.x + L.TX, dy = (1 - kt) * 6;
      if (kt > 0) {
        ctx.save(); ctx.globalAlpha *= kt;
        text(ctx, focoLabel(d), tx, cy - 12 + dy, 11.5, 600, 'rgba(235,235,245,0.6)', 'left');
        ctx.globalAlpha *= paused ? 0.55 : 1;
        num(ctx, fmt(d.timerLeft || 0).padStart(5, '0'), tx - 1, cy + 8 + dy, 26, 300, acc, 'left');
        ctx.restore();
      }
      // botones: Pausar/Reanudar (color) y Terminar (gris con cuadrado rojo), mismo tamaño siempre
      const b2x = b.x + b.w - L.P - BR, b1x = b2x - BR * 2 - L.BG;
      const hov = d.hov || {}, prs = d.prs || {};
      const btn = (bx, k, bg, key, glyph) => {
        if (k <= 0) return;
        const h = clamp(hov[key] || 0, 0, 1), pr = clamp(prs[key] || 0, 0, 1), s = clamp(k, 0, 1.2) * (1 - 0.1 * pr) * (1 + 0.05 * h);
        ctx.save(); ctx.translate(bx, cy); ctx.scale(s, s); ctx.globalAlpha *= clamp(k * 1.4, 0, 1);
        ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(0, 0, BR, 0, Math.PI * 2); ctx.fill();
        if (h > 0) { ctx.fillStyle = `rgba(255,255,255,${0.1 * h})`; ctx.beginPath(); ctx.arc(0, 0, BR, 0, Math.PI * 2); ctx.fill(); }
        ctx.scale(BR / 19, BR / 19); glyph(); ctx.restore();
      };
      const sw = clamp(d.swapK == null ? (paused ? 1 : 0) : d.swapK, 0, 1);
      btn(b1x, pop(0.28, 0.45), d.timerBreak ? 'rgba(48,209,88,0.22)' : 'rgba(255,159,10,0.24)', 'c:0', () => {
        const ga = ctx.globalAlpha;
        ctx.globalAlpha = ga * (1 - sw); ctx.fillStyle = acc; rrect(ctx, -5.3, -6.6, 3.8, 13.2, 1.6); ctx.fill(); rrect(ctx, 1.5, -6.6, 3.8, 13.2, 1.6); ctx.fill();
        ctx.globalAlpha = ga * sw; ctx.beginPath(); ctx.moveTo(-3.7, -6.6); ctx.lineTo(7, 0); ctx.lineTo(-3.7, 6.6); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = ga;
      });
      btn(b2x, pop(0.36, 0.45), 'rgba(255,255,255,0.16)', 'c:1', () => { ctx.fillStyle = '#FF453A'; rrect(ctx, -4.8, -4.8, 9.6, 9.6, 2.1); ctx.fill(); });
      // Michi pequeño en el hueco entre el tiempo y los botones, siempre en la misma pose
      const km = pop(0.24, 0.45);
      if (km > 0) { ctx.save(); ctx.globalAlpha *= clamp(km, 0, 1) * (paused ? 0.6 : 1); michiFocus(ctx, b1x - BR - L.G - L.CAT / 2, cy + 2, L.CAT * (0.85 + 0.15 * clamp(km, 0, 1.1)), t, 'focus'); ctx.restore(); }
    },
    // Focus cerrado: anillo, la hora, Michi y lo que falta (la isla mide lo justo, FIT.temporizador)
    temporizador(ctx, b, t, d) {
      const cy = b.y + b.h / 2, L = FIT_L.temporizador(ctx, d);
      ring(ctx, b.x + 19, cy, 8, d.timerFrac, d.timerBreak ? C.green : C.orange, 2.6);
      if (L.clock) text(ctx, d.clock || '7:11', b.x + 36, cy + 0.5, 15, 600, C.text, 'left');
      michiFocus(ctx, b.x + L.cat, cy + 1, 21, t, d.timerPaused ? 'pausa' : d.timerBreak ? 'break' : 'focus');
      num(ctx, fmt(d.timerLeft), b.x + b.w - 15, cy + 0.5, 15, 600, d.timerPaused ? C.text2 : d.timerBreak ? C.green : C.orange, 'right');
    },
    claude(ctx, b, t, d) {
      const ag = agentOf(d);
      spinner(ctx, b.x + 19, b.y + b.h / 2, 7.5, t, rgbs(ag.c));
      text(ctx, d.claudeWaiting ? 'Te espera' : 'Trabajando', b.x + 36, b.y + b.h / 2 + 0.5, 13, 500, C.text2, 'left');
      kittenLaptop(ctx, b.x + FIT_L.claude(ctx, d, b.w).cat, b.y + b.h / 2 + 1, 30, t, ag.c, d.claudeWaiting ? 'pregunta' : 'trabaja');
      num(ctx, fmt(d.claudeElapsed), b.x + b.w - 15, b.y + b.h / 2 + 0.5, 14, 600, C.text, 'right');
    },
    hecho(ctx, b, t, d) {
      check(ctx, b.x + 19, b.y + b.h / 2, 8, C.green, d.checkK);
      text(ctx, 'Listo', b.x + 36, b.y + b.h / 2 + 0.5, 13, 500, C.text2, 'left');
      const hk = (t - (d.stateAt != null ? d.stateAt : -9)) / 0.7, kx = b.x + FIT_L.hecho(ctx, d, b.w).cat;
      kittenLaptop(ctx, kx, b.y + b.h / 2 + 1, 30, t, agentOf(d).c, 'listo', hk);
      burst(ctx, kx, b.y + b.h / 2 - 4, 30, (t - (d.stateAt != null ? d.stateAt : -9) - 0.25) / 0.9, C.green);
      num(ctx, fmt(d.claudeElapsed), b.x + b.w - 15, b.y + b.h / 2 + 0.5, 14, 600, C.text, 'right');
    },
    // la tarjeta con controles, de la misma familia (más arriba, tjCard)
    musicaAbierta(ctx, b, t, d) { tjCard(ctx, b, t, d); },
    permiso(ctx, b, t, d) {
      const x = b.x + 20, P = d.perm || null;
      const ag = agentOf(d);
      agentBadge(ctx, x, b.y + 16, 26, ag.c, ag.i, agentKey(ag));
      text(ctx, ag.name, x + 36, b.y + 23.5, 13.5, 700, rgbs(ag.c), 'left');
      text(ctx, fit(ctx, P ? P.sub : 'quiere ejecutar un comando', b.w - 40 - 36 - 56, 12, 500), x + 36, b.y + 39, 12, 500, C.text2, 'left');
      kittenLaptop(ctx, b.x + b.w - 42, b.y + 30, 34, t, ag.c, 'pregunta');
      ctx.fillStyle = C.fill2; rrect(ctx, x, b.y + 52, b.w - 40, 30, 10); ctx.fill();
      ctx.font = `500 13px ${MONO}`;
      text(ctx, fit(ctx, P ? (P.shell ? '$ ' : '') + P.cmd : '$ npm test', b.w - 64, 13, 500, MONO), x + 12, b.y + 67.5, 13, 500, 'rgba(255,255,255,0.82)', 'left', MONO);
      // botones: «En la terminal» (redondo, a la izquierda), Denegar, Siempre (si se puede) y Permitir
      const by = b.y + 92, bh = 30, term = P && P.terminal ? bh + 8 : 0;
      const btns = P && P.always ? ['deny', 'always', 'allow'] : ['deny', 'allow'];
      const bw = (b.w - 40 - term - 10 * (btns.length - 1)) / btns.length;
      const R = (d.permRects = []);
      if (term) {
        ctx.fillStyle = C.button; ctx.beginPath(); ctx.arc(x + bh / 2, by + bh / 2, bh / 2, 0, Math.PI * 2); ctx.fill();
        stroke(ctx, 1.5, 'rgba(255,255,255,0.75)'); rrect(ctx, x + bh / 2 - 7, by + bh / 2 - 5.5, 14, 11, 2.5); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + bh / 2 - 4, by + bh / 2 - 2); ctx.lineTo(x + bh / 2 - 1.5, by + bh / 2); ctx.lineTo(x + bh / 2 - 4, by + bh / 2 + 2); ctx.moveTo(x + bh / 2, by + bh / 2 + 2.2); ctx.lineTo(x + bh / 2 + 3.5, by + bh / 2 + 2.2); ctx.stroke();
        R.push({ key: 'terminal', x: x - b.x, y: by - b.y, w: bh, h: bh });
      }
      btns.forEach((k, i) => {
        const bx = x + term + i * (bw + 10), allow = k === 'allow';
        const press = allow ? d.pressK || 0 : 0, sc = 1 - 0.06 * Math.sin(Math.PI * clamp(press, 0, 1));
        ctx.save(); ctx.translate(bx + bw / 2, by + bh / 2); ctx.scale(sc, sc);
        ctx.fillStyle = allow ? '#FFFFFF' : C.button; rrect(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2); ctx.fill();
        const label = k === 'deny' ? 'Denegar' : k === 'allow' ? 'Permitir' : 'Siempre';
        text(ctx, label, 0, 0.5, 13.5, 600, allow ? '#000' : C.text, 'center');
        ctx.restore();
        R.push({ key: k, x: bx - b.x, y: by - b.y, w: bw, h: bh });
      });
    },
    // Se conectan los audífonos: tarjeta corta al estilo del sistema, luego se recoge en una píldora
    audifonos(ctx, b, t, d) {
      const p = t - (d.stateAt != null ? d.stateAt : -9), cy = b.y + b.h / 2;
      const pop = easeSpring(clamp(p / 0.6, 0, 1)), fk = smooth((p - 0.35) / 0.9);
      if (d.budsHasCase === false) {
        ctx.save(); ctx.translate(b.x + 50, cy + 4); ctx.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop); ctx.globalAlpha *= clamp(p / 0.25, 0, 1);
        budsPair(ctx, 0, 0, 52, t, true); ctx.restore();
      } else {
        // el estuche llega cerrado, abre la tapa y los audífonos salen flotando; al final se enciende su luz
        const c = d.still ? BUDS_OPEN : budsOpening(p), y = cy + 1 + 14.5 * c.down;
        ctx.save(); ctx.globalAlpha *= d.still ? 1 : clamp(p / 0.25, 0, 1);
        budsCaseOpen(ctx, b.x + 50, y + (d.still ? 0 : (1 - pop) * 14), 52, { lid: c.lid, out: c.out, on: c.on, float: d.still ? 0 : Math.sin(t * 1.5) * 1.1, led: d.budsCaseCharging ? '#FFB800' : '#34C759' });
        ctx.restore();
      }
      text(ctx, d.budsName || 'Tus audífonos', b.x + 98, cy - 9, 16, 600, C.text, 'left');
      ctx.save(); ctx.globalAlpha *= smooth((p - 0.2) / 0.4);
      text(ctx, d.budsText || 'Conectados', b.x + 98, cy + 12, 13, 500, C.text2, 'left'); ctx.restore();
      if (d.budsL == null || d.budsR == null) { kittenBuds(ctx, b.x + b.w - 44, cy + 3 + bob(t, 4.4, 1.2), 30, { tilt: Math.sin(t * 4.4) * 0.06 }); return; }
      // batería: número grande y pila; debajo, el estuche
      const lvl = Math.min(d.budsL, d.budsR) / 100, ex = b.x + b.w - 26;
      batteryCap(ctx, ex - 30, cy - 15, 30, 14, lvl, fk, t);
      text(ctx, Math.round(lvl * 100 * Math.min(1, fk)) + ' %', ex - 38, cy - 7.5, 17, 600, lvl <= 0.2 ? C.red : C.text, 'right');
      ctx.save(); ctx.globalAlpha *= smooth((p - 0.6) / 0.5);
      if (d.budsCaseKnown !== false) text(ctx, 'Estuche ' + d.budsCase + ' %', ex, cy + 13, 11.5, 500, C.text2, 'right');
      if (d.budsCaseCharging && d.budsCaseKnown !== false) { ctx.font = `500 11.5px ${FONT}`; bolt(ctx, ex - ctx.measureText('Estuche ' + d.budsCase + ' %').width - 8, cy + 13, 9); }
      ctx.restore();
    },
    audifonosMini(ctx, b, t, d) {
      const cy = b.y + b.h / 2;
      budsPair(ctx, b.x + 24, cy + 2, 22, t, false);
      kittenBuds(ctx, b.x + b.w / 2, cy + 1 + bob(t, 4.4, 1), 22, { tilt: Math.sin(t * 4.4) * 0.06 });
      const lvl = Math.min(d.budsL, d.budsR) / 100;
      batteryCap(ctx, b.x + b.w - 36, cy - 5.5, 20, 11, lvl, 1.5, t);
      text(ctx, Math.round(lvl * 100) + ' %', b.x + b.w - 42, cy + 0.5, 12, 600, C.text, 'right');
    },
    // Cambias el control de ruido: aviso corto con el ícono animado
    modoRuido(ctx, b, t, d) {
      const m = ANC[d.anc == null ? 1 : d.anc], cy = b.y + b.h / 2;
      ancIcon(ctx, b.x + 22, cy, 10, m[0], t, m[0] === 'off' ? C.text2 : '#fff');
      text(ctx, m[0] === 'off' ? 'Control de ruido apagado' : m[1] === 'Cancelación' ? 'Cancelación de ruido' : m[1], b.x + 42, cy + 0.5, 13, 600, C.text, 'left');
      budsPair(ctx, b.x + b.w - 27, cy + 1.5, 27, t, false);
    },
    // Arrastras un archivo cerca: la isla se abre poco a poco hacia él; al soltarlo se lo traga y Michi lo atrapa
    soltar(ctx, b, t, d) {
      const near = d.dropNear == null ? 1 : d.dropNear, dropped = d.droppedAt != null ? t - d.droppedAt : -1;
      const cy = b.y + b.h / 2, tx = b.x + 54, kx = b.x + b.w - 56, dg = d.drag;
      // luz que crece con la cercanía
      const lg = ctx.createRadialGradient(tx, cy, 0, tx, cy, b.w * 0.6);
      lg.addColorStop(0, `rgba(91,140,255,${0.28 * near * (dropped < 0 ? 1 : clamp(1 - dropped / 0.8, 0, 1))})`); lg.addColorStop(1, 'rgba(91,140,255,0)'); ctx.fillStyle = lg; ctx.fillRect(b.x, b.y, b.w, b.h);
      if (dropped < 0) {
        // pozo: anillos que se cierran hacia la bandeja, más rápido cuanto más cerca está el archivo
        for (let i = 0; i < 3; i++) { const ph = 1 - ((t * (0.8 + near) + i / 3) % 1); stroke(ctx, 1.4, `rgba(255,255,255,${0.5 * near * (1 - ph)})`); ctx.beginPath(); ctx.arc(tx, cy, 16 + ph * 26, 0, 7); ctx.stroke(); }
        ctx.fillStyle = `rgba(255,255,255,${0.08 + 0.1 * near})`; ctx.beginPath(); ctx.arc(tx, cy, 22, 0, 7); ctx.fill();
        trayIcon(ctx, tx, cy - 3 - near * 2, 22 + near * 4, '#fff');
        ctx.save(); ctx.globalAlpha *= smooth((near - 0.3) / 0.5);
        text(ctx, d.dropFull ? 'Bandeja llena' : 'Suelta aquí', b.x + 92, cy - 9, 16, 600, d.dropFull ? C.red : C.text, 'left');
        text(ctx, d.dropFull ? 'Vacíala para guardar más' : 'Se guarda en tu bandeja', b.x + 92, cy + 12, 12.5, 500, C.text2, 'left'); ctx.restore();
        // Michi sigue el archivo con los ojos y se emociona cuando ya casi llega
        const lk = dg ? (dg.x < kx - 10 ? -1 : dg.x > kx + 10 ? 1 : 0) : -1, exc = near > 0.85 ? Math.abs(Math.sin(t * 9)) * 3 : 0;
        ctx.save(); ctx.globalAlpha *= smooth((near - 0.2) / 0.5);
        kitten(ctx, near > 0.85 ? 'saludando' : 'sentado', kx, cy + 6 - exc, 40, 0, { look: lk, squash: -0.06 * near }); ctx.restore();
      } else {
        // el archivo vuela en curva hacia la bandeja, se encoge y desaparece dentro
        const fk = clamp(dropped / 0.42, 0, 1), e = fk < 0.5 ? 4 * fk * fk * fk : 1 - Math.pow(-2 * fk + 2, 3) / 2;
        // en la app (d.drop) se cuenta lo que pasó de verdad: se guardó, ya estaba o no cupo; en el borrador, siempre se guarda
        const real = d.drop || null, told = real ? (real.toldAt != null ? t - real.toldAt : -1) : dropped - 0.4;
        const bad = Boolean(real && told >= 0 && d.dropFull), tone = bad ? C.red : C.green, rgb = bad ? '255,90,79' : '52,199,89';
        const from = d.dropFrom || { x: b.x + b.w - 120, y: b.y - 40 };
        if (fk < 1) {
          const mx = (from.x + tx) / 2, my = Math.min(from.y, cy) - 40;
          const fx = (1 - e) * (1 - e) * from.x + 2 * (1 - e) * e * mx + e * e * tx, fy = (1 - e) * (1 - e) * from.y + 2 * (1 - e) * e * my + e * e * cy;
          const sc = 1 - 0.7 * e; ctx.save(); ctx.globalAlpha *= 1 - smooth((fk - 0.75) / 0.25); ctx.translate(fx, fy); ctx.rotate(-0.12 + e * 0.5); ctx.scale(sc, sc);
          if (real) docTile(ctx, -17, -20, 34, real.ext); else fileTile(ctx, -17, -20, 34, 'img'); ctx.restore();
        }
        // onda que sale de la bandeja cuando entra
        const rk = clamp(told / 0.7, 0, 1);
        if (rk > 0 && rk < 1) { stroke(ctx, 2, `rgba(${rgb},${1 - rk})`); ctx.beginPath(); ctx.arc(tx, cy, 20 + easeOut(rk) * 17, 0, 7); ctx.stroke(); }
        const bump = dropped > 0.4 && !bad ? Math.sin(clamp((dropped - 0.4) / 0.3, 0, 1) * Math.PI) : 0;
        // no cupo o no se pudo: la bandeja dice que no con la cabeza
        const no = bad && told < 0.5 ? Math.sin(told * 38) * 4 * (1 - told / 0.5) : 0;
        if (real && told < 0) { ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.arc(tx, cy, 22 + bump * 3, 0, 7); ctx.fill(); }
        ctx.fillStyle = `rgba(${rgb},${0.18 * smooth(told / 0.3)})`; ctx.beginPath(); ctx.arc(tx, cy, 22 + bump * 3, 0, 7); ctx.fill();
        trayIcon(ctx, tx + no, cy - 3 + bump * 3, 26, told > 0 ? tone : '#fff');
        // número de archivos que salta
        if (told > 0.05 && !bad) { const pk = easeSpring(clamp((told - 0.05) / 0.5, 0, 1)); ctx.save(); ctx.translate(tx + 15, cy - 15); ctx.scale(pk, pk); ctx.fillStyle = '#0A84FF'; ctx.beginPath(); ctx.arc(0, 0, 8, 0, 7); ctx.fill(); text(ctx, String(d.trayCount || 1), 0, 0.5, 10, 800, '#fff', 'center'); ctx.restore(); }
        // el texto cambia con un pequeño desliz
        const n = d.trayCount || 1, tw = kx - 34 - (b.x + 92);
        const say = (title, sub, k) => {
          if (k <= 0) return;
          ctx.save(); ctx.globalAlpha *= k; ctx.translate(0, (1 - k) * 8);
          text(ctx, fit(ctx, title, tw, 16, 600), b.x + 92, cy - 9, 16, 600, bad ? C.red : C.text, 'left');
          text(ctx, fit(ctx, sub, tw, 12.5, 500), b.x + 92, cy + 12, 12.5, 500, C.text2, 'left'); ctx.restore();
        };
        if (!real) say('¡Guardado!', n + (n > 1 ? ' archivos' : ' archivo') + ' en la bandeja', smooth(told / 0.35));
        else if (told < 0) say('Guardando…', real.sub, smooth(dropped / 0.25));
        else say(real.title, real.sub, smooth(told / 0.3));
        const hk = clamp((told - 0.02) / 0.55, 0, 1);
        if (!bad && hk > 0 && hk < 1) michiHop(ctx, 'sentado', kx, cy + 6, 40, hk); else kitten(ctx, 'sentado', kx, cy + 6, 40, 0, { look: -1 });
        if (!bad) burst(ctx, tx, cy, 34, (told - 0.02) / 0.8, C.green);
      }
    },
    bandejaMini(ctx, b, t, d) {
      const cy = b.y + b.h / 2, n = d.trayCount || 1;
      trayIcon(ctx, b.x + 24, cy - 1, 16, '#fff');
      ctx.fillStyle = '#0A84FF'; ctx.beginPath(); ctx.arc(b.x + 34, cy - 8, 7, 0, 7); ctx.fill(); text(ctx, String(n), b.x + 34, cy - 7.5, 9.5, 800, '#fff', 'center');
      kitten(ctx, 'sentado', b.x + b.w / 2, cy + 1 + bob(t, 2, 0.5), 22, 0);
      // los archivos en fila, chiquitos
      FILES.slice(0, Math.min(3, n)).forEach((f, i) => fileTile(ctx, b.x + b.w - 26 - (Math.min(3, n) - 1 - i) * 10, cy - 8, 13, f[1]));
    },
    // Te llaman: iniciales con ondas, nombre y app; verde abre la llamada en su app, gris la esconde
    llamada(ctx, b, t, d) {
      const c = d.call || { name: 'Mamá', app: 'WhatsApp' }, cy = b.y + b.h / 2, p = t - (d.stateAt != null ? d.stateAt : -9);
      const ax = b.x + 46;
      for (let i = 0; i < 2; i++) { const ph = (t * 0.9 + i / 2) % 1; stroke(ctx, 1.4, `rgba(52,199,89,${(1 - ph) * 0.6})`); ctx.beginPath(); ctx.arc(ax, cy, 24 + ph * 12, 0, 7); ctx.stroke(); }
      const ag = ctx.createLinearGradient(ax - 24, cy - 24, ax + 24, cy + 24); ag.addColorStop(0, '#A0A6B4'); ag.addColorStop(1, '#5E6270');
      ctx.fillStyle = ag; ctx.beginPath(); ctx.arc(ax, cy, 24, 0, 7); ctx.fill();
      const ini = c.name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] || '').join('').toUpperCase();
      text(ctx, ini, ax, cy + 1, 18, 600, '#fff', 'center');
      ctx.save(); ctx.globalAlpha *= smooth((p - 0.1) / 0.35);
      // el sitio que queda antes de los botones: un nombre largo se corta con «…» y no se mete debajo
      const nw = b.w - 40 - 56 - 22 - 12 - 84;
      text(ctx, fit(ctx, c.name, nw, 16, 600), b.x + 84, cy - 9, 16, 600, C.text, 'left');
      ctx.font = `500 12px ${FONT}`; const sub = c.app + ' · Llamada entrante';
      text(ctx, ctx.measureText(sub).width <= nw ? sub : fit(ctx, 'Te llaman · ' + c.app, nw, 12, 500), b.x + 84, cy + 12, 12, 500, C.text2, 'left'); ctx.restore();
      // botones redondos: el verde vibra como un teléfono que suena
      const bx2 = b.x + b.w - 40, bx1 = bx2 - 56, sh = Math.sin(t * 40) * 0.18 * (Math.sin(t * 3) > 0.3 ? 1 : 0);
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.beginPath(); ctx.arc(bx1, cy, 22, 0, 7); ctx.fill();
      stroke(ctx, 2, '#fff'); ctx.beginPath(); ctx.moveTo(bx1 - 6, cy - 6); ctx.lineTo(bx1 + 6, cy + 6); ctx.moveTo(bx1 + 6, cy - 6); ctx.lineTo(bx1 - 6, cy + 6); ctx.stroke();
      ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(bx2, cy, 22, 0, 7); ctx.fill();
      phoneIcon(ctx, bx2, cy, 22, '#fff', sh);
    },
    // En llamada: píldora verde con el tiempo y barritas que siguen la voz
    llamadaActiva(ctx, b, t, d) {
      // el tiempo cuenta desde que empezó la llamada de verdad (0:00); el +2:14 solo era del borrador
      const cy = b.y + b.h / 2, p = d.callAt != null ? t - d.callAt : t - (d.stateAt != null ? d.stateAt : 0) + (d.real ? 0 : 134);
      const label = fmt(p);
      ctx.font = `600 13px ${FONT}`;
      const pw = Math.ceil(numWidth(ctx, label, 13, 600)) + 38;
      ctx.fillStyle = 'rgba(52,199,89,0.22)'; rrect(ctx, b.x + 7, b.y + 6, pw, 24, 12); ctx.fill();
      phoneIcon(ctx, b.x + 20, cy, 13, C.green);
      num(ctx, label, b.x + 31, cy + 0.5, 13, 600, C.green, 'left');
      // Michi en el hueco entre el tiempo y las barras, con espacios parejos
      const bx = b.x + b.w - 42, kx = Math.max(b.x + 7 + pw + 16, (b.x + 7 + pw + bx) / 2);
      kitten(ctx, 'sentado', kx, cy + 1, 22, 0, { tilt: Math.sin(t * 1.3) * 0.06 });
      for (let i = 0; i < 5; i++) { const h = 4 + 10 * Math.abs(Math.sin(t * (5 + i * 1.7) + i)) * (0.4 + 0.6 * Math.abs(Math.sin(t * 1.1))); ctx.fillStyle = C.green; rrect(ctx, bx + i * 7, cy - h / 2, 3.5, h, 1.75); ctx.fill(); }
    },
    // Avisos de teclado: un ícono que se mueve, el nombre y las teclas
    aviso(ctx, b, t, d) {
      const kind = d.cue || 'caps-on', cu = CUE[kind], cy = b.y + b.h / 2, k = t - (d.stateAt != null ? d.stateAt : -9);
      const pop = easeSpring(clamp(k / 0.45, 0, 1));
      ctx.save(); ctx.translate(b.x + 24, cy); ctx.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop); cueIcon(ctx, kind === 'app-paste' ? 'paste' : kind, 0, 0, k, t); ctx.restore();
      text(ctx, cu[0], b.x + 44, cy + 0.5, 13, 600, C.text, 'left');
      if (Array.isArray(cu[1])) keyChips(ctx, cu[1], b.x + b.w - 12, cy);
      else text(ctx, cu[1], b.x + b.w - 16, cy + 0.5, 12.5, 500, kind === 'caps-on' ? C.green : C.text2, 'right');
    },
    // Volumen o brillo: ícono que responde y barra que se llena con resorte
    nivel(ctx, b, t, d) {
      const cy = b.y + b.h / 2, v = clamp(d.levelK == null ? 0.6 : d.levelK, 0, 1), bri = d.levelKind === 'brillo';
      if (bri) {
        ctx.save(); ctx.translate(b.x + 22, cy); ctx.rotate(t * 0.6); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, 4 + v * 1.5, 0, 7); ctx.fill();
        stroke(ctx, 1.6, '#fff'); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r1 = 7, r2 = 8.5 + v * 2; ctx.beginPath(); ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1); ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2); ctx.stroke(); } ctx.restore();
      } else {
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(b.x + 14, cy - 3.5); ctx.lineTo(b.x + 18, cy - 3.5); ctx.lineTo(b.x + 23, cy - 8); ctx.lineTo(b.x + 23, cy + 8); ctx.lineTo(b.x + 18, cy + 3.5); ctx.lineTo(b.x + 14, cy + 3.5); ctx.fill();
        stroke(ctx, 1.6, '#fff'); for (let i = 0; i < 3; i++) { if (v < i / 3 + 0.05) break; ctx.beginPath(); ctx.arc(b.x + 24, cy, 4 + i * 3.6, -0.75, 0.75); ctx.stroke(); }
      }
      const bx = b.x + 44, bw = b.w - 44 - 56;
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; rrect(ctx, bx, cy - 3, bw, 6, 3); ctx.fill();
      ctx.fillStyle = '#fff'; rrect(ctx, bx, cy - 3, Math.max(6, bw * v), 6, 3); ctx.fill();
      text(ctx, Math.round(v * 100) + '', b.x + b.w - 18, cy + 0.5, 13, 600, C.text, 'right');
    },
  };


  // ================= Panel abierto (la isla por dentro) =================
  // La barra: las primeras páginas que tengas a la vista y, al final, «Más» (las cambia michi-panel.js)
  let TABS = ['Inicio', 'Música', 'Focus', 'IA', 'Más'], TAB_AT = { panelInicio: 0, panelMusica: 1, panelFocus: 2, panelIA: 3 };
  const tabIndex = (st) => { const base = st === 'panelBandeja' ? 'panelPortapapeles' : st === 'panelSesionesVacio' ? 'panelSesiones' : st; return TAB_AT[base] == null ? TABS.length - 1 : TAB_AT[base]; };
  function setTabs(list) { TABS = [...list.map((p) => p.label), 'Más']; TAB_AT = Object.fromEntries(list.map((p, i) => [p.proto, i])); }
  const MAS = { panelGaming: 'Gaming', panelNotas: 'Notas', panelPortapapeles: 'Portapapeles', panelAgenda: 'Agenda', panelAudifonos: 'Audífonos', panelBandeja: 'Bandeja', panelSesiones: 'Sesiones', panelSesionesVacio: 'Sesiones' };
  const tabLabels = (st) => TABS.map((t, i) => (i === TABS.length - 1 && MAS[st] && tabIndex(st) === i) ? MAS[st] : t);
  const isPanel = (s) => !!s && s.indexOf('panel') === 0;
  const SURF_BLACK = '#141416';
  let SURF = SURF_BLACK, SKIN = null; // tu color o tu foto detrás del panel (michi-fondo.js)
  function setSkin(skin) { SKIN = skin; SURF = skin ? skin.surf : SURF_BLACK; }

  function stroke(ctx, w, color) { ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; }
  const NOTE_ROW = { step: 57, h: 52 }; // las tres partes de Notas, con aire antes de «Copiar nota»
  const ICON = {
    // la campana, con un punto azul si queda algún aviso sin ver
    avisos(ctx, x, y, c) { stroke(ctx, 1.6, c); ctx.beginPath(); ctx.moveTo(x - 6.2, y + 4); ctx.quadraticCurveTo(x - 4.6, y + 2, x - 4.6, y - 1.4); ctx.bezierCurveTo(x - 4.6, y - 8, x + 4.6, y - 8, x + 4.6, y - 1.4); ctx.quadraticCurveTo(x + 4.6, y + 2, x + 6.2, y + 4); ctx.closePath(); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y + 5.4, 2, 0.25, Math.PI - 0.25); ctx.stroke(); },
    copiar(ctx, x, y, c) { stroke(ctx, 1.6, c); rrect(ctx, x - 6, y - 7, 9, 10, 2.6); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x + 5.5, y - 3.4); ctx.quadraticCurveTo(x + 6.6, y - 3, x + 6.6, y - 1.6); ctx.lineTo(x + 6.6, y + 4.4); ctx.quadraticCurveTo(x + 6.6, y + 7, x + 4, y + 7); ctx.lineTo(x, y + 7); ctx.quadraticCurveTo(x - 1.8, y + 7, x - 2.2, y + 5.8); ctx.stroke(); },
    buscar(ctx, x, y, c) { stroke(ctx, 1.7, c); ctx.beginPath(); ctx.arc(x - 1.5, y - 1.5, 5.2, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x + 2.4, y + 2.4); ctx.lineTo(x + 6, y + 6); ctx.stroke(); },
    chispa(ctx, x, y, c, s) { s = s || 7; ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x + 1, y - 1, x + s, y); ctx.quadraticCurveTo(x + 1, y + 1, x, y + s); ctx.quadraticCurveTo(x - 1, y + 1, x - s, y); ctx.quadraticCurveTo(x - 1, y - 1, x, y - s); ctx.fill(); },
    ajustes(ctx, x, y, c) { stroke(ctx, 1.7, c); for (let i = 0; i < 3; i++) { const yy = y - 5 + i * 5, k = [3, -3, 1][i]; ctx.beginPath(); ctx.moveTo(x - 7, yy); ctx.lineTo(x + 7, yy); ctx.stroke(); ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(x + k, yy, 2.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); } },
    cerrar(ctx, x, y, c) { stroke(ctx, 1.8, c); ctx.beginPath(); ctx.moveTo(x - 5, y + 2.5); ctx.lineTo(x, y - 2.5); ctx.lineTo(x + 5, y + 2.5); ctx.stroke(); },
    nota(ctx, x, y, c) { stroke(ctx, 1.7, c); ctx.beginPath(); ctx.moveTo(x - 2, y + 4); ctx.lineTo(x - 2, y - 6); ctx.lineTo(x + 5, y - 7.5); ctx.lineTo(x + 5, y + 2.5); ctx.stroke(); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x - 4, y + 4.5, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x + 3, y + 3, 2.4, 0, Math.PI * 2); ctx.fill(); },
    reloj(ctx, x, y, c) { stroke(ctx, 1.7, c); ctx.beginPath(); ctx.arc(x, y + 1, 6.5, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, y + 1); ctx.lineTo(x, y - 2.5); ctx.moveTo(x - 2, y - 7.5); ctx.lineTo(x + 2, y - 7.5); ctx.stroke(); },
    agenda(ctx, x, y, c) { stroke(ctx, 1.6, c); rrect(ctx, x - 7, y - 6, 14, 13, 3); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x - 7, y - 2); ctx.lineTo(x + 7, y - 2); ctx.moveTo(x - 3.5, y - 8); ctx.lineTo(x - 3.5, y - 4.5); ctx.moveTo(x + 3.5, y - 8); ctx.lineTo(x + 3.5, y - 4.5); ctx.stroke(); },
    clip(ctx, x, y, c) { stroke(ctx, 1.6, c); rrect(ctx, x - 6, y - 6, 12, 14, 3); ctx.stroke(); rrect(ctx, x - 3, y - 8, 6, 4, 1.5); ctx.fillStyle = '#2a2a2d'; ctx.fill(); ctx.stroke(); },
    mando(ctx, x, y, c) { stroke(ctx, 1.6, c); rrect(ctx, x - 8, y - 4.5, 16, 10, 5); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x - 4.6, y - 1.6); ctx.lineTo(x - 4.6, y + 2.6); ctx.moveTo(x - 6.7, y + 0.5); ctx.lineTo(x - 2.5, y + 0.5); ctx.stroke(); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + 3, y + 1.8, 1.1, 0, Math.PI * 2); ctx.arc(x + 5.4, y - 0.8, 1.1, 0, Math.PI * 2); ctx.fill(); },
    lapiz(ctx, x, y, c) { stroke(ctx, 1.7, c); ctx.beginPath(); ctx.moveTo(x - 6, y + 6); ctx.lineTo(x - 5, y + 2); ctx.lineTo(x + 3.5, y - 6.5); ctx.lineTo(x + 6.5, y - 3.5); ctx.lineTo(x - 2, y + 5); ctx.closePath(); ctx.stroke(); },
  };

  function tabRects(ctx, b, labels) {
    ctx.font = `500 13px ${FONT}`;
    let x = b.x + 22; const out = [];
    labels.forEach((t, i) => { const w = ctx.measureText(t).width + 26 + (i === labels.length - 1 ? 12 : 0); out.push({ x, w }); x += w; });
    return out;
  }
  function drawTabBar(ctx, isl, alpha) {
    if (alpha <= 0.01) return;
    const b = isl.box('panelInicio');
    ctx.save(); ctx.globalAlpha *= alpha;
    const labels = tabLabels(isl.state), y = b.y + 18, h = 32, rs = tabRects(ctx, b, labels);
    const last = rs[rs.length - 1];
    if (!isl.data.barClear) { ctx.fillStyle = 'rgba(255,255,255,0.07)'; rrect(ctx, rs[0].x - 3, y - 3, last.x + last.w - rs[0].x + 6, h + 6, (h + 6) / 2); ctx.fill(); }
    const tv = clamp(isl.tab.x, 0, rs.length - 1), i0 = Math.floor(tv), i1 = Math.min(rs.length - 1, i0 + 1), f = tv - i0;
    const ix = lerp(rs[i0].x, rs[i1].x, f), iw = lerp(rs[i0].w, rs[i1].w, f);
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; rrect(ctx, ix, y, iw, h, h / 2); ctx.fill();
    const HV = isl.data.hov || {}, PR = isl.data.prs || {};
    rs.forEach((r, i) => {
      const on = 1 - clamp(Math.abs(tv - i), 0, 1), hk = clamp(HV['tab:' + i] || 0, 0, 1) * (1 - on), pk = clamp(PR['tab:' + i] || 0, 0, 1);
      if (hk > 0.01 || pk > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.1 * hk + 0.06 * pk})`; rrect(ctx, r.x + 2, y + 2, r.w - 4, h - 4, (h - 4) / 2); ctx.fill(); }
      const col = `rgba(255,255,255,${0.5 + 0.5 * Math.max(on, hk * 0.7)})`;
      if (i === rs.length - 1) {
        text(ctx, labels[i], r.x + (r.w - 12) / 2, y + h / 2 + 0.5, 13, 500, col, 'center');
        stroke(ctx, 1.4, col); ctx.beginPath(); const cx = r.x + r.w - 17, cy = y + h / 2 + 1;
        ctx.moveTo(cx - 3, cy - 1.5); ctx.lineTo(cx, cy + 1.5); ctx.lineTo(cx + 3, cy - 1.5); ctx.stroke();
      } else text(ctx, labels[i], r.x + r.w / 2, y + h / 2 + 0.5, 13, 500, col, 'center');
    });
    // gatito arriba en el centro
    const st = isl.state;
    const pose = st === 'panelFocus' ? 'acostado' : 'sentado';
    const FF = st === 'panelFocus' && isl.data.f;
    const kxx = Math.max(b.x + b.w / 2 + 62, last.x + last.w + 34);
    if (st === 'panelMusica') kittenDJ(ctx, kxx, y + h / 2 + 1, 24, isl.t, clamp(isl.data.mk == null ? 1 : isl.data.mk, 0, 1));
    else if (st === 'panelAudifonos' && !(isl.t - isl.changedAt < 0.55)) kittenBuds(ctx, kxx, y + h / 2 + 1, 24, { tilt: Math.sin(isl.t * 2) * 0.05 });
    else if (isl.t - isl.changedAt < 0.55 && isPanel(isl.prev)) michiHop(ctx, pose, kxx, y + h / 2 + 1, 24, (isl.t - isl.changedAt) / 0.55);
    else if (FF && FF.running) michiFocus(ctx, kxx, y + h / 2 + 1, 22, isl.t, FF.isBreak ? 'break' : 'focus');
    else kitten(ctx, pose, kxx, y + h / 2 + 1, pose === 'acostado' ? 18 : 24);
    // herramientas, grises (sin la lupa donde no hay buscador)
    const names = isl.data.barTools || ['buscar', 'ajustes', 'cerrar'];
    names.forEach((n, i) => {
      const cx = b.x + b.w - 22 - 16 - (names.length - 1 - i) * 38, cy = y + h / 2;
      const hk = clamp(HV['tool:' + n] || 0, 0, 1.2), pk = clamp(PR['tool:' + n] || 0, 0, 1.2);
      const sc = 1 + 0.08 * hk - 0.14 * pk;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(sc, sc); ctx.translate(-cx, -cy);
      ctx.fillStyle = (n === 'ajustes' && st === 'panelAjustes') ? 'rgba(255,255,255,0.22)' : `rgba(255,255,255,${0.07 + 0.13 * clamp(hk, 0, 1) + 0.08 * clamp(pk, 0, 1)})`; ctx.beginPath(); ctx.arc(cx, cy, 16, 0, Math.PI * 2); ctx.fill();
      ICON[n](ctx, cx, cy, `rgba(255,255,255,${0.72 + 0.28 * clamp(hk, 0, 1)})`, 6.5);
      if (n === 'avisos' && isl.data.unread) { ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx + 10, cy - 10, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#4C9BFF'; ctx.beginPath(); ctx.arc(cx + 10, cy - 10, 4, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    });
    ctx.restore();
  }

  // hk: cuánto está el puntero encima (0..1); hc: el color propio de la sección, solo para el icono
  function tile(ctx, x, y, w, h, icon, label, sub, drawIcon, hk, hc, t, still) {
    ctx.fillStyle = SURF; rrect(ctx, x, y, w, h, 20); ctx.fill();
    const cx = x + 16 + 17, cy = y + h / 2;
    if (drawIcon) drawIcon(cx, cy);
    else {
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.fill();
      const k = clamp(hk || 0, 0, 1), c = hc || [255, 255, 255];
      const col = k > 0.001 ? `rgb(${Math.round(255 + (c[0] - 255) * k)},${Math.round(255 + (c[1] - 255) * k)},${Math.round(255 + (c[2] - 255) * k)})` : '#fff';
      ICON[icon](ctx, cx, cy, col);
    }
    text(ctx, fit(ctx, label, w - 72, 13.5, 600), x + 60, cy - 8, 13.5, 600, C.text, 'left');
    if (t == null) text(ctx, fit(ctx, String(sub || ''), w - 72, 12, 450), x + 60, cy + 10, 12, 450, C.text2, 'left');
    else slideText(ctx, 'tile-' + label, sub, x + 60, cy + 10, w - 72, 12, 450, C.text2, t, still);
  }


  const LYRICS = ['Se enciende la ciudad', 'y tú sigues aquí, cantando bajito', 'la luz de la tarde', 'se queda en la ventana', 'y no se quiere ir', 'Se enciende la ciudad'];
  const LINE_T = 2.6;
  // Partir una línea en renglones que quepan en el ancho
  function wrap(ctx, str, w) {
    const out = []; let cur = '';
    for (const wd of str.split(' ')) { const tryS = cur ? cur + ' ' + wd : wd; if (ctx.measureText(tryS).width > w && cur) { out.push(cur); cur = wd; } else cur = tryS; }
    if (cur) out.push(cur); return out;
  }
  // Fondo vivo con los colores de la carátula (manchas que se mueven despacio, desenfocadas)
  // pal: los colores de la carátula de verdad (3 o más, en [r,g,b]); sin ellos, los del borrador
  function artMesh(ctx, b, t, k, pal) {
    k = k == null ? 1 : k;
    const P = Array.isArray(pal) && Array.isArray(pal[0]) ? pal : null;
    const cs = P ? [P[0], P[1] || P[0], P[2] || P[0], (P[2] || P[0]).map((v) => Math.round(v * 0.45))].map((c) => c.join(',')) : ['242,121,90', '246,178,107', '122,75,140', '59,42,82'];
    const blobs = [
      [cs[0], 0.55, 0.22, 0.30, 0.55, 0.31],
      [cs[1], 0.45, 0.70, 0.18, 0.45, 0.23],
      [cs[2], 0.60, 0.40, 0.85, 0.60, 0.19],
      [cs[3], 0.55, 0.85, 0.75, 0.55, 0.27],
    ];
    ctx.save();
    ctx.fillStyle = '#120a10'; ctx.fillRect(b.x, b.y, b.w, b.h);
    for (const [c, a, fx, fy, r, sp] of blobs) {
      const x = b.x + b.w * (fx + 0.08 * Math.sin(t * sp + fx * 6)), y = b.y + b.h * (fy + 0.10 * Math.cos(t * sp * 1.3 + fy * 5));
      const R = b.w * r;
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, `rgba(${c},${a * k})`); g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g; ctx.fillRect(b.x, b.y, b.w, b.h);
    }
    ctx.fillStyle = `rgba(0,0,0,${0.28 * k})`; ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.restore();
  }
  const easeSpring = (t) => { t = clamp(t, 0, 1); return 1 - Math.exp(-6.5 * t) * Math.cos(t * 7.5); };
  // Letra al estilo de los teléfonos: negrita grande, la línea actual en blanco y un pelo más grande,
  // las próximas al 40 %, las pasadas al 25 % y desenfocadas. Al cambiar, cada línea sube con su muelle
  // y un pequeño retraso respecto a la anterior (efecto cascada). Las palabras se encienden con un
  // degradado suave y se elevan apenas mientras suenan.
  // L (en la app): { lines: [texto], idx: línea que suena, since: segundos desde que empezó, dur: lo que dura }
  const LYRICS_RETRY = { x: 282, y: 130, w: 98, h: 32 }; // «Reintentar» si la letra falló (mismo recuadro para el clic)
  function drawLyrics(ctx, x, y, w, h, t, L) {
    const real = !!(L && L.lines && L.lines.length);
    const read = !!(real && L.read); // letra sin tiempos: se lee con la rueda y ninguna línea se enciende
    const LY = real ? L.lines : LYRICS, LT = real ? Math.max(0.6, L.dur || LINE_T) : LINE_T;
    const n = LY.length - 1, raw = real ? 0 : (t / LINE_T) % n, idx = real ? clamp(L.idx, 0, LY.length - 1) : Math.floor(raw), frac = raw - Math.floor(raw);
    const size = 21, lead = 6, gap = 14;
    ctx.save();
    ctx.beginPath(); ctx.rect(x - 8, y, w + 16, h); ctx.clip();
    ctx.font = `700 ${size}px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const blocks = LY.map((l) => wrap(ctx, l, w));
    const hOf = (i) => blocks[i].length * (size + lead) - lead;
    // posición fija de cada línea si la actual fuera «k»
    const topOf = (i, k) => { let yy = 0; for (let j = k; j < i; j++) yy += hOf(j) + gap; for (let j = i; j < k; j++) yy -= hOf(j) + gap; return yy; };
    const anchor = y + 44;
    const tc = real ? Math.max(0, L.since) : frac * LINE_T; // segundos desde que empezó la línea
    for (let i = Math.max(0, idx - 2); i <= Math.min(LY.length - 1, idx + 5); i++) {
      // cascada: la línea i empieza a moverse 0,05 s después de la anterior
      const delay = Math.max(0, (i - idx + 1)) * 0.05;
      const m = idx === 0 && (real ? tc < 0.01 : t < LINE_T) ? 1 : easeSpring((tc - delay) / 0.75);
      const prevTop = topOf(i, Math.max(0, idx - 1)), curTop = topOf(i, idx);
      const ly = anchor + lerp(prevTop, curTop, m);
      if (ly > y + h + 10 || ly + hOf(i) < y - 10) continue;
      const isCur = i === idx && !read, past = i < idx && !read;
      const edge = clamp(Math.min(ly + hOf(i) - y, y + h - ly) / 40, 0, 1);
      // opacidad y escala con transición de 0,3 s
      const tr = clamp(tc / 0.3, 0, 1);
      let a = isCur ? lerp(0.4, 1, tr) : past ? (i === idx - 1 ? lerp(1, 0.25, tr) : 0.25) : 0.4;
      const sc = isCur ? lerp(1, 1.02, tr) : (i === idx - 1 && !read ? lerp(1.02, 1, tr) : 1);
      const bl = past ? (i === idx - 1 ? 1.5 * tr : 1.5) : 0;
      ctx.save();
      ctx.globalAlpha *= edge;
      if (bl > 0.2 && 'filter' in ctx) ctx.filter = `blur(${bl.toFixed(2)}px)`;
      ctx.translate(x, ly); ctx.scale(sc, sc);
      blocks[i].forEach((ln, r) => {
        const yy = r * (size + lead) + size / 2;
        if (!isCur) { ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillText(ln, 0, yy); return; }
        // línea actual: palabras ya cantadas en blanco, la que suena con borde suave
        const before = blocks[i].slice(0, r).join(' ').split(' ').filter(Boolean).length;
        const words = ln.split(' '), all = LY[i].split(' ').length;
        const k = clamp((real && L.sung != null ? L.sung : tc) / (LT * 0.82), 0, 1) * all; // sung: la línea sube un poco antes; las palabras, cuando se cantan
        let wx = 0;
        words.forEach((wd, j) => {
          const ww = ctx.measureText(wd).width, sp = ctx.measureText(' ').width;
          const f = clamp(k - (before + j), 0, 1);
          const lift = -1.6 * (f > 0 ? Math.min(1, f * 3) : 0);
          ctx.fillStyle = 'rgba(255,255,255,0.42)'; ctx.fillText(wd, wx, yy + lift * 0.4);
          if (f > 0) {
            const gx = wx + ww * f, gr = ctx.createLinearGradient(gx - 14, 0, gx + 2, 0);
            gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.save(); ctx.beginPath(); ctx.rect(wx - 2, yy - size, (f >= 1 ? ww + 4 : ww * f + 2), size * 2); ctx.clip();
            ctx.fillStyle = f >= 1 ? '#fff' : gr;
            if (f < 1) { ctx.shadowColor = 'rgba(255,255,255,0.55)'; ctx.shadowBlur = 8; }
            ctx.fillText(wd, wx, yy + lift); ctx.restore();
          }
          wx += ww + sp;
        });
      });
      ctx.restore();
    }
    ctx.restore();
  }


  // ---------- piezas nuevas: audífonos, notas, luces tipo asistente ----------
  // Audífonos de diadema puestos de verdad: la diadema pasa por encima de la cabeza (entre las orejas)
  // y cada auricular tapa un lado de la cabeza, a la altura de los ojos. Se mide sobre el dibujo del gatito sentado.
  function headphones(ctx, kx, ky, h, glow) {
    const bb = bounds('sentado'), px = h / bb.h, ox = kx - (bb.w * px) / 2, oy = ky - (bb.h * px) / 2;
    const X = (c) => ox + (c - bb.x0) * px, Y = (r) => oy + (r - bb.y0) * px;
    const hx = X(15), left = X(8), right = X(22), cupY = Y(7.6);
    const cw = px * 2.6, ch = px * 4.6, rr = px * 1.2;
    // diadema: un arco que va de un auricular al otro por encima de la cabeza
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#2C2C31'; ctx.lineWidth = px * 1.35;
    ctx.beginPath(); ctx.ellipse(hx, cupY - ch * 0.35, (right - left) / 2 + px * 0.2, cupY - ch * 0.35 - Y(0.9), 0, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = px * 0.35;
    ctx.beginPath(); ctx.ellipse(hx, cupY - ch * 0.35, (right - left) / 2 + px * 0.2, cupY - ch * 0.35 - Y(0.9) - px * 0.4, 0, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    // auriculares a los lados de la cabeza
    [[left - cw * 0.55, -1], [right - cw * 0.45, 1]].forEach(([x, side]) => {
      ctx.fillStyle = '#3A3A3F'; rrect(ctx, x, cupY - ch / 2, cw, ch, rr); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; rrect(ctx, x + (side < 0 ? cw * 0.18 : cw * 0.52), cupY - ch / 2 + px * 0.5, cw * 0.3, ch - px, rr * 0.6); ctx.fill();
      if (glow) { ctx.fillStyle = glow; rrect(ctx, side < 0 ? x - px * 0.15 : x + cw - px * 0.55, cupY - ch * 0.28, px * 0.7, ch * 0.56, px * 0.35); ctx.fill(); }
    });
    ctx.restore();
  }

  // Audífono dibujado (solo si la foto no cargó), con la forma de unos AirPods Pro vistos de frente:
  // cabeza ovalada brillante, almohadilla blanda hacia adentro, rejilla negra alargada en la cabeza,
  // tallo recto y corto que baja con la punta plateada. s = alto total.
  function earbud(ctx, x, y, s, flip, rot) {
    ctx.save(); ctx.translate(x, y); ctx.scale(flip ? -1 : 1, 1); ctx.rotate((rot == null ? 0.08 : rot) * 0.6);
    const hw = s * 0.34, hh = s * 0.3, hx = s * 0.02, hy = -s * 0.22;
    // almohadilla (eartip): gris claro y mate, asoma hacia adentro
    const tg = ctx.createRadialGradient(-hw * 0.95, hy + hh * 0.2, 0, -hw * 0.95, hy + hh * 0.2, hw * 0.62);
    tg.addColorStop(0, '#F4F4F6'); tg.addColorStop(0.7, '#DADADF'); tg.addColorStop(1, '#B9B9C1');
    ctx.fillStyle = tg; ctx.beginPath(); ctx.ellipse(-hw * 0.88, hy + hh * 0.18, hw * 0.5, hh * 0.62, -0.25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(70,70,80,0.55)'; ctx.beginPath(); ctx.ellipse(-hw * 1.08, hy + hh * 0.2, hw * 0.16, hh * 0.24, -0.25, 0, Math.PI * 2); ctx.fill();
    // tallo: recto, redondeado, con la punta plateada
    const sw = s * 0.17, sx = hx + hw * 0.18, sy = hy + hh * 0.4, sl = s * 0.62;
    const sg = ctx.createLinearGradient(sx - sw / 2, 0, sx + sw / 2, 0);
    sg.addColorStop(0, '#CFCFD6'); sg.addColorStop(0.4, '#FFFFFF'); sg.addColorStop(1, '#C2C2CA');
    ctx.fillStyle = sg; rrect(ctx, sx - sw / 2, sy, sw, sl, sw * 0.45); ctx.fill();
    ctx.fillStyle = '#9A9AA4'; rrect(ctx, sx - sw / 2 + sw * 0.08, sy + sl - sw * 0.32, sw * 0.84, sw * 0.24, sw * 0.12); ctx.fill();
    // cabeza
    const hg = ctx.createRadialGradient(hx - hw * 0.3, hy - hh * 0.45, hh * 0.1, hx, hy, hw * 1.25);
    hg.addColorStop(0, '#FFFFFF'); hg.addColorStop(0.55, '#F2F2F5'); hg.addColorStop(1, '#C6C6CE');
    ctx.fillStyle = hg; ctx.beginPath(); ctx.ellipse(hx, hy, hw, hh, -0.12, 0, Math.PI * 2); ctx.fill();
    // rejilla negra alargada, inclinada como la del modelo real
    ctx.save(); ctx.translate(hx + hw * 0.22, hy + hh * 0.05); ctx.rotate(-0.08);
    ctx.fillStyle = '#1E1E22'; rrect(ctx, -hw * 0.13, -hh * 0.42, hw * 0.26, hh * 0.84, hw * 0.13); ctx.fill(); ctx.restore();
    // brillo
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.ellipse(hx - hw * 0.35, hy - hh * 0.55, hw * 0.32, hh * 0.13, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // En la app se usa el modelo de los audífonos que ya está en el repo (assets/airpods-pro-2.png)
  let BUDS = null;
  const BUD1 = { left: null, right: null };
  const okImg = (img) => (img && img.complete && img.naturalWidth ? img : null);
  // la foto del par y, aparte, cada audífono recortado de esa misma foto (assets/airpods-pro-2-left/right.png)
  function setBuds(img, side) { if (side === 'left' || side === 'right') BUD1[side] = okImg(img); else BUDS = okImg(img); }
  // un solo audífono (izquierdo o derecho) de la foto oficial, de alto h; si no cargó, el dibujo
  function budOne(ctx, cx, cy, h, side, t) {
    const im = BUD1[side === 'right' ? 'right' : 'left'];
    if (im) { const w = h * im.naturalWidth / im.naturalHeight; ctx.drawImage(im, cx - w / 2, cy - h / 2, w, h); return; }
    earbud(ctx, cx, cy - h * 0.12, h, side === 'right', 0.12);
  }
  function budsPair(ctx, cx, cy, s, t, float) {
    const f = float ? Math.sin(t * 1.5) * s * 0.035 : 0;
    if (BUDS) {
      // recorte del par (sin el margen transparente de la imagen), con su flotación suave
      const sx = 238, sy = 136, sw = 526, sh = 677, h = s * 1.12, w = h * sw / sh;
      ctx.save(); ctx.translate(0, f); ctx.drawImage(BUDS, sx, sy, sw, sh, cx - w / 2, cy - h / 2 - s * 0.06, w, h); ctx.restore();
      return;
    }
    if (BUD1.left && BUD1.right) { budOne(ctx, cx - s * 0.2, cy + s * 0.12 + f, s * 0.82, 'left'); budOne(ctx, cx + s * 0.2, cy - s * 0.1 - f, s * 0.8, 'right'); return; }
    earbud(ctx, cx + s * 0.24, cy - s * 0.06 - f, s * 0.82, true, 0.15);
    earbud(ctx, cx - s * 0.22, cy + s * 0.1 + f, s * 0.86, false, 0.15);
  }
  // Piezas que se pintan una vez y se guardan como imagen, justo a la resolución de la pantalla. Así pueden
  // llevar sombras suaves de verdad sin rehacerlas en cada cuadro, y se ven nítidas (caen en píxeles enteros).
  // Mientras el tamaño va cambiando se estira la que hay; al quedarse quieto se rehace a la medida.
  const SPRITES = new Map();
  // lift: lo que flota arriba y abajo; va aparte para que suba suave, sin saltar de píxel en píxel.
  function stamp(ctx, key, x, y, hw, hh, paint, lift = 0) {
    const m = ctx.getTransform ? ctx.getTransform() : null, k = m ? Math.hypot(m.a, m.b) : 0;
    if (!k || typeof document === 'undefined') { ctx.save(); ctx.translate(x, y + lift); paint(ctx, 1); ctx.restore(); return; }
    let s = SPRITES.get(key);
    const off = s ? Math.abs(s.k / k - 1) : 1;
    if (off > 0.004 && s && s.want !== k && off < 0.6) s.want = k;
    else if (off > 0.004) {
      const cv = s ? s.cv : document.createElement('canvas');
      cv.width = Math.ceil(hw * 2 * k); cv.height = Math.ceil(hh * 2 * k);
      const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, hw * k, hh * k);
      paint(c, k);
      SPRITES.set(key, s = { cv, k, want: k });
    }
    const dx = m.a * (x - hw) + m.e, dy = m.d * (y - hh) + m.f;
    ctx.drawImage(s.cv, x - hw + (Math.round(dx) - dx) / m.a, y - hh + (Math.round(dy) - dy) / m.d + lift, s.cv.width / s.k, s.cv.height / s.k);
  }

  // Estuche de carga de los audífonos (dibujo propio, sin logos), con las proporciones del de los AirPods Pro:
  // 60,6 mm de ancho, 45,2 de alto y 21,7 de fondo. Está hecho en piezas para poder abrirlo: la tapa gira
  // sobre su bisagra de atrás, la boca deja ver los dos huecos y el frente tapa los tallos de los audífonos.
  // Todo se mide sobre el ancho w, con el origen en el centro del estuche cerrado.
  const CASE = { h: 0.746, seam: 0.225, d: 0.358, mouth: 0.052, open: 1.72 };
  const soft = (c, k, px) => { if ('filter' in c) c.filter = px > 0 ? `blur(${(px * k).toFixed(2)}px)` : 'none'; };
  const casePath = (c, w) => squirclePath(c, -w / 2, -w * CASE.h / 2, w, w * CASE.h, w * 0.335, 0.5);
  const caseSeam = (w) => w * (CASE.seam - CASE.h / 2);
  // la boca del estuche: una pastilla muy aplastada, porque se mira casi de frente
  const mouthPath = (c, w, inset, more) => {
    const m = w * CASE.mouth - inset * 0.42, x = w * 0.487 - inset, sy = caseSeam(w), b = x * 0.62; // casi recta en el centro, redonda en las puntas
    if (!more) c.beginPath();
    c.moveTo(-x, sy); c.bezierCurveTo(-x, sy - m * 0.75, -b - (x - b) * 0.35, sy - m, -b, sy - m); c.lineTo(b, sy - m);
    c.bezierCurveTo(b + (x - b) * 0.35, sy - m, x, sy - m * 0.75, x, sy); c.bezierCurveTo(x, sy + m * 0.75, b + (x - b) * 0.35, sy + m, b, sy + m);
    c.lineTo(-b, sy + m); c.bezierCurveTo(-b - (x - b) * 0.35, sy + m, -x, sy + m * 0.75, -x, sy); c.closePath();
  };

  /** Plástico blanco brillante: el volumen lo dan las sombras del borde y dos reflejos largos a los lados. */
  function casePlastic(c, w, k) {
    const H = w * CASE.h, y = -H / 2;
    const g = c.createLinearGradient(0, y, 0, y + H);
    g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.3, '#F8F8FA'); g.addColorStop(0.72, '#EEEEF1'); g.addColorStop(1, '#D3D3D9');
    c.fillStyle = g; c.fillRect(-w / 2, y, w, H);
    c.save();
    // el borde se curva hacia atrás: se oscurece por dentro del contorno, más por abajo
    soft(c, k, w * 0.042); c.strokeStyle = 'rgba(112,113,124,0.55)'; c.lineWidth = w * 0.062; casePath(c, w); c.stroke();
    c.save(); c.translate(0, -w * 0.03); soft(c, k, w * 0.05); c.strokeStyle = 'rgba(104,105,118,0.3)'; c.lineWidth = w * 0.05; casePath(c, w); c.stroke(); c.restore();
    // reflejos de las dos luces de estudio, siguiendo la curva de los costados
    soft(c, k, w * 0.011);
    for (const [side, a] of [[-1, 0.95], [1, 0.7]]) {
      const rg = c.createLinearGradient(0, y + H * 0.2, 0, y + H * 0.86);
      rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(0.3, `rgba(255,255,255,${a})`); rg.addColorStop(0.7, `rgba(255,255,255,${a * 0.8})`); rg.addColorStop(1, 'rgba(255,255,255,0)');
      c.strokeStyle = rg; c.lineWidth = w * 0.022; c.lineCap = 'round';
      c.beginPath(); c.moveTo(side * w * 0.405, y + H * 0.2); c.quadraticCurveTo(side * w * 0.452, y + H * 0.5, side * w * 0.4, y + H * 0.84); c.stroke();
    }
    // luz ancha de arriba
    soft(c, k, w * 0.045); c.fillStyle = 'rgba(255,255,255,0.85)'; c.beginPath(); c.ellipse(-w * 0.03, y + H * 0.2, w * 0.27, H * 0.085, 0, 0, Math.PI * 2); c.fill();
    c.restore();
  }
  /** Filo de luz finísimo que separa el blanco del fondo oscuro. */
  function caseEdge(c, w) { c.lineWidth = Math.max(0.5, w * 0.005); c.strokeStyle = 'rgba(255,255,255,0.5)'; c.stroke(); }

  /** Cerrado: una sola pieza con la junta de la tapa. */
  function caseClosed(c, w, k) {
    const sy = caseSeam(w), lw = Math.max(0.65, w * 0.0085);
    c.save(); casePath(c, w); c.clip(); casePlastic(c, w, k);
    // la junta: el canto de la tapa recoge luz, la ranura es oscura y el frente vuelve a empezar con un brillo
    const jg = (a) => { const g = c.createLinearGradient(-w / 2, 0, w / 2, 0); g.addColorStop(0, `rgba(58,60,74,${a * 1.25})`); g.addColorStop(0.16, `rgba(78,80,96,${a})`); g.addColorStop(0.84, `rgba(78,80,96,${a})`); g.addColorStop(1, `rgba(58,60,74,${a * 1.25})`); return g; };
    c.save(); soft(c, k, w * 0.012); c.fillStyle = jg(0.2); c.fillRect(-w / 2, sy - w * 0.018, w, w * 0.036); c.restore();
    c.fillStyle = 'rgba(255,255,255,0.8)'; c.fillRect(-w / 2, sy - lw * 1.6, w, lw);
    c.fillStyle = jg(0.66); c.fillRect(-w / 2, sy - lw / 2, w, lw);
    c.fillStyle = 'rgba(255,255,255,0.95)'; c.fillRect(-w / 2, sy + lw / 2, w, lw * 0.9);
    c.restore();
    casePath(c, w); caseEdge(c, w);
  }
  /** El frente, de la boca para abajo (tapa los tallos de los audífonos). */
  function caseFront(c, w, k) {
    const sy = caseSeam(w), rim = Math.max(0.7, w * 0.012);
    c.save();
    c.beginPath(); c.rect(-w, sy, w * 2, w); mouthPath(c, w, 0, true); c.clip('evenodd');
    c.beginPath(); c.rect(-w, sy, w * 2, w); c.clip();
    c.save(); casePath(c, w); c.clip(); casePlastic(c, w, k); c.restore();
    casePath(c, w); caseEdge(c, w);
    c.restore();
    // canto pulido de la boca
    c.save(); c.beginPath(); c.rect(-w, sy, w * 2, w); c.clip();
    casePath(c, w); c.clip();
    c.strokeStyle = 'rgba(120,121,132,0.32)'; c.lineWidth = rim; mouthPath(c, w, -rim * 0.9); c.stroke();
    c.strokeStyle = '#FFFFFF'; c.lineWidth = rim; mouthPath(c, w, rim * 0.1); c.stroke();
    c.restore();
  }
  /** La boca: el canto de atrás, el hueco en sombra y los dos pozos. */
  function caseMouth(c, w, k) {
    const sy = caseSeam(w), m = w * CASE.mouth;
    mouthPath(c, w, 0); c.fillStyle = '#F4F4F7'; c.fill();
    c.save(); mouthPath(c, w, w * 0.02); c.clip();
    const g = c.createLinearGradient(0, sy - m, 0, sy + m); g.addColorStop(0, '#9C9DA8'); g.addColorStop(0.5, '#C8C8CF'); g.addColorStop(1, '#DCDCE3');
    c.fillStyle = g; c.fillRect(-w / 2, sy - m, w, m * 2);
    for (const side of [-1, 1]) {
      const wx = side * w * 0.215, wg = c.createRadialGradient(wx, sy + m * 0.1, 0, wx, sy + m * 0.1, w * 0.15);
      wg.addColorStop(0, '#24252B'); wg.addColorStop(0.62, '#4B4C55'); wg.addColorStop(1, 'rgba(122,123,134,0)');
      c.fillStyle = wg; c.save(); c.translate(0, sy + m * 0.1); c.scale(1, 0.24); c.translate(0, -(sy + m * 0.1)); c.beginPath(); c.arc(wx, sy + m * 0.1, w * 0.15, 0, Math.PI * 2); c.fill(); c.restore();
    }
    c.restore();
  }
  /** La tapa girada a: 0 = cerrada, 1 rad = a medias, CASE.open = abierta del todo (se le ve el interior). */
  function caseLid(c, w, k, a) {
    const hinge = caseSeam(w) - w * CASE.mouth * 0.55 * Math.min(1, a), inH = w * CASE.d * Math.sin(a), outH = w * CASE.seam * Math.max(0, Math.cos(a));
    const total = inH + outH, top = hinge - total, W = w * 0.985;
    // por fuera: el mismo plástico; se oscurece al inclinarse hacia atrás
    const r = Math.min(w * 0.335, total * 0.98), bot = Math.min(inH / 2, w * CASE.d / 2);
    c.save();
    c.beginPath(); c.moveTo(-W / 2, hinge - bot);
    c.bezierCurveTo(-W / 2, hinge - bot - (total - bot) * 0.62, -W / 2 + r * 0.42, top, -W / 2 + r, top);
    c.lineTo(W / 2 - r, top);
    c.bezierCurveTo(W / 2 - r * 0.42, top, W / 2, hinge - bot - (total - bot) * 0.62, W / 2, hinge - bot);
    c.bezierCurveTo(W / 2, hinge - bot * 0.4, W / 2 - bot * 0.5, hinge, W / 2 - bot, hinge);
    c.lineTo(-W / 2 + bot, hinge);
    c.bezierCurveTo(-W / 2 + bot * 0.5, hinge, -W / 2, hinge - bot * 0.4, -W / 2, hinge - bot);
    c.closePath();
    const og = c.createLinearGradient(0, top, 0, hinge); og.addColorStop(0, '#FFFFFF'); og.addColorStop(0.55, '#F3F3F6'); og.addColorStop(1, '#D9DAE1');
    if (outH > 0.2) { c.fillStyle = og; c.fill(); caseEdge(c, w); }
    c.restore();
    if (inH < 0.6) return;
    // por dentro: canto claro, cavidad en sombra por arriba y los dos huecos donde encajan las cabezas
    const pill = (inset) => squirclePath(c, -W / 2 + inset, hinge - inH + inset * Math.sin(a), W - inset * 2, Math.max(0.2, inH - inset * 2 * Math.sin(a)), Math.max(0.1, inH / 2 - inset * Math.sin(a)), 0.3);
    c.save();
    pill(w * 0.004); const rg = c.createLinearGradient(0, hinge - inH, 0, hinge); rg.addColorStop(0, '#FFFFFF'); rg.addColorStop(1, '#E4E4EA'); c.fillStyle = rg; c.fill(); if (outH <= 0.2) caseEdge(c, w);
    pill(w * 0.03); c.clip();
    const ig = c.createLinearGradient(0, hinge - inH, 0, hinge); ig.addColorStop(0, '#A4A5AF'); ig.addColorStop(0.34, '#C6C7CE'); ig.addColorStop(0.8, '#E3E3E9'); ig.addColorStop(1, '#F1F1F4');
    c.fillStyle = ig; c.fillRect(-w / 2, hinge - inH, w, inH);
    for (const side of [-1, 1]) {
      const hx = side * w * 0.215, hy = hinge - inH * 0.5, hr = w * 0.165;
      c.save(); c.translate(hx, hy); c.scale(1, Math.max(0.05, Math.sin(a)) * 0.78);
      const hg = c.createRadialGradient(0, -hr * 0.25, hr * 0.1, 0, 0, hr); hg.addColorStop(0, 'rgba(116,117,128,0.6)'); hg.addColorStop(0.72, 'rgba(142,143,154,0.32)'); hg.addColorStop(1, 'rgba(255,255,255,0.0)');
      c.fillStyle = hg; c.beginPath(); c.arc(0, 0, hr, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = w * 0.007; c.beginPath(); c.arc(0, 0, hr * 0.93, Math.PI * 0.12, Math.PI * 0.88); c.stroke();
      c.restore();
    }
    c.restore();
    // bisagra metálica, en el centro
    const bw = w * 0.3, bh = Math.max(0.8, w * 0.02), bg = c.createLinearGradient(-bw / 2, 0, bw / 2, 0);
    bg.addColorStop(0, '#8E909C'); bg.addColorStop(0.3, '#E8E9EE'); bg.addColorStop(0.55, '#A9ABB6'); bg.addColorStop(0.8, '#F0F0F4'); bg.addColorStop(1, '#8E909C');
    c.save(); c.globalAlpha *= clamp((a - 0.9) / 0.5, 0, 1); c.fillStyle = bg; rrect(c, -bw / 2, hinge - bh * 0.9, bw, bh, bh / 2); c.fill(); c.restore();
  }
  /** Luz de estado: un puntito hundido en el plástico, con su halo cuando está encendida. on: 0 → 1. */
  function caseLed(ctx, x, y, w, color, on) {
    const ly = y + caseSeam(w) + w * 0.17, lr = Math.max(0.85, w * 0.0165);
    ctx.fillStyle = 'rgba(60,62,76,0.32)'; ctx.beginPath(); ctx.arc(x, ly, lr * 1.35, 0, Math.PI * 2); ctx.fill();
    if (!color || on <= 0) return;
    ctx.save(); ctx.globalAlpha *= on;
    const hr = lr * 4.2, hg = ctx.createRadialGradient(x, ly, lr * 0.5, x, ly, hr);
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, ly, lr, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha *= 0.5; hg.addColorStop(0, color); hg.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(x, ly, hr, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  const caseShadow = (c, w, k) => { c.save(); c.globalAlpha *= 0.45; soft(c, k, w * 0.03); c.fillStyle = '#000'; c.beginPath(); c.ellipse(0, w * CASE.h * 0.515, w * 0.36, w * 0.032, 0, 0, Math.PI * 2); c.fill(); c.restore(); };
  // Estuche cerrado, centrado en (cx, cy). s: tamaño (el ancho es 1,26 s); led: color de la luz; lift: cuánto flota.
  function budsCase(ctx, cx, cy, s, led, lift = 0) {
    const w = s * 1.26;
    stamp(ctx, 'cerrado' + w.toFixed(1), cx, cy, w * 0.56, w * 0.47, (c, k) => { caseShadow(c, w, k); caseClosed(c, w, k); }, lift);
    caseLed(ctx, cx, cy + lift, w, led, 1);
  }
  // El estuche abriéndose. lid: 0 cerrado → 1 abierto; out: 0 los audífonos dentro → 1 fuera, flotando;
  // on: la luz de estado. (cx, cy): el centro del estuche cerrado. La abertura se dibuja de atrás hacia delante.
  function budsCaseOpen(ctx, cx, cy, w, o) {
    if (o.lid <= 0.001) { budsCase(ctx, cx, cy, w / 1.26, null); caseLed(ctx, cx, cy, w, o.led, o.on); return; }
    const sy0 = cy + caseSeam(w), a = CASE.open * o.lid, hw = w * 0.56, hh = w * 0.8, key = w.toFixed(1);
    stamp(ctx, 'sombra' + key, cx, cy, hw, hh, (c, k) => caseShadow(c, w, k));
    if (o.lid > 0.999 && o.lid < 1.001) stamp(ctx, 'tapa' + key, cx, cy, hw, hh, (c, k) => caseLid(c, w, k, CASE.open));
    else { ctx.save(); ctx.translate(cx, cy); caseLid(ctx, w, 1, a); ctx.restore(); }
    stamp(ctx, 'boca' + key, cx, cy, hw, hh, (c, k) => caseMouth(c, w, k));
    // dentro, las cabezas asoman por la boca; al salir suben, crecen un poco y se separan
    const lip = a < 1.2 ? sy0 - w * (CASE.d * Math.sin(a) - 0.03) : -1e4;
    const e = o.out, bh = w * (0.5 + 0.2 * e), f = o.float || 0;
    for (const [side, dir] of [['right', 1], ['left', -1]]) {
      const y0 = sy0 + bh * 0.5 - w * 0.2, y1 = cy - w * (dir > 0 ? 0.68 : 0.57), y = y0 + (y1 - y0) * e + f * dir * e;
      const x = cx + dir * w * (0.215 + 0.045 * e);
      ctx.save();
      if (e < 0.98) { const cut = sy0 + w * CASE.mouth * 0.7, top = Math.max(lip, cy - w * 3); ctx.beginPath(); ctx.rect(cx - w, top, w * 2, Math.max(0, cut - top)); ctx.clip(); }
      budOne(ctx, x, y, bh, side, 0);
      ctx.restore();
    }
    stamp(ctx, 'frente' + key, cx, cy, hw, hh, (c, k) => caseFront(c, w, k));
    caseLed(ctx, cx, cy, w, o.led, o.on);
  }
  // Los tiempos del aviso: entra, se abre la tapa, salen los audífonos y se enciende la luz.
  const BUDS_OPEN = { lid: 1, out: 1, down: 1, on: 1 };
  function budsOpening(p) {
    if (p >= 1.6) return BUDS_OPEN;
    return { lid: p < 0.36 ? 0 : p >= 1.05 ? 1 : easeSpring((p - 0.36) / 0.69), down: smooth((p - 0.4) / 0.75), out: easeOut(clamp((p - 0.72) / 0.88, 0, 1)), on: smooth((p - 0.95) / 0.35) };
  }
  // pila horizontal como la del sistema: el relleno sube suave y brilla un momento al llenarse
  function batteryCap(ctx, x, y, w, h, frac, k, t) {
    const col = frac <= 0.2 ? C.red : C.green, f = clamp(frac * k, 0, 1);
    stroke(ctx, 1.2, 'rgba(255,255,255,0.38)'); rrect(ctx, x, y, w, h, h * 0.32); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.38)'; rrect(ctx, x + w + 1.5, y + h * 0.3, 2, h * 0.4, 1); ctx.fill();
    const iw = w - 4, ih = h - 4;
    ctx.fillStyle = col; rrect(ctx, x + 2, y + 2, Math.max(ih * 0.6, iw * f), ih, ih * 0.3); ctx.fill();
    if (k < 1.2) { ctx.save(); rrect(ctx, x + 2, y + 2, iw * f, ih, ih * 0.3); ctx.clip();
      const sx = x + 2 + iw * f, g = ctx.createLinearGradient(sx - 14, 0, sx, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, `rgba(255,255,255,${0.55 * (1 - clamp(k - 0.2, 0, 1))})`);
      ctx.fillStyle = g; ctx.fillRect(sx - 14, y, 14, h); ctx.restore(); }
  }
  function bolt(ctx, x, y, s, col) {
    ctx.fillStyle = col || '#FFD60A'; ctx.beginPath(); ctx.moveTo(x + s * 0.2, y - s * 0.5); ctx.lineTo(x - s * 0.25, y + s * 0.08); ctx.lineTo(x + s * 0.02, y + s * 0.08); ctx.lineTo(x - s * 0.12, y + s * 0.5); ctx.lineTo(x + s * 0.3, y - s * 0.1); ctx.lineTo(x + s * 0.03, y - s * 0.1); ctx.closePath(); ctx.fill();
  }
  // Michi con audífonos puestos (bolitas blancas a los lados de la cabeza)
  function kittenBuds(ctx, cx, cy, h, o) {
    kitten(ctx, 'sentado', cx, cy, h, 0, o);
    const bb = bounds('sentado'), px = h / bb.h, ox = cx - (bb.w * px) / 2, oy = cy - (bb.h * px) / 2;
    [[8, -1], [21, 1]].forEach(([col, side]) => {
      const x = ox + (col - bb.x0 + 0.5) * px + side * px * 0.4, y = oy + (7.5 - bb.y0) * px;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(x, y, px * 1.1, px * 0.95, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.arc(x - side * px * 0.3, y, px * 0.3, 0, Math.PI * 2); ctx.fill();
    });
  }
  const ANC = [['off', 'Apagado', 'Sin control de ruido'], ['cancel', 'Cancelación', 'Bloquea el ruido de afuera'], ['amb', 'Ambiente', 'Oyes lo que pasa alrededor'], ['adapt', 'Adaptativo', 'Se ajusta según el lugar']];
  // ícono de cada modo, animado: la cancelación cierra ondas hacia adentro, el ambiente las abre hacia afuera
  function ancIcon(ctx, cx, cy, r, mode, t, col) {
    col = col || '#fff';
    stroke(ctx, Math.max(1.2, r * 0.13), col);
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2); ctx.stroke();
    if (mode === 'off') { ctx.beginPath(); ctx.moveTo(cx - r * 0.75, cy + r * 0.75); ctx.lineTo(cx + r * 0.75, cy - r * 0.75); ctx.stroke(); return; }
    if (mode === 'cancel') { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2); ctx.fill(); }
    if (mode === 'adapt') { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, Math.PI / 2, Math.PI * 1.5); ctx.fill(); }
    for (let i = 0; i < 2; i++) {
      let ph = (t * 0.9 + i / 2) % 1; if (mode === 'cancel') ph = 1 - ph;
      if (mode === 'adapt') ph = (Math.sin(t * 1.4 + i * 3.1) + 1) / 2;
      ctx.save(); ctx.globalAlpha *= Math.sin(ph * Math.PI) * 0.9; stroke(ctx, Math.max(1, r * 0.1), col);
      ctx.beginPath(); ctx.arc(cx, cy, r * (0.55 + ph * 0.5), 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
  }
  // archivos de muestra: imagen, PDF y comprimido, con la esquina doblada
  const FILES = [['foto-playa.jpg', 'img'], ['informe.pdf', 'pdf'], ['proyecto.zip', 'zip']];
  function sheet(ctx, x, y, w) {
    const h = w * 1.22, f = w * 0.26;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = w * 0.18; ctx.shadowOffsetY = w * 0.06;
    ctx.fillStyle = '#F4F4F7'; ctx.beginPath(); ctx.moveTo(x + w * 0.12, y); ctx.lineTo(x + w - f, y); ctx.lineTo(x + w, y + f); ctx.lineTo(x + w, y + h - w * 0.12);
    ctx.quadraticCurveTo(x + w, y + h, x + w - w * 0.12, y + h); ctx.lineTo(x + w * 0.12, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - w * 0.12); ctx.lineTo(x, y + w * 0.12); ctx.quadraticCurveTo(x, y, x + w * 0.12, y); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#D2D2D8'; ctx.beginPath(); ctx.moveTo(x + w - f, y); ctx.lineTo(x + w - f, y + f); ctx.lineTo(x + w, y + f); ctx.fill();
  }
  // un archivo de verdad: la hoja con su extensión, del color de cada familia
  const EXT_COLORS = [
    [/^pdf$/, '#FF453A'], [/^(docx?|odt|rtf|pages)$/, '#2F7BE0'], [/^(xlsx?|csv|ods|numbers)$/, '#1FA463'], [/^(pptx?|odp|key)$/, '#EE7A35'],
    [/^(zip|rar|7z|gz|tar)$/, '#6A6A72'], [/^(mp3|wav|flac|m4a|ogg|opus)$/, '#FF2D6F'], [/^(mp4|mkv|mov|avi|webm)$/, '#6E5BF2'],
    [/^(png|jpe?g|jfif|gif|webp|svg|bmp|avif|heic|heif|tiff?|ico|psd|ai|fig)$/, '#12A5C4'], [/^(js|ts|jsx|tsx|py|java|cs|cpp|c|h|html?|css|json|xml|ya?ml|sql|php|go|rs|sh|ps1|bat)$/, '#1D9A8A'],
  ];
  function docTile(ctx, x, y, w, ext) {
    const h = w * 1.22, tag = String(ext || '').toLowerCase().slice(0, 5);
    sheet(ctx, x, y, w);
    ctx.fillStyle = '#C9C9D0';
    for (let i = 0; i < 3; i++) { rrect(ctx, x + w * 0.16, y + h * (0.32 + i * 0.12), w * (i === 2 ? 0.42 : 0.66), Math.max(1.4, h * 0.04), 1); ctx.fill(); }
    if (!tag) return;
    const hit = EXT_COLORS.find(([re]) => re.test(tag)), size = Math.min(w * 0.23, (w * 0.86) / (tag.length * 0.72));
    ctx.fillStyle = hit ? hit[1] : '#7B7B84'; rrect(ctx, x + w * 0.09, y + h * 0.69, w * 0.82, h * 0.21, w * 0.08); ctx.fill();
    text(ctx, tag.toUpperCase(), x + w / 2, y + h * 0.797, size, 800, '#fff', 'center');
  }
  function folderTile(ctx, x, y, w) {
    const h = w * 0.8;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = w * 0.16; ctx.shadowOffsetY = w * 0.05;
    ctx.fillStyle = '#3C93E8'; rrect(ctx, x, y, w * 0.46, h * 0.4, w * 0.09); ctx.fill(); rrect(ctx, x, y + h * 0.11, w, h * 0.8, w * 0.1); ctx.fill(); ctx.restore();
    const g = ctx.createLinearGradient(0, y + h * 0.24, 0, y + h); g.addColorStop(0, '#7CC4FF'); g.addColorStop(1, '#52A6F5');
    ctx.fillStyle = g; rrect(ctx, x, y + h * 0.24, w, h * 0.76, w * 0.1); ctx.fill();
  }
  function fileTile(ctx, x, y, w, kind) {
    const h = w * 1.22;
    sheet(ctx, x, y, w);
    if (kind === 'img') { const g = ctx.createLinearGradient(0, y + h * 0.3, 0, y + h * 0.85); g.addColorStop(0, '#F7A35C'); g.addColorStop(1, '#5B8CFF'); ctx.fillStyle = g; rrect(ctx, x + w * 0.14, y + h * 0.3, w * 0.72, h * 0.5, w * 0.08); ctx.fill(); ctx.fillStyle = '#FFE3B0'; ctx.beginPath(); ctx.arc(x + w * 0.62, y + h * 0.45, w * 0.09, 0, 7); ctx.fill(); ctx.fillStyle = '#3B2A5C'; ctx.beginPath(); ctx.moveTo(x + w * 0.14, y + h * 0.8); ctx.lineTo(x + w * 0.4, y + h * 0.55); ctx.lineTo(x + w * 0.62, y + h * 0.8); ctx.fill(); }
    if (kind === 'pdf') { ctx.fillStyle = '#C9C9D0'; for (let i = 0; i < 4; i++) ctx.fillRect(x + w * 0.16, y + h * (0.32 + i * 0.1), w * (i === 3 ? 0.4 : 0.66), Math.max(1, h * 0.035)); ctx.fillStyle = '#FF453A'; rrect(ctx, x + w * 0.14, y + h * 0.74, w * 0.5, h * 0.14, w * 0.05); ctx.fill(); text(ctx, 'PDF', x + w * 0.39, y + h * 0.81 + 0.5, w * 0.17, 800, '#fff', 'center'); }
    if (kind === 'zip') { ctx.fillStyle = '#8E8E96'; for (let i = 0; i < 6; i++) ctx.fillRect(x + w * 0.46 + (i % 2) * w * 0.08, y + h * (0.08 + i * 0.08), w * 0.08, h * 0.05); ctx.fillStyle = '#6A6A72'; rrect(ctx, x + w * 0.4, y + h * 0.58, w * 0.2, h * 0.16, w * 0.04); ctx.fill(); }
  }
  // bandeja: caja abierta con línea de borde
  function trayIcon(ctx, cx, cy, s, col) {
    stroke(ctx, Math.max(1.4, s * 0.1), col || '#fff');
    ctx.beginPath(); ctx.moveTo(cx - s * 0.5, cy - s * 0.05); ctx.lineTo(cx - s * 0.5, cy + s * 0.38); ctx.lineTo(cx + s * 0.5, cy + s * 0.38); ctx.lineTo(cx + s * 0.5, cy - s * 0.05); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - s * 0.5, cy + s * 0.1); ctx.lineTo(cx - s * 0.18, cy + s * 0.1); ctx.lineTo(cx - s * 0.1, cy + s * 0.22); ctx.lineTo(cx + s * 0.1, cy + s * 0.22); ctx.lineTo(cx + s * 0.18, cy + s * 0.1); ctx.lineTo(cx + s * 0.5, cy + s * 0.1); ctx.stroke();
  }
  // código QR decorativo (no lleva a ningún lado): cuadritos fijos y las tres esquinas
  function fakeQR(ctx, x, y, s) {
    ctx.fillStyle = '#fff'; rrect(ctx, x, y, s, s, s * 0.08); ctx.fill();
    const n = 21, m = s * 0.08, c = (s - 2 * m) / n; ctx.fillStyle = '#000';
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = ((i * 73 + j * 151 + i * j * 17) % 11); if (v < 5) ctx.fillRect(x + m + i * c, y + m + j * c, c + 0.2, c + 0.2); }
    [[0, 0], [n - 7, 0], [0, n - 7]].forEach(([i, j]) => { ctx.fillStyle = '#fff'; ctx.fillRect(x + m + i * c - c * 0.5, y + m + j * c - c * 0.5, c * 8, c * 8); ctx.fillStyle = '#000'; ctx.fillRect(x + m + i * c, y + m + j * c, c * 7, c * 7); ctx.fillStyle = '#fff'; ctx.fillRect(x + m + (i + 1) * c, y + m + (j + 1) * c, c * 5, c * 5); ctx.fillStyle = '#000'; ctx.fillRect(x + m + (i + 2) * c, y + m + (j + 2) * c, c * 3, c * 3); });
  }
  // teléfono: auricular dibujado a mano; rot gira el auricular (colgar)
  function phoneIcon(ctx, cx, cy, s, col, rot) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot || 0); ctx.fillStyle = col || '#fff';
    ctx.beginPath(); ctx.moveTo(-s * 0.42, -s * 0.12); ctx.quadraticCurveTo(-s * 0.46, -s * 0.42, -s * 0.2, -s * 0.44); ctx.lineTo(-s * 0.06, -s * 0.2);
    ctx.quadraticCurveTo(-s * 0.1, -s * 0.02, -s * 0.22, 0.02 * s); ctx.quadraticCurveTo(-s * 0.08, s * 0.2, s * 0.06, s * 0.28);
    ctx.quadraticCurveTo(s * 0.12, s * 0.12, s * 0.26, s * 0.12); ctx.lineTo(s * 0.44, s * 0.28); ctx.quadraticCurveTo(s * 0.42, s * 0.52, s * 0.14, s * 0.46);
    ctx.quadraticCurveTo(-s * 0.34, s * 0.3, -s * 0.42, -s * 0.12); ctx.fill(); ctx.restore();
  }
  // íconos de los avisos de teclado, animados con k (0..1 desde que salió el aviso)
  const CUE = {
    'caps-on': ['Mayúsculas', 'Activadas'], 'caps-off': ['Mayúsculas', 'Desactivadas'], shift: ['Shift', 'Pulsada'],
    copy: ['Copiado', ['Ctrl', 'C']], cut: ['Cortado', ['Ctrl', 'X']], paste: ['Pegado', ['Ctrl', 'V']], 'app-paste': ['Pegando…', ''], 'select-all': ['Todo seleccionado', ['Ctrl', 'A']],
  };
  function cueIcon(ctx, kind, cx, cy, k, t) {
    const w = '#fff';
    if (kind === 'caps-on' || kind === 'caps-off' || kind === 'shift') {
      // tecla con flecha; en Bloq Mayús la lucecita se prende o se apaga
      stroke(ctx, 1.6, w); rrect(ctx, cx - 9, cy - 9, 18, 18, 4.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy - 5); ctx.lineTo(cx - 4.5, cy); ctx.lineTo(cx - 2, cy); ctx.lineTo(cx - 2, cy + 3); ctx.lineTo(cx + 2, cy + 3); ctx.lineTo(cx + 2, cy); ctx.lineTo(cx + 4.5, cy); ctx.closePath(); ctx.stroke();
      if (kind !== 'shift') { const on = kind === 'caps-on' ? smooth(k / 0.3) : 1 - smooth(k / 0.3); ctx.save(); ctx.shadowColor = C.green; ctx.shadowBlur = 8 * on; ctx.fillStyle = `rgba(52,199,89,${0.25 + 0.75 * on})`; ctx.beginPath(); ctx.arc(cx + 5, cy - 5, 1.8, 0, 7); ctx.fill(); ctx.restore(); }
      else { ctx.save(); ctx.globalAlpha *= 1 - smooth(k / 0.4); ctx.fillStyle = 'rgba(255,255,255,0.35)'; rrect(ctx, cx - 9, cy - 9, 18, 18, 4.5); ctx.fill(); ctx.restore(); }
    } else if (kind === 'copy') {
      // dos hojas: la de adelante se separa de la de atrás
      const o = 4 * easeSpring(clamp(k / 0.5, 0, 1));
      stroke(ctx, 1.5, 'rgba(255,255,255,0.55)'); rrect(ctx, cx - 7, cy - 8, 11, 13, 2.5); ctx.stroke();
      ctx.fillStyle = '#000'; rrect(ctx, cx - 4 + o * 0.6, cy - 5 + o * 0.5, 11, 13, 2.5); ctx.fill(); stroke(ctx, 1.6, w); ctx.stroke();
    } else if (kind === 'cut') {
      // tijeras que cortan dos veces
      const a = 0.35 * Math.abs(Math.sin(clamp(k / 0.6, 0, 1) * Math.PI * 2));
      [-1, 1].forEach((sd) => { ctx.save(); ctx.translate(cx + 2, cy); ctx.rotate(sd * a); stroke(ctx, 1.6, w); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(9, -sd * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(-5, sd * 4, 3, 0, 7); ctx.stroke(); ctx.restore(); });
    } else if (kind === 'paste') {
      // la hoja baja a la tabla
      const d = 7 * (1 - easeSpring(clamp(k / 0.55, 0, 1)));
      stroke(ctx, 1.6, w); rrect(ctx, cx - 7, cy - 7, 14, 17, 3); ctx.stroke(); ctx.fillStyle = w; rrect(ctx, cx - 3.5, cy - 9, 7, 4, 1.5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; rrect(ctx, cx - 4, cy - 2 - d, 8, 9, 1.5); ctx.fill();
    } else if (kind === 'select-all') {
      // marco punteado que se llena
      ctx.save(); ctx.setLineDash([2.5, 2.5]); ctx.lineDashOffset = -t * 12; stroke(ctx, 1.5, w); rrect(ctx, cx - 9, cy - 8, 18, 16, 3); ctx.stroke(); ctx.restore();
      ctx.fillStyle = `rgba(10,132,255,${0.7 * smooth(k / 0.4)})`; rrect(ctx, cx - 7, cy - 6, 14 * smooth(k / 0.4), 12, 2); ctx.fill();
    }
  }
  function keyChips(ctx, keys, rx, cy) {
    let x = rx; ctx.font = `600 11px ${FONT}`;
    for (let i = keys.length - 1; i >= 0; i--) { const w = Math.max(20, ctx.measureText(keys[i]).width + 12); x -= w; ctx.fillStyle = 'rgba(255,255,255,0.14)'; rrect(ctx, x, cy - 10, w, 20, 6); ctx.fill(); text(ctx, keys[i], x + w / 2, cy + 0.5, 11, 600, C.text, 'center'); x -= 4; }
  }
  function note(ctx, x, y, s, color) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, s * 0.55, s * 0.42, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(x + s * 0.42, y - s * 1.6, s * 0.18, s * 1.6);
    ctx.beginPath(); ctx.moveTo(x + s * 0.6, y - s * 1.6); ctx.quadraticCurveTo(x + s * 1.3, y - s * 1.3, x + s * 1.1, y - s * 0.7); ctx.lineTo(x + s * 0.6, y - s * 1.1); ctx.fill();
  }
  // Gatito que baila: se balancea al ritmo, con audífonos y notas que suben con los colores de la carátula
  function kittenDJ(ctx, cx, cy, h, t, alpha) {
    if (alpha != null && alpha <= 0.01) return;
    ctx.save(); if (alpha != null) ctx.globalAlpha *= alpha;
    const beat = Math.abs(Math.sin(t * 4.4));
    const cols = ['#F7A35C', '#F2795A', '#C9A7FF'];
    for (let i = 0; i < 3; i++) {
      const ph = ((t * 0.55 + i / 3) % 1);
      const nx = cx + h * 0.55 + Math.sin(ph * 6 + i) * h * 0.12 - i * h * 0.12, ny = cy - h * 0.1 - ph * h * 0.9;
      ctx.save(); ctx.globalAlpha *= Math.sin(ph * Math.PI); note(ctx, nx, ny, h * 0.1, cols[i]); ctx.restore();
    }
    ctx.translate(cx, cy + h / 2); ctx.rotate(Math.sin(t * 2.2) * 0.07); ctx.scale(1 + 0.03 * beat, 1 - 0.04 * beat); ctx.translate(-cx, -(cy + h / 2));
    kitten(ctx, 'sentado', cx, cy - beat * h * 0.04, h);
    headphones(ctx, cx, cy - beat * h * 0.04, h, '#F7A35C');
    ctx.restore();
  }
  const GLOW = ['#FF9A3C', '#FF5E8A', '#B36BFF', '#5B8CFF', '#36D1E6', '#FF9A3C'];
  // Borde de luz de varios colores que gira y respira mientras la IA trabaja
  // Luces de IA: un borde de colores que gira, respira y se derrama en un halo suave.
  // En la app (navegador) el halo desenfocado se pinta una sola vez por tamaño en una
  // máscara y cada fotograma solo se rellena con los colores que giran: igual de
  // bonito, mucho más barato. energy (0–1): la voz o la IA trabajando lo encienden más.
  const glowMasks = new Map();
  let glowTmp = null;
  function glowMask(w, h, r, sc, s, round) {
    // Medidas redondeadas: mientras la isla cambia de tamaño o la luz se enciende, la
    // máscara se reutiliza (antes se creaba una nueva casi en cada fotograma: más RAM y tirones)
    w = Math.max(8, Math.round(w / 8) * 8); h = Math.max(8, Math.round(h / 8) * 8);
    r = Math.round(r / 2) * 2; sc = Math.round(sc * 20) / 20;
    const key = [w, h, r, sc, s, round ? 1 : 0].join('|');
    let m = glowMasks.get(key);
    if (m) { glowMasks.delete(key); glowMasks.set(key, m); return m; }
    const pad = Math.ceil(60 * sc + 6);
    const cv = document.createElement('canvas');
    cv.width = Math.ceil((w + pad * 2) * s); cv.height = Math.ceil((h + pad * 2) * s);
    const g = cv.getContext('2d'); g.scale(s, s);
    // halo ancho, halo medio y el filo nítido: las mismas tres capas del borrador
    [[34 * sc, 18 * sc, 0.5], [12 * sc, 6 * sc, 0.85], [3 * Math.max(sc, 0.6), 0, 1]].forEach(([lw, bl, a]) => {
      g.save(); g.globalAlpha = a; if (bl) g.filter = `blur(${bl}px)`;
      if (round) { g.beginPath(); g.roundRect(pad, pad, w, h, r); } else squirclePath(g, pad, pad, w, h, r, 0.6);
      g.lineWidth = lw; g.strokeStyle = '#fff'; g.stroke(); g.restore();
    });
    m = { cv, pad, w, h };
    // al sacar una máscara vieja se suelta su memoria YA (ancho 0): si no, en Windows la GPU la
    // guarda hasta que el recolector de JS pase, y con el panel cambiando de tamaño se juntaban
    // cientos de máscaras (más de 1 GB en el proceso de la GPU)
    while (glowMasks.size >= 8) { const k0 = glowMasks.keys().next().value; freeCanvas(glowMasks.get(k0)?.cv); glowMasks.delete(k0); }
    glowMasks.set(key, m);
    return m;
  }
  function glowPaint(ctx, b, m, s, angle, cols, alpha, grow) {
    const W = m.cv.width, Hh = m.cv.height;
    if (!glowTmp) glowTmp = document.createElement('canvas');
    if (glowTmp.width < W || glowTmp.height < Hh) { glowTmp.width = Math.max(glowTmp.width, W); glowTmp.height = Math.max(glowTmp.height, Hh); }
    const g = glowTmp.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'copy'; g.globalAlpha = 1;
    const cx = W / 2, cy = Hh / 2;
    let grad;
    if (g.createConicGradient) { grad = g.createConicGradient(angle, cx, cy); cols.forEach((c, i) => grad.addColorStop(i / (cols.length - 1), c)); }
    else { grad = g.createLinearGradient(0, 0, W, Hh); cols.forEach((c, i) => grad.addColorStop(i / (cols.length - 1), c)); }
    g.fillStyle = grad; g.fillRect(0, 0, W, Hh);
    g.globalCompositeOperation = 'destination-in'; g.drawImage(m.cv, 0, 0);
    // se estira a la medida exacta de la isla (la máscara está redondeada a 8 px)
    const dw = b.w + m.pad * 2, dh = b.h + m.pad * 2, gx = (dw * (grow - 1)) / 2, gy = (dh * (grow - 1)) / 2;
    ctx.save(); ctx.globalAlpha *= alpha;
    ctx.drawImage(glowTmp, 0, 0, W, Hh, b.x - m.pad - gx, b.y - m.pad - gy, dw + gx * 2, dh + gy * 2);
    ctx.restore();
  }
  /** Suelta las máscaras de luz guardadas (la isla lleva rato quieta): menos RAM. */
  // iconos pequeños de los atajos de IA (líneas finas, como los de sistema)
  function toolIcon(ctx, key, cx, cy, col) {
    ctx.save(); stroke(ctx, 1.6, col); ctx.fillStyle = col;
    if (key === 'quick') {
      // destello de cuatro puntas
      ctx.beginPath(); ctx.moveTo(cx, cy - 7.5); ctx.quadraticCurveTo(cx + 1, cy - 1, cx + 7.5, cy); ctx.quadraticCurveTo(cx + 1, cy + 1, cx, cy + 7.5); ctx.quadraticCurveTo(cx - 1, cy + 1, cx - 7.5, cy); ctx.quadraticCurveTo(cx - 1, cy - 1, cx, cy - 7.5); ctx.fill();
    } else if (key === 'ocr') {
      // esquinas de recorte y dos líneas de texto
      for (const [qx, qy, sx, sy] of [[cx - 7, cy - 7, 1, 1], [cx + 7, cy - 7, -1, 1], [cx - 7, cy + 7, 1, -1], [cx + 7, cy + 7, -1, -1]]) { ctx.beginPath(); ctx.moveTo(qx + sx * 4, qy); ctx.lineTo(qx, qy); ctx.lineTo(qx, qy + sy * 4); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(cx - 3.5, cy - 1.8); ctx.lineTo(cx + 3.5, cy - 1.8); ctx.moveTo(cx - 3.5, cy + 1.8); ctx.lineTo(cx + 1.5, cy + 1.8); ctx.stroke();
    } else if (key === 'voice') {
      // micrófono
      rrect(ctx, cx - 3, cy - 8, 6, 10.5, 3); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy - 1.5, 6, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy + 4.5); ctx.lineTo(cx, cy + 8); ctx.stroke();
    } else {
      // traducir: «A» y un carácter
      text(ctx, '文', cx - 3.5, cy - 1, 10, 600, col, 'center');
      text(ctx, 'A', cx + 4, cy + 3.5, 10, 700, col, 'center');
    }
    ctx.restore();
  }
  // la hojita del modo eficiencia (verde del sistema), centrada en (cx, cy)
  function ecoLeaf(ctx, cx, cy, s, a) {
    ctx.save(); ctx.globalAlpha *= a;
    ctx.translate(cx, cy); ctx.scale(s, s); ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = '#30D158';
    ctx.beginPath(); ctx.moveTo(-6, 0); ctx.quadraticCurveTo(0, -5.6, 6, 0); ctx.quadraticCurveTo(0, 5.6, -6, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4.2, 0); ctx.lineTo(4, 0); ctx.stroke();
    ctx.strokeStyle = '#30D158'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-8, 0.5); ctx.stroke();
    ctx.restore();
  }
  function freeCanvas(cv) { if (cv) { cv.width = 0; cv.height = 0; } }
  function dropCaches() {
    for (const m of glowMasks.values()) freeCanvas(m.cv);
    glowMasks.clear();
    if (blurLayer) { blurLayer.width = 1; blurLayer.height = 1; }
    if (glowTmp) { glowTmp.width = 1; glowTmp.height = 1; }
    if (softGlow) { softGlow.width = 1; softGlow.height = 1; }
    for (const s of SPRITES.values()) freeCanvas(s.cv);
    SPRITES.clear();
    // la luz de la portada en Música (se rehace sola al volver a abrirla)
    if (coverAmbient.cv) { freeCanvas(coverAmbient.cv); coverAmbient.cv = null; coverAmbient.key = null; }
    if (musicOnCover3.cv) { freeCanvas(musicOnCover3.cv); musicOnCover3.cv = null; }
  }
  const GLOW2 = ['#36D1E6', '#B36BFF', '#FF5E8A', '#FFB86B', '#5B8CFF', '#36D1E6'];
  // La luz de IA exactamente como en el borrador (anillo de colores con desenfoque). Se usa en el panel IA
  // y en IA rápida, donde el borrador es la medida.
  // ---------- piezas de Hey Michi ----------
  // el halo detrás de Michi: luz de colores suave que respira con tu voz; al pensar, un anillo que gira;
  // con el resultado, se queda de su color (verde o ámbar)
  function heyHalo(ctx, x, y, t, p, lvl, busy, tint) {
    const k = smooth(clamp(p / 0.45, 0, 1)), r = 22 + 5 * lvl;
    ctx.save();
    if ('filter' in ctx) ctx.filter = 'blur(7px)';
    if (tint) { ctx.fillStyle = rgbs(tint, 0.32); ctx.beginPath(); ctx.arc(x, y, 21, 0, Math.PI * 2); ctx.fill(); }
    else {
      let g;
      if (ctx.createConicGradient) { g = ctx.createConicGradient(t * (busy ? 2.4 : 0.9), x, y); GLOW.forEach((c, i) => g.addColorStop(i / (GLOW.length - 1), c)); }
      else { g = ctx.createLinearGradient(x - r, y - r, x + r, y + r); g.addColorStop(0, '#FF9A3C'); g.addColorStop(0.5, '#B36BFF'); g.addColorStop(1, '#36D1E6'); }
      ctx.globalAlpha *= k * (busy ? 0.42 : 0.38 + 0.32 * lvl);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    if (busy) { // pensando: un arco fino que da vueltas alrededor de Michi
      stroke(ctx, 1.6, 'rgba(255,255,255,0.75)'); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(x, y, 24, t * 5, t * 5 + 1.4); ctx.stroke(); ctx.lineCap = 'butt';
    }
  }
  function heyDots(ctx, x, y, t, rgb) {
    for (let i = 0; i < 3; i++) { const k = Math.max(0, Math.sin(t * 4 - i * 0.8)); ctx.fillStyle = rgbs(rgb, 0.35 + 0.65 * k); ctx.beginPath(); ctx.arc(x + i * 4.5, y - i * 3 - k * 1.5, 1.4 + i * 0.5, 0, Math.PI * 2); ctx.fill(); }
  }
  // lo que vas diciendo, palabra por palabra: nace borroso y se asienta en blanco (solo las últimas que caben)
  function heyWords(ctx, ws, x, y, maxW, t, size, align, settle) {
    ctx.font = `600 ${size}px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    let start = ws.length, used = 0;
    const ell = ctx.measureText('… ').width;
    while (start > 0) { const w2 = ctx.measureText(ws[start - 1].w + ' ').width; if (used + w2 > maxW - (start > 1 ? ell : 0)) break; used += w2; start--; }
    if (start > 0) used += ell; // lo que no cabe se corta por delante, con «…»
    let cx = align === 'center' ? x - (used - ctx.measureText(' ').width) / 2 : x;
    for (let i = start; i < ws.length; i++) {
      const k = clamp((t - ws[i].at) * 2.6, 0, 1), f = smooth(k), wd = ws[i].w;
      ctx.save(); ctx.globalAlpha *= Math.max(0.02, f) * (ws[i].final || settle ? 1 : 0.78);
      if (f < 0.98 && 'filter' in ctx) ctx.filter = `blur(${((1 - f) * 3).toFixed(2)}px)`;
      if (i === start && start > 0) { ctx.fillStyle = C.text2; ctx.fillText('…', cx, y); cx += ell; }
      ctx.fillStyle = C.text; ctx.fillText(wd, cx, y + (1 - f) * 4); ctx.restore();
      cx += ctx.measureText(wd + ' ').width;
    }
  }
  // la línea de estado: gris claro (se lee sobre negro); al pensar, un brillo la recorre
  function heyStatus(ctx, msg, x, y, t, shimmer, align, size) {
    ctx.font = `500 ${size || 12.5}px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = align || 'left';
    if (!shimmer) { ctx.fillStyle = C.text2; ctx.fillText(msg, x, y); return; }
    const w = ctx.measureText(msg).width, x0 = align === 'center' ? x - w / 2 : x;
    const sx = x0 + ((t * 0.8) % 1.4) * (w + 60) - 30, g = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0);
    g.addColorStop(0, C.text2); g.addColorStop(0.5, '#fff'); g.addColorStop(1, C.text2);
    ctx.fillStyle = g; ctx.fillText(msg, x, y);
  }
  function heyClose(ctx, x, y, a, r) {
    r = r || 13; ctx.save(); ctx.globalAlpha *= a;
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    const q = r * 0.31; stroke(ctx, 1.6, '#fff'); ctx.beginPath(); ctx.moveTo(x - q, y - q); ctx.lineTo(x + q, y + q); ctx.moveTo(x + q, y - q); ctx.lineTo(x - q, y + q); ctx.stroke();
    ctx.restore();
  }
  // la insignia del resultado: un check verde o una exclamación ámbar, con un borde negro para despegarla de Michi
  function heyBadge(ctx, x, y, r, tint, warn, p) {
    const pop = easeSpring(clamp((p - 0.15) / 0.45, 0, 1)); if (pop <= 0) return;
    ctx.save(); ctx.translate(x, y); ctx.scale(pop, pop);
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(0, 0, r + 2, 0, Math.PI * 2); ctx.fill();
    if (warn) {
      ctx.fillStyle = rgbs(tint); ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#000'; rrect(ctx, -1.2, -r * 0.55, 2.4, r * 0.68, 1.2); ctx.fill(); ctx.beginPath(); ctx.arc(0, r * 0.42, 1.4, 0, Math.PI * 2); ctx.fill();
    } else check(ctx, 0, 0, r, rgbs(tint), clamp((p - 0.25) / 0.35, 0, 1), 1.8);
    ctx.restore();
  }
  // la tarjeta de Hey Michi: Michi en lo alto con ondas que salen de él, tu frase debajo y una línea de estado
  function heyCard(ctx, b, t, p, d, o) {
    const cx = b.x + b.w / 2, my = b.y + 38, f = smooth(clamp((p - 0.1) / 0.35, 0, 1));
    const pop = easeSpring(clamp(p / 0.5, 0, 1));
    // ondas: anillos que se abren con tu voz (de colores); al pensar, un arco que gira
    if (o.busy) {
      heyHalo(ctx, cx, my, t, p, 0, true, null);
    } else {
      heyHalo(ctx, cx, my, t, p, o.lvl * 0.6, false, null);
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.7 + i / 3) % 1, a = Math.sin(ph * Math.PI) * 0.4 * o.lvl * pop;
        ctx.save(); ctx.globalAlpha *= a; stroke(ctx, 1, GLOW[(i * 2) % 5]);
        ctx.beginPath(); ctx.arc(cx, my, 30 + ph * 12, -0.95 * Math.PI, -0.05 * Math.PI); ctx.stroke(); ctx.restore();
      }
    }
    // Michi, grande y al centro
    // en su sitio de verdad (sin mover el lienzo): si viene de un aviso, Michi camina hasta aquí
    const size = 0.6 + 0.4 * pop;
    kitten(ctx, 'sentado', cx, my + 2 - 1.6 * o.lvl * size, 36 * size, 0, o.busy ? { look: 1, tilt: Math.sin(t * 1.8) * 0.08 } : { tilt: -0.04 - 0.12 * o.lvl + Math.sin(t * 2.4) * 0.035, squash: -0.06 * o.lvl });
    if (o.busy) heyDots(ctx, cx + 15, my - 14, t, [255, 255, 255]);
    // botones: × arriba a la izquierda; mientras escucha, terminar arriba a la derecha
    const by = b.y + 24;
    heyClose(ctx, b.x + 26, by, f, 12);
    ctx.save(); ctx.globalAlpha *= f; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(b.x + b.w - 26, by, 12, 0, Math.PI * 2); ctx.fill();
    if (o.busy) { stroke(ctx, 1.7, '#000'); ctx.beginPath(); ctx.arc(b.x + b.w - 26, by, 5.5, t * 6, t * 6 + 4.2); ctx.stroke(); }
    else { ctx.fillStyle = '#000'; rrect(ctx, b.x + b.w - 30, by - 4, 8, 8, 2); ctx.fill(); }
    ctx.restore();
    const tw = b.w - 48;
    ctx.save(); ctx.globalAlpha *= f;
    if (o.ws.length) heyWords(ctx, o.ws, cx, b.y + 76, tw, t, 15.5, 'center', o.busy);
    else text(ctx, o.busy ? 'Pensando…' : 'Te escucho', cx, b.y + 76, 15.5, 600, C.text, 'center');
    heyStatus(ctx, o.ws.length ? (o.busy ? 'Pensando…' : 'Escuchando') : (o.busy ? 'Un momento' : 'Di lo que necesitas'), cx, b.y + 97, t, o.busy, 'center');
    ctx.restore();
  }
  let softGlow = null;
  function draftGlow(ctx, b, r, t, k, sc) {
    sc = sc || 1;
    if (k <= 0.01) return;
    const pulse = 0.72 + 0.18 * Math.sin(t * 3.1) + 0.1 * Math.sin(t * 7.3);
    const grad = () => {
      let g;
      if (ctx.createConicGradient) { g = ctx.createConicGradient(t * 1.3, b.x + b.w / 2, b.y + b.h / 2); GLOW.forEach((c, i) => g.addColorStop(i / (GLOW.length - 1), c)); }
      else { g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h); GLOW.forEach((c, i) => g.addColorStop(i / (GLOW.length - 1), c)); }
      return g;
    };
    const gw = 0.35 + 0.65 * smooth(Math.min(1, k));
    const layers = [[30 * pulse * sc * gw, 16 * sc * gw, 0.55], [12 * pulse * sc * gw, 6 * sc * gw, 0.8], [3 * Math.max(sc, 0.6), 0, 0.95]];
    const strokeLayer = (g, [w, bl, a], soft) => {
      g.save(); g.globalAlpha *= a * k;
      if (bl && 'filter' in g) g.filter = `blur(${bl * soft}px)`;
      squirclePath(g, b.x, b.y, b.w, b.h, r, 0.6); g.lineWidth = w; g.strokeStyle = grad(); g.stroke();
      g.restore();
    };
    const tf = typeof document !== 'undefined' && ctx.getTransform ? ctx.getTransform() : null;
    if (!tf || tf.b || tf.c || !(tf.a > 0)) { layers.forEach((layer) => strokeLayer(ctx, layer, 1)); return; }
    // Lo difuminado se pinta a mitad de tamaño y se estira: se ve igual, porque no tiene detalle fino, y cuesta
    // la cuarta parte. Con un juego usando la tarjeta gráfica, desenfocar a tamaño completo frenaba la isla.
    const pad = 40, q = tf.a / 2, x0 = b.x - pad, y0 = b.y - pad, lw = b.w + pad * 2, lh = b.h + pad * 2;
    const pw = Math.ceil(lw * q), ph = Math.ceil(lh * q);
    if (!softGlow) softGlow = document.createElement('canvas');
    if (softGlow.width < pw || softGlow.height < ph) { softGlow.width = Math.max(softGlow.width, pw); softGlow.height = Math.max(softGlow.height, ph); }
    const g = softGlow.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, softGlow.width, softGlow.height);
    g.setTransform(q, 0, 0, q, -x0 * q, -y0 * q);
    strokeLayer(g, layers[0], 0.5); strokeLayer(g, layers[1], 0.5);
    ctx.drawImage(softGlow, 0, 0, pw, ph, x0, y0, pw / q, ph / q);
    strokeLayer(ctx, layers[2], 1);
  }
  const GLOW_GAIN = 0.5; // cuánto brillan las luces de IA (1 = como el primer borrador)
  function assistantGlow(ctx, b, r, t, k, sc, energy) {
    sc = sc || 1; energy = clamp(energy || 0, 0, 1);
    if (k <= 0.01) return;
    // respiración lenta y suave (sin latidos rápidos) y un brillo que se ve sin forzar
    const pulse = 0.82 + 0.1 * Math.sin(t * 2.2) + 0.03 * Math.sin(t * 5.1) + 0.12 * energy;
    k *= GLOW_GAIN;
    if (typeof document !== 'undefined' && ctx.getTransform) {
      const s = Math.min(2, Math.max(1, Math.round(ctx.getTransform().a * 2) / 2));
      // la máscara tiene siempre el mismo grosor: al encenderse solo cambia la intensidad.
      // (antes el grosor crecía con la luz y se rehacía la máscara a saltos: escalones de color y más RAM)
      const gw = 0.45 + 0.55 * smooth(clamp(k / GLOW_GAIN, 0, 1)), m = glowMask(b.w, b.h, r, sc * 0.82, s, b.round);
      // dos ruedas de color que giran en sentidos contrarios. Se pintan una sobre otra (no se suman):
      // en la ventana transparente de Windows la suma saturaba y salían tonos raros
      ctx.save(); ctx.globalCompositeOperation = 'source-over';
      glowPaint(ctx, b, m, s, t * (1.3 + 0.8 * energy), GLOW, clamp(k * gw * Math.min(1.25, pulse), 0, 1), 1 + 0.004 * (pulse - 0.8) * 10 / Math.max(1, b.w / 200));
      glowPaint(ctx, b, m, s, -t * 0.83 + 1.7, GLOW2, clamp(k * gw * 0.3 * (0.6 + 0.4 * Math.sin(t * 1.9 + 1)), 0, 1), 1);
      ctx.restore();
      return;
    }
    const grad = () => {
      let g;
      if (ctx.createConicGradient) { g = ctx.createConicGradient(t * 1.3, b.x + b.w / 2, b.y + b.h / 2); GLOW.forEach((c, i) => g.addColorStop(i / (GLOW.length - 1), c)); }
      else { g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h); GLOW.forEach((c, i) => g.addColorStop(i / (GLOW.length - 1), c)); }
      return g;
    };
    const gw = 0.35 + 0.65 * smooth(k);
    const layers = [[30 * pulse * sc * gw, 16 * sc * gw, 0.55], [12 * pulse * sc * gw, 6 * sc * gw, 0.8], [3 * Math.max(sc, 0.6), 0, 0.95]];
    for (const [w, bl, a] of layers) {
      ctx.save(); ctx.globalAlpha *= a * k;
      if (bl && 'filter' in ctx) ctx.filter = `blur(${bl}px)`;
      squirclePath(ctx, b.x, b.y, b.w, b.h, r, 0.6); ctx.lineWidth = w; ctx.strokeStyle = grad(); ctx.stroke();
      ctx.restore();
    }
  }


  // ---------- IA en la isla: dictado, IA rápida, lectura de pantalla y control del PC ----------
  const AIC = { Claude: [232, 131, 90], Gemini: [91, 140, 255], ChatGPT: [63, 207, 142], Local: [200, 200, 210] };
  // texto que nace del color de la IA y se asienta en blanco
  function typeColored(ctx, lines, x, y, lh, shown, c, size) {
    lines = lines.map((l) => Array.from(l));
    const all = lines.reduce((a, l) => a + l.length, 0), fresh = 16;
    ctx.font = `450 ${size}px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    let off = 0;
    lines.forEach((line, li) => {
      const n = clamp(shown - off, 0, line.length); let cx = x;
      for (let j = 0; j < n; j++) {
        const m = shown >= all ? 1 : clamp((shown - (off + j)) / fresh, 0, 1);
        ctx.fillStyle = `rgba(${Math.round(lerp(c[0], 255, m))},${Math.round(lerp(c[1], 255, m))},${Math.round(lerp(c[2], 255, m))},${lerp(1, 0.9, m)})`;
        ctx.fillText(line[j], cx, y + li * lh); cx += ctx.measureText(line[j]).width;
      }
      off += line.length;
    });
  }
  // onda de voz: tres curvas de colores que se suman, más altas cuando hablas
  function voiceWave(ctx, x, cy, w, t, lvl) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const cols = ['255,154,60', '179,107,255', '54,209,230'];
    cols.forEach((c, i) => {
      ctx.beginPath();
      for (let k = 0; k <= 60; k++) {
        const u = k / 60, env = Math.sin(u * Math.PI);
        const yy = cy + Math.sin(u * (8 + i * 3) + t * (5 + i * 1.3)) * env * (3 + 9 * lvl) * (1 - i * 0.18);
        k ? ctx.lineTo(x + u * w, yy) : ctx.moveTo(x + u * w, yy);
      }
      ctx.lineWidth = 2.2; ctx.strokeStyle = `rgba(${c},0.85)`; ctx.stroke();
    });
    ctx.restore();
  }
  function voiceRibbons(ctx, x, cy, w, t, lvl) {
    const cols = ['255,154,60', '255,94,138', '179,107,255', '91,140,255', '54,209,230'];
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    cols.forEach((c, i) => {
      const fq = 1.6 + i * 0.55, sp = 2.2 + i * 0.9, ph = i * 1.7, amp = (4 + 15 * lvl) * (0.6 + 0.4 * Math.sin(t * (0.9 + i * 0.37) + i * 2.1) ** 2);
      const ctr = 0.5 + 0.18 * Math.sin(t * 0.7 + i * 1.3); // cada cinta tiene su centro que se pasea
      const yAt = (u) => { const env = Math.exp(-Math.pow((u - ctr) / 0.3, 2)) * Math.sin(u * Math.PI); return amp * env * Math.sin(u * Math.PI * 2 * fq + t * sp + ph); };
      ctx.beginPath();
      for (let k = 0; k <= 80; k++) { const u = k / 80, yy = yAt(u); k ? ctx.lineTo(x + u * w, cy - Math.abs(yy)) : ctx.moveTo(x, cy); }
      for (let k = 80; k >= 0; k--) { const u = k / 80, yy = yAt(u); ctx.lineTo(x + u * w, cy + Math.abs(yy) * 0.85); }
      ctx.closePath(); ctx.fillStyle = `rgba(${c},0.18)`; ctx.fill();
      ctx.beginPath();
      for (let k = 0; k <= 80; k++) { const u = k / 80; ctx.lineTo(x + u * w, cy + yAt(u)); }
      ctx.lineWidth = 1.3; ctx.strokeStyle = `rgba(${c},0.62)`; ctx.stroke();
    });
    // núcleo blanco fino
    const g = ctx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, `rgba(255,255,255,${0.22 + 0.2 * lvl})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(x, cy - 0.6, w, 1.2);
    // chispitas que saltan de la onda con la voz
    for (let i = 0; i < 9; i++) {
      const ph = (t * 0.8 + i * 0.37) % 1, u = ((i * 0.618) % 1) * 0.8 + 0.1, side = i % 2 ? -1 : 1;
      ctx.globalAlpha = Math.sin(ph * Math.PI) * lvl * 0.5;
      ctx.fillStyle = `rgb(${cols[i % 5]})`; ctx.beginPath(); ctx.arc(x + u * w + Math.sin(ph * 4 + i) * 3, cy + side * (4 + ph * 14 * lvl), 1.1 + (1 - ph) * 0.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function screenThumb(ctx, x, y, w, h) {
    ctx.save(); rrect(ctx, x, y, w, h, 10); ctx.clip();
    const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, '#1d2340'); g.addColorStop(1, '#2a1d3d');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#16161a'; rrect(ctx, x + w * 0.1, y + h * 0.14, w * 0.8, h * 0.72, 4); ctx.fill();
    ctx.fillStyle = '#26262c'; ctx.fillRect(x + w * 0.1, y + h * 0.14, w * 0.8, h * 0.1);
    ctx.fillStyle = '#FF5A4F'; ctx.fillRect(x + w * 0.16, y + h * 0.33, w * 0.5, 2.5);
    ctx.fillStyle = 'rgba(255,255,255,0.4)'; [0.45, 0.55, 0.65, 0.75].forEach((r, i) => ctx.fillRect(x + w * 0.16, y + h * r, w * (0.6 - i * 0.08), 2));
    ctx.restore();
  }
  function cursorArrow(ctx, x, y, c, label) {
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 6;
    ctx.fillStyle = '#fff'; ctx.strokeStyle = rgbs(c); ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 16); ctx.lineTo(x + 4.5, y + 12); ctx.lineTo(x + 8, y + 19); ctx.lineTo(x + 10.5, y + 18); ctx.lineTo(x + 7, y + 11); ctx.lineTo(x + 12.5, y + 11); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.font = `600 11px ${FONT}`; const lw = ctx.measureText(label).width + 14;
    ctx.fillStyle = rgbs(c); rrect(ctx, x + 12, y + 19, lw, 18, 9); ctx.fill();
    text(ctx, label, x + 19, y + 28.5, 11, 600, '#fff', 'left');
  }
  // borde de luz por toda la pantalla mientras la IA usa el PC
  function screenEdgeGlow(ctx, W, H, t, k) {
    if (k <= 0.01) return;
    const b = { x: 0, y: 0, w: W, h: H };
    assistantGlow(ctx, b, 14, t, k, 0.9);
  }

  // ---------- Música: la portada es el escenario ----------
  // Su luz llena toda la sección (fondo con la portada difuminada y rayos que salen de ella), Michi baila
  // entero encima de la portada y, al pausar, la portada se encoge con rebote y Michi se duerme encima.
  // Sonando o en pausa, con un fundido de 0,6 s (1 = sonando)
  function playK(d, t) {
    const on = d.paused || d.empty ? 0 : 1;
    if (d._pOn !== on) { d._pFrom = d._pK == null ? on : d._pK; d._pOn = on; d._pAt = d._pK == null ? -99 : t; }
    d._pK = lerp(d._pFrom, on, smooth((t - d._pAt) / 0.6));
    return d._pK;
  }
  // el reloj de la música: solo avanza mientras suena (en pausa todo se queda quieto)
  function musicClock(d, t, pk) {
    const dt = d._mLast == null ? 0 : clamp(t - d._mLast, 0, 0.1); d._mLast = t;
    d._mt = (d._mt || 0) + dt * pk; return d._mt;
  }
  // los colores de la carátula, más vivos para que se vean sobre el fondo
  function musicCols(pal) {
    const P = (pal && pal.length >= 2 ? pal : [[247, 163, 92], [201, 167, 255], [242, 121, 90]]).map((c) => {
      const m = Math.max(c[0], c[1], c[2]) || 1, k = Math.min(1.6, 235 / m);
      return [Math.round(Math.min(255, c[0] * k)), Math.round(Math.min(255, c[1] * k)), Math.round(Math.min(255, c[2] * k))];
    });
    return (i, a) => rgbs(P[i % P.length], a);
  }
  // Michi en pausa: se tumba y, al rato, se duerme
  function michiRest(ctx, cx, bottom, h, since, t, still) {
    if (since < 1.4 && !still) { kitten(ctx, 'acostado', cx, bottom - h * 0.46, h * 0.92, 0, { squash: 0.1 * Math.sin(clamp(since / 0.5, 0, 1) * Math.PI), breathe: 0 }); return; }
    kitten(ctx, 'durmiendo', cx, bottom - h * 0.46, h * 0.92, 0);
    if (!still) sleepZ(ctx, cx + h * 0.33, bottom - h * 0.62, h * 0.5, t);
  }

  // la portada difuminada que llena la sección, como el fondo de Música en el iPhone; se hace una vez por portada
  function coverAmbient() {
    if (typeof document === 'undefined' || !ART) return null;
    if (coverAmbient.key === ART && coverAmbient.cv) return coverAmbient.cv;
    const S = 128, cv = coverAmbient.cv || document.createElement('canvas'); cv.width = cv.height = S;
    const c = cv.getContext('2d'); c.clearRect(0, 0, S, S);
    c.filter = 'blur(14px) saturate(1.4)'; c.drawImage(ART, -16, -16, S + 32, S + 32); c.filter = 'none';
    coverAmbient.key = ART; coverAmbient.cv = cv; return cv;
  }
  // la portada es el escenario: su luz llena toda la sección (fondo difuminado de la
  // portada y rayos que salen de ella), Michi baila entero encima, la portada se inclina un poco al ritmo,
  // brilla y se refleja; al pausar se encoge con rebote y Michi se acurruca encima a dormir.
  function musicOnCover3(ctx, b, d, M) {
    const { ax, top, as, pk, mt, col, t, eco, still, ma } = M;
    const beatT = mt * 4.4 / Math.PI, beat = Math.pow(Math.abs(Math.sin(mt * 4.4)), 2.2) * pk;
    // rebote con peso al cambiar entre sonando y pausa
    const on = d._pOn == null ? 1 : d._pOn, u = still ? 1 : (t - (d._pAt == null ? -99 : d._pAt)) / 0.9;
    const s0 = on ? 0.84 : 1, s1 = on ? 1 : 0.84, base = lerp(s0, s1, easeSpring(u));
    const sc = base * (1 + 0.016 * beat), cx = ax + as / 2, cyc = top + as / 2, s = as * sc;
    const x0 = cx - s / 2, y0 = cyc - s / 2, r = 24 * sc * (as / 128);
    if (!eco) {
      // 1) la portada difuminada, enorme y girando despacio: llena la sección con sus colores
      const amb = coverAmbient();
      if (amb) {
        ctx.save(); ctx.globalAlpha *= (0.5 + 0.12 * beat) * lerp(0.55, 1, pk);
        const W = b.w * 1.25; ctx.translate(b.x + b.w * 0.42, b.y + b.h * 0.5); ctx.rotate(mt * 0.035); ctx.scale(1 + 0.03 * beat, 1 + 0.03 * beat);
        ctx.drawImage(amb, -W / 2, -W / 2, W, W); ctx.restore();
        // velo para que el texto se lea siempre
        ctx.fillStyle = 'rgba(8,8,12,0.34)'; ctx.fillRect(b.x, b.y, b.w, b.h);
      }
      // 2) rayos de luz que salen de la portada hacia la derecha y respiran con el ritmo (bajos, para no cruzar las pestañas)
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 6; i++) {
        const a = -0.36 + i * 0.19 + Math.sin(mt * 0.32 + i * 1.7) * 0.05, w = 0.05 + 0.02 * Math.sin(mt * 0.5 + i);
        const L = 440, al = (0.08 + 0.08 * beat) * pk * (0.6 + 0.4 * Math.sin(mt * 0.6 + i * 2));
        const g = ctx.createRadialGradient(cx, cyc, s * 0.3, cx, cyc, L);
        g.addColorStop(0, col(i % 2, al)); g.addColorStop(1, col(i % 2, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx, cyc); ctx.arc(cx, cyc, L, a - w, a + w); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      // 4) reflejo de la portada debajo, que se desvanece
      const ry = y0 + s + 5, rh = Math.min(36, b.y + b.h - 10 - ry);
      if (rh > 4 && typeof document !== 'undefined') {
        const cw = Math.ceil(s + 4), chh = Math.ceil(rh);
        if (!musicOnCover3.cv) musicOnCover3.cv = document.createElement('canvas');
        const cv = musicOnCover3.cv; if (cv.width !== cw || cv.height !== chh) { cv.width = cw; cv.height = chh; }
        const c2 = cv.getContext('2d'); c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, cw, chh);
        c2.save(); c2.translate(2, 0); c2.scale(1, -1); albumArt(c2, 0, -s, s, r); c2.restore();
        c2.globalCompositeOperation = 'destination-in';
        const fg = c2.createLinearGradient(0, 0, 0, chh); fg.addColorStop(0, 'rgba(0,0,0,1)'); fg.addColorStop(1, 'rgba(0,0,0,0)');
        c2.fillStyle = fg; c2.fillRect(0, 0, cw, chh); c2.globalCompositeOperation = 'source-over';
        ctx.save(); ctx.globalAlpha *= (0.3 + 0.06 * beat) * lerp(0.5, 1, pk); ctx.drawImage(cv, x0 - 2, ry); ctx.restore();
      }
    }
    // la portada y Michi se inclinan un poco juntos, como una tarjeta con profundidad
    const sk = still ? 0 : 0.03 * Math.sin(mt * 0.9) * pk;
    ctx.save(); ctx.translate(cx, cyc); ctx.transform(1, sk, 0, 1, 0, 0); ctx.translate(-cx, -cyc);
    ctx.save();
    if (!eco) { ctx.shadowColor = col(0, 0.45 + 0.3 * beat); ctx.shadowBlur = lerp(18, 36 + 14 * beat, pk); ctx.shadowOffsetY = lerp(6, 12, pk); }
    else { ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8; }
    albumArt(ctx, x0, y0, s, r); ctx.restore();
    // un brillo cruza la portada en cada compás
    if (!eco && pk > 0.05) {
      const ph = (beatT % 4) / 4, gx = x0 - s * 0.6 + ph * s * 2.2;
      ctx.save(); rrect(ctx, x0, y0, s, s, r); ctx.clip(); ctx.globalCompositeOperation = 'lighter';
      const sg = ctx.createLinearGradient(gx - 34, y0, gx + 34, y0 + s); sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, `rgba(255,255,255,${0.17 * pk})`); sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg; ctx.fillRect(x0, y0, s, s); ctx.restore();
    }
    // Michi entero, de pie sobre la portada: baila, salta cada 4 pulsos y saluda cada 16
    const kh = 54, kx = x0 + s * 0.6, feet = y0 + 2;
    if ((still ? pk > 0.5 : pk > 0.3) && ma > 0.01) {
      const b4 = beatT % 4, hop = still ? 0 : b4 > 3.2 ? Math.sin((b4 - 3.2) / 0.8 * Math.PI) * 6 * pk : 0;
      const b16 = beatT % 16, wave = !still && b16 > 14.5 && b16 < 15.6;
      const cy = Math.max(feet - kh / 2 - hop - beat * 1.2, b.y + 64 + kh / 2); // nunca a menos de 11 px de las pestañas
      ctx.save(); ctx.globalAlpha *= (still ? 1 : smooth((pk - 0.3) / 0.4)) * ma;
      // su sombra en la portada
      ctx.fillStyle = `rgba(0,0,0,${0.32 * (1 - hop / 10)})`; ctx.beginPath(); ctx.ellipse(kx, y0 + 2, kh * 0.36 * (1 - hop / 20), 3.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.translate(kx, feet); ctx.rotate(Math.sin(mt * 2.2) * 0.06 * pk); ctx.scale(1 + 0.035 * beat, 1 - 0.045 * beat); ctx.translate(-kx, -feet);
      kitten(ctx, wave ? 'saludando' : 'sentado', kx, cy, kh);
      headphones(ctx, kx, cy, kh, col(0, 0.6 + 0.4 * beat));
      ctx.restore();
    }
    // en pausa: se acurruca encima de la portada y se duerme
    const restA = still ? (pk > 0.5 ? 0 : 1) : 1 - smooth((pk - 0.3) / 0.4);
    if (restA > 0.01 && ma > 0.01) {
      const since = still ? 9 : (on ? 9 : t - (d._pAt || 0)), up = still ? 1 : smooth((since - 0.25) / 0.35);
      if (up > 0.01) {
        ctx.save(); ctx.globalAlpha *= up * restA * ma; const h2 = 46;
        michiRest(ctx, kx, feet - 1, h2, since - 0.25, t, still); ctx.restore();
      }
    }
    ctx.restore();
  }

  function musicSwitch(ctx, b, k, syy) {
    // botón para cambiar de vista: portada | letra
    const sx = b.x + b.w - 26 - 76, sy = syy == null ? b.y + b.h - 44 : syy, sw = 76, sh = 28;
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; rrect(ctx, sx, sy, sw, sh, sh / 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.28)'; rrect(ctx, sx + 2 + lerp(0, sw / 2 - 2, clamp(k, 0, 1)), sy + 2, sw / 2 - 2, sh - 4, (sh - 4) / 2); ctx.fill();
    stroke(ctx, 1.5, '#fff'); rrect(ctx, sx + sw / 4 - 6, sy + sh / 2 - 6, 12, 12, 3); ctx.stroke();
    ctx.fillStyle = '#fff'; [-4, 0, 4].forEach((o, i) => rrect(ctx, sx + sw * 0.75 - 6, sy + sh / 2 + o - 0.8, i === 2 ? 8 : 12, 1.8, 0.9) || ctx.fill());
  }

  // los accesos del Inicio: de dos en dos; si sobra uno, ocupa todo el ancho
  function tileRects(n, x, y, w, h) {
    const rows = Math.max(1, Math.ceil(n / 2)), tw = (w - 10) / 2, th = (h - 10 * (rows - 1)) / rows;
    return Array.from({ length: n }, (_, i) => ({ x: x + (i % 2) * (tw + 10), y: y + Math.floor(i / 2) * (th + 10), w: i === n - 1 && n % 2 ? w : tw, h: th }));
  }
  // la tarjeta de la hora: arriba fecha y reloj; abajo lo que suena
  function heroClock(ctx, lx, top, lw, bh, t, d, P) {
      const pad = 22;
      text(ctx, P.date || 'Viernes, 18 de diciembre', lx + pad, top + pad + 8, 13, 500, C.text2, 'left');
      // el reloj: fino y grande, alineado al mismo margen (el ajuste compensa el espacio del «7»)
      text(ctx, P.clock || '7:11', lx + pad - 4, top + pad + 62, 84, 300, C.text, 'left');
      // lo que suena: con la luz de la canción solo en esta franja, que se funde con la tarjeta
      const ry = top + bh - pad - 36, zy = ry - 24;
      ctx.save(); rrect(ctx, lx, top, lw, bh, 28); ctx.clip();
      ctx.beginPath(); ctx.rect(lx, zy, lw, top + bh - zy); ctx.clip();
      if (!P.tiles || P.music) artMesh(ctx, { x: lx, y: zy, w: lw, h: top + bh - zy }, t, 0.95, d.pal);
      if (!P.tiles || P.music) {
        const fade = ctx.createLinearGradient(0, zy, 0, zy + 30);
        fade.addColorStop(0, SURF); fade.addColorStop(1, SURF.replace(/^rgba?\((\d+),\s*(\d+),\s*(\d+).*$/, 'rgba($1,$2,$3,0)').replace(SURF_BLACK, 'rgba(20,20,22,0)'));
        ctx.fillStyle = fade; ctx.fillRect(lx, zy, lw, 30);
      }
      ctx.restore();
      if (!P.tiles || P.music) {
        const mu = P.music || { title: 'Luz de la tarde', artist: 'Michi Band', playing: true };
        albumArt(ctx, lx + pad, ry, 36, 9);
        const mw = lw - pad * 2 - 48 - (mu.playing ? 56 : 28);
        slideText(ctx, 'hero-t', mu.title, lx + pad + 48, ry + 11, mw, 13, 600, C.text, t, d.still);
        slideText(ctx, 'hero-a', mu.artist, lx + pad + 48, ry + 27, mw, 12, 450, 'rgba(255,255,255,0.66)', t, d.still);
        if (mu.playing) {
          waveBars(ctx, lx + lw - pad - 42, ry + 18, t, 'rgba(255,255,255,0.8)', 3, 2.5, 2.5, 12);
          ctx.fillStyle = C.text; rrect(ctx, lx + lw - pad - 14, ry + 10, 4, 16, 1.4); ctx.fill(); rrect(ctx, lx + lw - pad - 6, ry + 10, 4, 16, 1.4); ctx.fill();
        } else { ctx.fillStyle = C.text; ctx.beginPath(); ctx.moveTo(lx + lw - pad - 14, ry + 9); ctx.lineTo(lx + lw - pad, ry + 18); ctx.lineTo(lx + lw - pad - 14, ry + 27); ctx.closePath(); ctx.fill(); }
      } else {
        // sin música: Michi duerme en la franja
        text(ctx, 'Nada sonando', lx + pad, ry + 18, 12.5, 500, C.text3, 'left');
      }
  }

  Object.assign(CONTENT, {
    panelInicio(ctx, b, t, d) {
      const top = b.y + 66, bh = b.h - 66 - 18;
      // tarjeta de la hora: dos grupos y un solo margen. Arriba fecha y hora; abajo lo que suena.
      const lx = b.x + 18, lw = 262, P = d.p || {}, S = P.pile;
      ctx.fillStyle = SURF; rrect(ctx, lx, top, lw, bh, 28); ctx.fill();
      if (!S || S.keys.length < 2) heroClock(ctx, lx, top, lw, bh, t, d, P);
      else {
        // la pila: la tarjeta que se va se encoge hacia atrás y la que llega sube (michi-pila.js)
        ctx.save(); rrect(ctx, lx, top, lw, bh, 28); ctx.clip();
        S.keys.forEach((key, i) => {
          const o = i - S.pos; if (Math.abs(o) >= 0.995) return;
          const z = 1 - 0.1 * Math.abs(o);
          ctx.save(); ctx.globalAlpha *= clamp(1 - Math.abs(o) * 1.15, 0, 1);
          ctx.translate(lx + lw / 2, top + bh / 2 + o * bh * 0.86); ctx.scale(z, z); ctx.translate(-lw / 2, -bh / 2);
          if (o) { rrect(ctx, 0, 0, lw, bh, 28); ctx.clip(); }
          if (key === 'reloj') heroClock(ctx, 0, 0, lw, bh, t, d, P); else S.draw(key, ctx, lw, bh, t, d);
          ctx.restore();
        });
        ctx.restore();
        const n = S.keys.length, gap = 11, y0 = top + bh / 2 - ((n - 1) * gap) / 2;
        S.keys.forEach((_, i) => {
          const on = clamp(1 - Math.abs(i - S.pos), 0, 1), hk = clamp((d.hov && d.hov['pila:' + i]) || 0, 0, 1);
          ctx.fillStyle = `rgba(255,255,255,${0.28 + 0.62 * on + 0.3 * hk * (1 - on)})`;
          ctx.beginPath(); ctx.arc(lx + lw - 9, y0 + i * gap, 2.2 + 0.5 * on + 0.5 * hk, 0, Math.PI * 2); ctx.fill();
        });
      }
      // accesos: iconos en gris; el color solo cuando algo está activo
      const gx = lx + lw + 12, gw = b.x + b.w - 18 - gx;
      const ICONS = { music: 'nota', focus: 'reloj', ai: 'chispa', agenda: 'agenda', clipboard: 'clip', note: 'lapiz', more: 'lapiz', gaming: 'mando' };
      // al pasar el puntero, el icono toma el color de su sección (como los iconos de las apps de Apple)
      const TINT = { music: [255, 55, 95], focus: [255, 159, 10], ai: [191, 90, 242], agenda: [100, 210, 255], clipboard: [48, 209, 88], note: [255, 214, 10], more: [255, 214, 10], gaming: [94, 230, 160] };
      const keys = P.tiles ? P.tiles.map((tl) => tl.key) : ['music', 'focus', 'ai', 'agenda', 'clipboard', 'note'];
      const T = P.tiles ? P.tiles.map((tl) => [ICONS[tl.key] || 'nota', tl.label, tl.sub, tl.key === 'music' && P.music ? (cx, cy) => { albumArt(ctx, cx - 17, cy - 17, 34, 11); } : null]) : [
        ['nota', 'Música', 'Sonando', (cx, cy) => { albumArt(ctx, cx - 17, cy - 17, 34, 11); }],
        ['reloj', 'Focus', '25 min', null],
        ['chispa', 'IA', 'Pregunta algo', null],
        ['agenda', 'Agenda', 'Repaso 7:30', null],
        ['clip', 'Portapapeles', '3 copiados', null],
        ['lapiz', 'Nota rápida', 'Vacía', null],
      ];
      const R = tileRects(T.length, gx, top, gw, bh);
      T.forEach((it, i) => tile(ctx, R[i].x, R[i].y, R[i].w, R[i].h, it[0], it[1], it[2], it[3], d.hov ? d.hov[`in:tile:${i}`] : 0, TINT[keys[i]], t, d.still));
    },
    panelMusica(ctx, b, t, d) {
      artMesh(ctx, b, t, 1, d.pal);
      const k = clamp(d.mk == null ? 1 : d.mk, -0.1, 1.1); // 0 = solo portada, 1 = portada y letra
      const eco = !!d.eco, still = !!d.still, pk = still ? (d.paused ? 0 : 1) : playK(d, t), mt = musicClock(d, t, pk), col = musicCols(d.pal);
      const ma = 1 - clamp(k * 1.6, 0, 1); // Michi y sus luces se van al abrir la letra
      const ax = b.x + 26, top = lerp(b.y + 120, b.y + 76, k), as = lerp(126, 64, k);
      const ty = lerp(b.y + 112, b.y + 98, k), ay = lerp(b.y + 143, b.y + 119, k), py = lerp(b.y + 178, b.y + 172, k), cd = lerp(46, 52, k);
      const tx = ax + as + lerp(28, 14, k);
      if (k < 0.98) musicOnCover3(ctx, b, d, { ax, top, as, pk, mt, col, t, eco, still, ma });
      else { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.38)'; ctx.shadowBlur = lerp(28, 18, k); ctx.shadowOffsetY = lerp(10, 6, k); albumArt(ctx, ax, top, as, lerp(24, 14, k)); ctx.restore(); }
      // sin la cabina, el título usa todo el ancho (los títulos largos caben mejor)
      const tmax = lerp(b.x + b.w - 26, b.x + 270, k) - tx;
      // en la app, sin canción no se inventa una: «Nada sonando» (la de ejemplo es solo del borrador)
      const empty = d.empty || (!d.title && typeof window !== 'undefined' && window.MICHI_REAL);
      slideText(ctx, 'music-t', empty ? 'Nada sonando' : d.title || 'Luz de la tarde', tx, ty, tmax, lerp(24, 16, k), 700, C.text, t, still);
      slideText(ctx, 'music-a', empty ? 'Pon música en cualquier app' : d.artist || 'Michi Band', tx, ay, tmax, lerp(16, 13.5, k), 500, 'rgba(255,255,255,0.6)', t, still);
      // barra y controles: a lo ancho en «portada», en columna con la letra
      const px = lerp(tx, ax, k), pw = lerp(b.x + b.w - 26 - tx, 212, k);
      if (empty) {
        // sin canción: la barra vacía y sin tiempos, y los botones apagados (Michi ya duerme sobre la portada)
        ctx.fillStyle = 'rgba(255,255,255,0.14)'; rrect(ctx, px, py, pw, 4, 2); ctx.fill();
        ctx.save(); ctx.globalAlpha *= 0.35; playerIcons(ctx, px + pw / 2, py + cd, false); ctx.restore();
      } else {
        progressBar(ctx, px, py, pw, d.live ? 1 : d.songPos / d.songLen, t);
        num(ctx, fmt(d.songPos), px, py + 16, 11, 500, 'rgba(255,255,255,0.55)', 'left');
        (d.live ? text : num)(ctx, d.live ? 'En vivo' : '-' + fmt(Math.max(0, d.songLen - d.songPos)), px + pw, py + 16, 11, 500, 'rgba(255,255,255,0.55)', 'right');
        playerIcons(ctx, px + pw / 2, py + cd, !d.paused);
      }
      // la letra entra desde la derecha
      if (k > 0.02) {
        ctx.save(); ctx.globalAlpha *= clamp(k, 0, 1); ctx.translate(30 * (1 - k), 0);
        if (d.lyr && !(d.lyr.lines && d.lyr.lines.length)) {
          // sin letra: un aviso tranquilo en su lugar
          text(ctx, d.lyr.msg || 'Sin letra para esta canción', b.x + 282, b.y + 110, 15, 600, 'rgba(255,255,255,0.42)', 'left');
          if (d.lyr.retry) { const r = LYRICS_RETRY; ctx.fillStyle = 'rgba(255,255,255,0.16)'; rrect(ctx, b.x + r.x, b.y + r.y, r.w, r.h, r.h / 2); ctx.fill(); text(ctx, 'Reintentar', b.x + r.x + r.w / 2, b.y + r.y + r.h / 2 + 0.5, 13, 600, C.text, 'center'); }
        } else drawLyrics(ctx, b.x + 282, b.y + 66, b.x + b.w - 30 - (b.x + 282), b.h - 66 - 50, t, d.lyr);
        ctx.restore();
      }
      musicSwitch(ctx, b, k);
    },
    panelIA(ctx, b, t, d) {
      if (d.cv) return d.cv.draw(ctx, b, t, d, d.cv); // la conversación entera: michi-charla.js
      const A = d.ia || null;
      const x = b.x + 22, w = b.w - 44, top = b.y + 66;
      // arriba: modelo y «Usar mi PC»
      ctx.fillStyle = SURF; rrect(ctx, x, top, 112, 30, 15); ctx.fill();
      // cada IA tiene su color; el texto nuevo nace de ese color y se asienta en blanco
      const AIC = { Claude: [232, 131, 90], Gemini: [91, 140, 255], ChatGPT: [63, 207, 142], Local: [200, 200, 210] };
      const model = (A && A.model) || d.aiModel || 'Claude', mc = AIC[model] || AIC.Claude;
      aiDot(ctx, x + 18, top + 15, 8, model, mc);
      text(ctx, model, x + 32, top + 15.5, 13, 600, C.text, 'left');
      { const mk = clamp((A && A.menuK) || 0, 0, 1), cy0 = top + 15; ctx.save(); ctx.translate(x + 95, cy0); ctx.rotate(Math.PI * mk); stroke(ctx, 1.4, C.text2); ctx.beginPath(); ctx.moveTo(-3, -1.5); ctx.lineTo(0, 1.5); ctx.lineTo(3, -1.5); ctx.stroke(); ctx.restore(); }
      const pcOn = A ? A.usePc : true, pk = A && A.usePcK != null ? A.usePcK : (pcOn ? 1 : 0);
      text(ctx, 'Usar mi PC', x + w - 52, top + 15.5, 12.5, 500, C.text2, 'right');
      ctx.fillStyle = `rgba(${Math.round(lerp(58, 52, pk))},${Math.round(lerp(58, 210, pk))},${Math.round(lerp(62, 123, pk))},1)`; rrect(ctx, x + w - 42, top + 5, 42, 24, 12); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + w - 30 + 18 * pk, top + 17, 10, 0, Math.PI * 2); ctx.fill();
      // conversación: tu último mensaje y la respuesta
      const q = A ? A.user : '¿Me resumes la reunión de hoy?';
      if (q) {
        ctx.font = `500 13.5px ${FONT}`; const qs = fit(ctx, q, w - 60, 13.5, 500), qw = ctx.measureText(qs).width + 28;
        ctx.fillStyle = C.button; rrect(ctx, x + w - qw, top + 44, qw, 32, 16); ctx.fill();
        text(ctx, qs, x + w - qw + 14, top + 60.5, 13.5, 500, C.text, 'left');
      }
      let ans, shown, all, fresh = 16, revealC = null;
      if (A) {
        ctx.font = `450 13.5px ${FONT}`;
        const lines = A.answer ? wrap(ctx, A.answer.replace(/\s+/g, ' '), w - 24) : [];
        // el panel ya creció con la respuesta (A.grow); lo que no cabe se lee con la rueda
        ans = lines.map((l) => Array.from(l));
        all = ans.reduce((a, l) => a + l.length, 0); shown = all;
        if (A.revealAt != null) {
          // entra poco a poco (como mucho 1,2 s) y cada letra nace del color de la IA y se asienta en blanco
          const from = clamp(A.revealFrom || 0, 0, all), cps = Math.max(70, (all - from) / 1.2);
          revealC = from + Math.max(0, t - A.revealAt) * cps; shown = Math.min(all, revealC);
        } else if (!A.busy) fresh = 0.0001;
      } else {
        ans = ['Hablaron del lanzamiento de Michi y del precio de 10 €.', 'Quedó pendiente revisar la página legal antes del lunes.'].map((l) => Array.from(l));
        shown = Math.floor(clamp((((t - (d.aiAt || 0)) % 9) - 1.2) / 3, 0, 1) * (ans[0].length + ans[1].length));
        all = ans[0].length + ans[1].length;
      }
      if (ans.length && (shown > 0 || !A) && !(A && A.scroll > 11)) { const dy = top + 98 - ((A && A.scroll) || 0); if (A && A.failed) warnDot(ctx, x + 8, dy, 7.5); else aiDot(ctx, x + 8, dy, 7, model, mc); }
      if (A && !ans.length && !A.user) text(ctx, A.empty || 'Pregúntale lo que quieras a ' + model, x, top + 98.5, 13.5, 450, C.text3, 'left');
      ctx.font = `450 13.5px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const G = A ? Math.max(0, (A.grow || 0) + b.h - SHAPES.panelIA.h) : 0, sy = (A && A.scroll) || 0, vis = 2 + Math.round(((A && A.grow) || 0) / 22);
      ctx.save(); ctx.beginPath(); ctx.rect(x, top + 86, w, vis * 22 + 2); ctx.clip();
      let offAcc = 0;
      ans.forEach((line, li) => {
        const off = offAcc; offAcc += line.length;
        const n = clamp(shown - off, 0, line.length);
        let cx2 = x + 24; const yy = top + 98.5 + li * 22 - sy;
        if (yy < top + 76 || yy > top + 98.5 + vis * 22 + 10) return;
        for (let j = 0; j < n; j++) {
          const age = ((revealC != null ? revealC : shown) - (off + j)) / fresh; // 0 = recién escrita
          const m = revealC == null && shown >= all && (!A || !A.busy) ? 1 : clamp(age, 0, 1);
          const r = Math.round(lerp(mc[0], 255, m)), g = Math.round(lerp(mc[1], 255, m)), bb = Math.round(lerp(mc[2], 255, m));
          ctx.fillStyle = `rgba(${r},${g},${bb},${lerp(1, 0.9, m)})`;
          ctx.fillText(line[j], cx2, yy); cx2 += ctx.measureText(line[j]).width;
        }
      });
      ctx.restore();
      // texto que sigue: un borde que se desvanece y una barra fina que dice dónde vas
      if (A && A.scrollMax > 0) {
        const ay = top + 86, ah = vis * 22 + 2;
        if (sy > 1 && !SKIN) { const fg = ctx.createLinearGradient(0, ay, 0, ay + 16); fg.addColorStop(0, '#000'); fg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = fg; ctx.fillRect(x + 20, ay, w - 20, 16); }
        if (sy < A.scrollMax - 1 && !SKIN) { const fg = ctx.createLinearGradient(0, ay + ah - 18, 0, ay + ah); fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(1, '#000'); ctx.fillStyle = fg; ctx.fillRect(x + 20, ay + ah - 18, w - 20, 18); }
        const th = Math.max(18, ah * ah / (ah + A.scrollMax)), tyy = ay + (ah - th) * (sy / A.scrollMax);
        ctx.fillStyle = 'rgba(255,255,255,0.28)'; rrect(ctx, x + w - 3, tyy, 3, th, 1.5); ctx.fill();
      }
      // sugerencias
      const chips = (A && A.chips) || ['Resumir', 'Explicar', 'Mejorar texto', 'Crear pasos'];
      const mk = clamp((A && A.memK) || 0, 0, 1);
      if (A && A.mem && mk > 0) memoryLine(ctx, x, top + 146 + G, w, A.mem, mk);
      if (mk < 1) { ctx.save(); ctx.globalAlpha *= Math.pow(1 - mk, 2); ctx.translate(0, -9 * mk);
      let cx = x; chips.forEach((c) => { ctx.font = `500 12.5px ${FONT}`; const cwid = ctx.measureText(c).width + 24; const lead = A && A.primary && c === chips[0]; ctx.fillStyle = lead ? '#fff' : SURF; rrect(ctx, cx, top + 146 + G, cwid, 26, 13); ctx.fill(); text(ctx, c, cx + 12, top + 159.5 + G, 12.5, lead ? 600 : 500, lead ? '#000' : C.text2, 'left'); cx += cwid + 8; }); ctx.restore(); }
      // caja para escribir; mientras responde, un borde de color que gira despacio
      const iy = top + 182 + G, ih = 38;
      let thinking, gk;
      if (A) { thinking = A.busy; gk = clamp(A.glowK == null ? (A.busy ? 1 : 0) : A.glowK, 0, 1.2); }
      else { const ph = (t - (d.aiAt || 0)) % 9; thinking = ph < 4.2; gk = clamp(Math.min(ph / 0.45, (4.2 - ph) / 0.45), 0, 1); }
      draftGlow(ctx, b, 46, t, gk * 1.15); // un 15 % más brillante (lo pidió Eidan)
      if (gk > 0.01) {
        ctx.save(); rrect(ctx, x - 1.5, iy - 1.5, w + 3, ih + 3, (ih + 3) / 2); ctx.clip();
        const a0 = t * 1.6, cxr = x + w / 2, cyr = iy + ih / 2;
        const g = ctx.createLinearGradient(cxr + Math.cos(a0) * w / 2, cyr + Math.sin(a0) * 40, cxr - Math.cos(a0) * w / 2, cyr - Math.sin(a0) * 40);
        g.addColorStop(0, '#FF9A3C'); g.addColorStop(0.35, '#FF5E8A'); g.addColorStop(0.7, '#B36BFF'); g.addColorStop(1, '#36D1E6');
        ctx.globalAlpha *= clamp(gk, 0, 1); ctx.fillStyle = g; ctx.fillRect(x - 2, iy - 2, w + 4, ih + 4); ctx.restore();
      }
      ctx.fillStyle = SKIN && gk < 0.01 ? SURF : '#161618'; rrect(ctx, x, iy, w, ih, ih / 2); ctx.fill();
      if (thinking && !(A && A.typed)) {
        // texto con un brillo que lo recorre
        const msg = 'Michi está pensando…'; ctx.font = `500 13.5px ${FONT}`; const mw = ctx.measureText(msg).width;
        const sx = x + 18 + ((t * 0.9) % 1.4) * (mw + 60) - 30, sg = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0.4)'); sg.addColorStop(0.5, 'rgba(255,255,255,1)'); sg.addColorStop(1, 'rgba(255,255,255,0.4)');
        ctx.fillStyle = sg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(msg, x + 18, iy + ih / 2 + 0.5);
      } else if (!A) text(ctx, 'Pregúntale a Michi', x + 18, iy + ih / 2 + 0.5, 13.5, 450, C.text3, 'left');
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + w - 19, iy + ih / 2, 13, 0, Math.PI * 2); ctx.fill();
      if (thinking) { ctx.fillStyle = '#000'; rrect(ctx, x + w - 23.5, iy + ih / 2 - 4.5, 9, 9, 2.2); ctx.fill(); }
      else { stroke(ctx, 1.9, '#000'); ctx.beginPath(); ctx.moveTo(x + w - 19, iy + ih / 2 + 5); ctx.lineTo(x + w - 19, iy + ih / 2 - 5); ctx.moveTo(x + w - 23.5, iy + ih / 2 - 1); ctx.lineTo(x + w - 19, iy + ih / 2 - 5.5); ctx.lineTo(x + w - 14.5, iy + ih / 2 - 1); ctx.stroke(); }
      // atajos de IA como botones: cada uno con su icono, su nombre y su combinación de teclas
      const TOOLS = (A && A.tools) || [['quick', 'IA rápida', 'Ctrl Alt I'], ['ocr', 'Leer pantalla', 'Ctrl Alt O'], ['voice', 'Dictar', 'Ctrl Alt D'], ['translate', 'Traducir selección', 'Ctrl Alt R']];
      const HVt = d.hov || {}, PRt = d.prs || {}, ty = iy + ih + 12, tgap = 8, tw = (w - tgap * (TOOLS.length - 1)) / TOOLS.length, th = 44;
      TOOLS.forEach(([key, label, keys], i) => {
        const tx = x + i * (tw + tgap), hk = clamp(HVt['ia:tool:' + i] || 0, 0, 1), pk = clamp(PRt['ia:tool:' + i] || 0, 0, 1);
        ctx.save();
        if (pk > 0) { ctx.translate(tx + tw / 2, ty + th / 2); ctx.scale(1 - 0.04 * pk, 1 - 0.04 * pk); ctx.translate(-(tx + tw / 2), -(ty + th / 2)); }
        ctx.fillStyle = `rgba(255,255,255,${0.07 + 0.07 * hk})`; rrect(ctx, tx, ty, tw, th, 16); ctx.fill();
        const ix = tx + 22, icy = ty + th / 2, col = hk > 0.01 ? `rgba(255,255,255,${0.75 + 0.25 * hk})` : 'rgba(255,255,255,0.75)';
        toolIcon(ctx, key, ix, icy, col);
        ctx.font = `600 12.5px ${FONT}`;
        text(ctx, fit(ctx, label, tw - 52, 12.5, 600), tx + 40, ty + 16.5, 12.5, 600, C.text, 'left');
        // las teclas como pequeñas teclas grises
        let kx = tx + 40;
        String(keys || '').split(' ').filter(Boolean).forEach((k) => {
          ctx.font = `600 10px ${FONT}`; const kw = ctx.measureText(k).width + 8;
          if (kx + kw > tx + tw - 6) return;
          ctx.fillStyle = 'rgba(255,255,255,0.1)'; rrect(ctx, kx, ty + 25, kw, 14, 4); ctx.fill();
          text(ctx, k, kx + kw / 2, ty + 32.5, 10, 600, 'rgba(255,255,255,0.6)', 'center'); kx += kw + 3;
        });
        ctx.restore();
      });
    },
    panelGaming(ctx, b, t, d) {
      const top = b.y + 66, bh = b.h - 66 - 18, lx = b.x + 18, lw = 222, G = C.green, Gd = d.g || null;
      // en la app: si no hay FPS, el marcador muestra el uso de la GPU
      const fps = Gd ? (Gd.gauge == null ? 0 : Gd.gauge) : 141 + 3 * Math.sin(t * 2.1) + Math.sin(t * 5.3), gmax = Gd ? Gd.gaugeMax || 100 : 165;
      // tarjeta del juego: marcador de FPS como un velocímetro
      ctx.save(); rrect(ctx, lx, top, lw, bh, 28); ctx.clip();
      ctx.fillStyle = SURF; ctx.fillRect(lx, top, lw, bh);
      const halo = ctx.createRadialGradient(lx + lw / 2, top + 128, 0, lx + lw / 2, top + 128, 130);
      halo.addColorStop(0, 'rgba(52,210,123,0.20)'); halo.addColorStop(1, 'rgba(52,210,123,0)');
      ctx.fillStyle = halo; ctx.fillRect(lx, top, lw, bh); ctx.restore();
      text(ctx, Gd ? Gd.title : 'Modo juego', lx + 20, top + 26, 15, 700, C.text, 'left');
      const gon = Gd ? Gd.on : true, gk = Gd && Gd.onK != null ? Gd.onK : (gon ? 1 : 0);
      ctx.fillStyle = Gd && Gd.warn ? C.orange : gon ? G : 'rgba(255,255,255,0.3)'; ctx.beginPath(); ctx.arc(lx + 22, top + 46, 3.5, 0, Math.PI * 2); ctx.fill();
      text(ctx, fit(ctx, Gd ? Gd.status : 'Jugando · 1 h 24 min', lw - 50, 12, 500), lx + 31, top + 46.5, 12, 500, C.text2, 'left');
      if (!Gd || Gd.ready || Gd.on) { ctx.fillStyle = `rgba(${Math.round(lerp(58, 52, gk))},${Math.round(lerp(58, 210, gk))},${Math.round(lerp(62, 123, gk))},1)`; rrect(ctx, lx + lw - 60, top + 16, 40, 24, 12); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(lx + lw - 48 + 16 * gk, top + 28, 9.5, 0, Math.PI * 2); ctx.fill(); }
      const gx0 = lx + lw / 2, gy0 = top + 142, gr = 76, a0 = Math.PI * 0.8, a1 = Math.PI * 2.2;
      ctx.lineCap = 'round';
      ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.beginPath(); ctx.arc(gx0, gy0, gr, a0, a1); ctx.stroke();
      const fr = clamp(fps / gmax, 0, 1), ae = a0 + (a1 - a0) * fr;
      const gg = ctx.createLinearGradient(gx0 - gr, 0, gx0 + gr, 0); gg.addColorStop(0, '#1FA35F'); gg.addColorStop(1, '#7CF2A8');
      ctx.strokeStyle = gg; ctx.beginPath(); ctx.arc(gx0, gy0, gr, a0, ae); ctx.stroke();
      ctx.save(); ctx.shadowColor = 'rgba(124,242,168,0.9)'; ctx.shadowBlur = 12; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(gx0 + Math.cos(ae) * gr, gy0 + Math.sin(ae) * gr, 5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      for (let i = 0; i <= 10; i++) { const a = a0 + (a1 - a0) * i / 10; stroke(ctx, 1.4, 'rgba(255,255,255,0.18)'); ctx.beginPath(); ctx.moveTo(gx0 + Math.cos(a) * (gr - 15), gy0 + Math.sin(a) * (gr - 15)); ctx.lineTo(gx0 + Math.cos(a) * (gr - 11), gy0 + Math.sin(a) * (gr - 11)); ctx.stroke(); }
      text(ctx, Gd && Gd.gauge == null ? '—' : String(Math.round(fps)) + (Gd && Gd.gaugeUnit ? Gd.gaugeUnit : ''), gx0, gy0 - 8, 44, 300, C.text, 'center');
      text(ctx, fit(ctx, Gd ? Gd.gaugeLabel : 'FPS · pantalla de 144 Hz', lw - 40, 11.5, 500), gx0, gy0 + 22, 11.5, 500, C.text2, 'center');
      // el gatito juega abajo, con audífonos
      const kx = gx0, ky = top + bh - 24;
      kitten(ctx, 'sentado', kx, ky + bob(t, 6, 0.8), 30); headphones(ctx, kx, ky + bob(t, 6, 0.8), 30, G);
      // a la derecha: rendimiento y tiempo por fotograma
      const rx = lx + lw + 12, rw = b.x + b.w - 18 - rx, ch1 = 140;
      ctx.fillStyle = SURF; rrect(ctx, rx, top, rw, ch1, 24); ctx.fill();
      const rows = Gd ? Gd.rows : [
        ['GPU', 92 + 3 * Math.sin(t * 1.1), '%', 64 + Math.sin(t * 0.7), '°C'],
        ['CPU', 47 + 6 * Math.sin(t * 1.4 + 1), '%', 58 + Math.sin(t * 0.5 + 2), '°C'],
        ['RAM', 58 + Math.sin(t * 0.6), '%', 9.3, ' GB'],
      ];
      rows.forEach(([lab, use, u1, sec, u2, word], i) => {
        // más aire: tres columnas fijas (uso, barra, dato) para que los números no se toquen
        const y = top + 24 + i * 27;
        text(ctx, lab, rx + 18, y, 12.5, 600, C.text, 'left');
        const bx = rx + 58, bw = rw - 58 - 142;
        ctx.fillStyle = 'rgba(255,255,255,0.09)'; rrect(ctx, bx, y - 3, bw, 6, 3); ctx.fill();
        const c2 = use > 85 ? '#F7C04A' : G;
        ctx.fillStyle = c2; rrect(ctx, bx, y - 3, bw * clamp((use || 0) / 100, 0, 1), 6, 3); ctx.fill();
        text(ctx, use == null ? '—' : Math.round(use) + u1, rx + rw - 92, y + 0.5, 12.5, 600, C.text, 'right');
        text(ctx, word ? word : sec == null ? '—' : (u2 === ' GB' || u2 === ' W' ? Number(sec).toFixed(1) : Math.round(sec)) + u2, rx + rw - 18, y + 0.5, 12, 500, C.text2, 'right');
      });
      // tiempo por fotograma: barras finas que se mueven
      text(ctx, Gd ? Gd.histLabel : 'Tiempo por fotograma', rx + 18, top + 106, 11.5, 500, C.text3, 'left');
      text(ctx, Gd ? Gd.histValue : (1000 / fps).toFixed(1) + ' ms', rx + rw - 18, top + 106, 11.5, 600, C.text2, 'right');
      const nb = Gd ? 25 : 46, bw2 = (rw - 36) / nb, H2 = Gd && Gd.hist && Gd.hist.length ? Gd.hist : null;
      for (let i = 0; i < nb; i++) {
        const hv = H2 ? H2[H2.length - nb + i] : null;
        const v = Gd ? (hv == null ? 0.08 : clamp(hv / 100, 0.08, 1)) : 0.35 + 0.25 * Math.abs(Math.sin((t * 6 - i) * 0.7)) + (Math.sin(i * 12.9898 + Math.floor(t * 6)) > 0.93 ? 0.4 : 0);
        ctx.fillStyle = Gd && hv == null ? 'rgba(255,255,255,0.1)' : v > 0.7 ? '#F7C04A' : 'rgba(52,210,123,0.75)';
        rrect(ctx, rx + 18 + i * bw2, top + 128 - v * (Gd ? 15 : 12), Math.max(1.5, bw2 - (Gd ? 3 : 1.5)), v * (Gd ? 15 : 12), Gd ? Math.min(2, v * 6) : 1); ctx.fill();
      }
      // accesos rápidos, como el centro de control
      const qy = top + ch1 + 10, qh = bh - ch1 - 10, qw = (rw - 30) / 4;
      const Q = Gd && Gd.tools ? Gd.tools : [['Silencio', true, 'luna'], ['Grabar', false, 'rec'], ['Turbo', true, 'rayo'], ['Micro', false, 'mic']];
      Q.forEach(([lab, on, ic], i) => {
        const qx = rx + i * (qw + 10);
        ctx.fillStyle = on ? 'rgba(255,255,255,0.92)' : SURF; rrect(ctx, qx, qy, qw, qh, 20); ctx.fill();
        const icx = qx + 20, icy = qy + 20, col = on ? '#000' : '#fff';
        if (ic === 'luna') { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(icx, icy, 7, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = on ? 'rgba(255,255,255,0.92)' : SURF; ctx.beginPath(); ctx.arc(icx + 3.5, icy - 3, 6, 0, Math.PI * 2); ctx.fill(); }
        if (ic === 'rec') { ctx.fillStyle = '#FF5A4F'; ctx.beginPath(); ctx.arc(icx, icy, 6 + 0.8 * Math.sin(t * 4), 0, Math.PI * 2); ctx.fill(); }
        if (ic === 'rayo') { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(icx + 2, icy - 9); ctx.lineTo(icx - 5, icy + 1); ctx.lineTo(icx, icy + 1); ctx.lineTo(icx - 2, icy + 9); ctx.lineTo(icx + 5, icy - 1); ctx.lineTo(icx, icy - 1); ctx.closePath(); ctx.fill(); }
        if (ic === 'mic') { stroke(ctx, 1.7, col); rrect(ctx, icx - 3.5, icy - 9, 7, 12, 3.5); ctx.stroke(); ctx.beginPath(); ctx.arc(icx, icy - 1, 7, 0.1 * Math.PI, 0.9 * Math.PI); ctx.moveTo(icx, icy + 6); ctx.lineTo(icx, icy + 9); ctx.stroke(); }
        if (ic === 'libro') { stroke(ctx, 1.7, col); [-6, -1, 4].forEach((o, k) => { rrect(ctx, icx + o - 1.5, icy - 8 + (k === 2 ? 1 : 0), 4, 16 - (k === 2 ? 1 : 0), 1); ctx.stroke(); }); }
        if (ic === 'grafico') { ctx.fillStyle = col; [[-7, 4], [-2, 9], [3, 13]].forEach(([o, hh]) => { rrect(ctx, icx + o, icy + 8 - hh * 1.1, 3.6, hh * 1.1, 1.2); ctx.fill(); }); }
        if (ic === 'lista') { ctx.fillStyle = col; [-6, 0, 6].forEach((o) => { ctx.beginPath(); ctx.arc(icx - 6, icy + o, 1.6, 0, 7); ctx.fill(); rrect(ctx, icx - 2, icy + o - 1, 10, 2, 1); ctx.fill(); }); }
        text(ctx, fit(ctx, lab, qw - 24, 11.5, 600), qx + 12, qy + qh - 14, 11.5, 600, on ? '#000' : C.text, 'left');
      });
    },
    // Audífonos (opción B que eligió Eidan): nombre arriba con Bluetooth, tres tarjetas con la foto
    // (izquierdo, derecho, estuche) y los modos de ruido: el elegido se ensancha y dice su nombre.
    panelAudifonos(ctx, b, t, d) {
      const L = audLayout(b.w, d.ancK == null ? (d.anc == null ? 1 : d.anc) : d.ancK), p = t - (d.stateAt != null ? d.stateAt : -9);
      const ox = b.x, oy = b.y, rise = (k) => (1 - k) * 10;
      // cabecera: nombre, conectado y el botón de Bluetooth
      const kh = easeOut(clamp(p / 0.35, 0, 1));
      ctx.save(); ctx.globalAlpha *= kh; ctx.translate(0, rise(kh));
      // un nombre largo se corta con «…» para no meterse debajo del botón
      ctx.font = `500 12px ${FONT}`; const sw = ctx.measureText(d.budsText || 'Conectados').width;
      const name = fit(ctx, d.budsName || 'Tus audífonos', L.bt.x - L.x - 4 - 20 - sw - 14, 17, 700), nw = ctx.measureText(name).width;
      text(ctx, name, ox + L.x + 4, oy + L.head + 12, 17, 700, C.text, 'left');
      const on = (d.budsText || 'Conectados') !== 'Sin conexión';
      ctx.fillStyle = on ? C.green : C.text3; ctx.beginPath(); ctx.arc(ox + L.x + 4 + nw + 12, oy + L.head + 12.5, 3.5, 0, Math.PI * 2); ctx.fill();
      text(ctx, d.budsText || 'Conectados', ox + L.x + 4 + nw + 20, oy + L.head + 13, 12, 500, C.text2, 'left');
      { const r = L.bt, hv = clamp((d.hov || {})['aud:bt'] || 0, 0, 1);
        ctx.fillStyle = C.button; rrect(ctx, ox + r.x, oy + r.y, r.w, r.h, r.h / 2); ctx.fill();
        if (hv > 0) { ctx.fillStyle = `rgba(255,255,255,${0.08 * hv})`; rrect(ctx, ox + r.x, oy + r.y, r.w, r.h, r.h / 2); ctx.fill(); }
        stroke(ctx, 1.5, '#8FB0FF'); const bx = ox + r.x + 14, by = oy + r.y + r.h / 2;
        ctx.beginPath(); ctx.moveTo(bx - 3.5, by - 3); ctx.lineTo(bx + 3.5, by + 3); ctx.lineTo(bx, by + 6); ctx.lineTo(bx, by - 6); ctx.lineTo(bx + 3.5, by - 3); ctx.lineTo(bx - 3.5, by + 3); ctx.stroke();
        text(ctx, L.btLabel, ox + r.x + 25, by + 0.5, 12, 600, C.text, 'left'); }
      ctx.restore();
      // tres tarjetas: entran una detrás de otra con un pequeño rebote; los números suben desde cero
      const cards = [['Izquierdo', d.budsL, 'left'], ['Derecho', d.budsR, 'right'], ['Estuche', d.budsCase, 'case']];
      cards.forEach(([label, v, kind], i) => {
        const r = L.cards[i], k = easeSpring(clamp((p - 0.08 - i * 0.07) / 0.55, 0, 1)), fk = smooth((p - 0.25 - i * 0.07) / 0.8);
        if (k <= 0) return;
        const cx = ox + r.x, cy = oy + r.y;
        ctx.save(); ctx.globalAlpha *= clamp(k * 1.5, 0, 1); ctx.translate(cx + r.w / 2, cy + r.h / 2); ctx.scale(0.94 + 0.06 * k, 0.94 + 0.06 * k); ctx.translate(-(cx + r.w / 2), -(cy + r.h / 2) - rise(clamp(k, 0, 1)));
        const bg = ctx.createLinearGradient(0, cy, 0, cy + r.h); bg.addColorStop(0, '#1B1B1F'); bg.addColorStop(1, '#0D0D0F');
        ctx.fillStyle = bg; rrect(ctx, cx, cy, r.w, r.h, 22); ctx.fill();
        ctx.save(); rrect(ctx, cx, cy, r.w, r.h, 22); ctx.clip();
        const gl = ctx.createRadialGradient(cx + 56, cy + r.h / 2, 0, cx + 56, cy + r.h / 2, r.w * 0.6); gl.addColorStop(0, 'rgba(255,255,255,0.11)'); gl.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = gl; ctx.fillRect(cx, cy, r.w, r.h);
        const fl = d.still ? 0 : Math.sin(t * 1.4 + i * 1.3) * 1.6;
        if (kind === 'case') budsCase(ctx, cx + 56, cy + r.h / 2, 54, d.budsCaseCharging ? '#FFB800' : '#34C759', fl * 0.5); else budOne(ctx, cx + 52, cy + r.h / 2 + 2 + fl, 78, kind, t);
        ctx.restore();
        const low = v != null && v <= 20, val = v == null ? '—' : Math.round(v * clamp(fk, 0, 1)) + ' %';
        text(ctx, val, cx + r.w - 18, cy + 38, 24, 600, low ? C.red : C.text, 'right');
        text(ctx, label, cx + r.w - 18, cy + 61, 12, 500, C.text2, 'right');
        const bw = 54, bx = cx + r.w - 18 - bw, by = cy + 74;
        ctx.fillStyle = 'rgba(255,255,255,0.10)'; rrect(ctx, bx, by, bw, 6, 3); ctx.fill();
        if (v != null) { ctx.fillStyle = low ? C.red : '#2BC653'; rrect(ctx, bx, by, Math.max(6, bw * (v / 100) * clamp(fk, 0, 1)), 6, 3); ctx.fill(); }
        if (kind === 'case' ? d.budsCaseCharging : v != null && d.budsCharging && d.budsCharging[kind]) bolt(ctx, bx - 10, by + 3, 11);
        ctx.restore();
      });
      if (d.au) { d.au.draw(ctx, b, t, d, L, p); return; } // con tus audífonos de verdad: michi-audifonos.js
      // modos de ruido: el elegido se ensancha (con resorte) y muestra su nombre
      const ks = easeOut(clamp((p - 0.3) / 0.4, 0, 1));
      ctx.save(); ctx.globalAlpha *= ks; ctx.translate(0, rise(ks));
      const S = L.seg; ctx.fillStyle = SURF; rrect(ctx, ox + S.x, oy + S.y, S.w, S.h, 22); ctx.fill();
      const HV = d.hov || {}, PR = d.prs || {};
      L.segs.forEach((r, i) => {
        const m = ANC[i], on = r.on, none = clamp(-(d.ancK == null ? d.anc || 0 : d.ancK), 0, 1), hv = clamp(HV['aud:mode:' + i] || 0, 0, 1) * (1 - on), pr = clamp(PR['aud:mode:' + i] || 0, 0, 1);
        if (hv > 0.01 || pr > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.07 * hv + 0.05 * pr})`; rrect(ctx, ox + r.x + 4, oy + r.y + 4, r.w - 8, r.h - 8, 18); ctx.fill(); }
        if (on > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.15 * on})`; rrect(ctx, ox + r.x + 4, oy + r.y + 4, r.w - 8, r.h - 8, 18); ctx.fill(); }
        // el nombre aparece solo cuando el botón ya casi tiene su ancho: nunca se ven letras cortadas
        ctx.font = `600 12.5px ${FONT}`; const la = smooth((on - 0.55) / 0.45), lw = (ctx.measureText(m[1]).width + 8) * smooth(on), gw = 18 + lw, gx = ox + r.x + r.w / 2 - gw / 2, cy = oy + r.y + r.h / 2;
        const col = `rgba(255,255,255,${0.55 + 0.45 * Math.max(on, hv * 0.6) - 0.27 * none})`;
        ancIcon(ctx, gx + 9, cy, 9, m[0], on > 0.5 && !d.still ? t : 0, col);
        if (la > 0.01) { ctx.save(); ctx.globalAlpha *= la; ctx.beginPath(); ctx.rect(ox + r.x + 4, oy + r.y, r.w - 8, r.h); ctx.clip(); text(ctx, m[1], gx + 26, cy + 0.5, 12.5, 600, '#fff', 'left'); ctx.restore(); }
      });
      const cur = ANC[Math.round(clamp(d.ancK == null ? d.anc || 0 : d.ancK, 0, 3))];
      text(ctx, d.anc < 0 ? d.ancHint || '' : cur[2], ox + S.x + S.w / 2, oy + S.y + S.h + 16, 11.5, 500, C.text2, 'center');
      ctx.restore();
    },
    panelBandeja(ctx, b, t, d) {
      if (d.tr) return d.tr.draw(ctx, b, t, d.tr); // con lo que soltaste de verdad: michi-bandeja.js
      const top = b.y + 66, x = b.x + 22, p = t - (d.stateAt != null ? d.stateAt : -9);
      // izquierda: tus archivos en una cuadrícula; entran en cascada
      const gw = 360, cw = 108;
      ctx.fillStyle = SURF; rrect(ctx, x, top, gw, 214, 22); ctx.fill();
      text(ctx, 'Tu bandeja', x + 16, top + 22, 13, 600, C.text, 'left');
      text(ctx, FILES.length + ' archivos', x + gw - 16, top + 22, 12, 500, C.text3, 'right');
      const sel = d.traySel == null ? 0 : d.traySel;
      FILES.forEach((f, i) => {
        const k = easeOut(clamp((p - 0.1 - i * 0.07) / 0.4, 0, 1)), fx = x + 16 + i * (cw + 4), fy = top + 42 + (1 - k) * 14;
        ctx.save(); ctx.globalAlpha *= k;
        if (i === sel) { ctx.fillStyle = 'rgba(10,132,255,0.22)'; rrect(ctx, fx, fy, cw - 4, 150, 16); ctx.fill(); stroke(ctx, 1.5, '#0A84FF'); rrect(ctx, fx + 0.75, fy + 0.75, cw - 5.5, 148.5, 15.5); ctx.stroke(); }
        fileTile(ctx, fx + (cw - 4) / 2 - 28, fy + 18, 56, f[1]);
        text(ctx, f[0], fx + (cw - 4) / 2, fy + 108, 11.5, 600, C.text, 'center');
        text(ctx, ['2,4 MB', '860 KB', '14 MB'][i], fx + (cw - 4) / 2, fy + 126, 11, 500, C.text3, 'center');
        ctx.restore();
      });
      text(ctx, 'Arrastra un archivo afuera para usarlo en otra app', x + gw / 2, top + 200, 11.5, 500, C.text3, 'center');
      // derecha: lo que puedes hacer con el seleccionado
      const rx = x + gw + 16, rw = b.x + b.w - 22 - rx;
      ctx.fillStyle = SURF; rrect(ctx, rx, top, rw, 214, 22); ctx.fill();
      ctx.save(); rrect(ctx, rx, top, rw, 214, 22); ctx.clip();
      const qk = easeSpring(clamp((p - 0.25) / 0.6, 0, 1));
      ctx.save(); ctx.translate(rx + rw / 2, top + 72); ctx.scale(0.7 + 0.3 * qk, 0.7 + 0.3 * qk); fakeQR(ctx, -46, -46, 92); ctx.restore();
      // la línea que recorre el QR como si se acabara de crear
      const sy = top + 26 + ((t * 0.6) % 1) * 92; ctx.fillStyle = 'rgba(91,140,255,0.5)'; ctx.fillRect(rx + rw / 2 - 46, sy, 92, 2);
      ctx.restore();
      text(ctx, 'Enviar al celular', rx + rw / 2, top + 138, 13, 600, C.text, 'center');
      text(ctx, 'Escanéalo en la misma red Wi-Fi', rx + rw / 2, top + 156, 11, 500, C.text2, 'center');
      ctx.fillStyle = C.button; rrect(ctx, rx + 14, top + 172, (rw - 34) / 2, 28, 14); ctx.fill(); text(ctx, 'Convertir', rx + 14 + (rw - 34) / 4, top + 186.5, 12, 600, C.text, 'center');
      ctx.fillStyle = '#fff'; rrect(ctx, rx + 20 + (rw - 34) / 2, top + 172, (rw - 34) / 2, 28, 14); ctx.fill(); text(ctx, 'Abrir', rx + 20 + (rw - 34) * 0.75, top + 186.5, 12, 600, '#000', 'center');
    },
    panelNotas(ctx, b, t, d) {
      const top = b.y + 66, bh = b.h - 66 - 18, lx = b.x + 18, lw = 200;
      // lista de notas (en la app: las partes de tu nota)
      const Nd = d.n || null;
      const N = Nd ? Nd.items.map((it) => [it.title, it.sub, it.tag || '']) : [['Ideas para Michi', 'Gatito en la isla, letra…', 'Hoy'], ['Compras', 'Leche, café, pan', 'Ayer'], ['Clase de Java', 'Records y validación', 'Mié']];
      const sel = Nd ? Nd.active : 0, selK = Nd && Nd.activeK != null ? Nd.activeK : sel;
      // la selección se desliza entre notas con su muelle
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; rrect(ctx, lx, top + selK * NOTE_ROW.step, lw, NOTE_ROW.h, 16); ctx.fill();
      N.forEach((n, i) => {
        const y = top + i * NOTE_ROW.step - 1.5;
        text(ctx, fit(ctx, n[0], lw - 28, 13.5, 600), lx + 14, y + 19, 13.5, 600, C.text, 'left');
        text(ctx, fit(ctx, (n[2] ? n[2] + '  ' : '') + n[1], lw - 28, 12, 450), lx + 14, y + 38, 12, 450, C.text2, 'left');
      });
      ctx.fillStyle = SURF; rrect(ctx, lx, top + bh - 36, lw, 36, 18); ctx.fill();
      (Nd ? ICON.copiar : ICON.lapiz)(ctx, lx + 22, top + bh - 18, '#fff'); text(ctx, Nd ? Nd.action || 'Copiar nota' : 'Nueva nota', lx + 38, top + bh - 17.5, 13, 500, C.text, 'left');
      // la nota abierta
      const ex = lx + lw + 14, ew = b.x + b.w - 18 - ex;
      ctx.fillStyle = SURF; rrect(ctx, ex, top, ew, bh, 24); ctx.fill();
      text(ctx, fit(ctx, Nd ? Nd.title : 'Ideas para Michi', ew - 44, 18, 700), ex + 22, top + 32, 18, 700, C.text, 'left');
      text(ctx, Nd ? Nd.date : '18 de diciembre, 7:11 p. m.', ex + 22, top + 54, 11.5, 450, C.text3, 'left');
      if (Nd && Nd.editor) return; // en la app, el texto de la nota es el editor de verdad, encima del dibujo
      const items = [['Gatito en el centro de la isla', true], ['Letra como en el teléfono', true], ['Hora al lado en reposo', false], ['Probar en Windows real', false]];
      items.forEach(([it, done], i) => {
        const y = top + 84 + i * 28;
        if (done) { ctx.fillStyle = '#FFC94D'; ctx.beginPath(); ctx.arc(ex + 31, y, 8, 0, Math.PI * 2); ctx.fill(); stroke(ctx, 1.8, '#000'); ctx.beginPath(); ctx.moveTo(ex + 27.5, y); ctx.lineTo(ex + 30, y + 2.5); ctx.lineTo(ex + 34.5, y - 2.5); ctx.stroke(); }
        else { stroke(ctx, 1.4, 'rgba(255,255,255,0.4)'); ctx.beginPath(); ctx.arc(ex + 31, y, 7.5, 0, Math.PI * 2); ctx.stroke(); }
        text(ctx, it, ex + 48, y + 0.5, 13.5, 450, done ? C.text2 : C.text, 'left');
      });
      // cursor que parpadea al final
      ctx.font = `450 13.5px ${FONT}`; const cwid = ctx.measureText(items[3][0]).width;
      if (Math.floor(t * 2) % 2 === 0) { ctx.fillStyle = '#FFC94D'; ctx.fillRect(ex + 50 + cwid, top + 84 + 3 * 28 - 9, 1.6, 18); }
    },
    panelPortapapeles(ctx, b, t, d) {
      if (d.c) return d.c.draw(ctx, b, t, d.c); // con lo que copiaste de verdad: michi-portapapeles.js
      const x = b.x + 18, w = b.w - 36, top = b.y + 66;
      // buscar + filtros
      ctx.fillStyle = SURF; rrect(ctx, x, top, 190, 32, 16); ctx.fill();
      ICON.buscar(ctx, x + 20, top + 16, C.text2); text(ctx, 'Buscar en lo copiado', x + 36, top + 16.5, 12.5, 450, C.text3, 'left');
      const F = ['Todo', 'Texto', 'Enlaces', 'Imágenes', 'Código']; let fx = x + 202;
      F.forEach((f, i) => { ctx.font = `500 12.5px ${FONT}`; const fw = ctx.measureText(f).width + 22; if (i === 0) { ctx.fillStyle = 'rgba(255,255,255,0.16)'; rrect(ctx, fx, top + 2, fw, 28, 14); ctx.fill(); } text(ctx, f, fx + 11, top + 16.5, 12.5, 500, i === 0 ? C.text : C.text2, 'left'); fx += fw + 4; });
      // tarjetas: la más nueva entra con un muelle
      const cw = (w - 20) / 3, ch = 82, gy = top + 44;
      const pop = easeSpring(((t % 6) - 0.2) / 0.6);
      const cards = [
        (cx, cy) => { text(ctx, 'Enlace · Chrome', cx + 14, cy + 18, 11.5, 500, C.text3, 'left'); text(ctx, 'github.com/Eidan210', cx + 14, cy + 42, 13.5, 600, C.text, 'left'); text(ctx, 'hace un momento', cx + 14, cy + 64, 11.5, 450, C.text3, 'left'); },
        (cx, cy) => { ctx.save(); rrect(ctx, cx + 8, cy + 8, cw - 16, ch - 16, 12); ctx.clip(); albumArt(ctx, cx + 8, cy - 30, cw - 16, 0); ctx.restore(); },
        (cx, cy) => { text(ctx, 'Código', cx + 14, cy + 18, 11.5, 500, C.text3, 'left'); text(ctx, 'const isla = new Isla()', cx + 14, cy + 44, 12, 500, 'rgba(255,255,255,0.85)', 'left', MONO); },
        (cx, cy) => { ctx.fillStyle = '#FF9A3C'; rrect(ctx, cx + 12, cy + 14, 34, 34, 10); ctx.fill(); text(ctx, '#FF9A3C', cx + 56, cy + 31, 13.5, 600, C.text, 'left'); text(ctx, 'Color · Figma', cx + 14, cy + 64, 11.5, 450, C.text3, 'left'); },
        (cx, cy) => { text(ctx, 'Texto', cx + 14, cy + 18, 11.5, 500, C.text3, 'left'); text(ctx, 'Recordar revisar la', cx + 14, cy + 42, 13, 450, C.text, 'left'); text(ctx, 'página legal el lunes', cx + 14, cy + 60, 13, 450, C.text, 'left'); },
        (cx, cy) => { ctx.fillStyle = C.button; rrect(ctx, cx + 12, cy + 14, 28, 34, 6); ctx.fill(); text(ctx, 'PDF', cx + 26, cy + 31, 9, 700, C.text2, 'center'); text(ctx, 'informe.pdf', cx + 50, cy + 31, 13.5, 600, C.text, 'left'); text(ctx, 'Archivo · 1,2 MB', cx + 14, cy + 64, 11.5, 450, C.text3, 'left'); },
      ];
      cards.forEach((fn, i) => {
        const cx = x + (i % 3) * (cw + 10), cy = gy + Math.floor(i / 3) * (ch + 10);
        ctx.save();
        if (i === 0) { ctx.translate(cx + cw / 2, cy + ch / 2); const k = 0.85 + 0.15 * pop; ctx.scale(k, k); ctx.globalAlpha *= clamp(pop, 0, 1); ctx.translate(-(cx + cw / 2), -(cy + ch / 2)); }
        ctx.fillStyle = SURF; rrect(ctx, cx, cy, cw, ch, 18); ctx.fill();
        ctx.save(); rrect(ctx, cx, cy, cw, ch, 18); ctx.clip(); fn(cx, cy); ctx.restore();
        ctx.restore();
      });
    },
    // Sesiones de Claude Code y Antigravity: a la izquierda tus sesiones, a la derecha lo que hace la elegida.
    // En la app, d.ss trae los datos de verdad; sin ellos se ve el ejemplo del borrador.
    panelSesiones(ctx, b, t, d) {
      if (d.s2) return d.s2.draw(ctx, b, t, d, d.s2); // el detalle, dentro de la misma tarjeta: michi-sesiones.js
      const top = b.y + 66, bh = b.h - 66 - 18, lx = b.x + 18, lw = 214;
      const SS = d.ss && d.ss.list ? d.ss : null, R = SS ? (SS.rects = []) : [];
      const S = SS ? SS.list : [
        { ag: 'Claude', proj: 'portafolio', st: 'trabaja', txt: 'Corriendo las pruebas', time: '4 min' },
        { ag: 'ChatGPT', proj: 'michi-landing', st: 'permiso', txt: 'Espera tu permiso', time: '1 min' },
        { ag: 'Gemini', proj: 'campus-api', st: 'listo', txt: 'Terminó: 3 archivos', time: '12 min' },
      ];
      const sel = SS ? clamp(SS.sel, 0, Math.max(0, S.length - 1)) : Math.floor((t / 4.5) % S.length);
      const selK = SS ? clamp(SS.selK == null ? 1 : SS.selK, 0, 1) : smooth(clamp(((t / 4.5) % 1) / 0.12, 0, 1));
      const HV = d.hov || {};
      // lista
      S.slice(0, 3).forEach((s, i) => {
        const y = top + i * 72, ag = AGENTS[s.ag] || AGENTS.Claude, on = i === sel, hk = clamp(HV['ss:item:' + i] || 0, 0, 1);
        ctx.fillStyle = on ? 'rgba(255,255,255,0.11)' : SURF; rrect(ctx, lx, y, lw, 64, 20); ctx.fill();
        if (!on && hk > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.06 * hk})`; rrect(ctx, lx, y, lw, 64, 20); ctx.fill(); }
        if (on) { ctx.save(); ctx.globalAlpha *= selK; ctx.strokeStyle = rgbs(ag.c, 0.5); ctx.lineWidth = 1; rrect(ctx, lx + 0.5, y + 0.5, lw - 1, 63, 20); ctx.stroke(); ctx.restore(); }
        agentBadge(ctx, lx + 12, y + 14, 34, ag.c, ag.i, s.ag);
        text(ctx, fit(ctx, s.proj, lw - 110, 13.5, 600), lx + 56, y + 23, 13.5, 600, C.text, 'left');
        text(ctx, s.time || '', lx + lw - 14, y + 23, 11.5, 500, C.text3, 'right');
        const dy = y + 43;
        if (s.st === 'trabaja') { const p = 0.5 + 0.5 * Math.sin(t * 4); ctx.fillStyle = rgbs(ag.c, 0.35 + 0.65 * p); ctx.beginPath(); ctx.arc(lx + 60, dy, 3.6, 0, Math.PI * 2); ctx.fill(); }
        else if (s.st === 'permiso') { ctx.fillStyle = '#F7C04A'; ctx.beginPath(); ctx.arc(lx + 60, dy, 3.6, 0, Math.PI * 2); ctx.fill(); }
        else if (s.st === 'error') { ctx.fillStyle = '#FF5A4F'; ctx.beginPath(); ctx.arc(lx + 60, dy, 3.6, 0, Math.PI * 2); ctx.fill(); }
        else { ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(lx + 60, dy, 5, 0, Math.PI * 2); ctx.fill(); stroke(ctx, 1.4, '#000'); ctx.beginPath(); ctx.moveTo(lx + 57.8, dy); ctx.lineTo(lx + 59.6, dy + 1.8); ctx.lineTo(lx + 62.4, dy - 1.6); ctx.stroke(); }
        text(ctx, fit(ctx, s.txt || '', lw - 84, 12, 500), lx + 70, dy + 0.5, 12, 500, s.st === 'permiso' ? '#F7C04A' : s.st === 'error' ? '#FF8A80' : C.text2, 'left');
        R.push({ key: 'item:' + i, x: lx - b.x, y: y - b.y, w: lw, h: 64 });
      });
      if (S.length > 3) text(ctx, '+' + (S.length - 3) + ' más en Ver detalles', lx + lw / 2, top + bh - 2, 11, 500, C.text3, 'center');
      // detalle de la sesión elegida
      const s = S[sel]; if (!s) return;
      const ag = AGENTS[s.ag] || AGENTS.Claude, rx = lx + lw + 12, rw = b.x + b.w - 18 - rx;
      const D = (SS && SS.detail) || null;
      ctx.save(); ctx.globalAlpha *= 0.4 + 0.6 * selK; ctx.translate((1 - selK) * 10, 0);
      ctx.fillStyle = SURF; rrect(ctx, rx, top, rw, bh, 24); ctx.fill();
      aiLogo(ctx, s.ag, rx + 18, top + 16, 18);
      text(ctx, ag.name, rx + 44, top + 25.5, 14, 700, rgbs(ag.c), 'left');
      ctx.font = `500 11.5px ${MONO}`;
      const path = D ? D.path : '~/proyectos/' + s.proj;
      // el permiso entero: la caja crece con el comando y los pasos le hacen sitio (Michi sube a la esquina)
      const perm = D ? D.perm : (s.st === 'permiso' ? { cmd: '$ npm run build' } : null);
      const PR = perm ? perm.rows || [{ t: perm.cmd, kind: 'cmd', first: true }] : [], PLH = 17;
      const permH = perm ? Math.min(118, PR.length * PLH + 15) : 0, permTop = top + bh - 46 - 11 - permH;
      const catUp = permH > 34, catW = catUp ? 34 : 0;
      text(ctx, fit(ctx, path, rw - 44 - 18 - ctx.measureText(ag.name).width - 30 - catW, 11.5, 500, MONO), rx + rw - 18 - catW, top + 25.5, 11.5, 500, C.text3, 'right', MONO);
      const steps = D ? D.steps : s.st === 'listo'
        ? [['ok', 'Leyó 6 archivos'], ['ok', 'Editó src/rutas.js  +18 −4'], ['ok', 'Pruebas: 42 de 42 bien']]
        : s.st === 'permiso'
          ? [['ok', 'Leyó package.json'], ['ok', 'Editó index.html  +9 −2'], ['wait', 'Espera tu permiso']]
          : [['ok', 'Leyó 4 archivos'], ['ok', 'Editó src/app.js  +12 −3'], ['run', 'Corriendo npm test']];
      const room = perm ? Math.max(0, Math.floor((permTop - (top + 58) + 15) / 26)) : 3;
      if (!steps.length && !perm) {
        // «Le pediste: …» completo, en varias líneas dentro de la tarjeta (antes se cortaba)
        ctx.font = `500 13px ${FONT}`;
        const ls = wrap(ctx, D && D.empty ? D.empty : 'Aún no hace nada', rw - 44 - 60);
        ls.slice(0, 4).forEach((l, i) => text(ctx, i === 3 && ls.length > 4 ? fit(ctx, l + '…', rw - 104, 13, 500) : l, rx + 22, top + 58 + i * 19, 13, 500, C.text2, 'left'));
      }
      (room ? steps.slice(-Math.min(3, room)) : []).forEach(([k, label], i, arr) => {
        const y = top + 58 + i * 26, x = rx + 22;
        if (k === 'ok') { ctx.fillStyle = 'rgba(52,210,123,0.18)'; ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); stroke(ctx, 1.6, C.green); ctx.beginPath(); ctx.moveTo(x - 3.2, y); ctx.lineTo(x - 0.8, y + 2.4); ctx.lineTo(x + 3.4, y - 2.6); ctx.stroke(); }
        else if (k === 'run') { stroke(ctx, 1.8, rgbs(ag.c)); ctx.beginPath(); ctx.arc(x, y, 6.5, t * 5, t * 5 + Math.PI * 1.4); ctx.stroke(); }
        else if (k === 'err') { ctx.fillStyle = 'rgba(255,90,79,0.2)'; ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); stroke(ctx, 1.6, '#FF5A4F'); ctx.beginPath(); ctx.moveTo(x - 2.6, y - 2.6); ctx.lineTo(x + 2.6, y + 2.6); ctx.moveTo(x + 2.6, y - 2.6); ctx.lineTo(x - 2.6, y + 2.6); ctx.stroke(); }
        else { ctx.fillStyle = '#F7C04A'; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); }
        if (i < arr.length - 1) { ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(x - 0.5, y + 10, 1, 8); }
        const lab = fit(ctx, label, rw - 22 - 16 - 70, 13, 500);
        if (k === 'run') {
          ctx.font = `500 13px ${FONT}`; const mw = ctx.measureText(lab).width, sx = x + 16 + ((t * 0.8) % 1.4) * (mw + 60) - 30;
          const sg = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0); sg.addColorStop(0, 'rgba(255,255,255,0.5)'); sg.addColorStop(0.5, '#fff'); sg.addColorStop(1, 'rgba(255,255,255,0.5)');
          ctx.fillStyle = sg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(lab, x + 16, y + 0.5);
        } else text(ctx, lab, x + 16, y + 0.5, 13, 500, k === 'wait' ? '#F7C04A' : k === 'err' ? '#FF8A80' : C.text, 'left');
      });
      const fy = top + bh - 46, PK = (k) => clamp(HV['ss:' + k] || 0, 0, 1);
      if (perm) {
        // el permiso, ahí mismo y completo
        const bx0 = rx + 14, bw0 = rw - 28, sy = perm.scroll || 0, max = Math.max(0, PR.length * PLH + 15 - permH);
        if (perm.onMax) perm.onMax(max);
        ctx.fillStyle = C.fill2; rrect(ctx, bx0, permTop, bw0, permH, 12); ctx.fill();
        ctx.save(); rrect(ctx, bx0, permTop, bw0, permH, 12); ctx.clip();
        const PC = { add: '#7FE3A5', del: '#FF9C94', file: '#fff', more: '#F7C04A', ctx: C.text2 };
        PR.forEach((r, i) => {
          const ry = permTop + 16 + i * PLH - sy;
          if (ry < permTop - PLH || ry > permTop + permH + PLH) return;
          if (r.kind === 'add' || r.kind === 'del') { ctx.fillStyle = r.kind === 'add' ? 'rgba(52,210,123,0.12)' : 'rgba(255,90,79,0.12)'; ctx.fillRect(bx0, ry - PLH / 2, bw0, PLH); }
          text(ctx, r.t, bx0 + 12, ry, 12, 500, PC[r.kind] || 'rgba(255,255,255,0.88)', 'left', r.kind === 'more' ? FONT : MONO);
        });
        if (sy < max - 1) { const fg = ctx.createLinearGradient(0, permTop + permH - 22, 0, permTop + permH); fg.addColorStop(0, 'rgba(28,28,30,0)'); fg.addColorStop(1, 'rgba(28,28,30,0.96)'); ctx.fillStyle = fg; ctx.fillRect(bx0, permTop + permH - 22, bw0, 22); }
        ctx.restore();
        if (max > 0) { const th = Math.max(16, permH * permH / (permH + max)); ctx.fillStyle = 'rgba(255,255,255,0.32)'; rrect(ctx, bx0 + bw0 - 6, permTop + 4 + (permH - 8 - th) * (sy / max), 3, th, 1.5); ctx.fill(); }
        const bw = (rw - 28 - 8) / 2;
        ctx.fillStyle = `rgba(${44 + 20 * PK('deny')},${44 + 20 * PK('deny')},${46 + 20 * PK('deny')},1)`; rrect(ctx, rx + 14, fy, bw, 32, 16); ctx.fill(); text(ctx, perm.denyLabel || 'Denegar', rx + 14 + bw / 2, fy + 16.5, 13, 600, C.text, 'center');
        ctx.fillStyle = `rgba(255,255,255,${1 - 0.12 * PK('allow')})`; rrect(ctx, rx + 22 + bw, fy, bw, 32, 16); ctx.fill(); text(ctx, perm.cut ? 'Ver en la terminal' : 'Permitir', rx + 22 + bw * 1.5, fy + 16.5, 13, 600, '#000', 'center');
        R.push({ key: 'deny', x: rx + 14 - b.x, y: fy - b.y, w: bw, h: 32 }, { key: perm.cut ? 'terminal' : 'allow', x: rx + 22 + bw - b.x, y: fy - b.y, w: bw, h: 32 });
      } else {
        ctx.fillStyle = '#1B1B1E'; rrect(ctx, rx + 14, fy, rw - 28, 34, 17); ctx.fill();
        const note = D ? D.note : s.st === 'listo' ? 'Pídele algo más en tu terminal' : 'Sigue trabajando en tu terminal';
        text(ctx, fit(ctx, note, rw - 28 - 130, 12.5, 450), rx + 30, fy + 17.5, 12.5, 450, C.text3, 'left');
        const bx = rx + rw - 14 - 108;
        ctx.fillStyle = `rgba(255,255,255,${1 - 0.12 * PK('more')})`; rrect(ctx, bx + 4, fy + 4, 100, 26, 13); ctx.fill();
        text(ctx, 'Ver detalles', bx + 54, fy + 17.5, 12, 600, '#000', 'center');
        R.push({ key: 'more', x: bx + 4 - b.x, y: fy + 4 - b.y, w: 100, h: 26 });
      }
      kittenLaptop(ctx, rx + rw - (catUp ? 32 : 44), top + (catUp ? 26 : 92), catUp ? 26 : 34, t, ag.c, s.st === 'permiso' ? 'pregunta' : s.st === 'listo' ? 'listo' : 'trabaja', s.st === 'listo' ? (SS ? 1 : clamp(((t / 4.5) % 1) * 3, 0, 1)) : null);
      ctx.restore();
    },
    // Sin sesiones: Michi explica qué hace y cada agente se conecta con un botón
    panelSesionesVacio(ctx, b, t, d) {
      const top = b.y + 66, lx = b.x + 18, lw = 250, rx = lx + lw + 14, rw = b.x + b.w - 18 - rx;
      const SS = d.ss && d.ss.agents ? d.ss : null, R = SS ? (SS.rects = []) : [], HV = d.hov || {};
      const hk = (t % 6) / 6;
      kittenLaptop(ctx, lx + lw / 2, top + 66, 70, t, AGENTS.Claude.c, hk < 0.5 ? 'trabaja' : 'pregunta');
      text(ctx, 'Tus agentes, en la isla', lx + lw / 2, top + 134, 16, 700, C.text, 'center');
      ctx.font = `450 12.5px ${FONT}`;
      wrap(ctx, 'Michi te muestra lo que hacen y te avisa cuando necesitan tu permiso.', lw - 20).forEach((l, i) => text(ctx, l, lx + lw / 2, top + 158 + i * 18, 12.5, 450, C.text2, 'center'));
      const A = SS ? SS.agents : [['Claude', 'Claude Code', 'on', 'Conectado · 2 sesiones hoy'], ['ChatGPT', 'Codex', 'off', 'Sin conectar'], ['Gemini', 'Gemini CLI', 'off', 'Sin conectar'], ['Antigravity', 'Antigravity', 'off', 'Sin conectar']];
      A.forEach(([key, name, st, sub, kind, label], i) => {
        const y = top + i * 54, ag = AGENTS[key];
        ctx.fillStyle = SURF; rrect(ctx, rx, y, rw, 46, 18); ctx.fill();
        agentBadge(ctx, rx + 10, y + 8, 30, ag.c, ag.i, key);
        text(ctx, name, rx + 50, y + 18, 13.5, 600, C.text, 'left');
        text(ctx, fit(ctx, sub, rw - 50 - 112, 11.5, 450), rx + 50, y + 33, 11.5, 450, st === 'on' || st === 'copied' ? C.green : C.text3, 'left');
        const bx = rx + rw - 102, pk = clamp(HV['ss:connect:' + i] || 0, 0, 1);
        if (st === 'on' || st === 'copied') {
          ctx.fillStyle = 'rgba(52,210,123,0.16)'; rrect(ctx, bx, y + 9, 90, 28, 14); ctx.fill();
          text(ctx, st === 'copied' ? 'Copiado' : 'Conectado', bx + 45, y + 23.5, 12, 600, C.green, 'center');
          if (st === 'on' && kind) R.push({ key: 'connect:' + i, kind, x: bx - b.x, y: y + 9 - b.y, w: 90, h: 28 });
        } else if (st === 'soon') {
          ctx.fillStyle = 'rgba(255,255,255,0.06)'; rrect(ctx, bx, y + 9, 90, 28, 14); ctx.fill();
          text(ctx, 'Pronto', bx + 45, y + 23.5, 12, 600, C.text3, 'center');
        } else {
          const pulse = (!SS && i === 1) || st === 'ask' ? 0.5 + 0.5 * Math.sin(t * 3) : 0;
          ctx.fillStyle = `rgba(255,255,255,${1 - 0.12 * pk})`; rrect(ctx, bx, y + 9, 90, 28, 14); ctx.fill();
          if (pulse > 0) { ctx.save(); ctx.globalAlpha *= 0.35 * pulse; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; rrect(ctx, bx - 3, y + 6, 96, 34, 17); ctx.stroke(); ctx.restore(); }
          text(ctx, label || 'Conectar', bx + 45, y + 23.5, 12, 600, '#000', 'center');
          if (kind) R.push({ key: 'connect:' + i, kind, x: bx - b.x, y: y + 9 - b.y, w: 90, h: 28 });
        }
      });
      const foot = SS && SS.foot ? SS.foot : 'Se conecta aquí y se quita en Ajustes cuando quieras.';
      if (SS && SS.back) { const hv = clamp(HV['ss:back'] || 0, 0, 1), cx = lx + 15, cy = top + 15; ctx.fillStyle = `rgba(255,255,255,${0.09 + 0.11 * hv})`; ctx.beginPath(); ctx.arc(cx, cy, 15, 0, Math.PI * 2); ctx.fill(); stroke(ctx, 1.8, `rgba(255,255,255,${0.8 + 0.2 * hv})`); ctx.beginPath(); ctx.moveTo(cx + 2, cy - 4.6); ctx.lineTo(cx - 2.6, cy); ctx.lineTo(cx + 2, cy + 4.6); ctx.stroke(); R.push({ key: 'back', x: lx - b.x, y: top - b.y, w: 30, h: 30 }); }
      text(ctx, fit(ctx, foot, rw, 11, 450), rx + rw / 2, top + A.length * 54 + 1, 11, 450, SS && SS.footOk ? C.green : C.text3, 'center');
    },
    panelAgenda(ctx, b, t, d) {
      if (d.a) return agendaReal(ctx, b, t, d.a);
      const top = b.y + 66, bh = b.h - 66 - 18, lx = b.x + 18, lw = 232;
      ctx.fillStyle = SURF; rrect(ctx, lx, top, lw, bh, 24); ctx.fill();
      text(ctx, 'Diciembre', lx + 18, top + 26, 15, 700, C.text, 'left');
      const D = ['L', 'M', 'M', 'J', 'V', 'S', 'D'], cell = (lw - 28) / 7;
      D.forEach((dd, i) => text(ctx, dd, lx + 14 + cell * i + cell / 2, top + 50, 10.5, 600, C.text3, 'center'));
      // diciembre de 2026 empieza en martes
      for (let day = 1; day <= 31; day++) {
        const pos = day + 0, col = pos % 7, row = Math.floor(pos / 7);
        const cx = lx + 14 + cell * col + cell / 2, cy = top + 72 + row * 24;
        if (day === 18) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.fill(); }
        text(ctx, String(day), cx, cy + 0.5, 12, day === 18 ? 700 : 500, day === 18 ? '#000' : (col > 4 ? C.text2 : C.text), 'center');
        if (day === 21 || day === 23) { ctx.fillStyle = C.orange; ctx.beginPath(); ctx.arc(cx, cy + 10, 1.8, 0, Math.PI * 2); ctx.fill(); }
      }
      // hoy
      const ex = lx + lw + 14, ew = b.x + b.w - 18 - ex;
      text(ctx, 'Hoy', ex + 4, top + 16, 15, 700, C.text, 'left');
      text(ctx, 'viernes 18', ex + 40, top + 16.5, 13, 500, C.text2, 'left');
      const E = [['6:00', '7:00 p. m.', 'Estudio de Spring Boot', '#8C7BFF', true], ['7:30', '8:00 p. m.', 'Repaso semanal', C.orange, false], ['9:00', '9:30 p. m.', 'Leer 30 minutos', C.green, false]];
      E.forEach(([a, z, name, col, pastE], i) => {
        const y = top + 34 + i * 58;
        ctx.fillStyle = SURF; rrect(ctx, ex, y, ew, 50, 16); ctx.fill();
        ctx.fillStyle = col; rrect(ctx, ex + 12, y + 11, 4, 28, 2); ctx.fill();
        text(ctx, name, ex + 28, y + 18, 13.5, 600, pastE ? C.text2 : C.text, 'left');
        text(ctx, a + ' – ' + z, ex + 28, y + 36, 12, 450, C.text3, 'left');
      });
      // línea de «ahora» entre el primer y el segundo evento
      const ny = top + 34 + 52 + 2 + Math.sin(t) * 0.5;
      ctx.fillStyle = C.orange; ctx.beginPath(); ctx.arc(ex + 3, ny, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(ex + 3, ny - 0.75, ew - 3, 1.5);
    },
    panelAjustes(ctx, b, t, d) {
      const top = b.y + 66, x = b.x + 18, w = b.w - 36;
      text(ctx, 'Ajustes de la isla', x + 4, top + 12, 15, 700, C.text, 'left');
      const R = [
        ['Mostrar la hora en la isla', 'En reposo y junto a la música', d.showClock !== false],
        ['Formato de 24 horas', 'Hoy: 7:11 p. m.', false],
        ['Gatito en la isla', 'Duerme, baila y saluda', true],
        ['Luz de la canción', 'Colores de la carátula en Música', true],
        ['Ocultar en pantalla completa', 'Juegos y videos', true],
      ];
      const half = Math.ceil(R.length / 2), cw = (w - 10) / 2;
      [R.slice(0, half), R.slice(half)].forEach((col, ci) => {
        const cx = x + ci * (cw + 10), ch = col.length * 52 + 8;
        ctx.fillStyle = SURF; rrect(ctx, cx, top + 30, cw, ch, 22); ctx.fill();
        col.forEach(([lab, sub, on], i) => {
          const y = top + 30 + 4 + i * 52;
          if (i) { ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(cx + 18, y, cw - 36, 1); }
          text(ctx, lab, cx + 18, y + 19, 13.5, 600, C.text, 'left');
          text(ctx, sub, cx + 18, y + 36, 11.5, 450, C.text3, 'left');
          ctx.fillStyle = on ? C.green : 'rgba(255,255,255,0.16)'; rrect(ctx, cx + cw - 60, y + 14, 42, 24, 12); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(on ? cx + cw - 30 : cx + cw - 48, y + 26, 10, 0, Math.PI * 2); ctx.fill();
        });
      });
    },
    dictado(ctx, b, t, d) {
      const p = t - (d.dictAt != null ? d.dictAt : 0), real = d.voiceLevel != null;
      // nivel de voz: el de tu micrófono (en la app) o una frase simulada (en el borrador)
      let lvl;
      if (real) lvl = clamp(d.voiceLevelK != null ? d.voiceLevelK : d.voiceLevel, 0, 1);
      else { const talk = 0.4 + 0.6 * smooth((Math.sin(p * 1.15) + 0.5) * 1.6); lvl = clamp(talk * (0.45 + 0.55 * Math.abs(Math.sin(t * 2.9) * Math.sin(t * 1.3 + 1))), 0, 1); }
      const busy = d.voicePhase === 'processing';
      // la luz de colores respira con tu voz; al transcribir, gira más rápido
      // la luz del dictado tal cual el borrador: mismos colores, brillo y alcance
      draftGlow(ctx, b, 30, t, glowEnv(p, 0, 0.7) * (busy ? 0.6 : 0.35 + 0.25 * lvl), 0.35);
      const cy = b.y + 27;
      // micrófono con anillo que respira con tu voz
      const mx = b.x + 28;
      for (let i = 0; i < 3; i++) { // ondas que salen del micrófono
        const ph = (t * 0.9 + i / 3) % 1; stroke(ctx, 1.2, `rgba(255,255,255,${(1 - ph) * 0.28 * lvl})`);
        ctx.beginPath(); ctx.arc(mx, cy, 13 + ph * 11, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.save(); ctx.globalAlpha *= 0.1 + 0.15 * lvl; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(mx, cy, 13 + 3.5 * lvl, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      let mg;
      if (ctx.createConicGradient) { mg = ctx.createConicGradient(t * (busy ? 4 : 1.6), mx, cy); GLOW.forEach((c, i) => mg.addColorStop(i / (GLOW.length - 1), c)); }
      else { mg = ctx.createLinearGradient(mx - 13, cy - 13, mx + 13, cy + 13); mg.addColorStop(0, '#FF9A3C'); mg.addColorStop(0.5, '#B36BFF'); mg.addColorStop(1, '#36D1E6'); }
      ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, cy, 13, 0, Math.PI * 2); ctx.fill();
      stroke(ctx, 1.6, '#fff'); rrect(ctx, mx - 3, cy - 7, 6, 10, 3); ctx.stroke();
      ctx.beginPath(); ctx.arc(mx, cy - 1, 5.5, 0.15 * Math.PI, 0.85 * Math.PI); ctx.moveTo(mx, cy + 4.5); ctx.lineTo(mx, cy + 7); ctx.stroke();
      // botones: cancelar (gris) y terminar (blanco); en el borrador solo estaba terminar
      const cancel = d.voiceCancel !== false && real, rx = b.x + b.w - 27, cxl = rx - 32;
      // onda de voz con brillo
      const wx = b.x + 52, ww = b.w - 52 - (cancel ? 164 : 132);
      ctx.save(); ctx.beginPath(); ctx.rect(wx - 4, cy - 26, ww + 8, 52); ctx.clip();
      if (busy) {
        // transcribiendo: la onda se calma en una línea de luz que va y viene
        const sx = wx + ((t * 0.8) % 1.3) * (ww + 40) - 20, sg = ctx.createLinearGradient(sx - 40, 0, sx + 40, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.9)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
        voiceRibbons(ctx, wx, cy, ww, t * 0.6, 0.12);
        ctx.fillStyle = sg; ctx.fillRect(wx, cy - 1, ww, 2);
      } else {
        ctx.save(); if ('filter' in ctx) ctx.filter = 'blur(6px)'; ctx.globalAlpha *= 0.3; voiceRibbons(ctx, wx, cy, ww, t, lvl); ctx.restore();
        voiceRibbons(ctx, wx, cy, ww, t, lvl);
      }
      ctx.restore();
      // Michi escucha con las orejas paradas (o piensa mientras transcribe)
      const kx = b.x + b.w - (cancel ? 136 : 104), ky = cy + 2;
      if (!busy) for (let i = 0; i < 2; i++) {
        const ph = (t * 1.6 + i / 2) % 1; stroke(ctx, 1.3, `rgba(255,255,255,${(1 - ph) * 0.55 * lvl})`);
        ctx.beginPath(); ctx.arc(kx - 10 - ph * 8, ky - 6, 3 + ph * 4, -0.5 * Math.PI, 0.5 * Math.PI, true); ctx.stroke();
      }
      kitten(ctx, 'sentado', kx, ky - 1.5 * lvl, 28, 0, busy ? { look: 1, tilt: Math.sin(t * 1.8) * 0.08 } : { tilt: -0.05 - 0.14 * lvl + Math.sin(t * 2.6) * 0.04, squash: -0.07 * lvl, look: -1 });
      if (busy) for (let i = 0; i < 3; i++) { const k = Math.max(0, Math.sin(t * 4 - i * 0.8)); ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.65 * k})`; ctx.beginPath(); ctx.arc(kx + 13 + i * 4.5, ky - 10 - i * 3 - k * 1.5, 1.4 + i * 0.5, 0, Math.PI * 2); ctx.fill(); }
      num(ctx, fmt(d.voiceSecs != null ? d.voiceSecs : p), (cancel ? cxl - 19 : b.x + b.w - 52), cy + 0.5, 13, 600, C.text2, 'right');
      if (cancel) {
        ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.beginPath(); ctx.arc(cxl, cy, 13, 0, Math.PI * 2); ctx.fill();
        stroke(ctx, 1.6, '#fff'); ctx.beginPath(); ctx.moveTo(cxl - 4, cy - 4); ctx.lineTo(cxl + 4, cy + 4); ctx.moveTo(cxl + 4, cy - 4); ctx.lineTo(cxl - 4, cy + 4); ctx.stroke();
      }
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(rx, cy, 13, 0, Math.PI * 2); ctx.fill();
      if (busy) { stroke(ctx, 1.8, '#000'); ctx.beginPath(); ctx.arc(rx, cy, 6, t * 6, t * 6 + 4.2); ctx.stroke(); }
      else { ctx.fillStyle = '#000'; rrect(ctx, rx - 4.5, cy - 4.5, 9, 9, 2.2); ctx.fill(); }
      // lo que vas diciendo aparece palabra por palabra: nace borroso y de color, y se asienta en blanco
      const ty = b.y + 58, wps = 2.6;
      ctx.font = `500 13.5px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      let x = b.x + 20;
      if (real) {
        // en la app: cada palabra recuerda cuándo llegó (michi-lienzo.js); solo se ven las últimas que caben
        const ws = d.words || [], maxW = b.w - 40;
        let start = ws.length, used = 0;
        while (start > 0) { const ww2 = ctx.measureText(ws[start - 1].w + ' ').width; if (used + ww2 > maxW) break; used += ww2; start--; }
        if (!ws.length) { ctx.save(); ctx.globalAlpha *= 0.55 + 0.25 * Math.sin(t * 2.4); ctx.fillStyle = C.text3; ctx.fillText(busy ? (d.voiceCmd ? 'Entendiendo la orden…' : 'Transcribiendo…') : (d.voiceCmd ? 'Michi te escucha…' : 'Habla, te escucho…'), x, ty); ctx.restore(); }
        for (let i = start; i < ws.length; i++) {
          const k = clamp((t - ws[i].at) * wps, 0, 1), wd = ws[i].w, wdw = ctx.measureText(wd + ' ').width, f = smooth(k);
          ctx.save(); ctx.globalAlpha *= Math.max(0.02, f);
          if (f < 0.98 && 'filter' in ctx) ctx.filter = `blur(${((1 - f) * 3).toFixed(2)}px)`;
          const yy = ty + (1 - f) * 4, wk = ws[i].final ? smooth((k - 0.35) / 0.65) : 0.55 * smooth((k - 0.35) / 0.65);
          ctx.fillStyle = GLOW[ws[i].i % 5]; ctx.fillText(wd, x, yy);
          ctx.globalAlpha *= wk; ctx.fillStyle = '#fff'; ctx.fillText(wd, x, yy);
          ctx.restore();
          x += wdw;
        }
        if (!busy && ws.length && Math.sin(t * 7) > 0) { ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(x - 2, ty - 7, 1.6, 14); }
        return;
      }
      const words = 'Recuérdame llamar a mamá mañana a las seis'.split(' ');
      const shown = (p - 0.5) * wps;
      for (let i = 0; i < words.length; i++) {
        const k = clamp(shown - i, 0, 1); if (k <= 0) break;
        const wd = words[i], wdw = ctx.measureText(wd + ' ').width, f = smooth(k);
        ctx.save(); ctx.globalAlpha *= f;
        if (f < 0.98 && 'filter' in ctx) ctx.filter = `blur(${((1 - f) * 3).toFixed(2)}px)`;
        const yy = ty + (1 - f) * 4, wk = smooth((k - 0.35) / 0.65);
        ctx.fillStyle = GLOW[i % 5]; ctx.fillText(wd, x, yy);
        ctx.globalAlpha *= wk; ctx.fillStyle = '#fff'; ctx.fillText(wd, x, yy);
        ctx.restore();
        x += wdw;
      }
      if (shown > 0 && Math.sin(t * 7) > 0) { ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(x - 2, ty - 7, 1.6, 14); }
    },
    // ---------- Hey Michi ----------
    // una tarjeta centrada: Michi arriba con ondas que salen de él, tu frase debajo y una línea de estado.
    // Mientras escucha: × a la izquierda y terminar a la derecha (o tocando a Michi). Con el resultado: solo ×.
    heyEscucha(ctx, b, t, d) {
      const p = t - (d.dictAt != null ? d.dictAt : (d.stateAt != null ? d.stateAt : 0));
      const lvl = clamp(d.voiceLevelK != null ? d.voiceLevelK : (d.voiceLevel || 0), 0, 1);
      heyCard(ctx, b, t, p, d, { lvl, busy: d.voicePhase === 'processing', ws: d.words || [] });
    },
    // Hey Michi: lo que hizo Michi (o por qué no pudo) y, debajo, lo que dijiste. Se cierra sola.
    heyRespuesta(ctx, b, t, d) { heyResult(ctx, b, t, d); },
    iaRapida(ctx, b, t, d) {
      if (d.q) return iaRapidaReal(ctx, b, t, d, d.q);
      const model = d.qModel || 'Gemini', c = AIC[model], p = t - (d.qaAt != null ? d.qaAt : 0);
      const thinking = p > 1.3 && p < 3.1, answering = p >= 3.1;
      draftGlow(ctx, b, 38, t, 0.22 * glowEnv(p, 0, 0.6) + 0.78 * glowEnv(p, 0.9, 0.7, 3.0, 1.1));
      const x = b.x + 18, w = b.w - 36;
      // fila de arriba: herramientas y modelo
      const chips = [['Pantalla', 'pantalla'], ['Texto en pantalla', 'texto']];
      let cx = x;
      chips.forEach(([l, ic]) => {
        ctx.font = `500 12px ${FONT}`; const cw = ctx.measureText(l).width + 34;
        ctx.fillStyle = 'rgba(255,255,255,0.08)'; rrect(ctx, cx, b.y + 14, cw, 26, 13); ctx.fill();
        stroke(ctx, 1.3, C.text2); rrect(ctx, cx + 10, b.y + 22, 12, 9, 2); ctx.stroke();
        if (ic === 'texto') { ctx.fillStyle = C.text2; ctx.fillRect(cx + 12.5, b.y + 25, 7, 1.2); ctx.fillRect(cx + 12.5, b.y + 27.5, 5, 1.2); }
        text(ctx, l, cx + 27, b.y + 27.5, 12, 500, C.text2, 'left'); cx += cw + 6;
      });
      ctx.font = `600 12px ${FONT}`; const mw = ctx.measureText(model).width + 34;
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; rrect(ctx, x + w - mw, b.y + 14, mw, 26, 13); ctx.fill();
      aiDot(ctx, x + w - mw + 14, b.y + 27, 7, model, c); text(ctx, model, x + w - mw + 26, b.y + 27.5, 12, 600, C.text, 'left');
      { const kx = x + w - mw - 26, ky = b.y + 28;
        if (answering && p < 3.7) michiHop(ctx, 'sentado', kx, ky, 26, (p - 3.1) / 0.6);
        else kitten(ctx, 'sentado', kx, ky, 26, 0, { look: thinking ? 1 : 0, tilt: thinking ? Math.sin(t * 1.8) * 0.08 : 0 });
        if (thinking) for (let i = 0; i < 3; i++) {
          const k = Math.max(0, Math.sin(t * 4 - i * 0.8));
          ctx.fillStyle = rgbs(c, 0.4 + 0.6 * k); ctx.beginPath(); ctx.arc(kx + 13 + i * 4.5, ky - 10 - i * 3 - k * 1.5, 1.4 + i * 0.5, 0, Math.PI * 2); ctx.fill();
        } }
      // caja de pregunta
      const iy = b.y + 50, ih = 36;
      ctx.fillStyle = '#18181b'; rrect(ctx, x, iy, w, ih, ih / 2); ctx.fill();
      const q = '¿Qué dice este error?', qn = Math.floor(clamp(p / 1.0, 0, 1) * q.length);
      if (thinking) {
        const msg = 'Michi está pensando…'; ctx.font = `500 13.5px ${FONT}`; const mw2 = ctx.measureText(msg).width;
        const sx = x + 16 + ((t * 0.9) % 1.4) * (mw2 + 60) - 30, sg = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0.4)'); sg.addColorStop(0.5, '#fff'); sg.addColorStop(1, 'rgba(255,255,255,0.4)');
        ctx.fillStyle = sg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(msg, x + 16, iy + ih / 2 + 0.5);
      } else text(ctx, qn ? q.slice(0, qn) : 'Pregunta o escribe un cálculo', x + 16, iy + ih / 2 + 0.5, 13.5, 450, qn ? C.text : C.text3, 'left');
      ctx.fillStyle = qn ? '#fff' : 'rgba(255,255,255,0.2)'; ctx.beginPath(); ctx.arc(x + w - 18, iy + ih / 2, 12, 0, Math.PI * 2); ctx.fill();
      stroke(ctx, 1.8, '#000'); ctx.beginPath(); ctx.moveTo(x + w - 18, iy + ih / 2 + 4.5); ctx.lineTo(x + w - 18, iy + ih / 2 - 4.5); ctx.moveTo(x + w - 22, iy + ih / 2 - 0.5); ctx.lineTo(x + w - 18, iy + ih / 2 - 5); ctx.lineTo(x + w - 14, iy + ih / 2 - 0.5); ctx.stroke();
      // respuesta o sugerencias
      if (answering) {
        const ans = ['Falta cerrar una llave en la línea 42.', 'Agrega «}» al final de la función.'];
        typeColored(ctx, ans, x + 4, b.y + 104, 22, Math.floor(clamp((p - 3.1) / 1.6, 0, 1) * 70), c, 13.5);
      } else {
        let sx2 = x; ['Resumir', 'Explicar', 'Traducir', 'Mejorar texto'].forEach((l) => { ctx.font = `500 12px ${FONT}`; const cw = ctx.measureText(l).width + 22; ctx.fillStyle = 'rgba(255,255,255,0.06)'; rrect(ctx, sx2, b.y + 100, cw, 26, 13); ctx.fill(); text(ctx, l, sx2 + 11, b.y + 113.5, 12, 500, C.text2, 'left'); sx2 += cw + 6; });
      }
    },
    leyendo(ctx, b, t, d) {
      const c = AIC[d.qModel || 'Gemini'];
      assistantGlow(ctx, b, 34, t, 0.85 * glowEnv(t - (d.stateAt != null ? d.stateAt : -9), 0, 0.7), 0.55);
      const tx = b.x + 16, ty = b.y + 16, tw = 104, th = 64;
      screenThumb(ctx, tx, ty, tw, th);
      // línea de escaneo que recorre la captura
      const sy = ty + ((Math.sin(t * 2.4) + 1) / 2) * th;
      ctx.save(); rrect(ctx, tx, ty, tw, th, 10); ctx.clip();
      const sg = ctx.createLinearGradient(0, sy - 14, 0, sy + 2); sg.addColorStop(0, rgbs(c, 0)); sg.addColorStop(1, rgbs(c, 0.55));
      ctx.fillStyle = sg; ctx.fillRect(tx, sy - 14, tw, 16); ctx.fillStyle = rgbs(c); ctx.fillRect(tx, sy, tw, 1.6); ctx.restore();
      stroke(ctx, 2, '#fff'); [[tx, ty, 1, 1], [tx + tw, ty, -1, 1], [tx, ty + th, 1, -1], [tx + tw, ty + th, -1, -1]].forEach(([qx, qy, sx, sy2]) => { ctx.beginPath(); ctx.moveTo(qx + sx * 10, qy); ctx.lineTo(qx, qy); ctx.lineTo(qx, qy + sy2 * 10); ctx.stroke(); });
      text(ctx, 'Leyendo tu pantalla', tx + tw + 16, b.y + 34, 14, 600, C.text, 'left');
      text(ctx, 'Captura · texto en pantalla', tx + tw + 16, b.y + 54, 12, 500, C.text2, 'left');
      for (let i = 0; i < 3; i++) { ctx.fillStyle = rgbs(c, 0.35 + 0.65 * Math.max(0, Math.sin(t * 5 - i * 0.7))); ctx.beginPath(); ctx.arc(tx + tw + 20 + i * 10, b.y + 74, 3, 0, Math.PI * 2); ctx.fill(); }
      { const kx = b.x + b.w - 46, ky = b.y + b.h / 2 + 4, kh = 40, lk = Math.sin(t * 2.4) > 0 ? 1 : -1;
        kitten(ctx, 'sentado', kx, ky + bob(t, 2.4, 0.6), kh, 0, { look: -lk, breathe: 0.6 });
        glasses(ctx, kx, ky + bob(t, 2.4, 0.6), kh, '#1c1c1f');
        // brillo del lente cuando pasa la línea de escaneo
        const gl = Math.max(0, Math.sin(t * 2.4 + 0.6)); ctx.fillStyle = `rgba(255,255,255,${0.5 * gl})`; ctx.fillRect(kx - 6, ky - 10, 2, 1.5); }
    },
    controlPC(ctx, b, t, d) {
      const model = d.qModel || 'Gemini', c = AIC[model];
      assistantGlow(ctx, b, b.h / 2, t, 0.9 * glowEnv(t - (d.stateAt != null ? d.stateAt : -9), 0, 0.7), 0.32);
      const pr = 11 + 2.5 * (0.5 + 0.5 * Math.sin(t * 3));
      ctx.fillStyle = rgbs(c, 0.28); ctx.beginPath(); ctx.arc(b.x + 22, b.y + b.h / 2, pr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = rgbs(c); ctx.beginPath(); ctx.arc(b.x + 22, b.y + b.h / 2, 9, 0, Math.PI * 2); ctx.fill();
      text(ctx, INITIAL[model] || 'G', b.x + 22, b.y + b.h / 2 + 0.5, 10, 800, '#fff', 'center');
      text(ctx, model + ' está usando tu PC', b.x + 42, b.y + b.h / 2 + 0.5, 13, 600, C.text, 'left');
      { const kx = b.x + b.w - 116, ky = b.y + b.h / 2 + 2, mx = Math.sin(t * 1.7) * 3, my = Math.sin(t * 2.3 + 1) * 1.2;
        kitten(ctx, 'sentado', kx, ky, 28, 0, { look: mx > 0 ? 1 : -1 });
        ctx.fillStyle = '#E8E8EE'; ctx.beginPath(); ctx.ellipse(kx + 16 + mx, ky + 10 + my, 4.2, 5.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = rgbs(c); ctx.fillRect(kx + 15.4 + mx, ky + 5.6 + my, 1.2, 3);
        ctx.fillStyle = '#f6f2ec'; rrect(ctx, kx + 10 + mx, ky + 5 + my, 6, 4, 2); ctx.fill(); }
      ctx.fillStyle = '#fff'; rrect(ctx, b.x + b.w - 84, b.y + 7, 72, 26, 13); ctx.fill();
      text(ctx, 'Detener', b.x + b.w - 48, b.y + b.h / 2 + 0.5, 12.5, 700, '#000', 'center');
    },
    panelFocus(ctx, b, t, d) {
      const F = d.f || null;
      const top = b.y + 66, cx = b.x + 130, cy = top + 106, r = 80;
      const run = F ? F.running : d.focusRun, frac = F ? F.frac : (run ? clamp(1 - (t - d.focusAt) / 1500, 0, 1) : 1);
      const brk = F && F.isBreak, ac = brk ? C.green : C.orange;
      // marcas de minutos alrededor del anillo
      for (let i = 0; i < 60; i++) {
        const a = -Math.PI / 2 + i / 60 * Math.PI * 2, big = i % 5 === 0;
        stroke(ctx, big ? 1.6 : 1, `rgba(255,255,255,${big ? 0.28 : 0.12})`);
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * (r + 12), cy + Math.sin(a) * (r + 12)); ctx.lineTo(cx + Math.cos(a) * (r + (big ? 18 : 15)), cy + Math.sin(a) * (r + (big ? 18 : 15))); ctx.stroke();
      }
      ctx.lineCap = 'round'; ctx.lineWidth = 8;
      ctx.strokeStyle = brk ? 'rgba(52,210,123,0.14)' : 'rgba(255,154,60,0.14)'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      const ae = -Math.PI / 2 + Math.PI * 2 * frac;
      let rg;
      if (ctx.createConicGradient) { rg = ctx.createConicGradient(-Math.PI / 2, cx, cy); rg.addColorStop(0, brk ? '#7CF2A8' : '#FFB45E'); rg.addColorStop(1, brk ? '#1FA35F' : '#FF7A2E'); } else rg = ac;
      ctx.strokeStyle = rg; ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, ae); ctx.stroke();
      // mientras corre, el anillo respira con una luz suave
      ctx.save(); ctx.shadowColor = brk ? 'rgba(124,242,168,0.9)' : 'rgba(255,170,90,0.9)'; ctx.shadowBlur = run ? 10 + 6 * Math.sin(t * 2.4) : 6; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(cx + Math.cos(ae) * r, cy + Math.sin(ae) * r, run ? 5.5 : 4.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      const left = F ? F.left : (run ? 25 * 60 - (t - d.focusAt) : 25 * 60);
      num(ctx, fmt(left).padStart(5, '0'), cx, cy - 6, 44, 300, C.text, 'center');
      const sub = F ? F.sub : (run ? 'Enfocado' : 'Bloque 1 de 2');
      text(ctx, sub, cx, cy + 24, 12.5, 500, run ? ac : C.text2, 'center');
      // controles
      const rx = b.x + 262, rw = b.x + b.w - 22 - rx;
      ctx.fillStyle = SURF; rrect(ctx, rx, top, rw, 36, 18); ctx.fill();
      text(ctx, '−', rx + 22, top + 18.5, 18, 400, C.text, 'center'); text(ctx, '+', rx + rw - 22, top + 18.5, 18, 400, C.text, 'center');
      text(ctx, F ? F.label : '25 min de foco', rx + rw / 2, top + 19, 13.5, 600, C.text, 'center');
      const P = F && F.presets && F.presets.length ? F.presets : [{ name: 'Breve', sub: '15 + 3' }, { name: 'Clásico', sub: '25 + 5', active: true }, { name: 'Profundo', sub: '50 + 10' }, { name: 'Tuyo', sub: '25 min' }];
      const pw = rw / P.length, act = Math.max(0, P.findIndex((q) => q.active));
      ctx.fillStyle = SURF; rrect(ctx, rx, top + 46, rw, 48, 20); ctx.fill();
      // la pastilla elegida se desliza con su muelle (F.presetK lo mueve la app)
      const pk = F && F.presetK != null ? F.presetK : act;
      if (P.some((q) => q.active)) { ctx.fillStyle = 'rgba(255,255,255,0.16)'; rrect(ctx, rx + 3 + pw * pk, top + 49, pw - 6, 42, 17); ctx.fill(); }
      P.forEach((q, i) => { text(ctx, q.name, rx + pw * i + pw / 2, top + 63.5, 12.5, 600, q.active ? C.text : C.text2, 'center'); text(ctx, q.sub, rx + pw * i + pw / 2, top + 80, 11, 500, C.text3, 'center'); });
      const sc = 1 - 0.05 * Math.sin(Math.PI * clamp(d.focusPressK || 0, 0, 1));
      // con una sesión en marcha o en pausa aparece «Terminar» a la derecha (se desliza desde el botón)
      const endK = clamp(F && F.endK != null ? F.endK : 0, 0, 1.1), mw = rw - 112 * clamp(endK, 0, 1);
      if (endK > 0.02) {
        ctx.save(); ctx.globalAlpha *= clamp(endK, 0, 1);
        const ex = rx + rw - 104 * clamp(endK, 0, 1);
        // entra con un rebote: la píldora crece, el cuadrado gira a su sitio y el texto aparece
        const pk = F && F.endPop != null ? F.endPop : endK, ps = 0.72 + 0.28 * clamp(pk, 0, 1.25);
        ctx.translate(ex + 52, top + 124); ctx.scale(ps, ps); ctx.translate(-(ex + 52), -(top + 124));
        ctx.fillStyle = `rgba(255,69,58,${0.1 + 0.06 * clamp(pk, 0, 1)})`; rrect(ctx, ex, top + 104, 104, 40, 20); ctx.fill();
        ctx.save(); ctx.translate(ex + 23.5, top + 124); ctx.rotate((1 - clamp(pk, 0, 1)) * Math.PI / 2);
        ctx.fillStyle = '#FF453A'; rrect(ctx, -5.5, -5.5, 11, 11, 2.5); ctx.fill(); ctx.restore();
        ctx.globalAlpha *= clamp(pk * 1.3 - 0.2, 0, 1);
        text(ctx, 'Terminar', ex + 62 + (1 - clamp(pk, 0, 1)) * 8, top + 124.5, 13.5, 600, '#FF6961', 'center');
        ctx.restore();
      }
      ctx.save(); ctx.translate(rx + mw / 2, top + 124); ctx.scale(sc, sc);
      ctx.fillStyle = run ? C.button : '#fff'; rrect(ctx, -mw / 2, -20, mw, 40, 20); ctx.fill();
      if (run) { ctx.fillStyle = C.text; rrect(ctx, -40, -6, 3.5, 12, 1); ctx.fill(); rrect(ctx, -34, -6, 3.5, 12, 1); ctx.fill(); }
      else { ctx.fillStyle = '#000'; ctx.beginPath(); ctx.moveTo(-40, -6); ctx.lineTo(-31, 0); ctx.lineTo(-40, 6); ctx.closePath(); ctx.fill(); }
      const btn = F ? F.button : (run ? 'Pausar' : 'Iniciar');
      text(ctx, btn, 6, 0.5, 14.5, 600, run ? C.text : '#000', 'center');
      ctx.restore();
      // esta semana: barras por día
      text(ctx, 'Esta semana', rx, top + 158, 12, 500, C.text2, 'left');
      text(ctx, F ? F.today : '50 min hoy', rx + rw, top + 158, 12, 600, C.text, 'right');
      const W = F && F.week ? F.week : [80, 120, 45, 95, 50, 0, 0], ti = F ? F.todayIdx : 4, mx = Math.max(30, ...W), cw2 = rw / 7;
      W.forEach((v, i) => {
        const bx = rx + i * cw2 + cw2 / 2 - 4, hh = Math.max(4, v / mx * 30);
        ctx.fillStyle = i === ti ? C.orange : 'rgba(255,255,255,0.2)'; rrect(ctx, bx, top + 200 - hh, 8, hh, 4); ctx.fill();
        text(ctx, 'LMMJVSD'[i], bx + 4, top + 212.5, 10.5, i === ti ? 700 : 500, i === ti ? C.orange : C.text3, 'center');
      });
      if (F && F.chipsK > 0.01) drawTimerChips(ctx, b, F.chips, F.chipsK);
    },
  });

  // Agenda con tus eventos y tareas (mismo dibujo que el borrador)
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  // IA rápida con los datos de la app: el mismo dibujo del borrador, con todas sus funciones
  // (Pantalla, Texto en pantalla, Usar mi PC, el modelo, las ideas y Traducir). Guarda dónde
  // quedó cada botón en Q.rects (coordenadas dentro de la isla) para que la app sepa qué se tocó.
  function iaRapidaReal(ctx, b, t, d, Q) {
    const model = Q.model || 'Gemini', c = AIC[model] || AIC.Gemini, p = t - (d.qaAt != null ? d.qaAt : 0);
    const thinking = Q.busy, R = (Q.rects = []);
    // la luz del borrador, tal cual: un destello al abrir y la luz completa mientras piensa
    // la luz del borrador, pero sin regarse lejos de la isla: se queda pegada al borde
    ctx.save(); squirclePath(ctx, b.x - 7, b.y - 7, b.w + 14, b.h + 14, 45, 0.6); ctx.clip();
    // la luz del panel de IA, un 15 % más brillante
    draftGlow(ctx, b, 38, t, 1.15 * (0.22 * glowEnv(p, 0, 0.6) + 0.78 * clamp(Q.glowK || 0, 0, 1)));
    ctx.restore();
    const x = b.x + 18, w = b.w - 36, ty = b.y + 14;
    // una ficha elegida se llena de blanco (con un rebote) y su texto pasa a negro: se ve cuál está puesta
    const chip = (label, key, ic, onK) => {
      const k = clamp(onK || 0, 0, 1.15), kc = clamp(k, 0, 1);
      ctx.font = `500 12px ${FONT}`; const cw = ctx.measureText(label).width + 34;
      const sc = 1 + 0.06 * Math.sin(Math.PI * kc) * (k > 0.02 && k < 0.98 ? 1 : 0);
      ctx.save(); ctx.translate(cx + cw / 2, ty + 13); ctx.scale(sc, sc); ctx.translate(-(cx + cw / 2), -(ty + 13));
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; rrect(ctx, cx, ty, cw, 26, 13); ctx.fill();
      if (kc > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.94 * kc})`; rrect(ctx, cx + (1 - kc) * cw / 2, ty, cw * kc, 26, 13); ctx.fill(); }
      const col = kc > 0.5 ? '#000' : C.text2;
      stroke(ctx, 1.3, col); rrect(ctx, cx + 10, ty + 8, 12, 9, 2); ctx.stroke();
      if (ic === 'texto') { ctx.fillStyle = col; ctx.fillRect(cx + 12.5, ty + 11, 7, 1.2); ctx.fillRect(cx + 12.5, ty + 13.5, 5, 1.2); }
      if (ic === 'pantalla') { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx + 16, ty + 12.5, 1.6, 0, Math.PI * 2); ctx.fill(); }
      text(ctx, label, cx + 27, ty + 13.5, 12, kc > 0.5 ? 600 : 500, col, 'left');
      ctx.restore();
      R.push({ key, x: cx - b.x, y: ty - b.y, w: cw, h: 26 }); cx += cw + 6;
    };
    let cx = x;
    chip('Pantalla', 'pantalla', 'pantalla', Q.shotK != null ? Q.shotK : (Q.shot ? 1 : 0));
    chip('Texto en pantalla', 'ocr', 'texto', false);
    // a la derecha: el modelo y «Usar mi PC» (una ficha redonda con la pantalla, verde si está encendido)
    ctx.font = `600 12px ${FONT}`; const mw = ctx.measureText(model).width + 34;
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; rrect(ctx, x + w - mw, ty, mw, 26, 13); ctx.fill();
    aiDot(ctx, x + w - mw + 14, ty + 13, 7, AIC[model] ? model : 'Gemini', c); text(ctx, model, x + w - mw + 26, ty + 13.5, 12, 600, C.text, 'left');
    R.push({ key: 'modelo', x: x + w - mw - b.x, y: ty - b.y, w: mw, h: 26 });
    const pcx = x + w - mw - 6 - 26, pk = clamp(Q.usePcK == null ? (Q.usePc ? 1 : 0) : Q.usePcK, 0, 1);
    ctx.fillStyle = `rgba(${Math.round(lerp(255, 52, pk))},${Math.round(lerp(255, 199, pk))},${Math.round(lerp(255, 89, pk))},${lerp(0.08, 0.22, pk)})`;
    ctx.beginPath(); ctx.arc(pcx + 13, ty + 13, 13, 0, Math.PI * 2); ctx.fill();
    stroke(ctx, 1.3, pk > 0.5 ? '#34C759' : C.text2); rrect(ctx, pcx + 7, ty + 8, 12, 8.5, 1.8); ctx.stroke(); ctx.beginPath(); ctx.moveTo(pcx + 10.5, ty + 19); ctx.lineTo(pcx + 15.5, ty + 19); ctx.stroke();
    R.push({ key: 'pc', x: pcx - b.x, y: ty - b.y, w: 26, h: 26 });
    { const kx = pcx - 24, ky = ty + 14;
      kitten(ctx, 'sentado', kx, ky, 26, 0, { look: thinking ? 1 : 0, tilt: thinking ? Math.sin(t * 1.8) * 0.08 : 0 });
      if (thinking) for (let i = 0; i < 3; i++) {
        const k = Math.max(0, Math.sin(t * 4 - i * 0.8));
        ctx.fillStyle = rgbs(c, 0.4 + 0.6 * k); ctx.beginPath(); ctx.arc(kx + 13 + i * 4.5, ky - 10 - i * 3 - k * 1.5, 1.4 + i * 0.5, 0, Math.PI * 2); ctx.fill();
      } }
    // caja de pregunta (el texto lo escribe el campo de verdad, que va debajo y transparente)
    const iy = b.y + 50, ih = 36;
    ctx.fillStyle = '#18181b'; rrect(ctx, x, iy, w, ih, ih / 2); ctx.fill();
    Q.input = { x: x + 16 - b.x, y: iy - b.y, w: w - 52, h: ih };
    if (thinking) {
      const msg = 'Michi está pensando…'; ctx.font = `500 13.5px ${FONT}`; const mw2 = ctx.measureText(msg).width;
      const sx = x + 16 + ((t * 0.9) % 1.4) * (mw2 + 60) - 30, sg = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0);
      sg.addColorStop(0, 'rgba(255,255,255,0.4)'); sg.addColorStop(0.5, '#fff'); sg.addColorStop(1, 'rgba(255,255,255,0.4)');
      ctx.fillStyle = sg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(msg, x + 16, iy + ih / 2 + 0.5);
    } else {
      if (Q.field) {
        // en la app: el cursor y la selección donde están de verdad (campo-dibujado.js)
        if (!Q.typed) text(ctx, 'Pregunta o escribe un cálculo', x + 16, iy + ih / 2 + 0.5, 13.5, 450, C.text3, 'left');
        Q.field(ctx, t, { x: x + 16, w: w - 56, cy: iy + ih / 2 + 0.5, color: rgbs(c), select: rgbs(c, 0.36) });
      }
      ctx.font = `450 13.5px ${FONT}`;
      let v = Q.field ? '' : Q.typed || '';
      while (v.length > 1 && ctx.measureText(v).width > w - 56) v = v.slice(1);
      if (!Q.field) text(ctx, v || 'Pregunta o escribe un cálculo', x + 16, iy + ih / 2 + 0.5, 13.5, 450, v ? C.text : C.text3, 'left');
      if (!Q.field && Q.focused && Math.floor(t * 1.9) % 2 === 0) { ctx.fillStyle = rgbs(c); ctx.fillRect(x + 16 + (v ? ctx.measureText(v).width + 1 : -1), iy + ih / 2 - 9, 1.6, 18); }
    }
    const can = Boolean(Q.typed) || thinking;
    ctx.fillStyle = can ? '#fff' : 'rgba(255,255,255,0.2)'; ctx.beginPath(); ctx.arc(x + w - 18, iy + ih / 2, 12, 0, Math.PI * 2); ctx.fill();
    if (thinking) { ctx.fillStyle = '#000'; rrect(ctx, x + w - 22, iy + ih / 2 - 4, 8, 8, 2); ctx.fill(); }
    else { stroke(ctx, 1.8, '#000'); ctx.beginPath(); ctx.moveTo(x + w - 18, iy + ih / 2 + 4.5); ctx.lineTo(x + w - 18, iy + ih / 2 - 4.5); ctx.moveTo(x + w - 22, iy + ih / 2 - 0.5); ctx.lineTo(x + w - 18, iy + ih / 2 - 5); ctx.lineTo(x + w - 14, iy + ih / 2 - 0.5); ctx.stroke(); }
    R.push({ key: 'enviar', x: x + w - 34 - b.x, y: iy - b.y, w: 34, h: ih });
    // las ideas del borrador, con «Crear pasos» de la app al final
    // la fila de abajo: las ideas, la app que Michi está viendo o las IAs para elegir
    const row = Q.row || (Q.prompts || ['Resumir', 'Explicar', 'Traducir', 'Mejorar texto']).map((l) => ({ key: 'idea:' + l, label: l }));
    ctx.font = `500 11.5px ${FONT}`;
    const words = row.map((o) => ctx.measureText(o.label).width + (o.x ? 14 : 0)), all = words.reduce((a, v) => a + v, 0);
    // si no caben, primero se juntan un poco; si aun así sobran, la rueda las corre
    const pad = clamp((w + 6 - all) / row.length - 6, 15, 20);
    Q.rowMax = Math.max(0, Math.ceil(all + row.length * (pad + 6) - 6 - w));
    const shift = clamp(Q.rowX || 0, 0, Q.rowMax);
    let sx2 = x - shift;
    ctx.save(); ctx.beginPath(); ctx.rect(x, b.y + 98, w, 30); ctx.clip();
    row.forEach((o, i) => {
      const cw = Math.min(words[i] + pad, w), y = b.y + 100;
      ctx.fillStyle = o.on ? 'rgba(255,255,255,0.94)' : 'rgba(255,255,255,0.06)'; rrect(ctx, sx2, y, cw, 26, 13); ctx.fill();
      text(ctx, o.label, sx2 + pad / 2, y + 13.5, 11.5, o.on ? 600 : 500, o.on ? '#000' : C.text2, 'left');
      if (o.x) { stroke(ctx, 1.5, 'rgba(0,0,0,0.6)'); const qx = sx2 + cw - 12, qy = y + 13; ctx.beginPath(); ctx.moveTo(qx - 3, qy - 3); ctx.lineTo(qx + 3, qy + 3); ctx.moveTo(qx + 3, qy - 3); ctx.lineTo(qx - 3, qy + 3); ctx.stroke(); }
      const from = Math.max(x, sx2), to = Math.min(x + w, sx2 + cw);
      if (to - from > 14) R.push({ key: o.key, x: from - b.x, y: 100, w: to - from, h: 26 });
      sx2 += cw + 6;
    });
    for (const [side, k] of [[0, shift], [1, Q.rowMax - shift]]) if (k > 1) {
      const gx = side ? x + w - 34 : x, g = ctx.createLinearGradient(gx, 0, gx + 34, 0);
      g.addColorStop(side, '#000'); g.addColorStop(1 - side, 'rgba(0,0,0,0)'); ctx.globalAlpha = Math.min(1, k / 12); ctx.fillStyle = g; ctx.fillRect(gx, b.y + 98, 34, 30);
    }
    ctx.restore();
  }

  function agendaReal(ctx, b, t, A) {
    const top = b.y + 66, bh = b.h - 66 - 18, lx = b.x + 18, lw = 232;
    ctx.fillStyle = SURF; rrect(ctx, lx, top, lw, bh, 24); ctx.fill();
    text(ctx, MESES[A.month], lx + 18, top + 26, 15, 700, C.text, 'left');
    // flechas para cambiar de mes
    stroke(ctx, 1.6, C.text2);
    [[lx + lw - 44, -1], [lx + lw - 20, 1]].forEach(([ax, dir]) => { ctx.beginPath(); ctx.moveTo(ax - 2 * dir, top + 21); ctx.lineTo(ax + 2 * dir, top + 26); ctx.lineTo(ax - 2 * dir, top + 31); ctx.stroke(); });
    const D = ['L', 'M', 'M', 'J', 'V', 'S', 'D'], cell = (lw - 28) / 7;
    D.forEach((dd, i) => text(ctx, dd, lx + 14 + cell * i + cell / 2, top + 50, 10.5, 600, C.text3, 'center'));
    const rows = Math.ceil((A.firstWeekday + A.days) / 7), rh = rows > 5 ? 20 : 24;
    A.cells = [];
    for (let day = 1; day <= A.days; day++) {
      const pos = day - 1 + A.firstWeekday, col = pos % 7, row = Math.floor(pos / 7);
      const cx = lx + 14 + cell * col + cell / 2, cy = top + 72 + row * rh;
      A.cells.push({ x: cx - cell / 2 - b.x, y: cy - rh / 2 - b.y, w: cell, h: rh, day });
      const isSel = day === A.selectedDay, isToday = day === A.today;
      if (isSel) { const k = easeSpring(clamp((t - (A.selAt || 0)) / 0.45, 0, 1)); ctx.fillStyle = isToday ? '#fff' : 'rgba(255,255,255,0.22)'; ctx.beginPath(); ctx.arc(cx, cy, 11 * k, 0, Math.PI * 2); ctx.fill(); }
      else if (isToday) { stroke(ctx, 1.4, 'rgba(255,255,255,0.5)'); ctx.beginPath(); ctx.arc(cx, cy, 10.5, 0, Math.PI * 2); ctx.stroke(); }
      text(ctx, String(day), cx, cy + 0.5, 12, isSel || isToday ? 700 : 500, isSel && isToday ? '#000' : (col > 4 ? C.text2 : C.text), 'center');
      if (A.busy.includes(day)) { ctx.fillStyle = C.orange; ctx.beginPath(); ctx.arc(cx, cy + 10, 1.8, 0, Math.PI * 2); ctx.fill(); }
    }
    const ex = lx + lw + 14, ew = b.x + b.w - 18 - ex;
    const wd = DIAS[A.selected.getDay()] + ' ' + A.selected.getDate();
    text(ctx, A.selectedIsToday ? 'Hoy' : MESES[A.selected.getMonth()].slice(0, 3), ex + 4, top + 16, 15, 700, C.text, 'left');
    ctx.font = `700 15px ${FONT}`; const hw = ctx.measureText(A.selectedIsToday ? 'Hoy' : MESES[A.selected.getMonth()].slice(0, 3)).width;
    text(ctx, wd, ex + 14 + hw, top + 16.5, 13, 500, C.text2, 'left');
    if (A.list) { A.list(ctx, ex, top, ew, bh, t); return; } // la app: con «+», casillas y rueda (michi-agenda.js)
    if (!A.items.length) {
      ctx.fillStyle = SURF; rrect(ctx, ex, top + 34, ew, 50, 16); ctx.fill();
      text(ctx, 'Nada para este día', ex + 18, top + 52, 13.5, 600, C.text2, 'left');
      text(ctx, 'Agrega un evento o una tarea', ex + 18, top + 70, 12, 450, C.text3, 'left');
    }
    const cols = ['#8C7BFF', C.orange, C.green, '#5B8CFF', '#FF5E8A'];
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    A.items.slice(0, 3).forEach((it, i) => {
      const y = top + 34 + i * 58, past = it.done || (A.selectedIsToday && it.at >= 0 && it.at < nowMin - 30 && it.kind === 'event');
      const k = easeSpring(clamp((t - (A.since || 0) - i * 0.06) / 0.5, 0, 1));
      ctx.save(); ctx.globalAlpha *= clamp(k * 1.3, 0, 1); ctx.translate((1 - k) * 18, 0);
      ctx.fillStyle = SURF; rrect(ctx, ex, y, ew, 50, 16); ctx.fill();
      ctx.fillStyle = it.color || (it.kind === 'task' ? (it.urgent ? C.red : C.text3) : cols[i % cols.length]); rrect(ctx, ex + 12, y + 11, 4, 28, 2); ctx.fill();
      text(ctx, fit(ctx, it.title, ew - 44, 13.5, 600), ex + 28, y + 18, 13.5, 600, past ? C.text2 : C.text, 'left');
      text(ctx, fit(ctx, it.kind === 'task' ? (it.done ? 'Tarea hecha' : 'Tarea' + (it.time && it.time !== 'Tarea' ? ' · ' + it.time : '')) : it.time, ew - 44, 12, 450), ex + 28, y + 36, 12, 450, C.text3, 'left');
      ctx.restore();
    });
    if (A.items.length > 3) text(ctx, '+' + (A.items.length - 3) + ' más', ex + ew, top + 16.5, 12, 500, C.text3, 'right');
    // la línea de «ahora» entre el evento pasado y el siguiente
    if (A.selectedIsToday && A.items.length) {
      const nextI = A.items.slice(0, 3).findIndex((it) => it.at >= nowMin);
      if (nextI > 0) { const ny = top + 34 + nextI * 58 - 4 + Math.sin(t) * 0.5; ctx.fillStyle = C.orange; ctx.beginPath(); ctx.arc(ex + 3, ny, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(ex + 3, ny - 0.75, ew - 3, 1.5); }
    }
  }

  // ---------- Avisos vivos: saludos, agua, batería, agenda… ----------
  // Una sola idea: la isla se convierte en lo que te cuenta. El cielo de esa hora, un vaso de agua, una pila…
  // y Michi va de su sitio a la escena y, al acabar, vuelve a su sitio.
  Object.assign(SHAPES, {
    saludo: { w: 396, h: 88, r: 44 }, avisoTarde: { w: 396, h: 88, r: 44 }, avisoDia: { w: 420, h: 88, r: 44 },
    avisoAgua: { w: 372, h: 76, r: 38 }, bateria: { w: 372, h: 76, r: 38 }, avisoVista: { w: 392, h: 76, r: 38 }, avisoPostura: { w: 372, h: 84, r: 42 },
    avisoTarea: { w: 340, h: 72, r: 36 }, avisoAgenda: { w: 400, h: 76, r: 38 }, avisoSimple: { w: 320, h: 68, r: 34 },
  });
  const VIVOS = new Set(['saludo', 'avisoTarde', 'avisoDia', 'avisoAgua', 'bateria', 'avisoVista', 'avisoPostura', 'avisoTarea', 'avisoAgenda', 'avisoSimple', 'avisoJuego', 'heyRespuesta']);
  // Los datos de cada aviso (michi-avisos.js) van por separado: el que se va conserva los suyos mientras se apaga.
  const AV_DEMO = {
    avisoTarde: { title: 'Ya es tarde', sub: '¿Lo dejamos por hoy?' },
    avisoDia: { cols: [{ icon: 'sun', big: '19°', small: 'Despejado', c: [255, 176, 64] }, { big: '8:00', small: 'Clase de Java', c: [90, 150, 255] }, { big: '3', small: 'tareas', c: [48, 209, 88] }] },
    avisoAgua: { title: 'Hora de tomar agua', from: 750, to: 1000, target: 2000, button: 'Ya tomé' },
    bateria: { title: 'Cargando', level: 0.82, charging: true },
    avisoVista: { title: 'Descansa la vista', sub: 'Mira algo a unos 6 metros durante 20 segundos' },
    avisoPostura: { title: 'Revisa tu postura', sub: 'Espalda recta, hombros sueltos y la pantalla a la altura de los ojos' },
    avisoTarea: { title: 'Es la hora de tu tarea', sub: 'Entregar el taller' },
    avisoAgenda: { title: 'Clase de Java', sub: 'Empieza en 10 min', time: '8:00' },
    avisoSimple: { title: 'Michi', sub: '', tone: 'info' },
  };
  const av = (d, state) => (AS_PREV && d.avPrev && d.avPrev[state]) || (d.av && d.av[state]) || AV_DEMO[state];
  let MOON = null, MOON_MUTE = false; // la luna también viaja: de la escena a su sitio en el reposo
  let AS_PREV = false; // la escena que se va sigue donde iba, no vuelve a empezar
  const pAt = (d, t) => (d.still ? 20 : t - ((AS_PREV ? d.prevAt : d.stateAt) != null ? (AS_PREV ? d.prevAt : d.stateAt) : -9)); // segundos desde que salió; sin movimiento, ya terminado
  // al irse, las letras se apagan antes que la luz: nunca se pisan con la hora que vuelve
  const leaving = (d) => (AS_PREV ? 1 - smooth((NOW - d.stateAt) / 0.12) : 1);
  const tAt = (d, t) => (d.still ? 1.2 : t);
  const up = (p, a, dur) => easeSpring(clamp((p - a) / (dur || 0.7), 0, 1));
  const seg = (p, a, dur) => clamp((p - a) / dur, 0, 1);
  const rnd = (i, s) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
  function glowDot(ctx, x, y, r, c, a) {
    if (a <= 0.004 || r <= 0.1) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, k] of [[0, 1], [0.25, 0.62], [0.5, 0.28], [0.75, 0.08], [1, 0]]) g.addColorStop(at, rgbs(c, a * k));
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // título y línea de abajo: entran de izquierda a derecha, con el borde suave
  function vivoText(ctx, d, x, cy, title, sub, room, p, o) {
    o = o || {}; const s1 = o.s1 || 15.5, s2 = o.s2 || 12.5, a = o.at == null ? 0.18 : o.at, K = (dl) => (d.still ? 1 : (p - a - dl) / 0.6);
    const lines = o.lines || (sub ? [sub] : []), lh = s2 + 4, y1 = cy - (lines.length ? (s2 + 8 + (lines.length - 1) * lh) / 2 : 0);
    ctx.save(); ctx.globalAlpha *= leaving(d);
    wipeText(ctx, fit(ctx, title, room, s1, 600), x, y1, s1, 600, [255, 255, 255], 1, K(0));
    lines.forEach((l, i) => wipeText(ctx, fit(ctx, l, room, s2, 500), x, y1 + s1 / 2 + 6.5 + s2 / 2 + i * lh, s2, 500, [255, 255, 255], o.a2 || 0.66, K(0.12 + i * 0.08))); ctx.restore();
  }
  const vivoW = (ctx, title, sub, s1, s2) => Math.max(tw(ctx, title || '', s1 || 15.5, 600), tw(ctx, sub || '', s2 || 12.5, 500));
  // una línea si cabe; si no, dos (como mucho: el resto acaba en «…»)
  function twoLines(ctx, str, w, size) {
    if (!str) return []; ctx.font = `500 ${size}px ${FONT}`; const all = ctx.measureText(str).width, ws = wrap(ctx, str, all <= w ? w : Math.min(w, Math.max(all * 0.56, w * 0.6)));
    if (ws.length <= 1) return ws; return [ws[0], fit(ctx, ws.slice(1).join(' '), w, size, 500)];
  }
  // ---- cielo ----
  function starField(ctx, b, t, k, still, n, clear) {
    for (let i = 0; i < n; i++) {
      const x = b.x + 16 + rnd(i, 1) * (b.w - 32), y = b.y + 7 + rnd(i, 2) * (b.h - 16), on = still ? 1 : smooth((k - rnd(i, 3) * 0.55) / 0.4);
      if (on <= 0 || (x < clear && Math.abs(y - b.y - b.h / 2) < 24)) continue; // nunca sobre las letras
      const tk = still ? 0.7 : 0.45 + 0.55 * Math.abs(Math.sin(t * (0.6 + rnd(i, 4) * 1.3) + i * 1.7)), dim = x < clear ? 0.6 : 1;
      ctx.fillStyle = `rgba(234,231,255,${0.85 * tk * on * dim})`; ctx.beginPath(); ctx.arc(x, y, (0.45 + rnd(i, 5) * 0.65) * (0.6 + 0.4 * on), 0, 7); ctx.fill();
    }
  }
  function shootingStar(ctx, x0, y0, x1, y1, k) {
    if (k <= 0 || k >= 1) return;
    const e = 1 - Math.pow(1 - k, 2), x = lerp(x0, x1, e), y = lerp(y0, y1, e), l = 58 * Math.sin(k * Math.PI), n = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / n, uy = (y1 - y0) / n;
    const g = ctx.createLinearGradient(x, y, x - ux * l, y - uy * l), a = Math.sin(k * Math.PI); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(190,178,255,0)');
    stroke(ctx, 1.5, g); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - ux * l, y - uy * l); ctx.stroke(); glowDot(ctx, x, y, 7, [230, 224, 255], 0.8 * a);
  }
  // la luna B (la misma del reposo), grande: es la hamaca de Michi
  function bigMoon(ctx, x, y, r, rot, a, t, still) {
    MOON = { x, y, r, rot, a }; if (MOON_MUTE) return;
    glowDot(ctx, x, y, r * 2.7, [168, 150, 255], (0.34 + (still ? 0.03 : 0.05 * Math.sin(t * 0.9))) * a);
    ctx.save(); ctx.globalAlpha *= clamp(a * 1.5, 0, 1); moonGlyph(ctx, x, y, r, rot); ctx.restore();
  }
  const hillY = (b, x, x0, amp, s) => { const u = clamp((x - x0) / (b.x + b.w - x0), 0, 1); return b.y + b.h + 3 - amp * smooth(u * 1.55) * (1 + 0.1 * Math.sin(u * 5.2 + s)); };
  function hill(ctx, b, x0, amp, s, c0, c1, rim) {
    ctx.beginPath(); ctx.moveTo(x0, b.y + b.h + 26);
    for (let x = x0; x <= b.x + b.w + 24; x += 4) ctx.lineTo(x, hillY(b, x, x0, amp, s));
    ctx.lineTo(b.x + b.w + 24, b.y + b.h + 26); ctx.closePath();
    const g = ctx.createLinearGradient(0, b.y + b.h - amp, 0, b.y + b.h); g.addColorStop(0, c0); g.addColorStop(1, c1); ctx.fillStyle = g; ctx.fill();
    if (rim) { const r = ctx.createLinearGradient(x0, 0, b.x + b.w, 0); r.addColorStop(0, rgbs(rim.c, 0)); r.addColorStop(0.5, rgbs(rim.c, rim.a)); r.addColorStop(1, rgbs(rim.c, rim.a * 0.55));
      stroke(ctx, 1.3, r); ctx.beginPath(); for (let x = x0; x <= b.x + b.w + 24; x += 4) { const y = hillY(b, x, x0, amp, s); x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); }
  }
  function cloud(ctx, x, y, s, a) {
    if (a <= 0.01) return;
    ctx.save(); ctx.globalAlpha *= a; const g = ctx.createLinearGradient(0, y - 9 * s, 0, y + 6 * s); g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, '#B9D3F6'); ctx.fillStyle = g;
    ctx.beginPath(); for (const [dx, dy, r] of [[-11, 1, 5], [-3.5, -3, 7.4], [6, -1, 6], [12.5, 2, 4]]) { ctx.moveTo(x + (dx + r) * s, y + dy * s); ctx.arc(x + dx * s, y + dy * s, r * s, 0, 7); } ctx.rect(x - 11 * s, y, 23.5 * s, 6 * s); ctx.fill(); ctx.restore();
  }
  // cola de zetas y bostezo, con las mismas piezas de la app
  function yawn(ctx, cx, cy, h, k) { if (k <= 0.25) return; ctx.save(); ctx.globalAlpha *= (k - 0.25) / 0.75; ctx.fillStyle = '#F2A0B6'; ctx.beginPath(); ctx.ellipse(cx - h * 0.02, cy - h * 0.06, h * 0.06, h * 0.075 * k, 0, 0, 7); ctx.fill(); ctx.restore(); }

  const GREET_SUB = { manana: 'Primero: Repaso a las 7:30', tarde: 'Nada pendiente por hoy', noche: 'Mañana: Clase a las 8:00' };
  const greetSub = (d) => (d.greetSub != null ? d.greetSub : GREET_SUB[d.period || 'manana']);
  const GREET = { manana: 'Buenos días', tarde: 'Buenas tardes', noche: 'Buenas noches' };
  function greetNight(ctx, b, t, d, p) {
    const T = tAt(d, t), cy = b.y + b.h / 2, mx = b.x + b.w - 74, k = clamp(p / 1.1, 0, 1);
    ambient(ctx, b, mx, cy, 250, [96, 78, 236], 0.44 * smooth(p / 0.9)); ambient(ctx, b, b.x + b.w * 0.36, b.y + b.h + 30, 170, [44, 74, 210], 0.34 * smooth((p - 0.15) / 1));
    starField(ctx, b, T, k * 1.1, d.still, 34, b.x + b.w - 142);
    // la luna sube por un arco con Michi encima; cuando él se acuesta, cede con su peso
    const e = d.still ? 1 : up(p, 0.12, 1.05), lie = 2.35, dip = d.still || p < lie ? 0 : Math.exp(-(p - lie) * 3.2) * Math.sin((p - lie) * 9) * 3.4;
    const x = mx + (1 - e) * 46, y = cy + 1.5 + (1 - e) * 82 + dip, rot = -0.62 + (1 - e) * 0.9 + (d.still ? 0 : Math.sin(T * 0.8) * 0.045);
    bigMoon(ctx, x, y, 28, rot, smooth(p / 0.5), T, d.still);
    const sp = (a) => (d.still ? 1 : up(p, a, 0.5)) * (d.still ? 0.8 : 0.6 + 0.4 * Math.abs(Math.sin(T * 1.05 + a * 3)));
    if (p > 0.7) { sparkle(ctx, x + 40, cy - 22, 5 * sp(0.7), T * 0.2, 'rgba(238,232,255,0.95)'); sparkle(ctx, x - 44, cy + 19, 3.4 * sp(1.0), -T * 0.18, 'rgba(238,232,255,0.85)'); }
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot + 0.62); ctx.translate(-x, -y);
    const fx = x + 1.5, foot = y + 9.5; // donde se apoya, en el hueco de la luna
    if (p < 1.35 && !d.still) kitten(ctx, 'sentado', fx, foot - 14, 28, 0, { look: p < 0.95 ? 0 : -1 });
    else if (p < 2.1 && !d.still) { const q = Math.sin(seg(p, 1.35, 0.75) * Math.PI); kitten(ctx, 'sentado', fx, foot - 14, 28, 0, { blink: q > 0.25, squash: -0.15 * q }); yawn(ctx, fx, foot - 16, 28, q); }
    else if (p < lie && !d.still) kitten(ctx, 'acostado', fx, foot - 9, 18, 0, { squash: 0.12 * Math.sin(seg(p, 2.1, 0.25) * Math.PI), breathe: 0 });
    else { kitten(ctx, 'durmiendo', fx, foot - 8.5, 17.5, 0); if (!d.still) { ctx.save(); ctx.globalAlpha *= seg(p, 2.6, 0.4); sleepZ(ctx, fx + 13, foot - 14, 11, T); ctx.restore(); } }
    ctx.restore();
    if (!d.still) shootingStar(ctx, b.x + b.w * 0.34, b.y + 3, b.x + b.w * 0.74, b.y + 21, seg(p, 2.95, 0.75));
  }
  function greetMorning(ctx, b, t, d, p) {
    const T = tAt(d, t), sx = b.x + b.w - 92, e = d.still ? 1 : 1 - Math.pow(1 - seg(p, 0.15, 1.7), 2.6), sy = b.y + b.h - 6 - 48 * e, x0 = b.x + b.w - 214, wake = 1.25;
    ambient(ctx, b, sx, b.y + b.h - 6, 290, [222, 70, 104], 0.4 * smooth(p / 0.7)); ambient(ctx, b, sx, sy + 8, 210, [255, 142, 54], 0.62 * e + 0.12 * smooth(p / 0.5));
    // rayos que giran despacio y el sol
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6 + T * 0.09, l = (58 + 16 * Math.sin(i * 2.3 + T * 0.8)) * e; if (l < 4) continue;
      const g = ctx.createRadialGradient(sx, sy, 12, sx, sy, 18 + l); g.addColorStop(0, 'rgba(255,206,120,0.17)'); g.addColorStop(1, 'rgba(255,170,80,0)'); ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(sx, sy, 18 + l, a - 0.1, a + 0.1); ctx.closePath(); ctx.fill(); }
    ctx.restore();
    glowDot(ctx, sx, sy, 46, [255, 206, 120], 0.75 * smooth(p / 0.6));
    const g = ctx.createRadialGradient(sx - 4, sy - 5, 1, sx, sy, 17); g.addColorStop(0, '#FFFDF0'); g.addColorStop(0.55, '#FFE39A'); g.addColorStop(1, '#FFB74A'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, 16.5, 0, 7); ctx.fill();
    // tres pájaros que pasan
    if (!d.still) for (let i = 0; i < 3; i++) { const q = seg(p, 1.7 + i * 0.16, 3.2); if (q <= 0 || q >= 1) continue; const bx = lerp(b.x + b.w + 8, b.x + b.w - 190, q), by = b.y + 11 + i * 3 - Math.sin(q * 5 + i) * 2, f = Math.sin(T * 9 + i * 1.4) * 2.1;
      stroke(ctx, 1.25, `rgba(48,14,24,${0.85 * Math.sin(q * Math.PI) ** 0.5})`); ctx.beginPath(); ctx.moveTo(bx - 4.4, by - f); ctx.quadraticCurveTo(bx - 1.8, by - 1.9, bx, by); ctx.quadraticCurveTo(bx + 1.8, by - 1.9, bx + 4.4, by - f); ctx.stroke(); }
    hill(ctx, b, x0 + 16, 34, 2.4, '#5A2032', '#22090F', { c: [255, 168, 96], a: 0.35 * e }); hill(ctx, b, x0 + 62, 25, 0.4, '#30101C', '#0B0306', { c: [255, 196, 120], a: 0.95 * e });
    const kx = b.x + b.w - 47, gy = hillY(b, kx, x0 + 62, 25, 0.4) + 1.5;
    // el sol le da en la cara: se despierta, se estira y se queda mirándolo
    if (p < wake && !d.still) { kitten(ctx, 'durmiendo', kx, gy - 9.5, 20, 0); ctx.save(); ctx.globalAlpha *= 1 - seg(p, wake - 0.4, 0.3); sleepZ(ctx, kx + 13, gy - 16, 11, T); ctx.restore(); }
    else if (p < wake + 0.75 && !d.still) { const q = Math.sin(seg(p, wake, 0.75) * Math.PI); kitten(ctx, 'acostado', kx - 3 * q, gy - 9, 19.5, 0, { squash: 0.2 * q, breathe: 0, blink: true }); }
    else if (p < wake + 1.4 && !d.still) { const q = Math.sin(seg(p, wake + 0.75, 0.65) * Math.PI); kitten(ctx, 'sentado', kx, gy - 16, 32, 0, { squash: -0.2 * q, blink: q > 0.2 }); yawn(ctx, kx, gy - 18, 32, q); }
    else if (p < wake + 2.1 && !d.still) michiHop(ctx, 'sentado', kx, gy - 16, 32, seg(p, wake + 1.4, 0.7));
    else kitten(ctx, 'sentado', kx, gy - 16, 32, 0, { look: -1 });
  }
  function greetAfternoon(ctx, b, t, d, p) {
    const T = tAt(d, t), sx = b.x + b.w - 34, e = d.still ? 1 : up(p, 0.1, 0.9), sy = b.y + 23 - (1 - e) * 44, x0 = b.x + b.w - 196;
    // una nube cruza delante del sol y toda la isla se oscurece un poco
    const c1 = d.still ? sx - 60 : lerp(sx + 74, sx - 74, seg(p, 0.4, 5.6)), veil = 1 - 0.34 * Math.exp(-Math.pow((c1 - sx) / 15, 2));
    ambient(ctx, b, b.x + b.w - 60, b.y - 4, 300, [44, 138, 255], 0.78 * smooth(p / 0.7) * (0.75 + 0.25 * veil)); ambient(ctx, b, sx, sy, 130, [255, 214, 120], 0.66 * e * veil);
    glowDot(ctx, sx, sy, 40, [255, 226, 150], 0.75 * veil * e);
    const g = ctx.createRadialGradient(sx - 3, sy - 4, 1, sx, sy, 14); g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.6, '#FFF0B8'); g.addColorStop(1, '#FFD45E'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, 13, 0, 7); ctx.fill();
    cloud(ctx, c1, sy + 5, 1.05, 0.96 * seg(p, 0.4, 0.6)); cloud(ctx, d.still ? b.x + b.w - 160 : lerp(b.x + b.w - 128, b.x + b.w - 166, seg(p, 0.2, 6)), b.y + 15, 0.62, 0.5 * seg(p, 0.5, 0.8));
    hill(ctx, b, x0 + 4, 30, 2.4, '#1F6F62', '#0A2A2C', { c: [150, 240, 210], a: 0.25 }); hill(ctx, b, x0 + 50, 23, 0.4, '#1C8A5C', '#07301F', { c: [190, 255, 200], a: 0.7 * (0.7 + 0.3 * veil) });
    const kx = b.x + b.w - 56, gy = hillY(b, kx, x0 + 50, 23, 0.4) + 1.5, h = 31, px = h / 19;
    // la cometa sube con un tirón y se queda volando
    const ke = d.still ? 1 : up(p, 0.75, 1.1), wx = d.still ? 0 : Math.sin(T * 1.3) * 5 + Math.sin(T * 2.9) * 1.6, wy = d.still ? 0 : Math.sin(T * 1.8 + 1) * 3;
    const qx = lerp(kx - 16, kx - 72, ke) + wx * ke, qy = lerp(gy - 18, b.y + 28, ke) + wy * ke, hx = kx - 7.6 * px, hy = gy - 9.6 * px;
    if (ke > 0.02) {
      stroke(ctx, 0.8, 'rgba(255,255,255,0.72)'); ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo((hx + qx) / 2 + 3, (hy + qy) / 2 + 13 - wy, qx, qy); ctx.stroke();
      ctx.save(); ctx.translate(qx, qy); ctx.rotate(-0.42 + wx * 0.03); const s = 0.4 + 0.6 * clamp(ke, 0, 1.1); ctx.scale(s, s);
      stroke(ctx, 1.2, '#FF8FB0'); ctx.beginPath(); ctx.moveTo(0, 11); for (let i = 1; i <= 8; i++) ctx.lineTo(Math.sin(T * 5 - i * 0.8) * (0.5 + i * 0.42), 11 + i * 2.1); ctx.stroke();
      const q = [[0, -12, 8.4, -2, 0, -2, '#FF5C7A'], [0, -12, -8.4, -2, 0, -2, '#FF86A0'], [0, 11, 8.4, -2, 0, -2, '#FFC93C'], [0, 11, -8.4, -2, 0, -2, '#FFDD7A']];
      for (const [ax, ay, bx, by, cx, cy, c] of q) { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.closePath(); ctx.fill(); }
      ctx.restore();
    }
    const pull = d.still ? 0 : Math.max(0, Math.sin(T * 1.3 + 0.4)) * 0.05;
    if (p < 0.75 && !d.still) kitten(ctx, 'sentado', kx, gy - h / 2, h, 0, { look: -1 }); else kitten(ctx, 'saludando', kx, gy - h / 2, h, 0, { flip: true, tilt: -pull });
  }
  Object.assign(CONTENT, {
    saludo(ctx, b, t, d) {
      const per = d.period || 'manana', p = pAt(d, t);
      (per === 'noche' ? greetNight : per === 'tarde' ? greetAfternoon : greetMorning)(ctx, b, t, d, p);
      const title = d.greetTitle || `${GREET[per]}, ${d.userName || 'Eidan'}`, room = b.w - 28 - (per === 'noche' ? 122 : per === 'tarde' ? 156 : 132);
      vivoText(ctx, d, b.x + 28, b.y + b.h / 2, title, greetSub(d), room, p, { s1: 18.5, s2: 13, at: 0.35, a2: 0.74 });
    },
    // «Ya es tarde»: Michi apaga la lámpara y salen las estrellas
    avisoTarde(ctx, b, t, d) {
      const p = pAt(d, t), T = tAt(d, t), cy = b.y + b.h / 2, off = 1.75, lit = d.still ? 0 : 1 - smooth((p - off) / 0.12), flick = p > off && p < off + 0.3 ? 0.25 * Math.max(0, Math.sin((p - off) * 40)) : 0, L = clamp(lit + flick, 0, 1) * smooth(p / 0.5), dark = 1 - lit;
      const lx = b.x + b.w - 92, floor = b.y + b.h - 15, kx = b.x + b.w - 56;
      ambient(ctx, b, kx, cy, 240, [84, 72, 220], 0.36 * smooth(dark)); starField(ctx, b, T, d.still ? 1 : seg(p, off + 0.1, 1.2) * 1.1, d.still, 30, b.x + b.w - 142);
      if (dark > 0.01) { const mk = d.still ? 1 : up(p, off + 0.25, 0.9); if (mk > 0) bigMoon(ctx, b.x + b.w - 26, b.y + 21 + (1 - mk) * 12, 9.5 * (0.6 + 0.4 * mk), -0.35 + (d.still ? 0 : Math.sin(T * 0.7) * 0.05), clamp(mk, 0, 1) * 0.9, T, d.still); }
      // lámpara: cuelga del borde de arriba y se mece cuando tira del cordón
      const drop = d.still ? 1 : up(p, 0.1, 0.8), sw = d.still || p < off ? 0 : Math.exp(-(p - off) * 1.7) * Math.sin((p - off) * 7) * 0.13;
      ctx.save(); ctx.translate(lx, b.y - 2 - (1 - drop) * 34); ctx.rotate(sw);
      if (L > 0.01) { const g = ctx.createLinearGradient(0, 24, 0, 84); g.addColorStop(0, `rgba(255,206,120,${0.62 * L})`); g.addColorStop(1, 'rgba(255,180,80,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-12, 25); ctx.lineTo(12, 25); ctx.lineTo(56, 92); ctx.lineTo(-56, 92); ctx.closePath(); ctx.fill(); glowDot(ctx, 0, 27, 34, [255, 214, 140], 0.85 * L); }
      stroke(ctx, 1.3, 'rgba(255,255,255,0.45)'); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 12); ctx.stroke();
      if (L > 0.01) { ctx.fillStyle = `rgba(255,240,200,${L})`; ctx.beginPath(); ctx.arc(0, 25.5, 4.2, 0, 7); ctx.fill(); }
      ctx.fillStyle = L > 0.4 ? '#FFB24D' : '#5D5A86'; ctx.beginPath(); ctx.moveTo(-5, 12); ctx.lineTo(5, 12); ctx.lineTo(13.5, 24.5); ctx.quadraticCurveTo(0, 28, -13.5, 24.5); ctx.closePath(); ctx.fill();
      ctx.restore();
      if (L > 0.01) ambient(ctx, b, lx, b.y + 26, 200, [255, 160, 60], 0.3 * L);
      const tug = d.still ? 0 : Math.sin(seg(p, off - 0.22, 0.44) * Math.PI) * 5, cx = lx + 14 + sw * 30; // el cordón
      stroke(ctx, 1, 'rgba(255,255,255,0.55)'); ctx.beginPath(); ctx.moveTo(lx + 9 + sw * 22, b.y + 22 - (1 - drop) * 34); ctx.lineTo(cx, b.y + 41 + tug - (1 - drop) * 34); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, b.y + 42.5 + tug - (1 - drop) * 34, 1.9, 0, 7); ctx.fill();
      const h = 33;
      if (!d.still && p < 1.15) kitten(ctx, 'sentado', kx, floor - h / 2, h, 0, { look: p > 0.6 ? -1 : 0 });
      else if (!d.still && p < off + 0.35) { const q = seg(p, 1.15, 0.35); kitten(ctx, 'saludando', kx - 1 - 2 * smooth(q), floor - h / 2 - 2.5 * Math.sin(seg(p, 1.3, 0.55) * Math.PI), h, 0, { flip: true, tilt: -0.05 * q }); }
      else if (!d.still && p < off + 1.15) { const q = Math.sin(seg(p, off + 0.4, 0.7) * Math.PI); kitten(ctx, 'sentado', kx - 2, floor - h / 2, h, 0, { blink: q > 0.2, squash: -0.15 * q }); yawn(ctx, kx - 2, floor - h / 2 - 2, h, q); }
      else { kitten(ctx, 'durmiendo', kx - 2, floor - 10, 21, 0); if (!d.still) { ctx.save(); ctx.globalAlpha *= seg(p, off + 1.4, 0.4); sleepZ(ctx, kx + 12, floor - 18, 12, T); ctx.restore(); } }
      vivoText(ctx, d, b.x + 28, cy, av(d, 'avisoTarde').title, '', b.w - 28 - 134, p, { s1: 18.5, s2: 13, at: 0.35, a2: 0.74, lines: [av(d, 'avisoTarde').sub] });
    },
    // Tu día de un vistazo: el tiempo, lo primero y lo pendiente; entran uno tras otro
    avisoDia(ctx, b, t, d) {
      const p = pAt(d, t), T = tAt(d, t), cy = b.y + b.h / 2, cols = av(d, 'avisoDia').cols, n = cols.length, right = 74, L = colsAt(ctx, cols), k0 = smooth(p / 0.8);
      ambient(ctx, b, b.x + 44, cy, 190, cols[0].c, 0.42 * k0); if (n > 1) ambient(ctx, b, b.x + L[1].x + 40, cy + 20, 150, cols[1].c, 0.3 * smooth((p - 0.2) / 0.8)); if (n > 2) ambient(ctx, b, b.x + L[2].x + 20, cy, 130, cols[2].c, 0.3 * smooth((p - 0.4) / 0.8));
      cols.forEach((c, i) => {
        const at = 0.16 + i * 0.16, k = d.still ? 1 : up(p, at, 0.6), x = b.x + L[i].x, a = d.still ? 1 : seg(p, at, 0.25); if (a <= 0) return;
        if (i) { ctx.fillStyle = `rgba(255,255,255,${0.16 * a})`; ctx.fillRect(x - 15, cy - 17, 1, 34); }
        ctx.save(); ctx.globalAlpha *= a * leaving(d); ctx.translate(0, (1 - k) * 10);
        if (c.icon) { dayIcon(ctx, c.icon, x + 9, cy - 12, T); text(ctx, c.big, x + 24, cy - 11.5, 18, 600, C.text, 'left'); }
        else text(ctx, c.big, x, cy - 11.5, 18, 600, C.text, 'left');
        text(ctx, fit(ctx, c.small, L[i].w, 12.5, 500), x, cy + 11.5, 12.5, 500, 'rgba(255,255,255,0.7)', 'left'); ctx.restore();
      });
      const kx = b.x + b.w - 42, q = seg(p, 0.85, 0.7); if (!d.still && q > 0 && q < 1) michiHop(ctx, 'sentado', kx, cy + 4, 32, q); else kitten(ctx, 'sentado', kx, cy + 4, 32, 0, { look: d.still || (p > 1.8 && p < 3.6) ? -1 : 0 });
    },
    // El agua: la isla es el vaso. Cae una gota, hace ondas y el nivel es lo que llevas hoy
    avisoAgua(ctx, b, t, d) {
      const p = pAt(d, t), T = tAt(d, t), w = av(d, 'avisoAgua'), cy = b.y + b.h / 2, goal = w.done, poured = w.drankAt != null && t >= w.drankAt, drank = !poured ? 0 : d.still ? 9 : t - w.drankAt;
      const f0 = Math.min(1, w.from / w.target), f1 = poured ? Math.min(1, w.to / w.target) : f0, f = poured ? lerp(f0, f1, easeOut(drank / 0.9)) : f0, lvl = (goal ? lerp(0.3, 0.77, d.still ? 1 : up(p, 0.15, 1.3)) : (0.1 + 0.72 * f) * (d.still ? 1 : up(p, 0.05, 0.8)));
      const hit = 0.62, dx0 = b.x + b.w - (w.button && !poured ? 178 : 112), ysurf = b.y + b.h * (1 - lvl);
      const rip = (x) => { let y = 0; const add = (u, amp, x0) => { if (u <= 0 || u > 2.6) return; const D = Math.abs(x - x0), fr = u * 210; y += amp * Math.exp(-u * 1.5) * Math.exp(-Math.pow((D - fr) / 52, 2)) * Math.cos((D - fr) * 0.115) * (0.22 + 0.78 * smooth((x - (dx0 - 96)) / 70)); };
        if (!d.still) { if (!goal) add(p - hit, 7.5, dx0); if (poured) for (let i = 0; i < 3; i++) add(drank - 0.18 - i * 0.2, 6, dx0 + (i - 1) * 16); } return y; };
      const surf = (x, s) => ysurf + (d.still ? 0 : Math.sin(x * 0.032 + T * 1.7 + s) * 1.7 + Math.sin(x * 0.071 - T * 2.3 + s * 2) * 0.8 + (goal ? Math.sin(x * 0.02 + T * 2.4) * 1.6 * Math.exp(-p * 0.4) : 0)) - rip(x);
      const wave = (s, off, c0, c1) => { ctx.beginPath(); ctx.moveTo(b.x - 24, b.y + b.h + 24); for (let x = b.x - 24; x <= b.x + b.w + 24; x += 3) ctx.lineTo(x, surf(x, s) + off); ctx.lineTo(b.x + b.w + 24, b.y + b.h + 24); ctx.closePath(); const g = ctx.createLinearGradient(0, ysurf, 0, b.y + b.h); g.addColorStop(0, c0); g.addColorStop(1, c1); ctx.fillStyle = g; ctx.fill(); };
      ambient(ctx, b, b.x + b.w * 0.6, b.y + b.h, 260, [20, 120, 255], 0.34 * smooth(p / 0.7));
      wave(1.9, -2.5, 'rgba(70,170,255,0.42)', 'rgba(16,84,190,0.42)');
      // Michi flota en su salvavidas: sube con el agua y se inclina con las ondas
      const kx = b.x + b.w - 44 - (w.button ? 0 : 0), ks = surf(kx, 0), slope = (surf(kx + 9, 0) - surf(kx - 9, 0)) / 18, h = 30, base = Math.min(ks + 6.5, b.y + b.h - 6), ky = Math.max(b.y + h / 2 + 7, base - h / 2 + 3);
      const catX = w.button ? b.x + b.w - 136 : kx, cs = surf(catX, 0), csl = (surf(catX + 9, 0) - surf(catX - 9, 0)) / 18, cky = goal ? Math.max(b.y + h / 2 + 4, cs + 3) : Math.max(b.y + h / 2 + 6, Math.min(cs + 7, b.y + b.h - 6) - h / 2 + 2);
      const wet = goal ? 1 : 0, hop = goal || !poured || f1 > 0.6 ? 0 : seg(drank, 0.7, 0.7); // con el vaso casi lleno no hay sitio para saltar
      ctx.save(); ctx.translate(catX, cky); ctx.rotate(d.still ? 0 : clamp(csl, -0.3, 0.3)); ctx.translate(-catX, -cky);
      const drop = !d.still && !goal && p < hit;
      if (hop > 0 && hop < 1) michiHop(ctx, 'sentado', catX, cky, h, hop); else kitten(ctx, goal ? 'saludando' : 'sentado', catX, cky, h, 0, { look: drop ? (dx0 > catX ? 1 : -1) : 0, blink: !d.still && !goal && p > hit && p < hit + 0.22 ? true : undefined });
      const ry = goal ? cky + 3 : cky + h * 0.34; ctx.lineCap = 'butt'; for (let i = 0; i < 6; i++) { ctx.strokeStyle = i % 2 ? '#FF5C6C' : '#FFFFFF'; ctx.lineWidth = 5; ctx.beginPath(); ctx.ellipse(catX, ry, 15.5, 5, 0, i * Math.PI / 6, (i + 1) * Math.PI / 6 + 0.02); ctx.stroke(); }
      ctx.restore();
      wave(0, 1.5, goal ? 'rgba(48,160,255,0.42)' : 'rgba(40,146,255,0.8)', 'rgba(9,66,170,0.86)');
      { const g = ctx.createLinearGradient(b.x, 0, b.x + b.w, 0); g.addColorStop(0, 'rgba(190,232,255,0.06)'); g.addColorStop(0.42, 'rgba(190,232,255,0.1)'); g.addColorStop(0.62, 'rgba(220,244,255,0.9)'); g.addColorStop(1, 'rgba(190,232,255,0.3)'); stroke(ctx, 1.4, g); ctx.beginPath(); for (let x = b.x - 24; x <= b.x + b.w + 24; x += 3) { const y = surf(x, 0) + 1.5; x === b.x - 24 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); }
      if (!d.still) { const nb = goal ? 16 : 7; for (let i = 0; i < nb; i++) { const q = (T * (0.35 + rnd(i, 7) * 0.4) + rnd(i, 8)) % 1, bx = b.x + 20 + rnd(i, 9) * (b.w - 40) + Math.sin(q * 9 + i) * 2, by = b.y + b.h - q * (b.h * lvl - 3); ctx.strokeStyle = `rgba(214,240,255,${(bx < b.x + b.w * 0.56 ? 0.16 : 0.55) * Math.sin(q * Math.PI)})`; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.arc(bx, by, 1 + rnd(i, 6) * 1.6, 0, 7); ctx.stroke(); } }
      const fall = (q, x) => { if (q <= 0 || q >= 1) return; const y = lerp(b.y - 10, ysurf, q * q), s = 4.4; ctx.save(); ctx.translate(x, y); ctx.scale(1 - 0.12 * q, 1 + 0.25 * q); const g = ctx.createLinearGradient(0, -2 * s, 0, s); g.addColorStop(0, '#D6F0FF'); g.addColorStop(1, '#3AA0FF'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, -2 * s); ctx.bezierCurveTo(s * 0.5, -s * 0.9, s, -s * 0.3, s, s * 0.15); ctx.arc(0, s * 0.15, s, 0, Math.PI); ctx.bezierCurveTo(-s, -s * 0.3, -s * 0.5, -s * 0.9, 0, -2 * s); ctx.fill(); ctx.restore(); };
      const splash = (u, x) => { if (u <= 0 || u >= 0.55) return; for (let i = 0; i < 7; i++) { const vx = (i - 3) * 15, q = u; ctx.fillStyle = `rgba(214,240,255,${0.9 * (1 - u / 0.55)})`; ctx.beginPath(); ctx.arc(x + vx * q, ysurf - (62 - Math.abs(i - 3) * 11) * q + 190 * q * q, 1.35, 0, 7); ctx.fill(); } };
      if (!d.still && !goal) { fall(seg(p, 0.18, hit - 0.18), dx0); splash(p - hit, dx0); }
      if (poured) for (let i = 0; i < 3; i++) { fall(seg(drank, i * 0.2 - 0.12, 0.3), dx0 + (i - 1) * 16); splash(drank - 0.18 - i * 0.2, dx0 + (i - 1) * 16); }
      const room = b.w - 28 - (w.button ? 164 : 76), ml = Math.round(lerp(w.from, poured ? w.to : w.from, easeOut(drank / 0.9))), title = goal ? w.title : poured ? w.title2 || w.title : w.title;
      vivoText(ctx, d, b.x + 28, cy, title, goal ? w.sub : `Llevas ${ml} de ${w.target} ml`, room, p, { a2: 0.86, at: 0.2 });
      if (w.button) { const k = leaving(d) * (d.still ? 1 : up(p, 0.45, 0.5)) * (poured ? 1 - smooth(drank / 0.18) : 1), pr = w.pressAt != null ? Math.sin(seg(t, w.pressAt, 0.24) * Math.PI) : 0, r = { x: b.w - 16 - 82, y: b.h / 2 - 16, w: 82, h: 32 }; if (k > 0.01) actButton(ctx, b, r, 0, { prs: { 'c:0': pr } }, k, '#fff', () => text(ctx, w.button, 0, 0.5, 13, 600, '#06336F', 'center'));
        if (poured) { const q = leaving(d) * (d.still ? 1 : up(drank, 0.3, 0.55)); if (q > 0) { ctx.save(); ctx.translate(b.x + b.w - 57, cy); ctx.scale(q, q); check(ctx, 0, 0, 14, '#FFFFFF', seg(drank, 0.45, 0.35), 2.3); ctx.restore(); } } }
    },
    // La batería: la isla entera es la pila, con su bornecito a la derecha
    bateria(ctx, b, t, d) {
      const p = pAt(d, t), T = tAt(d, t), n = av(d, 'bateria'), cy = b.y + b.h / 2, ch = n.charging, crit = !ch && n.level <= 0.1, c = ch ? [48, 209, 88] : n.level > 0.2 ? [150, 160, 176] : crit ? [255, 58, 48] : [255, 149, 10];
      const e = d.still ? 1 : ch ? 1 - Math.pow(1 - seg(p, 0.12, 1.15), 3) : up(p, 0.12, 0.8), beat = d.still ? 0.8 : ch ? 1 : 0.62 + 0.38 * Math.pow(0.5 + 0.5 * Math.cos(T * (crit ? 5.4 : 3.2)), 2), W = b.w * n.level * e, x1 = b.x + W;
      const g = ctx.createLinearGradient(b.x, 0, x1, 0); g.addColorStop(0, rgbs(c, 0.3 * beat)); g.addColorStop(0.75, rgbs(c, 0.5 * beat)); g.addColorStop(1, rgbs(c, 0.8 * beat)); ctx.fillStyle = g; ctx.fillRect(b.x - 24, b.y - 24, W + 24, b.h + 48);
      const gl = ctx.createLinearGradient(x1, 0, x1 + 74, 0); gl.addColorStop(0, rgbs(c, (ch ? 0.42 : 0.8) * beat)); if (!ch) gl.addColorStop(0.14, rgbs(c, 0.46 * beat)); gl.addColorStop(0.4, rgbs(c, 0.13 * beat)); gl.addColorStop(1, rgbs(c, 0)); ctx.fillStyle = gl; ctx.fillRect(x1, b.y - 24, 74, b.h + 48);
      if (ch) { ctx.fillStyle = `rgba(220,255,228,${0.5 * clamp(e * 2, 0, 1) * (1 - 0.6 * e)})`; ctx.fillRect(x1 - 1.4, b.y - 24, 1.4, b.h + 48); }
      if (ch && !d.still) { // la carga corre hacia la punta
        ctx.save(); ctx.beginPath(); ctx.rect(b.x - 24, b.y - 24, W + 24, b.h + 48); ctx.clip();
        for (let i = 0; i < 2; i++) { const q = (T * 0.42 + i * 0.5) % 1, sx = lerp(b.x - 70, x1 + 40, q), s = ctx.createLinearGradient(sx - 60, 0, sx, 0); s.addColorStop(0, 'rgba(160,255,190,0)'); s.addColorStop(1, 'rgba(190,255,210,0.2)'); ctx.fillStyle = s; ctx.beginPath(); ctx.moveTo(sx - 60, b.y - 4); ctx.lineTo(sx - 12, b.y - 4); ctx.lineTo(sx, cy); ctx.lineTo(sx - 12, b.y + b.h + 4); ctx.lineTo(sx - 60, b.y + b.h + 4); ctx.closePath(); ctx.fill(); }
        for (let i = 0; i < 9; i++) { const q = (T * (0.3 + rnd(i, 1) * 0.3) + rnd(i, 2)) % 1; ctx.fillStyle = `rgba(220,255,230,${0.7 * Math.sin(q * Math.PI)})`; ctx.beginPath(); ctx.arc(lerp(b.x + 10, x1, q), b.y + 10 + rnd(i, 3) * (b.h - 20), 0.7 + rnd(i, 4) * 0.8, 0, 7); ctx.fill(); }
        ctx.restore();
      }
      const kx = b.x + b.w - (n.button ? 176 : 46), r = ACT_BTN.bateria(b.w, b.h, d)[0]; let x = b.x + 26;
      if (ch) { const k = d.still ? 1 : up(p, 0.3, 0.6); if (k > 0) { ctx.save(); ctx.translate(x + 9, cy); ctx.scale(k, k); glowDot(ctx, 0, 0, 24, [190, 255, 205], 0.5); bolt(ctx, 0, 0, 26, '#fff'); ctx.restore(); } x += 30; }
      const sub = ch ? `${Math.round(n.level * 100 * (d.still ? 1 : e))} % · Conectado` : n.sub;
      vivoText(ctx, d, x, cy, n.title, sub, b.x + b.w - (n.button ? 200 : 76) - x, p, { a2: 0.84, at: 0.22 });
      if (ch) { const q = seg(p, 0.75, 0.75); if (!d.still && q > 0 && q < 1) michiHop(ctx, 'sentado', kx, cy + 3, 32, q); else kitten(ctx, 'sentado', kx, cy + 3, 32, 0); if (!d.still) burst(ctx, kx, cy, 32, (p - 0.95) / 0.9, '#BFFFD0'); }
      else { const q = d.still ? 1 : seg(p, 0.55, 0.5); kitten(ctx, q < 0.3 ? 'sentado' : 'acostado', kx, q < 0.3 ? cy + 1 : cy + 6, q < 0.3 ? 28 : 19, 0, { squash: q > 0.3 && q < 1 ? 0.14 * Math.sin((q - 0.3) / 0.7 * Math.PI) : 0, blink: q >= 1 ? (T % 2.6) < 1.7 : undefined }); }
      if (r) pillButton(ctx, b, r, 0, d, leaving(d) * (d.still ? 1 : up(p, 0.45, 0.5)), n.button, 'rgba(255,255,255,0.16)', '#fff', 13);
    },
    // Descansa la vista: lo de cerca se desenfoca y lo lejano se aclara
    avisoVista(ctx, b, t, d) {
      const p = pAt(d, t), T = tAt(d, t), cy = b.y + b.h / 2, x0 = b.x + b.w - 214, fk = d.still ? 1 : smooth((p - 0.9) / 1.1), blurOf = (k) => (k > 0.05 && 'filter' in ctx ? `blur(${(k * 2.6).toFixed(2)}px)` : 'none');
      ambient(ctx, b, b.x + b.w - 90, b.y + 10, 260, [64, 200, 190], 0.5 * smooth(p / 0.7)); ambient(ctx, b, b.x + b.w - 96, cy + 4, 120, [255, 226, 170], 0.3 * fk);
      ctx.save(); ctx.filter = blurOf(1 - fk); ctx.globalAlpha *= 0.55 + 0.45 * fk;
      const mt = (pts, c0, c1) => { ctx.beginPath(); ctx.moveTo(x0, b.y + b.h + 20); for (const [u, v] of pts) ctx.lineTo(x0 + u * 240, b.y + b.h + 2 - v * (b.h - 12)); ctx.lineTo(b.x + b.w + 26, b.y + b.h + 20); ctx.closePath(); const g = ctx.createLinearGradient(0, b.y + 10, 0, b.y + b.h); g.addColorStop(0, c0); g.addColorStop(1, c1); ctx.fillStyle = g; ctx.fill(); };
      ctx.fillStyle = '#FFF3CF'; ctx.beginPath(); ctx.arc(b.x + b.w - 118, b.y + 21, 5.5, 0, 7); ctx.fill();
      mt([[0.1, 0], [0.3, 0.34], [0.42, 0.28], [0.58, 0.72], [0.68, 0.5], [0.76, 0.62], [0.92, 0.3], [1.02, 0.34]], '#8FD8D2', '#1C5C66'); ctx.fillStyle = 'rgba(255,255,255,0.92)'; { const X = (u) => x0 + u * 240, Y = (v) => b.y + b.h + 2 - v * (b.h - 12); ctx.beginPath(); ctx.moveTo(X(0.58), Y(0.72)); ctx.lineTo(X(0.545), Y(0.625)); ctx.lineTo(X(0.565), Y(0.645)); ctx.lineTo(X(0.585), Y(0.605)); ctx.lineTo(X(0.61), Y(0.645)); ctx.closePath(); ctx.fill(); }
      ctx.restore(); ctx.save(); ctx.filter = blurOf(Math.max(0, 0.5 - fk) + fk * 0.12); mt([[0.02, 0], [0.24, 0.18], [0.45, 0.33], [0.62, 0.22], [0.82, 0.4], [1.02, 0.3]], '#2F8E8A', '#0D3A42'); ctx.restore();
      ctx.save(); ctx.filter = blurOf(fk * 0.9); hill(ctx, b, x0 + 88, 20, 0.6, '#0E4A4A', '#04191C', null); ctx.restore();
      const kx = b.x + b.w - 46, gy = hillY(b, kx, x0 + 88, 20, 0.6) + 1.5, h = 31; kitten(ctx, 'sentado', kx, gy - h / 2, h, 0, { look: -1, blink: !d.still && p > 0.55 && p < 0.95 ? true : undefined });
      vivoText(ctx, d, b.x + 28, cy, av(d, 'avisoVista').title, '', b.w - 28 - 150, p, { lines: av(d, 'avisoVista').lines, a2: 0.8 });
    },
    // Revisa tu postura: Michi está desparramado, se endereza y crece junto a su línea
    avisoPostura(ctx, b, t, d) {
      const p = pAt(d, t), T = tAt(d, t), cy = b.y + b.h / 2, kx = b.x + b.w - 50, k = d.still ? 1 : up(p, 1.0, 0.8), floor = b.y + b.h - 17;
      ambient(ctx, b, kx, cy, 210, [150, 104, 255], 0.5 * smooth(p / 0.7));
      const lx = kx + 25, top = floor - 44 * clamp(k, 0, 1.05); if (k > 0.02) { stroke(ctx, 1.8, 'rgba(214,196,255,0.9)'); ctx.beginPath(); ctx.moveTo(lx, floor); ctx.lineTo(lx, top); ctx.moveTo(lx - 3.4, top + 3.4); ctx.lineTo(lx, top); ctx.lineTo(lx + 3.4, top + 3.4); ctx.stroke(); }
      if (!d.still && p < 1.0) kitten(ctx, 'acostado', kx - 3, floor - 9.5, 20, 0, { look: -1, squash: 0.05 });
      else { const s = d.still ? 0 : -0.2 * Math.exp(-(p - 1) * 2.2) * Math.sin(Math.min((p - 1) * 6, Math.PI * 1.2)) ; kitten(ctx, 'sentado', kx - 3, floor - 19, 38, 0, { squash: s, blink: !d.still && p < 1.35 ? true : undefined }); if (!d.still) burst(ctx, kx - 3, cy - 2, 34, (p - 1.35) / 0.9, '#D6C4FF'); }
      vivoText(ctx, d, b.x + 28, cy, av(d, 'avisoPostura').title, '', b.w - 28 - 98, p, { lines: av(d, 'avisoPostura').lines, a2: 0.78 });
    },
    // Es la hora de tu tarea: el reloj llega a la hora y se vuelve la casilla por marcar. Urgente: en rojo y late
    avisoTarea(ctx, b, t, d) {
      const p = pAt(d, t), T = tAt(d, t), n = av(d, 'avisoTarea'), cy = b.y + b.h / 2, c = n.urgent ? [255, 69, 58] : [90, 150, 255], x = b.x + 38, R = 15.5, k = d.still ? 1 : up(p, 0.06, 0.6), turn = d.still ? 1 : easeInOut(seg(p, 0.2, 0.9)), box = d.still ? 1 : smooth((p - 1.1) / 0.35);
      ambient(ctx, b, x, cy, 210, c, (n.urgent ? 0.5 : 0.42) * smooth(p / 0.6) * (d.still || !n.urgent ? 1 : 0.72 + 0.28 * Math.cos(T * 5)));
      if (!d.still) for (let i = 0; i < (n.urgent ? 3 : 1); i++) { const q = seg(p, 1.1 + i * 0.75, 1.0); if (q > 0 && q < 1) { stroke(ctx, 1.8 * (1 - q), rgbs(c, 0.9 * (1 - q))); ctx.beginPath(); ctx.arc(x, cy, R + 15 * easeOut(q), 0, 7); ctx.stroke(); } }
      if (k > 0) { ctx.save(); ctx.translate(x, cy); ctx.scale(k, k); ctx.fillStyle = rgbs(c, 0.24); ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill(); stroke(ctx, 2.6, rgbs(c, 0.35)); ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.stroke(); ctx.strokeStyle = rgbs(c); ctx.beginPath(); ctx.arc(0, 0, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, turn)); ctx.stroke();
        if (box < 1) { ctx.globalAlpha *= 1 - box; stroke(ctx, 2.2, '#fff'); const a = -Math.PI / 2 + turn * Math.PI * 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 9.5, Math.sin(a) * 9.5); ctx.moveTo(0, 0); const a2 = -Math.PI * 0.75 + turn * Math.PI / 6; ctx.lineTo(Math.cos(a2) * 6, Math.sin(a2) * 6); ctx.stroke(); }
        if (n.urgent && box > 0) { ctx.globalAlpha = clamp(box, 0, 1); ctx.fillStyle = '#fff'; rrect(ctx, -1.4, -8, 2.8, 10, 1.4); ctx.fill(); ctx.beginPath(); ctx.arc(0, 6, 1.8, 0, 7); ctx.fill(); }
        ctx.restore(); }
      vivoText(ctx, d, b.x + 68, cy, n.title, n.sub, b.w - 68 - 72, p, { a2: 0.8 });
      const kx = b.x + b.w - 42, q = seg(p, 1.05, 0.6); if (!d.still && q > 0 && q < 1) michiHop(ctx, 'sentado', kx, cy + 3, 30, q); else kitten(ctx, 'sentado', kx, cy + 3, 30, 0, { look: p > 1.8 ? -1 : 0, squash: n.urgent && !d.still && p > 1.7 ? 0.03 * Math.sin(T * 10) : 0 });
    },
    // La agenda: una línea del tiempo; Michi camina de «ahora» hacia lo que viene
    avisoAgenda(ctx, b, t, d) {
      const p = pAt(d, t), T = tAt(d, t), n = av(d, 'avisoAgenda'), cy = b.y + b.h / 2, c = n.c || [255, 159, 10], x0 = b.x + b.w - 158, x1 = b.x + b.w - 56, ly = b.y + b.h - 21, k = d.still ? 1 : easeOut(seg(p, 0.15, 0.7)), arrive = d.still ? 1 : easeInOut(seg(p, 0.55, 1.6)), hit = d.still ? 1 : up(p, 2.1, 0.5);
      ambient(ctx, b, x1 + 16, cy, 210, c, (0.34 + 0.16 * clamp(hit, 0, 1)) * smooth(p / 0.6));
      stroke(ctx, 2, 'rgba(255,255,255,0.2)'); ctx.beginPath(); ctx.moveTo(x0, ly); ctx.lineTo(lerp(x0, x1, k), ly); ctx.stroke();
      for (let i = 0; i <= 10; i++) { const x = lerp(x0, x1 - 4, i / 10), on = clamp(k * 12 - i, 0, 1), done = x <= lerp(x0, x1 - 30, arrive) + 1; ctx.fillStyle = done ? rgbs(c, on) : `rgba(255,255,255,${0.34 * on})`; rrect(ctx, x - 0.8, ly + 4, 1.6, i % 5 ? 3 : 5.5, 0.8); ctx.fill(); }
      const kx = lerp(x0 + 4, x1 - 24, arrive); stroke(ctx, 2.6, rgbs(c)); if (arrive > 0.02) { ctx.beginPath(); ctx.moveTo(x0, ly); ctx.lineTo(kx, ly); ctx.stroke(); }
      const be = d.still ? 1 : up(p, 0.4, 0.6); if (be > 0) { ctx.save(); ctx.translate(x1 + 16, ly - 14); ctx.scale(be * (1 + 0.07 * Math.sin(clamp(hit, 0, 1) * Math.PI)), be * (1 + 0.07 * Math.sin(clamp(hit, 0, 1) * Math.PI))); ctx.fillStyle = rgbs(c); rrect(ctx, -19, -15, 38, 31, 9); ctx.fill(); ctx.fillStyle = 'rgba(0,0,0,0.22)'; rrect(ctx, -19, -15, 38, 9, 9); ctx.fill(); ctx.fillRect(-19, -10, 38, 3); text(ctx, n.time, 0, 6.2, 13, 700, '#1B0F00', 'center'); ctx.restore(); }
      if (!d.still && arrive > 0 && arrive < 1) kitten(ctx, 'caminando_' + (1 + Math.floor(T * 9) % 4), kx, ly - 14 - Math.abs(Math.sin(T * 14)) * 0.8, 27, 0); else kitten(ctx, 'sentado', kx, ly - 15, 29, 0, { look: 1, flip: false });
      vivoText(ctx, d, b.x + 28, cy, n.title, n.sub, b.w - 28 - 176, p, { a2: 0.8 });
    },
    // Los demás (listo, dato, ojo, error): el mismo idioma en pequeño. El símbolo se dibuja, su luz llega y Michi reacciona
    avisoSimple(ctx, b, t, d) {
      const p = pAt(d, t), T = tAt(d, t), n = av(d, 'avisoSimple'), cy = b.y + b.h / 2, M = { ok: [48, 209, 88], info: [90, 150, 255], ojo: [255, 159, 10], error: [255, 69, 58] }, c = M[n.tone] || M.info, x = b.x + 36, k = d.still ? 1 : up(p, 0.06, 0.55), dr = d.still ? 1 : easeOut(seg(p, 0.25, 0.45)), shake = n.tone === 'error' && !d.still ? Math.exp(-Math.max(0, p - 0.35) * 5) * Math.sin((p - 0.35) * 42) * 2.4 * (p > 0.35 ? 1 : 0) : 0;
      ambient(ctx, b, x, cy, 190, c, 0.44 * smooth(p / 0.6));
      if (k > 0) { ctx.save(); ctx.translate(x + shake, cy); ctx.scale(k, k); ctx.fillStyle = rgbs(c, 0.26); ctx.beginPath(); ctx.arc(0, 0, 16, 0, 7); ctx.fill(); ctx.scale(0.88, 0.88);
        if (n.draw) { ctx.save(); ctx.globalAlpha *= dr; n.draw(ctx, 22, '#fff', 2.1); ctx.restore(); } // el icono de siempre (GitHub, nivel, Focus…)
        else if (n.tone === 'ok') { stroke(ctx, 3, '#fff'); const A = [-6.4, 0.6], B = [-2, 5], D = [7, -5], l1 = 6.2, l2 = 13.4, L = (l1 + l2) * dr; ctx.beginPath(); ctx.moveTo(...A); if (L <= l1) ctx.lineTo(lerp(A[0], B[0], L / l1), lerp(A[1], B[1], L / l1)); else { ctx.lineTo(...B); ctx.lineTo(lerp(B[0], D[0], (L - l1) / l2), lerp(B[1], D[1], (L - l1) / l2)); } if (dr > 0) ctx.stroke(); }
        else { ctx.fillStyle = '#fff'; const up1 = n.tone === 'info'; ctx.save(); if (up1) ctx.scale(1, -1); rrect(ctx, -1.7, -8.6, 3.4, 11 * dr, 1.7); ctx.fill(); ctx.beginPath(); ctx.arc(0, 7, 2.1 * clamp(dr * 2 - 1, 0, 1), 0, 7); ctx.fill(); ctx.restore(); }
        ctx.restore(); }
      const side = simpleSide(n), kx = b.x + b.w - 38 - side;
      vivoText(ctx, d, b.x + 64, cy, n.title, '', b.w - 64 - 66 - side, p, { a2: 0.76, s1: 15, lines: n.lines || [n.sub] });
      ACT_BTN.avisoSimple(b.w, b.h, d).forEach((r, i) => pillButton(ctx, b, r, i, d, leaving(d) * (d.still ? 1 : up(p, 0.45 + i * 0.08, 0.5)), r.label, 'rgba(255,255,255,0.16)', '#fff', 13));
      const q = seg(p, 0.45, 0.7);
      if (n.tone === 'ok') { if (!d.still && q > 0 && q < 1) michiHop(ctx, 'sentado', kx, cy + 3, 28, q); else kitten(ctx, 'sentado', kx, cy + 3, 28, 0); if (!d.still) burst(ctx, kx, cy, 28, (p - 0.65) / 0.9, '#5BE08A'); }
      else if (n.tone === 'error') kitten(ctx, d.still || p > 0.6 ? 'acostado' : 'sentado', kx, d.still || p > 0.6 ? cy + 6 : cy + 3, d.still || p > 0.6 ? 18 : 28, 0, { look: -1, squash: !d.still && p > 0.6 && p < 0.9 ? 0.14 * Math.sin((p - 0.6) / 0.3 * Math.PI) : 0 });
      else kitten(ctx, 'sentado', kx, cy + 3, 28, 0, { look: d.still || p > 0.6 ? -1 : 0 });
    },
  });
  // el tiempo de hoy en pequeño: el sol que gira, la luna, o la nube con su lluvia, nieve o rayo
  function dayIcon(ctx, icon, x, y, T) {
    const sun = (cx, cy, r) => { glowDot(ctx, cx, cy, r * 3.1, [255, 196, 90], 0.6); ctx.fillStyle = '#FFD25E'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); stroke(ctx, r * 0.3, '#FFD25E');
      for (let j = 0; j < 8; j++) { const q = j * Math.PI / 4 + T * 0.4; ctx.beginPath(); ctx.moveTo(cx + Math.cos(q) * r * 1.44, cy + Math.sin(q) * r * 1.44); ctx.lineTo(cx + Math.cos(q) * r * 1.78, cy + Math.sin(q) * r * 1.78); ctx.stroke(); } };
    if (icon === 'sun') { sun(x, y, 5.4); return; }
    if (icon === 'moon') { glowDot(ctx, x, y, 17, [168, 150, 255], 0.5); moonGlyph(ctx, x, y, 7.6, -0.35); return; }
    if (icon === 'cloud-sun') sun(x + 4, y - 4, 4);
    const wet = icon === 'rain' || icon === 'snow' || icon === 'thunder'; cloud(ctx, x - 0.5, y + (wet ? -1.5 : 1.5), 0.62, 1);
    if (icon === 'thunder') { ctx.fillStyle = '#FFD25E'; ctx.beginPath(); ctx.moveTo(x + 1.5, y + 2); ctx.lineTo(x - 3, y + 7.4); ctx.lineTo(x - 0.2, y + 7.4); ctx.lineTo(x - 1.6, y + 11); ctx.lineTo(x + 3.4, y + 5.8); ctx.lineTo(x + 0.6, y + 5.8); ctx.closePath(); ctx.fill(); }
    else if (wet) for (let j = 0; j < 3; j++) { const q = (T * (icon === 'snow' ? 0.5 : 1.3) + j * 0.37) % 1, dx = x - 5 + j * 4.6, dy = y + 4 + q * 5.5, a = Math.sin(q * Math.PI);
      if (icon === 'snow') { ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.beginPath(); ctx.arc(dx + Math.sin(q * 6 + j) * 0.8, dy, 1, 0, 7); ctx.fill(); } else { stroke(ctx, 1.3, `rgba(120,190,255,${a})`); ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(dx - 0.9, dy + 2.6); ctx.stroke(); } }
  }
  function colsAt(ctx, cols) { let x = 28; return cols.map((c) => { const w = clamp(Math.max((c.icon ? 24 : 0) + tw(ctx, c.big, 18, 600), tw(ctx, c.small, 12.5, 500)) + 1, 40, 128), r = { x, w }; x += w + 30; return r; }); }
  // ancho de un aviso con su texto en uno o dos renglones
  const linesW = (ctx, title, lines, s1) => Math.max(tw(ctx, title || '', s1 || 15.5, 600), ...lines.map((l) => tw(ctx, l, 12.5, 500)), 0);
  const tallIf = (state, two, h1, h2) => { const S = SHAPES[state]; S.h = two ? h2 : h1; S.r = S.h / 2; };
  Object.assign(FIT, {
    saludo: (ctx, d) => clamp(28 + vivoW(ctx, d.greetTitle || `${GREET[d.period || 'manana']}, ${d.userName || 'Eidan'}`, greetSub(d), 18.5, 13) + ({ noche: 126, tarde: 160 }[d.period] || 136), 330, 456),
    avisoTarde(ctx, d) { const n = av(d, 'avisoTarde'); return clamp(28 + vivoW(ctx, n.title, n.sub, 18.5, 13) + 138, 330, 452); },
    avisoDia(ctx, d) { const L = colsAt(ctx, av(d, 'avisoDia').cols), e = L[L.length - 1]; return e.x + e.w + 84; },
    avisoAgua(ctx, d) { const n = av(d, 'avisoAgua'); return clamp(28 + vivoW(ctx, n.title, n.done ? n.sub : `Llevas 8888 de ${n.target} ml`) + (n.button ? 168 : 80), 300, 440); },
    bateria(ctx, d) { const n = av(d, 'bateria'); return clamp((n.charging ? 56 : 26) + vivoW(ctx, n.title, n.charging ? '88 % · Conectado' : n.sub) + (n.button ? 204 : 82), 260, 452); },
    avisoVista(ctx, d) { const n = av(d, 'avisoVista'); n.lines = n.lines || twoLines(ctx, n.sub, 214, 12.5); tallIf('avisoVista', n.lines.length > 1, 76, 84); return clamp(28 + linesW(ctx, n.title, n.lines) + 152, 330, 440); },
    avisoPostura(ctx, d) { const n = av(d, 'avisoPostura'); n.lines = n.lines || twoLines(ctx, n.sub, 236, 12.5); return clamp(28 + linesW(ctx, n.title, n.lines) + 100, 300, 440); },
    avisoTarea(ctx, d) { const n = av(d, 'avisoTarea'); return clamp(68 + vivoW(ctx, n.title, n.sub) + 74, 280, 440); },
    avisoAgenda(ctx, d) { const n = av(d, 'avisoAgenda'); return clamp(28 + vivoW(ctx, n.title, n.sub) + 180, 340, 452); },
    // un renglón si cabe; si no, dos: un error se tiene que poder leer
    avisoSimple(ctx, d) {
      const n = av(d, 'avisoSimple'), side = simpleSide(n); n.lines = n.lines || twoLines(ctx, n.sub, 440 - 64 - 70 - side, 12.5);
      tallIf('avisoSimple', n.lines.length > 1, 68, 80); return clamp(64 + linesW(ctx, n.title, n.lines, 15) + 70 + side, 240, 440);
    },
  });
  // Lo que se sale de la isla: el bornecito de la pila
  const FUERA = { bateria(ctx, x, y, W, H, t, d) { const k = d.still ? 1 : up(pAt(d, t), 0.28, 0.6); if (k <= 0) return; ctx.fillStyle = C.island; rrect(ctx, x + W - 7, y + H / 2 - 13, 7 + 7.5 * k, 26, 6); ctx.fill(); } };

  // ---------- Hey Michi: lo que hizo ----------
  // Lo que pediste, en grande; debajo, los datos en palabras; al final, lo que oyó. El alto sale de lo que hay que leer.
  const HEY = { task: [94, 156, 255], timer: [255, 159, 10], music: [255, 92, 138], file: [54, 209, 230], time: [168, 140, 255], answer: [168, 140, 255], ok: [48, 209, 88], warn: [255, 159, 10] };
  const HEY_DEMO = { kind: 'task', title: 'Estudiar', sub: ['Tarea para hoy a las 5:00 p. m.'], icon: 'dia', day: 27, heard: 'recuérdame estudiar a las 5' };
  const HEY_MIN = 300, HEY_MAX = 420, HEY_TOP = 77;
  function heyLay(ctx, d, w) {
    const n = d.hey || HEY_DEMO; if (n.lay && n.lay.w === w) return n.lay.L; // se mide una vez por respuesta
    const room = w - 48, data = [].concat(n.sub || []); ctx.font = `600 17px ${FONT}`;
    const long = !data.length && wrap(ctx, n.title || '', room).length > 2, s = long ? 14.5 : 17, wt = long ? 500 : 600, lh = long ? 20 : 22, max = long ? 9 : 2; // una respuesta de la IA llega a 400 letras
    ctx.font = `${wt} ${s}px ${FONT}`; let title = wrap(ctx, n.title || '', room);
    if (title.length > max) title = [...title.slice(0, max - 1), fit(ctx, title.slice(max - 1).join(' '), room, s, wt)];
    title = title.map((l) => fit(ctx, l, room, s, wt));
    ctx.font = `500 13px ${FONT}`; const ic = n.icon ? 21 : 0; const subs = data.flatMap((l, i) => (i || tw(ctx, l, 13, 500) <= room - ic ? [l] : wrap(ctx, l, room - ic))).slice(0, 3).map((l, i) => fit(ctx, l, room - (i ? 0 : ic), 13, 500));
    let y = HEY_TOP; const T = title.map((l, i) => ({ l, y: y + i * lh })); y += (title.length - 1) * lh;
    const S = subs.map((l, i) => ({ l, y: y + 23 + i * 18 })); if (S.length) y = S[S.length - 1].y;
    const heard = n.heard ? { l: fit(ctx, `«${n.heard}»`, room, 12.5, 500), y: y + (S.length ? 22 : 23) } : null; if (heard) y = heard.y;
    const L = { T, S, heard, s, wt, ic, long, h: Math.round(y + 23) }; if (n !== HEY_DEMO) n.lay = { w, L }; return L;
  }
  FIT.heyRespuesta = (ctx, d) => {
    if (d.hey && d.hey.wide) { SHAPES.heyRespuesta.h = heyLay(ctx, d, d.hey.wide).h; return d.hey.wide; }
    const n = d.hey || HEY_DEMO, subs = [].concat(n.sub || []), t1 = tw(ctx, n.title || '', 17, 600), fits = t1 <= HEY_MAX - 48;
    const w = clamp(48 + Math.max(fits ? t1 : HEY_MAX, ...subs.map((l, i) => tw(ctx, l, 13, 500) + (i || !n.icon ? 0 : 21)), n.heard ? tw(ctx, `«${n.heard}»`, 12.5, 500) : 0) + 2, HEY_MIN, HEY_MAX);
    SHAPES.heyRespuesta.h = heyLay(ctx, d, Math.ceil(w)).h; if (d.hey) d.hey.wide = Math.ceil(w); return w;
  };
  // los iconos de los datos: la hoja del calendario con su día, el reloj, la campana y la carpeta
  function heyIcon(ctx, n, x, y, c, k, T) {
    if (k <= 0) return; ctx.save(); ctx.translate(x, y); ctx.scale(k, k); const st = (w) => stroke(ctx, w || 1.5, rgbs(c));
    if (n.icon === 'dia') { ctx.fillStyle = rgbs(c); rrect(ctx, -7, -7, 14, 14, 3.6); ctx.fill(); ctx.fillStyle = '#000'; rrect(ctx, -5.4, -3.2, 10.8, 8.6, 2); ctx.fill(); text(ctx, String(n.day || ''), 0, 1.5, 7.6, 700, '#fff', 'center'); }
    else if (n.icon === 'reloj') { st(1.6); ctx.beginPath(); ctx.arc(0, 0, 6.2, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, -3.4); ctx.lineTo(0, 0); ctx.lineTo(2.6, 1.5); ctx.stroke(); }
    else if (n.icon === 'campana') { ctx.rotate(Math.sin(T * 16) * 0.22 * Math.exp(-T * 1.6)); ctx.fillStyle = rgbs(c); ctx.beginPath(); ctx.moveTo(-5.8, 3.6); ctx.quadraticCurveTo(-4.2, 2, -4.2, -1.4); ctx.arc(0, -1.6, 4.2, Math.PI, 0); ctx.quadraticCurveTo(4.2, 2, 5.8, 3.6); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.arc(0, 5.4, 1.7, 0, 7); ctx.fill(); }
    else if (n.icon === 'carpeta') { ctx.fillStyle = rgbs(c); rrect(ctx, -7, -5.8, 7, 4, 1.6); ctx.fill(); rrect(ctx, -7, -4, 14, 9.6, 2.2); ctx.fill(); }
    ctx.restore();
  }
  function heyResult(ctx, b, t, d) {
    const n = d.hey || HEY_DEMO, still = d.still, p = pAt(d, t), out = leaving(d), warn = n.tone === 'warn', c = warn ? HEY.warn : HEY[n.kind] || HEY.ok, cx = b.x + b.w / 2, my = b.y + 38, L = heyLay(ctx, d, b.w);
    // la luz: sale de Michi con el color de lo que hizo
    ambient(ctx, b, cx, my, 150, c, (warn ? 0.36 : 0.42) * smooth(p / 0.5) * (still ? 1 : 0.94 + 0.06 * Math.sin(t * 1.7)));
    if (!still) for (let i = 0; i < 2; i++) { const q = seg(p, 0.06 + i * 0.16, 0.8); if (q > 0 && q < 1) { stroke(ctx, 1.8 * (1 - q), rgbs(c, 0.8 * (1 - q))); ctx.beginPath(); ctx.arc(cx, my, 22 + 13 * easeOut(q), 0, 7); ctx.stroke(); } }
    // temporizador: el anillo se llena alrededor de Michi y empieza a gastarse; música: las barras suenan a sus lados
    if (n.kind === 'timer') { const k = still ? 1 : easeInOut(seg(p, 0.2, 0.8)), f = Math.max(0.02, k * (n.paused ? 0.7 : 1 - 0.05 * clamp((p - 1.2) / 4, 0, 1))); stroke(ctx, 2.6, rgbs(c, 0.22 * k)); ctx.beginPath(); ctx.arc(cx, my, 25.5, 0, 7); ctx.stroke(); stroke(ctx, 2.6, rgbs(c)); ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, my, 25.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f); ctx.stroke(); }
    if (n.kind === 'music') for (let s = -1; s <= 1; s += 2) for (let i = 0; i < 5; i++) { const k = still ? 1 : up(p, 0.2 + i * 0.05, 0.5), beat = n.paused ? 0 : still ? 0.5 : (0.5 + 0.5 * Math.sin(t * (6.2 + i * 1.3) + i * 1.9)), hh = Math.max(3, (4 + beat * (16 - i * 2.4)) * k); ctx.fillStyle = rgbs(c, (0.95 - i * 0.16) * clamp(k, 0, 1)); rrect(ctx, cx + s * (30 + i * 6.5) - 1.5, my + 2 - hh / 2, 3, hh, 1.5); ctx.fill(); }
    // Michi: salta si pudo; si no, ladea la cabeza
    if (!warn && !still && p < 0.62) michiHop(ctx, 'sentado', cx, my + 2, 36, p / 0.62);
    else kitten(ctx, 'sentado', cx, my + 2, 36, 0, warn ? { look: 1, tilt: 0.16 + (still ? 0 : Math.sin(t * 1.6) * 0.03) } : { tilt: still ? 0 : Math.sin(t * 1.4) * 0.03 });
    ctx.save(); ctx.globalAlpha *= out; heyBadge(ctx, cx + 15, my + 13, 8.5, warn ? HEY.warn : HEY.ok, warn, p - 0.22); ctx.restore();
    heyClose(ctx, b.x + b.w - 26, b.y + 24, out, 12);
    // las letras: lo importante primero, y lo que dijiste baja a su sitio, más pequeño
    const line = (l, y, size, weight, col, k, k0, dx) => { if (k <= 0) return; ctx.save(); ctx.globalAlpha *= smooth(k) * out; if (k < 0.98 && 'filter' in ctx) ctx.filter = `blur(${((1 - smooth(k)) * 4).toFixed(2)}px)`; const q = lerp(k0 || 1, 1, easeOut(k)); ctx.translate(cx + (dx || 0), y); ctx.scale(q, q); text(ctx, l, 0, 0, size, weight, col, 'center'); ctx.restore(); };
    L.T.forEach((o, i) => line(o.l, b.y + o.y + (still ? 0 : (1 - easeOut(seg(p, 0.2 + i * 0.05, 0.42))) * 6), L.s, L.wt, L.long ? 'rgba(255,255,255,0.94)' : C.text, still ? 1 : seg(p, 0.2 + i * 0.05, 0.42), 0.94));
    L.S.forEach((o, i) => { const k = still ? 1 : seg(p, 0.32 + i * 0.07, 0.42), w = tw(ctx, o.l, 13, 500), x = i ? 0 : L.ic / 2; line(o.l, b.y + o.y + (1 - easeOut(k)) * 6, 13, 500, 'rgba(255,255,255,0.84)', k, 1, x); if (!i && L.ic && out > 0.5) heyIcon(ctx, n, cx - (w + L.ic) / 2 + 7, b.y + o.y - 0.5, c, still ? 1 : up(p, 0.4, 0.55), Math.max(0, p - 0.5)); });
    if (L.heard) { const k = still ? 1 : easeInOut(seg(p, 0.02, 0.5)), y = lerp(76, L.heard.y, k), a = still ? 1 : smooth(p / 0.25), z = lerp(1.14, 1, k); ctx.save(); ctx.globalAlpha *= a * out; ctx.translate(cx, b.y + y); ctx.scale(z, z); text(ctx, L.heard.l, 0, 0, 12.5, 500, C.text2, 'center'); ctx.restore(); }
  }
  // ---------- Juego detectado: ¿Modo Bestia? ----------
  // Una sola escena que cambia de fase sin cerrarse: te pregunta, espera el permiso de Windows y te dice si quedó activo.
  const JG = { idle: [150, 104, 255], beast: [255, 106, 52], warn: [255, 159, 10] }, JG_BTN = 134, JG_MIN = 400, JG_MAX = 530;
  const JG_DEMO = { name: 'Roblox', phase: 'offer', at: 0, left: 1 };
  const JG_SAY = {
    offer: (n) => [`¿Modo Bestia para ${n.name}?`, 'Más prioridad, menos cosas de fondo'],
    permiso: () => ['Falta el permiso de Windows', 'Elige «Sí» en la ventana que se abrió'],
    starting: () => ['Preparando Bestia…', 'Un momento'],
    active: () => ['Modo Bestia activo', 'Al terminar, tus ajustes vuelven'],
    error: (n) => ['Bestia no se activó', n.why || 'No se dio el permiso de Windows'],
  };
  const jgOf = (d) => (AS_PREV && d.avPrev && d.avPrev.avisoJuego) || (d.av && d.av.avisoJuego) || JG_DEMO;
  // el círculo de Michi es concéntrico con la punta de la isla: su centro es el de la curva y deja el mismo aire arriba, abajo y a la izquierda
  const jgR = (h) => h * 0.37, jgText = (h) => h / 2 + jgR(h) + 17;
  // el nombre va en la pregunta; si no cabe, baja a su propio renglón y solo él se recorta
  function jgLay(ctx, n) {
    if (n.lay && n.lay.k === n.phase) return n.lay;
    const [t1, sub] = JG_SAY[n.phase](n), offer = n.phase === 'offer', side = offer ? JG_BTN + 36 : 32, wide = (h) => JG_MAX - jgText(h) - side, H1 = offer ? 92 : 80, one = tw(ctx, t1, 16.5, 600) <= wide(H1), h = one ? H1 : 104, max = wide(h);
    let T = [t1]; if (!one) { ctx.font = `600 16.5px ${FONT}`; const ws = offer ? wrap(ctx, t1, max) : [t1]; T = ws.length > 1 ? [fit(ctx, ws[0], max, 16.5, 600), ws.length === 2 && tw(ctx, ws[1], 16.5, 600) <= max ? ws[1] : `${fit(ctx, ws.slice(1).join(' ').replace(/\?$/, '') + '\u2009', max - 10, 16.5, 600)}?`] : [fit(ctx, t1, max, 16.5, 600)]; }
    const s = fit(ctx, sub, max, 13, 500), w = Math.ceil(clamp(jgText(h) + Math.max(...T.map((l) => tw(ctx, l, 16.5, 600)), tw(ctx, s, 13, 500)) + side + 2, offer ? JG_MIN : 270, JG_MAX));
    const L = { k: n.phase, T, sub: s, w, h }; if (n !== JG_DEMO) n.lay = L; return L;
  }
  FIT.avisoJuego = (ctx, d) => { const L = jgLay(ctx, jgOf(d)); SHAPES.avisoJuego.h = L.h; SHAPES.avisoJuego.r = L.h / 2; return L.w; };
  ACT_BTN.avisoJuego = (w, h, d) => { const y = Math.round((h - 68) / 2); return jgOf(d).phase !== 'offer' ? [] : [{ id: 'game:yes', x: w - 19 - JG_BTN, y, w: JG_BTN, h: 34 }, { id: 'game:no', x: w - 19 - JG_BTN, y: y + 40, w: JG_BTN, h: 28 }]; };
  // el mando, en los mismos cuadritos que Michi, con sus patitas encima
  const PAD = ['..DDDDDDDDDDD..', '.DAWAAAAAAYAAD.', 'DAWWWADDDRAGAAD', 'DAAWAAAAAABAAAD', 'DAAADDDDDDDAAAD', '.DDD.......DDD.'];
  function gamePad(ctx, g, dy, tap, c, lit) {
    const px = g.px, [x0, y0] = g.at(7.5, 13.2), P = { D: '#2A2140', A: rgbs(c.map((v) => Math.round(lerp(v, 255, 0.2)))), W: '#fff', R: '#FF6B8B', Y: '#FFD257', G: '#63E08B', B: '#6BC1FF' };
    ctx.save(); ctx.translate(0, dy);
    if (lit > 0) glowDot(ctx, x0 + 7.5 * px, y0 + 2.6 * px, 13 * px, c, 0.5 * lit);
    PAD.forEach((r, y) => [...r].forEach((q, x) => { if (q === '.') return; ctx.fillStyle = P[q]; ctx.fillRect(x0 + x * px - 0.2, y0 + y * px - 0.2, px + 0.4, px + 0.4); }));
    for (let s = 0; s < 2; s++) { // las patitas
      const x = x0 + (s ? 12.6 : -0.6) * px, y = y0 + (2.2 + 0.45 * Math.max(0, s ? tap : -tap)) * px;
      ctx.fillStyle = '#3a2c28'; ctx.fillRect(x + 0.4 * px, y, 2.2 * px, 3.2 * px); ctx.fillRect(x, y + 0.5 * px, 3 * px, 2.2 * px); ctx.fillStyle = '#f6f2ec'; ctx.fillRect(x + 0.6 * px, y + 0.5 * px, 1.8 * px, 2.2 * px);
    }
    ctx.restore();
  }
  // Michi de frente para jugar: el mismo dibujo, con la cola guardada detrás. Así pesa igual a los dos lados
  const TAIL = [[11, 21, '.OO'], [12, 21, 'OBSO'], [13, 21, 'OBSBO'], [14, 21, 'OBBSO'], [15, 21, 'OBBO'], [16, 19, 'BBBBBO'], [17, 18, 'BBBBBO']].map(([y, x, r]) => [y, x, r.replace('.', '')]);
  function playPose() {
    const P = kit().poses; if (P.jugando) return;
    P.jugando = P.sentado.map((r, y) => (y === 16 ? '..........OBBBBBBBBO..........' : y === 17 ? '...........OLLBBLLO...........' : y === 18 ? '............OOOOOO............' : y === 13 || y === 14 ? '.........OBSBLLLLBSBO.........' : y > 10 && y < 16 ? (r.slice(0, 21) + '.........').slice(0, 30) : r));
  }
  // la figura completa, siempre sobre el eje del círculo: (x, y) es su centro de verdad
  function jgMichi(ctx, x, y, h, o) {
    playPose(); const px = h / 19, sx = x + 2 * px, g = seatGrid(sx, y, h), K = kit().palette; // «sentado» tiene la cola a un lado: su caja va dos cuadritos corrida
    if (o.tail < 1 && o.tail >= 0) { const m = easeInOut(o.tail) * 7 * px; for (const [ty, tx, r] of TAIL) [...r].forEach((q, i) => { const [X, Y] = g.at(tx + i, ty); ctx.fillStyle = K[q]; ctx.fillRect(X - m - 0.2, Y - 0.2, px + 0.4, px + 0.4); }); }
    kitten(ctx, 'jugando', x, y, h, 0, { look: o.look || 0, squash: o.squash || 0, breathe: o.breathe, blink: o.blink });
    if (o.wear > 0) { ctx.save(); ctx.globalAlpha *= o.wear; ctx.translate(0, -(1 - easeOut(o.wear)) * 7); headphones(ctx, sx, y, h, rgbs(o.c)); ctx.restore(); }
    beastFace(ctx, g, o.beast);
    if (o.pad > 0) { ctx.save(); ctx.globalAlpha *= o.padA; gamePad(ctx, g, (1 - o.pad) * -22, o.tap, o.c, o.lit); ctx.restore(); }
  }
  function beastFire(ctx, g, k, t, still) {
    if (k <= 0.01) return; const px = g.px, tt = still ? 3 : t, n2 = (c, sp, f) => 0.5 + 0.5 * Math.sin(c * f + tt * sp) * Math.cos(c * 1.7 - tt * sp * 0.63);
    // lenguas de fuego: la silueta de Michi un poco más grande, con la punta que baila (tres capas, de fuera a dentro)
    [['#D8362B', 3.4, 5.4, 0], ['#FF7A3C', 2.1, 3.7, 1], ['#FFC94D', 0.9, 2.0, 2.4]].forEach(([col, grow, tall, ph]) => {
      ctx.fillStyle = col;
      for (let c = 4; c <= 26; c += 0.5) {
        const u = (c - 15.25) / (7.4 + grow), dome = 1 - u * u; if (dome <= 0) continue;
        const top = 13 - (11.4 + grow * 0.55) * Math.sqrt(dome) - tall * k * Math.pow(n2(c + ph, 11, 1.55), 1.6) * (0.45 + 0.55 * dome), y = Math.round(top * 2) / 2, y1 = 13 + 5 * Math.sqrt(dome); const [X, Y] = g.at(c, lerp(y1, y, k)); ctx.fillRect(X - 0.2, Y, px * 0.5 + 0.4, (y1 - y) * k * px);
      }
    });
    for (let i = 0; i < 12; i++) { const q = still ? 0.3 + rnd(i, 7) * 0.4 : ((t * (0.55 + rnd(i, 3) * 0.6) + rnd(i, 1)) % 1), c = 15 + (rnd(i, 5) - 0.5) * 20.5 + Math.sin(q * 6 + i) * 0.7, [X, Y] = g.at(Math.round(c * 2) / 2, Math.round(lerp(9, -5.5, q) * 2) / 2), s = (1 - q * 0.5) * px; ctx.save(); ctx.globalAlpha *= k * Math.sin(q * Math.PI); ctx.fillStyle = q < 0.5 ? '#FFD36B' : '#FF7A3C'; ctx.fillRect(X, Y, s, s); ctx.restore(); }
  }
  // la mirada: ojos encendidos y cejas en cuadritos, sin manchar la cara
  function beastFace(ctx, g, k) {
    if (k <= 0.01) return; const px = g.px, box = (c, f, w, h, col) => { const [x, y] = g.at(c, f); ctx.fillStyle = col; ctx.fillRect(x - 0.15, y - 0.15, w * px + 0.3, h * px + 0.3); };
    ctx.save(); ctx.globalAlpha *= k; for (const c of [12, 17]) { const [x, y] = g.at(c + 1, 8); glowDot(ctx, x, y, 2.5 * px, [255, 120, 40], 0.7); box(c, 7, 2, 2, '#F0441F'); box(c + 0.5, 7, 1, 2, '#FFC23D'); }
    [[11, 5.4], [12, 6], [13, 6.6], [19, 5.4], [18, 6], [17, 6.6]].forEach(([c, f]) => box(c, f, 1, 0.9, '#3a2c28')); ctx.restore();
  }
  CONTENT.avisoJuego = (ctx, b0, t, d) => {
    // de una fase a otra la isla cambia de tamaño: todo va pegado a su borde de verdad en este cuadro
    const n = jgOf(d), still = d.still, L = jgLay(ctx, n), e = d.edge && !still && !AS_PREV && pAt(d, t) > 0.6 ? d.edge : b0, b = { x: e.x, y: e.y, w: e.w, h: e.h, r: e.r }, p = pAt(d, t), T = tAt(d, t), out = leaving(d), q = still ? 9 : t - (n.at == null ? -9 : n.at), ph = n.phase, was = n.from, first = ph === 'offer', wait = ph === 'permiso' || ph === 'starting', on = ph === 'active' ? (still ? 1 : easeOut(seg(q, 0.02, 0.4))) : 0;
    const cy = b.y + b.h / 2, kx = b.x + b.h / 2, R = jgR(b.h), h = R * 1.42; // Michi, el círculo y la punta de la isla comparten el centro
    // la luz: violeta mientras pregunta; al decir que sí se va calentando hasta el fuego
    const heat = ph === 'active' ? (still ? 1 : easeOut(seg(q, 0, 0.35))) : wait ? 0.45 * (still ? 1 : smooth(seg(q, was === 'permiso' ? -1 : 0.3, 0.5))) : 0;
    const c = ph === 'error' ? JG.warn : JG.idle.map((v, i) => Math.round(lerp(v, JG.beast[i], heat))), flash = ph === 'active' && !still ? Math.exp(-q * 4) : 0, came = still ? 1 : up(p, 0.34, 0.55), inn = came * out;
    ambient(ctx, b, kx, cy, 215 + 60 * flash, c, (0.4 + 0.06 * heat + 0.34 * flash) * smooth(p / 0.6));
    if (ph === 'active' && !still) for (let i = 0; i < 2; i++) { const w = seg(q, i * 0.14, 0.8); if (w > 0 && w < 1) { stroke(ctx, 2.4 * (1 - w), rgbs([255, 170, 90], 0.8 * (1 - w))); ctx.beginPath(); ctx.arc(kx, cy, R + 130 * easeOut(w), 0, 7); ctx.stroke(); } }
    // el círculo: su fondo, y un aro que lo cuenta todo (lo que falta para irse, la espera y el sí)
    const RR = R * clamp(came, 0, 1.06) * (1 + (ph === 'active' && !still ? 0.05 * Math.sin(seg(q, 0, 0.45) * Math.PI) : 0));
    if (RR > 1) {
      ctx.save(); ctx.globalAlpha *= clamp(came * 1.5, 0, 1) * out; const gr = ctx.createRadialGradient(kx, cy, 0, kx, cy, RR); gr.addColorStop(0, rgbs(c.map((v) => Math.round(v * lerp(0.78, 0.46, heat))))); gr.addColorStop(1, rgbs(c.map((v) => Math.round(v * lerp(0.3, 0.17, heat))))); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(kx, cy, RR, 0, 7); ctx.fill();
      stroke(ctx, 2.4, 'rgba(255,255,255,0.14)'); ctx.beginPath(); ctx.arc(kx, cy, RR, 0, 7); ctx.stroke(); const arc = (a, z, col) => { if (z - a < 0.01) return; stroke(ctx, 2.4, col); ctx.beginPath(); ctx.arc(kx, cy, RR, a, z); ctx.stroke(); }, top = -Math.PI / 2, all = Math.PI * 2, tint = rgbs(c.map((v) => Math.round(lerp(v, 255, 0.28)))), left = n.left == null ? 1 : n.left;
      if (first) arc(top, top + all * clamp(left, 0, 1) * (still ? 1 : easeInOut(seg(p, 0.5, 0.6))), tint);
      else if (wait) { const k = still ? 1 : easeInOut(seg(q, was === 'permiso' ? -1 : 0, 0.4)), a = still ? top : top + T * 3.4; arc(a, a + lerp(all * left, 1.7, k), tint); }
      else arc(top, top + all * (still ? 1 : lerp(0.27, 1, easeInOut(seg(q, 0, 0.3)))), tint);
      ctx.restore();
    }
    const g = seatGrid(kx + 2 * h / 19, cy, h); if (on > 0) { ctx.save(); ctx.globalAlpha *= out; beastFire(ctx, g, on * out * out, T, still); ctx.restore(); }
    // Michi: guarda la cola, se pone los audífonos, atrapa el mando y juega. No se mueve de su centro
    const playing = first ? !still && p > 1.2 && p < 3.2 : ph === 'active' && !still && q > 0.6 && q < 2.4, gone = ph === 'error' ? (still ? 1 : seg(q, 0.05, 0.25)) : 0;
    jgMichi(ctx, kx, cy, h, { c, tail: still ? 1 : easeInOut(clamp((p - 0.03) / 0.52, 0, 1)) < 0.97 || AS_PREV ? -1 : seg(p, 0.55, 0.22), look: ph === 'permiso' ? 1 : 0, squash: ph === 'active' && !still ? -0.07 * Math.sin(seg(q, 0.02, 0.4) * Math.PI) : 0, breathe: playing ? 0 : 0.7, blink: on > 0.3 ? false : ph === 'error' && !still && q > 0.15 && q < 0.5 ? true : undefined, wear: still ? 1 : out * clamp((p - 0.6) / 0.22, 0, 1), beast: on * out, pad: still ? 1 - gone : up(p, 0.64, 0.5), padA: out * (1 - gone) * (still ? 1 : clamp((p - 0.64) / 0.1, 0, 1)), tap: playing ? Math.sin(T * 17) : 0, lit: Math.max(on * 0.7, playing ? 0.35 : 0.12, first ? 0 : seg(q, 0.3, 0.2) * Math.exp(-Math.max(0, q - 0.4) * 2.5)) });
    if (ph === 'error') { ctx.save(); ctx.globalAlpha *= out; heyBadge(ctx, kx + R * 0.72, cy + R * 0.72, 9, JG.warn, true, still ? 9 : q - 0.12); ctx.restore(); }
    // las letras; al cambiar de fase, las de antes se apagan primero y las nuevas entran
    const words = (L2, a, k0) => { const tx = b.x + jgText(b.h), two = L2.T.length > 1, y1 = cy - (two ? 21 : 11.5); ctx.save(); ctx.globalAlpha *= a * out; const W = (dl) => (still ? 1 : (k0 - dl) / 0.55); L2.T.forEach((l, i) => wipeText(ctx, l, tx, y1 + i * 21, 16.5, 600, [255, 255, 255], 1, W(i * 0.06))); wipeText(ctx, L2.sub, tx, y1 + (two ? 21 : 0) + 23, 13, 500, [255, 255, 255], 0.74, W(0.14)); ctx.restore(); };
    if (!first && n.old && q < 0.16 && !still) words(n.old, 1 - smooth(q / 0.14), 9);
    words(L, 1, first ? p - 0.36 : q - 0.2);
    // los botones: el sí, blanco; el no, del mismo ancho y apagado
    const B = ACT_BTN.avisoJuego(b.w, b.h, { av: { avisoJuego: { phase: 'offer' } } });
    if (first) {
      ctx.save(); ctx.globalAlpha *= out; const hv = clamp((d.hov || {})['c:1'] || 0, 0, 1);
      actButton(ctx, b, B[0], 0, d, still ? 1 : up(p, 0.36, 0.5), '#fff', () => { bolt(ctx, 7 - tw(ctx, 'Activar Bestia', 13.5, 600) / 2 - 9.77, 0, 15, '#000'); text(ctx, 'Activar Bestia', 7, 0.5, 13.5, 600, '#000', 'center'); });
      actButton(ctx, b, B[1], 1, d, still ? 1 : up(p, 0.45, 0.5), 'rgba(255,255,255,0.11)', () => text(ctx, 'Ahora no', 0, 0.5, 12.5, 600, `rgba(255,255,255,${0.78 + 0.22 * hv})`, 'center'));
      if (B[n.focus]) { const r = B[n.focus]; stroke(ctx, 1.8, rgbs(JG.idle)); rrect(ctx, b.x + r.x - 3, b.y + r.y - 3, r.w + 6, r.h + 6, r.h / 2 + 3); ctx.stroke(); } // el foco del teclado
      ctx.restore();
    } else if (!still && was === 'offer' && q < 0.42) { // el sí se vuelve una chispa que le llega a Michi
      const r = B[0], bx = (n.btn || {}).x || b.x + b.w - 83, by = (n.btn || {}).y || cy - 15, m = easeInOut(seg(q, 0.1, 0.3)), s = easeInOut(seg(q, 0, 0.14)), w = lerp(r.w, 12, s), hh = lerp(r.h, 12, s), x = lerp(bx, kx, m), y = lerp(by, cy + R * 0.35, m) - Math.sin(m * Math.PI) * 12;
      glowDot(ctx, x, y, 30 + 10 * m, [255, 170, 100], 0.8 * s); ctx.fillStyle = '#fff'; rrect(ctx, x - w / 2, y - hh / 2, w, hh, hh / 2); ctx.fill();
    }
  };

  // ---------- «Usar mi PC» ----------
  // Una IA lleva tu mouse: qué hace en cada paso, «Terminar» siempre a mano y, al cerrar, solo dice que
  // cerró cuando ya se comprobó. Los datos los pone michi-pc.js en d.pc: { name, line, held, moving, reason }.
  const PC_DEMO = { name: 'Claude', line: 'Moviendo el mouse', held: false, moving: 1 };
  const PC_AMBER = '#FFD08A';
  const pcOf = (d) => d.pc || PC_DEMO;
  // cada escena cuenta desde que entró ella: la que se va no vuelve a empezar
  const pcAt = (d, t, state) => { const at = (pcOf(d).at || {})[state]; return d.still ? 9 : t - (at == null ? -9 : at); };
  ACT_BTN.pcVivo = (w) => [{ id: 'pc:stop', label: 'Terminar', x: w - 104, y: 11, w: 92, h: 34 }];
  ACT_BTN.pcColgado = (w) => [{ id: 'pc:wait', label: 'Esperar', x: w - 246, y: 82, w: 104, h: 34 }, { id: 'pc:stop', label: 'Cerrar', main: true, x: w - 134, y: 82, w: 118, h: 34 }];
  ACT_BTN.pcFalla = (w) => [{ id: 'pc:leave', label: 'Dejarlo así', x: w - 246, y: 82, w: 104, h: 34 }, { id: 'pc:retry', label: 'Reintentar', main: true, x: w - 134, y: 82, w: 118, h: 34 }];
  const pcButton = (ctx, b, r, i, d, k, label, main) => actButton(ctx, b, r, i, d, k, main ? '#fff' : 'rgba(255,255,255,0.15)', () => text(ctx, label, 0, 0.5, 13, 650, main ? '#000' : '#fff', 'center'));
  // dos renglones junto al icono
  function pcLines(ctx, b, title, sub, room) {
    const cy = b.y + 28;
    text(ctx, fit(ctx, title, room, 13.5, 650), b.x + 56, cy - 8.5, 13.5, 650, '#fff', 'left');
    if (sub) text(ctx, fit(ctx, sub, room, 12, 500), b.x + 56, cy + 9.5, 12, 500, 'rgba(255,255,255,0.62)', 'left');
  }
  CONTENT.pcVivo = (ctx, b, t, d) => {
    const n = pcOf(d), still = d.still, cy = b.y + 28, x = b.x, ink = BG_INK[n.name] || BG_INK.Claude, p = still ? 0.5 : 0.5 + 0.5 * Math.sin(t * 3), room = 206;
    ctx.fillStyle = rgbs(ink, 0.13 + 0.1 * p); ctx.beginPath(); ctx.arc(x + 30, cy, 15.5 + 1.6 * p, 0, 7); ctx.fill();
    aiDot(ctx, x + 30, cy, 9.5, n.name, ink);
    pcLines(ctx, b, `${n.name} está usando tu PC`, '', room);
    // el paso: el de antes sube y se va, el nuevo llega de abajo
    const m = n.step || (n.step = { line: n.line, held: n.held, was: null, at: -9 });
    if (m.line !== n.line) { m.was = { line: m.line, held: m.held }; m.line = n.line; m.held = n.held; m.at = t; }
    const k = still ? 1 : clamp((t - m.at) / 0.32, 0, 1), row = (s, held, dy, a) => { ctx.save(); ctx.globalAlpha *= a; text(ctx, fit(ctx, s, room, 12, 500), x + 56, cy + 9.5 + dy, 12, 500, held ? PC_AMBER : 'rgba(255,255,255,0.62)', 'left'); ctx.restore(); };
    if (m.was && k < 1) row(m.was.line, m.was.held, -7 * easeOut(k), 1 - smooth(clamp(k * 1.8, 0, 1)));
    row(m.line, m.held, 8 * (1 - easeOut(k)), smooth(clamp((k - 0.2) / 0.8, 0, 1)));
    // Michi con su ratón: lo mueve cuando la IA mueve el tuyo, y lo suelta si lo coges
    const kx = x + b.w - 132, ky = cy + 2, mv = still ? 0 : n.moving || 0, mx = Math.sin(t * 5.2) * 3 * mv, my = Math.sin(t * 4.1 + 1) * 1.1 * mv;
    kitten(ctx, 'sentado', kx, ky, 30, 0, { look: n.held ? 0 : mx > 0 ? 1 : -1 });
    ctx.fillStyle = '#E8E8EE'; ctx.beginPath(); ctx.ellipse(kx + 17 + mx, ky + 10.5 + my, 4.4, 5.8, 0, 0, 7); ctx.fill();
    ctx.fillStyle = rgbs(ink); ctx.fillRect(kx + 16.4 + mx, ky + 5.8 + my, 1.2, 3.2);
    if (!n.held) { ctx.fillStyle = '#f6f2ec'; rrect(ctx, kx + 10.5 + mx, ky + 5.2 + my, 6.4, 4.2, 2.1); ctx.fill(); }
    pcButton(ctx, b, ACT_BTN.pcVivo(b.w)[0], 0, d, 1, 'Terminar', true);
  };
  CONTENT.pcCierra = (ctx, b, t, d) => {
    const n = pcOf(d), cy = b.y + 28, x = b.x + 30, q = d.still ? 0.3 : pcAt(d, t, 'pcCierra');
    stroke(ctx, 2.6, 'rgba(255,255,255,0.16)'); ctx.beginPath(); ctx.arc(x, cy, 11, 0, 7); ctx.stroke();
    stroke(ctx, 2.6, '#fff'); ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(x, cy, 11, q * 7 - 1.57, q * 7 - 1.57 + Math.PI * (0.5 + 0.9 * (0.5 + 0.5 * Math.sin(q * 4)))); ctx.stroke();
    pcLines(ctx, b, `Cerrando ${n.name}…`, n.reason || 'Y lo que corre por detrás', b.w - 74);
  };
  CONTENT.pcListo = (ctx, b, t, d) => {
    const n = pcOf(d), cy = b.y + 28, x = b.x, q = pcAt(d, t, 'pcListo'), s = q < 0.5 ? 1 + 0.22 * Math.sin(clamp(q / 0.5, 0, 1) * Math.PI) : 1;
    ctx.save(); ctx.translate(x + 30, cy); ctx.scale(s, s); check(ctx, 0, 0, 12, '#30D158', clamp((q - 0.12) / 0.35, 0, 1), 2.2); ctx.restore();
    burst(ctx, x + 30, cy, 24, clamp((q - 0.1) / 0.7, 0, 1), '#30D158');
    pcLines(ctx, b, `${n.name} ya está cerrado`, n.reason || 'No sigue nada por detrás', b.w - 118);
    michiHop(ctx, 'sentado', x + b.w - 34, cy + 2, 31, clamp((q - 0.25) / 0.7, 0, 1));
  };
  // la grande: Michi preocupado, lo que pasa y dos botones
  function pcAsk(ctx, b, t, d, state, title, sub, main) {
    const x = b.x, y = b.y, still = d.still, q = pcAt(d, t, state), B = ACT_BTN[state](b.w);
    kitten(ctx, 'sentado', x + 42, y + 44, 44, 0, { look: still || Math.sin(t * 1.1) > 0 ? 1 : -1, tilt: still ? 0 : Math.sin(t * 1.6) * 0.05 });
    const wk = easeOut(clamp((q - 0.25) / 0.4, 0, 1));
    if (wk > 0) { ctx.save(); ctx.translate(x + 63, y + 25); ctx.scale(wk, wk); warnDot(ctx, 0, 0, 8.5); ctx.restore(); }
    text(ctx, title, x + 82, y + 31, 15.5, 680, '#fff', 'left');
    text(ctx, fit(ctx, sub, b.w - 98, 12.5, 500), x + 82, y + 53, 12.5, 500, 'rgba(255,255,255,0.62)', 'left');
    pcButton(ctx, b, B[0], 0, d, easeOut(clamp((q - 0.2) / 0.35, 0, 1)), B[0].label, false);
    pcButton(ctx, b, B[1], 1, d, easeOut(clamp((q - 0.28) / 0.35, 0, 1)), main || B[1].label, true);
  }
  CONTENT.pcColgado = (ctx, b, t, d) => { const n = pcOf(d); pcAsk(ctx, b, t, d, 'pcColgado', `${n.name} no responde`, 'Lleva 30 segundos quieto. El mouse ya es tuyo.', `Cerrar ${n.name}`); };
  CONTENT.pcFalla = (ctx, b, t, d) => { const n = pcOf(d); pcAsk(ctx, b, t, d, 'pcFalla', `No pude cerrar ${n.name}`, 'Windows no me dejó. El mouse ya es tuyo.'); };

  // ---------- La isla ----------
  function Island(opts) {
    opts = opts || {};
    this.cx = opts.cx || 380; this.top = opts.top == null ? 12 : opts.top;
    this.stageW = opts.stageW || 760; this.stageH = opts.stageH || 220;
    const s = SHAPES.reposo;
    this.w = new Spring(s.w); this.h = new Spring(s.h); this.r = new Spring(s.r);
    this.press = new Spring(1);
    this.tab = new Spring(0); this.tabDir = 1;
    this.state = 'reposo'; this.prev = null; this.changedAt = -10; this.t = 0;
    this.bubble = { on: false, x: new Spring(0), s: new Spring(0) };
    this.data = { timerFrac: 0.62, timerLeft: 24 * 60 + 12, songPos: 84, songLen: 220, claudeElapsed: 7, checkK: 1, pressK: 0, budsL: 82, budsR: 79, budsCase: 64, budsCaseCharging: true, anc: 1, budsName: 'Tus audífonos' };
  }
  Island.prototype.set = function (state) {
    if (state === this.state) return;
    const a = SHAPES[this.state], b = SHAPES[state];
    this.opening = b.w * b.h > a.w * a.h;
    if (isPanel(state)) {
      if (isPanel(this.state)) { this.tabDir = Math.sign(tabIndex(state) - tabIndex(this.state)) || 1; this.tab.target = tabIndex(state); }
      else { this.tab.x = this.tab.target = tabIndex(state); this.tab.v = 0; }
    }
    if (state === 'panelIA') this.data.aiAt = this.t - 0.3;
    if (state === 'iaRapida') this.data.qaAt = this.t;
    if (state === 'dictado' || state === 'heyEscucha') this.data.dictAt = this.t;
    this.data.avPrev = null; this.data.prevAt = this.data.stateAt; this.data.stateAt = this.t;
    this.catFrom = this.catLast; this.moonFrom = VIVOS.has(this.state) ? this.moonLast : null;
    this.prev = this.state; this.state = state; this.changedAt = this.t;
    // de dónde sale la forma: el contenido nuevo espera a que la isla esté casi en su tamaño
    this.fromW = this.w.x; this.fromH = this.h.x;
    this.w.target = b.w; this.h.target = b.h; this.r.target = b.r;
  };
  // La app (michi-lienzo.js): saltar al tamaño que ya tiene la isla de verdad, sin animar
  Island.prototype.snap = function (w, h, r) {
    this.w.x = this.w.target = w; this.h.x = this.h.target = h; this.r.x = this.r.target = r;
    this.w.v = this.h.v = this.r.v = 0;
  };
  // ¿Se sigue moviendo algo? (para dormir el dibujo cuando no hay nada que animar)
  Island.prototype.settled = function () {
    const q = (s) => Math.abs(s.x - s.target) < 0.05 && Math.abs(s.v) < 0.05;
    return q(this.w) && q(this.h) && q(this.r) && q(this.press);
  };
  Island.prototype.setBubble = function (on) { this.bubble.on = on; this.bubble.x.target = on ? 1 : 0; this.bubble.s.target = on ? 1 : 0; };
  Island.prototype.tap = function () { this.press.x = 0.955; };
  Island.prototype.step = function (dt) {
    { const d = this.data; if (d.level != null) { if (d.levelK == null) d.levelK = d.level; d.levelV = (d.levelV || 0) + ((d.level - d.levelK) * 300 - (d.levelV || 0) * 2 * 0.75 * Math.sqrt(300)) * dt; d.levelK += d.levelV * dt; } }
    { const d = this.data; if (d.voiceLevel != null) { if (d.voiceLevelK == null) d.voiceLevelK = d.voiceLevel; d.voiceLevelV = (d.voiceLevelV || 0) + ((d.voiceLevel - d.voiceLevelK) * 220 - (d.voiceLevelV || 0) * 2 * 0.8 * Math.sqrt(220)) * dt; d.voiceLevelK += d.voiceLevelV * dt; } }
    { const d = this.data; const tg = d.anc == null ? 1 : d.anc; if (d.ancK == null) d.ancK = tg; d.ancV = (d.ancV || 0) + ((tg - d.ancK) * 260 - (d.ancV || 0) * 2 * 0.8 * Math.sqrt(260)) * dt; d.ancK += d.ancV * dt; }
    this.t += dt;
    // abrir con rebote suave; cerrar sin rebote y un poco más rápido
    const k = this.opening ? 230 : 300, z = this.opening ? 0.74 : 1.0;
    this.w.step(dt, k, z); this.h.step(dt, k * 0.92, z); this.r.step(dt, k, 1);
    this.press.step(dt, 420, 0.55);
    this.tab.step(dt, 320, 0.8);
    this.skinK = clamp((this.skinK || 0) + (isPanel(this.state) ? dt * 5 : -dt * 7), 0, 1);
    { const dd = this.data; if (dd.mkT == null) { dd.mkT = 1; dd.mk = 1; dd.mkV = 0; } const kk = 220, c = 2 * Math.sqrt(kk) * 0.82; dd.mkV += (-kk * (dd.mk - dd.mkT) - c * dd.mkV) * dt; dd.mk += dd.mkV * dt; }
    this.bubble.x.step(dt, 210, 0.72); this.bubble.s.step(dt, 260, 0.7);
  };
  Island.prototype.box = function (shape) {
    const s = SHAPES[shape];
    return { x: this.cx - s.w / 2, y: this.top, w: s.w, h: s.h };
  };

  Island.prototype.draw = function (ctx) {
    NOW = this.t; CAT = MOON = null;
    // mientras la IA usa el PC: luz por todo el borde de la pantalla y su cursor
    { const on = this.state === 'controlPC' && !this.noEdge ? 1 : 0; this.edgeK = (this.edgeK || 0) + (on - (this.edgeK || 0)) * 0.08;
      if (this.edgeK > 0.01) {
        const SW = this.stageW || 760, SH = this.stageH || 220, c = AIC[this.data.qModel || 'Gemini'];
        screenEdgeGlow(ctx, SW, SH, this.t, this.edgeK);
        const ph = this.t * 0.5, cx0 = SW * (0.3 + 0.25 * Math.sin(ph * 1.7)), cy0 = SH * (0.55 + 0.18 * Math.sin(ph * 2.3 + 1));
        ctx.save(); ctx.globalAlpha *= this.edgeK; cursorArrow(ctx, cx0, cy0, c, this.data.qModel || 'Gemini'); ctx.restore();
      } }
    const W = this.w.x, H = this.h.x, R = Math.min(this.r.x, W / 2, H / 2);
    const x = this.cx - W / 2, y = this.top;
    const ps = this.press.x;

    ctx.save();
    // presión al tocar: la isla entera cede un poco
    ctx.translate(this.cx, y); ctx.scale(ps, ps); ctx.translate(-this.cx, -y);

    // burbuja de una segunda actividad: sale de debajo de la isla
    const bx = this.bubble.x.x, bs = this.bubble.s.x;
    if (bs > 0.01) {
      const d = 36 * clamp(bs, 0, 1.2);
      const cxB = x + W - 18 + (18 + 8 + 18) * bx;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
      ctx.fillStyle = C.island; ctx.beginPath(); ctx.arc(cxB, y + 18, d / 2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // puente líquido mientras se separan
      const gap = (cxB - d / 2) - (x + W);
      const k = clamp((7 - gap) / 9, 0, 1);
      if (k > 0.02 && gap > -d) {
        const neck = 11 * k;
        ctx.fillStyle = C.island;
        ctx.beginPath();
        ctx.moveTo(x + W - 14, y + 18 - neck - 4); ctx.quadraticCurveTo(x + W + gap / 2, y + 18 - neck * 0.5, cxB, y + 18 - neck - 2);
        ctx.lineTo(cxB, y + 18 + neck + 2); ctx.quadraticCurveTo(x + W + gap / 2, y + 18 + neck * 0.5, x + W - 14, y + 18 + neck + 4);
        ctx.closePath(); ctx.fill();
      }
      ctx.save(); ctx.globalAlpha = clamp((bs - 0.5) * 2, 0, 1);
      ring(ctx, cxB, y + 18, 8, this.data.timerFrac, C.orange, 2.6);
      ctx.restore();
    }

    // la píldora: negro puro, sin borde ni brillo; solo una sombra suave
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.38)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 6;
    squirclePath(ctx, x, y, W, H, R, 0.6);
    ctx.fillStyle = C.island; ctx.fill();
    ctx.restore();
    if (FUERA[this.state]) FUERA[this.state](ctx, x, y, W, H, this.t, this.data);
    if (SKIN && this.skinK > 0.01) { ctx.save(); squirclePath(ctx, x, y, W, H, R, 0.6); ctx.clip(); ctx.globalAlpha *= easeOut(this.skinK); SKIN.paint(ctx, x, y, W, H); ctx.restore(); }

    // al abrirse para contarte algo, un destello fino sale del borde y se apaga (como una onda en el agua)
    { const sinceOpen = this.t - this.changedAt;
      if (this.opening && this.prev && sinceOpen < 0.7) {
        const k = sinceOpen / 0.7, e = easeOut(k);
        ctx.save(); ctx.globalAlpha *= 0.32 * (1 - k) * (1 - k);
        squirclePath(ctx, x - 5 * e, y - 5 * e, W + 10 * e, H + 10 * e, R + 5 * e, 0.6);
        ctx.lineWidth = 1.4; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.restore();
      } }
    // al arrastrar un archivo cerca, una gota negra sale de la isla hacia el puntero
    { const dg = this.data.drag; if (this.state === 'soltar' && dg && !dg.gone && dg.k > 0.1) {
        const bx = clamp(dg.x, x + R, x + W - R), below = Math.max(0, dg.y - (y + H)), side = clamp(1 - Math.abs(dg.x - bx) / 50, 0, 1), reach = clamp(1 - below / 160, 0, 1) * clamp(below / 30, 0, 1) * side;
        if (reach > 0.02) {
          const r = 9 + 7 * reach, cyb = y + H + Math.min(below * 0.3, 20) * reach;
          ctx.fillStyle = C.island; ctx.beginPath(); ctx.arc(bx, cyb, r, 0, Math.PI * 2); ctx.fill();
          const nk = r * 0.9; ctx.beginPath(); ctx.moveTo(bx - nk - 16, y + H - 6); ctx.quadraticCurveTo(bx - nk * 0.7, y + H + (cyb - y - H) * 0.3, bx - r * 0.95, cyb);
          ctx.lineTo(bx + r * 0.95, cyb); ctx.quadraticCurveTo(bx + nk * 0.7, y + H + (cyb - y - H) * 0.3, bx + nk + 16, y + H - 6); ctx.closePath(); ctx.fill();
        }
      } }
    // contenido recortado a la forma
    ctx.save();
    squirclePath(ctx, x, y, W, H, R, 0.6);
    ctx.clip();
    const since = this.t - this.changedAt;
    // entre una escena y lo que hubiera (o al revés), Michi no se desvanece: va de un sitio al otro
    const vivo = VIVOS.has(this.prev) || VIVOS.has(this.state), fromHey = this.prev === 'heyEscucha' && this.state === 'heyRespuesta', roam = vivo && this.prev && !fromHey && !this.data.still && since < ROAM_S && this.catFrom;
    const stays = fromHey && !this.data.still && since < 0.42; // de escucharte a contestar, Michi es el mismo: no se apaga ni vuelve a aparecer
    if (roam || stays) CAT_MUTE = true;
    if (roam) { MOON_MUTE = Boolean(this.moonFrom) && !VIVOS.has(this.state); }
    WEAR_K = vivo && this.prev && !this.data.still ? easeOut(clamp((since - ROAM_S) / 0.3, 0.01, 1)) : 1;
    const swap = isPanel(this.prev) && isPanel(this.state);
    // entre pestañas, como en iOS: la vieja se desliza y se desvanece mientras la nueva llega
    // desde el otro lado con un pequeño rebote; se cruzan muy poco (sin cuadros vacíos ni pisarse)
    const out = swap ? [0.24, 0.17] : VIVOS.has(this.prev) ? [0.3, 0.28] : [0.2, 0.11]; // una escena se apaga más despacio
    // una tarjeta que tapa el panel (el recorrido): al cerrarlo se va ella, y al abrirlo tampoco se asoma Inicio
    const veil = this.veil && (isPanel(this.state) || (isPanel(this.prev) && since < out[0])) ? this.veil : null;
    if (veil?.image) {
      const k = isPanel(this.state) ? 0 : clamp(since / out[1], 0, 1), z = lerp(1, 0.94, k);
      ctx.save(); ctx.globalAlpha *= 1 - easeOut(k);
      ctx.drawImage(veil.image, this.cx - veil.w * z / 2, y + veil.h * (1 - z) / 2, veil.w * z, veil.h * z);
      ctx.restore();
    }
    if (this.prev && since < out[0] && !(veil && isPanel(this.prev))) {
      const k = clamp(since / out[1], 0, 1);
      if (swap) this.drawContent(ctx, this.prev, 1 - easeOut(k), lerp(1, 0.985, k), 3 * k, -26 * this.tabDir * easeOut(k));
      else { AS_PREV = VIVOS.has(this.prev); this.drawContent(ctx, this.prev, AS_PREV ? 1 - smooth(k) : 1 - easeOut(k), lerp(1, 0.94, k), 5 * k); AS_PREV = false; }
    }
    let kin = clamp((since - (this.prev ? (swap ? 0.05 : 0.07) : 0)) / (swap ? 0.38 : 0.3), 0, 1);
    // Al encogerse (de un panel grande a la píldora) el contenido nuevo no aparece flotando en
    // medio de una forma enorme: entra cuando la isla ya casi tiene su tamaño, sin pisarse con el viejo.
    if (this.prev && !swap && this.fromW != null) {
      const dW = this.fromW - this.w.target, dH = this.fromH - this.h.target;
      const big = Math.max(dW, dH);
      if (big > 40) {
        // solo cuenta el lado que se encoge: si el otro crece (la respuesta de la IA), su rebote no apaga lo que ya se ve
        const left = Math.max(dW > 40 ? (this.w.x - this.w.target) / dW : 0, dH > 40 ? (this.h.x - this.h.target) / dH : 0);
        kin = Math.min(kin, easeOut(clamp((0.45 - left) / 0.4, 0, 1)));
      }
    }
    if ((this.prev === 'avisoJuego' || (this.prev === 'heyRespuesta' && this.state !== 'heyEscucha')) && !this.data.still) kin = Math.min(kin, clamp((since - (this.prev === 'avisoJuego' ? 0.44 : 0.3)) / (this.prev === 'avisoJuego' ? 0.22 : 0.25), 0, 1)); // la hora espera a que Michi pase por delante
    if (swap) { const e = backOut(kin); this.drawContent(ctx, this.state, easeOut(kin), lerp(0.985, 1, easeOut(kin)), 4 * (1 - easeOut(kin)), 30 * this.tabDir * (1 - e)); }
    else if (!veil || !isPanel(this.state)) this.drawContent(ctx, this.state, easeOut(kin), lerp(0.9, 1, easeOut(kin)), 6 * (1 - easeOut(kin)));
    if (roam) { CAT_MUTE = MOON_MUTE = false; this.roam(ctx, since); }
    else if (stays) { if (!roamPad) roamPad = pageCanvas().getContext('2d'); CONTENT.heyRespuesta(roamPad, this.box(this.state), this.t, this.data); CAT_MUTE = false; if (CAT) kitten(ctx, CAT.pose, CAT.x, CAT.y, CAT.h, 0, { ...CAT.o, travel: true }); this.catLast = CAT && { ...CAT }; }
    else { this.catLast = CAT && { ...CAT }; this.moonLast = MOON && { ...MOON }; }
    // el dibujo de una escena llega hasta el borde: un trazo negro lo deja limpio
    if (VIVOS.has(this.state) || (VIVOS.has(this.prev) && since < 0.2)) { squirclePath(ctx, x, y, W, H, R, 0.6); ctx.lineWidth = 3.4; ctx.strokeStyle = C.island; ctx.stroke(); }
    // barra de pestañas: fija entre pestañas, entra y sale con el panel
    if (veil) { /* va con la tarjeta */ } else if (isPanel(this.state)) drawTabBar(ctx, this, isPanel(this.prev) ? 1 : easeOut(clamp((since - 0.1) / 0.3, 0, 1)));
    else if (isPanel(this.prev) && since < 0.2) drawTabBar(ctx, this, 1 - easeOut(clamp(since / 0.12, 0, 1)));
    ctx.restore();

    ctx.restore();
    { const dg = this.data.drag; if (dg && dg.k > 0.01 && !this.noCursor) {
        ctx.save(); ctx.globalAlpha *= dg.k; ctx.translate(dg.x, dg.y); ctx.rotate(-0.12);
        if (!dg.gone) { ctx.save(); ctx.globalAlpha *= 0.92; fileTile(ctx, -2, 4, 34, dg.kind || 'img'); ctx.restore(); }
        ctx.fillStyle = '#fff'; stroke(ctx, 1.2, '#000'); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 16); ctx.lineTo(4.5, 12); ctx.lineTo(8, 19); ctx.lineTo(10.5, 18); ctx.lineTo(7, 11); ctx.lineTo(12.5, 11); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      } }
  };

  // «Juego detectado»: de una fase a la siguiente sin cerrar el aviso (el ancho nuevo lo toma quien lo dibuja, con fitWidth)
  Island.prototype.gamePhase = function (ctx, phase, extra) {
    const d = this.data, a = d.av.avisoJuego, r = ACT_BTN.avisoJuego(this.w.x, this.h.x, { av: { avisoJuego: { phase: 'offer' } } })[0], x0 = this.cx - this.w.x / 2;
    d.av = { ...d.av, avisoJuego: { ...a, ...(extra || {}), phase, from: a.phase, at: this.t, old: jgLay(ctx, a), lay: null, btn: { x: x0 + r.x + r.w / 2, y: this.top + r.y + r.h / 2 } } };
  };

  // Michi viaja: sale de donde estaba, da un salto (o unos pasos si es lejos) y cae donde lo espera lo nuevo.
  const ROAM_S = 0.62;
  let roamPad = null;
  Island.prototype.roam = function (ctx, since) {
    // dónde lo espera lo nuevo: se dibuja aparte, sin pintar a Michi, solo para saberlo
    if (!roamPad) roamPad = pageCanvas().getContext('2d');
    CAT = MOON = null; CAT_MUTE = MOON_MUTE = true;
    CONTENT[this.state](roamPad, this.box(this.state), this.t, this.data);
    CAT_MUTE = MOON_MUTE = false;
    // la luna de la noche se encoge hasta su sitio junto a los grados (o se pone, si no hay clima)
    if (this.moonFrom && !VIVOS.has(this.state)) {
      const F = this.moonFrom, G = MOON, q = easeInOut(clamp(since / 0.46, 0, 1)), r = lerp(F.r, G ? G.r : 3, easeOut(clamp(since / 0.3, 0, 1))), lim = Math.max(6, this.w.x / 2 - r * 0.92 - 5), low = this.top + r + 1;
      ctx.save(); if (!G) ctx.globalAlpha *= 1 - q;
      moonGlyph(ctx, clamp(lerp(F.x, G ? G.x : F.x, q), this.cx - lim, this.cx + lim), clamp(lerp(F.y, G ? G.y : F.y + 6, q), low, Math.max(low, this.top + this.h.x - r - 1)), r, lerp(F.rot, -0.35, q)); ctx.restore();
    }
    const A = this.catFrom, B = CAT; if (!B) return;
    const k = easeInOut(clamp((since - 0.03) / 0.52, 0, 1)), dx = B.x - A.x, far = Math.abs(dx) > 26, mid = k > 0.04 && k < 0.97, air = Math.sin(k * Math.PI);
    const h = lerp(A.h, B.h, k), inX = Math.max(4, this.w.x / 2 - Math.max(h * 0.85, 17)), low = this.top + h / 2 + 3; // siempre dentro de la isla, que está cambiando de tamaño
    const x = clamp(lerp(A.x, B.x, k), this.cx - inX, this.cx + inX), y = clamp(lerp(A.y, B.y, k) - air * (far ? 9 : 5), low, Math.max(low, this.top + this.h.x - h / 2 - 3));
    const end = k < 0.5 ? A : B, pose = !mid ? end.pose : far ? 'caminando_' + (1 + Math.floor(this.t * 13) % 4) : 'sentado';
    const o = !mid ? end.o : far ? { flip: dx < 0, tilt: (dx < 0 ? 1 : -1) * 0.1 * Math.cos(k * Math.PI) } : { squash: -0.08 * air };
    kitten(ctx, pose, x, y, mid ? Math.max(h, 22) : h, 0, { ...o, travel: true });
    this.catLast = { ...B };
  };
  // Llega otro aviso de la misma clase (de agua a meta, de un error a otro): entra como uno nuevo, sin cerrar la isla
  Island.prototype.again = function (old) {
    const d = this.data;
    d.avPrev = { [this.state]: old }; d.prevAt = d.stateAt; d.stateAt = this.changedAt = this.t;
    this.prev = this.state; this.opening = false; this.catFrom = this.catLast; this.moonFrom = null; this.fromW = null;
  };

  // Para el desenfoque de las transiciones: el contenido se pinta una vez en esta capa y se
  // desenfoca de una sola vez (antes cada trazo y cada texto se desenfocaba por separado: tirones).
  let blurLayer = null;
  // Un lienzo suelto escribe con la letra un 5 % más ancha que el de la isla (no hereda su tamaño óptico): el texto
  // cambiaba de ancho al entrar y al salir. En la página, aunque no se vea, escribe igual.
  function pageCanvas() {
    const c = document.createElement('canvas'); c.width = c.height = 4;
    if (document.body && c.style) { c.style.display = 'none'; document.body.append(c); }
    return c;
  }
  Island.prototype.drawContent = function (ctx, shape, alpha, scale, blur, dx) {
    if (alpha <= 0.01 || !CONTENT[shape]) return;
    const b = this.box(shape);
    // La IA crece renglón a renglón mientras responde: ya abierta, se dibuja al alto que la isla lleva en ese
    // cuadro. Así lo de arriba no da saltos con cada renglón y la luz va siempre pegada al borde.
    if ((shape === 'panelIA' || shape === 'iaRapida' || shape === 'panelAudifonos' || shape === 'panelSesiones') && shape === this.state && this.t - this.changedAt > 0.6 && Math.abs(this.h.target - b.h) < 1) b.h = this.h.x;
    // el borde de verdad en este cuadro: la luz de la IA de fondo lo sigue mientras la isla cambia de tamaño
    this.data.edge = { x: b.x + (b.w - this.w.x) / 2, y: b.y + (b.h - this.h.x) / 2, w: this.w.x, h: this.h.x, r: this.r.x };
    // centra la caja final en la isla actual (el contenido «crece» con ella)
    const cy = this.top + this.h.x / 2;
    const paint = (g) => {
      g.translate(this.cx + (dx || 0), cy); g.scale(scale, scale); g.translate(-this.cx, -(b.y + b.h / 2));
      CONTENT[shape](g, b, this.t, this.data);
    };
    const tf = blur > 0.3 && 'filter' in ctx && ctx.getTransform && typeof document !== 'undefined' ? ctx.getTransform() : null;
    if (tf && tf.b === 0 && tf.c === 0) {
      const W = this.w.x, H = this.h.x, pad = Math.ceil(blur * 3 + 6);
      const x0 = this.cx - W / 2 - pad, y0 = this.top - pad, lw = W + pad * 2, lh = H + pad * 2;
      const sx = tf.a, sy = tf.d;
      const pw = Math.ceil(lw * sx), ph = Math.ceil(lh * sy);
      if (!blurLayer) blurLayer = pageCanvas();
      if (blurLayer.width < pw || blurLayer.height < ph) { blurLayer.width = Math.max(blurLayer.width, pw); blurLayer.height = Math.max(blurLayer.height, ph); }
      const g = blurLayer.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.filter = 'none'; g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, pw + 2, ph + 2);
      g.setTransform(sx, 0, 0, sy, -x0 * sx, -y0 * sy);
      g.save(); paint(g); g.restore();
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.filter = `blur(${blur.toFixed(2)}px)`;
      ctx.drawImage(blurLayer, 0, 0, pw, ph, x0, y0, pw / sx, ph / sy);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (blur > 0.3 && 'filter' in ctx) ctx.filter = `blur(${blur.toFixed(2)}px)`;
    paint(ctx);
    ctx.restore();
  };

  // Guion de la demo (segundos). Se repite.
  const SCRIPT = [
    [0.0, (i) => i.set('reposo')],
    [1.0, (i) => i.set('musica')],
    [2.6, (i) => { i.tap(); }],
    [2.7, (i) => i.set('musicaAbierta')],
    [5.4, (i) => i.set('musica')],
    [6.4, (i) => i.setBubble(true)],
    [8.4, (i) => i.setBubble(false)],
    [8.9, (i) => i.set('permiso')],
    [10.6, (i) => { i.data.pressAt = i.t; }],
    [11.1, (i) => { i.data.claudeElapsed = 7; i.set('claude'); }],
    [13.4, (i) => { i.data.checkAt = i.t; i.set('hecho'); }],
    [15.0, (i) => i.set('reposo')],
  ];
  const SCRIPT_LEN = 16.4;

  // Demo del panel por dentro.
  const SCRIPT_PANEL = [
    [0.0, (i) => { i.data.mkT = 1; i.set('musica'); }],
    [0.9, (i) => i.tap()],
    [1.0, (i) => i.set('panelInicio')],
    [3.0, (i) => i.set('panelMusica')],
    [6.6, (i) => { i.data.mkT = 0; }],
    [9.0, (i) => { i.data.mkT = 1; }],
    [10.4, (i) => i.set('panelIA')],
    [15.0, (i) => i.set('panelGaming')],
    [17.6, (i) => i.set('panelNotas')],
    [19.4, (i) => i.set('panelPortapapeles')],
    [21.4, (i) => i.set('panelAgenda')],
    [23.2, (i) => i.set('panelFocus')],
    [24.6, (i) => { i.data.focusPressAt = i.t; }],
    [24.75, (i) => { i.data.focusRun = true; i.data.focusAt = i.t; }],
    [26.2, (i) => i.set('panelAjustes')],
    [28.2, (i) => { i.data.timerLeft = 25 * 60 - 3; i.set('temporizador'); }],
    [29.8, (i) => i.set('reposo')],
  ];
  const SCRIPT_PANEL_LEN = 31.0;
  const SCRIPT_IA = [
    [0.0, (i) => { i.data.qModel = 'Gemini'; i.set('reposo'); }],
    [0.8, (i) => i.set('dictado')],
    [5.2, (i) => i.set('iaRapida')],
    [10.8, (i) => i.set('leyendo')],
    [13.8, (i) => i.set('controlPC')],
    [17.8, (i) => i.set('reposo')],
  ];
  const SCRIPT_IA_LEN = 19.0;
  // Demo de audífonos: se conectan, cambias el control de ruido y abres su sección
  const SCRIPT_AUD = [
    [0.0, (i) => { i.data.anc = 1; i.data.ancK = 1; i.set('reposo'); }],
    [0.8, (i) => i.set('audifonos')],
    [3.4, (i) => i.set('audifonosMini')],
    [5.0, (i) => i.set('musica')],
    [6.0, (i) => { i.data.anc = 2; i.set('modoRuido'); }],
    [7.4, (i) => i.set('musica')],
    [8.4, (i) => { i.data.pressAt = i.t; }],
    [8.5, (i) => i.set('panelAudifonos')],
    [10.2, (i) => { i.data.anc = 3; }],
    [11.6, (i) => { i.data.anc = 1; }],
    [13.0, (i) => { i.data.anc = 0; }],
    [14.2, (i) => { i.data.anc = 1; }],
    [15.6, (i) => i.set('musica')],
    [17.0, (i) => i.set('reposo')],
  ];
  const SCRIPT_AUD_LEN = 18.4;
  // Demo de arrastrar archivos: el puntero trae una foto, la isla se abre como bandeja, la sueltas y Michi la atrapa
  const SCRIPT_DROP = [
    [0.0, (i) => { i.data.drag = null; i.data.droppedAt = null; i.data.trayCount = 0; i.set('musica'); }],
    [0.6, (i) => { i.data.drag = { x: 120, y: 300, k: 0, kind: 'img' }; }],
    [1.0, (i) => { i.data.dropNear = 0; i.set('soltar'); }],
    [3.0, (i) => { i.data.droppedAt = i.t; i.data.trayCount = 1; if (i.data.drag) { i.data.dropFrom = { x: i.data.drag.x + 15, y: i.data.drag.y + 24 }; i.data.drag.gone = true; } i.tap(); }],
    [4.8, (i) => i.set('bandejaMini')],
    [6.4, (i) => { i.data.pressAt = i.t; }],
    [6.5, (i) => { i.data.traySel = 0; i.data.trayCount = 3; i.set('panelBandeja'); }],
    [8.6, (i) => { i.data.traySel = 1; }],
    [9.8, (i) => { i.data.traySel = 2; }],
    [11.2, (i) => i.set('bandejaMini')],
    [12.6, (i) => i.set('reposo')],
  ];
  const SCRIPT_DROP_LEN = 13.6;
  // Demo de llamadas y avisos
  const SCRIPT_AVISOS = [
    [0.0, (i) => { i.data.call = { name: 'Mamá', app: 'WhatsApp' }; i.set('reposo'); }],
    [0.6, (i) => i.set('llamada')],
    [3.6, (i) => { i.data.callAt = i.t; i.set('llamadaActiva'); }],
    [6.4, (i) => { i.data.cue = 'caps-on'; i.set('aviso'); }],
    [8.0, (i) => { i.data.cue = 'copy'; i.set('musica'); i.set('aviso'); }],
    [9.4, (i) => { i.data.cue = 'paste'; i.set('musica'); i.set('aviso'); }],
    [10.8, (i) => { i.data.cue = 'cut'; i.set('musica'); i.set('aviso'); }],
    [12.2, (i) => { i.data.cue = 'select-all'; i.set('musica'); i.set('aviso'); }],
    [13.6, (i) => { i.data.levelKind = 'volumen'; i.data.level = 0.35; i.data.levelK = 0.35; i.set('nivel'); }],
    [14.2, (i) => { i.data.level = 0.6; }], [14.8, (i) => { i.data.level = 0.82; }],
    [16.0, (i) => { i.data.levelKind = 'brillo'; i.data.level = 0.5; i.set('musica'); i.set('nivel'); }],
    [16.6, (i) => { i.data.level = 0.9; }],
    [17.8, (i) => { i.data.cue = 'caps-off'; i.set('musica'); i.set('aviso'); }],
    [19.4, (i) => i.set('reposo')],
  ];
  const SCRIPT_AVISOS_LEN = 20.6;
  // Demo del saludo: mañana, tarde y noche
  const SCRIPT_SALUDO = [
    [0.0, (i) => i.set('reposo')], [0.6, (i) => { i.data.period = 'manana'; i.set('saludo'); }], [4.4, (i) => i.set('reposo')],
    [5.4, (i) => { i.data.period = 'tarde'; i.set('saludo'); }], [8.8, (i) => i.set('reposo')],
    [9.8, (i) => { i.data.period = 'noche'; i.set('saludo'); }], [13.6, (i) => i.set('reposo')],
  ];
  const SCRIPT_SALUDO_LEN = 14.8;
  function runSaludoScript(island, from, to) { for (const [at, fn] of SCRIPT_SALUDO) if (at >= from && at < to) fn(island); }
  function runAvisosScript(island, from, to) { for (const [at, fn] of SCRIPT_AVISOS) if (at >= from && at < to) fn(island); }
  function runDropScript(island, from, to) {
    for (const [at, fn] of SCRIPT_DROP) if (at >= from && at < to) fn(island);
    const dg = island.data.drag; if (!dg) return;
    // el puntero se acerca a la isla con una curva suave; al soltar, se desvanece
    const s0 = 0.6, e = to - s0, k = smooth(clamp(e / 2.2, 0, 1));
    const tx = island.cx + 78, ty = island.top + 34;
    dg.x = lerp(120, tx, k) + Math.sin(e * 2) * 10 * (1 - k); dg.y = lerp(300, ty, k) - Math.sin(k * Math.PI) * 60;
    dg.k = dg.gone ? Math.max(0, dg.k - 0.08) : Math.min(1, dg.k + 0.08);
    if (!dg.gone) island.data.dropNear = smooth(clamp((k - 0.25) / 0.7, 0, 1));
    // la isla se abre de a poco mientras el archivo se acerca
    if (island.state === 'soltar' && island.data.droppedAt == null) {
      const n = island.data.dropNear || 0;
      island.w.target = lerp(272, SHAPES.soltar.w, n); island.h.target = lerp(40, SHAPES.soltar.h, n); island.r.target = lerp(20, SHAPES.soltar.r, n);
    }
  }
  function runAudScript(island, from, to) { for (const [at, fn] of SCRIPT_AUD) if (at >= from && at < to) fn(island); }
  function runIAScript(island, from, to) { for (const [at, fn] of SCRIPT_IA) if (at >= from && at < to) fn(island); }
  function runPanelScript(island, from, to) {
    for (const [at, fn] of SCRIPT_PANEL) if (at >= from && at < to) fn(island);
    const d = island.data;
    d.songPos = 84 + island.t % 120;
    if (d.focusRun) { d.timerLeft = 25 * 60 - (island.t - d.focusAt); d.timerFrac = clamp(d.timerLeft / 1500, 0, 1); }
    d.focusPressK = d.focusPressAt != null ? clamp((island.t - d.focusPressAt) / 0.22, 0, 1) : 0;
  }

  function runScript(island, from, to) {
    for (const [at, fn] of SCRIPT) if (at >= from && at < to) fn(island);
    const d = island.data;
    d.songPos = 84 + island.t * 1.0 % 120;
    d.timerLeft = 24 * 60 + 12 - Math.floor(island.t);
    d.timerFrac = 0.62 - island.t * 0.002;
    if (island.state === 'claude') d.claudeElapsed = 7 + (island.t - island.changedAt);
    d.checkK = d.checkAt != null ? clamp((island.t - d.checkAt - 0.12) / 0.35, 0, 1) : 1;
    d.pressK = d.pressAt != null ? clamp((island.t - d.pressAt) / 0.22, 0, 1) : 0;
  }

  // Fondo de escritorio original (para la demo).
  function wallpaper(ctx, W, H, mode) {
    if (mode === 'claro') {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#E9EEF6'); g.addColorStop(1, '#F6F1EC');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      blob(ctx, W * 0.2, H * 0.9, W * 0.5, 'rgba(160,190,240,0.45)');
      blob(ctx, W * 0.85, H * 0.2, W * 0.45, 'rgba(250,200,170,0.4)');
    } else {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#0A0F24'); g.addColorStop(1, '#171236');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      blob(ctx, W * 0.15, H * 1.0, W * 0.55, 'rgba(46,72,170,0.45)');
      blob(ctx, W * 0.9, H * 0.15, W * 0.5, 'rgba(110,52,140,0.35)');
    }
  }
  function blob(ctx, x, y, r, c) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, c); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  const api = { Island, SHAPES, FOCO, fitWidth, SCRIPT, SCRIPT_LEN, runScript, SCRIPT_PANEL, SCRIPT_PANEL_LEN, runPanelScript, SCRIPT_IA, SCRIPT_IA_LEN, runIAScript, SCRIPT_AUD, SCRIPT_AUD_LEN, runAudScript, SCRIPT_DROP, SCRIPT_DROP_LEN, runDropScript, SCRIPT_AVISOS, SCRIPT_AVISOS_LEN, runAvisosScript, SCRIPT_SALUDO, SCRIPT_SALUDO_LEN, runSaludoScript, wallpaper, squirclePath, C, H: { toolIcon, ancIcon, aiDot, agentBadge, warnDot, memoryLine, pageCanvas, LYRICS_RETRY, memoryButtons, slideText, slideOffset, aiLogo, drawTabBar, get SURF() { return SURF; }, setSkin, MONO, text, sleepZ, easeSpring, trayIcon, docTile, folderTile, num, numWidth, fmt, rrect, stroke, kitten, kittenBuds, check, clamp, easeOut, smooth, FONT, GLOW, ICON, budsPair, budOne, budsCase, budsCaseOpen, setBuds, tabRects, tabLabels, setTabs, tabIndex, tileRects, fit, wrap, ANC, kittenLaptop, screenThumb, draftGlow, assistantGlow, dropCaches, michiHop, glasses, voiceRibbons, burst, glowEnv, NOTE_ROW, AIC, AGENTS, setArt, getArt: () => ART, MUSIC_TJ: TJ, fitWidth, audLayout, setNow: (t) => { NOW = t; }, idleAwake, skyAwake, skySceneAwake, LEAF_S, restLayout: (ctx, d) => FIT_L.reposo(ctx, d), answerLayout: (ctx, d) => FIT_L.pensando(ctx, d), actButtons, timerChips, CHIPS_H, ACT, long, daysText, progressRing, hourglass, camGlyph, GIT_DEMO, heatWidth, ACT_ICON, TEAL, glowDot, starField, sparkle, dayStar, ambient, wipeText, up, rnd, setIdleCalm: (v) => { IDLE_CALM = Boolean(v); } } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MichiIsla = api;
})(typeof window !== 'undefined' ? window : globalThis);
