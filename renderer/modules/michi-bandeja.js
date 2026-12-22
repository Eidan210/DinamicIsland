// =============================================================================
//  renderer/modules/michi-bandeja.js — La Bandeja, dibujada en la isla
// -----------------------------------------------------------------------------
//  Lo que sueltas sobre la isla se queda aquí hasta que lo arrastres a otro sitio.
//  A la izquierda, tus archivos en fila (con la rueda se ven todos); a la derecha,
//  el que elegiste y lo que puedes hacer con él: enviarlo al celular con un QR,
//  convertirlo, comprimirlo o abrirlo.
//
//  La lista, los avisos y cada acción son los de la página de siempre (tray.js y
//  file-tools.js): aquí solo se dibujan y se pasa cada clic. Los botones de la
//  derecha salen de una sola lista (sideButtons) para el dibujo y para el puntero:
//  así no pueden quedar en sitios distintos.
//
//  También pinta el «Suelta aquí» de cuando arrastras algo sobre el panel abierto.
// =============================================================================

import { chooseFile, formatSize, getTray, getTrayView } from './tray.js';
import { getFileToolsView, nextNetwork, setFileOption } from './file-tools.js';
import { showSegment } from './clip-page.js';
import { SNAP_MS, createGrid, pull } from './michi-rejilla.js';
import { askRepaint, drawPicture, picture } from './michi-fotos.js';
import { getDragPoint } from './drop-gota.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;

// Medidas dentro de la isla (640×300)
const TOP = 66;
const BOX_H = 216;
const BOX_R = 22;
const LEFT = { x: 18, w: 368 };
const SIDE = { x: 398, w: 224 };
const PAD = 14;
const TILE_W = 108;
const TILE_H = 138;
const TILE_R = 16;
const STEP = TILE_W + 8;
const VISIBLE = 3;
const LIST_X = LEFT.x + PAD;
const LIST_Y = TOP + 44;
const LIST_W = STEP * VISIBLE - 8;
const THUMB = { x: 8, y: 8, w: TILE_W - 16, h: 77, r: 11 };
const FOOT_Y = TOP + 201;
const WHOLE = { x: 18, w: 604 }; // vacía: una sola tarjeta a todo el ancho
const QR_Y = 34;

const BLUE = '#0A84FF';
const LEAVE_S = 0.16;
const SIDE_S = 0.2;
const BADGE_MS = 2600; // la marca verde de los recién llegados
const STATUS_MS = 5200;
const ERROR_MS = 9000;

const PICTURE = /^(png|jpe?g|jfif|webp|gif|bmp|avif|heic|heif|tiff?|ico|svg)$/;
const OWN_ICON = /^(exe|lnk|msi|url|appref-ms|scr)$/; // de estos se reconoce su icono de Windows, no la extensión

const grid = createGrid({ cols: 1, step: STEP, visible: VISIBLE }); // una «fila» por archivo: va de lado
const marks = new Map(); // id → muelle del recuadro azul
const badges = new Map(); // id → cuándo se vio por primera vez, recién llegado
const written = new Map(); // nombre ya partido en renglones (medir en cada cuadro cuesta)
const side = { key: '', at: -Infinity };
const over = { x: 0, v: 0 }; // el «Suelta aquí» sobre el panel abierto
const landing = { at: null, from: null };
let leaving = new Map(); // id → la que acabas de quitar, mientras se va
let last = []; // las que se dibujaron en el cuadro anterior
let seen = null; // la entrada que se está viendo (d.stateAt)
let newest = '';
let statusSeen = 0;
let head = null;
let snapTimer = 0;

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const press = (id) => () => $(id)?.click();
const files = (n) => `${n} ${n === 1 ? 'archivo' : 'archivos'}`;

// -----------------------------------------------------------------------------
//  Qué se ve
// -----------------------------------------------------------------------------

/** Lo que dibuja la isla este cuadro. */
export function trayData(d, t, dt, ctx) {
  const still = d.still === true;
  const view = getTrayView();
  const tools = getFileToolsView();
  if (seen !== d.stateAt) {
    seen = d.stateAt;
    grid.open();
    marks.clear();
    badges.clear();
    leaving.clear();
    last = [];
    side.key = '';
    newest = view.items[0]?.id || '';
  }
  const now = performance.now();
  const present = new Set(view.items.map((item) => item.id));
  for (const tile of last) if (!present.has(tile.id) && !still) leaving.set(tile.id, { ...tile, goneAt: t });
  for (const [id, tile] of leaving) if (present.has(id) || t - tile.goneAt > LEAVE_S) leaving.delete(id);
  for (const id of marks.keys()) if (!present.has(id)) marks.delete(id);
  // llegó algo nuevo: van delante, así que la fila vuelve al principio
  if ((view.items[0]?.id || '') !== newest) {
    newest = view.items[0]?.id || '';
    if (view.arrivals.has(newest)) grid.reveal(0);
  }
  grid.place([...present], t, dt, { still, now });

  const chosen = new Set(view.chosen.map((item) => item.id));
  const tiles = [];
  view.items.forEach((item, i) => {
    const mark = marks.get(item.id) || { x: chosen.has(item.id) ? 1 : 0, v: 0 };
    marks.set(item.id, mark);
    if (still) Object.assign(mark, { x: chosen.has(item.id) ? 1 : 0, v: 0 });
    else pull(mark, chosen.has(item.id) ? 1 : 0, dt, 460, 0.92);
    const at = grid.slots.get(item.id).y.x * STEP - grid.scroll.y;
    if (at <= -STEP || at >= LIST_W + STEP) return;
    const tile = {
      ...item,
      x: LIST_X + at,
      // dónde se pulsa: su sitio de verdad, sin esperar a que termine de llegar
      hitX: LIST_X + i * STEP - grid.scroll.y,
      k: grid.entered(item.id, t),
      mark: mark.x,
      badge: badgeOf(item.id, view, now),
    };
    tile.photo = photoOf(item, still);
    tiles.push(tile);
  });
  last = tiles;

  const key = `${tools.mode}|${[...chosen].join(',')}`;
  if (key !== side.key) { side.at = side.key && !still ? t : -Infinity; side.key = key; }
  // el aviso de «Guardado» o de un error se va solo (sin animaciones nadie pinta ese cuadro)
  const limit = tools.error ? ERROR_MS : STATUS_MS;
  if (tools.status && tools.statusAt !== statusSeen) { statusSeen = tools.statusAt; askRepaint(limit + 40); }

  head = layoutHead(ctx, view.items.length > 0);
  d.tr = {
    draw: drawTray,
    view,
    tools,
    tiles,
    leaving: [...leaving.values()].map((tile) => ({ ...tile, gone: clamp((t - tile.goneAt) / LEAVE_S, 0, 1) })),
    head,
    scroll: grid.scroll,
    side: clamp((t - side.at) / SIDE_S, 0, 1),
    status: tools.status && (tools.busy || now - tools.statusAt < limit) ? tools.status : '',
    photos: view.chosen.slice(0, 3).map((item) => photoOf(item, still)),
    qr: tools.link ? picture('tray:qr', tools.link.qr, still) : null,
    still,
    hov: d.hov,
    prs: d.prs,
  };
}

