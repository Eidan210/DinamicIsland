// =============================================================================
//  renderer/modules/michi-panel.js — El panel abierto, dibujado como el borrador
// -----------------------------------------------------------------------------
//  michi-lienzo.js pinta la isla con el dibujo del borrador; este módulo hace lo
//  mismo con el panel abierto (Inicio, Música, Focus, IA, Gaming, Notas,
//  Portapapeles, Bandeja, Agenda y Audífonos): le pasa al dibujo tus datos de
//  verdad y convierte cada clic sobre el dibujo en el botón de verdad que ya
//  existía. El Portapapeles y la Bandeja tienen su propio módulo
//  (michi-portapapeles.js y michi-bandeja.js).
//
//  Lo que se escribe (la caja de la IA, tu nota y el buscador del
//  portapapeles) son los campos de texto de siempre, colocados encima del
//  dibujo, sin fondo, para que se vean como en el borrador.
//
//  Lo que el borrador no muestra sigue a un clic: «Más» → «Vista completa»
//  abre la página de antes de esa sección (sesiones de Claude Code, tareas y
//  memoria de la nota, eventos y tareas de la agenda, detalle de un copiado…).
// =============================================================================

import { drawLineField, drawNoteField, noteTitleLive, noteWheel, noteScrolling } from './campo-dibujado.js';
import { state } from './state.js';
import { isMotionReduced } from './utils.js';
import { getCurrentTab, getVisibleTabs, showTab } from './tabs.js';
import { getMediaPosition, getMediaArt, toggleMedia, skipTrack, seekTo } from './music.js';
import { getLyricsView, singSeconds } from './lyrics.js';
import { LYRIC_LEAD, lyricPositionAt } from './song-clock.js';
import { createClaudeLink } from '../claude-link.js';
import { clipboardData, clipboardField, clipboardHits, clipboardWheel } from './michi-portapapeles.js';
import { trayData, trayHits, trayWheel } from './michi-bandeja.js';
import { getSegment, showSegment } from './clip-page.js';
import { askRepaint, dropPictures } from './michi-fotos.js';
import { getAgendaView, selectAgendaDay, moveAgendaMonth } from './agenda.js';
import { chatFailure, retryChat } from './chat.js';
import { memoryRow, undoRow } from './michi-memoria.js';
import { countData, rowText, timerAction } from './timers.js';
import { closeList, drawList, drawOutputButton, feedList, hasNotices, initLists, listHits, listOpen, listScrolling, listWheel, noticesUnread, outputButtonHit, outputs, toggleList } from './michi-listas.js';
import { agendaField, agendaHits, agendaList, agendaMoving, agendaWheel } from './michi-agenda.js';
import { syncPanelSkin } from './michi-fondo.js';
import { setPageOpener } from './notices.js';
import { closeDetail, connecting, detailOpen, feedSessions, filtered, openDetail, otherField, resetSessions, sessionsHits, sessionsKey, sessionsMoving, sessionsWheel, setConnecting } from './michi-sesiones.js';
import { budsHits, explainOff, feedBuds, offLocked, resetBuds } from './michi-audifonos.js';
import { CHARLA_H, charlaField, charlaHits, charlaMenu, charlaMoving, charlaOpen, charlaShift, charlaWheel, closeCharla, closePlus, dropCharla, feedCharla, openCharla, resetCharla } from './michi-charla.js';
import { HERO, pileData, pileHits, pileMoving, pileOnClock, pileWheel } from './michi-pila.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;

export const PANEL_OF = {
  home: 'panelInicio',
  music: 'panelMusica',
  focus: 'panelFocus',
  ai: 'panelIA',
  gaming: 'panelGaming',
  note: 'panelNotas',
  clipboard: 'panelPortapapeles',
  agenda: 'panelAgenda',
};
// La IA falló: qué pasó, ahí mismo, y los botones que lo resuelven (delante de las ideas de siempre)
const IA_CHIPS = ['Resumir', 'Explicar', 'Mejorar texto', 'Crear pasos'];
const IA_FIX = { 'Ver uso': () => window.notch.ia.openUsage(), Conectar: () => window.notch.openCasaDeClawd('sec-ia'), 'Sin usar mi PC': () => retryChat({ computer: false }), Reintentar: () => retryChat() };
function iaChips(failed) {
  if (!failed) return IA_CHIPS;
  return [...(failed.usage ? ['Ver uso'] : []), ...(failed.connect ? ['Conectar'] : []), ...(failed.needsAgent ? ['Sin usar mi PC'] : []), ...(failed.retry ? ['Reintentar'] : []), ...IA_CHIPS];
}
const PAGE_LABEL = { home: 'Inicio', music: 'Música', focus: 'Focus', ai: 'IA', gaming: 'Gaming', note: 'Notas', clipboard: 'Portapapeles', agenda: 'Agenda' };
const BAR_PAGES = 4; // las demás van en «Más»
let pagesKey = '';
let pages = { bar: ['home', 'music', 'focus', 'ai'], more: ['gaming', 'note', 'clipboard', 'agenda'] };

/** Tus páginas, en tu orden y sin las que ocultaste en Ajustes › Píldoras y páginas. */
function readPages(isl) {
  const shown = getVisibleTabs(), key = shown.join();
  if (key === pagesKey) return pages;
  pagesKey = key;
  pages = { bar: shown.slice(0, BAR_PAGES), more: shown.slice(BAR_PAGES) };
  M.H.setTabs(pages.bar.map((name) => ({ label: PAGE_LABEL[name], proto: PANEL_OF[name] })));
  if (isl?.tab) isl.tab.x = isl.tab.target = M.H.tabIndex(isl.state);
  return pages;
}
const MODELS = { gemini: 'Gemini', claude: 'Claude', chatgpt: 'ChatGPT', codex: 'ChatGPT', local: 'Local', both: 'Gemini' };
const ANC_MODES = ['off', 'cancellation', 'transparency', 'adaptive'];
/** Las opciones de «Más»: tus otras páginas (la Bandeja va con el Portapapeles) y lo que no es una página. */
function moreItems() {
  const items = [];
  for (const name of pages.more) {
    items.push([name, PAGE_LABEL[name]]);
    if (name === 'clipboard') items.push(['tray', 'Bandeja']);
  }
  if (pages.bar.includes('clipboard')) items.push(['tray', 'Bandeja']);
  items.push(['airpods', 'Audífonos']);
  if ([...pages.bar, ...pages.more].includes('ai')) items.push(['sessions', 'Sesiones de Claude Code']);
  items.push(['full', 'Vista completa de esta sección']);
  return items;
}

// «Vista completa»: la sección que se ve con su página de antes (hasta cambiar de sección o cerrar)
let fullView = '';
const menu = { open: false, k: 0, v: 0 };
// menú de modelos de la IA (se abre al tocar el modelo, como en el teléfono)
const models = { open: false };
const MODEL_ROWS = [
  ['gemini', 'Gemini', 'Rápida y ve tu pantalla'],
  ['claude', 'Claude', 'Piensa con calma'],
  ['chatgpt', 'ChatGPT', 'Codex, solo texto'],
  ['local', 'Local', 'Gratis y sin internet'],
];
// el puntero sobre la isla (en coordenadas de la isla) para que los botones respondan al pasar y al presionar
const ptr = { x: -1, y: -1, in: false, down: false };
const hover = { key: '', busy: false };
const springs = new Map(); // valores que se deslizan con muelle (selecciones, interruptores)
let lastTab = '';
let reveal = { at: -99, from: 0, id: '' };
// Respuesta larga en el panel de IA: el panel crece hasta 4 líneas más y lo demás se lee con la rueda
const IA_LINE = 22, IA_MAX_EXTRA = 4;
const iaScroll = { y: 0, target: 0, max: 0, id: '' };
let iaMeasure = null;
const IA_BASE_H = 362; // con la fila de atajos (antes 300)
let iaMore = 0; // lo que la respuesta hace crecer la vista corta
export function iaGrow() { return iaMore; }
export function iaScrolling() { return charlaMoving() || Math.abs(iaScroll.target - iaScroll.y) > 0.3 || Math.abs(memTarget - memK) > 0.003; }
/** La rueda sobre la respuesta del panel de IA: baja o sube el texto. Devuelve si la usó. */
function iaWheel(dy) {
  if (iaScroll.max <= 0) return false;
  iaScroll.target = clamp(iaScroll.target + dy * 0.6, 0, iaScroll.max);
  return true;
}
let lastAnswer = { id: '', text: '' };

/** La rueda sobre el panel dibujado. Devuelve si la usó. */
export function panelWheel(proto, event) {
  if (listOpen()) return listWheel(event.deltaY);
  if (menuOpen()) return false;
  if (proto === 'panelInicio') {
    const rect = $('island').getBoundingClientRect(), x = event.clientX - rect.left, y = event.clientY - rect.top;
    return x > HERO.x && x < HERO.x + HERO.w && y > HERO.y && pileWheel(event.deltaY);
  }
  if (proto === 'panelIA') return charlaOpen() ? (event.target === $('chat-input') && noteWheel(event.target, event.deltaY)) || charlaWheel(event.deltaY) : iaWheel(event.deltaY);
  if (proto === 'panelSesiones' && sessionsWheel(event)) return true;
  if (proto === 'panelSesiones') return permWheel(event.deltaY);
  if (proto === 'panelNotas') return noteWheel($('note-text'), event.deltaY);
  if (proto === 'panelAgenda') return agendaWheel(event.deltaY);
  if (proto === 'panelPortapapeles') return clipboardWheel(event.deltaY);
  if (proto === 'panelBandeja') return trayWheel(event);
  if (proto === 'panelMusica') return plainWheel(event.deltaY);
  return false;
}

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;

function spring(key, target, dt, k = 260, z = 0.78) {
  let s = springs.get(key);
  if (!s) { s = { x: target, v: 0 }; springs.set(key, s); }
  s.v += ((target - s.x) * k - s.v * 2 * z * Math.sqrt(k)) * dt;
  s.x += s.v * dt;
  return s.x;
}

/** ¿Qué panel del borrador toca ahora? ('' = la página de HTML de siempre) */
// Cambio de pestaña desde el dibujo: el dibujo cambia al instante y la página de HTML de atrás
// (que no se ve) cambia cuando termina la animación. Antes el HTML cambiaba en el mismo clic y el
// navegador tenía que medir toda la página (60-110 ms congelado justo al empezar la animación).
const TAB_SWAP_MS = 620;
let pendingTab = '';
let pendingTimer = 0;
const curTab = () => pendingTab || getCurrentTab();
function goTab(name) {
  if ($('island')?.dataset.michiCanvas !== 'on' || !state.isExpanded) { flushTab(); showTab(name); return; }
  pendingTab = name;
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(flushTab, TAB_SWAP_MS);
}
/** Hace ya el cambio de pestaña que estaba esperando (antes de cualquier otro clic del panel). */
export function flushTab() {
  clearTimeout(pendingTimer);
  if (!pendingTab) return;
  const name = pendingTab;
  pendingTab = '';
  showTab(name);
}

