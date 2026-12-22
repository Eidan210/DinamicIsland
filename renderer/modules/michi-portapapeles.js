// =============================================================================
//  renderer/modules/michi-portapapeles.js — El Portapapeles, dibujado en la isla
// -----------------------------------------------------------------------------
//  Arriba: buscar, los filtros y el paso a la Bandeja. Debajo, una tarjeta por
//  cada cosa copiada, de tres en tres; con la rueda se ven todas. Un clic la
//  vuelve a copiar.
//
//  La lista, el filtro y lo que escribes en «Buscar» son los de la página de
//  siempre (clipboard.js): aquí solo se dibujan y se pasa cada clic. El campo de
//  texto de verdad está encima, transparente (michi-panel.js), y el dibujo pone
//  la letra y el cursor.
//
//  Las fotos anchas llenan su tarjeta; las altas (una captura del teléfono) van
//  a la izquierda, para que se reconozcan en vez de ver solo una franja.
// =============================================================================

import { copyClipAgain, emptyClipsText, getClipFilter, getClips, setClipFilter, setClipSearch, visibleClips } from './clipboard.js';
import { showSegment } from './clip-page.js';
import { getTray } from './tray.js';
import { SNAP_MS, createGrid, pull } from './michi-rejilla.js';
import { askRepaint, drawPicture, picture } from './michi-fotos.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;

// Medidas dentro de la isla (640×300)
const X = 18;
const W = 604;
const TOP = 66;
const GRID_Y = 110;
const GAP = 10;
const COLS = 3;
const ROWS = 2;
const CARD_W = (W - GAP * (COLS - 1)) / COLS;
const CARD_H = 81; // las dos filas terminan a la misma altura que las demás secciones
const CARD_R = 18;
const STEP = CARD_H + GAP;
const VIEW_H = CARD_H * ROWS + GAP;

const KIND = { link: 'Enlace', email: 'Correo', color: 'Color', path: 'Ruta', code: 'Código', text: 'Texto', image: 'Imagen', screenshot: 'Captura', files: 'Archivo' };
const FILTERS = [['all', 'Todo'], ['text', 'Texto'], ['link', 'Enlaces'], ['image', 'Imágenes'], ['code', 'Código']];
const PLACEHOLDER = 'Buscar en lo copiado';
const FLASH_MS = 900;
const PAUSED = '§pausa'; // la tarjeta que avisa de que no se está guardando
const WIDE = 1.25; // desde esta proporción la foto llena la tarjeta

const grid = createGrid({ cols: COLS, step: STEP, visible: ROWS });
const flash = new Map(); // id → { at, ok, label } (reloj del sistema: es un aviso, no una entrada)
const written = new Map(); // id → renglones ya medidos (medir el texto en cada cuadro cuesta)
const chosen = { x: { x: 0, v: 0 }, w: { x: 0, v: 0 }, set: false }; // el fondo del filtro, que se desliza
let row = null; // dónde quedó cada cosa de la fila de arriba
let seen = null; // la entrada que se está viendo (d.stateAt)
let newest = '';
let snapTimer = 0;

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// -----------------------------------------------------------------------------
//  Qué se ve
// -----------------------------------------------------------------------------

function ago(time) {
  const s = Math.max(0, (Date.now() - (time || Date.now())) / 1000);
  if (s < 60) return 'hace un momento';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  return s < 86400 ? `hace ${Math.floor(s / 3600)} h` : `hace ${Math.floor(s / 86400)} d`;
}

/** Para donde hay poco sitio: «ahora», «5 min». */
const shortAgo = (when) => (when === 'hace un momento' ? 'ahora' : when.replace('hace ', ''));

/** Los cinco filtros; si en «Vista completa» elegiste otro (Fijados, Color…), ocupa el último sitio. */
function shownFilters(active) {
  if (FILTERS.some(([key]) => key === active)) return FILTERS;
  const label = document.querySelector(`[data-clip-filter="${CSS.escape(active)}"]`)?.textContent.trim();
  return label ? [...FILTERS.slice(0, 4), [active, label]] : FILTERS;
}