function photoOf(item, still) {
  const src = typeof item.icon === 'string' && item.icon.startsWith('data:image/') ? item.icon : '';
  return src && (item.thumbnail || OWN_ICON.test(item.ext)) ? picture(`tray:${item.id}`, src, still) : null;
}

/** Cuánto lleva puesta la marca de «recién llegado» (0..1), o null si no la tiene. */
function badgeOf(id, view, now) {
  if (!badges.has(id)) {
    const at = view.arrivals.get(id);
    badges.set(id, at !== undefined && now - at < 8000 ? now : -Infinity);
    if (at !== undefined) askRepaint(BADGE_MS + 40);
  }
  const k = (now - badges.get(id)) / BADGE_MS;
  return k >= 0 && k < 1 ? k : null;
}

/** «Portapapeles» y «+», a la derecha del título. */
function layoutHead(ctx, some) {
  ctx.save();
  ctx.font = `500 12px ${M.H.FONT}`;
  const w = ctx.measureText('Portapapeles').width + 24;
  ctx.restore();
  const right = (some ? LEFT.x + LEFT.w : WHOLE.x + WHOLE.w) - (some ? 9 : 14);
  const y = TOP + (some ? 9 : 14);
  const add = { x: right - 26, y, w: 26, h: 26 };
  return { add: some ? add : null, clips: { x: (some ? add.x - 6 : right) - w, y, w, h: 26 } };
}

// -----------------------------------------------------------------------------
//  Los botones de la derecha (los mismos para dibujarlos y para pulsarlos)
// -----------------------------------------------------------------------------

function sideButtons({ tools, view }) {
  const x = SIDE.x + 12;
  const w = SIDE.w - 24;
  const at = (y) => TOP + y;
  const [one] = view.chosen;
  const single = view.chosen.length === 1;
  const busy = tools.busy;
  if (tools.mode === 'share') {
    return [
      { key: 'tr:back', look: 'back', x: SIDE.x + 6, y: at(5), w: 28, h: 28, fn: press('file-tools-send') },
      ...(tools.networks > 1 ? [{ key: 'tr:net', look: 'text', x, y: at(158), w, h: 20, fn: nextNetwork }] : []),
      { key: 'tr:copy', label: 'Copiar enlace', x, y: at(180), w: 120, h: 28, fn: press('file-tools-copy') },
      { key: 'tr:stop', label: 'Detener', x: x + 126, y: at(180), w: w - 126, h: 28, fn: press('file-tools-stop') },
    ];
  }
  if (tools.mode === 'convert') {
    const rows = [['format', tools.formats, 42], ['quality', tools.qualities, 76], ['size', tools.sizes, 110]];
    const list = [{ key: 'tr:back', look: 'back', x: SIDE.x + 8, y: at(8), w: 28, h: 28, fn: press('file-tools-convert') }];
    for (const [name, options, y] of rows) {
      const sx = x + 56;
      const sw = (w - 56) / Math.max(1, options.length);
      options.forEach((option, i) => list.push({
        key: `tr:${name}:${option.value}`, look: 'segment', row: name, first: i === 0, count: options.length, on: option.on,
        label: name === 'size' ? option.label.replace('Original', 'Igual').replace(/ px$/, '') : option.label,
        off: name === 'quality' && !tools.lossy,
        x: sx + i * sw, y: at(y), w: sw, h: 28, fn: () => setFileOption(name, option.value),
      }));
    }
    list.push({ key: 'tr:save', label: busy ? 'Convirtiendo…' : 'Guardar copia…', white: true, off: busy, x, y: at(172), w, h: 32, fn: press('file-tools-save') });
    return list;
  }
  if (single && one.missing) return [{ key: 'tr:gone', label: 'Quitar de la bandeja', x, y: at(172), w, h: 32, fn: () => window.notch.tray.remove(one.id) }];
  const open = () => window.notch.tray.open(one.id);
  return [
    ...(single ? [{ key: 'tr:preview', look: 'none', x, y: at(10), w, h: 84, fn: open }] : []),
    { key: 'tr:send', label: tools.sharing ? 'Ver el código QR' : 'Enviar al celular', white: true, icon: 'phone', off: busy || !tools.canSend, x, y: at(138), w, h: 32, fn: press('file-tools-send') },
    { key: 'tr:convert', label: 'Convertir', off: busy || !tools.canConvert, x, y: at(177), w: 76, h: 28, fn: press('file-tools-convert') },
    { key: 'tr:zip', label: 'ZIP', off: busy || !tools.canSend, x: x + 82, y: at(177), w: 50, h: 28, fn: press('file-tools-zip') },
    { key: 'tr:open', label: 'Abrir', off: !single, x: x + 138, y: at(177), w: w - 138, h: 28, fn: open },
  ];
}