// En Notas se dibuja solo la nota rápida. Tareas y Memoria son páginas de verdad: si te quedaste en una,
// al volver a abrir se ve esa (antes salía «Memoria» elegida con la nota rápida al lado)
const NOTE_PARTS = ['note', 'tasks', 'memory'];
function notePart() {
  return NOTE_PARTS.find((k) => $(`note-tab-${k}`)?.getAttribute('aria-selected') === 'true') || 'note';
}
function leaveFull(tab) {
  if (tab === 'note' && notePart() !== 'note') $('note-tab-note')?.click();
  fullView = '';
}

export function panelProto() {
  const tab = curTab();
  if (tab !== lastTab) { lastTab = tab; fullView = ''; menu.open = false; models.open = false; closeList(); }
  // la lista de avisos (al pulsar un aviso o con la campana) está en la página: dibujado encima, el panel la tapaba
  if ($('notices')?.classList.contains('is-open')) return '';
  if (state.airpodsOpen) return 'panelAudifonos';
  if (tab === 'note' && notePart() !== 'note') fullView = 'note';
  if (fullView === tab) return '';
  // Formularios y detalles que el borrador no dibuja: se ven con su página de siempre
  if (tab === 'agenda' && [...document.querySelectorAll('#agenda-task-drawer, #agenda-event-drawer, #agenda-ical-drawer')].some((el) => !el.hidden && el.getAttribute('aria-hidden') !== 'true' && el.dataset.open !== 'false')) return '';
  if (tab === 'clipboard' && $('clip-detail') && !$('clip-detail').hidden) return '';
  if (tab === 'clipboard' && getSegment() === 'files') return 'panelBandeja';
  // Sesiones de Claude Code: dibujadas como el borrador («Ver detalles» abre la página completa)
  if (tab === 'ai' && $('ai')?.dataset.mode === 'sessions') return state.ai.sessions.length && !connecting() ? 'panelSesiones' : 'panelSesionesVacio';
  return PANEL_OF[tab] || '';
}

export function resetPanel() {
  fullView = '';
  resetCharla(true);
  closeDetail();
  setConnecting(false);
  menu.open = false;
  models.open = false;
  closeList();
}

/** El puntero sobre la isla, en coordenadas de la isla (lo pasa michi-lienzo). */
export function setPointer(x, y, inside, down) {
  ptr.x = x;
  ptr.y = y;
  ptr.in = inside;
  if (down != null) ptr.down = down;
}

/**
 * ¿Hay alguna animación de botón a medias? (para seguir pintando). Con «reducir movimiento» tener el
 * puntero encima no basta: cada vez que lo mueves ya se pinta, y lo demás se queda quieto.
 */
export function hoverBusy(still = false) {
  return hover.busy || (ptr.in && !still);
}

export function menuOpen() {
  // también el menú de modelos de la IA: mientras se ve, los campos de texto no van encima
  // (si no, el puntero mostraba el cursor de escribir y el clic caía en el cuadro de abajo)
  return menu.open || menu.k > 0.01 || models.open || models.k > 0.01 || listOpen() || charlaMenu();
}

// -----------------------------------------------------------------------------
//  Datos
// -----------------------------------------------------------------------------
function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

function longDate(d = new Date()) {
  try {
    return cap(new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(d));
  } catch {
    return d.toDateString();
  }
}

function clockText(d = new Date()) {
  const h = state.settings.hour12 ? (d.getHours() % 12 || 12) : String(d.getHours()).padStart(2, '0');
  return `${h}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function artPalette() {
  const root = document.documentElement.style;
  const probe = artPalette.ctx || (artPalette.ctx = document.createElement('canvas').getContext('2d'));
  const out = [];
  for (const name of ['--art-1', '--art-2', '--art-3']) {
    const v = root.getPropertyValue(name).trim();
    if (!v) continue;
    probe.fillStyle = '#000';
    probe.fillStyle = v;
    const c = probe.fillStyle;
    if (c.startsWith('#')) out.push([1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
    else { const m = c.match(/[\d.]+/g); if (m) out.push(m.slice(0, 3).map(Number)); }
  }
  return out.length ? out : null;
}

function textOf(el) { return (el?.textContent || '').replace(/\s+/g, ' ').trim(); }

function musicData(d) {
  const { media } = state;
  // sin nada sonando (Windows no informa de ninguna canción): «Nada sonando» y Michi dormido, no la canción de ejemplo
  d.empty = !media.title;
  d.title = media.title;
  d.artist = [media.artist, media.album].filter(Boolean).join(' — ') || media.artist;
  d.paused = media.status !== 'playing';
  d.songPos = d.empty ? 0 : getMediaPosition();
  d.songLen = media.duration || 1;
  d.live = !d.empty && !(media.duration > 0); // sin duración (radio, directo): «En vivo»
  d.pal = getMediaArt() ? artPalette() : null;
}

// La letra sin tiempos no se sigue sola: se lee con la rueda, línea a línea.
const plainRead = { text: '', idx: 0, from: 0, last: 0, rest: 0 };
function plainWheel(dy) {
  if (!getLyricsView().plain || !plainRead.last) return false;
  plainRead.rest += dy;
  const steps = Math.trunc(plainRead.rest / 60);
  if (!steps) return true;
  plainRead.rest -= steps * 60;
  const idx = clamp(plainRead.idx + steps, 0, plainRead.last);
  if (idx !== plainRead.idx) Object.assign(plainRead, { idx, from: performance.now() });
  return true;
}

const SUNG = 0.82; // el dibujo enciende las palabras en esta parte de lo que dura la línea (drawLyrics)

function lyricsData(d, t, dt) {
  const L = getLyricsView();
  const pos = lyricPositionAt(state.media, state.settings.lyricsOffset);
  if (L.lines && L.lines.length) {
    const lines = L.lines.filter((l) => l && typeof l.text === 'string');
    let idx = 0;
    for (let i = 0; i < lines.length; i++) if (lines[i].time <= pos) idx = i;
    const start = lines[idx]?.time ?? 0;
    const end = lines[idx + 1]?.time ?? start + 4;
    d.lyr = { lines: lines.map((l) => l.text || '♪'), idx, since: Math.max(0, pos - start), sung: pos - LYRIC_LEAD - start, dur: singSeconds(end - start, (lines[idx]?.text || '').length + 1) / SUNG };
  } else if (L.plain) {
    const lines = L.plain.split('\n').map((s) => s.trim()).filter(Boolean);
    if (plainRead.text !== L.plain) Object.assign(plainRead, { text: L.plain, idx: 0, from: 0 });
    plainRead.last = Math.max(0, lines.length - 1);
    d.lyr = { lines, idx: plainRead.idx, since: plainRead.idx ? (performance.now() - plainRead.from) / 1000 : 0, dur: 0.6, read: true };
  } else d.lyr = { lines: [], msg: L.message || 'Sin letra disponible', retry: L.status === 'error' };
  // portada sola o portada + letra (el botón de abajo a la derecha); el dibujo lo desliza con su muelle
  const btn = $('media-lyrics');
  const lyricsOn = btn ? btn.getAttribute('aria-pressed') !== 'false' : state.settings.lyricsVisible !== false;
  d.mkT = lyricsOn ? 1 : 0;
}

// Los temporizadores, en una fila que hace crecer el panel de Focus: hasta tres y, si hay más, «+3 más» (la lista entera)
const FOCUS_BASE_H = 300;
const MAX_CHIPS = 3;
let chips = [];

function timerRow(dt) {
  const list = state.timers || [];
  if (list.length) {
    const shown = list.length > MAX_CHIPS ? list.slice(0, MAX_CHIPS - 1) : list;
    chips = shown.map((timer) => {
      const { frac, paused } = countData(timer);
      // en la tarjetita: «Pasta · 10 min», «Pasta» si no cabe y «10 min» si no tiene nombre
      const name = timer.label ? timer.name : timer.name.replace(/^Temporizador · /, '');
      return { id: timer.id, name, short: timer.label, text: rowText(timer), frac, paused, pause: timer.kind === 'timer' && timer.status !== 'ringing' };
    });
    if (shown.length < list.length) chips.push({ more: `+${list.length - shown.length} más` });
  }
  if (M?.SHAPES?.panelFocus) M.SHAPES.panelFocus.h = FOCUS_BASE_H + (list.length ? M.H.CHIPS_H : 0);
  // al quitar la última, la fila se desvanece mientras el panel vuelve a su alto
  return { chips, chipsK: spring('timers', list.length ? 1 : 0, dt, 260, 0.9) };
}

function focusData(d, dt) {
  const p = state.pomodoro;
  const now = Date.now();
  // parado: lo que dura la sesión elegida (el estado guardado puede traer el tiempo de otra)
  const left = p.status === 'running' && p.endsAt ? Math.max(0, p.endsAt - now) : p.status === 'idle' ? (p.minutes || 25) * 60000 : p.remainingMs;
  const presets = [...document.querySelectorAll('[data-focus-preset]')].map((b) => ({
    name: textOf(b.childNodes[0]) || textOf(b),
    sub: b.dataset.focusPreset === 'custom' ? textOf(b.querySelector('small')) : textOf(b.querySelector('small')).replace(/ min$/, ''),
    active: b.getAttribute('aria-pressed') === 'true',
  }));
  const act = Math.max(0, presets.findIndex((q) => q.active));
  const minutesText = textOf($('pomo-minutes')) || `${p.minutes || 25}`;
  const blocks = p.blocksTotal > 1 ? `Bloque ${p.blockIndex} de ${p.blocksTotal}` : '';
  d.f = {
    running: p.status === 'running',
    isBreak: p.phase === 'break',
    left: Math.ceil((left || 0) / 1000),
    frac: p.durationMs ? clamp(left / p.durationMs, 0, 1) : 1,
    sub: p.status === 'running' ? (p.phase === 'break' ? 'Descanso' : 'Enfocado') : p.status === 'paused' ? 'En pausa' : blocks || textOf($('pomo-label')) || 'Listo',
    label: /\d/.test(minutesText) ? `${minutesText.replace(/\D+$/, '')} min de foco` : minutesText,
    presets,
    presetK: spring('preset', act, dt),
    button: p.status === 'running' ? 'Pausar' : p.status === 'paused' ? 'Seguir' : 'Iniciar',
    // «Terminar» aparece con su muelle cuando hay una sesión en marcha o en pausa
    endK: spring('focusEnd', p.status === 'idle' ? 0 : 1, dt, 300, 0.72),
    // el botón «Terminar» entra con un rebote propio, un poco después de abrirse su hueco
    endPop: spring('focusEndPop', p.status === 'idle' ? 0 : ((springs.get('focusEnd')?.x || 0) > 0.55 ? 1 : 0), dt, 420, 0.46),
    week: weekBars(),
    todayIdx: (new Date().getDay() + 6) % 7,
    today: textOf($('michi-focus-today')) || '0 min hoy',
    ...timerRow(dt),
  };
}

function weekBars() {
  // pomodoro.js ya pinta la semana (alto de cada día entre 0 y 1): el dibujo usa esos mismos altos
  const bars = [...($('michi-focus-bars')?.children || [])];
  if (bars.length === 7) return bars.map((b) => Math.round(100 * (parseFloat(b.style.getPropertyValue('--h')) || 0)));
  return [0, 0, 0, 0, 0, 0, 0];
}

// «Memoria actualizada» en la fila de ideas (michi-memoria.js)
const MEM_KEYS = ['ia:mem:undo', 'ia:mem:all'];
let iaMemory = null;
let memK = 0;
let memTarget = 0;
let iaClock = 0;

function aiData(d, t, dt, extra) {
  iaClock = t;
  const provider = $('ai')?.dataset.provider || state.chat.provider || 'gemini';
  const msgs = state.chat.messages || [];
  let user = '';
  let answer = null;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (!answer && m.role !== 'user' && !m.quick) answer = m;
    if (m.role === 'user') { user = m.text || ''; break; }
  }
  const busy = state.chat.busy === true || $('ai')?.dataset.chatBusy === 'true';
  const pcOn = $('chat-computer')?.checked !== false;
  const input = $('chat-input');
  const failed = busy ? null : chatFailure();
  // con media respuesta escrita se lee lo que alcanzó a decir y, detrás, qué pasó
  if (failed) answer = { id: `${failed.id}!`, provider: answer?.provider, text: [answer?.text, failed.message].filter(Boolean).join('\n') };
  d.ia = {
    failed: Boolean(failed),
    chips: iaChips(failed),
    primary: failed ? iaChips(failed)[0] in IA_FIX : false,
    model: MODELS[answer?.provider] && busy ? MODELS[answer.provider] : MODELS[provider] || 'Gemini',
    usePc: pcOn,
    usePcK: spring('pc', pcOn ? 1 : 0, dt, 320, 0.7),
    user,
    answer: answer ? cleanAnswer(answer.text) : '',
    busy,
    glowK: Math.max(0, spring('aiGlow', busy ? 1 : 0, dt, 60, 0.9)),
    typed: Boolean(input && input.value),
    empty: `Pregúntale lo que quieras a ${MODELS[provider] || 'Gemini'}`,
    menuK: clamp(models.k || 0, 0, 1),
  };
  // lo que la IA de tu equipo acaba de recordar toma un momento el sitio de las ideas
  const mem = failed ? null : memoryRow(msgs, t, { busy, hovered: MEM_KEYS.some((key) => d.hov?.[key] > 0.5) });
  if (mem) iaMemory = mem;
  d.ia.memK = memK = clamp(spring('iaMemoria', mem ? 1 : 0, dt, 210, 0.86), 0, 1);
  memTarget = mem ? 1 : 0;
  d.ia.mem = memK > 0.002 ? iaMemory : null;
  if (answer && (answer.id !== lastAnswer.id || answer.text !== lastAnswer.text)) {
    // la respuesta entra poco a poco, naciendo del color de la IA (aunque llegue de una vez)
    const prev = answer.id === lastAnswer.id && answer.text.startsWith(lastAnswer.text || '') ? cleanAnswer(lastAnswer.text || '').length : 0;
    reveal = { at: lastAnswer.id ? t : -99, from: prev, id: answer.id };
    lastAnswer = { id: answer.id, text: answer.text };
  }
  // cuántas líneas ocupa la respuesta: el panel crece con ella (hasta 4 líneas más)
  const ansText = d.ia.answer ? d.ia.answer.replace(/\s+/g, ' ') : '';
  let lines = 0;
  if (ansText && M?.H?.wrap) {
    if (!iaMeasure) iaMeasure = document.createElement('canvas').getContext('2d');
    iaMeasure.font = '450 13.5px Inter, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif';
    lines = M.H.wrap(iaMeasure, ansText, 640 - 44 - 24).length;
  }
  const more = clamp(lines - 2, 0, IA_MAX_EXTRA);
  iaMore = more * IA_LINE;
  if (answer?.id !== iaScroll.id) { iaScroll.id = answer?.id || ''; iaScroll.y = iaScroll.target = 0; }
  iaScroll.max = Math.max(0, (lines - 2 - IA_MAX_EXTRA) * IA_LINE);
  iaScroll.target = clamp(iaScroll.target, 0, iaScroll.max);
  iaScroll.y += (iaScroll.target - iaScroll.y) * Math.min(1, dt * 14);
  d.ia.grow = more * IA_LINE;
  d.ia.lines = lines;
  d.ia.scroll = iaScroll.y;
  d.ia.scrollMax = iaScroll.max;
  d.ia.tools = iaTools();
  d.ia.revealAt = answer ? reveal.at : null;
  d.ia.revealFrom = answer ? reveal.from : 0;
  // la conversación entera, dentro del mismo panel (michi-charla.js)
  feedCharla(d, t, dt, { ctx: extra.ctx, isl: extra.isl, still: d.still, grow: iaMore, failed: failed?.id, fix: d.ia.chips.filter((c) => c in IA_FIX) });
  if (M?.SHAPES?.panelIA) M.SHAPES.panelIA.h = charlaOpen() ? CHARLA_H : IA_BASE_H + iaMore;
}

// -----------------------------------------------------------------------------
//  Sesiones de Claude Code y Antigravity
// -----------------------------------------------------------------------------
const AGENT_OF = { claude: 'Claude', agy: 'Antigravity', codex: 'ChatGPT', gemini: 'Gemini' };
const ss = { selId: '', selAt: 0, copied: null, linkAt: -Infinity };
const claudeLink = createClaudeLink(() => window.notch?.ai);

function ago(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return 'ahora';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h`;
}

