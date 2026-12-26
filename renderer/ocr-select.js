// =============================================================================
//  renderer/ocr-select.js — Pantalla de «Copiar texto» (un monitor)
// -----------------------------------------------------------------------------
//  Dibuja la pantalla congelada con un velo, el brillo que la recorre mientras
//  se lee, los renglones encontrados y lo que se elige:
//    clic en texto        → el bloque entero (párrafo, tabla o código)
//    Mayús + clic         → añade o quita un bloque
//    arrastrar sobre texto → palabras, en orden de lectura
//    arrastrar fuera / Zona → un recuadro: todo lo que quede dentro
//    Enter o Ctrl+C copia · Ctrl+A todo · Esc o clic derecho sale
// =============================================================================

'use strict';

(() => {
  const api = window.michiOcr;
  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const shot = $('shot'), canvas = $('fx'), ctx = canvas.getContext('2d');
  const hint = $('hint-text'), bar = $('bar'), count = $('count'), sizeTag = $('size');
  const GLOW = ['#ff9a3c', '#ff5e8a', '#b36bff', '#5b8cff', '#36d1e6'];
  const HINT = 'Clic: un bloque  ·  Arrastra: palabras  ·  Mayús + clic: añadir  ·  Esc: salir';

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

  // ---------- tamaño ----------
  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    draw();
  }
  window.addEventListener('resize', resize);

  // ---------- datos ----------
  api.onInit((init) => {
    shot.src = init.image;
    body.dataset.main = init.main ? 'true' : 'false';
    shot.decode().catch(() => {}).finally(() => {
      body.classList.add('ready');
      body.dataset.phase = 'reading';
      resize();
      loop();
      // la ventana se muestra cuando ya tiene la pantalla pintada: sin un destello negro al abrir
      requestAnimationFrame(() => requestAnimationFrame(() => api.painted()));
    });
  });

  // mientras lee, cada franja manda sus renglones: se iluminan de arriba abajo
  api.onPartial((boxes) => {
    if (data) return;
    if (!body.classList.contains('lit')) { body.classList.add('lit'); setTimeout(() => body.classList.add('swept'), 400); }
    const now = performance.now();
    // sin animación propia: el brillo que baja ya da movimiento y el lector no pierde procesador
    boxes.forEach((b) => partial.push({ ...b, at: now - 1000 }));
    draw();
  });

  api.onLines((d) => {
    data = d;
    if (!body.classList.contains('swept')) setTimeout(() => body.classList.add('swept'), 400);
    const now = performance.now();
    const seen = (l) => partial.find(p => Math.abs(p.x0 - l.x0) < 3 && Math.abs(p.y0 - l.y0) < 3 && Math.abs(p.x1 - l.x1) < 3);
    byLine = d.lines.map(l => ({ ...l, at: seen(l)?.at ?? now + 60 + 300 * (l.y0 / Math.max(1, H)) }));
    partial = [];
    order = d.blocks.flatMap(b => b.words);
    body.dataset.phase = 'ready';
    hint.textContent = d.words.length ? HINT : 'No encontré texto en esta pantalla  ·  Esc: salir';
    loop();
  });

  api.onSelection((s) => { otherTotal = Math.max(0, (s.total || 0)); updateBar(); });

  // ---------- ayudas ----------
  const inflate = (b, p) => ({ x0: b.x0 - p, y0: b.y0 - p, x1: b.x1 + p, y1: b.y1 + p });
  const inside = (b, x, y) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;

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
    if (!n || !data) { bar.classList.remove('show'); if (!zoneMode) bar.hidden = true; return; }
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
    const hintBox = body.dataset.main === 'true' ? { x0: W / 2 - 420, y0: 0, x1: W / 2 + 420, y1: 104 } : null;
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
      if (hintBox && r.x1 > hintBox.x0 && r.x0 < hintBox.x1 && r.y0 < hintBox.y1) continue;
      if (!hits(r)) return t;
    }
    return { x: tries[0].x, y: clampY(tries[0].y) };
  }

  function setZoneMode(on) {
    zoneMode = on;
    $('b-zone').setAttribute('aria-pressed', on ? 'true' : 'false');
    body.classList.toggle('zone-mode', on);
    if (body.dataset.main === 'true' && data) hint.textContent = on ? 'Arrastra para marcar una zona  ·  Esc: salir' : HINT;
  }

  $('b-copy').addEventListener('click', () => finish('copy'));
  $('b-translate').addEventListener('click', () => finish('translate'));
  $('b-ask').addEventListener('click', () => finish('ask'));
  $('b-zone').addEventListener('click', () => { setZoneMode(!zoneMode); });
  bar.addEventListener('mousedown', (e) => e.stopPropagation());

  function finish(action) {
    if (!selected.size && !otherTotal) return;
    api.done(action);
  }

  // ---------- ratón ----------
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 2) return;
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
      if (d.zone && !selected.size) flashHint('No hay texto en esa zona');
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

  window.addEventListener('contextmenu', (e) => { e.preventDefault(); api.cancel(); });

  function showSize() {
    const w = Math.abs(zone.x1 - zone.x0), h = Math.abs(zone.y1 - zone.y0);
    sizeTag.hidden = false;
    sizeTag.textContent = `${Math.round(w * dpr)} × ${Math.round(h * dpr)}`;
    const x = Math.max(zone.x0, zone.x1), y = Math.max(zone.y0, zone.y1);
    sizeTag.style.left = `${Math.min(W - 110, x - 90)}px`; sizeTag.style.top = `${Math.min(H - 30, y + 12)}px`;
  }

  let hintTimer = null;
  function flashHint(text) {
    if (body.dataset.main !== 'true') return;
    hint.textContent = text;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hint.textContent = zoneMode ? 'Arrastra para marcar una zona  ·  Esc: salir' : HINT; }, 1600);
  }

  // ---------- teclado ----------
  window.addEventListener('keydown', (e) => {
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

  // ---------- dibujo ----------
  function rr(x0, y0, x1, y1, r) {
    const w = x1 - x0, h = y1 - y0; r = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.roundRect(x0, y0, w, h, r);
  }
  const ease = (t) => { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };

  function draw() {
    if (!W) return false;
    const now = performance.now();
    let animating = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // con una zona, el velo se pinta aquí con su hueco (dentro se ve la pantalla tal cual)
    body.classList.toggle('zone-on', Boolean(zone));
    if (zone) {
      ctx.fillStyle = 'rgba(112, 114, 124, 0.34)';
      ctx.fillRect(0, 0, W, H);
      ctx.clearRect(Math.min(zone.x0, zone.x1), Math.min(zone.y0, zone.y1), Math.abs(zone.x1 - zone.x0), Math.abs(zone.y1 - zone.y0));
    }


    if (!data) {
      for (const l of partial) {
        const p = ease((now - l.at) / 280);
        if (p < 1) animating = true;
        if (p <= 0) continue;
        const b = inflate(l, 3);
        rr(b.x0, b.y0, b.x1, b.y1, 6);
        ctx.fillStyle = `rgba(255,255,255,${0.12 * p})`; ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = `rgba(255,255,255,${0.55 * p})`; ctx.stroke();
        if (p < 1) { ctx.fillStyle = `rgba(255,255,255,${0.22 * Math.sin(p * Math.PI)})`; ctx.fill(); }
      }
    }

    if (data) {
      // renglones encontrados: aparecen de arriba abajo
      for (const l of byLine) {
        const p = ease((now - l.at) / 280);
        if (p < 1) animating = true;
        if (p <= 0) continue;
        const hov = !drag && data.words[l.words[0]]?.block === hoverBlock;
        const b = inflate(l, 3);
        rr(b.x0, b.y0, b.x1, b.y1, 6);
        ctx.fillStyle = `rgba(255,255,255,${(hov ? 0.20 : 0.12) * p})`; ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = `rgba(255,255,255,${(hov ? 0.95 : 0.55) * p})`; ctx.stroke();
        // al aparecer, un destello breve
        if (p < 1) { ctx.fillStyle = `rgba(255,255,255,${0.22 * Math.sin(p * Math.PI)})`; ctx.fill(); }
      }

      // palabras elegidas: tramos seguidos de cada renglón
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
    return animating;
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