const emptyButton = () => ({ key: 'tr:add', label: 'Añadir archivos…', white: true, x: WHOLE.x + WHOLE.w / 2 - 74, y: TOP + 158, w: 148, h: 32, fn: press('tray-add') });

/** Los botones de la Bandeja, en coordenadas de la isla. */
export function trayHits(v) {
  if (!v) return [];
  const hits = [{ ...v.head.clips, key: 'tr:clips', hl: 'pill', fn: () => showSegment('clips') }];
  if (!v.view.items.length) return [...hits, emptyButton()];
  hits.push({ ...v.head.add, key: 'tr:add', hl: 'circle', fn: press('tray-add') });
  hits.push({ x: LEFT.x + LEFT.w - PAD - 58, y: FOOT_Y - 12, w: 64, h: 24, key: 'tr:clear', fn: press('tray-clear') });
  for (const button of sideButtons(v)) if (!button.off) hits.push(button);
  for (const tile of v.tiles) {
    const x = Math.max(LEFT.x + 4, tile.hitX);
    const w = Math.min(LEFT.x + LEFT.w - 4, tile.hitX + TILE_W) - x;
    if (w < 12) continue;
    const key = `tr:${tile.id}`;
    if (w > TILE_W - 2) {
      hits.push({ x: tile.hitX + TILE_W - 28, y: LIST_Y, w: 28, h: 28, key: `${key}:x`, fn: () => window.notch.tray.remove(tile.id) });
      if (!tile.missing) hits.push({ x: tile.hitX, y: LIST_Y, w: 28, h: 28, key: `${key}:dir`, fn: () => window.notch.tray.showInFolder(tile.id) });
    }
    hits.push({
      x, y: LIST_Y, w, h: TILE_H, key,
      drag: tile.missing ? '' : tile.id, // se puede sacar arrastrándolo (michi-lienzo.js)
      fn: (event) => {
        if (event?.detail === 2 && !tile.missing) { window.notch.tray.open(tile.id); return; }
        chooseFile(tile.id, { add: event?.ctrlKey || event?.metaKey, range: event?.shiftKey });
      },
    });
  }
  return hits;
}

/** La rueda sobre la Bandeja: mueve la fila de archivos. Devuelve si la usó. */
export function trayWheel(event) {
  if (!grid.wheel(Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY)) return false;
  clearTimeout(snapTimer);
  snapTimer = setTimeout(askRepaint, SNAP_MS + 20);
  return true;
}

// -----------------------------------------------------------------------------
//  El dibujo
// -----------------------------------------------------------------------------

const hovered = (v, key) => clamp(v.hov?.[key] || 0, 0, 1);
const pressed = (v, key) => clamp(v.prs?.[key] || 0, 0, 1);

function drawTray(ctx, b, t, v) {
  if (!v.view.items.length) { drawEmpty(ctx, b, t, v); return; }
  drawList(ctx, b, t, v);
  drawSide(ctx, b, t, v);
}

function box(ctx, x, y, w) {
  ctx.fillStyle = M.H.SURF;
  M.H.rrect(ctx, x, y, w, BOX_H, BOX_R);
  ctx.fill();
}

function drawHeadButtons(ctx, b, v) {
  const { H, C } = M;
  const { clips, add } = v.head;
  ctx.fillStyle = C.button;
  H.rrect(ctx, b.x + clips.x, b.y + clips.y, clips.w, clips.h, clips.h / 2);
  ctx.fill();
  H.text(ctx, 'Portapapeles', b.x + clips.x + clips.w / 2, b.y + clips.y + clips.h / 2 + 0.5, 12, 500, C.text, 'center');
  if (!add) return;
  const cx = b.x + add.x + add.w / 2;
  const cy = b.y + add.y + add.h / 2;
  ctx.fillStyle = C.button;
  ctx.beginPath(); ctx.arc(cx, cy, add.w / 2, 0, Math.PI * 2); ctx.fill();
  H.stroke(ctx, 1.7, v.view.items.length >= v.view.max ? C.text3 : C.text);
  ctx.beginPath(); ctx.moveTo(cx - 5, cy); ctx.lineTo(cx + 5, cy); ctx.moveTo(cx, cy - 5); ctx.lineTo(cx, cy + 5); ctx.stroke();
}