function shortPath(cwd) {
  const parts = String(cwd || '').split(/[\\/]+/).filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : parts.join('/');
}

// «Usar mi PC» trabaja en una carpeta temporal (computer-XXXXXX): se muestra con un nombre que se entienda
function projectName(s) {
  const raw = String(s.project || '').trim();
  if (/^computer-[A-Za-z0-9]{4,}$/.test(raw)) return 'Usar mi PC';
  return raw || 'Proyecto';
}

function sessionPath(s) {
  if (/^computer-[A-Za-z0-9]{4,}$/.test(String(s.project || '').trim())) return 'Carpeta temporal';
  return shortPath(s.cwd) || s.project || '';
}

function orderedSessions() {
  const rank = { waiting: 0, working: 1, error: 2, done: 3, idle: 4 };
  return [...state.ai.sessions].sort((a, b) => (rank[a.status] ?? 5) - (rank[b.status] ?? 5) || (b.updatedAt || 0) - (a.updatedAt || 0));
}

/** Con el detalle abierto las tarjetas no cambian de sitio bajo el puntero, salvo que la que te necesita no se vea. */
function steadyOrder(list) {
  const old = ss.order || [], place = new Map(old.map((id, i) => [id, i]));
  if (detailOpen() && old.length && !list.some((s) => s.status === 'waiting' && (place.get(s.id) ?? 9) > 3)) list = [...list].sort((a, b) => (place.get(a.id) ?? 99) - (place.get(b.id) ?? 99));
  ss.order = list.map((s) => s.id);
  return list;
}
function pendingOf(session) {
  return state.ai.pending.find((p) => p.sessionId === session.id) || null;
}

function sessionLine(s, p) {
  if (s.status === 'waiting') return p && p.kind !== 'permission' ? (p.kind === 'plan' ? 'Tiene un plan listo' : 'Te hace una pregunta') : 'Espera tu permiso';
  if (s.status === 'working') return s.tool ? `${s.tool.verb} ${s.tool.target || ''}`.trim() : 'Pensando…';
  if (s.status === 'error') return s.error?.text || 'Se detuvo por un error';
  if (s.status === 'done') return s.fileCount ? `Terminó: ${s.fileCount} ${s.fileCount === 1 ? 'archivo' : 'archivos'}` : 'Terminó';
  return s.task || 'Esperando';
}

// Lo que vas a aprobar, entero: el comando (o los cambios del archivo) en líneas de letra de código.
// Si no cabe en la caja se lee con la rueda.
const permScroll = { id: '', y: 0, target: 0, max: 0, rows: [] };
const PERM_CHARS = 43;
function wrapCode(text, width) {
  const out = [];
  for (const line of String(text).replace(/\t/g, '  ').split(/\r?\n/)) {
    let rest = line;
    while (rest.length > width) {
      const space = rest.lastIndexOf(' ', width);
      const at = space > width * 0.55 ? space + 1 : width;
      out.push(rest.slice(0, at));
      rest = rest.slice(at);
    }
    out.push(rest);
  }
  return out;
}
export function permissionRows(p) {
  if (permScroll.id === p.id) return permScroll.rows;
  const rows = [];
  const add = (text, kind) => wrapCode(text, PERM_CHARS).forEach((t, i) => rows.push({ t, kind, first: i === 0 }));
  if (p.diff?.lines?.length) {
    add(p.detail || p.diff.path || p.diff.file, 'file');
    for (const line of p.diff.lines) add(`${line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '} ${line.text}`, line.kind);
    if (p.diff.hidden > 0) add(p.diff.hidden === 1 ? 'Hay 1 cambio más que no cabe aquí' : `Hay ${p.diff.hidden} cambios más que no caben aquí`, 'more');
  } else add(`${p.tool === 'Bash' || p.tool === 'PowerShell' ? '$ ' : ''}${p.detail || p.verb || 'comando'}`, 'cmd');
  Object.assign(permScroll, { id: p.id, y: 0, target: 0, max: 0, rows });
  return rows;
}
function setPermMax(max) { permScroll.max = max; permScroll.target = clamp(permScroll.target, 0, max); }
function permWheel(dy) {
  if (permScroll.max <= 0) return false;
  permScroll.target = clamp(permScroll.target + dy * 0.6, 0, permScroll.max);
  return true;
}
export function permScrolling() { return sessionsMoving() || Math.abs(permScroll.target - permScroll.y) > 0.3; }

