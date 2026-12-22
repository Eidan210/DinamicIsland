// =============================================================================
//  renderer/modules/clipboard.js — Lo que copiaste (página Portapapeles)
// -----------------------------------------------------------------------------
//  Tarjetas en fila con lo último que copiaste (textos, imágenes, capturas y
//  archivos; hasta 30), los fijados primero. Pulsa una para copiarla otra vez
//  (sube al principio). El dibujo de la isla (michi-panel.js) enseña lo mismo.
//    • Cada tarjeta dice de qué programa vino y cuándo, y se dibuja según lo
//      que parece: un link (con el logo de la web si lo hay), un color, un
//      correo, una ruta, código o texto.
//    • 📌 la fija (hasta 10: no se borran con "Borrar") y ✕ la quita.
//    • "Buscar" filtra (empieza a escribir y va solo ahí); ⏸ pausa el historial.
//  main/clipboard.js guarda la lista (solo en memoria) y nos manda solo el
//  principio de cada texto. Todo se escribe con textContent: lo copiado
//  nunca se interpreta como HTML.
// =============================================================================

import { $, animate, setText, plural, trackScrollEdges } from './utils.js';
import { state } from './state.js';
import { claimPanelPopover, onPanelChange, releasePanelPopover } from './panel.js';
import { getCurrentTab, onTabChange } from './tabs.js';
import { onClockTick } from './clock.js';
import { getSegment, isSegmentVisible, moveSegmentIndicator, onSegmentChange, setSegmentCount } from './clip-page.js';
import { testLight } from './light.js';
import { playClipboardMotion } from './clipboard-motion.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const COPIED_MS = 1100; // lo que dura el "Copiado" sobre la tarjeta
const COPY_ERROR = 'No se pudo copiar. Vuelve a intentarlo.';
const CONFIRM_MS = 3000; // "¿Borrar?" espera la confirmación este tiempo
const HINT_MS = 2600;
const KIND_ICONS = { link: 'i-w-links', email: 'i-k-mail', path: 'i-folder', code: 'i-k-code', text: 'i-k-text', image: 'i-eye', screenshot: 'i-screen-capture', files: 'i-doc' };
const KIND_NAMES = { link: 'Enlace', email: 'Correo', color: 'Color', path: 'Ruta', code: 'Código', text: 'Texto', image: 'Imagen', screenshot: 'Captura', files: 'Archivos' };
const MEDIA_KINDS = ['image', 'screenshot', 'files'];
// Los filtros de arriba: qué tipos entran en cada uno.
const FILTER_KINDS = { image: ['image', 'screenshot'], other: ['email', 'path'] };

/** ¿Entra este elemento con este filtro? (una foto copiada desde una carpeta también es una imagen) */
export function matchesClipFilter(item, filter) {
  if (filter === 'all') return true;
  if (filter === 'pinned') return item.pinned === true;
  if (filter === 'image' && item.picture === true) return true;
  return (FILTER_KINDS[filter] || [filter]).includes(item.kind);
}

// Lo que se ve cuando no hay tarjetas (o en la cabecera, si las hay), según el estado
const STATUS_TEXT = {
  paused: { chip: 'En pausa', title: 'En pausa', text: 'No se guarda lo que copias. Pulsa Reanudar para seguir.' },
  off: { chip: 'Apagado', title: 'Historial desactivado', text: 'El historial está desactivado en los ajustes de Michi.' },
  'old-helper': { chip: 'Actualizar', title: 'El historial necesita una actualización', text: 'Actualiza el servicio de Michi y vuelve a abrir la aplicación.' },
  'no-helper': { chip: 'Sin conexión', title: 'El historial no está disponible', text: 'Comprueba la instalación del servicio de Michi para Windows.' },
  error: { chip: 'Error', title: 'No se pudo vigilar el portapapeles', text: '' },
};

/** El aviso que toca ahora (o null). La pausa manda aunque falte el servicio de Windows. */
function statusInfo() {
  return STATUS_TEXT[clips.paused && clips.status !== 'off' ? 'paused' : clips.status] || null;
}

