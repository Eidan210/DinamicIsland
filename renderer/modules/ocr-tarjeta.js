// =============================================================================
//  renderer/modules/ocr-tarjeta.js — La tarjeta de «Leer pantalla» en la isla
// -----------------------------------------------------------------------------
//  Como el borrador «Leer pantalla en Michi»:
//  · Resultado: tu captura de verdad (no un dibujito), «Texto copiado» y los botones
//    que salen de lo que leyó: agendar una fecha, copiar un teléfono o un correo,
//    abrir un enlace, Traducir y Preguntar. Se va sola a los 8 s (se espera si tienes
//    el ratón encima o estás escribiendo).
//  · Completo: la captura y su texto lado a lado. Al pasar por una línea se ilumina en
//    la imagen; al tocarla, se copia solo esa. La traducción se pinta sobre la imagen y
//    la respuesta a una pregunta sale aquí mismo, señalando la línea de donde salió.
//  · Sin texto: te ofrece explicar lo que se ve o elegir otra zona.
//  Agendar nunca guarda sin que confirmes el título, el día y la hora.
// =============================================================================

const AUTO_CLOSE_MS = 8000;
const SVG = (p, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${p}</svg>`;
const IC = {
  date: SVG('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  phone: SVG('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'),
  email: SVG('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3.5 6.5 12 13l8.5-6.5"/>'),
  link: SVG('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  tr: SVG('<path d="M4 6h9M8.5 4v2M6 6c1 4 4 7 7 8M11 6c-1 4-4 7-7 8M13 20l4-9 4 9M14.5 17h5"/>'),
  ask: SVG('<path d="M4 5h16v11H11l-5 4v-4H4z"/>'),
  big: SVG('<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>'),
  small: SVG('<path d="M20 10h-6V4M14 10l6-6M4 14h6v6M10 14l-6 6"/>'),
  x: SVG('<path d="M6 6l12 12M18 6L6 18"/>'),
  up: SVG('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  eye: SVG('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  crop: SVG('<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/>'),
  ok: SVG('<path d="M5 13l4 4L19 7"/>', 'stroke-width="3.4"'),
};

const SPANISH = /\b(el|la|los|las|de|del|que|para|con|por|una|uno|es|en|y|se|lo|su|al|como|más|pero|sus|este|esta|hay|también|días?|semana)\b/gi;
const LANG_NAMES = { es: 'español', en: 'inglés' };

let els = {};
let hooks = {};
let data = null;       // lo último que leyó: { text, capture, actions, empty, ok, … }
let view = 'done';     // done | full | none
let lines = [];        // [{ t, x, y, w, h, box? }]
let mine = new Set();  // líneas elegidas en la vista completa
let trOn = false;
let trLines = null;    // traducción por línea (o null)
let trText = '';       // traducción entera si no se pudo repartir por línea
let trBusy = false;
let trGen = 0;
let answer = null;     // { text, line, busy, error }
let askGen = 0;
let askGroup = null;
let askPending = null;
let lastAskGroup = null;
let closeTimer = null;
let closeAt = 0;
let paused = false;
let tellTimer = null;
let agendaAction = null;
let reduce = () => false;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (c) => (c === 1 ? '1 línea' : `${c} líneas`);

export function initOcrCard(options = {}) {
  hooks = options;
  reduce = options.reduceMotion || (() => document.documentElement?.dataset?.reduceMotion === 'true'
    || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));
  els = {
    pane: $('ai-ocr-pane'), thumb: $('ai-ocr-thumb'), shot: $('ai-ocr-shot'), cat: $('ai-ocr-cat'),
    status: $('ai-ocr-status'), meta: $('ai-ocr-meta'), trToggle: $('ai-ocr-tr'), size: $('ai-ocr-size'), close: $('ai-ocr-close'),
    chips: $('ai-ocr-chips'), agenda: $('ai-ocr-agenda'), cols: $('ai-ocr-cols'), big: $('ai-ocr-big'), bigImg: $('ai-ocr-big-img'),
    boxes: $('ai-ocr-boxes'), lineList: $('ai-ocr-lines'), ans: $('ai-ocr-ans'), ansText: $('ai-ocr-ans-text'),
    sugg: $('ai-ocr-sugg'), askRow: $('ai-ocr-askrow'), input: $('ai-ocr-ask-input'), copy: $('ai-ocr-copy'), copyLabel: $('ai-ocr-copy-label'),
  };
  if (!els.pane || typeof els.pane.addEventListener !== 'function') return;
  els.size?.addEventListener('click', () => setView(view === 'full' ? 'done' : 'full'));
  els.trToggle?.addEventListener('click', () => toggleTranslate());
  els.chips?.addEventListener('click', onChip);
  els.sugg?.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-q]');
    if (b) ask(b.dataset.q);
  });
  els.lineList?.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-ln]');
    if (!b) return;
    const i = Number(b.dataset.ln);
    if (mine.has(i)) mine.delete(i); else mine.add(i);
    renderLines();
    light(i);
  });
  els.lineList?.addEventListener('pointerover', (e) => {
    const b = e.target.closest?.('[data-ln]');
    if (b) light(Number(b.dataset.ln));
  });
  els.lineList?.addEventListener('pointerout', (e) => {
    if (e.target.closest?.('[data-ln]')) light(answer?.line ?? -1);
  });
  els.agenda?.addEventListener('click', onAgendaClick);
  els.agenda?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveAgenda(); }
  });
  // la tarjeta pequeña se va sola, pero se espera si tienes el ratón encima o estás escribiendo
  const island = $('island');
  island?.addEventListener?.('pointerenter', () => { paused = true; syncTimer(); });
  island?.addEventListener?.('pointerleave', () => { paused = false; syncTimer(); });
  // escribir o tocar un botón la detiene; el foco que le da Michi al abrirla (para que Esc la cierre) no
  els.pane.addEventListener('focusin', (e) => { if (e.target === els.pane) return; paused = true; syncTimer(); });
  els.pane.addEventListener('focusout', () => { setTimeout(() => { const a = document.activeElement; paused = Boolean(island?.matches?.(':hover')) || (a !== els.pane && els.pane.contains(a)); syncTimer(); }, 0); });
  window.notch?.chat?.onUpdate?.(onChatUpdate);
}

/** Lo que leyó la pantalla de «Copiar texto» (o el lector de Windows). */
export function showOcrCard(payload = {}) {
  if (!els.pane) return;
  data = payload || {};
  const text = typeof data.text === 'string' ? data.text.trim() : '';
  const cap = data.capture && typeof data.capture.src === 'string' ? data.capture : null;
  lines = cap && cap.lines?.length ? cap.lines.map((l) => ({ ...l })) : text.split('\n').map((t) => ({ t: t.trim() })).filter((l) => l.t);
  if (!lines.length && text) lines = [{ t: text }];
  mine = new Set();
  trOn = false; trLines = null; trText = ''; trBusy = false; trGen++;
  answer = null; askGen++; askGroup = null; askPending = null;
  agendaAction = null;
  if (els.agenda) els.agenda.hidden = true;
  if (els.input) els.input.value = '';
  // la captura de verdad: arriba en pequeño y grande en la vista completa
  els.pane.dataset.card = 'on';
  els.pane.toggleAttribute?.('data-shot', Boolean(cap));
  if (els.shot) { if (cap) els.shot.src = cap.src; else els.shot.removeAttribute?.('src'); }
  if (els.bigImg) { if (cap) els.bigImg.src = cap.src; else els.bigImg.removeAttribute?.('src'); }
  readPixels(cap?.src);
  if (els.big) els.big.hidden = !cap;
  els.pane.dataset.ratio = cap ? String(cap.width / Math.max(1, cap.height)) : '';
  const isError = data.ok === false;
  const empty = !isError && !text;
  const first = empty ? 'none' : data.then === 'translate' || data.then === 'ask' ? 'full' : 'done';
  els.pane._ocrShownAt = typeof performance !== 'undefined' ? performance.now() : 0;
  setView(first, { fresh: true });
  if (!els.pane.hasAttribute?.('tabindex')) els.pane.setAttribute?.('tabindex', '-1');
  if (data.then !== 'ask') setTimeout(() => { if (data && !els.pane.contains(document.activeElement)) els.pane.focus?.({ preventScroll: true }); }, 30);
  if (data.then === 'translate') toggleTranslate(true);
  if (data.then === 'ask') setTimeout(() => els.input?.focus?.({ preventScroll: true }), 30);
}

export function hideOcrCard() {
  stopTimer();
  clearTimeout(tellTimer);
  askGen++; askGroup = null; askPending = null; trGen++;
  data = null;
  const isl = $('island');
  if (isl) { delete isl.dataset.ocrView; isl.style?.removeProperty?.('--ocr-h'); isl.style?.removeProperty?.('--ocr-w'); }
}

/** Lo que copia el botón Copiar: las líneas elegidas o todo. */
export function ocrCardCopyText() {
  if (!data) return '';
  if (view === 'full' && mine.size) return [...mine].sort((a, b) => a - b).map((i) => (trOn && trLines ? trLines[i] : lines[i]?.t) || '').filter(Boolean).join('\n');
  if (view === 'full' && trOn && (trLines || trText)) return trLines ? trLines.join('\n') : trText;
  return String(data.text || '').trim();
}

export function ocrCardView() { return data ? view : ''; }

/** ¿Esta respuesta de la IA es la que sale en la tarjeta? (la estás viendo: no hace falta avisarla aparte) */
export function ocrCardShowing(group) {
  return Boolean(data && group && (group === askGroup || group === lastAskGroup));
}

/** Traducir: la vista completa con la traducción sobre la imagen (otra vez, vuelve al original). */
export function ocrCardTranslate() {
  if (!data || !String(data.text || '').trim()) return;
  if (view !== 'full') setView('full');
  toggleTranslate(true);
}

/** Preguntar con lo escrito (o sin escribir: un resumen corto). */
export function ocrCardAsk() {
  if (!data) return;
  const q = (els.input?.value || '').trim();
  if (view !== 'full' && !q) { setView('full'); setTimeout(() => els.input?.focus?.({ preventScroll: true }), 30); return; }
  ask(q || 'Resúmelo en una frase.');
}

// ---------------------------------------------------------------------------
//  Vistas
// ---------------------------------------------------------------------------
function setView(next, { fresh = false } = {}) {
  view = next;
  const isl = $('island');
  if (isl) isl.dataset.ocrView = next;
  els.pane.dataset.view = next;
  const text = String(data?.text || '').trim();
  const isError = data?.ok === false;
  // título y línea de abajo
  if (els.status && !isError) {
    els.status.textContent = next === 'none' ? (answer?.text && !answer.busy ? answer.text : 'Aquí no hay texto')
      : mine.size && next === 'full' ? `${n(mine.size)} elegida${mine.size > 1 ? 's' : ''}` : 'Texto copiado';
  }
  if (els.meta && !isError) {
    els.meta.textContent = next === 'none'
      ? (answer?.busy ? 'Mirando la imagen…' : answer?.text ? 'Explicado por tu IA' : answer?.error || 'Puedo contarte qué se ve')
      : trOn ? `${capital(langOf(text))} → ${LANG_NAMES[trTarget(text)] || trTarget(text)}` : `${capital(langOf(text))} · ${n(lines.length)}`;
  }
  if (els.size) {
    els.size.hidden = next === 'none' || isError || !text;
    els.size.innerHTML = next === 'full' ? IC.small : IC.big;
    els.size.setAttribute('aria-label', next === 'full' ? 'Ver pequeño' : 'Ver completo');
    els.size.title = next === 'full' ? 'Ver pequeño' : 'Ver completo';
  }
  if (els.trToggle) {
    els.trToggle.hidden = next !== 'full';
    els.trToggle.setAttribute('aria-pressed', String(trOn));
    els.trToggle.innerHTML = `${IC.tr}<span>${trOn ? 'Original' : 'Traducir'}</span>`;
  }
  renderChips();
  renderLines();
  renderAnswer();
  renderSuggestions();
  if (els.copyLabel) els.copyLabel.textContent = mine.size ? `Copiar ${n(mine.size)}` : 'Copiar todo';
  els.pane.toggleAttribute?.('data-busy', Boolean(answer?.busy || trBusy));
  if (next === 'full') { stopTimer(); } else if (fresh) startTimer(); else syncTimer();
  fit();
}

function renderChips() {
  if (!els.chips) return;
  const isError = data?.ok === false;
  if (view === 'full' || isError) { els.chips.innerHTML = ''; els.chips.hidden = true; return; }
  els.chips.hidden = false;
  if (view === 'none') {
    const explaining = answer && (answer.busy || answer.text);
    els.chips.innerHTML = `${explaining ? '' : `<button type="button" class="ocr-chip main" data-do="explain">${IC.eye}<span>Explicar la imagen</span></button>`}<button type="button" class="ocr-chip" data-do="pick">${IC.crop}<span>Elegir otra zona</span></button>`;
    return;
  }
  const acts = (data?.actions || []);
  const dates = acts.filter((a) => a.kind === 'date').slice(0, 2);
  const rest = acts.filter((a) => a.kind !== 'date');
  const shown = [...dates, ...rest].slice(0, 4);
  els.chips.innerHTML = shown.map((a) => {
    const i = acts.indexOf(a);
    return `<button type="button" class="ocr-chip" data-act="${i}">${IC[a.kind] || ''}<span>${esc(a.label)}</span></button>`;
  }).join('') + `<button type="button" class="ocr-chip" data-do="tr">${IC.tr}<span>Traducir</span></button><button type="button" class="ocr-chip" data-do="ask">${IC.ask}<span>Preguntar</span></button>`;
}

function renderLines() {
  const showing = view === 'full';
  if (els.cols) els.cols.hidden = !showing;
  if (!showing) return;
  const cap = data?.capture;
  if (els.lineList) {
    els.lineList.innerHTML = trOn && !trLines && trText
      ? `<p class="ocr-ln-all">${esc(trText)}</p>`
      : lines.map((l, i) => `<button type="button" class="ocr-ln" data-ln="${i}" aria-pressed="${mine.has(i)}">${esc(trOn && trLines ? trLines[i] : l.t)}</button>`).join('')
        + (trOn && trBusy ? '<p class="ocr-ln-wait">Traduciendo…</p>' : '');
  }
  if (els.boxes) {
    // (con elementos y su estilo puesto desde aquí: la página no admite estilos escritos en el HTML)
    els.boxes.textContent = '';
    if (cap) lines.forEach((l, i) => {
      if (!Number.isFinite(l.w) || !l.w) return;
      const t = trOn && trLines && trLines[i] && trLines[i] !== l.t ? trLines[i] : '';
      const box = document.createElement('i');
      box.className = `ocr-box${t ? ' tr' : ''}${mine.has(i) ? ' on' : ''}`;
      box.dataset.box = String(i);
      box.style.left = `${(l.x * 100).toFixed(2)}%`;
      box.style.top = `${(l.y * 100).toFixed(2)}%`;
      box.style.width = `${(l.w * 100).toFixed(2)}%`;
      box.style.height = `${(l.h * 100).toFixed(2)}%`;
      if (t) {
        const span = document.createElement('span');
        span.textContent = t;
        box.append(span);
        // la traducción se pinta sobre el color del fondo de esa línea (como si estuviera escrita ahí)
        const c = bgAround(l);
        if (c) { box.style.setProperty('--ocr-tr-bg', c.bg); box.style.color = c.ink; }
      }
      els.boxes.append(box);
    });
    if (trOn && trLines) requestAnimationFrame?.(fitBoxText);
  }
  if (els.copyLabel) els.copyLabel.textContent = mine.size ? `Copiar ${n(mine.size)}` : 'Copiar todo';
  if (els.status && data?.ok !== false) els.status.textContent = mine.size ? `${n(mine.size)} elegida${mine.size > 1 ? 's' : ''}` : 'Texto copiado';
}

// Los colores de la captura, en pequeño, para pintar cada traducción sobre su mismo fondo
let pixels = null; // { w, h, data }
function readPixels(src) {
  pixels = null;
  if (!src || typeof Image !== 'function' || typeof document.createElement !== 'function') return;
  const img = new Image();
  img.onload = () => {
    try {
      const w = Math.min(320, img.naturalWidth), h = Math.max(1, Math.round(img.naturalHeight * (w / img.naturalWidth)));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(img, 0, 0, w, h);
      if (data?.capture?.src === src) pixels = { w, h, data: cx.getImageData(0, 0, w, h).data };
    } catch { pixels = null; }
  };
  img.src = src;
}
function bgAround(l) {
  if (!pixels) return null;
  const { w, h, data: px } = pixels;
  const pts = [[l.x - 0.012, l.y + l.h / 2], [l.x + l.w + 0.012, l.y + l.h / 2], [l.x + l.w / 2, l.y - 0.02], [l.x + l.w / 2, l.y + l.h + 0.02], [l.x - 0.012, l.y - 0.01], [l.x + l.w + 0.012, l.y + l.h + 0.01]];
  const cs = [];
  for (const [fx, fy] of pts) {
    const x = Math.round(fx * (w - 1)), y = Math.round(fy * (h - 1));
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const i = (y * w + x) * 4;
    cs.push([px[i], px[i + 1], px[i + 2]]);
  }
  if (!cs.length) return null;
  // la mediana de cada canal: una letra vecina no cambia el fondo
  const med = (k) => cs.map((c) => c[k]).sort((a, b) => a - b)[cs.length >> 1];
  const [r, g, b] = [med(0), med(1), med(2)];
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return { bg: `rgb(${r},${g},${b})`, ink: lum > 0.55 ? '#111114' : '#f6efe2' };
}

/** El texto traducido cabe en la caja de su línea (como en el borrador). */
function fitBoxText() {
  els.boxes?.querySelectorAll?.('.ocr-box.tr span').forEach((s) => {
    const box = s.parentElement;
    const h = box.clientHeight;
    let size = Math.max(7, Math.min(15, h * 0.78));
    s.style.fontSize = `${size}px`;
    for (let k = 0; k < 8 && s.scrollWidth > box.clientWidth + 1 && size > 7; k++) { size = Math.max(7, size * 0.88); s.style.fontSize = `${size}px`; }
  });
}

function light(i) {
  els.boxes?.querySelectorAll?.('[data-box]').forEach((b) => {
    const k = Number(b.dataset.box);
    b.classList.toggle('on', k === i || mine.has(k));
  });
}

function renderAnswer() {
  if (!els.ans) return;
  const show = view === 'full' && answer && (answer.text || answer.busy || answer.error);
  els.ans.hidden = !show;
  if (!show) return;
  if (els.ansText) {
    els.ansText.textContent = answer.busy && !answer.text ? 'Pensando…' : answer.text || answer.error || '';
    els.ans.toggleAttribute?.('data-error', Boolean(answer.error && !answer.text));
  }
  if (!answer.busy && answer.line != null) light(answer.line);
}

function renderSuggestions() {
  if (!els.sugg) return;
  if (view !== 'full' || answer) { els.sugg.innerHTML = ''; els.sugg.hidden = true; return; }
  const text = String(data?.text || '');
  const acts = data?.actions || [];
  const qs = [];
  if (/[$€£]\s?\d|\b\d[\d.,]*\s?(?:cop|usd|eur|pesos|d[oó]lares)\b|precio|cuesta|valor/i.test(text)) qs.push('¿Cuánto cuesta?');
  if (acts.some((a) => a.kind === 'date')) qs.push('¿Cuándo es?');
  if (acts.some((a) => a.kind === 'phone' || a.kind === 'email' || a.kind === 'link')) qs.push('¿Cómo me comunico?');
  if (lines.length > 2) qs.push('Resúmelo');
  if (!qs.length) qs.push('¿Qué dice?', 'Resúmelo');
  els.sugg.hidden = false;
  els.sugg.innerHTML = qs.slice(0, 3).map((q) => `<button type="button" class="ocr-chip" data-q="${esc(q)}">${esc(q)}</button>`).join('');
}

/** La isla toma el alto de lo que muestra (y el ancho de cada vista, como el borrador). */
let fitRaf = 0;
let fitObserver = null;
function fit() {
  const isl = $('island');
  if (!isl || !els.pane || typeof requestAnimationFrame !== 'function' || typeof isl.getBoundingClientRect !== 'function') return;
  if (!fitObserver && typeof ResizeObserver === 'function') {
    // las fichas que pasan a otra fila, la respuesta que llega…: la isla crece con ellas
    fitObserver = new ResizeObserver(() => fit());
    fitObserver.observe(els.pane);
  }
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(fitRaf);
  fitRaf = requestAnimationFrame(() => {
    if (!data || els.pane.hidden) return;
    const ir = isl.getBoundingClientRect(), pr = els.pane.getBoundingClientRect();
    const k = isl.offsetWidth ? ir.width / isl.offsetWidth : 1;
    const top = Math.max(0, (pr.top - ir.top) / k);
    // lo que de verdad ocupa: la suma de lo visible y los huecos entre ello (no lo que se estire)
    const cs = getComputedStyle(els.pane);
    const gap = parseFloat(cs.rowGap) || 0;
    let content = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    let shown = 0;
    for (const c of els.pane.children) {
      if (c.hidden || !c.getClientRects().length) continue;
      const r = c.getBoundingClientRect();
      if (!r.height) continue;
      content += r.height / k + (shown ? gap : 0);
      shown++;
    }
    if (!shown) content = els.pane.scrollHeight || pr.height / k;
    const h = Math.ceil(top * 2 + content);
    if (h > 40 && isl.style.getPropertyValue('--ocr-h') !== `${h}px`) isl.style.setProperty('--ocr-h', `${h}px`);
  });
}

// ---------------------------------------------------------------------------
//  Botones
// ---------------------------------------------------------------------------
async function onChip(e) {
  const b = e.target.closest?.('button');
  if (!b || !data) return;
  if (b.dataset.do === 'tr') { ocrCardTranslate(); return; }
  if (b.dataset.do === 'ask') { setView('full'); setTimeout(() => els.input?.focus?.({ preventScroll: true }), 30); return; }
  if (b.dataset.do === 'explain') { explainImage(); return; }
  if (b.dataset.do === 'pick') { hooks.pickAgain?.(); return; }
  const a = (data.actions || [])[Number(b.dataset.act)];
  if (!a) return;
  stopTimer();
  if (a.kind === 'date') { openAgenda(a); return; }
  if (a.kind === 'phone' || a.kind === 'email') {
    const ok = await hooks.copy?.(a.value);
    tell(ok === false ? 'No se pudo copiar' : a.kind === 'phone' ? 'Copiado solo el teléfono' : 'Copiado solo el correo');
    return;
  }
  if (a.kind === 'link') {
    const i = (data.actions || []).filter((x) => x.kind === 'link').indexOf(a);
    const res = await window.notch?.ocr?.openLink?.(i);
    tell(res?.ok ? `Abriendo ${a.host}` : 'No se pudo abrir el enlace');
  }
}

/** Cambia el título un momento («Copiado solo el teléfono») y vuelve. */
function tell(t) {
  if (!els.status) return;
  clearTimeout(tellTimer);
  els.status.textContent = t;
  els.pane.dataset.told = '';
  tellTimer = setTimeout(() => {
    delete els.pane.dataset.told;
    if (data) setView(view);
  }, 2200);
}

// ---------------------------------------------------------------------------
//  Agendar: con lo que Michi ya tiene (la Agenda), y solo cuando confirmas
// ---------------------------------------------------------------------------
function openAgenda(a) {
  agendaAction = a;
  if (!els.agenda) return;
  const title = a.title || firstLine() || 'Evento';
  const warn = a.past ? 'Esa fecha ya pasó. Revísala antes de guardar.' : a.unsure ? `${a.note || 'Revisa la fecha'}.` : '';
  els.agenda.innerHTML = `<div class="ocr-ag-head">${IC.date}<b>Agendar en tu Agenda</b><small>Revisa antes de guardar</small></div>
<label class="ocr-ag-title"><span>Qué</span><input id="ai-ocr-ag-title" type="text" maxlength="120" value="${esc(title)}" aria-label="Qué agendar"></label>
<div class="ocr-ag-when"><label><span>Día</span><input id="ai-ocr-ag-date" type="date" value="${esc(a.date)}" aria-label="Día"></label><label><span>Hora</span><input id="ai-ocr-ag-time" type="time" value="${esc(a.time || '')}" aria-label="Hora (opcional)"></label></div>
${warn ? `<p class="ocr-ag-warn" role="note">${esc(warn)}</p>` : ''}
<div class="ocr-ag-btns"><button type="button" class="ocr-chip" data-ag="cancel">Cancelar</button><button type="button" class="ocr-chip main" data-ag="save">Guardar</button></div>`;
  els.agenda.hidden = false;
  if (els.chips) els.chips.hidden = true;
  els.pane.dataset.agenda = 'on';
  fit();
  setTimeout(() => $('ai-ocr-ag-title')?.focus?.({ preventScroll: true }), 30);
}

function closeAgenda() {
  agendaAction = null;
  if (els.agenda) { els.agenda.hidden = true; els.agenda.innerHTML = ''; }
  delete els.pane.dataset.agenda;
  setView(view);
}

function onAgendaClick(e) {
  const b = e.target.closest?.('[data-ag]');
  if (!b) return;
  if (b.dataset.ag === 'cancel') closeAgenda();
  else saveAgenda();
}

async function saveAgenda() {
  if (!agendaAction) return;
  const title = ($('ai-ocr-ag-title')?.value || '').trim();
  const date = ($('ai-ocr-ag-date')?.value || '').trim();
  const time = ($('ai-ocr-ag-time')?.value || '').trim();
  if (!title) { $('ai-ocr-ag-title')?.focus?.(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { $('ai-ocr-ag-date')?.focus?.(); return; }
  let res = null;
  try { res = await window.notch?.tasks?.add?.({ text: title, date, dueTime: /^\d{2}:\d{2}$/.test(time) ? time : null }); } catch {}
  closeAgenda();
  tell(res?.ok ? `Agendado: ${whenLabel(date, time)}` : 'No se pudo agendar');
}

function whenLabel(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(y, m - 1, d);
  const names = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  let out = `${names[day.getDay()]} ${d} de ${months[m - 1]}`;
  if (/^\d{2}:\d{2}$/.test(time)) {
    const [h, mi] = time.split(':').map(Number);
    out += hooks.hour12?.() ? `, ${h % 12 || 12}:${String(mi).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}` : `, ${time}`;
  }
  return out;
}

function firstLine() {
  return String(data?.text || '').split('\n').map((l) => l.trim()).find((l) => l.length > 2)?.slice(0, 60) || '';
}

// ---------------------------------------------------------------------------
//  Traducir sobre la imagen
// ---------------------------------------------------------------------------
function langOf(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean).length || 1;
  const hits = (String(text || '').match(SPANISH) || []).length;
  return hits / words > 0.12 || /[ñáéíóú¿¡]/i.test(text) ? 'español' : 'otro idioma';
}
function trTarget(text) { return langOf(text) === 'español' ? 'en' : 'es'; }
function capital(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

async function toggleTranslate(force) {
  const text = String(data?.text || '').trim();
  if (!text) return;
  trOn = force === true ? true : !trOn;
  setView('full');
  if (!trOn || trLines || trText || trBusy) return;
  const gen = ++trGen;
  trBusy = true;
  renderLines();
  const src = lines.map((l) => l.t.replace(/\n/g, ' ')).join('\n');
  let res = null;
  try { res = await window.notch?.aiQuick?.translate?.({ text: src, from: 'auto', to: trTarget(text), provider: hooks.translateProvider?.() || 'auto' }); } catch (err) { res = { ok: false, error: err?.message }; }
  if (gen !== trGen || !data) return;
  trBusy = false;
  if (!res?.ok) {
    trOn = false;
    setView('full');
    tell(res?.error ? String(res.error).slice(0, 80) : 'No se pudo traducir');
    return;
  }
  const out = String(res.text || '').replace(/\r/g, '').split('\n').filter((l, i, arr) => l.trim() || i < arr.length - 1);
  if (out.length === lines.length) trLines = out.map((l) => l.trim());
  else trText = String(res.text || '').trim();
  setView('full');
}

// ---------------------------------------------------------------------------
//  Preguntar: la respuesta sale aquí y señala la línea de donde salió
// ---------------------------------------------------------------------------
async function ask(question) {
  if (!data || !String(data.text || '').trim()) return;
  const q = String(question || '').trim();
  if (!q) return;
  if (els.input) els.input.value = q;
  const gen = ++askGen;
  answer = { text: '', busy: true, line: null, error: '' };
  setView('full');
  const numbered = lines.map((l, i) => `L${i + 1}: ${l.t}`).join('\n').slice(0, 12000);
  const prompt = 'Lee este texto que copié de mi pantalla (cada renglón lleva su número) y contesta mi pregunta en español, en una o dos frases cortas, sin formato. '
    + 'Si la respuesta sale de un renglón, termina con [L y el número], por ejemplo [L3]. Si el texto no lo dice, contesta solo: Eso no aparece en lo que leíste.\n\n'
    + `Pregunta: ${q}\n\nTexto:\n${numbered}`;
  await send(prompt, gen, { quickTask: 'ocr' });
}

async function explainImage() {
  const cap = data?.capture;
  if (!cap?.src) { tell('No tengo la imagen de esa zona'); return; }
  stopTimer();
  const gen = ++askGen;
  answer = { text: '', busy: true, line: null, error: '' };
  setView('none');
  await send('Dime en una frase corta, en español, qué se ve en esta imagen.', gen, { quickTask: 'ask', image: cap.src });
}

async function send(prompt, gen, extra) {
  askPending = { gen };
  askGroup = null;
  let res = null;
  try { res = await window.notch?.chat?.send?.(prompt, { ...(hooks.chatOptions?.() || {}), ...extra }); } catch (err) { res = { ok: false, error: err?.message }; }
  if (gen !== askGen) return;
  if (!res?.ok) {
    askPending = null;
    const msg = { busy: 'Hay otra consulta en curso. Prueba en un momento.', 'too-long': 'El texto es muy largo para preguntar.' }[res?.error] || res?.error || 'No se pudo preguntar.';
    answer = { text: '', busy: false, line: null, error: String(msg).slice(0, 160) };
    setView(view);
  }
}

function onChatUpdate(payload) {
  const msg = payload?.message;
  if (!msg || !askPending || !data) return;
  if (msg.role === 'user') { if (!askGroup) { askGroup = msg.id; lastAskGroup = msg.id; } return; }
  if (msg.role !== 'assistant' || !askGroup || msg.group !== askGroup) return;
  const raw = String(msg.text || '');
  const m = /\[\s*L\s*(\d{1,3})\s*\]\s*\.?\s*$/i.exec(raw.trim());
  const clean = raw.replace(/\s*\[\s*L\s*\d{1,3}\s*\]\s*\.?\s*$/i, '').replace(/\*\*/g, '').trim();
  const doneNow = msg.status === 'done' || msg.status === 'error' || msg.status === 'cancelled' || payload.busy === false;
  answer = {
    text: clean,
    busy: !doneNow,
    line: m && Number(m[1]) - 1 < lines.length ? Number(m[1]) - 1 : null,
    error: msg.status === 'error' ? (msg.error || 'No se pudo responder.') : '',
  };
  if (doneNow) askPending = null;
  els.pane.toggleAttribute?.('data-busy', Boolean(answer.busy || trBusy));
  if (view === 'none') setView('none');
  else { renderAnswer(); fit(); }
}

// ---------------------------------------------------------------------------
//  La tarjeta pequeña se va sola a los 8 s (con su aro); no con «reducir movimiento»
// ---------------------------------------------------------------------------
function startTimer() {
  stopTimer();
  if (reduce() || view === 'full') { els.pane?.removeAttribute?.('data-auto'); return; }
  closeAt = Date.now() + AUTO_CLOSE_MS;
  els.pane.dataset.auto = ringFlip ? 'b' : 'on';
  els.pane.style?.setProperty?.('--ocr-auto', `${AUTO_CLOSE_MS}ms`);
  syncTimer();
}
function stopTimer() {
  clearTimeout(closeTimer);
  closeTimer = null;
  closeAt = 0;
  els.pane?.removeAttribute?.('data-auto');
  els.pane?.removeAttribute?.('data-auto-paused');
}
let ringFlip = false;
function syncTimer() {
  if (!closeAt || !els.pane) return;
  clearTimeout(closeTimer);
  const hold = paused || answer?.busy || Boolean(agendaAction) || els.pane.hasAttribute?.('data-told');
  els.pane.toggleAttribute?.('data-auto-paused', hold);
  if (hold) {
    // al soltarlo, vuelve a contar desde el principio: no se cierra en tu cara
    closeAt = Date.now() + AUTO_CLOSE_MS;
    return;
  }
  // el aro vuelve a empezar al reanudar: cambia entre dos animaciones iguales (ocr-tarjeta.css). Antes se
  // quitaba y se leía offsetWidth, que obligaba a recalcular toda la isla en medio de la apertura (~45 ms).
  ringFlip = !ringFlip;
  els.pane.dataset.auto = ringFlip ? 'b' : 'on';
  closeTimer = setTimeout(() => {
    closeTimer = null;
    if (!data || view === 'full' || paused || agendaAction) return;
    hooks.close?.();
  }, Math.max(0, closeAt - Date.now()));
}
