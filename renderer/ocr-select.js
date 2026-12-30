// =============================================================================
//  renderer/ocr-select.js — Pantalla de «Copiar texto» (un monitor)
// -----------------------------------------------------------------------------
//  Al pulsar (diseño A, «Una luz»), la pantalla congelada baja un poco su luz y
//  una sola luz ancha baja al ritmo real del lector (por franjas), sin correr ni
//  adelantarse: cada bloque de texto se aclara entero cuando la luz lo pasa y el
//  lector ya lo leyó. La píldora de la isla dice «Escaneando tu pantalla» y cuenta.
//  Después se elige como siempre:
//    clic en texto        → el bloque entero (párrafo, tabla o código)
//    Mayús + clic         → añade o quita un bloque
//    arrastrar sobre texto → palabras, en orden de lectura
//    arrastrar fuera / Zona → un recuadro: todo lo que quede dentro
//    Enter o Ctrl+C copia · Ctrl+A todo · Esc o clic derecho sale
//  Al copiar, las formas azules de lo elegido se juntan en una sola gota de luz que
//  entra en la isla, y la isla se abre en su tarjeta. El texto se queda en su sitio
//  (es copiar, no cortar). Con «reducir movimiento», sin luz que baja: solo fundidos.
// =============================================================================

'use strict';