function describe(item) {
  const kind = KIND[item.kind] ? item.kind : 'text';
  const names = Array.isArray(item.names) ? item.names : [];
  const count = item.count || names.length;
  const card = {
    id: item.id,
    kind,
    pinned: item.pinned === true,
    picture: item.picture === true,
    title: String(item.preview || ''),
    source: item.source || '',
    label: `${KIND[kind]}${item.source ? ` · ${item.source}` : ''}`,
    when: ago(item.time),
    size: item.width && item.height ? `${item.width} × ${item.height}` : '',
    color: item.color,
    count,
    thumb: typeof item.thumb === 'string' && item.thumb.startsWith('data:image/') ? item.thumb : '',
  };
  if (kind === 'link') card.title = card.title.trim().replace(/^https?:\/\/(www\.)?/i, '');
  if (kind === 'files') {
    card.title = names[0] || card.title || 'Archivo';
    card.ext = /\.[^.]{1,5}$/.test(card.title) ? card.title.split('.').pop() : '';
    if (count > 1) card.label = `${count} ${item.picture ? 'fotos' : 'archivos'}`;
    else if (item.picture) card.label = 'Foto';
  }
  return card;
}

/** Lo que dibuja la isla este cuadro. */
export function clipboardData(d, t, dt, ctx) {
  const still = d.still === true;
  if (seen !== d.stateAt) {
    seen = d.stateAt;
    grid.open();
    chosen.set = false;
    newest = newestId();
  }
  const clips = getClips();
  const items = visibleClips();
  const active = getClipFilter();
  const input = $('clip-search');
  const query = input?.value || '';
  const paused = clips.paused && items.length > 0 && active === 'all' && !query.trim();
  const ids = items.map((item) => item.id);
  if (paused) ids.unshift(PAUSED);
  // llegó algo nuevo (o volviste a copiar una de abajo): que se vea dónde quedó
  const last = newestId();
  if (last !== newest) {
    newest = last;
    const index = ids.indexOf(last);
    if (index >= 0) grid.reveal(index);
  }
  grid.place(ids, t, dt, { still });

  const now = performance.now();
  for (const [id, f] of flash) if (now - f.at >= FLASH_MS) flash.delete(id);
  const cards = [];
  ids.forEach((id, i) => {
    const slot = grid.slots.get(id);
    const y = slot.y.x * STEP - grid.scroll.y;
    if (y <= -STEP || y >= VIEW_H + GAP) return;
    const item = id === PAUSED ? null : items[paused ? i - 1 : i];
    const card = item ? describe(item) : { id, kind: 'paused' };
    card.x = X + slot.x.x * (CARD_W + GAP);
    card.y = GRID_Y + y;
    card.k = grid.entered(id, t);
    // dónde se pulsa: su sitio de verdad, sin esperar a que termine de llegar
    card.hitY = GRID_Y + Math.floor(i / COLS) * STEP - grid.scroll.y;
    card.hitX = X + (i % COLS) * (CARD_W + GAP);
    card.flash = flash.get(id) || null;
    if (card.thumb) card.photo = picture(`clip:${id}`, card.thumb, still);
    cards.push(card);
  });
  // la que acabas de copiar pasa por encima de las que se corren
  cards.sort((a, b) => Number(Boolean(a.flash)) - Number(Boolean(b.flash)));

  const stopped = clips.paused || clips.status === 'off';
  const filters = shownFilters(active);
  row = layoutRow(ctx, filters, active, getTray().items.length, dt, still);
  d.c = {
    draw: drawClipboard,
    row,
    active,
    query,
    focused: document.activeElement === input,
    cards,
    still,
    hov: d.hov,
    prs: d.prs,
    scroll: grid.scroll,
    empty: cards.length ? null : emptyState(clips, stopped, active, query),
  };
}

function newestId() {
  let best = null;
  for (const item of getClips().items) if (!best || item.time > best.time) best = item;
  return best?.id || '';
}