const listEl = $('clips');
const emptyEl = $('clips-empty');
const emptyTitle = $('clips-empty-title');
const emptyText = $('clips-empty-text');
const stateChip = $('clip-state');
const searchInput = $('clip-search');
const pauseButton = $('clip-pause');
const clearButton = $('clip-clear');
const detail = $('clip-detail');
let filter = 'all';
let detailId = '';
let detailGeneration = 0;
let detailCopiedTimer = null;
// Portapapeles inteligente (Premium): resumen o traducción de Qwen3 en el equipo.
let clipAiEnabled = false;
let detailAi = null; // { action, label, text } mientras se ve el resultado
let clipAiWorking = false;
let detailOriginal = '';
const AI_COPY = { summary: 'Copiar resumen', translate: 'Copiar traducción' };
const AI_WORKING = { summary: 'Michi está resumiendo…', translate: 'Michi está traduciendo…' };

let clips = { status: 'starting', message: '', paused: false, items: [] };
let query = '';
let view = { from: null, filter: '', query: '', items: [] }; // lo que se ve (se calcula solo cuando algo cambia)
let dirty = true; // hay cambios sin dibujar (no dibujamos con la página oculta)
let lastMinute = -1;
let confirmTimer = null;
let hintTimer = null;
let focusId = null; // la tarjeta que acabas de copiar o fijar (que se vea al moverse)
let updateEdges = () => {};
const cards = new Map(); // id → tarjeta (se reutilizan al redibujar)
const changeListeners = [];

// -----------------------------------------------------------------------------
// Estado
// -----------------------------------------------------------------------------

/** Lo que hay (para el widget de Home). */
export function getClips() {
  return clips;
}

/** Avisa a `listener()` cada vez que cambia la lista o el estado. */
export function onClipsChange(listener) {
  changeListeners.push(listener);
}

/** main.js manda la lista y el estado (al arrancar y en cada cambio). */
export function setClips(next) {
  if (!next || typeof next !== 'object') return;
  const previousTop = clips.items[0]?.id;
  clips = {
    status: String(next.status || 'starting'),
    message: String(next.message || ''),
    paused: next.paused === true,
    items: Array.isArray(next.items) ? next.items.filter((item) => item && typeof item.id === 'string') : [],
  };
  setSegmentCount('clips', clips.items.length);
  if (previousTop && clips.items[0]?.id && clips.items[0]?.id !== previousTop) {
    testLight('copy');
  }
  dirty = true;
  if (detailId) {
    const item = clips.items.find(item => item.id === detailId);
    if (!item) closeDetail(); else updateDetailMeta(item);
  }
  if (isSegmentVisible('clips')) render({ flip: true, scrollToStart: clips.items[0]?.id !== previousTop });
  changeListeners.forEach((listener) => listener());
}

/** Lo que se ve con el filtro elegido y lo escrito en "Buscar". Lo usan esta página y el dibujo de la isla. */
export function visibleClips() {
  if (view.from !== clips.items || view.filter !== filter || view.query !== query) {
    view = { from: clips.items, filter, query, items: filterClips(clips.items, filter, query) };
  }
  return view.items;
}

/** Los que entran con ese filtro y tienen todas las palabras: los fijados primero. */
export function filterClips(items, kind, text) {
  const words = normalize(String(text || '')).split(/\s+/).filter(Boolean);
  const matches = items.filter((item) => {
    if (!matchesClipFilter(item, kind)) return false;
    if (!words.length) return true;
    const where = normalize([item.preview, ...(item.names || []), item.source, KIND_NAMES[item.kind], item.picture ? 'Imagen foto' : ''].join(' '));
    return words.every((word) => where.includes(word));
  });
  return [...matches.filter((item) => item.pinned), ...matches.filter((item) => !item.pinned)];
}

/** El filtro elegido ('all', 'image', 'link'…). */
export function getClipFilter() {
  return filter;
}

/** Elige un filtro, como al pulsar su botón. */
export function setClipFilter(name) {
  const buttons = [...document.querySelectorAll('[data-clip-filter]')];
  if (name === filter || !buttons.some((button) => button.dataset.clipFilter === name)) return;
  filter = name;
  buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.clipFilter === name)));
  render();
  listEl.scrollTop = 0;
}