function sessionsData(d, dt) {
  permScroll.y += (permScroll.target - permScroll.y) * Math.min(1, dt * 14);
  const now = Date.now();
  const list = steadyOrder(orderedSessions());
  if (!list.length || connecting()) {
    const count = (src) => state.ai.sessions.filter((s) => s.source === src).length;
    const copied = ss.copied && now - ss.copied.at < 6000 ? ss.copied : null;
    const C = claudeLink.view();
    if (now - ss.linkAt > 4000) { ss.linkAt = now; void claudeLink.refresh(); }
    const row = (key, name, kind) => {
      // Claude Code se conecta aquí mismo: un toque pregunta y el segundo lo hace (con copia de lo anterior)
      if (kind === 'claude') return [key, name, C.on && !C.blocked ? 'on' : C.phase === 'ask' ? 'ask' : 'off', C.short, C.button ? kind : '', C.button];
      if (copied?.kind === kind) return [key, name, 'copied', copied.ok ? 'Copiado al portapapeles' : 'No se pudo copiar', kind];
      const n = count(kind);
      return n ? [key, name, 'on', `Conectado · ${n} ${n === 1 ? 'sesión' : 'sesiones'}`, kind] : [key, name, 'off', 'Sin conectar', kind];
    };
    d.ss = {
      agents: [row('Claude', 'Claude Code', 'claude'), ['ChatGPT', 'Codex', 'soon', 'Muy pronto'], ['Gemini', 'Gemini CLI', 'soon', 'Muy pronto'], row('Antigravity', 'Antigravity', 'agy')],
      foot: C.phase === 'ask' ? 'Añade sus avisos a tu settings.json; lo demás no se toca.' : C.phase === 'error' || C.blocked ? 'Más detalles en Ajustes › Agentes' : C.phase === 'done' ? (C.saved ? 'Hecho. Guardé una copia de lo que tenías.' : 'Hecho.') : copied?.ok ? 'Pégalo en ~/.gemini/config/hooks.json' : '',
      footOk: Boolean(copied?.ok) || C.phase === 'done',
      back: connecting(), // «Conectar otro»: la flecha vuelve a tus sesiones
      rects: d.ss?.rects || [],
    };
    return;
  }
  const shown = filtered(list);
  if (!(shown.length ? shown : list).some((s) => s.id === ss.selId)) { ss.selId = (shown[0] || list[0]).id; ss.selAt = now; }
  const sel = list.findIndex((s) => s.id === ss.selId);
  const cur = list[sel];
  const p = pendingOf(cur);
  const steps = (cur.events || []).slice(-3).map((ev) => {
    const k = ev.status === 'ok' ? 'ok' : ev.status === 'error' ? 'err' : ev.status === 'waiting' ? 'wait' : 'run';
    const diff = ev.added || ev.removed ? `  +${ev.added || 0} −${ev.removed || 0}` : '';
    return [k, (ev.status === 'waiting' && p?.kind === 'question' ? 'Te hace una pregunta' : `${ev.verb || ''} ${ev.target || ''}`.trim()) + diff];
  });
  if (cur.status === 'done' && cur.summary && steps.length < 3) steps.push(['ok', String(cur.summary).split('\n')[0]]);
  d.ss = {
    order: list,
    list: list.map((s) => {
      const pp = pendingOf(s);
      const live = s.status === 'working' || s.status === 'waiting';
      return {
        ag: AGENT_OF[s.source] || 'Claude',
        proj: projectName(s),
        path: sessionPath(s),
        st: s.status === 'waiting' ? 'permiso' : s.status === 'working' ? 'trabaja' : s.status === 'error' ? 'error' : 'listo',
        txt: sessionLine(s, pp),
        time: ago(now - (live ? s.startedAt || s.updatedAt : s.endedAt || s.updatedAt || now)),
      };
    }),
    sel,
    selK: clamp((now - ss.selAt) / 220, 0, 1),
    detail: {
      path: sessionPath(cur),
      steps,
      empty: cur.task ? `Le pediste: ${cur.task}` : 'Aún no hace nada',
      perm: p && p.kind === 'permission' ? { id: p.id, rows: permissionRows(p), scroll: permScroll.y, onMax: setPermMax, cut: p.cut === true } : null,
      note: cur.status === 'error' ? cur.error?.text || 'Revisa la terminal' : cur.status === 'working' ? 'Sigue trabajando en tu terminal' : p ? 'Respóndele en Ver detalles' : 'Pídele algo más en tu terminal',
    },
    rects: d.ss?.rects || [],
  };
}

function sessionsFeed(d, extra) {
  const all = d.ss.order;
  return {
    still: d.still, isl: extra.isl, ctx: extra.ctx, all, list: filtered(all), selId: ss.selId, pendingOf,
    choose: (id) => { if (id !== ss.selId) { ss.selId = id; ss.selAt = Date.now(); } },
    ss: { detail: d.ss.detail, items: new Map(all.map((s, i) => [s.id, d.ss.list[i]])) },
  };
}

// Atajos de IA: su nombre y las teclas que tienes puestas en Ajustes
function prettyKeys(acc) {
  return String(acc || '').replace(/CommandOrControl|CmdOrCtrl|Control/gi, 'Ctrl').replace(/\bSpace\b/i, 'Espacio').replace(/\bEscape\b/i, 'Esc').split('+').join(' ');
}
function iaTools() {
  const s = state.settings || {};
  return [
    ['quick', 'IA rápida', prettyKeys(s.aiShortcut || 'Control+Alt+I')],
    ['ocr', 'Leer pantalla', prettyKeys(s.ocrShortcut || 'Control+Alt+O')],
    ['voice', 'Dictar', prettyKeys(s.voiceShortcut || 'Control+Alt+D')],
    ['translate', 'Traducir', prettyKeys(s.translateShortcut || 'Control+Alt+R')],
  ];
}
function runTool(key) {
  const n = window.notch;
  if (key === 'quick' || key === 'translate') n?.aiQuick?.open?.();
  else if (key === 'ocr') n?.ocr?.start?.();
  else if (key === 'voice') n?.voice?.start?.();
}

async function copyAgentSetup(kind) {
  let ok = false;
  try { ok = await window.notch?.ai?.copySetup?.(kind); } catch { ok = false; }
  ss.copied = { kind, ok: Boolean(ok), at: Date.now() };
}

// La respuesta en una o dos líneas: sin viñetas, asteriscos ni títulos de Markdown
function cleanAnswer(text) {
  const all = String(text || ''), words = all.replace(/^\s*(```|~~~)[\s\S]*?(?:^\s*\1.*$|$(?![\s\S]))/gm, '');
  // el código se ve entero en la conversación: aquí van las palabras (si la respuesta es solo código, el código)
  return (words.trim() ? words : all.replace(/^\s*(```|~~~).*$/gm, ''))
    .split('\n')
    .filter((l) => !/^\s*\|?\s*:?-{3,}/.test(l))
    .map((l) => (/^\s*\|.*\|\s*$/.test(l) ? l.trim().slice(1, -1).split('|').map((c) => c.trim()).join(' · ') : l.replace(/^\s*>\s?/, '')))
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/^#+\s*/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\*+|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Los cuatro accesos de Gaming: con tu script, Modo Bestia va primero; sin él, es un extra al final. */
function gamingTools(ready, on) {
  const library = ['Biblioteca', false, 'libro', '[data-gaming-tool="steam"]'], graphics = ['Gráficos', false, 'grafico', '[data-gaming-tool="graphics"]'];
  if (ready) return [[on ? 'Terminar' : 'Bestia', on, 'rayo', '#gaming-launch'], library, graphics, ['Mis juegos', false, 'lista', '[data-gaming-tool="config"]']];
  return [library, graphics, ['Procesos', false, 'lista', 'processes'], ['Bestia', false, 'rayo', '#gaming-launch']];
}

const gigas = (n) => `${n >= 100 ? Math.round(n) : n.toFixed(1)} GB`;

export function gamingView(g, now = Date.now()) {
  const s = g.telemetry || null;
  const gpu = s?.gpu || null;
  const valid = (v) => Number.isFinite(v);
  const phase = g.phase || 'idle';
  const on = phase === 'active' || phase === 'starting';
  const ready = g.source?.available === true;
  const game = s?.games?.[0];
  const mins = g.startedAt ? Math.floor((now - g.startedAt) / 60000) : 0;
  const time = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
  const ramPct = valid(s?.ramUsedGB) && valid(s?.ramTotalGB) && s.ramTotalGB > 0 ? (100 * s.ramUsedGB) / s.ramTotalGB : null;
  const card = valid(gpu?.utilization), cpu = valid(s?.cpu) ? s.cpu : null;
  const strain = !s ? '' : cpu >= 90 ? 'El procesador va al límite' : ramPct >= 92 ? 'La memoria va casi llena' : gpu?.temperature >= 85 ? 'La gráfica está caliente' : '';
  const calm = !s ? 'Midiendo tu equipo…' : strain || (ready ? 'Listo para jugar' : 'Todo tranquilo');
  return {
    title: ready || on ? 'Modo juego' : 'Tu equipo',
    ready,
    on,
    warn: Boolean(strain),
    status: game ? `${game.name || 'Jugando'}${g.startedAt ? ' · ' + time : ''}` : on ? `Modo Bestia activo${g.startedAt ? ' · ' + time : ''}` : calm,
    // el marcador grande: la gráfica si se puede medir; si no, el procesador
    gauge: card ? gpu.utilization : cpu,
    gaugeMax: 100,
    gaugeUnit: card || cpu != null ? '%' : '',
    gaugeLabel: card ? `GPU · ${String(gpu.name || '').replace(/^NVIDIA GeForce /, '').replace(/ Laptop GPU$/, '')}` : 'Procesador',
    rows: [
      ...(card ? [['GPU', gpu.utilization, '%', valid(gpu.temperature) ? gpu.temperature : null, '°C']] : []),
      ['CPU', cpu, '%', card && valid(gpu.power) ? gpu.power : null, ' W', !card && s?.cores ? `${s.cores} hilos` : ''],
      ['RAM', ramPct, '%', valid(s?.ramUsedGB) ? s.ramUsedGB : null, ' GB'],
      ...(card ? [] : [['Disco', s?.disk ? (100 * s.disk.usedGB) / s.disk.totalGB : null, '%', null, '', s?.disk ? gigas(s.disk.usedGB) : '']]),
    ],
    histLabel: `Uso ${card ? 'de la GPU' : 'del procesador'} (último minuto)`,
    histValue: card && valid(gpu.vramUsedMB) ? `VRAM ${(gpu.vramUsedMB / 1024).toFixed(1)} GB` : '',
    tools: gamingTools(ready, on),
  };
}