function emptyState(clips, stopped, active, query) {
  const text = clips.items.length || stopped ? emptyClipsText() : { title: 'Aún no has copiado nada', text: 'Copia un texto o una imagen con Ctrl+C y aparecerá aquí.' };
  if (clips.paused && clips.status !== 'off' && !clips.items.length) return { ...text, button: 'Reanudar', fn: resume };
  if (clips.items.length && (active !== 'all' || query.trim())) return { ...text, button: 'Ver todo', fn: showAll };
  return text;
}

const resume = () => $('clip-pause')?.click();
function showAll() {
  setClipSearch('');
  setClipFilter('all');
}

/** De derecha a izquierda: la Bandeja, los filtros y, con lo que queda, «Buscar». */
function layoutRow(ctx, filters, active, files, dt, still) {
  const { FONT } = M.H;
  ctx.save();
  ctx.font = `500 12.5px ${FONT}`;
  const wide = (label) => ctx.measureText(label).width;
  const count = files ? String(files) : '';
  const trayW = wide('Bandeja') + (count ? wide(count) + 6 : 0) + 26;
  const tray = { x: X + W - trayW, w: trayW, count };
  let x = tray.x - 8;
  const list = [];
  for (const [key, label] of [...filters].reverse()) {
    const w = wide(label) + 20;
    x -= w;
    list.unshift({ key, label, x, w });
    x -= 2;
  }
  const search = { x: X, w: x + 2 - 10 - X };
  ctx.restore();
  // el fondo del filtro elegido se desliza de uno a otro
  const on = list.find((f) => f.key === active) || list[0];
  if (!chosen.set || still) Object.assign(chosen, { x: { x: on.x, v: 0 }, w: { x: on.w, v: 0 }, set: true });
  else { pull(chosen.x, on.x, dt, 420, 0.84); pull(chosen.w, on.w, dt, 420, 0.9); }
  return { search, filters: list, tray, chosen: { x: chosen.x.x, w: chosen.w.x } };
}

// -----------------------------------------------------------------------------
//  Clics, rueda y el campo de «Buscar»
// -----------------------------------------------------------------------------

async function copyAgain(card) {
  const ok = await copyClipAgain(card.id);
  const item = getClips().items.find(({ id }) => id === card.id);
  const label = !ok ? 'No se pudo copiar' : item?.copies === false ? 'En su carpeta' : '¡Copiado!';
  flash.set(card.id, { at: performance.now(), ok, label });
  askRepaint();
  askRepaint(FLASH_MS + 30); // sin animaciones nadie pinta el cuadro que lo quita
}

/** Los botones del Portapapeles, en coordenadas de la isla. */
export function clipboardHits(c) {
  if (!c) return [];
  const hits = [];
  if (c.query) hits.push({ x: X + row.search.w - 30, y: TOP, w: 30, h: 32, key: 'clip:clear', fn: () => { setClipSearch(''); $('clip-search')?.focus({ preventScroll: true }); } });
  hits.push({ x: X, y: TOP, w: row.search.w, h: 32, key: 'clip:search', fn: () => $('clip-search')?.focus({ preventScroll: true }) });
  for (const f of row.filters) hits.push({ x: f.x, y: TOP + 2, w: f.w, h: 28, key: `clip:f:${f.key}`, hl: f.key === c.active ? '' : 'pill', fn: () => setClipFilter(f.key) });
  hits.push({ x: row.tray.x, y: TOP + 2, w: row.tray.w, h: 28, key: 'clip:tray', hl: 'pill', fn: () => showSegment('files') });
  if (c.empty?.button) hits.push({ ...emptyButton(), key: 'clip:empty', hl: 'pill', fn: c.empty.fn });
  const moving = Math.abs(grid.scroll.target - grid.scroll.y) > 1;
  for (const card of c.cards) {
    const y = Math.max(GRID_Y, card.hitY);
    const h = Math.min(GRID_Y + VIEW_H, card.hitY + CARD_H) - y;
    if (h < 6) continue;
    // las fotos responden al puntero en su propio dibujo (crecen un poco y dicen qué son)
    const own = Boolean(card.photo?.ready) || moving || h < CARD_H - 1;
    hits.push({
      x: card.hitX, y, w: CARD_W, h, r: CARD_R, key: `clip:${card.id}`, hl: own ? '' : 'card',
      fn: card.kind === 'paused' ? resume : () => copyAgain(card),
    });
  }
  return hits;
}