/** Escribe en "Buscar" (o lo borra). */
export function setClipSearch(text) {
  if (searchInput.value !== text) searchInput.value = text;
  if (query === text) return;
  query = text;
  render();
}

/** Lo que se dice cuando no hay ninguna tarjeta: { title, text }. */
export function emptyClipsText() {
  const info = statusInfo();
  const typed = query.trim();
  if (clips.items.length) return { title: 'Nada coincide', text: typed ? `No hay nada copiado con "${typed}".` : 'Prueba otro filtro o copia algo para empezar.' };
  if (info) return { title: info.title, text: info === STATUS_TEXT.error ? clips.message || 'Windows no dejó escuchar el portapapeles.' : info.text };
  return { title: 'Aún no has copiado nada', text: 'Copia un texto o una imagen con Ctrl+C. Lo tendrás a mano durante esta sesión.' };
}

/** Sin mayúsculas ni tildes ("Canción" = "cancion"), para buscar. */
function normalize(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

// -----------------------------------------------------------------------------
// Dibujar
// -----------------------------------------------------------------------------

function render({ flip = false, scrollToStart = false } = {}) {
  dirty = false;
  const before = flip ? measure() : null;
  const items = visibleClips();
  const keep = new Set(items.map((item) => item.id));
  for (const [id, card] of cards) {
    if (keep.has(id)) continue;
    cards.delete(id);
    card.remove();
  }

  const now = Date.now();
  const nodes = [];
  items.forEach((item, index) => {
    // Una rayita separa los fijados de los demás
    if (index > 0 && !item.pinned && items[index - 1].pinned) nodes.push(createDivider());
    let card = cards.get(item.id);
    if (!card) {
      card = createCard(item.id);
      cards.set(item.id, card);
      if (state.initialized && state.isExpanded) card.classList.add('is-new');
    }
    updateCard(card, item, now);
    nodes.push(card);
  });
  listEl.replaceChildren(...nodes);
  if (before) playFlip(before);
  // Lo que acabas de copiar o fijar cambia de sitio: que no se pierda de vista.
  // Y si llega algo nuevo desde otra app, se ve al principio.
  const moved = focusId && cards.get(focusId);
  focusId = null;
  if (moved) reveal(moved);
  else if (scrollToStart && listEl.scrollTop > 0) listEl.scrollTo({ top: 0, behavior: 'smooth' });
  renderStatus(items.length);
  updateEdges();
}

/**
 * Desplaza la fila lo justo para que se vea la tarjeta. (No scrollIntoView:
 * movería también la isla, que recorta lo que se sale.)
 */
function reveal(card) {
  const margin = 8;
  const start = card.offsetTop - margin;
  const end = card.offsetTop + card.offsetHeight + margin;
  if (start < listEl.scrollTop) listEl.scrollTo({ top: Math.max(0, start), behavior: 'smooth' });
  else if (end > listEl.scrollTop + listEl.clientHeight) listEl.scrollTo({ top: end - listEl.clientHeight, behavior: 'smooth' });
}

/** Lo de alrededor: el estado (pausa, sin helper...), "Buscar", vacío. */
function renderStatus(visibleCount) {
  if ($('clip-results')) setText($('clip-results'), plural(visibleCount, 'elemento', 'elementos'));
  const info = statusInfo();
  const total = clips.items.length;
  pauseButton.setAttribute('aria-pressed', String(clips.paused));
  pauseButton.title = clips.paused ? 'Seguir guardando lo que copio' : 'Pausar: no guardar lo que copie';
  pauseButton.setAttribute('aria-label', clips.paused ? 'Seguir' : 'Pausar');
  pauseButton.disabled = clips.status === 'off';
  clearButton.disabled = !clips.items.some((item) => !item.pinned);

  // Con tarjetas, el estado va en una etiqueta pequeña en la cabecera
  stateChip.hidden = !info || total === 0;
  if (info) {
    setText(stateChip, info.chip);
    stateChip.dataset.status = clips.status;
  }

  emptyEl.hidden = visibleCount > 0;
  listEl.hidden = visibleCount === 0;
  if (visibleCount > 0) return;
  emptyEl.dataset.status = info ? clips.status : '';
  const empty = emptyClipsText();
  setText(emptyTitle, empty.title);
  setText(emptyText, empty.text);
}

function createDivider() {
  const divider = document.createElement('span');
  divider.className = 'clip-divider';
  divider.setAttribute('aria-hidden', 'true');
  return divider;
}

/** Una tarjeta vacía (updateCard la rellena). */
function createCard(id) {
  const card = document.createElement('div');
  card.className = 'clip';
  card.dataset.id = id;
  card.tabIndex = 0;
  card.setAttribute('role', 'listitem');

  const top = el('span', 'clip-top');
  top.append(el('span', 'clip-kind'), el('span', 'clip-source'), el('span', 'clip-time'));
  const color = el('span', 'clip-color');
  const thumb = document.createElement('img');
  thumb.className = 'clip-thumb';
  thumb.alt = '';
  thumb.hidden = true;
  thumb.draggable = false;
  color.append(thumb);
  const text = el('span', 'clip-text');
  const foot = el('span', 'clip-foot');

  // La chincheta, a la derecha del todo: en los fijados se ve siempre
  const actions = el('span', 'clip-actions');
  actions.append(iconButton('clip-preview', 'i-resize', 'Ver texto completo'), iconButton('clip-folder', 'i-folder', 'Ver en su carpeta'), iconButton('clip-remove', 'i-close', 'Quitar'), iconButton('clip-pin', 'i-pin', 'Fijar'));

  const copied = el('span', 'clip-copied');
  copied.append(svgIcon('i-check-mark'), document.createTextNode('Copiado'));

  card.append(top, color, text, foot, actions, copied);
  card.addEventListener('animationend', (event) => {
    if (event.target === card) card.classList.remove('is-new');
  });
  return card;
}

/** Pone en la tarjeta los datos de su elemento. */
function updateCard(card, item, now) {
  const kind = KIND_NAMES[item.kind] ? item.kind : 'text';
  card.dataset.kind = kind;
  card.dataset.pinned = String(item.pinned);
  // una foto copiada desde una carpeta se vuelve a copiar al pulsarla: su carpeta tiene su propio botón
  card.dataset.folder = String(kind === 'files' && item.copies !== false);

  const [top, color, text, foot, actions] = card.children;
  const [kindEl, sourceEl, timeEl] = top.children;
  fillKindIcon(kindEl, item, kind);
  setText(sourceEl, item.source || KIND_NAMES[kind]);
  setText(timeEl, timeAgo(item.time, now));
  timeEl.dataset.time = String(item.time);

  // Un color: la muestra grande. Una imagen o una captura: su miniatura.
  const swatch = kind === 'color' && isColor(item.color) ? item.color : '';
  const picture = MEDIA_KINDS.includes(kind) && typeof item.thumb === 'string' && item.thumb.startsWith('data:image/') ? item.thumb : '';
  const thumb = color.querySelector('.clip-thumb');
  color.hidden = !swatch && !picture;
  color.dataset.thumb = String(Boolean(picture));
  if (thumb) {
    thumb.hidden = !picture;
    if (picture && thumb.getAttribute('src') !== picture) thumb.src = picture;
    if (!picture) thumb.removeAttribute('src');
  }
  if (swatch) {
    color.style.setProperty('--swatch', swatch);
    card.style.setProperty('--swatch-accent', swatch);
  }
  const copiedLabel = card.querySelector('.clip-copied')?.lastChild;
  if (copiedLabel) copiedLabel.textContent = item.copies === false ? 'En el Explorador' : 'Copiado';

  setText(text, previewText(item, kind));
  setText(foot, footText(item, kind));

  const pin = actions.querySelector('.clip-pin');
  pin.setAttribute('aria-pressed', String(item.pinned));
  pin.title = item.pinned ? 'Soltar' : 'Fijar';
  pin.setAttribute('aria-label', item.pinned ? 'Soltar' : 'Fijar');

  const what = item.source ? `de ${item.source}` : KIND_NAMES[kind].toLowerCase();
  card.title = `${item.preview.slice(0, 280)}${item.length > 280 ? '…' : ''}`;
  card.setAttribute('aria-label', `${KIND_NAMES[kind]} ${what}${item.pinned ? ', fijado' : ''}: ${item.preview.slice(0, 80)}`);
}

/** El icono de arriba a la izquierda: el logo de la web, la muestra de color o el del tipo. */
function fillKindIcon(element, item, kind) {
  const key = item.logo?.path ? `logo:${item.logo.path.length}:${item.logo.hex}` : `${kind}:${item.color || ''}`;
  if (element.dataset.key === key) return;
  element.dataset.key = key;
  element.dataset.logo = String(Boolean(item.logo?.path));
  element.style.removeProperty('--logo-color');
  element.style.removeProperty('--swatch');

  if (item.logo?.path) {
    // El logo (de Simple Icons) con el color de su marca, como los links de Focus
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('clip-logo');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', item.logo.path);
    svg.append(path);
    element.replaceChildren(svg);
    if (/^#[0-9a-f]{6}$/i.test(item.logo.hex)) element.style.setProperty('--logo-color', item.logo.hex);
    return;
  }
  if (kind === 'color' && isColor(item.color)) {
    element.replaceChildren(el('span', 'clip-dot'));
    element.style.setProperty('--swatch', item.color);
    return;
  }
  element.replaceChildren(svgIcon(KIND_ICONS[kind] || 'i-k-text'));
}

/** Lo que se lee en la tarjeta. */
function previewText(item, kind) {
  if (kind === 'files') return (Array.isArray(item.names) && item.names.length ? item.names.join(', ') : item.preview).slice(0, 300);
  if (kind === 'image' || kind === 'screenshot') return '';
  let text = item.preview;
  if (kind === 'link') text = text.trim().replace(/^https?:\/\/(www\.)?/i, '');
  if (kind === 'text') text = text.replace(/\n{3,}/g, '\n\n');
  // Sin líneas vacías al principio ni espacios al final (la tarjeta es pequeña)
  return text.replace(/^\s*\n/, '').trimEnd();
}

/** La línea de abajo: el dominio, cuántas líneas o cuántos caracteres. */
function footText(item, kind) {
  if (kind === 'link') return item.host || 'Enlace';
  if (kind === 'email') return 'Correo';
  if (kind === 'color') return 'Color';
  if (kind === 'path') return 'Ruta';
  if (kind === 'image' || kind === 'screenshot') return item.width && item.height ? `${item.width}×${item.height}` : KIND_NAMES[kind];
  if (kind === 'files') {
    const what = item.picture ? plural(item.count || 1, 'foto', 'fotos') : plural(item.count || 1, 'archivo', 'archivos');
    return `${what} · ${item.copies === false ? 'Toca para ver la carpeta' : 'Toca para copiarla'}`;
  }
  if (item.lines > 1) return plural(item.lines, 'línea', 'líneas');
  return plural(item.length, 'carácter', 'caracteres').replace(/^\d+/, (n) => Number(n).toLocaleString('es-ES'));
}

/** "ahora", "5 min", "2 h", "ayer"... */
function timeAgo(time, now) {
  const seconds = Math.max(0, (now - time) / 1000);
  if (seconds < 45) return 'ahora';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'ayer' : `${days} d`;
}

function isColor(value) {
  return typeof value === 'string' && value.length < 64 && CSS.supports('color', value);
}

// Pequeños ayudantes para crear elementos
function el(tag, className) {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

function svgIcon(symbol) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${symbol}`);
  svg.append(use);
  return svg;
}

function iconButton(className, symbol, label) {
  const button = el('button', `clip-action ${className}`);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(svgIcon(symbol));
  return button;
}

// -----------------------------------------------------------------------------
// FLIP: al subir una tarjeta al principio, las demás se deslizan a su sitio
// -----------------------------------------------------------------------------

function measure() {
  const positions = new Map();
  for (const [id, card] of cards) if (card.isConnected) {const rect=card.getBoundingClientRect();positions.set(id, {x:rect.left,y:rect.top});}
  return positions;
}

function playFlip(before) {
  for (const [id, card] of cards) {
    const old = before.get(id);
    if (old === undefined) continue;
    const rect = card.getBoundingClientRect();
    const dx = old.x - rect.left, dy = old.y - rect.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    const animation = animate(card, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], {
      duration: 520,
      easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
    });
    // La que se mueve hacia el principio pasa por encima de las demás
    if (animation && dx > 0) {
      card.style.zIndex = '2';
      animation.finished.finally(() => card.style.removeProperty('z-index')).catch(() => {});
    }
  }
}

// -----------------------------------------------------------------------------
// Acciones
// -----------------------------------------------------------------------------

async function copyClip(id) {
  let ok = false;
  try { ok = await window.notch.clipboard.copy(id); } catch {}
  if (!ok) {
    showHint(COPY_ERROR);
    return false;
  }
  if (stateChip.dataset.status === 'hint' && stateChip.textContent === COPY_ERROR) {
    clearTimeout(hintTimer);
    renderStatus(visibleClips().length);
  }
  return true;
}

/** Vuelve a copiar un elemento desde el dibujo de la isla. Devuelve (Promise) si se pudo. */
export function copyClipAgain(id) {
  focusId = String(id);
  return copyClip(focusId);
}

async function copyCard(card) {
  focusId = card.dataset.id;
  if (!await copyClip(card.dataset.id)) return;
  card.classList.add('is-copied');
  playClipboardMotion(card.querySelector('.clip-copied svg'));
  clearTimeout(card.copiedTimer);
  card.copiedTimer = setTimeout(() => card.classList.remove('is-copied'), COPIED_MS);
}

function updateDetailMeta(item) {
  detail.dataset.kind = item.kind;
  if (!detailAi) {
    setText($('clip-detail-title'), KIND_NAMES[item.kind] || 'Texto');
    setText($('clip-detail-meta'), item.source || 'Portapapeles');
  }
  setText($('clip-detail-length'), `${Number(item.length || 0).toLocaleString('es-ES')} caracteres`);
  setText($('clip-detail-pin'), item.pinned ? 'Soltar' : 'Fijar');
  $('clip-detail-pin').setAttribute('aria-pressed', String(item.pinned));
}

async function openDetail(id) {
  const item = clips.items.find(item => item.id === id);
  if (!item) return;
  const generation = ++detailGeneration; if (typeof claimPanelPopover === 'function') claimPanelPopover(closeDetail);
  detailId = id; detail.hidden = false; updateDetailMeta(item);
  clearTimeout(detailCopiedTimer);
  $('clip-pane-clips').inert = true;
  $('clip-detail-text').textContent = 'Cargando texto…'; $('clip-detail-copy').disabled = true;
  setText($('clip-detail-copy'), 'Copiar texto');
  detailAi = null; detailOriginal = ''; renderClipAi(false);
  try {
    const result = await window.notch.clipboard.read(id);
    if (generation !== detailGeneration || detail.hidden) return;
    $('clip-detail-text').textContent = result?.text ?? 'Este elemento ya no está disponible.';
    $('clip-detail-copy').disabled = !result;
    detailOriginal = result?.text || '';
    renderClipAi(Boolean(result));
    if (isSegmentVisible('clips')) $('clip-detail-text').focus();
  } catch {if (generation === detailGeneration) $('clip-detail-text').textContent='No se pudo abrir. Cierra la vista previa e inténtalo otra vez.';}
}

/** Botones de resumir/traducir/ver original según lo que se ve en la vista previa. */
function renderClipAi(available, working = false) {
  const show = clipAiEnabled && available;
  for (const id of ['clip-detail-summary', 'clip-detail-translate']) {
    const button = $(id);
    if (!button) continue;
    button.hidden = !show || Boolean(detailAi);
    button.disabled = working;
  }
  const original = $('clip-detail-original');
  if (original) original.hidden = !detailAi;
}

function showOriginal() {
  detailAi = null;
  const item = clips.items.find(item => item.id === detailId);
  if (item) updateDetailMeta(item);
  $('clip-detail-text').textContent = detailOriginal;
  setText($('clip-detail-copy'), 'Copiar texto');
  renderClipAi(Boolean(detailOriginal));
}

async function runClipAi(action) {
  const id = detailId;
  const generation = detailGeneration;
  if (!id || !detailOriginal || detailAi || clipAiWorking) return;
  renderClipAi(true, true);
  $('clip-detail-copy').disabled = true;
  $('clip-detail-text').textContent = AI_WORKING[action];
  clipAiWorking = true;
  let result;
  try { result = await window.notch.plus.clipAi(id, action); } catch (error) { result = { ok: false, error: error.message }; }
  if (generation === detailGeneration) clipAiWorking = false;
  if (generation !== detailGeneration || detail.hidden || id !== detailId) return;
  $('clip-detail-copy').disabled = false;
  if (!result?.ok) {
    $('clip-detail-text').textContent = detailOriginal;
    renderClipAi(true);
    if (result?.error !== 'cancelled') showHint(result?.error || 'No se pudo usar la IA local');
    return;
  }
  detailAi = { action, label: result.label, text: result.text };
  setText($('clip-detail-title'), result.label);
  setText($('clip-detail-meta'), result.truncated ? 'Qwen3 · solo el principio del texto' : 'Qwen3 · en tu equipo');
  $('clip-detail-text').textContent = result.text;
  setText($('clip-detail-copy'), AI_COPY[action]);
  renderClipAi(true);
}

/** Lo llama premium-tools.js cuando Michi Premium está activo. */
export function enableClipboardAi() {
  clipAiEnabled = true;
  if (detailId && !detail.hidden) renderClipAi(Boolean(detailOriginal));
}

function closeDetail() {
  if (clipAiWorking) window.notch.plus?.cancelClipAi();
  clipAiWorking = false;
  detailAi = null;
  detailGeneration++;
  const previousId = detailId; detailId = ''; detail.hidden = true; if (typeof releasePanelPopover === 'function') releasePanelPopover(closeDetail);
  $('clip-pane-clips').inert = false;
  clearTimeout(detailCopiedTimer);
  if (isSegmentVisible('clips')) cards.get(previousId)?.focus({preventScroll:true});
}

async function togglePin(card) {
  const pinned = card.dataset.pinned !== 'true';
  focusId = card.dataset.id;
  try {const result = await window.notch.clipboard.pin(card.dataset.id, pinned);if (result?.error === 'too-many') showHint('Como mucho 10 fijados');}
  catch {showHint('No se pudo fijar el texto');}
}

function removeCard(card) {
  card.classList.add('is-leaving');
  // Esperamos a que se vaya (o enseguida, sin animaciones) y se lo pedimos a main.js
  const done = () => window.notch.clipboard.remove(card.dataset.id);
  const animation = animate(card, [{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.85 }], { duration: 180, easing: 'ease-in', fill: 'forwards' });
  if (animation) animation.finished.then(done, done);
  else done();
}

/** "Borrar" pide confirmación: el primer clic lo pone en rojo ("¿Borrar?"). */
function onClearClick() {
  if (clearButton.dataset.confirm !== 'true') {
    clearButton.dataset.confirm = 'true';
    setText(clearButton, '¿Borrar?');
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(resetClearButton, CONFIRM_MS);
    return;
  }
  resetClearButton();
  window.notch.clipboard.clear();
}

function resetClearButton() {
  clearTimeout(confirmTimer);
  clearButton.dataset.confirm = 'false';
  setText(clearButton, 'Borrar');
}

/** Un mensaje corto en la cabecera (en el sitio de la etiqueta de estado). */
function showHint(text) {
  stateChip.hidden = false;
  stateChip.dataset.status = 'hint';
  setText(stateChip, text);
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => renderStatus(visibleClips().length), HINT_MS);
}

/** Las horas ("5 min") se ponen al día una vez por minuto mientras se ven. */
function refreshTimes(now) {
  const minute = Math.floor(now.getTime() / 60000);
  if (minute === lastMinute || !isSegmentVisible('clips')) return;
  lastMinute = minute;
  for (const timeEl of listEl.querySelectorAll('.clip-time')) setText(timeEl, timeAgo(Number(timeEl.dataset.time), now.getTime()));
}

/** Al enseñar la página: dibuja lo pendiente. */
function onShow() {
  moveSegmentIndicator(false);
  if (dirty || getSegment() === 'clips') render();
}

export function initClipboard() {
  updateEdges = trackScrollEdges(listEl);

  // Pulsar una tarjeta la copia; sus botones fijan o quitan.
  listEl.addEventListener('click', (event) => {
    const card = event.target.closest('.clip');
    if (!card || card.classList.contains('is-leaving')) return;
    if (event.target.closest('.clip-pin')) togglePin(card);
    else if (event.target.closest('.clip-preview')) openDetail(card.dataset.id);
    else if (event.target.closest('.clip-folder')) window.notch.clipboard.showInFolder(card.dataset.id);
    else if (event.target.closest('.clip-remove')) removeCard(card);
    else copyCard(card);
  });
  listEl.addEventListener('keydown', (event) => {
    const card = event.target.closest?.('.clip');
    if (!card || event.target !== card) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      copyCard(card);
    } else if (event.key === 'Delete') {
      event.preventDefault();
      removeCard(card);
    } else if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) {
      event.preventDefault();event.stopPropagation();
      const list = [...listEl.querySelectorAll('.clip')], index = list.indexOf(card);
      const delta = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-2,ArrowDown:2}[event.key];
      const next = list[Math.max(0,Math.min(list.length-1,index+delta))];
      next?.focus({preventScroll:true});if(next)reveal(next);
    }
  });
  document.querySelectorAll('[data-clip-filter]').forEach((button) => button.addEventListener('click', () => setClipFilter(button.dataset.clipFilter)));
  $('clip-detail-close')?.addEventListener('click',closeDetail);
  $('clip-detail-pin')?.addEventListener('click',async()=>{
    const item=clips.items.find(item=>item.id===detailId);if(!item)return;
    try{const result=await window.notch.clipboard.pin(detailId,!item.pinned);if(result?.error==='too-many')showHint('Como mucho 10 fijados')}catch{showHint('No se pudo fijar el texto')}
  });
  $('clip-detail-copy')?.addEventListener('click', async (event) => {
    const id = detailId;
    const button = event.currentTarget;
    const ai = detailAi;
    if (ai) {
      try { await navigator.clipboard.writeText(ai.text); } catch { showHint(COPY_ERROR); return; }
    } else if (!id || !await copyClip(id)) return;
    if (id !== detailId) return;
    setText(button, 'Copiado');
    playClipboardMotion(button);
    clearTimeout(detailCopiedTimer);
    detailCopiedTimer = setTimeout(() => setText(button, detailAi ? AI_COPY[detailAi.action] : 'Copiar texto'), COPIED_MS);
  });
  document.querySelectorAll('[data-clip-ai]').forEach(button => button.addEventListener('click', () => void runClipAi(button.dataset.clipAi)));
  $('clip-detail-original')?.addEventListener('click', showOriginal);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&isSegmentVisible('clips')&&!detail.hidden){event.preventDefault();event.stopPropagation();closeDetail()}
  },true);

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    render();
  });
  searchInput.addEventListener('keydown', (event) => {
    // Esc borra la búsqueda (y, si ya está vacía, cierra el panel como siempre)
    if (event.key === 'Escape' && searchInput.value) {
      event.preventDefault();
      searchInput.value = '';
      query = '';
      render();
    }
  });

  // Empieza a escribir en la página y va directo a "Buscar"
  document.addEventListener('keydown', (event) => {
    if (!isSegmentVisible('clips') || !detail.hidden || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key.length !== 1 || event.key === ' ') return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))) return;
    searchInput.focus();
  });

  pauseButton.addEventListener('click', () => window.notch.clipboard.pause(!clips.paused));
  clearButton.addEventListener('click', onClearClick);

  onClockTick(refreshTimes);
  onPanelChange((expanded) => {
    if (expanded && getCurrentTab() === 'clipboard') onShow();
    if (!expanded) resetClearButton();
  });
  onTabChange((tab) => {
    if (tab === 'clipboard') onShow();
  });
  onSegmentChange((name) => {
    if(name!=='clips' && !detail.hidden)closeDetail();
    if (name === 'clips') render();
  });
  window.notch.clipboard.onChange(setClips);
}

/** El estado inicial (al arrancar). */
export function loadClipboard(initial) {
  if (initial) setClips(initial);
  else renderStatus(0);
}