function gamingData(d, dt) {
  const g = state.gaming || {};
  const v = gamingView(g);
  const hist = gamingHistory(v.gauge, g.telemetry?.at, v.gaugeLabel);
  const top = hist.length > 1 ? Math.max(...hist.filter(Number.isFinite), 0) : 0;
  d.g = { ...v, onK: spring('gameOn', v.on ? 1 : 0, dt, 320, 0.7), gauge: v.gauge == null ? null : spring('gameGauge', v.gauge, dt, 60, 1), hist, histValue: v.histValue || (hist.length > 1 ? `Máx ${Math.round(top)} %` : '') };
}

const gpuHist = [];
let gpuHistAt = 0, gpuHistOf = '';
/** Una barra por lectura (cada 2,4 s, un minuto); si cambia lo que se mide, empieza de nuevo. */
function gamingHistory(v, at, what) {
  if (what !== gpuHistOf) { gpuHistOf = what; gpuHist.length = 0; }
  if (Number.isFinite(v) && at && at !== gpuHistAt) {
    gpuHistAt = at;
    gpuHist.push(v);
    if (gpuHist.length > 25) gpuHist.shift();
  }
  return gpuHist;
}

function notesData(d, dt) {
  const text = $('note-text')?.value || '';
  const first = text.split('\n').find((l) => l.trim()) || '';
  const tabs = [
    ['note', 'Nota rápida', first ? first.replace(/^[#\-*\s[\]x]+/i, '') : 'Vacía'],
    ['tasks', 'Tareas', textOf($('note-tab-tasks')?.querySelector('small')) || 'Tus pendientes'],
    ['memory', 'Memoria', 'Lo que Michi recuerda'],
  ];
  const activeKey = notePart();
  const idx = Math.max(0, tabs.findIndex(([k]) => k === activeKey));
  d.n = {
    items: tabs.map(([, title, sub]) => ({ title, sub })),
    active: idx,
    activeK: spring('note', idx, dt),
    title: noteTitleLive($('note-text')) ? '' : first ? first.replace(/^[#\-*\s]+/, '').slice(0, 60) : 'Nota rápida',
    date: textOf($('note-status')) || longDate(),
    editor: true,
    action: 'Copiar nota',
  };
}

let agendaSel = 0;
let agendaSelAt = 0;
function agendaData(d, t, dt) {
  const A = getAgendaView();
  if (A.selectedDay !== agendaSel) { agendaSel = A.selectedDay; agendaSelAt = t; }
  // siempre con el reloj del dibujo (d.stateAt: cuándo se abrió la sección). Antes se mezclaba con el del
  // sistema, que va por delante: los eventos no aparecían hasta que el dibujo lo alcanzaba, o nunca.
  A.selAt = d.still ? -Infinity : agendaSelAt;
  A.since = d.still ? -Infinity : Math.max(d.stateAt || 0, agendaSelAt);
  A.list = agendaList(A, d, t, dt);
  d.a = A;
}

// el último acceso es la nota; si la ocultaste, queda Gaming
const onlyGaming = (el) => el.dataset.coucouPill === 'more' && !getVisibleTabs().includes('note');
/** Los accesos del Inicio, sin los de las páginas que ocultaste. */
function homeTiles() {
  const shown = getVisibleTabs();
  return [...document.querySelectorAll('.coucou-pill[data-coucou-pill]')]
    .filter(({ dataset: { coucouPill: key } }) => (key === 'more' ? shown.includes('note') || shown.includes('gaming') : shown.includes(key)))
    .slice(0, 6);
}

/** Le pasa al dibujo los datos del panel que se ve. */
export function feedPanel(proto, d, t, dt, extra = {}) {
  readPages(extra.isl);
  syncPanelSkin();
  d.barClear = state.settings?.tabbarTransparent === true;
  // la pestaña que se está yendo conserva sus datos (si no, se vería el ejemplo del borrador un instante)
  const keep = (p) => p === proto || p === extra.prev;
  d.barTools = barTools();
  d.unread = noticesUnread();
  feedList(dt);
  if (proto === 'panelInicio') {
    const tiles = homeTiles().map((el) => ({
      key: el.dataset.coucouPill,
      ...(onlyGaming(el) ? { key: 'gaming', label: 'Gaming', sub: 'Tu equipo' } : { label: textOf(el.querySelector('.coucou-pill-title')), sub: textOf(el.querySelector('.coucou-pill-sub')) }),
    }));
    const playing = state.media.title && (state.media.status === 'playing' || state.media.status === 'paused');
    d.p = {
      date: longDate(),
      clock: clockText(),
      music: playing ? { title: state.media.title, artist: state.media.artist, playing: state.media.status === 'playing' } : null,
      tiles: tiles.length ? tiles : null,
      pile: pileData(dt),
    };
    musicData(d);
  } else if (!keep('panelInicio')) d.p = null;
  if (proto === 'panelMusica') { musicData(d); lyricsData(d, t, dt); }
  if (proto === 'panelFocus') focusData(d, dt); else if (!keep('panelFocus')) d.f = null;
  if (proto === 'panelIA') aiData(d, t, dt, extra); else if (!keep('panelIA')) { d.ia = d.cv = null; if (charlaOpen()) { resetCharla(); M.SHAPES.panelIA.h = IA_BASE_H; } }
  if (proto === 'panelGaming') gamingData(d, dt); else if (!keep('panelGaming')) d.g = null;
  if (proto === 'panelNotas') notesData(d, dt); else if (!keep('panelNotas')) d.n = null;
  if (proto === 'panelPortapapeles') clipboardData(d, t, dt, extra.ctx); else if (!keep('panelPortapapeles')) d.c = null;
  if (proto === 'panelBandeja') trayData(d, t, dt, extra.ctx); else if (!keep('panelBandeja')) d.tr = null;
  if (proto === 'panelAgenda') agendaData(d, t, dt); else if (!keep('panelAgenda')) d.a = null;
  if (proto === 'panelAudifonos') feedBuds(d, t, dt); else if (d.au && !keep('panelAudifonos')) { d.au = null; resetBuds(); }
  if (proto === 'panelSesiones' || proto === 'panelSesionesVacio') sessionsData(d, dt); else if (!keep('panelSesiones') && !keep('panelSesionesVacio')) { if (d.s2) resetSessions(); d.ss = d.s2 = null; }
  if (proto === 'panelSesiones' && d.ss?.list) feedSessions(d, t, dt, sessionsFeed(d, extra));
  // «Más» con la sección secundaria que se ve
  menu.k = Math.max(0, spring('menu', menu.open ? 1 : 0, dt, 340, 0.8));
  if (proto !== 'panelIA') models.open = false;
  models.k = Math.max(0, spring('models', models.open ? 1 : 0, dt, 340, 0.8));
}

// -----------------------------------------------------------------------------
//  Clics sobre el dibujo
// -----------------------------------------------------------------------------
const click = (sel) => () => { const el = typeof sel === 'string' ? document.querySelector(sel) : sel; el?.click(); };

function openSection(key) {
  menu.open = false;
  models.open = false;
  if (key === 'airpods') { $('airpods-button')?.click(); return; }
  if (key === 'sessions') {
    showTab('ai');
    $('ai-mode-sessions')?.click();
    return;
  }
  flushTab();
  if (key === 'full') {
    // otra vez «Vista completa» (o «Volver a la vista compacta») regresa al dibujo
    const tab = getCurrentTab();
    if (fullView === tab) leaveFull(tab);
    else if (tab === 'ai' && $('ai')?.dataset.mode === 'sessions' && state.ai.sessions.length) { if (detailOpen()) closeDetail(); else openDetail(); }
    else if (tab === 'ai' && $('ai')?.dataset.mode !== 'sessions') { if (charlaOpen()) closeCharla(); else openCharla(); }
    else fullView = tab;
    return;
  }
  if (state.airpodsOpen) $('airpods-close')?.click();
  openTab(key);
}

/** El Portapapeles y la Bandeja son dos partes de la misma página. */
function openTab(key) {
  if (key === 'clipboard' || key === 'tray') showSegment(key === 'tray' ? 'files' : 'clips');
  goTab(key === 'tray' ? 'clipboard' : key);
}

const BAR_TOOLS = ['buscar', 'ajustes', 'cerrar'];
const BAR_TOOLS_BETA = BAR_TOOLS.slice(1);

/**
 * Los botones de la derecha de la barra. La lupa abre la paleta, que es de Premium: en la beta su botón de
 * verdad está oculto, así que tampoco se dibuja (era una lupa que no hacía nada). Al activar Premium vuelve sola.
 */
function barTools() {
  const search = $('action-palette-open');
  const tools = search && !search.hidden ? BAR_TOOLS : BAR_TOOLS_BETA;
  // la campana solo está cuando hay algo que leer
  return hasNotices() ? ['avisos', ...tools] : tools;
}

function tabBarHits(ctx, isl, b) {
  const { bar } = readPages(isl);
  const labels = M.H.tabLabels(isl.state);
  const rs = M.H.tabRects(ctx, { x: 0, y: 0, w: b.w, h: b.h }, labels);
  const hits = rs.map((r, i) => ({
    x: r.x, y: 14, w: r.w, h: 40, key: `tab:${i}`,
    fn: i < bar.length ? () => {
      menu.open = false;
      if (state.airpodsOpen) $('airpods-close')?.click();
      if (fullView) fullView = '';
      if (bar[i] === 'ai') closeCharla();
      goTab(bar[i]);
      // la pestaña IA vuelve al chat (las sesiones se abren desde «Más»)
      if (bar[i] === 'ai' && $('ai')?.dataset.mode === 'sessions') $('ai-mode-chat')?.click();
    } : () => { menu.open = !menu.open; if (menu.open && $('island')?.contains(document.activeElement)) document.activeElement.blur(); },
  }));
  barTools().forEach((n, i, tools) => {
    const cx = b.w - 22 - 16 - (tools.length - 1 - i) * 38;
    hits.push({
      x: cx - 18, y: 16, w: 36, h: 36, key: `tool:${n}`,
      fn: n === 'avisos' ? () => { menu.open = false; models.open = false; toggleList('avisos'); } : n === 'buscar' ? click('#action-palette-open') : n === 'ajustes' ? click('#topbar-casa') : () => { menu.open = false; $('panel-collapse')?.click(); },
    });
  });
  return { hits, more: rs[rs.length - 1] };
}


/** Lo que sale en «Más»: los audífonos ya se ven enteros, no tienen otra vista. */
const menuItems = () => moreItems().filter(([key]) => key !== 'full' || !state.airpodsOpen);
function menuGeometry(more) {
  return { x: more.x - 6, y: 58, w: 236, row: 28, pad: 6 };
}

/** Los botones dibujados del panel, en coordenadas de la isla. */
export function panelHits(proto, ctx, isl, d) {
  const shape = M.SHAPES[proto] || M.SHAPES.panelInicio;
  const b = { x: 0, y: 0, w: shape.w, h: proto === 'marco' ? $('island').getBoundingClientRect().height : shape.h };
  const { hits, more } = tabBarHits(ctx, isl, b);
  if (menu.open) {
    const g = menuGeometry(more);
    const items = menuItems().map(([key], i) => ({ x: g.x, y: g.y + g.pad + i * g.row, w: g.w, h: g.row, key: `menu:${key}`, fn: () => openSection(key) }));
    // con el menú abierto, un clic fuera lo cierra
    return [...items, ...hits, { x: 0, y: 0, w: b.w, h: b.h, fn: () => { menu.open = false; } }];
  }
  if (listOpen()) return [...listHits(ctx, b), ...hits, { x: 0, y: 0, w: b.w, h: b.h, fn: closeList }];
  if (proto === 'panelIA' && models.open) {
    const g = modelGeometry();
    const rows = modelRows().map((r, i) => ({ x: g.x, y: g.y + g.pad + i * g.row, w: g.w, h: g.row, key: `model:${r[0]}`, fn: () => pickModel(r[0]) }));
    return [...rows, ...hits, { x: 0, y: 0, w: b.w, h: b.h, fn: () => { models.open = false; } }];
  }
  const top = 66;
  const bh = b.h - 66 - 18;
  if (proto === 'panelInicio') {
    const lx = 18;
    const lw = 262;
    const gx = lx + lw + 12;
    const gw = b.w - 18 - gx;
    const pills = homeTiles(), rects = M.H.tileRects(pills.length, gx, top, gw, bh);
    pills.forEach((el, i) => hits.push({ ...rects[i], key: `in:tile:${i}`, hl: 'card', fn: () => { const key = el.dataset.coucouPill; if (PANEL_OF[key] || onlyGaming(el)) openTab(onlyGaming(el) ? 'gaming' : key); else { flushTab(); el.click(); } } }));
    const ry = top + bh - 22 - 36;
    hits.push(...pileHits(bh));
    if (pileOnClock()) {
      hits.push({ x: lx + lw - 22 - 22, y: ry, w: 30, h: 36, fn: () => toggleMedia() });
      hits.push({ x: lx, y: ry - 10, w: lw - 50, h: 56, fn: () => goTab('music') });
    }
  } else if (proto === 'panelMusica') {
    const k = clamp(d.mk ?? 1, 0, 1);
    // el mismo orden que dibuja panelMusica (la portada es el escenario)
    const ax = 26;
    const as = lerp(126, 64, k);
    const tx = ax + as + lerp(28, 14, k);
    const px = lerp(tx, ax, k);
    const pw = lerp(b.w - 26 - tx, 212, k);
    const py = lerp(178, 172, k);
    const cy = py + lerp(46, 52, k);
    const cx = px + pw / 2;
    hits.push({ x: cx - 75, y: cy - 18, w: 36, h: 36, key: 'mu:prev', hl: 'circle', fn: () => skipTrack(-1) });
    hits.push({ x: cx - 20, y: cy - 20, w: 40, h: 40, key: 'mu:play', hl: 'circle', fn: () => toggleMedia() });
    hits.push({ x: cx + 39, y: cy - 18, w: 36, h: 36, key: 'mu:next', hl: 'circle', fn: () => skipTrack(1) });
    hits.push({ x: px - 4, y: py - 8, w: pw + 8, h: 18, seek: { x: px, w: pw } });
    hits.push({ x: b.w - 26 - 76, y: b.h - 44, w: 76, h: 28, key: 'mu:lyrics', hl: 'pill', fn: click('#media-lyrics') });
    if (d.lyr?.retry && k > 0.5) hits.push({ ...M.H.LYRICS_RETRY, key: 'mu:retry', hl: 'pill', fn: click('#lyrics-retry') });
    if (outputs().length) hits.push(outputButtonHit(b));
  } else if (proto === 'panelFocus') {
    const rx = 262;
    const rw = b.w - 22 - rx;
    hits.push({ x: rx, y: top, w: 48, h: 36, key: 'fo:minus', hl: 'pill', fn: click('#pomo-minus') });
    hits.push({ x: rx + rw - 48, y: top, w: 48, h: 36, key: 'fo:plus', hl: 'pill', fn: click('#pomo-plus') });
    const presets = [...document.querySelectorAll('[data-focus-preset]')];
    const pw = rw / Math.max(1, presets.length);
    presets.forEach((el, i) => hits.push({ x: rx + pw * i + 4, y: top + 50, w: pw - 8, h: 40, key: `fo:preset:${i}`, hl: 'round', fn: () => el.click() }));
    const ending = state.pomodoro.status !== 'idle';
    hits.push({ x: rx, y: top + 104, w: ending ? rw - 112 : rw, h: 40, key: 'fo:go', hl: 'pill', fn: click('#pomo-toggle') });
    // terminar la sesión antes de tiempo (vuelve a cero, como «Reiniciar»)
    if (ending) hits.push({ x: rx + rw - 104, y: top + 104, w: 104, h: 40, key: 'fo:end', hl: 'pill', fn: click('#pomo-reset') });
    if (state.timers?.length) M.H.timerChips(b.w, chips.length).forEach((r, i) => {
      const q = chips[i], x2 = r.x + r.w - 22, cy = r.y + r.h / 2;
      if (q.more) { hits.push({ ...r, key: 'fo:timers', hl: 'pill', fn: () => { fullView = 'focus'; } }); return; }
      if (q.pause) hits.push({ x: x2 - 29 - 13, y: cy - 13, w: 26, h: 26, key: `fo:pause:${q.id}`, hl: 'circle', fn: () => timerAction(q.id, 'toggle') });
      hits.push({ x: x2 - 13, y: cy - 13, w: 26, h: 26, key: `fo:stop:${q.id}`, hl: 'circle', fn: () => timerAction(q.id, 'stop') });
    });
  } else if (proto === 'panelIA' && charlaOpen()) {
    hits.push(...charlaHits(b, { model: toggleModels, pc: click('#chat-computer'), send: sendOrStop, tool: runTool, write: writeDraft, fix: (label) => IA_FIX[label] }));
  } else if (proto === 'panelIA') {
    const x = 22;
    const w = b.w - 44;
    const g = iaGrow();
    hits.push({ x, y: top, w: 112, h: 30, key: 'ia:model', hl: 'pill', fn: toggleModels });
    hits.push({ x: x + w - 130, y: top, w: 130, h: 34, fn: click('#chat-computer') });
    let cx = x;
    const ctxw = ctx;
    const memory = memTarget ? d.ia?.mem : null;
    if (memory) for (const r of M.H.memoryButtons(ctxw, w, memory)) {
      hits.push({ x: x + r.x, y: top + 146 + g, w: r.w, h: 26, key: r.key, hl: 'pill', fn: r.key === 'ia:mem:undo' ? () => void undoRow(() => iaClock) : () => window.dispatchEvent(new CustomEvent('michi:know-me-open')) });
    }
    if (!memory) (d.ia?.chips || IA_CHIPS).forEach((c) => {
      ctxw.font = '500 12.5px Inter, sans-serif';
      const cw = ctxw.measureText(c).width + 24;
      hits.push({ x: cx, y: top + 146 + g, w: cw, h: 26, key: `ia:chip:${c}`, hl: 'pill', fn: IA_FIX[c] || (() => useChip(c)) });
      cx += cw + 8;
    });
    hits.push({ x: x + w - 34, y: top + 182 + 4 + g, w: 30, h: 30, key: 'ia:send', hl: 'circle', fn: sendOrStop });
    // los atajos de IA como botones (debajo de la caja de escribir)
    const tools = iaTools(), tgap = 8, tw = (w - tgap * (tools.length - 1)) / tools.length;
    tools.forEach(([key], i) => hits.push({ x: x + i * (tw + tgap), y: top + 182 + g + 38 + 12, w: tw, h: 44, key: `ia:tool:${i}`, fn: () => runTool(key) }));
    // la respuesta: abre la conversación completa
    hits.push({ x, y: top + 38, w, h: 98 + g, fn: openCharla });
  } else if (proto === 'panelGaming') {
    const lx = 18;
    const lw = 222;
    const rx = lx + lw + 12;
    const rw = b.w - 18 - rx;
    if (d.g?.ready || d.g?.on) hits.push({ x: lx + lw - 64, y: top + 12, w: 48, h: 32, fn: click('#gaming-launch') });
    const qy = top + 140 + 10;
    const qh = bh - 140 - 10;
    const qw = (rw - 30) / 4;
    (d.g?.tools || []).forEach(([, , , sel], i) => hits.push({ x: rx + i * (qw + 10), y: qy, w: qw, h: qh, key: `ga:tool:${i}`, hl: 'card', fn: sel === 'processes' ? () => void window.notch.gaming?.openTool('processes').catch(() => {}) : click(sel) }));
  } else if (proto === 'panelNotas') {
    const lx = 18;
    const lw = 200;
    ['note', 'tasks', 'memory'].forEach((key, i) => hits.push({ x: lx, y: top + i * M.H.NOTE_ROW.step, w: lw, h: M.H.NOTE_ROW.h, key: `no:${key}`, hl: 'card', fn: click(`#note-tab-${key}`) }));
    hits.push({ x: lx, y: top + bh - 36, w: lw, h: 36, key: 'no:copy', hl: 'pill', fn: click('#note-copy') });
  } else if (proto === 'panelPortapapeles') {
    hits.push(...clipboardHits(d.c));
  } else if (proto === 'panelBandeja') {
    hits.push(...trayHits(d.tr));
  } else if (proto === 'panelAgenda') {
    const A = d.a;
    const lx = 18;
    const lw = 232;
    hits.push({ x: lx + lw - 54, y: top + 12, w: 22, h: 26, fn: () => moveAgendaMonth(-1) });
    hits.push({ x: lx + lw - 30, y: top + 12, w: 22, h: 26, fn: () => moveAgendaMonth(1) });
    for (const cell of A?.cells || []) hits.push({ x: cell.x, y: cell.y, w: cell.w, h: cell.h, fn: () => selectAgendaDay(cell.day) });
    const openFull = () => { fullView = 'agenda'; };
    hits.push(...agendaHits(b, openFull), { x: lx + lw + 14, y: top, w: b.w - 18 - (lx + lw + 14) - 40, h: 30, fn: openFull });
  } else if (proto === 'panelSesiones' && d.s2) {
    hits.push(...sessionsHits({ plan: () => { fullView = 'ai'; } }));
  } else if (proto === 'panelSesiones' || proto === 'panelSesionesVacio') {
    const S = d.ss;
    for (const r of S?.rects || []) {
      let fn = null;
      if (r.key.startsWith('item:')) { const i = Number(r.key.slice(5)); fn = () => { const s = orderedSessions()[i]; if (s && s.id !== ss.selId) { ss.selId = s.id; ss.selAt = Date.now(); } }; }
      else if (r.key === 'allow' || r.key === 'deny' || r.key === 'terminal') fn = () => { const id = S.detail?.perm?.id; if (id) window.notch?.ai?.decide?.(id, r.key).catch?.(() => {}); };
      else if (r.key === 'more') fn = () => { fullView = 'ai'; };
      else if (r.key === 'back') fn = () => setConnecting(false);
      else if (r.key.startsWith('connect:') && r.kind) fn = () => { if (r.kind === 'claude') void claudeLink.press(); else copyAgentSetup(r.kind); };
      if (fn) hits.push({ x: r.x, y: r.y, w: r.w, h: r.h, key: `ss:${r.key}`, fn });
    }
  } else if (proto === 'panelAudifonos') {
    // las mismas medidas con que se dibuja (audLayout en michi-isla.js)
    const L = M.H.audLayout(b.w, isl.data.ancK ?? isl.data.anc ?? 1);
    if (offLocked(isl.data)) hits.push({ ...L.segs[0], key: 'aud:mode:0', fn: explainOff });
    if (isl.data.anc >= 0) L.segs.forEach((r, i) => hits.push({ x: r.x, y: r.y, w: r.w, h: r.h, key: `aud:mode:${i}`, fn: click(`[data-airpods-mode="${ANC_MODES[i]}"]`) }));
    hits.push({ ...L.bt, key: 'aud:bt', fn: click('#airpods-bluetooth') });
    // buscar otra vez y, si algo impide cambiar el modo, los botones que lo arreglan (michi-audifonos.js)
    hits.push(...budsHits());
  }
  return hits;
}

function providerButton(key) {
  return document.querySelector(`#chat-provider [data-provider="${key}"]`);
}

function modelRows() {
  const rows = MODEL_ROWS.filter(([key]) => providerButton(key))
    .map((row) => (row[0] === 'chatgpt' && state.chat.account ? ['chatgpt', 'ChatGPT', 'Con tu plan'] : row));
  // elegir la versión exacta o comparar dos IA sigue en su menú de siempre
  return charlaOpen() ? [...rows, ['version', 'Versión y comparar', 'Elige el modelo exacto o dos a la vez']] : rows;
}

function toggleModels() {
  models.open = !models.open;
  closePlus();
  if (models.open && $('island')?.contains(document.activeElement)) document.activeElement.blur();
}

function modelGeometry() {
  return { x: 22 + charlaShift(), y: 66 + 36, w: 258, row: 44, pad: 6 };
}

function pickModel(key) {
  models.open = false;
  if (key === 'version') { fullView = 'ai'; setTimeout(() => $('chat-model-trigger')?.click(), 260); return; }
  const btn = providerButton(key);
  if (btn && !btn.disabled) btn.click();
}

function writeDraft(text) {
  const input = $('chat-input');
  if (!input) return;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
}

function useChip(label) {
  const prompts = { Resumir: 'Resume esto: ', Explicar: 'Explícame: ', 'Mejorar texto': 'Mejora este texto: ', 'Crear pasos': 'Crea los pasos para: ' };
  writeDraft(prompts[label] || `${label}: `);
}

function sendOrStop() {
  const form = $('chat-form');
  if (state.chat.busy) { $('chat-send')?.click(); return; }
  if (form?.requestSubmit) form.requestSubmit();
  else $('chat-send')?.click();
}

/** Clic en la barra de progreso de Música: salta a ese punto. */
export function seekFromHit(hit, x) {
  const f = clamp((x - hit.seek.x) / hit.seek.w, 0, 1);
  if (state.media.duration > 0) seekTo(f * state.media.duration);
}

// -----------------------------------------------------------------------------
//  Botones que responden: al pasar el puntero se aclaran y al presionar se hunden
// -----------------------------------------------------------------------------
function inside(h, x, y) { return x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h; }

/** Calcula qué botón está bajo el puntero y anima su brillo (d.hov) y su presión (d.prs). */
export function hoverFrame(proto, ctx, isl, d, dt) {
  hoverHits(proto ? panelHits(proto, ctx, isl, d) : [], d, dt);
}

/** El brillo al pasar y el hundido al presionar, para cualquier lista de botones dibujados. */
export function hoverHits(hits, d, dt) {
  const over = ptr.in ? hits.find((h) => h.key && inside(h, ptr.x, ptr.y)) : null;
  hover.key = over ? over.key : '';
  d.hov = d.hov || {};
  d.prs = d.prs || {};
  d.hits = hits;
  let busy = false;
  const keys = new Set([...Object.keys(d.hov), ...hits.filter((h) => h.key).map((h) => h.key)]);
  for (const key of keys) {
    const on = key === hover.key;
    const hk = spring(`hv:${key}`, on ? 1 : 0, dt, 420, 0.72);
    const pk = spring(`pr:${key}`, on && ptr.down ? 1 : 0, dt, 700, 0.62);
    d.hov[key] = Math.max(0, hk);
    d.prs[key] = Math.max(0, pk);
    if (Math.abs(hk - (on ? 1 : 0)) > 0.004 || Math.abs(pk - (on && ptr.down ? 1 : 0)) > 0.004) busy = true;
    if (!on && hk < 0.002 && pk < 0.002) { delete d.hov[key]; delete d.prs[key]; }
  }
  hover.busy = busy;
}

/** Pinta el brillo de los botones del panel (las pestañas y herramientas las pinta la barra). */
export { drawOutputButton };
export function drawHover(ctx, b, d) {
  if (!d.hits || (d.hits.panel !== false && (menuOpen() || models.open))) return;
  for (const h of d.hits) {
    if (!h.hl || !h.key) continue;
    const hk = clamp(d.hov?.[h.key] || 0, 0, 1);
    const pk = clamp(d.prs?.[h.key] || 0, 0, 1);
    if (hk < 0.01 && pk < 0.01) continue;
    const r = h.r ?? (h.hl === 'pill' ? h.h / 2 : h.hl === 'circle' ? Math.min(h.w, h.h) / 2 : h.hl === 'card' ? 20 : 12);
    const s = 1 + 0.03 * hk - 0.07 * pk;
    const cx = b.x + h.x + h.w / 2;
    const cy = b.y + h.y + h.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    ctx.translate(-cx, -cy);
    ctx.globalCompositeOperation = 'lighter';
    // relleno que se aclara, filo de luz y un halo suave: se nota cuál vas a tocar
    ctx.fillStyle = `rgba(255,255,255,${0.12 * hk + 0.08 * pk})`;
    M.H.rrect(ctx, b.x + h.x, b.y + h.y, h.w, h.h, r);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(255,255,255,${0.3 * hk})`;
    M.H.rrect(ctx, b.x + h.x + 0.6, b.y + h.y + 0.6, h.w - 1.2, h.h - 1.2, Math.max(0, r - 0.6));
    ctx.stroke();
    if (h.hl !== 'card' && !h.tight) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = `rgba(255,255,255,${0.1 * hk})`;
      M.H.rrect(ctx, b.x + h.x - 2.5, b.y + h.y - 2.5, h.w + 5, h.h + 5, r + 2.5);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// -----------------------------------------------------------------------------
//  El menú de modelos de la IA
// -----------------------------------------------------------------------------
export function drawModelMenu(ctx, isl, b) {
  if (!(models.k > 0.01) || isl.state !== 'panelIA') return;
  const g = modelGeometry();
  const rows = modelRows();
  const k = clamp(models.k, 0, 1.1);
  const H = rows.length * g.row + g.pad * 2;
  const current = $('ai')?.dataset.provider || state.chat.provider || 'gemini';
  const F = M.H.FONT;
  ctx.save();
  ctx.translate(b.x + g.x + 20, b.y + g.y);
  ctx.scale(0.92 + 0.08 * k, 0.92 + 0.08 * k);
  ctx.translate(-20, 0);
  ctx.globalAlpha *= clamp(k, 0, 1);
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#1C1C1E';
  M.H.rrect(ctx, 0, 0, g.w, H * Math.min(1, 0.62 + 0.38 * k), 18);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  M.H.rrect(ctx, 0.5, 0.5, g.w - 1, H * Math.min(1, 0.62 + 0.38 * k) - 1, 18);
  ctx.stroke();
  // resaltado que sigue al puntero
  const hi = rows.findIndex(([key]) => hover.key === `model:${key}`);
  const target = hi >= 0 ? g.pad + hi * g.row : (models.hlY ?? g.pad);
  models.hlY = target;
  const hy = spring('modelHL', target, 1 / 60, 520, 0.8);
  const ha = Math.max(0, spring('modelHLa', hi >= 0 ? 1 : 0, 1 / 60, 420, 0.8));
  if (ha > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.1 * ha})`; M.H.rrect(ctx, 6, hy + 2, g.w - 12, g.row - 4, 12); ctx.fill(); }
  rows.forEach(([key, name, hint], i) => {
    const y = g.pad + i * g.row;
    const ik = clamp((k - i * 0.05) / 0.8, 0, 1);
    const dis = providerButton(key)?.disabled;
    ctx.save();
    ctx.globalAlpha *= ik * (dis ? 0.45 : 1);
    ctx.translate(0, (1 - ik) * -4);
    if (key === 'version') {
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
      ctx.beginPath(); for (const [dy, kx] of [[17, 29], [25, 21]]) { ctx.moveTo(16, y + dy); ctx.lineTo(34, y + dy); ctx.moveTo(kx + 2.4, y + dy); ctx.arc(kx, y + dy, 2.4, 0, Math.PI * 2); } ctx.stroke();
    } else if (key === 'local') {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; M.H.rrect(ctx, 16, y + 15, 18, 12, 3); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(25, y + 27); ctx.lineTo(25, y + 31); ctx.moveTo(21, y + 31); ctx.lineTo(29, y + 31); ctx.stroke();
    } else M.H.aiLogo(ctx, MODELS[key], 16, y + 13, 18);
    M.H.text(ctx, name, 46, y + 16.5, 13.5, 600, '#fff', 'left');
    M.H.text(ctx, hint, 46, y + 31, 11.5, 450, 'rgba(255,255,255,0.5)', 'left');
    if (key === current) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(g.w - 30, y + 22); ctx.lineTo(g.w - 26, y + 26); ctx.lineTo(g.w - 18, y + 17); ctx.stroke();
    }
    ctx.restore();
  });
  ctx.font = `450 11px ${F}`;
  ctx.restore();
}

// -----------------------------------------------------------------------------
//  El menú «Más» (dibujado como el resto del borrador)
// -----------------------------------------------------------------------------
export function drawMenu(ctx, isl, b) {
  drawList(ctx, b, isl.data);
  if (menu.k <= 0.01) return;
  const { more } = tabBarHits(ctx, isl, { x: 0, y: 0, w: b.w, h: b.h });
  const g = menuGeometry(more);
  const k = clamp(menu.k, 0, 1.1);
  const items = menuItems(), head = items.length - items.filter(([key]) => key === 'sessions' || key === 'full').length;
  const H = items.length * g.row + g.pad * 2;
  ctx.save();
  ctx.translate(b.x + g.x + 30, b.y + g.y);
  ctx.scale(0.9 + 0.1 * k, 0.9 + 0.1 * k);
  ctx.translate(-30, 0);
  ctx.globalAlpha *= clamp(k, 0, 1);
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#1C1C1E';
  M.H.rrect(ctx, 0, 0, g.w, H * Math.min(1, 0.6 + 0.4 * k), 18);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  const tab = curTab() === 'clipboard' && getSegment() === 'files' ? 'tray' : curTab();
  // resaltado que se desliza a la opción bajo el puntero
  const hi = items.findIndex(([key]) => hover.key === `menu:${key}`);
  const hy = spring('menuHL', hi >= 0 ? g.pad + hi * g.row : (menu.hlY ?? g.pad), 1 / 60, 520, 0.8);
  if (hi >= 0) menu.hlY = g.pad + hi * g.row;
  const ha = Math.max(0, spring('menuHLa', hi >= 0 ? 1 : 0, 1 / 60, 420, 0.8));
  if (ha > 0.01) { ctx.fillStyle = `rgba(255,255,255,${0.12 * ha})`; M.H.rrect(ctx, 6, hy + 1, g.w - 12, g.row - 2, 12); ctx.fill(); }
  items.forEach(([key, label], i) => {
    const y = g.pad + i * g.row;
    const ik = clamp((k - i * 0.04) / 0.8, 0, 1);
    const on = key === tab || (key === 'airpods' && state.airpodsOpen);
    ctx.save();
    ctx.globalAlpha *= ik;
    ctx.translate((1 - ik) * -4, 0);
    if (on) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(g.w - 30, y + g.row / 2); ctx.lineTo(g.w - 26.5, y + g.row / 2 + 3.5); ctx.lineTo(g.w - 19, y + g.row / 2 - 4); ctx.stroke();
    }
    if (i === head) { ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(16, y - 1, g.w - 32, 1); }
    const shown = key === 'full' && (fullView || (tab === 'ai' && (charlaOpen() || detailOpen()))) ? 'Volver a la vista compacta' : label;
    M.H.text(ctx, shown, 18, y + g.row / 2 + 0.5, 13, on ? 600 : 500, i >= head ? 'rgba(255,255,255,0.6)' : '#fff', 'left');
    ctx.restore();
  });
  ctx.restore();
}

// -----------------------------------------------------------------------------
//  Campos de texto de verdad encima del dibujo
// -----------------------------------------------------------------------------
const OVERLAYS = {
  iaRapida: () => [{ id: 'ai-quick-input', x: 34, y: 50, w: 452 - 36 - 52, h: 36, size: 13.5 }],
  panelIA: (b) => charlaOpen() ? [charlaField(b)] : [{ id: 'chat-input', x: 22 + 2, y: 66 + 182 + 4 + iaGrow(), w: b.w - 44 - 46, h: 30, size: 13.5 }],
  panelSesiones: () => otherField(),
  panelNotas: (b) => [{ id: 'note-text', x: 18 + 200 + 14 + 12, y: 66 + 14, w: b.w - 18 - (18 + 200 + 14) - 24, h: b.h - 66 - 18 - 20, size: 13.5, area: true }],
  panelPortapapeles: () => [clipboardField()],
  panelAgenda: (b) => agendaField(b),
};
let placed = [];

function clearOverlays() {
  for (const el of placed) {
    for (const p of ['visibility', 'pointer-events', 'position', 'caret-color', 'left', 'top', 'width', 'height', 'background', 'border', 'box-shadow', 'color', 'font-size', 'padding', 'margin', 'z-index', 'opacity', 'transition', 'outline', 'resize', 'caret-color', 'line-height', 'font-family', 'transform', 'white-space', 'overflow']) el.style.removeProperty(p);
    delete el.dataset.michiOverlay;
    delete el.dataset.michiField;
  }
  placed = [];
}

/** Coloca (o quita) los campos de texto del panel sobre el dibujo. rect: la isla en pantalla. */
export function syncOverlays(proto, rect, visible) {
  const list = visible && OVERLAYS[proto] ? OVERLAYS[proto]({ w: rect.width, h: rect.height }) : [];
  const ids = new Set(list.map((o) => o.id));
  if (placed.some((el) => !ids.has(el.id))) clearOverlays();
  for (const o of list) {
    const el = $(o.id);
    if (!el) continue;
    const st = el.style;
    const set = (p, v) => st.setProperty(p, v, 'important');
    if (!placed.includes(el)) {
      placed.push(el);
      el.dataset.michiOverlay = 'on';
      set('visibility', 'visible');
      set('pointer-events', 'auto');
      set('position', 'fixed');
      set('background', 'transparent');
      set('border', '0');
      set('box-shadow', 'none');
      set('outline', 'none');
      // el lienzo va encima de toda la isla: el campo de verdad queda transparente (recibe teclas y
      // clics) y el dibujo pinta su texto y su cursor con la letra del borrador
      set('color', 'transparent');
      set('caret-color', 'transparent');
      set('font-family', 'Inter, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif');
      set('margin', '0');
      set('resize', 'none');
      set('z-index', '2147483001');
      set('transform', 'none');
      set('transition', 'opacity 200ms ease');
      delete el.dataset.michiField;
    }
    const kind = o.area ? 'area' : 'line';
    if (el.dataset.michiField !== kind) { // la caja de la IA pasa de una línea a varias al abrir la conversación
      el.dataset.michiField = kind;
      set('padding', o.area ? '0' : '0 2px');
      if (o.area) { st.removeProperty('white-space'); st.removeProperty('overflow'); } else { set('white-space', 'pre'); set('overflow', 'hidden'); } // una sola línea: Inicio y Fin van a sus puntas
      set('line-height', o.row ? `${o.row}px` : o.area ? '1.6' : `${o.h}px`);
    }
    set('font-size', `${o.size}px`);
    set('width', `${o.w}px`);
    set('height', `${o.h}px`);
    // fixed dentro de un padre con transform se mide desde ese padre: se corrige con lo que se ve
    set('left', `${rect.left + o.x}px`);
    set('top', `${rect.top + o.y}px`);
    const r = el.getBoundingClientRect();
    const dx = rect.left + o.x - r.left;
    const dy = rect.top + o.y - r.top;
    if (Math.abs(dx) > 0.5) set('left', `${rect.left + o.x + dx}px`);
    if (Math.abs(dy) > 0.5) set('top', `${rect.top + o.y + dy}px`);
  }
}

/** ¿La nota o la pila del Inicio se están moviendo? Mientras, el lienzo no para. */
export function fieldScrolling(proto) { return (proto === 'panelNotas' && noteScrolling($('note-text'))) || (proto === 'panelInicio' && pileMoving()) || (proto === 'panelAgenda' && agendaMoving()) || listScrolling(); }

export function hideOverlays() {
  clearOverlays();
}

// El texto de los campos, pintado en el lienzo (el campo de verdad está debajo, transparente)
export function drawFieldText(ctx, proto, b, t) {
  const font = M.H.FONT;
  const still = isMotionReduced();
  if (proto === 'panelIA') {
    const el = $('chat-input');
    if (!el || charlaMoving() || charlaOpen()) return; // la conversación pinta su propia caja
    const o = { x: b.x + 22 + 18, w: b.w - 44 - 60, cy: b.y + 66 + 182 + 19.5 + iaGrow() };
    const busy = state.chat.busy === true || $('ai')?.dataset.chatBusy === 'true';
    if (!el.value && !busy) M.H.text(ctx, 'Pregúntale a Michi', o.x, o.cy, 13.5, 450, 'rgba(255,255,255,0.32)', 'left');
    if (el.value || !busy) drawLineField(ctx, el, t, { ...o, size: 13.5, font, still, focused: document.activeElement === el && !menuOpen(), color: '#FF9A3C', select: 'rgba(255,154,60,0.34)' });
  } else if (proto === 'panelNotas') {
    const el = $('note-text');
    if (!el) return;
    const top = b.y + 66;
    const x = b.x + 18 + 200 + 14 + 22;
    drawNoteField(ctx, el, t, { x, w: b.x + b.w - 18 - 22 - x, titleY: top + 32, top: top + 71, h: b.h - 66 - 18 - 71 - 13, font, still, focused: document.activeElement === el && !menuOpen(), color: '#FFC94D', select: 'rgba(255,201,77,0.32)' });
  }
}

setPageOpener(() => closeList());
if (typeof document !== 'undefined') {
  initLists(() => $('island')?.dataset.michiCanvas === 'on');
  // Esc cierra primero lo que está abierto encima (lista o menú) y no el panel (panel.js lo respeta)
  document.addEventListener('keydown', (event) => {
    // Y y N responden al permiso que tienes delante en el detalle de la sesión
    if (state.isExpanded && $('island')?.dataset.michiDraw === 'panelSesiones' && !menuOpen() && sessionsKey(event)) { event.preventDefault(); event.stopPropagation(); return; }
    if (event.key !== 'Escape' || !(menu.open || models.open || listOpen() || charlaMenu())) return;
    event.preventDefault();
    menu.open = models.open = false;
    closePlus();
    closeList();
    askRepaint();
  }, true);
}

/** Abre una sección del menú «Más» desde fuera (atajos y pruebas). */
export function openPanelSection(key) {
  openSection(key);
}

/** En «Vista completa», qué pestaña muestra la barra dibujada encima. */
export function marcoState() {
  if (state.airpodsOpen) return 'panelAudifonos';
  if (getCurrentTab() === 'clipboard' && getSegment() === 'files') return 'panelBandeja';
  return PANEL_OF[getCurrentTab()] || 'panelInicio';
}

/** La isla lleva un rato sin usarse: suelta las fotos que tenía abiertas (se vuelven a abrir al verlas). */
export function dropPanelCaches() {
  dropPictures();
  dropCharla();
}