function drawList(ctx, b, t, v) {
  const { H, C } = M;
  const x = b.x + LEFT.x;
  const y = b.y + TOP;
  const { items, max } = v.view;
  box(ctx, x, y, LEFT.w);
  H.text(ctx, 'Tu bandeja', x + PAD, y + 22, 13.5, 600, C.text, 'left');
  const after = x + PAD + ctx.measureText('Tu bandeja').width + 8;
  const full = items.length >= max;
  H.text(ctx, full ? `Llena · ${files(items.length)}` : files(items.length), after, y + 22.5, 12, 500, full ? C.orange : C.text3, 'left');
  drawHeadButtons(ctx, b, v);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 4, b.y + LIST_Y - 4, LEFT.w - 8, TILE_H + 8);
  ctx.clip();
  for (const tile of v.leaving) drawTile(ctx, b.x + tile.x, b.y + LIST_Y, tile, v);
  for (const tile of v.tiles) drawTile(ctx, b.x + tile.x, b.y + LIST_Y, tile, v);
  ctx.restore();
  drawBar(ctx, b, v);

  // abajo: el aviso del momento o qué se puede hacer con ellos
  const n = v.view.chosen.length;
  const tip = v.view.hint || (n > 1 ? `${n} elegidos · arrástralos juntos afuera`
    : items.length > 1 ? 'Arrástralo afuera · Ctrl + clic elige varios' : 'Arrástralo afuera para usarlo en otra app');
  H.text(ctx, H.fit(ctx, tip, LEFT.w - PAD * 2 - 62, 11.5, 500), x + PAD, b.y + FOOT_Y, 11.5, 500, v.view.hint ? C.text : C.text3, 'left');
  const on = hovered(v, 'tr:clear');
  H.text(ctx, v.view.confirmClear ? '¿Vaciar?' : 'Vaciar', x + LEFT.w - PAD, b.y + FOOT_Y, 11.5, 600, v.view.confirmClear ? C.red : `rgba(255,255,255,${0.5 + 0.5 * on})`, 'right');
}

function drawBar(ctx, b, v) {
  if (v.scroll.max <= 0) return;
  const track = LIST_W;
  const size = Math.max(36, (track * LIST_W) / (LIST_W + v.scroll.max));
  const x = b.x + LIST_X + (track - size) * clamp(v.scroll.y / v.scroll.max, 0, 1);
  ctx.fillStyle = `rgba(255,255,255,${Math.abs(v.scroll.target - v.scroll.y) > 1 ? 0.5 : 0.22})`;
  M.H.rrect(ctx, x, b.y + LIST_Y + TILE_H + 3, size, 3, 1.5);
  ctx.fill();
}