/** La rueda sobre el Portapapeles: baja o sube la lista. Devuelve si la usó. */
export function clipboardWheel(dy) {
  if (!grid.wheel(dy)) return false;
  clearTimeout(snapTimer);
  snapTimer = setTimeout(askRepaint, SNAP_MS + 20);
  return true;
}

/** Dónde va el campo de texto de verdad (encima del dibujo). */
export function clipboardField() {
  const w = row?.search.w || 176;
  return { id: 'clip-search', x: X + 32, y: TOP + 2, w: w - 32 - 28, h: 28, size: 12.5 };
}

// -----------------------------------------------------------------------------
//  El dibujo
// -----------------------------------------------------------------------------

function drawClipboard(ctx, b, t, c) {
  drawRow(ctx, b, t, c);
  if (c.empty) { drawEmpty(ctx, b, t, c); return; }
  ctx.save();
  ctx.beginPath();
  // el recorte deja sitio a los lados para el rebote de las tarjetas
  ctx.rect(b.x + X - 6, b.y + GRID_Y - 4, W + 12, VIEW_H + 8);
  ctx.clip();
  for (const card of c.cards) drawCard(ctx, b.x + card.x, b.y + card.y, card, c);
  ctx.restore();
  drawBar(ctx, b, c);
}

function drawRow(ctx, b, t, c) {
  const { H, C } = M;
  const { search, filters, tray, chosen: pill } = c.row;
  const top = b.y + TOP;
  const cy = top + 16.5;
  // buscar: lo que escribes y su cursor (el campo de verdad está encima, transparente)
  const sx = b.x + search.x;
  const lit = clamp(c.hov?.['clip:search'] || 0, 0, 1);
  ctx.fillStyle = H.SURF;
  H.rrect(ctx, sx, top, search.w, 32, 16);
  ctx.fill();
  if (c.focused || lit > 0.01) {
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(255,255,255,${c.focused ? 0.26 : 0.14 * lit})`;
    H.rrect(ctx, sx + 0.6, top + 0.6, search.w - 1.2, 30.8, 15.4);
    ctx.stroke();
  }
  H.ICON.buscar(ctx, sx + 20, top + 16, c.focused ? C.text : C.text2);
  const tx = sx + 36;
  const room = search.w - 36 - (c.query ? 30 : 10);
  if (c.query) {
    ctx.font = `450 12.5px ${H.FONT}`;
    let shown = c.query;
    while (shown.length > 1 && ctx.measureText(shown).width > room) shown = shown.slice(1);
    H.text(ctx, shown, tx, cy, 12.5, 450, C.text, 'left');
    if (c.focused) caret(ctx, tx + ctx.measureText(shown).width + 1, cy, t, c.still);
    const x = sx + search.w - 17;
    const on = clamp(c.hov?.['clip:clear'] || 0, 0, 1);
    ctx.fillStyle = `rgba(255,255,255,${0.16 + 0.14 * on})`;
    ctx.beginPath(); ctx.arc(x, top + 16, 7.5, 0, Math.PI * 2); ctx.fill();
    H.stroke(ctx, 1.4, C.text);
    ctx.beginPath(); ctx.moveTo(x - 2.6, top + 13.4); ctx.lineTo(x + 2.6, top + 18.6); ctx.moveTo(x + 2.6, top + 13.4); ctx.lineTo(x - 2.6, top + 18.6); ctx.stroke();
  } else {
    ctx.font = `450 12.5px ${H.FONT}`;
    H.text(ctx, ctx.measureText(PLACEHOLDER).width <= room ? PLACEHOLDER : 'Buscar', tx, cy, 12.5, 450, C.text3, 'left');
    if (c.focused) caret(ctx, tx - 2, cy, t, c.still);
  }
  // filtros
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  H.rrect(ctx, b.x + pill.x, top + 2, pill.w, 28, 14);
  ctx.fill();
  for (const f of filters) H.text(ctx, f.label, b.x + f.x + f.w / 2, cy, 12.5, 500, f.key === c.active ? C.text : C.text2, 'center');
  // la Bandeja (lo que sueltas en la isla), a un clic
  const x = b.x + tray.x;
  ctx.fillStyle = H.SURF;
  H.rrect(ctx, x, top + 2, tray.w, 28, 14);
  ctx.fill();
  H.text(ctx, 'Bandeja', x + 13, cy, 12.5, 500, C.text, 'left');
  if (tray.count) H.text(ctx, tray.count, x + tray.w - 13, cy, 12.5, 500, C.text3, 'right');
}

function caret(ctx, x, cy, t, still) {
  if (!still && Math.floor(t * 1.9) % 2) return;
  ctx.fillStyle = '#FF9A3C';
  ctx.fillRect(x, cy - 8, 1.6, 16);
}

function drawCard(ctx, x, y, card, c) {
  const { H, C } = M;
  const w = CARD_W;
  const h = CARD_H;
  const key = `clip:${card.id}`;
  const on = clamp(c.hov?.[key] || 0, 0, 1);
  const down = clamp(c.prs?.[key] || 0, 0, 1);
  const k = H.easeSpring(card.k);
  const f = card.flash ? clamp((performance.now() - card.flash.at) / FLASH_MS, 0, 1) : 1;
  const beat = card.flash && !c.still ? 0.04 * Math.sin(f * Math.PI) : 0;
  const s = (0.9 + 0.1 * k) * (1 + beat - 0.03 * down);
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.4, 0, 1);
  ctx.translate(x + w / 2, y + h / 2);
  ctx.scale(s, s);
  ctx.translate(-(x + w / 2), -(y + h / 2));
  ctx.fillStyle = H.SURF;
  H.rrect(ctx, x, y, w, h, CARD_R);
  ctx.fill();
  ctx.save();
  H.rrect(ctx, x, y, w, h, CARD_R);
  ctx.clip();
  if (card.kind === 'paused') drawPaused(ctx, x, y);
  else if (card.photo && !card.photo.failed) drawPhoto(ctx, x, y, w, h, card, on);
  else if (card.kind === 'color' && card.color) {
    ctx.fillStyle = card.color;
    H.rrect(ctx, x + 12, y + 14, 34, 34, 10);
    ctx.fill();
    H.text(ctx, H.fit(ctx, card.title.trim(), w - 72, 13.5, 600), x + 56, y + 23, 13.5, 600, C.text, 'left');
    H.text(ctx, H.fit(ctx, card.label, w - 72, 11.5, 500), x + 56, y + 41, 11.5, 500, C.text3, 'left');
    H.text(ctx, card.when, x + 14, y + 65, 11, 500, C.text3, 'left');
  } else if (card.kind === 'files') {
    H.docTile(ctx, x + 14, y + 15, 32, card.ext);
    writeLines(ctx, card, x + 58, y + 24, w - 72, { font: `600 13px ${H.FONT}`, color: C.text, max: 2, gap: 16 });
    const foot = card.count > 1 ? `${card.label} · ${shortAgo(card.when)}` : card.when;
    H.text(ctx, H.fit(ctx, foot, w - 72, 11, 500), x + 58, y + 62, 11, 500, C.text3, 'left');
  } else if (card.kind === 'image' || card.kind === 'screenshot') {
    // sin miniatura (no se pudo abrir): al menos se sabe qué es
    pictureIcon(ctx, x + 32, y + 34, 26, C.text2);
    H.text(ctx, H.fit(ctx, card.label, w - 78, 13, 600), x + 60, y + 28, 13, 600, C.text, 'left');
    H.text(ctx, H.fit(ctx, [card.size, card.when].filter(Boolean).join(' · '), w - 78, 11, 500), x + 60, y + 48, 11, 500, C.text3, 'left');
  } else {
    const mono = card.kind === 'code';
    H.text(ctx, H.fit(ctx, card.label, w - (card.pinned ? 46 : 28), 11.5, 500), x + 14, y + 18, 11.5, 500, C.text3, 'left');
    const n = writeLines(ctx, card, x + 14, y + 40, w - 28, {
      font: mono ? `500 12px ${H.MONO}` : `${card.kind === 'link' ? 600 : 450} 13px ${H.FONT}`,
      color: mono ? 'rgba(255,255,255,0.85)' : C.text, max: 2, gap: 18,
    });
    if (n < 2) H.text(ctx, card.when, x + 14, y + 63, 11, 500, C.text3, 'left');
  }
  if (card.pinned) pin(ctx, x + w - 17, y + 17, card.photo ? '#fff' : C.text2, Boolean(card.photo));
  if (card.flash) drawFlash(ctx, x, y, w, h, card.flash, f);
  ctx.restore();
  ctx.restore();
}

/** Una foto o una captura: ancha, llena la tarjeta; alta, a la izquierda con sus datos al lado. */
function drawPhoto(ctx, x, y, w, h, card, on) {
  const { H, C } = M;
  const { img, ready, k } = card.photo;
  const what = card.kind === 'files' ? card.title : KIND[card.kind];
  if (!ready) { pictureIcon(ctx, x + w / 2, y + h / 2, 24, C.text3); return; }
  const ratio = img.naturalWidth / img.naturalHeight;
  ctx.save();
  ctx.globalAlpha *= k;
  if (ratio >= WIDE) {
    drawPicture(ctx, img, x, y, w, h, { zoom: 1 + 0.035 * on });
    if (on > 0.01) {
      // al pasar el puntero: qué es y de cuándo
      const shade = ctx.createLinearGradient(0, y + h - 46, 0, y + h);
      shade.addColorStop(0, 'rgba(0,0,0,0)');
      shade.addColorStop(1, `rgba(0,0,0,${0.78 * on})`);
      ctx.fillStyle = shade;
      ctx.fillRect(x, y + h - 46, w, 46);
      ctx.globalAlpha *= on;
      H.text(ctx, H.fit(ctx, card.kind === 'files' ? what : card.label, w - 90, 11.5, 600), x + 13, y + h - 14 + 4 * (1 - on), 11.5, 600, '#fff', 'left');
      H.text(ctx, shortAgo(card.when), x + w - 13, y + h - 14 + 4 * (1 - on), 11, 500, 'rgba(255,255,255,0.75)', 'right');
    }
  } else {
    const side = h - 16;
    ctx.save();
    H.rrect(ctx, x + 8, y + 8, side, side, 12);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x + 8, y + 8, side, side);
    // muy alta (una captura larga): se ve la parte de arriba, que es la que se reconoce
    if (ratio < 0.8) drawTop(ctx, img, x + 8, y + 8, side, side);
    else drawPicture(ctx, img, x + 8, y + 8, side, side);
    ctx.restore();
    const tx = x + side + 20;
    const tw = w - side - 32;
    H.text(ctx, H.fit(ctx, what, tw, 13, 600), tx, y + 24, 13, 600, C.text, 'left');
    H.text(ctx, H.fit(ctx, card.source || card.size || card.label, tw, 11.5, 500), tx, y + 43, 11.5, 500, C.text2, 'left');
    H.text(ctx, H.fit(ctx, card.when, tw, 11, 500), tx, y + 61, 11, 500, C.text3, 'left');
  }
  ctx.restore();
  // un filo fino: una captura negra no se pierde en el fondo negro
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = `rgba(255,255,255,${(ratio >= WIDE ? 0.1 : 0) + 0.28 * on})`;
  H.rrect(ctx, x + 0.6, y + 0.6, w - 1.2, h - 1.2, CARD_R - 0.6);
  ctx.stroke();
  if (card.count > 1) {
    ctx.font = `700 11px ${H.FONT}`;
    const label = `${card.count} fotos`;
    const bw = ctx.measureText(label).width + 14;
    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    H.rrect(ctx, x + 8, y + 8, bw, 19, 9.5);
    ctx.fill();
    H.text(ctx, label, x + 8 + bw / 2, y + 18, 11, 700, '#fff', 'center');
  }
}

function drawTop(ctx, img, x, y, w, h) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, x + (w - img.naturalWidth * scale) / 2, y, img.naturalWidth * scale, img.naturalHeight * scale);
}

/** «¡Copiado!» tapa la tarjeta entera y se va. */
function drawFlash(ctx, x, y, w, h, { ok, label }, f) {
  const { H } = M;
  const a = f < 0.55 ? 1 : 1 - (f - 0.55) / 0.45;
  ctx.fillStyle = ok ? `rgba(48,209,88,${a})` : `rgba(255,90,79,${a})`;
  ctx.fillRect(x, y, w, h);
  ctx.font = `700 14px ${H.FONT}`;
  const lw = ctx.measureText(label).width + (ok ? 22 : 0);
  const lx = x + w / 2 - lw / 2;
  const cy = y + h / 2;
  if (ok) {
    H.stroke(ctx, 2, `rgba(0,0,0,${a})`);
    ctx.beginPath(); ctx.moveTo(lx + 1, cy); ctx.lineTo(lx + 5.5, cy + 4.5); ctx.lineTo(lx + 13, cy - 4.5); ctx.stroke();
  }
  H.text(ctx, label, lx + (ok ? 22 : 0), cy + 0.5, 14, 700, `rgba(0,0,0,${a})`, 'left');
}

function drawPaused(ctx, x, y) {
  const { H, C } = M;
  ctx.fillStyle = 'rgba(255,154,60,0.18)';
  ctx.fillRect(x, y, CARD_W, CARD_H);
  ctx.fillStyle = C.orange;
  H.rrect(ctx, x + 15, y + 12, 3.5, 12, 1.5); ctx.fill();
  H.rrect(ctx, x + 21.5, y + 12, 3.5, 12, 1.5); ctx.fill();
  H.text(ctx, 'En pausa', x + 33, y + 18.5, 13, 600, C.text, 'left');
  H.text(ctx, 'No se guarda lo que copias', x + 14, y + 40, 11.5, 500, C.text2, 'left');
  H.text(ctx, 'Reanudar', x + 14, y + 62, 12.5, 600, C.orange, 'left');
}

function emptyButton() {
  return { x: X + W / 2 - 52, y: GRID_Y + 126, w: 104, h: 30 };
}

function drawEmpty(ctx, b, t, c) {
  const { H, C } = M;
  const cx = b.x + X + W / 2;
  const y = b.y + GRID_Y;
  H.kitten(ctx, 'durmiendo', cx, y + 34, 28, 0);
  H.sleepZ(ctx, cx + 10, y + 26, 15, c.still ? 0.6 : t);
  H.text(ctx, c.empty.title, cx, y + 70, 14, 600, C.text, 'center');
  ctx.font = `450 12.5px ${H.FONT}`;
  H.wrap(ctx, c.empty.text || '', 460).slice(0, 2).forEach((line, i) => H.text(ctx, line, cx, y + 91 + i * 17, 12.5, 450, C.text2, 'center'));
  if (c.empty.button) {
    const r = emptyButton();
    ctx.fillStyle = C.button;
    H.rrect(ctx, b.x + r.x, b.y + r.y, r.w, r.h, r.h / 2);
    ctx.fill();
    H.text(ctx, c.empty.button, b.x + r.x + r.w / 2, b.y + r.y + r.h / 2 + 0.5, 12.5, 600, C.text, 'center');
  }
}

/** La barrita de la derecha: dice que hay más y por dónde vas. */
function drawBar(ctx, b, c) {
  if (c.scroll.max <= 0) return;
  const track = VIEW_H - 24;
  const size = Math.max(26, (track * VIEW_H) / (VIEW_H + c.scroll.max));
  const y = b.y + GRID_Y + 4 + (track - size) * clamp(c.scroll.y / c.scroll.max, 0, 1);
  const moving = Math.abs(c.scroll.target - c.scroll.y) > 1;
  ctx.fillStyle = `rgba(255,255,255,${moving ? 0.5 : 0.24})`;
  M.H.rrect(ctx, b.x + X + W + 6, y, 3, size, 1.5);
  ctx.fill();
}

// -----------------------------------------------------------------------------
//  Piezas
// -----------------------------------------------------------------------------

/** Escribe el texto de la tarjeta en `max` renglones como mucho. Devuelve cuántos usó. */
function writeLines(ctx, card, x, y, w, { font, color, max, gap }) {
  const key = `${document.fonts?.status}|${font}|${w}|${max}`;
  let entry = written.get(card.id);
  if (!entry || entry.key !== key || entry.text !== card.title) {
    ctx.font = font;
    entry = { key, text: card.title, lines: splitLines(ctx, card.title, w, max) };
    written.delete(card.id);
    written.set(card.id, entry);
    if (written.size > 60) written.delete(written.keys().next().value);
  }
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  entry.lines.forEach((line, i) => ctx.fillText(line, x, y + i * gap));
  return entry.lines.length;
}

/** Parte un texto en renglones de ancho `w`; una palabra que no cabe (un enlace) se corta donde toque. */
export function splitLines(ctx, text, w, max) {
  const fits = (s) => ctx.measureText(s).width <= w;
  const cut = (s, tail = '') => {
    let lo = 0;
    let hi = s.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fits(s.slice(0, mid) + tail)) lo = mid; else hi = mid - 1; }
    return Math.max(1, lo);
  };
  const lines = [];
  let rest = String(text).slice(0, 600).replace(/\s+/g, ' ').trim();
  while (rest && lines.length < max) {
    if (fits(rest)) { lines.push(rest); break; }
    if (lines.length === max - 1) { lines.push(`${rest.slice(0, cut(rest, '…')).trimEnd()}…`); break; }
    let n = cut(rest);
    // mejor entre palabras o, en un enlace o una ruta, después de una barra
    const soft = Math.max(rest.lastIndexOf(' ', n), rest.lastIndexOf('/', n - 1) + 1, rest.lastIndexOf('\\', n - 1) + 1);
    if (soft > n * 0.45) n = soft;
    lines.push(rest.slice(0, n).trimEnd());
    rest = rest.slice(n).trimStart();
  }
  return lines;
}

function pictureIcon(ctx, cx, cy, s, color) {
  const { H } = M;
  const w = s * 1.2;
  const h = s * 0.92;
  H.stroke(ctx, 1.6, color);
  H.rrect(ctx, cx - w / 2, cy - h / 2, w, h, s * 0.2);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx - w * 0.2, cy - h * 0.16, s * 0.09, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - w * 0.38, cy + h * 0.3); ctx.lineTo(cx - w * 0.06, cy - h * 0.02); ctx.lineTo(cx + w * 0.12, cy + h * 0.16); ctx.lineTo(cx + w * 0.22, cy + h * 0.06); ctx.lineTo(cx + w * 0.4, cy + h * 0.26); ctx.stroke();
}

/** La chincheta de lo fijado (sobre una foto, con un fondo que la deja ver). */
function pin(ctx, cx, cy, color, back) {
  const { H } = M;
  if (back) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = color;
  H.rrect(ctx, cx - 3, cy - 6, 6, 5, 1.2); ctx.fill();
  H.rrect(ctx, cx - 4.6, cy - 1, 9.2, 2.4, 1.2); ctx.fill();
  H.stroke(ctx, 1.4, color);
  ctx.beginPath(); ctx.moveTo(cx, cy + 1.5); ctx.lineTo(cx, cy + 6); ctx.stroke();
}
