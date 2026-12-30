// =============================================================================
//  renderer/pc-luz.js — La luz de «Usar mi PC» y lo que acompaña a su cursor
// -----------------------------------------------------------------------------
//  Una ventana transparente que tapa el monitor que usa la IA y deja pasar los
//  clics (main/computer-overlay.js). Dibuja:
//    • la luz del borde: nace en la isla, baja por los dos lados y se encuentra
//      abajo; se va por donde vino. Ámbar si la IA no responde;
//    • la estela, el halo, la onda de cada clic y la etiqueta con su nombre. La
//      flecha de colores no va aquí: es el cursor de Windows (WinHelper).
//  La luz se calcula en la tarjeta gráfica y solo en las orillas: el centro de la
//  pantalla no se pinta. Con «reducir movimiento» se queda quieta.
// =============================================================================

'use strict';

(() => {
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
  const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const drain = (x) => 1 - Math.pow(1 - clamp(x), 2.2);

  const BAND = 104; // hasta dónde llega la luz desde la orilla (px)
  const IN_S = 1.15, OUT_S = 0.8, CURSOR_S = 0.3;
  const TRAIL_S = 16 / 60;
  const TRAIL = ['#FF9A3C', '#FF5E8A', '#B36BFF', '#5B8CFF', '#36D1E6'];
  const LABEL_AT = [18, 26];
  const TINTS = { Claude: ['#F0824F', '#E0628A'], Gemini: ['#5B8CFF', '#9B6BFF'] };

  let W = innerWidth, H = innerHeight, dpr = devicePixelRatio || 1;
  let still = false, name = 'Claude', originX = W / 2;
  let light = 0, lightTo = 0, shown = false; // cuánto ha recorrido la luz
  let amber = 0, amberTo = 0, seen = 1;
  let own = 0, ownTo = 0; // 1: el mouse lo lleva la IA
  let at = null, label = null, speed = [0, 0], trail = [], click = null;
  let t = 0, last = 0, raf = 0, timer = 0, dirty = null;
  let seenAt = null, pace = [0, 0], every = 1 / 60; // último punto recibido, a qué velocidad iba (px/s) y cada cuánto se pinta

  /**
   * Dónde estará la flecha cuando este cuadro llegue a la pantalla. La mueve Windows al instante y esto
   * se pinta uno o dos cuadros después: sin adelantarlo, la estela y la etiqueta irían despegadas de ella.
   */
  function tip(now) {
    const age = (now - seenAt[2]) / 1000;
    if (still || !ownTo || age > 0.05) return [seenAt[0], seenAt[1]];
    const lead = Math.min(0.06, age + every + 0.008);
    return [seenAt[0] + pace[0] * lead, seenAt[1] + pace[1] * lead];
  }

  // ---------------------------------------------------------------------------
  //  La luz del borde
  // ---------------------------------------------------------------------------
  const luz = document.getElementById('luz');
  const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';
  const FRAG = `
    precision highp float;
    uniform vec2 size; uniform float scale, t, reveal, sweep, amber, power, ox;
    const float TAU = 6.2831853;
    // lo que tapa una franja pegada a la orilla, con el lado de adentro difuminado
    float soft(float x) { return 0.5 * (1.0 + sign(x) * sqrt(1.0 - exp(-x * x * 0.6366198))); }
    float wave(float s) { return 0.42 * sin(s / 210.0 + t * 1.5) + 0.3 * sin(s / 96.0 - t * 2.1) + 0.16 * sin(s / 53.0 + t * 2.9); }
    vec3 tint(float f) {
      f = fract(f) * 7.0;
      vec3 a = vec3(1.0, 0.604, 0.235), b = vec3(1.0, 0.369, 0.541), c = vec3(0.769, 0.42, 1.0), d = vec3(0.357, 0.549, 1.0), e = vec3(0.212, 0.82, 0.902), g = vec3(0.486, 0.549, 1.0), h = vec3(1.0, 0.435, 0.69);
      if (f < 1.0) return mix(a, b, f);
      if (f < 2.0) return mix(b, c, f - 1.0);
      if (f < 3.0) return mix(c, d, f - 2.0);
      if (f < 4.0) return mix(d, e, f - 3.0);
      if (f < 5.0) return mix(e, g, f - 4.0);
      if (f < 6.0) return mix(g, h, f - 5.0);
      return mix(h, a, f - 6.0);
    }
    float band(vec4 far, vec4 w, float base, float blur, float am) {
      vec4 q = (base * (1.0 + am * w) - far) / blur;
      return 1.0 - (1.0 - soft(q.x)) * (1.0 - soft(q.y)) * (1.0 - soft(q.z)) * (1.0 - soft(q.w));
    }
    float dot2(vec2 p, vec2 c, float r) {
      float q = length(p - c) / r;
      if (q >= 1.0) return 0.0;
      if (q < 0.25) return mix(1.0, 0.62, q * 4.0);
      if (q < 0.5) return mix(0.62, 0.28, q * 4.0 - 1.0);
      if (q < 0.75) return mix(0.28, 0.08, q * 4.0 - 2.0);
      return mix(0.08, 0.0, q * 4.0 - 3.0);
    }
    vec2 along(float s, float side) {
      float half_ = side > 0.0 ? size.x - ox : ox;
      if (s < half_) return vec2(ox + side * s, 0.0);
      s -= half_;
      float x = side > 0.0 ? size.x : 0.0;
      if (s < size.y) return vec2(x, s);
      return vec2(x - side * (s - size.y), size.y);
    }
    vec4 over(vec4 under, vec3 c, float a) { return vec4(c * a, a) + under * (1.0 - a); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 p = vec2(gl_FragCoord.x, size.y * scale - gl_FragCoord.y) / scale;
      vec4 far = vec4(p.y, size.x - p.x, size.y - p.y, p.x); // arriba, derecha, abajo, izquierda
      float L = 2.0 * (size.x + size.y), sl = size.x * 2.0 + size.y + (size.y - p.y);
      vec4 w = vec4(wave(p.x), wave(size.x + p.y), wave(size.x + size.y + size.x - p.x), mix(wave(sl), wave(sl - L), smoothstep(0.0, 1.0, (sl - L + 240.0) / 240.0)));
      vec2 q = p - size * 0.5;
      vec3 c = mix(tint((atan(q.y, q.x) - t * 0.9) / TAU), vec3(1.0, 0.694, 0.235), amber);
      vec4 o = vec4(0.0);
      o = over(o, c, band(far, w, 20.0, 26.0, 1.0) * 0.75 * power);
      o = over(o, c, band(far, w, 9.0, 8.0, 1.0) * 0.8 * power);
      o = over(o, mix(c, vec3(1.0), 0.45), band(far, w, 2.2, 1.1, 0.35) * power);
      if (reveal < 1.0) {
        // por dónde va: cada lado se recorre desde la isla
        float side = p.x > ox ? 1.0 : -1.0, half_ = side > 0.0 ? size.x - ox : ox, whole = half_ + size.y + size.x * 0.5;
        // …y al doblar cada esquina no hay salto entre un lado y el siguiente
        float flank = side > 0.0 ? far.y : far.w, up = 1.0 - step(size.y * 0.5, p.y), rim = up > 0.5 ? far.x : far.z;
        float a1 = flank >= rim ? 1.0 : smoothstep(0.0, 1.0, 1.0 - rim / 220.0), b1 = rim >= flank ? 1.0 : smoothstep(0.0, 1.0, 1.0 - flank / 220.0);
        float s = up > 0.5 ? half_ - flank * a1 + rim * b1 : half_ + size.y + flank * a1 - rim * b1;
        float front = reveal * (whole + 140.0) - 60.0;
        o *= mix(soft((front - s) / 52.0), 1.0, smoothstep(0.94, 1.0, reveal));
        if (sweep > 0.0) for (int j = 0; j < 14; j++) {
          float b = front - float(j) * 16.0;
          if (b < 0.0 || b > whole) continue;
          float f = 1.0 - float(j) / 14.0;
          vec3 k = j < 2 || j >= 14 ? vec3(1.0) : j < 4 ? vec3(1.0, 0.604, 0.235) : j < 8 ? vec3(1.0, 0.369, 0.541) : j < 12 ? vec3(0.702, 0.42, 1.0) : vec3(0.357, 0.549, 1.0);
          float a = dot2(p, along(b, side), 70.0 * f + 12.0) * 0.22 * f * sweep;
          o = vec4(o.rgb + k * a, o.a + a * (1.0 - o.a));
        }
      }
      o = clamp(o + (hash(gl_FragCoord.xy) - 0.5) / 255.0 * step(0.004, o.a), 0.0, 1.0); // sin escalones de color
      gl_FragColor = vec4(min(o.rgb, vec3(1.0)), o.a);
    }`;
  let gl = null, U = null;

  function initGl() {
    gl = luz.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) return false;
    const make = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) || 'sombreador');
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, make(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, make(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program); gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const spot = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(spot);
    gl.vertexAttribPointer(spot, 2, gl.FLOAT, false, 0, 0);
    U = Object.fromEntries(['size', 'scale', 't', 'reveal', 'sweep', 'amber', 'power', 'ox'].map((k) => [k, gl.getUniformLocation(program, k)]));
    gl.enable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    return true;
  }

  function drawLight() {
    const k = lightTo ? drain(light) : smooth(light);
    if (!gl) {
      document.body.style.setProperty('--luz', String(k * seen * 0.8));
      document.body.style.setProperty('--luz-a', amber > 0.5 ? '#ffb13c' : '#ff6a7e');
      document.body.style.setProperty('--luz-b', amber > 0.5 ? '#ff9a3c' : '#a66bff');
      return;
    }
    const pw = luz.width, ph = luz.height, b = Math.min(Math.ceil(BAND * dpr), Math.floor(ph / 2));
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, pw, ph);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (k <= 0.002) return;
    gl.enable(gl.SCISSOR_TEST);
    gl.uniform2f(U.size, W, H); gl.uniform1f(U.scale, dpr); gl.uniform1f(U.t, still ? 0 : t); gl.uniform1f(U.ox, originX);
    gl.uniform1f(U.reveal, still ? 1 : k); gl.uniform1f(U.sweep, lightTo && !still && light < 1 ? 1 : 0);
    gl.uniform1f(U.amber, amber); gl.uniform1f(U.power, (0.92 + (still ? 0 : 0.08 * Math.sin(t * 2.1))) * seen * (still ? k : 1));
    for (const [x, y, w, h] of [[0, ph - b, pw, b], [0, 0, pw, b], [0, b, b, ph - 2 * b], [pw - b, b, b, ph - 2 * b]]) {
      gl.scissor(x, y, w, h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  // ---------------------------------------------------------------------------
  //  Alrededor del cursor
  // ---------------------------------------------------------------------------
  const board = document.getElementById('mouse');
  const c = board.getContext('2d');
  const pill = (x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
  function glow(x, y, r, [R, G, B], a) {
    if (a <= 0.004) return;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    for (const [s, k] of [[0, 1], [0.25, 0.62], [0.5, 0.28], [0.75, 0.08], [1, 0]]) g.addColorStop(s, `rgba(${R},${G},${B},${a * k})`);
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function drawPointer() {
    if (dirty) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(dirty[0], dirty[1], dirty[2], dirty[3]); dirty = null; }
    const k = smooth(own), ring = click ? t - click.t : 9;
    if (!at || (k <= 0 && ring > 0.62)) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.lineCap = 'round';
    const xs = [at[0], at[0] + 100], ys = [at[1], at[1] + 60];
    if (k > 0) {
      const [x, y] = at;
      c.save(); c.globalAlpha = k;
      const path = still ? [] : [...trail, [x, y, t]]; // la última raya llega hasta la flecha
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i], n = path[i + 1], f = clamp(1 - (t - n[2]) / TRAIL_S);
        xs.push(a[0]); ys.push(a[1]);
        if (Math.hypot(a[0] - n[0], a[1] - n[1]) < 0.4 || f <= 0) continue;
        c.globalAlpha = k * 0.5 * f * f; c.lineWidth = 1 + 7 * f * f; c.strokeStyle = TRAIL[Math.min(4, Math.floor((1 - f) * 5))];
        c.beginPath(); c.moveTo(a[0] + 5, a[1] + 8); c.lineTo(n[0] + 5, n[1] + 8); c.stroke();
      }
      c.globalAlpha = k;
      glow(x + 7, y + 11, 40 + 6 * (0.5 + 0.5 * Math.sin((still ? 0 : t) * 2.6)), [255, 120, 110], 0.3);
      c.restore();
      const [lx, ly] = label || [x + LABEL_AT[0], y + LABEL_AT[1]], q = 0.6 + 0.4 * easeOut(k);
      c.save(); c.globalAlpha = smooth(k); c.translate(lx, ly); c.scale(q, q);
      c.font = '650 12px Inter'; const w = c.measureText(name).width + 20;
      xs.push(lx - 14, lx + w + 14); ys.push(ly - 12, ly + 42);
      c.shadowColor = 'rgba(0,0,0,0.3)'; c.shadowBlur = 10 * dpr; c.shadowOffsetY = 3 * dpr;
      const g = c.createLinearGradient(0, 0, w, 24), ink = TINTS[name] || TINTS.Claude;
      g.addColorStop(0, ink[0]); g.addColorStop(1, ink[1]);
      c.fillStyle = g; pill(0, 0, w, 24, 12); c.fill();
      c.shadowColor = 'transparent'; c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(name, w / 2, 12.5);
      c.restore();
    }
    if (ring <= 0.62) {
      const { x, y } = click;
      for (const [d, r, a] of [[0, 34, 0.85], [0.1, 52, 0.5]]) {
        const q = (ring - d) / 0.5;
        if (q <= 0 || q >= 1) continue;
        c.globalAlpha = a * (1 - q); c.lineWidth = 2.6 * (1 - q) + 0.4; c.strokeStyle = q < 0.5 ? '#FF7E70' : '#B36BFF';
        c.beginPath(); c.arc(x + 1, y + 1, 4 + r * easeOut(q), 0, 7); c.stroke();
      }
      c.globalAlpha = 1;
      glow(x, y, 40, [255, 170, 130], 0.55 * (1 - clamp(ring / 0.35)));
      xs.push(x); ys.push(y);
    }
    const m = 62, x0 = Math.min(...xs) - m, y0 = Math.min(...ys) - m;
    dirty = [Math.floor(x0 * dpr), Math.floor(y0 * dpr), Math.ceil((Math.max(...xs) + m - x0) * dpr) + 2, Math.ceil((Math.max(...ys) + m - y0) * dpr) + 2];
  }

  // ---------------------------------------------------------------------------
  //  El reloj
  // ---------------------------------------------------------------------------
  const toward = (x, to, step) => (to > x ? Math.min(to, x + step) : Math.max(to, x - step));
  let lightAt = 0;

  /** ¿Algo va deprisa? Con la luz quieta bastan 30 cuadros por segundo. */
  const busy = () => light !== lightTo || own !== ownTo || Math.abs(amber - amberTo) > 0.01 || trail.length > 1 || (click && t - click.t < 0.7) || (label && at && Math.hypot(label[0] - at[0] - LABEL_AT[0], label[1] - at[1] - LABEL_AT[1]) > 0.2);

  function step(dt) {
    t += dt;
    light = still ? toward(light, lightTo, dt / 0.25) : toward(light, lightTo, dt / (lightTo > light ? IN_S : OUT_S));
    own = still ? ownTo : toward(own, ownTo, dt / CURSOR_S);
    const ease = 1 - Math.exp(-dt * 5);
    amber += (amberTo - amber) * ease;
    seen += ((amberTo ? 0.8 : 1) - seen) * ease;
    if (!at) return;
    while (trail.length && t - trail[0][2] > TRAIL_S) trail.shift();
    const go = [at[0] + LABEL_AT[0], at[1] + LABEL_AT[1]];
    if (!label || still || own <= 0) { label = go; speed = [0, 0]; return; }
    for (let left = dt; left > 0; left -= 1 / 120) { // muelle en pasos cortos: igual a 30 que a 144 Hz
      const h = Math.min(left, 1 / 120);
      for (const i of [0, 1]) { speed[i] += ((go[i] - label[i]) * 190 - speed[i] * 21) * h; label[i] += speed[i] * h; }
    }
  }

  function frame(now) {
    raf = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    every += (dt - every) * 0.2;
    if (seenAt) at = tip(now);
    step(dt);
    if (busy() || now - lightAt >= 30) { lightAt = now; drawLight(); }
    drawPointer();
    if (!lightTo && light <= 0 && own <= 0 && shown) { shown = false; window.michiPc.gone(); }
    next();
  }
  function next() {
    if (raf || timer) return;
    if (busy()) { raf = requestAnimationFrame(frame); return; }
    if (light <= 0 && !lightTo) { last = 0; return; }
    if (still) { last = 0; return; }
    timer = setTimeout(() => { timer = 0; if (!raf) raf = requestAnimationFrame(frame); }, 22);
  }
  function wake() {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function resize() {
    W = innerWidth; H = innerHeight; dpr = devicePixelRatio || 1;
    for (const el of [luz, board]) { el.width = Math.round(W * dpr); el.height = Math.round(H * dpr); }
    dirty = null;
    wake();
  }

  /** Lo que manda main: { light, amber, own, name, still, originX } (solo lo que cambia). */
  window.michiPc.onState((s) => {
    if ('still' in s) still = s.still ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof s.name === 'string') name = s.name;
    if (Number.isFinite(s.originX)) originX = clamp(s.originX, 1, W - 1);
    if (typeof s.light === 'boolean') { lightTo = s.light ? 1 : 0; if (s.light) shown = true; else if (light <= 0) shown = true; }
    if (typeof s.amber === 'boolean') amberTo = s.amber ? 0.94 : 0;
    if (typeof s.own === 'boolean') { if (s.own && !ownTo) { trail = []; label = null; pace = [0, 0]; } ownTo = s.own ? 1 : 0; }
    wake();
  });
  window.michiPc.onPointer((x, y) => {
    if (seenAt && seenAt[0] === x && seenAt[1] === y) return;
    const now = performance.now(), gap = seenAt ? (now - seenAt[2]) / 1000 : 1;
    if (gap > 0.1) pace = [0, 0]; // arranca de quieto
    else if (gap > 0.002) for (const i of [0, 1]) pace[i] += (([x, y][i] - seenAt[i]) / gap - pace[i]) * 0.5;
    seenAt = [x, y, now];
    if (!at) at = [x, y];
    if (ownTo) trail.push([x, y, t]);
    if (trail.length > 40) trail.shift();
    wake();
  });
  window.michiPc.onClick((x, y) => { click = { x, y, t }; at = at || [x, y]; wake(); });

  addEventListener('resize', resize);
  luz.addEventListener('webglcontextlost', (event) => event.preventDefault());
  luz.addEventListener('webglcontextrestored', () => { try { initGl(); } catch { gl = null; document.body.classList.add('simple'); } wake(); });
  try { if (!initGl()) document.body.classList.add('simple'); } catch { gl = null; document.body.classList.add('simple'); }
  resize();
  document.fonts.load('650 12px Inter').catch(() => {}).finally(() => window.michiPc.ready());
})();