function drawTile(ctx, x, y, tile, v) {
  const { H, C } = M;
  const key = `tr:${tile.id}`;
  const gone = tile.gone || 0;
  const on = gone ? 0 : Math.max(hovered(v, key), hovered(v, `${key}:x`), hovered(v, `${key}:dir`));
  const k = H.easeSpring(tile.k);
  const s = (0.9 + 0.1 * k) * (1 - 0.03 * pressed(v, key)) * (1 - 0.15 * gone);
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.4, 0, 1) * (1 - gone);
  ctx.translate(x + TILE_W / 2, y + TILE_H / 2);
  ctx.scale(s, s);
  ctx.translate(-(x + TILE_W / 2), -(y + TILE_H / 2));
  const mark = clamp(tile.mark, 0, 1);
  if (on > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.08 * on})`; H.rrect(ctx, x, y, TILE_W, TILE_H, TILE_R); ctx.fill(); }
  if (mark > 0.01) {
    ctx.fillStyle = `rgba(10,132,255,${0.22 * mark})`;
    H.rrect(ctx, x, y, TILE_W, TILE_H, TILE_R);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = `rgba(10,132,255,${mark})`;
    H.rrect(ctx, x + 0.75, y + 0.75, TILE_W - 1.5, TILE_H - 1.5, TILE_R - 0.75);
    ctx.stroke();
  }
  ctx.save();
  if (tile.missing) ctx.globalAlpha *= 0.4;
  drawThumb(ctx, x + THUMB.x, y + THUMB.y, tile);
  ctx.restore();
  const lines = nameLines(ctx, tile.name, TILE_W - 14);
  const color = tile.missing ? C.text2 : C.text;
  lines.forEach((line, i) => H.text(ctx, line, x + TILE_W / 2, y + 97.5 + i * 14, 11.5, 600, color, 'center'));
  H.text(ctx, tile.missing ? 'No está' : tile.isDir ? 'Carpeta' : formatSize(tile.size), x + TILE_W / 2, y + 98.5 + lines.length * 14, 11, 500, tile.missing ? C.orange : C.text3, 'center');
  if (tile.badge != null) drawBadge(ctx, x + TILE_W - 15, y + 15, tile.badge, on, v.still);
  const own = tile.missing ? 1 : on;
  if (own > 0.01 && !gone) {
    cornerButton(ctx, x + TILE_W - 15, y + 15, own, hovered(v, `${key}:x`), 'close');
    if (!tile.missing) cornerButton(ctx, x + 15, y + 15, own, hovered(v, `${key}:dir`), 'folder');
  }
  ctx.restore();
}

/** La miniatura (foto, vídeo, PDF…) o la hoja con su extensión. */
function drawThumb(ctx, x, y, tile) {
  const { H } = M;
  const { w, h, r } = THUMB;
  if (tile.photo?.ready && !tile.photo.failed) {
    if (tile.thumbnail) {
      ctx.save();
      ctx.globalAlpha *= tile.photo.k;
      H.rrect(ctx, x, y, w, h, r);
      ctx.save();
      ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x, y, w, h);
      cover(ctx, tile.photo.img, x, y, w, h);
      ctx.restore();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      H.rrect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r - 0.5);
      ctx.stroke();
      if (tile.ext && !PICTURE.test(tile.ext)) { // un vídeo o un PDF: que no parezca una foto
        const label = tile.ext.toUpperCase().slice(0, 5);
        ctx.font = `700 9.5px ${H.FONT}`;
        const tw = ctx.measureText(label).width + 10;
        ctx.fillStyle = 'rgba(0,0,0,0.66)';
        H.rrect(ctx, x + 5, y + h - 20, tw, 15, 7.5);
        ctx.fill();
        H.text(ctx, label, x + 5 + tw / 2, y + h - 12, 9.5, 700, '#fff', 'center');
      }
      ctx.restore();
    } else drawPicture(ctx, tile.photo.img, x + w / 2 - 22, y + h / 2 - 22, 44, 44, { whole: true });
    return;
  }
  if (tile.photo && !tile.photo.failed) return; // se está abriendo: aparece en un instante
  if (tile.isDir) H.folderTile(ctx, x + w / 2 - 30, y + h / 2 - 24, 60);
  else H.docTile(ctx, x + w / 2 - 23, y + h / 2 - 29, 46, tile.ext);
}

/** Llena el recuadro; de una foto muy alta (una captura del teléfono) se ve la parte de arriba. */
function cover(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  if (!iw || !ih) return;
  if (iw / ih >= 0.8) { drawPicture(ctx, img, x, y, w, h); return; }
  const scale = w / iw;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, x, y, w, ih * scale);
}

function cornerButton(ctx, cx, cy, alpha, on, what) {
  const { H } = M;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = on > 0.5 ? '#5A5A60' : '#2E2E32';
  ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.arc(cx, cy, 9.5, 0, Math.PI * 2); ctx.stroke();
  H.stroke(ctx, 1.5, '#fff');
  ctx.beginPath();
  if (what === 'close') { ctx.moveTo(cx - 3.2, cy - 3.2); ctx.lineTo(cx + 3.2, cy + 3.2); ctx.moveTo(cx + 3.2, cy - 3.2); ctx.lineTo(cx - 3.2, cy + 3.2); }
  else { ctx.moveTo(cx - 5, cy + 3.8); ctx.lineTo(cx - 5, cy - 3.6); ctx.lineTo(cx - 1.4, cy - 3.6); ctx.lineTo(cx - 0.2, cy - 2); ctx.lineTo(cx + 5, cy - 2); ctx.lineTo(cx + 5, cy + 3.8); ctx.closePath(); }
  ctx.stroke();
  ctx.restore();
}

/** «Recién llegado»: una marca verde que salta y se va sola (deja sitio a la ✕ al pasar el puntero). */
function drawBadge(ctx, cx, cy, k, on, still) {
  const { H, C } = M;
  const pop = still ? 1 : H.easeSpring(clamp((k - 0.14) / 0.2, 0, 1));
  const out = k > 0.86 ? 1 - (k - 0.86) / 0.14 : 1;
  if (pop <= 0) return;
  ctx.save();
  ctx.globalAlpha *= clamp(out * (1 - on), 0, 1);
  ctx.translate(cx, cy);
  ctx.scale(pop, pop);
  ctx.fillStyle = H.SURF;
  ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
  H.check(ctx, 0, 0, 9, C.green, still ? 1 : clamp((k - 0.2) / 0.1, 0, 1));
  ctx.restore();
}

// ---- La tarjeta de la derecha -------------------------------------------------

function drawSide(ctx, b, t, v) {
  const { H } = M;
  const x = b.x + SIDE.x;
  const y = b.y + TOP;
  box(ctx, x, y, SIDE.w);
  const k = H.easeOut(v.side);
  ctx.save();
  H.rrect(ctx, x, y, SIDE.w, BOX_H, BOX_R);
  ctx.clip();
  ctx.globalAlpha *= k;
  ctx.translate(0, 7 * (1 - k));
  if (v.tools.mode === 'share') drawShare(ctx, x, y, t, v);
  else if (v.tools.mode === 'convert') drawConvert(ctx, x, y, v);
  else drawFile(ctx, x, y, t, v);
  const segments = new Set();
  for (const button of sideButtons(v)) {
    if (button.look === 'segment' && !segments.has(button.row)) {
      segments.add(button.row);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      H.rrect(ctx, b.x + button.x, b.y + button.y, button.w * button.count, button.h, button.h / 2);
      ctx.fill();
    }
    drawButton(ctx, b, button, v);
  }
  ctx.restore();
}

function drawButton(ctx, b, button, v) {
  const { H, C } = M;
  const { key, look, label, white, off } = button;
  if (look === 'none') return;
  const x = b.x + button.x;
  const y = b.y + button.y;
  const { w, h } = button;
  const on = off ? 0 : hovered(v, key);
  const down = off ? 0 : pressed(v, key);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const s = 1 + 0.02 * on - 0.05 * down;
  ctx.save();
  if (off) ctx.globalAlpha *= 0.36;
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.translate(-cx, -cy);
  if (look === 'back') {
    ctx.fillStyle = `rgba(255,255,255,${0.07 + 0.13 * on})`;
    ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
    H.stroke(ctx, 1.8, C.text);
    ctx.beginPath(); ctx.moveTo(cx + 2, cy - 4.5); ctx.lineTo(cx - 2.5, cy); ctx.lineTo(cx + 2, cy + 4.5); ctx.stroke();
  } else if (look === 'text') {
    if (on > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.08 * on})`; H.rrect(ctx, x + 14, y, w - 28, h, h / 2); ctx.fill(); }
  } else if (look === 'segment') {
    if (button.on || on > 0.01) {
      ctx.fillStyle = button.on ? 'rgba(255,255,255,0.18)' : `rgba(255,255,255,${0.07 * on})`;
      H.rrect(ctx, x + 2, y + 2, w - 4, h - 4, (h - 4) / 2);
      ctx.fill();
    }
    H.text(ctx, label, cx, cy + 0.5, button.count > 3 ? 11 : 11.5, button.on ? 600 : 500, button.on ? C.text : C.text2, 'center');
  } else {
    ctx.fillStyle = white ? '#fff' : C.button;
    H.rrect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    if (on > 0.01) {
      ctx.fillStyle = white ? `rgba(0,0,0,${0.1 * on})` : `rgba(255,255,255,${0.12 * on})`;
      H.rrect(ctx, x, y, w, h, h / 2);
      ctx.fill();
    }
    const color = white ? '#000' : C.text;
    const size = h > 30 ? 13 : 12;
    if (button.icon === 'phone') {
      ctx.font = `600 ${size}px ${H.FONT}`;
      const lw = ctx.measureText(label).width;
      const lx = cx - (lw + 18) / 2;
      H.stroke(ctx, 1.5, color);
      H.rrect(ctx, lx, cy - 7, 9, 14, 2.4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(lx + 3.4, cy + 4.4); ctx.lineTo(lx + 5.6, cy + 4.4); ctx.stroke();
      H.text(ctx, label, lx + 18, cy + 0.5, size, 600, color, 'left');
    } else H.text(ctx, label, cx, cy + 0.5, size, 600, color, 'center');
  }
  ctx.restore();
}