(() => {
  const api = window.michiOcr;
  const M = window.MichiIsla || null;
  const Hh = M && M.H;
  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const shot = $('shot'), band = $('band');
  const canvas = $('fx'), ctx = canvas.getContext('2d');
  const pillCv = $('pill'), pctx = pillCv.getContext('2d');
  const status = $('status'), bar = $('bar'), count = $('count'), sizeTag = $('size');
  const GLOW = ['#ff9a3c', '#ff5e8a', '#b36bff', '#5b8cff', '#36d1e6'];
  const acc = (a) => `rgba(91,140,255,${a})`; // el azul de Michi para lo leído y lo elegido
  const MIN_SWEEP = 0.9; // s: la luz nunca cruza la pantalla más rápido que esto
  const AHEAD = 0.35;    // cuánto de la franja siguiente puede adelantarse la luz a lo ya leído
  const FONT = 'Inter, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif';
  // la píldora mide lo mismo que en renderer/ocr-select.js de main (SCAN_PILL): la isla sale de ella
  const REST = { w: 176, h: 36, r: 18 }, PILL = { w: 372, h: 46, r: 23 };
  const SLOW_AFTER = 2.5; // s: «Casi listo…»
  const EMPTY_CLOSE = 1800; // ms: sin texto, se cierra solo

  let data = null;            // { words, lines, blocks }
  let byLine = [];            // líneas con su aparición
  let partial = [];           // renglones que ya leyó mientras sigue leyendo
  let order = [];             // palabras en orden de lectura
  let selected = new Set();
  let base = new Set();       // selección al empezar a arrastrar
  let drag = null;            // { x, y, word, moved, zone }
  let zoneMode = false;
  let zone = null;            // { x0, y0, x1, y1 }
  let hoverBlock = -1;
  let dpr = 1, W = 0, H = 0;
  let otherTotal = 0;
  let still = false;          // reducir movimiento
  let pillSpot = null;        // { x, y, k } donde va la píldora (solo en la pantalla de la isla)
  let flight = null;          // { at, items, action }
  let shapesPrev = null;      // al llegar los bloques definitivos, las formas de antes se funden
  let pendingTop = Infinity;  // el renglón leído más alto que la luz aún no pasó
  let leaving = 0;            // al cerrar: la luz vuelve a la isla

  // la luz que baja: hasta dónde va (frontier) y dónde está (beam), en puntos
  // v: a qué velocidad va ahora (cambia suave: nunca se para de golpe ni salta); lastT: hora del lector
  // step/took: lo que mide y tarda una franja (para que la luz siga avanzando despacio por la franja que el
  // lector está leyendo, en vez de pararse a esperarla)
  const scan = { started: 0, frontier: 0, beam: -40, speed: 0, v: 0, lastDone: 0, lastAt: 0, lastT: 0, step: 0, took: 0.9, firstFrac: 0.3, finished: 0, failed: 0 };
  const BRAKE = 2400; // px/s²: cómo frena la luz al llegar a lo que el lector aún no leyó (sin pararse en seco)

  // ---------- tamaño ----------
  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    placePill();
    draw();
  }
  window.addEventListener('resize', resize);

  // ---------- datos ----------
  // la pantalla congelada llega tal cual (BGRA) y se pinta en su lienzo; sin pasar por PNG
  function paintShot(init) {
    const w = init.bw | 0, h = init.bh | 0, src = init.bitmap;
    if (src && w > 0 && h > 0 && src.byteLength >= w * h * 4) {
      shot.width = w; shot.height = h;
      const img = new ImageData(w, h);
      const from = new Uint32Array(src.buffer, src.byteOffset, w * h), to = new Uint32Array(img.data.buffer);
      // BGRA → RGBA (cambia el rojo por el azul) y opaca
      for (let i = 0; i < from.length; i++) { const v = from[i]; to[i] = (v & 0x0000ff00) | ((v & 0xff) << 16) | ((v >>> 16) & 0xff) | 0xff000000; }
      shot.getContext('2d').putImageData(img, 0, 0);
      return Promise.resolve();
    }
    if (!init.image) return Promise.resolve();
    // por si llega como imagen (pruebas o una versión vieja)
    const im = new Image(); im.src = init.image;
    return im.decode().then(() => { shot.width = im.naturalWidth; shot.height = im.naturalHeight; shot.getContext('2d').drawImage(im, 0, 0); });
  }

  api.onInit((init) => {
    body.dataset.main = init.main ? 'true' : 'false';
    pillSpot = init.pill && Hh ? init.pill : null;
    const sys = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    still = init.animations === 'off' || (init.animations !== 'always' && Boolean(sys));
    body.classList.toggle('still', still);
    // sin tarjeta gráfica: versión ligera (y la luz salta por franjas, cada cuadro movido le cuesta al procesador)
    if (init.lite) body.classList.add('lite', 'soft');
    if (init.fx) body.dataset.fx = init.fx; // pruebas: siempre la versión completa
    scan.firstFrac = Number.isFinite(init.firstStrip) ? init.firstStrip : 0.3;
    paintShot(init).catch(() => {}).finally(() => {
      body.classList.add('ready');
      body.dataset.phase = 'reading';
      resize();
      pill.openAt = performance.now();
      setLabel('Escaneando tu pantalla', { shimmer: true });
      startPill();
      loop();
      // la ventana se muestra cuando ya tiene la pantalla pintada: sin un destello negro al abrir
      requestAnimationFrame(() => requestAnimationFrame(() => api.painted()));
    });
  });

  // la ventana ya se ve: la píldora crece desde la isla a partir de ahora (antes crecía sin verse)
  api.onShown?.(() => { if (!still && !data) { pill.openAt = performance.now(); pill.dirty = true; startPill(); } });

  // el lector empezó con esta pantalla: la luz baja hasta el final de su primera franja
  api.onReading?.((msg) => {
    const now = performance.now();
    scan.started = now; scan.lastAt = now; scan.lastDone = 0; scan.lastT = Number.isFinite(msg?.t) ? msg.t : 0;
    scan.frontier = H * scan.firstFrac * AHEAD; scan.step = H * scan.firstFrac; scan.took = 0.9;
    scan.speed = Math.min(scan.frontier / 0.55, maxSpeed()); // la primera franja tarda un poco más (arranca el lector)
    body.classList.add('reading');
    startBeam();
  });

  // mientras lee, cada franja manda sus renglones y hasta dónde llegó
  api.onPartial((msg) => {
    if (data) return;
    const boxes = Array.isArray(msg) ? msg : (msg?.lines || []);
    const done = Array.isArray(msg) ? null : msg?.done;
    const now = performance.now();
    if (!scan.started) { scan.started = now; scan.lastAt = now; body.classList.add('reading'); startBeam(); }
    const y0 = scan.lastDone * H;
    if (Number.isFinite(done)) {
      // la franja siguiente mide lo mismo: la luz sigue bajando a la velocidad del lector (con la hora del
      // lector: lo que llegó junto mientras la pantalla se abría no parece instantáneo)
      const t = Number.isFinite(msg?.t) ? msg.t : null;
      const took = Math.max(0.12, (t != null ? t - scan.lastT : now - scan.lastAt) / 1000), step = (done - scan.lastDone) * H;
      const pace = step > 0 ? step / took : scan.speed;
      // el paso se promedia con el anterior: una franja con más texto no hace que la luz dé tirones
      scan.speed = Math.min(scan.lastDone > 0 && scan.speed ? (scan.speed + pace) / 2 : pace, maxSpeed());
      scan.lastDone = done; scan.lastAt = now; if (t != null) scan.lastT = t;
      if (step > 0) { scan.step = step; scan.took = took; }
      // la luz solo se adelanta un poco a lo leído; si el lector tarda, frena suave y espera ahí respirando
      scan.frontier = done >= 0.999 ? H : Math.min(H, done * H + step * AHEAD);
    }
    // cada renglón se enciende al llegar, en cascada de arriba abajo dentro de su franja
    const span = Math.max(1, (Number.isFinite(done) ? done * H : H) - y0);
    boxes.forEach((b) => partial.push({ ...b, at: now + (still ? 0 : 220 * Math.max(0, Math.min(1, (b.y0 - y0) / span))), litAt: 0 }));
    groupPartial();
    found = partial.length;
    pill.dirty = true;
    loop();
  });

  api.onLines((d) => {
    data = d;
    const now = performance.now();
    const seen = (l) => partial.find(p => Math.abs(p.x0 - l.x0) < 3 && Math.abs(p.y0 - l.y0) < 3 && Math.abs(p.x1 - l.x1) < 3);
    // las formas de la lectura se funden con las de los bloques definitivos (una tabla pasa a ser una sola)
    shapesPrev = partial.length && !still ? { at: now, boxes: shapesNow(now) } : null;
    byLine = d.lines.map(l => { const p = seen(l); return { ...l, at: p?.at ?? now + (still ? 0 : 60), litAt: p?.litAt || 0 }; });
    partial = [];
    order = d.blocks.flatMap(b => b.words);
    found = d.lines.length;
    body.dataset.phase = 'ready';
    // la luz termina su recorrido a su paso (sin correr): lo de abajo se aclara cuando ella pasa
    scan.frontier = H + 60; scan.speed = maxSpeed();
    scan.finished = now;
    if (still) { body.classList.remove('reading', 'waiting'); body.classList.add('read'); }
    startBeam();
    if (!d.words.length) {
      setLabel('No encontré texto en la pantalla', { dot: '#FF9F0A' });
      if (pillSpot) setTimeout(() => { if (!flight && !leaving) api.cancel(); }, EMPTY_CLOSE);
    } else {
      setLabel('Listo', { check: true, right: `${found} ${found === 1 ? 'línea' : 'líneas'}` });
      setTimeout(() => { if (!flight && !leaving && !zoneMode) setLabel('Elige qué copiar', { right: 'Esc para salir' }); }, 900);
    }
    loop();
  });

  // el lector preciso falló: la isla lo dice y luego sale el selector de Windows
  api.onFailed?.(() => {
    scan.failed = performance.now();
    body.classList.remove('reading', 'waiting');
    body.classList.add('leaving');
    setLabel('Uso el lector de Windows', { dot: '#FF9F0A' });
  });

  // Esc, clic derecho o el atajo otra vez: la luz vuelve a la isla
  api.onClosing?.(() => {
    if (leaving) return;
    leaving = performance.now();
    body.classList.add('leaving');
    bar.classList.remove('show');
    startPill();
  });

  api.onSelection((s) => { otherTotal = Math.max(0, (s.total || 0)); updateBar(); });

  // ---------- ayudas ----------
  const inflate = (b, p) => ({ x0: b.x0 - p, y0: b.y0 - p, x1: b.x1 + p, y1: b.y1 + p });
  const inside = (b, x, y) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (t) => { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); };
  const eio = (x) => { x = clamp(x, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const spring = (x) => (x <= 0 ? 0 : 1 - Math.exp(-7 * x) * Math.cos(6 * x));
  let found = 0;

  function wordAt(x, y) {
    if (!data) return -1;
    for (const w of data.words) if (inside(inflate(w, 3), x, y)) return w.id;
    // entre dos palabras del mismo renglón cuenta la más cercana
    for (const l of data.lines) {
      if (!inside(inflate(l, 2), x, y) || !l.words.length) continue;
      let best = l.words[0], d = Infinity;
      for (const id of l.words) { const w = data.words[id]; const dd = Math.abs((w.x0 + w.x1) / 2 - x); if (dd < d) { d = dd; best = id; } }
      return best;
    }
    return -1;
  }

  function nearestWord(x, y) {
    let best = -1, d = Infinity;
    for (const w of data.words) {
      const dx = x < w.x0 ? w.x0 - x : x > w.x1 ? x - w.x1 : 0;
      const dy = y < w.y0 ? w.y0 - y : y > w.y1 ? y - w.y1 : 0;
      const dd = dx * dx + dy * dy * 4;
      if (dd < d) { d = dd; best = w.id; }
    }
    return best;
  }

  function between(a, b) {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    if (ia < 0 || ib < 0) return [];
    return order.slice(Math.min(ia, ib), Math.max(ia, ib) + 1);
  }

  function inRect(r) {
    const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1), y0 = Math.min(r.y0, r.y1), y1 = Math.max(r.y0, r.y1);
    return data.words.filter(w => { const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2; return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1; }).map(w => w.id);
  }

  function setSelection(ids) {
    selected = new Set(ids);
    api.select([...selected]);
    updateBar();
    draw();
  }

  function fullBlocks() {
    return data ? data.blocks.filter(b => b.words.length && b.words.every(id => selected.has(id))) : [];
  }

  // ---------- barra ----------
  function selectionHull() {
    let h = null;
    for (const id of selected) {
      const w = data.words[id];
      h = h ? { x0: Math.min(h.x0, w.x0), y0: Math.min(h.y0, w.y0), x1: Math.max(h.x1, w.x1), y1: Math.max(h.y1, w.y1) } : { ...w };
    }
    return h;
  }

  function updateBar() {
    const n = selected.size;
    if (!n || !data || flight || leaving) { bar.classList.remove('show'); if (!zoneMode) bar.hidden = true; return; }
    const blocksFull = fullBlocks();
    const label = blocksFull.length && blocksFull.reduce((s, b) => s + b.words.length, 0) === n
      ? `${blocksFull.length} ${blocksFull.length === 1 ? 'bloque' : 'bloques'}`
      : `${n} ${n === 1 ? 'palabra' : 'palabras'}`;
    count.textContent = otherTotal ? `${label} + otra pantalla` : label;
    bar.hidden = false;
    const { x, y } = barSpot(selectionHull(), bar.offsetWidth || 420, bar.offsetHeight || 52);
    bar.style.left = `${Math.round(x)}px`; bar.style.top = `${Math.round(y)}px`;
    requestAnimationFrame(() => bar.classList.add('show'));
  }

  // La barra va justo debajo de lo elegido, centrada con ello (como en el borrador), en el primer hueco que no
  // tape otro texto (para poder seguir eligiendo con Mayús + clic). Si no hay hueco cerca, arriba de lo
  // elegido; y si la pantalla está llena de texto, pegada debajo (o encima) de lo elegido aunque tape algo.
  // Nunca tapa lo elegido, la píldora de la isla ni se sale de la pantalla.
  const BAR_REACH = 360; // px: hasta dónde busca un hueco por debajo o por encima
  function barSpot(h, bw, bh) {
    const x = Math.min(W - bw - 16, Math.max(16, (h.x0 + h.x1) / 2 - bw / 2));
    const pillBox = pillSpot ? { x0: pillSpot.x - 230 * pillSpot.k, y0: 0, x1: pillSpot.x + 230 * pillSpot.k, y1: pillSpot.y + 60 * pillSpot.k } : null;
    const fits = (y) => y >= 12 && y + bh <= H - 12
      && !(pillBox && x + bw > pillBox.x0 && x < pillBox.x1 && y < pillBox.y1);
    const hits = (y) => (data ? data.lines : []).some(l => !l.words.every(id => selected.has(id))
      && l.x1 + 4 > x && l.x0 - 4 < x + bw && l.y1 + 4 > y && l.y0 - 4 < y + bh);
    const below = h.y1 + 14, above = h.y0 - bh - 14;
    for (let d = 0; d <= BAR_REACH; d += 4) if (fits(below + d) && !hits(below + d)) return { x, y: below + d };
    for (let d = 0; d <= BAR_REACH; d += 4) if (fits(above - d) && !hits(above - d)) return { x, y: above - d };
    // pantalla llena de texto: junto a lo elegido de todos modos
    if (fits(below)) return { x, y: below };
    if (fits(above)) return { x, y: above };
    return { x, y: Math.min(H - bh - 16, Math.max(16, h.y1 - bh - 8)) }; // lo elegido ocupa toda la pantalla
  }

  function setZoneMode(on) {
    zoneMode = on;
    $('b-zone').setAttribute('aria-pressed', on ? 'true' : 'false');
    body.classList.toggle('zone-mode', on);
    if (data) setLabel(on ? 'Arrastra para marcar una zona' : 'Elige qué copiar', { right: 'Esc para salir' });
  }

  $('b-copy').addEventListener('click', () => finish('copy'));
  $('b-translate').addEventListener('click', () => finish('translate'));
  $('b-ask').addEventListener('click', () => finish('ask'));
  $('b-zone').addEventListener('click', () => { setZoneMode(!zoneMode); });
  bar.addEventListener('mousedown', (e) => e.stopPropagation());

  // Copiar / Traducir / Preguntar: lo elegido se junta en una gota de luz que entra en la isla, y luego sigue
  function finish(action, zoneBox = null) {
    if ((!selected.size && !otherTotal && !zoneBox) || flight || leaving) return;
    // una zona sin texto viaja entera (Michi te ofrece contarte qué se ve)
    const items = zoneBox ? [{ box: zoneBox, r: 10 }] : flightItems();
    if (still || !items.length || !pillSpot) { api.done(action, zoneBox); return; }
    // el punto donde todo se junta: el centro de lo elegido, un poco más arriba
    let ax = 0, ay = 0, aw = 0;
    for (const it of items) { const a = (it.box.x1 - it.box.x0) * (it.box.y1 - it.box.y0); ax += a * (it.box.x0 + it.box.x1) / 2; ay += a * (it.box.y0 + it.box.y1) / 2; aw += a; }
    const k = pillSpot.k || 1;
    const gather = { x: ax / aw, y: Math.max(pillSpot.y + 120 * k, ay / aw - 24), w: 120 * k, h: 14 * k };
    flight = { at: performance.now(), items, gather, action, zone: zoneBox, sent: false };
    bar.classList.remove('show');
    body.classList.add('copying');
    setLabel('Copiando', {});
    startPill();
    loop();
  }

  // lo que viaja: la forma de cada bloque entero elegido y, si se eligieron palabras sueltas, cada tramo
  function flightItems() {
    if (!data) return [];
    const out = [];
    const full = fullBlocks(), inFull = new Set(full.map(b => b.id));
    for (const bl of full) { const box = inflate(bl, 9); out.push({ box, r: radius(box) }); }
    for (const l of data.lines) {
      if (inFull.has(data.words[l.words[0]]?.block)) continue;
      let run = null;
      const flush = () => { if (run) { out.push({ box: { x0: run.x0 - 3, y0: l.y0 + 1, x1: run.x1 + 3, y1: l.y1 - 1 }, r: 5 }); run = null; } };
      for (const id of l.words) {
        if (!selected.has(id)) { flush(); continue; }
        const w = data.words[id];
        run = run ? { x0: run.x0, x1: w.x1 } : { x0: w.x0, x1: w.x1 };
      }
      flush();
    }
    return out.slice(0, 80);
  }

  // ---------- ratón ----------
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 2 || flight || leaving) return;
    if (!data) { drag = { x: e.clientX, y: e.clientY, word: -1, moved: false, zone: true }; return; }
    const word = zoneMode ? -1 : wordAt(e.clientX, e.clientY);
    base = e.shiftKey ? new Set(selected) : new Set();
    drag = { x: e.clientX, y: e.clientY, word, moved: false, zone: word < 0, shift: e.shiftKey };
  });

  window.addEventListener('mousemove', (e) => {
    const x = e.clientX, y = e.clientY;
    if (!drag) {
      if (!data) return;
      const w = zoneMode ? -1 : wordAt(x, y);
      body.classList.toggle('over-word', w >= 0);
      const hb = w >= 0 ? data.words[w].block : -1;
      if (hb !== hoverBlock) { hoverBlock = hb; draw(); }
      return;
    }
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 4) return;
    drag.moved = true;
    if (drag.zone) {
      zone = { x0: drag.x, y0: drag.y, x1: x, y1: y };
      if (data) { const ids = inRect(zone); selected = new Set([...base, ...ids]); }
      showSize();
    } else {
      let to = wordAt(x, y);
      if (to < 0) to = nearestWord(x, y);
      selected = new Set([...base, ...between(drag.word, to)]);
    }
    draw();
  });

  window.addEventListener('mouseup', (e) => {
    if (!drag || e.button === 2) return;
    const d = drag; drag = null;
    if (!data) { zone = null; sizeTag.hidden = true; draw(); return; }
    if (d.moved) {
      const z = d.zone && zone ? { x0: Math.min(zone.x0, zone.x1), y0: Math.min(zone.y0, zone.y1), x1: Math.max(zone.x0, zone.x1), y1: Math.max(zone.y0, zone.y1) } : null;
      if (d.zone) { zone = null; sizeTag.hidden = true; }
      setSelection([...selected]);
      // una zona sin texto (una foto, un dibujo): va a la isla y Michi te ofrece contarte qué se ve
      if (d.zone && !selected.size) {
        if (z && z.x1 - z.x0 >= ZONE_MIN.w && z.y1 - z.y0 >= ZONE_MIN.h) finish('explain', z);
        else flashLabel('No hay texto en esa zona');
      }
      return;
    }
    if (d.word >= 0) {
      const block = data.blocks[data.words[d.word].block];
      const ids = block ? block.words : [d.word];
      if (d.shift) {
        const all = ids.every(id => selected.has(id));
        const next = new Set(selected);
        ids.forEach(id => (all ? next.delete(id) : next.add(id)));
        setSelection([...next]);
      } else {
        const same = ids.length === selected.size && ids.every(id => selected.has(id));
        setSelection(same ? [] : ids);
      }
    } else if (!d.shift) {
      setSelection([]);
    }
  });

  window.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!flight) api.cancel(); });

  function showSize() {
    const w = Math.abs(zone.x1 - zone.x0), h = Math.abs(zone.y1 - zone.y0);
    sizeTag.hidden = false;
    sizeTag.textContent = `${Math.round(w * dpr)} × ${Math.round(h * dpr)}`;
    const x = Math.max(zone.x0, zone.x1), y = Math.max(zone.y0, zone.y1);
    sizeTag.style.left = `${Math.min(W - 110, x - 90)}px`; sizeTag.style.top = `${Math.min(H - 30, y + 12)}px`;
  }

  const ZONE_MIN = { w: 48, h: 36 }; // más chica que esto es un arrastre sin querer
  let flashTimer = null;
  function flashLabel(text) {
    setLabel(text, { dot: '#FF9F0A' });
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { if (!flight && !leaving) setLabel(zoneMode ? 'Arrastra para marcar una zona' : 'Elige qué copiar', { right: 'Esc para salir' }); }, 1600);
  }

  // ---------- teclado ----------
  window.addEventListener('keydown', (e) => {
    if (flight) { e.preventDefault(); return; }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (drag) { drag = null; zone = null; sizeTag.hidden = true; selected = new Set(base); draw(); return; }
      api.cancel();
    } else if (e.key === 'Enter') {
      // sin nada elegido, Enter copia todo lo que hay en la pantalla
      e.preventDefault();
      if (!selected.size && data && !otherTotal) setSelection(order);
      finish('copy');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      e.preventDefault(); finish('copy');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault(); if (data) setSelection(order);
    }
  });

  // ---------- la luz que baja (va por el compositor: solo se mueve) ----------
  // Nunca corre (cruza la pantalla en MIN_SWEEP como mínimo) ni se adelanta a lo que el lector ya leyó.
  function maxSpeed() { return (H + 60) / MIN_SWEEP; }
  let beamRaf = 0, beamLast = 0;
  const frames = [];
  function beamDone() {
    if (!data) return;
    body.classList.remove('reading', 'waiting'); body.classList.add('read');
  }
  function startBeam() {
    if (beamRaf) return;
    if (still) { applyBeam(); return; }
    beamLast = performance.now();
    const step = (now) => {
      // PC justo (o sin tarjeta gráfica): la luz salta al borde de lo ya leído cuando llega cada franja,
      // sin moverse entre medias (cada cuadro movido le quitaría procesador al lector)
      if (body.classList.contains('soft')) {
        const y = data ? H + 60 : scan.lastDone * H;
        if (Math.abs(y - scan.beam) > 1) { scan.beam = y; applyBeam(); passed(); }
        if (scan.beam < H + 59 && !leaving && !scan.failed) beamRaf = requestAnimationFrame(step); else { beamRaf = 0; beamDone(); }
        beamLast = now;
        return;
      }
      const dt = Math.min(0.05, (now - beamLast) / 1000); beamLast = now;
      // PC justo: si los cuadros llegan tarde, se quita el filo de colores y la luz salta por franjas
      frames.push(dt); if (frames.length > 24) frames.shift();
      if (frames.length === 24 && body.dataset.fx !== 'full') {
        const slow = frames.filter(f => f > 0.034).length;
        if (slow > 12) body.classList.add('lite');
      }
      // mientras el lector lee la franja siguiente, la luz sigue entrando en ella despacio (sin pasar de su final):
      // así nunca se queda parada esperando ni salta cuando llega la franja
      // (cada vez más despacio si el lector tarda más de lo normal, pero sin pararse del todo)
      const into = data || scan.frontier >= H ? 0 : scan.step * (1 - AHEAD) * (1 - Math.exp(-(now - scan.lastAt) / 1000 / (1.1 * scan.took)));
      const target = Math.min(scan.frontier + into, H + 60);
      const gap = target - scan.beam;
      // a qué velocidad quiere ir: la del lector; si va muy por detrás de lo leído, un poco más (nunca salta);
      // y frena con tiempo para llegar al borde sin pararse en seco
      const behind = Math.max(0, (scan.lastDone * H - scan.beam) / Math.max(1, H));
      const want = Math.min(Math.min(scan.speed, maxSpeed()) * (1 + Math.min(0.8, behind * 4)), maxSpeed(), Math.sqrt(2 * BRAKE * Math.max(0, gap)));
      scan.v += (want - scan.v) * (1 - Math.exp(-dt / 0.18));
      if (gap > 0) scan.beam += Math.min(gap, Math.max(0, scan.v) * dt);
      body.classList.toggle('waiting', !data && gap <= 2 && Boolean(scan.started));
      applyBeam();
      passed();
      if (scan.beam < H + 59 && !leaving && !scan.failed) beamRaf = requestAnimationFrame(step);
      else { beamRaf = 0; beamDone(); }
    };
    beamRaf = requestAnimationFrame(step);
  }
  function applyBeam() {
    band.style.transform = `translateY(${Math.round(scan.beam) - 352}px)`;
  }
  // la luz acaba de pasar un renglón ya leído: su bloque se aclara (solo entonces se repinta el lienzo)
  function passed() {
    if (scan.beam >= pendingTop) loop();
  }

  // ---------- la píldora de la isla ----------
  const pill = { openAt: 0, labels: [], right: '', rightAt: 0, check: 0, raf: 0 };
  function placePill() {
    if (!pillSpot) { pillCv.hidden = true; return; }
    const k = pillSpot.k || 1, w = 760 * k, h = 140 * k;
    pillCv.hidden = false;
    pillCv.style.left = `${Math.round(pillSpot.x - w / 2)}px`;
    pillCv.style.top = `${Math.round(pillSpot.y - 40 * k)}px`;
    pillCv.style.width = `${Math.round(w)}px`; pillCv.style.height = `${Math.round(h)}px`;
    pillCv.width = Math.round(w * dpr); pillCv.height = Math.round(h * dpr);
  }
  // el texto de la isla: el nuevo entra cuando el viejo ya se fue (no se pisan)
  function setLabel(text, o = {}) {
    status.textContent = text;
    const now = performance.now();
    const cur = pill.labels[pill.labels.length - 1];
    if (cur && cur.text === text) { Object.assign(cur, o); return; }
    pill.labels = pill.labels.slice(-1);
    pill.labels.push({ text, at: now, ...o });
    pill.right = o.right || '';
    pill.check = o.check ? now : 0;
    pill.dirty = true;
    startPill();
  }
  function startPill() {
    if (pill.raf || !pillSpot || !Hh) return;
    // mientras lee, la píldora va a 15 cuadros; si el PC va justo, solo se repinta cuando cambia lo que
    // dice (el lector no pierde procesador por un brillo)
    let last = 0;
    const step = (now) => {
      const reading = !data && !flight && !leaving;
      const opening = now - pill.openAt < 650;
      if (reading && !opening) {
        const lite = body.classList.contains('lite');
        if ((lite && !pill.dirty) || (!lite && now - last < 66)) { pill.raf = requestAnimationFrame(step); return; }
      }
      last = now; pill.dirty = false;
      const keep = drawPill();
      pill.raf = keep ? requestAnimationFrame(step) : 0;
    };
    pill.raf = requestAnimationFrame(step);
  }
  function drawPill() {
    const now = performance.now(), t = now / 1000;
    Hh.setNow?.(t);
    const k = pillSpot.k || 1;
    pctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
    pctx.clearRect(0, 0, 760, 140);
    // de la forma de reposo a la píldora (y de vuelta al cerrar)
    const open = still ? 1 : spring((now - pill.openAt) / 550);
    const back = leaving ? (still ? 1 : sm((now - leaving) / 200)) : 0;
    const u = open * (1 - back);
    let w = REST.w + (PILL.w - REST.w) * u, h = REST.h + (PILL.h - REST.h) * u, r = REST.r + (PILL.r - REST.r) * clamp(u, 0, 1);
    // al recibir lo copiado, la isla «traga» un poco
    if (flight) { const g = Math.sin(clamp((now - flight.at - 540) / 300, 0, 1) * Math.PI) * 0.05; w *= 1 + g; h *= 1 + g * 0.6; }
    const b = { x: 380 - w / 2, y: 40, w, h };
    const reading = !data && !scan.failed && !leaving;
    // tarda más de lo normal (PC ocupado, pantalla 4K): lo dice, sin dejar de contar
    if (reading && scan.started && now - scan.started > SLOW_AFTER * 1000 && pill.labels[pill.labels.length - 1]?.text === 'Escaneando tu pantalla') setLabel('Casi listo…', { shimmer: true });
    const gk = leaving ? 1 - back : reading ? 1 : 0.55;
    if (gk > 0) Hh.assistantGlow(pctx, b, r, still ? 0.8 : t, gk, 1, reading ? 0.6 : 0);
    pctx.save(); pctx.shadowColor = 'rgba(0,0,0,0.35)'; pctx.shadowBlur = 18; pctx.shadowOffsetY = 6;
    M.squirclePath(pctx, b.x, b.y, b.w, b.h, r, 0.6); pctx.fillStyle = '#000'; pctx.fill(); pctx.restore();
    pctx.save(); M.squirclePath(pctx, b.x, b.y, b.w, b.h, r, 0.6); pctx.clip();
    // lo que dice entra mientras la píldora crece (antes se veía vacía casi un cuarto de segundo)
    pillContent(b, t, now, sm((now - pill.openAt) / 90) * (1 - back));
    pctx.restore();
    // sigue animando mientras lee o mientras algo se mueve; quieta, a ratos (Michi respira)
    if (reading || flight || (leaving && back < 1) || now - pill.openAt < 900) return true;
    if (pill.labels.some(l => now - l.at < 700) || (pill.check && now - pill.check < 900)) return true;
    // elegir: Michi y la luz siguen vivos, pero a 30 cuadros (menos trabajo)
    if (!still && !leaving) { setTimeout(startPill, 33); return false; }
    return false;
  }
  function pillContent(b, t, now, a) {
    if (a <= 0) return;
    pctx.save(); pctx.globalAlpha = a;
    const cy = b.y + b.h / 2, kx = b.x + 30;
    Hh.kitten(pctx, 'sentado', kx, cy + 1, 28, 0, { breathe: 0.6, look: still ? 0 : (Math.sin(t * 1.3) > 0 ? -1 : 1) });
    Hh.glasses(pctx, kx, cy + 1, 28, '#1c1c1f');
    if (!still) { const gl = Math.max(0, Math.sin(t * 2.4 + 0.6)); pctx.fillStyle = `rgba(255,255,255,${0.5 * gl})`; pctx.fillRect(kx - 4, cy - 6, 2, 1.5); }
    // lo que dice: el viejo se va y luego entra el nuevo
    const n = pill.labels.length;
    let labelEnd = 0;
    pill.labels.forEach((l, i) => {
      const last = i === n - 1;
      const fadeIn = n > 1 ? clamp((now - l.at - 120) / 130, 0, 1) : clamp((now - l.at) / 160, 0, 1);
      const nextAt = last ? Infinity : pill.labels[i + 1].at;
      const fadeOut = last ? 1 : 1 - clamp((now - nextAt) / 120, 0, 1);
      const k = (i === 0 && n === 1 && now - l.at > 160) ? 1 : fadeIn * fadeOut;
      if (k <= 0) return;
      pctx.save(); pctx.globalAlpha *= k;
      let x = b.x + 56;
      const dy = (1 - k) * 3;
      if (l.dot) { pctx.fillStyle = l.dot; pctx.beginPath(); pctx.arc(x + 5, cy + dy, 4, 0, Math.PI * 2); pctx.fill(); x += 16; }
      pctx.font = `600 14.5px ${FONT}`; pctx.textBaseline = 'middle'; pctx.textAlign = 'left';
      let label = l.text;
      if (l.shimmer && !still && !data && !body.classList.contains('lite')) {
        const w = pctx.measureText(label).width, p = ((t * 0.9) % 1.4) / 1.4, sx = x - 60 + (w + 120) * p;
        const g = pctx.createLinearGradient(sx - 60, 0, sx + 60, 0);
        g.addColorStop(0, 'rgba(255,255,255,0.62)'); g.addColorStop(0.5, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0.62)');
        pctx.fillStyle = g;
      } else pctx.fillStyle = '#fff';
      pctx.fillText(label, x, cy + dy);
      labelEnd = Math.max(labelEnd, x + pctx.measureText(label).width);
      pctx.restore();
    });
    const right = pill.right || (!data && found ? `${found} ${found === 1 ? 'línea' : 'líneas'}` : '');
    pctx.font = `500 13px ${FONT}`;
    // un texto largo («Arrastra para marcar una zona») no se monta encima del de la derecha
    if (right && labelEnd + 14 < b.x + b.w - 20 - pctx.measureText(right).width - (pill.check ? 22 : 0)) {
      pctx.textAlign = 'right'; pctx.textBaseline = 'middle'; pctx.fillStyle = 'rgba(255,255,255,0.5)';
      pctx.fillText(right, b.x + b.w - 20, cy);
      if (pill.check) {
        const ck = clamp((now - pill.check - 120) / 350, 0, 1);
        if (ck > 0) Hh.check(pctx, b.x + b.w - 20 - pctx.measureText(right).width - 16, cy, 7, '#30D158', ck);
      }
    }
    pctx.restore();
  }

  // ---------- dibujo de la pantalla ----------
  function rr(x0, y0, x1, y1, r) {
    const w = x1 - x0, h = y1 - y0; r = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.roundRect(x0, y0, w, h, r);
  }

  // Mientras lee no hay bloques todavía: los renglones se juntan por cercanía (los de un párrafo se tocan).
  // Al llegar los bloques de verdad, estas formas se funden con las definitivas.
  let partialGroups = [];
  function groupPartial() {
    const n = partial.length, up = partial.map((_, i) => i);
    const find = (i) => (up[i] === i ? i : (up[i] = find(up[i])));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = partial[i], b = partial[j];
      const h = Math.min(a.y1 - a.y0, b.y1 - b.y0);
      const gap = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
      const overlapX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      if (gap <= 0.5 * h && overlapX > 0) up[find(i)] = find(j);
    }
    const map = new Map();
    partial.forEach((l, i) => { const r = find(i); if (!map.has(r)) map.set(r, []); map.get(r).push(l); });
    partialGroups = [...map.values()];
  }
  function groupsNow() {
    if (data) return data.blocks.map(bl => ({ block: bl.id, lines: bl.lines.map(id => byLine[id]).filter(Boolean) }));
    return partialGroups.map(lines => ({ block: -1, lines }));
  }

  // un renglón se aclara cuando el lector ya lo leyó y la luz ya lo pasó (con «reducir movimiento», al terminar)
  function lightLines(now) {
    let top = Infinity, soon = false;
    const list = data ? byLine : partial;
    for (const l of list) {
      if (l.litAt) continue;
      const ready = now >= l.at;
      const reached = still ? Boolean(data) : body.classList.contains('lite') ? scan.beam >= l.y0 || Boolean(data) : scan.beam >= l.y0 + 6;
      if (ready && reached) l.litAt = now;
      else if (ready) top = Math.min(top, l.y0 + 6);
      else if (reached) soon = true; // leído hace un instante: se aclara en cuanto le toque
    }
    pendingTop = top;
    return soon;
  }

  // la forma de cada bloque: lo que ya se aclaró de él, con bordes redondos
  function shapesNow(now) {
    const out = [];
    for (const g of groupsNow()) {
      const lit = g.lines.filter(l => l.litAt);
      if (!lit.length) continue;
      const box = { x0: Math.min(...lit.map(l => l.x0)), y0: Math.min(...lit.map(l => l.y0)), x1: Math.max(...lit.map(l => l.x1)), y1: Math.max(...lit.map(l => l.y1)) };
      out.push({ block: g.block, box: inflate(box, 9), litAt: Math.min(...lit.map(l => l.litAt)) });
    }
    return out;
  }

  function cut(box, r, alpha, tint, stroke, lw) {
    const sx = shot.width / Math.max(1, W), sy = shot.height / Math.max(1, H);
    const { x0, y0, x1, y1 } = box;
    ctx.save(); rr(x0, y0, x1, y1, r); ctx.clip(); ctx.globalAlpha = alpha;
    if (shot.width > 1) ctx.drawImage(shot, x0 * sx, y0 * sy, (x1 - x0) * sx, (y1 - y0) * sy, x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = tint; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.restore();
    if (stroke) { ctx.save(); ctx.globalAlpha = alpha; rr(x0 + 0.5, y0 + 0.5, x1 - 0.5, y1 - 0.5, r); ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); ctx.restore(); }
  }
  const radius = (b) => Math.min(14, (b.y1 - b.y0) / 2);

  function draw() {
    if (!W) return false;
    const now = performance.now();
    let animating = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // con una zona, el velo se pinta aquí con su hueco (dentro se ve la pantalla tal cual)
    body.classList.toggle('zone-on', Boolean(zone));
    if (zone) {
      ctx.fillStyle = 'rgba(8, 10, 18, 0.20)';
      ctx.fillRect(0, 0, W, H);
      ctx.clearRect(Math.min(zone.x0, zone.x1), Math.min(zone.y0, zone.y1), Math.abs(zone.x1 - zone.x0), Math.abs(zone.y1 - zone.y0));
    }

    if (!flight) {
      if (lightLines(now)) animating = true;
      const lite = body.classList.contains('lite');
      const full = new Set(data ? fullBlocks().map(b => b.id) : []);
      // las formas de antes de tener los bloques se apagan mientras salen las definitivas
      if (shapesPrev) {
        const k = 1 - sm((now - shapesPrev.at) / 280);
        if (k > 0) { for (const s of shapesPrev.boxes) cut(s.box, radius(s.box), k, acc(0.07), acc(0.28)); animating = true; } else shapesPrev = null;
      }
      for (const s of shapesNow(now)) {
        const age = now - s.litAt;
        let p = lite ? 1 : still ? sm(age / 250) : ease(age / 500);
        if (shapesPrev) p = Math.max(p, sm((now - shapesPrev.at) / 280));
        if (p < 1) animating = true;
        const hov = !drag && s.block >= 0 && s.block === hoverBlock ? 1 : 0, sel = full.has(s.block) && (!drag || !drag.zone) ? 1 : 0;
        cut(s.box, radius(s.box), p, acc(0.07 + 0.05 * hov + 0.14 * sel), acc(0.28 + 0.2 * hov + 0.6 * sel), 1 + 0.6 * sel);
      }

      // palabras elegidas que no son un bloque entero: tramos de cada renglón, en el mismo azul
      if (data) {
        ctx.fillStyle = acc(0.3);
        for (const l of data.lines) {
          if (full.has(data.words[l.words[0]]?.block)) continue;
          let run = null;
          const flush = () => { if (run) { rr(run.x0 - 3, l.y0 + 1, run.x1 + 3, l.y1 - 1, 5); ctx.fill(); run = null; } };
          for (const id of l.words) {
            if (!selected.has(id)) { flush(); continue; }
            const w = data.words[id];
            run = run ? { x0: run.x0, x1: w.x1 } : { x0: w.x0, x1: w.x1 };
          }
          flush();
        }
      }
    }

    // zona: recuadro blanco con esquinas
    if (zone) {
      const x0 = Math.min(zone.x0, zone.x1), y0 = Math.min(zone.y0, zone.y1), x1 = Math.max(zone.x0, zone.x1), y1 = Math.max(zone.y0, zone.y1);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 1.5;
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      const c = Math.min(18, (x1 - x0) / 3, (y1 - y0) / 3);
      ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0 + c); ctx.lineTo(x0, y0); ctx.lineTo(x0 + c, y0);
      ctx.moveTo(x1 - c, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + c);
      ctx.moveTo(x1, y1 - c); ctx.lineTo(x1, y1); ctx.lineTo(x1 - c, y1);
      ctx.moveTo(x0 + c, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - c);
      ctx.stroke();
    }
    if (flight) animating = drawFlight(now) || animating;
    return animating;
  }

  // Al copiar: las formas azules de lo elegido se juntan en una sola cápsula y esa gota de luz entra en la isla.
  // El texto se queda donde estaba (es copiar, no cortar).
  const GATHER = 0.42; // parte del viaje en que todo ya es una sola gota
  function drawFlight(now) {
    const f = flight, k = pillSpot.k || 1;
    const u = (now - f.at) / 620;
    const ex = pillSpot.x, ey = pillSpot.y + (PILL.h / 2) * k;
    const g = f.gather;
    // 1) cada forma deja ver su texto un momento y se encoge hacia el mismo punto
    for (const it of f.items) {
      const b = it.box, v = eio(u / GATHER);
      if (u < 0.3) cut(b, it.r, 1 - sm(u / 0.3), acc(0.21), null);
      if (u >= GATHER) continue;
      const cx = lerp((b.x0 + b.x1) / 2, g.x, v), cy = lerp((b.y0 + b.y1) / 2, g.y, v);
      const w = lerp(b.x1 - b.x0, g.w, v), h = lerp(b.y1 - b.y0, g.h, v), r = lerp(it.r, g.h / 2, v);
      ctx.save(); rr(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, r);
      ctx.globalAlpha = 0.9; ctx.fillStyle = acc(0.28); ctx.fill(); ctx.strokeStyle = acc(0.9); ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
    }
    // 2) una sola gota que se vuelve luz de colores y sube a la isla
    if (u >= GATHER - 0.04 && u < 1) {
      const v = eio((u - GATHER) / (1 - GATHER)), q = (a, b2, c, t) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b2 + t * t * c;
      const x = q(g.x, lerp(g.x, ex, 0.6), ex, v), y = q(g.y, Math.min(g.y, ey + 120 * k), ey, v);
      const w = lerp(g.w, 70 * k, v), h = lerp(g.h, 10 * k, v), c = sm((u - GATHER) / 0.22);
      const grad = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
      GLOW.concat(GLOW[0]).forEach((col, j, arr) => grad.addColorStop(j / (arr.length - 1), col));
      ctx.save();
      if (!body.classList.contains('lite')) { ctx.globalAlpha = 0.6 * c * (1 - sm((u - 0.88) / 0.12)); ctx.filter = 'blur(12px)'; rr(x - w / 2 - 6, y - h / 2 - 6, x + w / 2 + 6, y + h / 2 + 6, h / 2 + 6); ctx.fillStyle = grad; ctx.fill(); ctx.filter = 'none'; }
      rr(x - w / 2, y - h / 2, x + w / 2, y + h / 2, h / 2);
      ctx.globalAlpha = 0.9 * (1 - c); ctx.fillStyle = acc(0.28); ctx.fill(); ctx.strokeStyle = acc(0.9); ctx.lineWidth = 1.5; ctx.stroke();
      ctx.globalAlpha = c * (1 - sm((u - 0.9) / 0.1)); ctx.fillStyle = grad; ctx.fill();
      ctx.restore();
    }
    // la isla empieza a abrir su tarjeta mientras la gota llega (abrirla tarda un momento): así no queda esperando
    if (u >= 0.62 && !f.sent) { f.sent = true; api.done(f.action, f.zone); }
    return u < 1;
  }
  const lerp = (a, b, t) => a + (b - a) * t;

  let looping = false;
  function loop() {
    if (looping) return;
    looping = true;
    const tick = () => { if (draw()) requestAnimationFrame(tick); else looping = false; };
    requestAnimationFrame(tick);
  }
})();
