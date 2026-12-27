// =============================================================================
//  renderer/ocr-select.js — Pantalla de «Copiar texto» (un monitor)
// -----------------------------------------------------------------------------
//  Al pulsar, la pantalla congelada se oscurece un poco y queda desenfocada; el
//  borde se enciende con las luces de Michi y una línea de luz baja al ritmo real
//  del lector (por franjas): lo leído queda nítido y cada renglón se enciende al
//  encontrarlo. La píldora de la isla dice «Escaneando tu pantalla» y cuenta.
//  Después se elige como siempre:
//    clic en texto        → el bloque entero (párrafo, tabla o código)
//    Mayús + clic         → añade o quita un bloque
//    arrastrar sobre texto → palabras, en orden de lectura
//    arrastrar fuera / Zona → un recuadro: todo lo que quede dentro
//    Enter o Ctrl+C copia · Ctrl+A todo · Esc o clic derecho sale
//  Al copiar, lo elegido sube a la píldora como hilos de luz y la isla se abre
//  desde ahí. Con «reducir movimiento», sin barrido ni giros: solo fundidos.
// =============================================================================

'use strict';

(() => {
  const api = window.michiOcr;
  const M = window.MichiIsla || null;
  const Hh = M && M.H;
  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const shot = $('shot'), shotBlur = $('shot-blur'), reveal = $('reveal'), band = $('band');
  const canvas = $('fx'), ctx = canvas.getContext('2d');
  const pillCv = $('pill'), pctx = pillCv.getContext('2d');
  const status = $('status'), bar = $('bar'), count = $('count'), sizeTag = $('size');
  const GLOW = ['#ff9a3c', '#ff5e8a', '#b36bff', '#5b8cff', '#36d1e6'];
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
  let leaving = 0;            // al cerrar: la luz vuelve a la isla

  // la luz que baja: hasta dónde va (frontier) y dónde está (beam), en puntos
  const scan = { started: 0, frontier: 0, beam: -40, speed: 0, lastDone: 0, lastAt: 0, firstFrac: 0.3, finished: 0, failed: 0 };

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
  api.onInit((init) => {
    shot.src = init.image;
    shotBlur.src = init.image;
    body.dataset.main = init.main ? 'true' : 'false';
    pillSpot = init.pill && Hh ? init.pill : null;
    const sys = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    still = init.animations === 'off' || (init.animations !== 'always' && Boolean(sys));
    body.classList.toggle('still', still);
    if (init.lite) body.classList.add('lite');
    if (init.fx) body.dataset.fx = init.fx; // pruebas: siempre la versión completa
    scan.firstFrac = Number.isFinite(init.firstStrip) ? init.firstStrip : 0.3;
    shot.decode().catch(() => {}).finally(() => {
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

  // el lector empezó con esta pantalla: la luz baja hasta el final de su primera franja
  api.onReading?.(() => {
    const now = performance.now();
    scan.started = now; scan.lastAt = now; scan.lastDone = 0;
    scan.frontier = H * scan.firstFrac;
    scan.speed = scan.frontier / 0.55; // la primera franja tarda un poco más (arranca el lector)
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
      // la franja siguiente mide lo mismo: la luz sigue bajando a la velocidad de la última
      const took = Math.max(0.12, (now - scan.lastAt) / 1000), step = (done - scan.lastDone) * H;
      scan.speed = step > 0 ? step / took : scan.speed;
      scan.lastDone = done; scan.lastAt = now;
      scan.frontier = done >= 0.999 ? H : Math.min(H, done * H + step);
      // si la luz iba por detrás, alcanza el borde leído enseguida
      if (scan.beam < done * H) scan.beam = Math.max(scan.beam, done * H - 60);
    }
    // cada renglón se enciende al llegar, en cascada de arriba abajo dentro de su franja
    const span = Math.max(1, (Number.isFinite(done) ? done * H : H) - y0);
    boxes.forEach((b) => partial.push({ ...b, at: now + (still ? 0 : 220 * Math.max(0, Math.min(1, (b.y0 - y0) / span))) }));
    found = partial.length;
    pill.dirty = true;
    loop();
  });

  api.onLines((d) => {
    data = d;
    const now = performance.now();
    const seen = (l) => partial.find(p => Math.abs(p.x0 - l.x0) < 3 && Math.abs(p.y0 - l.y0) < 3 && Math.abs(p.x1 - l.x1) < 3);
    byLine = d.lines.map(l => ({ ...l, at: seen(l)?.at ?? now + (still ? 0 : 60 + 260 * (l.y0 / Math.max(1, H))) }));
    partial = [];
    order = d.blocks.flatMap(b => b.words);
    found = d.lines.length;
    body.dataset.phase = 'ready';
    // la luz termina su recorrido deprisa y el borde se calma
    scan.frontier = H + 60; scan.speed = Math.max(scan.speed, (H + 60 - scan.beam) / 0.28);
    scan.finished = now;
    setTimeout(() => { body.classList.remove('reading', 'waiting'); body.classList.add('read'); }, still ? 0 : 320);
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

  // La barra va junto a lo elegido pero sin tapar otro texto (para poder seguir eligiendo con Mayús + clic):
  // debajo, encima, a la derecha o a la izquierda, y si no hay hueco, abajo en el centro de la pantalla.
  function barSpot(h, bw, bh) {
    const clampX = (x) => Math.min(W - bw - 16, Math.max(16, x));
    const clampY = (y) => Math.min(H - bh - 16, Math.max(16, y));
    // la píldora de la isla, arriba en el centro
    const pillBox = pillSpot ? { x0: pillSpot.x - 230 * pillSpot.k, y0: 0, x1: pillSpot.x + 230 * pillSpot.k, y1: pillSpot.y + 60 * pillSpot.k } : null;
    const tries = [
      { x: clampX(h.x1 - bw), y: h.y1 + 14 },
      { x: clampX(h.x0), y: h.y1 + 14 },
      { x: clampX(h.x1 - bw), y: h.y0 - bh - 14 },
      { x: h.x1 + 16, y: clampY((h.y0 + h.y1) / 2 - bh / 2) },
      { x: h.x0 - bw - 16, y: clampY((h.y0 + h.y1) / 2 - bh / 2) },
      { x: (W - bw) / 2, y: H - bh - 48 }, // sin hueco cerca: abajo en el centro, como una barra de herramientas
    ];
    const hits = (r) => (data ? data.lines : []).some(l => !l.words.every(id => selected.has(id))
      && l.x1 + 4 > r.x0 && l.x0 - 4 < r.x1 && l.y1 + 4 > r.y0 && l.y0 - 4 < r.y1);
    for (const t of tries) {
      const r = { x0: t.x, y0: t.y, x1: t.x + bw, y1: t.y + bh };
      if (r.x0 < 8 || r.y0 < 8 || r.x1 > W - 8 || r.y1 > H - 8) continue;
      if (pillBox && r.x1 > pillBox.x0 && r.x0 < pillBox.x1 && r.y0 < pillBox.y1) continue;
      if (!hits(r)) return t;
    }
    return { x: tries[0].x, y: clampY(tries[0].y) };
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

  // Copiar / Traducir / Preguntar: lo elegido sube a la isla como hilos de luz y luego sigue
  function finish(action) {
    if ((!selected.size && !otherTotal) || flight || leaving) return;
    const items = flightItems();
    if (still || !items.length || !pillSpot) { api.done(action); return; }
    flight = { at: performance.now(), items, action, sent: false };
    bar.classList.remove('show');
    body.classList.add('copying');
    setLabel('Copiando', {});
    startPill();
    loop();
  }

  // un hilo de luz por tramo elegido de cada renglón (como se ve resaltado)
  function flightItems() {
    if (!data) return [];
    const out = [];
    for (const l of data.lines) {
      let run = null;
      const flush = () => { if (run) { out.push({ x0: run.x0 - 4, y0: l.y0 - 3, x1: run.x1 + 4, y1: l.y1 + 3 }); run = null; } };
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
      if (d.zone) { zone = null; sizeTag.hidden = true; }
      setSelection([...selected]);
      if (d.zone && !selected.size) flashLabel('No hay texto en esa zona');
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
      e.preventDefault(); finish('copy');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      e.preventDefault(); finish('copy');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault(); if (data) setSelection(order);
    }
  });

  // ---------- la luz que baja (va por el compositor: solo se mueve) ----------
  let beamRaf = 0, beamLast = 0;
  const frames = [];
  function startBeam() {
    if (beamRaf || still) { applyBeam(); return; }
    beamLast = performance.now();
    const step = (now) => {
      // PC justo (o sin tarjeta gráfica): la luz salta al borde de lo ya leído cuando llega cada franja,
      // sin moverse entre medias (cada cuadro movido le quitaría procesador al lector)
      if (body.classList.contains('lite')) {
        const y = data ? H + 60 : scan.lastDone * H;
        if (Math.abs(y - scan.beam) > 1) { scan.beam = y; applyBeam(); }
        if (scan.beam < H + 59 && !leaving && !scan.failed) beamRaf = requestAnimationFrame(step); else beamRaf = 0;
        beamLast = now;
        return;
      }
      const dt = Math.min(body.classList.contains('lite') ? 0.1 : 0.05, (now - beamLast) / 1000); beamLast = now;
      // PC justo: si los cuadros llegan tarde, se quita el desenfoque y los colores que corren
      frames.push(dt); if (frames.length > 24) frames.shift();
      if (frames.length === 24 && !body.classList.contains('lite') && body.dataset.fx !== 'full') {
        const slow = frames.filter(f => f > 0.034).length;
        if (slow > 12) body.classList.add('lite');
      }
      const target = Math.min(scan.frontier, H + 60);
      const gap = target - scan.beam;
      if (gap > 0) scan.beam += Math.min(gap, scan.speed * dt);
      body.classList.toggle('waiting', !data && gap <= 1 && Boolean(scan.started));
      applyBeam();
      if (scan.beam < H + 59 && !leaving && !scan.failed) beamRaf = requestAnimationFrame(step);
      else beamRaf = 0;
    };
    beamRaf = requestAnimationFrame(step);
  }
  function applyBeam() {
    const y = Math.round(scan.beam);
    band.style.transform = `translateY(${y - 160}px)`;
    // lo leído (arriba de la luz) se ve nítido; lo demás sigue desenfocado
    reveal.style.transform = `translateY(${Math.min(0, y - H)}px)`;
    shot.style.transform = `translateY(${Math.max(0, H - y)}px)`;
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
    if (flight) { const g = Math.sin(clamp((now - flight.at - 300) / 320, 0, 1) * Math.PI) * 0.05; w *= 1 + g; h *= 1 + g * 0.6; }
    const b = { x: 380 - w / 2, y: 40, w, h };
    const reading = !data && !scan.failed && !leaving;
    // tarda más de lo normal (PC ocupado, pantalla 4K): lo dice, sin dejar de contar
    if (reading && scan.started && now - scan.started > SLOW_AFTER * 1000 && pill.labels[pill.labels.length - 1]?.text === 'Escaneando tu pantalla') setLabel('Casi listo…', { shimmer: true });
    const gk = leaving ? 1 - back : reading ? 1 : 0.55;
    if (gk > 0) Hh.assistantGlow(pctx, b, r, still ? 0.8 : t, gk, 1, reading ? 0.6 : 0);
    pctx.save(); pctx.shadowColor = 'rgba(0,0,0,0.35)'; pctx.shadowBlur = 18; pctx.shadowOffsetY = 6;
    M.squirclePath(pctx, b.x, b.y, b.w, b.h, r, 0.6); pctx.fillStyle = '#000'; pctx.fill(); pctx.restore();
    pctx.save(); M.squirclePath(pctx, b.x, b.y, b.w, b.h, r, 0.6); pctx.clip();
    pillContent(b, t, now, sm((now - pill.openAt - 100) / 200) * (1 - back));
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
      pctx.restore();
    });
    const right = pill.right || (!data && found ? `${found} ${found === 1 ? 'línea' : 'líneas'}` : '');
    if (right) {
      pctx.font = `500 13px ${FONT}`; pctx.textAlign = 'right'; pctx.textBaseline = 'middle'; pctx.fillStyle = 'rgba(255,255,255,0.5)';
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

  // un renglón encontrado: se ve el texto limpio sobre el velo, con un filo de luz y un brillo que lo recorre
  function litLine(l, now, hov) {
    const age = now - l.at;
    if (age < 0) return true;
    // al copiar, lo que no se eligió se apaga con el velo
    const mul = flight ? 1 - sm((now - flight.at) / 200) : 1;
    if (mul <= 0) return false;
    // PC justo: el renglón aparece de una vez (sin repintar la pantalla entera cuadro a cuadro)
    const lite = body.classList.contains('lite') && !data;
    const p = (lite ? 1 : still ? clamp(age / 160, 0, 1) : ease(age / 320)) * mul;
    const b = inflate(l, 4);
    const sx = shot.naturalWidth / Math.max(1, W), sy = shot.naturalHeight / Math.max(1, H);
    ctx.save();
    rr(b.x0, b.y0, b.x1, b.y1, 7); ctx.clip();
    ctx.globalAlpha = p;
    if (shot.naturalWidth) ctx.drawImage(shot, b.x0 * sx, b.y0 * sy, (b.x1 - b.x0) * sx, (b.y1 - b.y0) * sy, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    ctx.fillStyle = `rgba(255,255,255,${hov ? 0.12 : 0.06})`; ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    if (!still && !lite && age < 420) {
      const q = eio(age / 420), x = b.x0 - 60 + (b.x1 - b.x0 + 120) * q;
      const g = ctx.createLinearGradient(x - 70, 0, x + 20, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(180,200,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = 1 - q * 0.6; ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    }
    ctx.restore();
    const fresh = still || lite ? 0 : 0.5 * (1 - sm(age / 600));
    rr(b.x0 + 0.5, b.y0 + 0.5, b.x1 - 0.5, b.y1 - 0.5, 7);
    ctx.lineWidth = 1; ctx.strokeStyle = `rgba(255,255,255,${p * ((hov ? 0.85 : 0.32) + fresh)})`; ctx.stroke();
    return !lite && age < 600;
  }

  function draw() {
    if (!W) return false;
    const now = performance.now();
    let animating = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // con una zona, el velo se pinta aquí con su hueco (dentro se ve la pantalla tal cual)
    body.classList.toggle('zone-on', Boolean(zone));
    if (zone) {
      ctx.fillStyle = 'rgba(6, 8, 14, 0.38)';
      ctx.fillRect(0, 0, W, H);
      ctx.clearRect(Math.min(zone.x0, zone.x1), Math.min(zone.y0, zone.y1), Math.abs(zone.x1 - zone.x0), Math.abs(zone.y1 - zone.y0));
    }

    if (!data) for (const l of partial) if (litLine(l, now, false)) animating = true;

    if (data) {
      for (const l of byLine) {
        const hov = !drag && data.words[l.words[0]]?.block === hoverBlock;
        if (litLine(l, now, hov)) animating = true;
      }

      // palabras elegidas: tramos seguidos de cada renglón
      if (!flight) {
        ctx.fillStyle = 'rgba(91,140,255,0.34)';
        for (const l of data.lines) {
          let run = null;
          const flush = () => { if (run) { rr(run.x0 - 3, l.y0 + 1, run.x1 + 3, l.y1 - 1, 5); ctx.fill(); run = null; } };
          for (const id of l.words) {
            if (!selected.has(id)) { flush(); continue; }
            const w = data.words[id];
            run = run ? { x0: run.x0, x1: w.x1 } : { x0: w.x0, x1: w.x1 };
          }
          flush();
        }
        // bloques enteros: el borde de colores de Michi
        if (!drag || !drag.zone) for (const bl of fullBlocks()) ring(inflate(bl, 8));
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

  // lo copiado sube a la isla: cada tramo se vuelve luz y vuela hasta la píldora
  function drawFlight(now) {
    const f = flight, k = pillSpot.k || 1;
    const ex = pillSpot.x, ey = pillSpot.y + (PILL.h - 6) * k;
    const q = (a, b, c, u) => (1 - u) * (1 - u) * a + 2 * (1 - u) * u * b + u * u * c;
    let moving = false;
    f.items.forEach((r, i) => {
      const u = (now - f.at - 30 - i * 12) / 550;
      if (u < 1.05) moving = true;
      if (u <= 0 || u >= 1.05) return;
      const e = eio(u), w0 = r.x1 - r.x0, h0 = r.y1 - r.y0;
      const sx = (r.x0 + r.x1) / 2, sy = (r.y0 + r.y1) / 2;
      const x = q(sx, sx, ex, e), y = q(sy, sy + (ey - sy) * 0.15 - 40, ey, e);
      const w = w0 + (26 - w0) * ease(u * 1.1), h = h0 + (6 - h0) * ease(u * 1.1);
      ctx.save();
      // el texto se va convirtiendo en luz
      ctx.globalAlpha = 1 - sm(u / 0.55);
      ctx.save(); rr(x - w / 2, y - h / 2, x + w / 2, y + h / 2, h / 2); ctx.clip();
      const kx = shot.naturalWidth / Math.max(1, W), ky = shot.naturalHeight / Math.max(1, H);
      if (shot.naturalWidth) ctx.drawImage(shot, r.x0 * kx, r.y0 * ky, w0 * kx, h0 * ky, x - w / 2, y - h / 2, w, h);
      ctx.restore();
      ctx.globalAlpha = sm(u / 0.3) * (1 - sm((u - 0.88) / 0.17));
      const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
      GLOW.forEach((c, j) => g.addColorStop(j / (GLOW.length - 1), c));
      ctx.filter = 'blur(8px)'; rr(x - w / 2 - 4, y - h / 2 - 3, x + w / 2 + 4, y + h / 2 + 3, h / 2); ctx.fillStyle = g; ctx.fill();
      ctx.filter = 'none'; ctx.globalAlpha *= 0.85; rr(x - w / 2, y - h / 2, x + w / 2, y + h / 2, h / 2); ctx.fill();
      rr(x - w / 2 + 3, y - h / 5, x + w / 2 - 3, y + h / 5, h / 5); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
      ctx.restore();
    });
    // cuando el último llega, la isla sigue: se abre en su tarjeta (desde esta misma píldora)
    if (!moving && !f.sent) { f.sent = true; api.done(f.action); }
    return moving;
  }

  function ring(b) {
    const g = ctx.createLinearGradient(b.x0, 0, b.x1, 0);
    GLOW.forEach((c, i) => g.addColorStop(i / (GLOW.length - 1), c));
    ctx.save();
    ctx.strokeStyle = g;
    ctx.filter = 'blur(7px)'; ctx.lineWidth = 6; ctx.globalAlpha = 0.85;
    rr(b.x0, b.y0, b.x1, b.y1, 12); ctx.stroke();
    ctx.filter = 'none'; ctx.lineWidth = 2.5; ctx.globalAlpha = 1;
    rr(b.x0, b.y0, b.x1, b.y1, 12); ctx.stroke();
    ctx.restore();
  }

  let looping = false;
  function loop() {
    if (looping) return;
    looping = true;
    const tick = () => { if (draw()) requestAnimationFrame(tick); else looping = false; };
    requestAnimationFrame(tick);
  }
})();