/** Lo elegido: cómo es, cómo se llama y cuánto pesa (o el aviso de lo último que pediste). */
function drawFile(ctx, x, y, t, v) {
  const { H, C } = M;
  const { chosen } = v.view;
  const [one] = chosen;
  if (!one) return;
  const cx = x + SIDE.w / 2;
  const w = SIDE.w - 24;
  const single = chosen.length === 1;
  if (v.status && v.tools.error) {
    ctx.font = `500 11.5px ${H.FONT}`;
    const lines = H.wrap(ctx, v.status, w).slice(0, 5);
    if (lines.length > 1) { drawProblem(ctx, cx, y, lines); return; }
  }
  if (single) drawPreview(ctx, x + 12, y + 10, w, 84, one, v.photos[0], hovered(v, 'tr:preview'));
  else drawFan(ctx, cx, y + 53, chosen, v.photos);
  const title = single ? one.name : `${files(chosen.length)} elegidos`;
  ctx.font = `600 13px ${H.FONT}`;
  H.text(ctx, shortName(ctx, title, w), cx, y + 107.5, 13, 600, C.text, 'center');
  const total = chosen.reduce((sum, item) => sum + (item.size || 0), 0);
  const about = one.missing && single ? 'Se movió o se borró' : single ? [one.isDir ? 'Carpeta' : formatSize(one.size), one.folder].filter(Boolean).join(' · ') : formatSize(total);
  const line = v.status || about;
  ctx.font = `500 11.5px ${H.FONT}`;
  const shown = shortName(ctx, line, w - (v.tools.busy ? 20 : 0));
  const color = v.status ? (v.tools.error ? C.red : v.tools.busy ? C.text2 : C.green) : one.missing && single ? C.orange : C.text2;
  const lw = ctx.measureText(shown).width;
  if (v.tools.busy) {
    const sx = cx - lw / 2 - 5;
    H.stroke(ctx, 1.6, C.text2);
    const a = v.still ? 0 : t * 6;
    ctx.beginPath(); ctx.arc(sx - 4, y + 124, 4.5, a, a + 4.4); ctx.stroke();
  }
  H.text(ctx, shown, cx + (v.tools.busy ? 6 : 0), y + 124.5, 11.5, 500, color, 'center');
}

function drawProblem(ctx, cx, y, lines) {
  const { H, C } = M;
  const top = y + 66 - lines.length * 8;
  ctx.fillStyle = C.orange;
  ctx.beginPath(); ctx.arc(cx, top - 14, 10, 0, Math.PI * 2); ctx.fill();
  H.text(ctx, '!', cx, top - 13.5, 14, 800, '#000', 'center');
  lines.forEach((line, i) => H.text(ctx, line, cx, top + 12 + i * 16, 11.5, 500, C.text, 'center'));
}

/** Uno solo: entero, tan grande como quepa. */
function drawPreview(ctx, x, y, w, h, item, photo, on) {
  const { H } = M;
  ctx.save();
  if (item.missing) ctx.globalAlpha *= 0.4;
  if (photo?.ready && !photo.failed) {
    const iw = photo.img.naturalWidth || 1;
    const ih = photo.img.naturalHeight || 1;
    const scale = Math.min(w / iw, h / ih, item.thumbnail ? 2 : 1.75) * (1 + 0.02 * on);
    const pw = iw * scale;
    const ph = ih * scale;
    const px = x + (w - pw) / 2;
    const py = y + (h - ph) / 2;
    ctx.globalAlpha *= photo.k;
    if (item.thumbnail) {
      const r = Math.min(10, pw / 4, ph / 4);
      ctx.save();
      H.rrect(ctx, px, py, pw, ph, r);
      ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(px, py, pw, ph);
      drawPicture(ctx, photo.img, px, py, pw, ph);
      ctx.restore();
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(255,255,255,${0.12 + 0.25 * on})`;
      H.rrect(ctx, px + 0.5, py + 0.5, pw - 1, ph - 1, Math.max(0, r - 0.5));
      ctx.stroke();
    } else drawPicture(ctx, photo.img, px, py, pw, ph, { whole: true });
  } else if (!photo || photo.failed) {
    if (item.isDir) H.folderTile(ctx, x + w / 2 - 42, y + h / 2 - 34, 84);
    else H.docTile(ctx, x + w / 2 - 29, y + h / 2 - 36, 58, item.ext);
  }
  ctx.restore();
}

/** Varios elegidos: hasta tres, en abanico. */
function drawFan(ctx, cx, cy, chosen, photos) {
  const { H } = M;
  const n = Math.min(3, chosen.length);
  for (let i = n - 1; i >= 0; i--) {
    const item = chosen[i];
    const photo = photos[i];
    const turn = i - (n - 1) / 2;
    ctx.save();
    ctx.translate(cx + turn * (n === 2 ? 62 : 52), cy + Math.abs(turn) * 4);
    ctx.rotate(turn * 0.12);
    if (photo?.ready && !photo.failed && item.thumbnail) {
      ctx.fillStyle = H.SURF;
      H.rrect(ctx, -35, -35, 70, 70, 14);
      ctx.fill();
      H.rrect(ctx, -32, -32, 64, 64, 11);
      ctx.clip();
      ctx.globalAlpha *= photo.k;
      cover(ctx, photo.img, -32, -32, 64, 64);
    } else if (item.isDir) H.folderTile(ctx, -30, -24, 60);
    else H.docTile(ctx, -23, -28, 46, item.ext);
    ctx.restore();
  }
}

function drawShare(ctx, x, y, t, v) {
  const { H, C } = M;
  const cx = x + SIDE.w / 2;
  H.text(ctx, 'Enviar al celular', cx + 6, y + 19, 13, 600, C.text, 'center');
  const s = 122;
  ctx.fillStyle = '#fff';
  H.rrect(ctx, cx - s / 2, y + QR_Y, s, s, 12);
  ctx.fill();
  if (v.qr?.ready && !v.qr.failed) {
    ctx.save();
    H.rrect(ctx, cx - s / 2, y + QR_Y, s, s, 12);
    ctx.clip();
    ctx.globalAlpha *= v.qr.k;
    drawPicture(ctx, v.qr.img, cx - s / 2, y + QR_Y, s, s, { whole: true });
    ctx.restore();
  }
  const { networks, link, error } = v.tools;
  const tip = v.status && (error || !v.tools.busy) ? v.status : networks > 1 ? `Red: ${link?.name || ''}  ·  cambiar` : 'Escanéalo en la misma red Wi-Fi';
  H.text(ctx, H.fit(ctx, tip, SIDE.w - 28, 11.5, 500), cx, y + 168, 11.5, 500, v.status ? (error ? C.red : C.green) : C.text2, 'center');
}

function drawConvert(ctx, x, y, v) {
  const { H, C } = M;
  H.text(ctx, 'Convertir', x + SIDE.w / 2 + 6, y + 22, 13, 600, C.text, 'center');
  for (const [label, at, off] of [['Formato', 56], ['Calidad', 90, !v.tools.lossy], ['Tamaño', 124]]) {
    H.text(ctx, label, x + 14, y + at + 0.5, 11.5, 500, off ? C.text3 : C.text2, 'left');
  }
  const color = !v.status ? C.text3 : v.tools.error ? C.red : v.tools.busy ? C.text2 : C.green;
  H.text(ctx, H.fit(ctx, v.status || 'El original no se toca', SIDE.w - 24, 11, 500), x + SIDE.w / 2, y + 156, 11, 500, color, 'center');
}

// ---- Vacía ----------------------------------------------------------------------

function drawEmpty(ctx, b, t, v) {
  const { H, C } = M;
  const x = b.x + WHOLE.x;
  const y = b.y + TOP;
  const cx = x + WHOLE.w / 2;
  box(ctx, x, y, WHOLE.w);
  ctx.save();
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  H.rrect(ctx, x + 7, y + 7, WHOLE.w - 14, BOX_H - 14, BOX_R - 6);
  ctx.stroke();
  ctx.restore();
  H.kitten(ctx, 'durmiendo', cx, y + 58, 30, 0);
  H.sleepZ(ctx, cx + 11, y + 50, 16, v.still ? 0.6 : t);
  H.text(ctx, 'Tu bandeja está vacía', cx, y + 97, 14.5, 600, C.text, 'center');
  H.text(ctx, 'Suelta aquí imágenes o archivos y quedan a mano para llevarlos a otra app.', cx, y + 119, 12.5, 450, C.text2, 'center');
  if (v.view.hint) H.text(ctx, H.fit(ctx, v.view.hint, 480, 11.5, 500), cx, y + 139, 11.5, 500, C.orange, 'center');
  drawHeadButtons(ctx, b, v);
  drawButton(ctx, b, emptyButton(), v);
}

// -----------------------------------------------------------------------------
//  Arrastras algo sobre el panel abierto
// -----------------------------------------------------------------------------

/** El «Suelta aquí» encima del panel, recortado a su forma. */
export function drawDropOver(ctx, isl, dt, still) {
  const what = $('island')?.dataset.drop || '';
  const want = what === 'over' || what === 'landed' ? 1 : 0;
  if (still) Object.assign(over, { x: want, v: 0 });
  else pull(over, want, dt, 300, 0.95);
  if (what === 'landed') { if (landing.at == null) { landing.at = isl.t; landing.from = { ...getDragPoint() }; } }
  else if (what === 'over' || over.x < 0.01) landing.at = null;
  if (over.x < 0.01) return;
  const { H, C } = M;
  const k = clamp(over.x, 0, 1);
  const t = isl.t;
  const W = isl.w.x;
  const h = isl.h.x;
  const x = isl.cx - W / 2;
  const y = isl.top;
  const r = Math.min(isl.r.x, W / 2, h / 2);
  const cx = isl.cx;
  const cy = y + h / 2 - 16;
  const { items, max } = getTray();
  const full = items.length >= max;
  const tone = full ? C.red : BLUE;
  ctx.save();
  M.squirclePath(ctx, x, y, W, h, r, 0.6);
  ctx.clip();
  ctx.fillStyle = `rgba(0,0,0,${0.92 * k})`;
  ctx.fillRect(x, y, W, h);
  ctx.globalAlpha *= k;
  ctx.save();
  ctx.setLineDash([9, 7]);
  ctx.lineDashOffset = still ? 0 : -t * 16;
  ctx.lineWidth = 2;
  ctx.strokeStyle = tone;
  const inset = 14 + 8 * (1 - k);
  H.rrect(ctx, x + inset, y + inset, W - inset * 2, h - inset * 2, Math.max(8, r - inset));
  ctx.stroke();
  ctx.restore();
  const fall = landing.at == null ? 0 : still ? 1 : clamp((t - landing.at) / 0.36, 0, 1);
  const bump = fall >= 1 && !still ? Math.sin(clamp((t - landing.at - 0.36) / 0.22, 0, 1) * Math.PI) : 0;
  if (landing.at == null && !full && !still) {
    for (let i = 0; i < 3; i++) {
      const ph = 1 - ((t * 1.1 + i / 3) % 1);
      H.stroke(ctx, 1.5, `rgba(10,132,255,${0.7 * (1 - ph)})`);
      ctx.beginPath(); ctx.arc(cx, cy, 26 + ph * 26, 0, Math.PI * 2); ctx.stroke();
    }
  }
  ctx.fillStyle = full ? 'rgba(255,90,79,0.2)' : fall >= 1 ? 'rgba(52,210,123,0.22)' : 'rgba(10,132,255,0.22)';
  ctx.beginPath(); ctx.arc(cx, cy, 30 + bump * 4, 0, Math.PI * 2); ctx.fill();
  H.trayIcon(ctx, cx, cy - 4 + bump * 3, 30, full ? C.red : fall >= 1 ? C.green : '#fff');
  if (fall > 0 && fall < 1 && landing.from) {
    // el archivo cae en curva desde donde lo soltaste y se mete en la bandeja
    const e = fall < 0.5 ? 4 * fall ** 3 : 1 - (-2 * fall + 2) ** 3 / 2;
    const { x: fx, y: fy } = landing.from;
    const px = (1 - e) ** 2 * fx + 2 * (1 - e) * e * ((fx + cx) / 2) + e * e * cx;
    const py = (1 - e) ** 2 * fy + 2 * (1 - e) * e * (Math.min(fy, cy) - 40) + e * e * cy;
    ctx.save();
    ctx.globalAlpha *= 1 - H.smooth((fall - 0.75) / 0.25);
    ctx.translate(px, py);
    ctx.rotate(-0.12 + e * 0.5);
    ctx.scale(1 - 0.65 * e, 1 - 0.65 * e);
    H.docTile(ctx, -20, -24, 40, $('drop')?.dataset.ext || '');
    ctx.restore();
  }
  H.text(ctx, full ? 'Bandeja llena' : landing.at == null ? 'Suelta aquí' : 'Guardando…', cx, cy + 56, 18, 600, C.text, 'center');
  H.text(ctx, full ? `Caben ${max}: saca o quita alguno` : 'Se guarda en tu bandeja', cx, cy + 79, 13, 500, C.text2, 'center');
  ctx.restore();
}

// -----------------------------------------------------------------------------
//  Nombres
// -----------------------------------------------------------------------------

/** «Captura de panta…13.png»: se corta en medio, para seguir viendo de qué tipo es. */
export function shortName(ctx, name, w) {
  if (ctx.measureText(name).width <= w) return name;
  const chars = Array.from(name);
  const tail = chars.slice(-7).join('');
  let lo = 0;
  let hi = Math.max(0, chars.length - 7);
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(`${chars.slice(0, mid).join('').trimEnd()}…${tail}`).width <= w) lo = mid;
    else hi = mid - 1;
  }
  return `${chars.slice(0, lo).join('').trimEnd()}…${tail}`;
}

/** El nombre en uno o dos renglones. */
function nameLines(ctx, name, w) {
  const key = `${document.fonts?.status}|${w}|${name}`;
  let lines = written.get(key);
  if (!lines) {
    ctx.font = `600 11.5px ${M.H.FONT}`;
    lines = splitName(ctx, name, w);
    written.set(key, lines);
    if (written.size > 80) written.delete(written.keys().next().value);
  }
  return lines;
}

/** El primer renglón se corta mejor en un espacio o un guion; el segundo guarda el final (con su extensión). */
export function splitName(ctx, name, w) {
  if (ctx.measureText(name).width <= w) return [name];
  const chars = Array.from(name);
  let n = chars.length;
  while (n > 1 && ctx.measureText(chars.slice(0, n).join('')).width > w) n--;
  let cut = n;
  for (let i = n; i >= n * 0.35; i--) if (/[\s_-]/.test(chars[i - 1] || '')) { cut = i; break; }
  return [chars.slice(0, cut).join('').trimEnd(), shortName(ctx, chars.slice(cut).join('').trimStart(), w)];
}
