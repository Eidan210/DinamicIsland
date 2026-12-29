// =============================================================================
//  renderer/modules/notices.js — El centro de avisos
// -----------------------------------------------------------------------------
//  Los avisos de Notch: los que manda main.js (Pomodoro terminado, un error en
//  settings.json, un atajo ocupado, el helper...) y los de esta página (la
//  batería).
//    • La campana de la barra superior cuenta los que no has visto y, al
//      pulsarla, despliega la lista.
//    • Los importantes (alert) salen además en la isla unos segundos. Si pulsas
//      el aviso, se abre el panel con la lista.
//    • Un puntito azul en la mini-muesca recuerda que hay avisos sin ver.
//  Solo viven en memoria: al cerrar Notch se olvidan.
// =============================================================================

import { $, animate, cssEasing, setText, getMotionScale } from './utils.js';
import { springEasing } from './spring.js';
import { state } from './state.js';
import { showAlert, updateShape } from './island.js';
import { pourLeft } from './michi-avisos.js';
import { claimPanelPopover, onPanelChange, releasePanelPopover } from './panel.js';
import { onTabChange } from './tabs.js';

const MAX_NOTICES = 50;
const ALERT_MS = 4500; // lo que dura un aviso importante en la isla
const SCENE_MS = 4500; // batería baja y agenda: lo que tarda Michi en llegar, y un momento para leerlo
const LIVE_ALERT_MS = 4000; // «Descarga lista», «Compilar falló»: lo que dura su tarjeta
const OPEN_LIST_DELAY = 160; // ms tras abrir el panel desde un aviso
const SVG_NS = 'http://www.w3.org/2000/svg';

// Icono de cada tipo de aviso (están en index.html, al principio)
const KIND_ICONS = { pomodoro: 'i-timer', timer: 'i-timer', battery: 'i-battery', error: 'i-warning', keyboard: 'i-keyboard', ai: 'i-claude', water: 'i-drop', task: 'i-check', airpods: 'i-airpods-pro-2', headphones: 'i-headphones', call: 'i-phone', 'windows-notification': 'i-bell', wellbeing: 'i-eye', monitor: 'i-monitor', summary: 'i-w-week', live: 'i-tray', xp: 'i-star', gamer: 'i-gaming', github: 'i-pull', recorder: 'i-record', auto: 'i-bolt', plugin: 'i-bolt', sync: 'i-cloud-sync', commits: 'i-github', chat: 'i-sparkles', weather: 'i-w-weather' };
const TONE_ICONS = { success: 'i-check', warning: 'i-warning', danger: 'i-warning', info: 'i-info' };
// En la isla el icono ya va en su círculo: el dibujo de dentro, sin otro círculo ni triángulo relleno
const ALERT_MARKS = { 'i-check': 'i-check-mark', 'i-info': 'i-info-mark', 'i-warning': 'i-warning-mark' };
const TONES = ['info', 'success', 'warning', 'danger'];

const island = $('island');
const bellButton = $('notices-button');
const countEl = $('notices-count');
const popover = $('notices');
const listEl = $('notices-list');
const emptyEl = $('notices-empty');
const clearButton = $('notices-clear');
const statusDot = $('status-dot');
const alertEl = $('alert');
const alertIcon = $('alert-icon');
const alertAppImg = $('alert-app-img');
const alertIconWrap = $('alert-icon-wrap');
const alertTitle = $('alert-title');
const alertBody = $('alert-body');
const alertTime = $('alert-time');
const alertActions = $('alert-actions');

let notices = []; // del más antiguo al más nuevo
let localCount = 0;
let openOnExpand = false; // pulsaste un aviso de la isla: al abrirse el panel, enseñamos la lista
let openOnExpandTimer = null;
let alertSwapGeneration = 0;
let alertTextEffect = null;
let bellMotion = null;
const noticeRows = new Map(); // clave del grupo → fila
// Premium: respuesta a un correo abierta en un grupo (clave → estado). Solo en memoria.
const replies = new Map();
// Premium (tanda D): borradores de respuesta rápida, por conversación.
const drafts = new Map();
const DRAFT_VARIANTS = ['auto', 'short', 'formal'];
const expandedGroups = new Set(); // grupos de mensajes desplegados

function iconFor(notice) {
  return KIND_ICONS[notice.kind] || TONE_ICONS[notice.tone] || 'i-info';
}

/** Revisa lo que llega (de main.js o de esta página) para no fiarnos de nada raro. */
const ACTION_TYPES = ['battery-saver', 'open-file', 'show-file', 'show-window', 'weather-city', 'tour-start', 'tour-later'];

/** Botones del aviso (main/notice-actions-core.js decide qué hacen): hasta 2. */
export function cleanNoticeActions(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((action) => action && ACTION_TYPES.includes(action.type) && typeof action.label === 'string' && action.label.trim())
    .slice(0, 2)
    .map((action) => ({ type: action.type, label: action.label.trim().slice(0, 24), token: typeof action.token === 'string' ? action.token.slice(0, 64) : '' }));
}

/** Pulsa un botón de un aviso; si falla, el botón lo dice. */
async function runNoticeAction(action, button) {
  if (!window.notch?.notices?.action) return;
  button.disabled = true;
  let result = null;
  try { result = await window.notch.notices.action(action); } catch { result = null; }
  button.disabled = false;
  if (!result?.ok) button.textContent = 'No se pudo';
}

function createActionButtons(notice, className) {
  return notice.actions.map((action) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.dataset.action = action.type;
    button.textContent = action.label;
    button.addEventListener('pointerdown', (event) => event.stopPropagation());
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      void runNoticeAction(action, button);
    });
    return button;
  });
}

function cleanNotice(notice) {
  return {
    id: String(notice.id),
    key: typeof notice.key === 'string' ? notice.key : '',
    kind: String(notice.kind || 'info'),
    tone: TONES.includes(notice.tone) ? notice.tone : 'info',
    title: String(notice.title || ''),
    text: String(notice.text || ''),
    alert: notice.alert === true,
    mode: ['off', 'cancellation', 'transparency', 'adaptive'].includes(notice.mode) ? notice.mode : '',
    variant: typeof notice.variant === 'string' ? notice.variant : '',
    appId: typeof notice.appId === 'string' ? notice.appId : '',
    appName: typeof notice.appName === 'string' ? notice.appName : '',
    appIcon: typeof notice.appIcon === 'string' && notice.appIcon.startsWith('data:image/') ? notice.appIcon : '',
    appColor: typeof notice.appColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(notice.appColor) ? notice.appColor : '',
    timeLabel: typeof notice.timeLabel === 'string' ? notice.timeLabel : '',
    conversation: typeof notice.conversation === 'string' ? notice.conversation.slice(0, 120) : '',
    canOpen: notice.canOpen === true && typeof notice.appId === 'string' && notice.appId.length > 0,
    canReply: notice.canReply === true,
    canDraft: notice.canDraft === true,
    fromPhone: notice.fromPhone === true,
    phoneApp: notice.fromPhone === true && typeof notice.phoneApp === 'string' ? notice.phoneApp.slice(0, 40) : '',
    phoneBridge: notice.fromPhone === true && typeof notice.phoneBridge === 'string' ? notice.phoneBridge.slice(0, 40) : '',
    actions: cleanNoticeActions(notice.actions),
    detail: notice.detail && typeof notice.detail === 'object' ? notice.detail : null, // los datos sueltos, para dibujarlo
    time: Number(notice.time) || Date.now(),
    unread: true,
  };
}

/** Guarda un aviso y, si es importante, lo enseña en la isla. */
function addNotice(rawNotice, { present = true } = {}) {
  const notice = cleanNotice(rawNotice);
  if (notices.some((item) => item.id === notice.id)) return; // ya lo teníamos
  // Un aviso con la misma clave sustituye al anterior (p. ej. "batería baja" → "muy baja").
  if (notice.key) notices = notices.filter((item) => item.key !== notice.key);
  notices.push(notice);
  if (notices.length > MAX_NOTICES) notices.shift();

  if (isOpen()) {
    renderList();
    notice.unread = false; // la lista está abierta: ya lo estás viendo
  } else if (state.isExpanded) {
    ringBell();
  }
  renderCount();
  const suppressedByDnd =
    state.settings?.doNotDisturb === true ||
    (notice.kind === 'windows-notification' && state.settings?.windowsNotifications === false);
  if (present && notice.alert && !state.isExpanded && !suppressedByDnd) presentAlert(notice);
}

/** Avisos que nacen en la página (p. ej. la batería). */
export function addLocalNotice(notice) {
  localCount += 1;
  addNotice({ ...notice, id: `local-${localCount}`, time: Date.now() });
}

/** Al arrancar: los avisos que main.js guardó antes de que la página estuviera lista. */
export function loadInitialNotices(list) {
  if (!Array.isArray(list)) return;
  list.forEach((notice) => addNotice(notice, { present: false }));
  // Si alguno importante es de hace nada (p. ej. un error al arrancar), lo enseñamos.
  const recent = list.filter((notice) => notice.alert && Date.now() - notice.time < 15000).pop();
  if (recent) presentAlert(cleanNotice(recent));
}

/**
 * «Temporizador de 10 min · Te aviso a las 4:28»: la respuesta a algo que acabas de pedir. Sale aunque esté
 * puesto «No molestar» y no se guarda en la lista. `done: false`: no se pudo (la isla no pone el check).
 */
export function showTimerNote({ title, sub = '', done = true }, duration) {
  presentAlert({ kind: 'timer', mode: 'note', tone: done ? 'success' : 'info', key: '', title, text: sub, variant: 'pill', duration });
}

/** Acabas de hacer un commit. No se guarda en la lista: allí ya lo deja mood.js. */
export function showCommitNote({ title, text = '' }, duration) {
  presentAlert({ kind: 'commits', mode: '', tone: 'success', key: '', title, text, variant: 'pill', duration });
}

/** Respuestas de la IA que llegaron con la isla cerrada (ia-fondo.js): tocar su aviso las abre. */
let openAnswer = null;
export const setAnswerOpener = (fn) => { openAnswer = fn; };
export const removeNotice = (key) => removeByKey(key);

function removeByKey(key) {
  const before = notices.length;
  notices = notices.filter((notice) => notice.key !== key);
  if (notices.length === before) return;
  renderCount();
  if (isOpen()) renderList();
}

function clearAll() {
  if (document.activeElement === clearButton) popover.focus({ preventScroll: true });
  notices = [];
  window.notch.notices.clear();
  renderCount();
  renderList();
}

// -----------------------------------------------------------------------------
// Dibujar
// -----------------------------------------------------------------------------

/** Determina si el aviso usa C2 (notch-drop), notification (Hito 2) o C1 (pastilla corta). */
export function getAlertVariant(notice) {
  if (notice.variant) return notice.variant;
  if (notice.kind === 'windows-notification') return 'notification';
  if (notice.kind === 'airpods' || notice.kind === 'headphones') return 'accessory';
  if (notice.kind === 'water' || notice.kind === 'pomodoro' || notice.kind === 'task') {
    return 'notch-drop';
  }
  return 'pill';
}

export function getAlertDuration(variant, notice = null) {
  if (notice?.duration) return notice.duration;
  if (notice?.kind === 'live' && notice.tone !== 'info') return LIVE_ALERT_MS;
  if (notice?.kind === 'chat') return 7000; // el comienzo de la respuesta: da tiempo a leerlo
  if (notice?.key === 'premium-tour') return 12_000; // pregunta algo y sale una sola vez
  if (notice?.key === 'tour-local') return 6000; // trae el atajo para probarla
  if (notice?.kind === 'commits') return 5200; // «Aún no hay commit hoy»
  if (['battery', 'calendar', 'schedule'].includes(notice?.kind)) return SCENE_MS;
  if (variant === 'accessory') return 4500;
  if (variant === 'notification') return 4200;
  return variant === 'notch-drop' ? 5000 : 2500;
}

function renderAlert(notice) {
  alertSwapGeneration++;
  alertTextEffect?.cancel();
  alertTextEffect = null;
  const accessory = notice.kind === 'airpods' || notice.kind === 'headphones';
  const isWinNotif = notice.kind === 'windows-notification' || notice.variant === 'notification';
  alertEl.dataset.tone = notice.tone;
  alertEl.dataset.kind = notice.kind;
  alertEl.dataset.mode = notice.mode || '';
  // qué actividad anuncia: la isla dibuja su tarjeta con los datos de esa (michi-actividades.js)
  state.alertKey = notice.key;
  state.alertNotice = notice;
  alertEl.dataset.turn = String(alertSwapGeneration); // otro aviso igual al anterior también se vuelve a pintar
  if (notice.kind === 'live' && notice.tone !== 'info') state.liveAlerted = notice.key;
  if (notice.appColor) {
    alertEl.style?.setProperty?.('--app-color', notice.appColor);
  } else {
    alertEl.style?.removeProperty?.('--app-color');
  }
  if (alertAppImg) {
    if (isWinNotif && notice.appIcon) {
      alertAppImg.src = notice.appIcon;
      alertAppImg.hidden = false;
      alertEl.dataset.hasAppIcon = 'true';
    } else {
      alertAppImg.removeAttribute?.('src');
      alertAppImg.hidden = true;
      delete alertEl.dataset.hasAppIcon;
    }
  }
  alertEl.dataset.fromPhone = String(notice.fromPhone === true);
  // Premium (tanda D): sin icono de la app, el aviso del teléfono enseña la inicial de quien escribe.
  const monogram = notice.fromPhone && !(isWinNotif && notice.appIcon) ? Array.from(notice.title.trim())[0]?.toUpperCase() || '' : '';
  alertIconWrap?.setAttribute?.('data-monogram', monogram);
  if (alertTime) {
    if (isWinNotif) {
      alertTime.hidden = false;
      // Premium (tanda D): un aviso del teléfono dice de dónde viene.
      setText(alertTime, notice.fromPhone ? 'teléfono' : notice.timeLabel || timeAgo(notice.time));
    } else {
      alertTime.hidden = true;
      setText(alertTime, '');
    }
  }
  const icon = iconFor(notice);
  alertIcon.setAttribute('href', `#${ALERT_MARKS[icon] || icon}`);
  setText(alertTitle, accessory && !notice.mode ? notice.text : notice.title);
  setText(alertBody, accessory && !notice.mode ? notice.title : notice.text);
  if (alertActions) {
    const buttons = notice.actions?.length ? createActionButtons(notice, 'alert-action') : [];
    alertActions.replaceChildren?.(...buttons);
    alertActions.hidden = buttons.length === 0;
    alertEl.dataset.hasActions = String(buttons.length > 0);
  }
  fitAlert();
}

/**
 * Sustituye fluidamente el contenido del aviso actual (Fase C1 / B3)
 * sin contraer y reabrir la forma de la isla.
 */
function animateAlertSwap(notice, duration, variant) {
  const generation = ++alertSwapGeneration;
  const scale = getMotionScale();
  const text = alertTitle?.parentElement;
  const visible = alertTextEffect && text ? getComputedStyle(text) : null;
  const from = visible ? { opacity: visible.opacity, translate: visible.translate, scale: visible.scale } : { opacity: 1, translate: '0 0', scale: '1' };
  alertTextEffect?.cancel();

  const reveal = () => {
    if (generation !== alertSwapGeneration) return;
    renderAlert(notice);
    showAlert(duration, { variant });
    updateShape();
    alertTextEffect?.cancel();
    const next = animate(text, [
      { opacity: .22, translate: '14px 4px', scale: '.963 .975' },
      { opacity: 1, translate: '0 0', scale: '1' },
    ], { duration: 330 * scale, easing: springEasing({ response: .32, damping: .8, duration: 330 }) });
    alertTextEffect = next;
    if (next) next.onfinish = () => { if (alertTextEffect === next) alertTextEffect = null; };
  };

  alertTextEffect = animate(text, [from, { opacity: 0, translate: '-10px -3px', scale: '.98' }], {
    duration: 124 * scale, easing: cssEasing('--ease-departure'), fill: 'forwards',
  });
  if (alertTextEffect) alertTextEffect.onfinish = reveal;
  else reveal();
}

/** El aviso grande de la isla (Fase C: pastilla corta C1 o aviso que baja C2). */
// ── El aviso a la medida ────────────────────────────────────────────────────
//  La isla mide lo justo para su texto (antes, 430 px siempre, con un hueco a la derecha).
//  Se calcula una vez, al ponerlo: nada de medir en cada cuadro.
const ALERT_FIT = { left: 13, icon: 38, gap: 12, right: 24, min: 208, max: 440, line: 300 };
let ruler = null;

function textWidth(element) {
  ruler ||= document.createElement('canvas').getContext?.('2d');
  if (!ruler || !element?.textContent) return 0;
  const style = getComputedStyle(element);
  ruler.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  if ('letterSpacing' in ruler) ruler.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
  return Math.ceil(ruler.measureText(element.textContent).width) + 3; // un poco más: el navegador redondea distinto
}

/** Cuánto mide un aviso con ese título, ese texto y lo que lleve a la derecha (botones o la hora). */
export function alertBox({ title, body, extra = 0 }) {
  const F = ALERT_FIT;
  const side = extra ? extra + 14 : 0;
  const room = F.max - F.left - F.icon - F.gap - F.right - side;
  // una línea si cabe con holgura; si no, dos parecidas de largas
  const two = body > Math.min(F.line, room);
  const text = Math.min(room, Math.max(title, two ? Math.min(F.line, Math.ceil(body * 0.53) + 14) : body));
  return { width: Math.max(F.min, Math.round(F.left + F.icon + F.gap + text + side + F.right)), height: two ? 78 : body ? 62 : 54 };
}

function fitAlert() {
  if (!island?.style?.setProperty || !alertTitle) return;
  // los botones se miden por su texto: aún pueden estar ocultos
  const buttons = [...(alertActions?.children || [])].reduce((sum, button) => sum + textWidth(button) + 28 + 6, -6);
  const box = alertBox({ title: textWidth(alertTitle), body: textWidth(alertBody), extra: Math.max(buttons, alertTime && !alertTime.hidden ? textWidth(alertTime) : 0) });
  island.style.setProperty('--alert-w', `${box.width}px`);
  island.style.setProperty('--alert-h', `${box.height}px`);
}

function presentAlert(notice) {
  // «¡Meta de agua completada!» espera a que se vea subir el agua del vaso que acabas de marcar
  const wait = notice.key === 'water:goal' ? pourLeft() : 0;
  if (wait) { setTimeout(() => { if (!state.isExpanded) presentAlert(notice); }, wait); return; }
  const variant = getAlertVariant(notice);
  const duration = getAlertDuration(variant, notice);

  if (state.shape === 'alert') {
    // Si ya hay un aviso en pantalla, animación B3 sin cerrar y reabrir
    animateAlertSwap(notice, duration, variant);
  } else {
    renderAlert(notice);
    showAlert(duration, { variant });
    updateShape();
  }
}

/** El número de la campana y el punto azul de la mini-muesca. */
// La isla dibujada tiene su propia lista (michi-listas.js): se entera de los cambios y la abre ella.
const watchers = [];
let drawnList = null;
export const onNoticesChange = (fn) => watchers.push(fn);
export const setDrawnList = (open) => { drawnList = open; };
export const clearNotices = () => clearAll();
export const dismissNotice = (key) => dismissGroup(key);
export function seeNotices() {
  notices.forEach((notice) => { notice.unread = false; });
  renderCount();
}

/** Los avisos listos para pintar: uno por conversación, con lo que se puede hacer desde la lista. */
export function noticeGroups() {
  return groupNotices(notices).map((group) => {
    const [notice] = group.items;
    const actions = [];
    const inPage = (selector) => () => openInPage(group.key, selector);
    if (notice.kind === 'water' && notice.key === 'water:reminder') actions.push({ label: 'Ya tomé', run: () => window.notch?.water?.drink?.() });
    if (notice.canOpen) actions.push({ label: `Abrir ${notice.fromPhone ? notice.phoneBridge || 'Enlace Móvil' : notice.appName || 'app'}`, run: () => openApp(notice) });
    if (notice.canReply) actions.push({ label: 'Responder', run: inPage('.notice-reply-btn') });
    else if (notice.canDraft && window.notch.plus?.replyDraft) actions.push({ label: 'Borrador', run: inPage('.notice-draft-btn') });
    if (notice.kind === 'chat') actions.push({ label: 'Ver respuesta', run: () => openAnswer?.(notice.key) });
    for (const action of notice.actions) actions.push({ label: action.label, run: () => window.notch?.notices?.action?.(action) });
    const app = notice.fromPhone ? notice.phoneApp || 'Tu teléfono' : notice.kind === 'windows-notification' && notice.appName !== notice.title ? notice.appName : '';
    return {
      key: group.key, count: group.items.length, unread: group.items.some((item) => item.unread), time: notice.time, tone: notice.tone,
      title: notice.title, text: [app, notice.text].filter(Boolean).join(' · '), icon: notice.fromPhone ? 'i-phone-device' : iconFor(notice), appIcon: notice.appIcon,
      actions, open: notice.kind === 'chat' ? () => openAnswer?.(notice.key) : notice.canOpen ? () => openApp(notice) : null,
    };
  });
}

// Responder y Borrador llevan un formulario: se hacen en la lista de la página, ya abierta en ese aviso.
let openPage = null;
export const setPageOpener = (fn) => { openPage = fn; };
function openInPage(key, selector) {
  openPage?.();
  setTimeout(() => { openList(true); noticeRows.get(key)?.item.querySelector(selector)?.click(); }, 420);
}

function renderCount() {
  watchers.forEach((fn) => fn());
  const unread = notices.filter((notice) => notice.unread).length;
  countEl.hidden = unread === 0;
  setText(countEl, unread > 9 ? '9+' : String(unread));
  bellButton.setAttribute('aria-label', unread ? `Avisos: ${unread} sin ver` : 'Avisos');
  statusDot.classList.toggle('is-on', unread > 0);
  clearButton.disabled = notices.length === 0;
}

/**
 * Las notificaciones de Windows de una misma app y conversación (p. ej. los
 * mensajes de Ana en WhatsApp) se juntan en una sola fila; lo demás va suelto.
 */
export function groupKeyFor(notice) {
  if (notice.kind === 'windows-notification' && notice.appId) {
    return `win\u0000${notice.appId}\u0000${notice.conversation || notice.title}`;
  }
  return `id\u0000${notice.id}`;
}

/** Grupos del más nuevo al más antiguo; dentro de cada grupo, también del más nuevo. */
export function groupNotices(list) {
  const groups = new Map();
  for (let i = list.length - 1; i >= 0; i--) {
    const notice = list[i];
    const key = groupKeyFor(notice);
    const group = groups.get(key);
    if (group) group.items.push(notice);
    else groups.set(key, { key, items: [notice] });
  }
  return [...groups.values()];
}

/** La lista, del más nuevo al más antiguo, con los mensajes agrupados. */
function renderList() {
  const groups = groupNotices(notices);
  const keys = new Set(groups.map((group) => group.key));
  for (const [key, row] of noticeRows) {
    if (keys.has(key)) continue;
    row.item.remove();
    noticeRows.delete(key);
    expandedGroups.delete(key);
    const reply = replies.get(key);
    if (reply?.token) window.notch?.notices?.replyCancel?.(reply.token);
    replies.delete(key);
    if (drafts.get(key)?.status === 'loading') window.notch?.plus?.replyCancel?.();
    drafts.delete(key);
  }
  groups.forEach((group, position) => {
    const reply = replies.get(group.key);
    const draft = drafts.get(group.key);
    const signature = group.items.map((notice) => notice.id).join(',') + (expandedGroups.has(group.key) ? '+' : '')
      + (reply ? `|${reply.status}:${reply.error || ''}` : '')
      + (draft ? `|d${draft.run}:${draft.status}:${draft.error || ''}:${draft.chips?.length || 0}` : '');
    let row = noticeRows.get(group.key);
    if (row && row.signature !== signature) {
      const fresh = createNoticeItem(group);
      row.item.replaceWith(fresh.item);
      row = fresh;
      noticeRows.set(group.key, row);
    } else if (!row) {
      row = createNoticeItem(group);
      noticeRows.set(group.key, row);
    }
    row.signature = signature;
    if (listEl.children[position] !== row.item) listEl.insertBefore(row.item, listEl.children[position] || null);
    row.item.classList.toggle('is-unread', group.items.some((notice) => notice.unread));
  });
  refreshNoticeTimes();
  emptyEl.hidden = notices.length > 0;
  clearButton.disabled = notices.length === 0;
}

function refreshNoticeTimes() {
  for (const row of noticeRows.values()) setText(row.time, timeAgo(row.newest.time));
}

/** Quita un grupo entero (o un aviso suelto) de la lista y de main. */
function dismissGroup(key) {
  const group = groupNotices(notices).find((item) => item.key === key);
  if (!group) return;
  const ids = new Set(group.items.map((notice) => notice.id));
  const row = noticeRows.get(key);
  if (row?.item.contains(document.activeElement)) popover.focus({ preventScroll: true });
  notices = notices.filter((notice) => !ids.has(notice.id));
  const mainIds = [...ids].map(Number).filter(Number.isSafeInteger);
  if (mainIds.length) window.notch.notices.dismiss?.(mainIds);
  renderCount();
  renderList();
}

async function openApp(notice, button) {
  if (!notice.canOpen) return;
  if (button) button.disabled = true;
  try {
    const result = await window.notch.notices.openApp?.(notice.appId);
    if (result?.ok) {
      closeList();
      window.notch.collapse?.();
      return;
    }
  } catch {}
  if (button) {
    button.disabled = false;
    button.textContent = 'No se pudo abrir';
  }
}

function createNoticeItem(group) {
  const [notice] = group.items;
  const count = group.items.length;
  const expanded = expandedGroups.has(group.key);
  const item = document.createElement('li');
  item.className = 'notice';
  item.dataset.tone = notice.tone;
  item.dataset.kind = notice.kind;
  if (count > 1) item.dataset.count = String(count);

  const icon = document.createElement('span');
  icon.className = 'notice-icon';
  if (notice.appColor) icon.style?.setProperty?.('--app-color', notice.appColor);
  if (notice.appIcon) {
    const img = document.createElement('img');
    img.className = 'notice-app-img';
    img.src = notice.appIcon;
    img.alt = notice.appName || '';
    icon.append(img);
  } else {
    icon.append(createIcon(notice.fromPhone ? 'i-phone-device' : iconFor(notice)));
  }
  if (notice.fromPhone) icon.dataset.fromPhone = 'true';

  // textContent (no innerHTML): el texto nunca se interpreta como HTML.
  const title = document.createElement('span');
  title.className = 'notice-title';
  title.textContent = notice.title;
  const time = document.createElement('span');
  time.className = 'notice-time';
  const top = document.createElement('div');
  top.className = 'notice-top';
  top.append(title);
  if (count > 1) {
    const badge = document.createElement('span');
    badge.className = 'notice-count';
    badge.textContent = String(count);
    badge.setAttribute('aria-label', `${count} mensajes`);
    top.append(badge);
  }
  top.append(time);

  const body = document.createElement('div');
  body.className = 'notice-body';
  body.append(top);
  if (notice.fromPhone) {
    // Premium (tanda D): avisos del teléfono (Enlace Móvil y similares).
    const app = document.createElement('span');
    app.className = 'notice-app notice-phone';
    app.append(createIcon('i-phone-device'));
    const label = document.createElement('span');
    label.textContent = notice.phoneApp ? `${notice.phoneApp} · en tu teléfono` : 'En tu teléfono';
    app.append(label);
    body.append(app);
  } else if (notice.appName && notice.kind === 'windows-notification' && notice.appName !== notice.title) {
    const app = document.createElement('span');
    app.className = 'notice-app';
    app.textContent = notice.appName;
    body.append(app);
  }
  const texts = expanded ? group.items : [notice];
  for (const entry of texts) {
    if (!entry.text) continue;
    const text = document.createElement('p');
    text.className = 'notice-text';
    text.textContent = entry.text;
    body.append(text);
  }

  const actions = document.createElement('div');
  actions.className = 'notice-actions';
  if (count > 1) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'notice-action';
    more.textContent = expanded ? 'Ver menos' : `Ver ${count - 1} más`;
    more.setAttribute('aria-expanded', String(expanded));
    more.addEventListener('click', (event) => {
      event.stopPropagation();
      if (expandedGroups.has(group.key)) expandedGroups.delete(group.key);
      else expandedGroups.add(group.key);
      renderList();
      noticeRows.get(group.key)?.item.querySelector('.notice-action')?.focus({ preventScroll: true });
    });
    actions.append(more);
  }
  if (notice.canOpen) {
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'notice-action notice-open';
    open.textContent = `Abrir ${notice.fromPhone ? notice.phoneBridge || 'Enlace Móvil' : notice.appName || 'app'}`;
    open.addEventListener('click', (event) => {
      event.stopPropagation();
      void openApp(notice, open);
    });
    actions.append(open);
  }
  if (notice.canReply && !replies.has(group.key)) {
    const reply = document.createElement('button');
    reply.type = 'button';
    reply.className = 'notice-action notice-reply-btn';
    reply.textContent = 'Responder';
    reply.addEventListener('click', (event) => {
      event.stopPropagation();
      void startReply(group.key, notice);
    });
    actions.append(reply);
  }
  if (notice.canDraft && !notice.canReply && !drafts.has(group.key) && window.notch.plus?.replyDraft) {
    const draftBtn = document.createElement('button');
    draftBtn.type = 'button';
    draftBtn.className = 'notice-action notice-draft-btn';
    draftBtn.textContent = 'Borrador';
    draftBtn.prepend(createIcon('i-compose'));
    draftBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      void startDraft(group.key, notice);
    });
    actions.append(draftBtn);
  }
  actions.append(...createActionButtons(notice, 'notice-action notice-extra-action'));
  if (actions.childElementCount) body.append(actions);
  if (replies.has(group.key)) body.append(createReplyForm(group.key));
  if (drafts.has(group.key)) body.append(createDraftForm(group.key));

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'notice-dismiss';
  dismiss.setAttribute('aria-label', count > 1 ? `Quitar los ${count} avisos de ${notice.title}` : `Quitar aviso: ${notice.title}`);
  dismiss.append(createIcon('i-close'));
  dismiss.addEventListener('click', (event) => {
    event.stopPropagation();
    dismissGroup(group.key);
  });

  item.append(icon, body, dismiss);
  return { item, time, newest: notice, signature: '' };
}

// -----------------------------------------------------------------------------
// Premium: responder un correo desde su aviso. Primero se busca el correo y se
// enseña a quién va; nada sale hasta tocar Enviar.
// -----------------------------------------------------------------------------

function setReply(key, patch) {
  const current = replies.get(key);
  if (!current) return;
  replies.set(key, { ...current, ...patch });
  renderList();
}

function focusReply(key) {
  noticeRows.get(key)?.item.querySelector('.notice-reply-input')?.focus({ preventScroll: true });
}

async function startReply(key, notice) {
  const previous = replies.get(key);
  replies.set(key, { noticeId: notice.id, status: 'loading', text: previous?.text || '', token: '', to: '', subject: '', error: '' });
  renderList();
  try {
    const result = await window.notch.notices.replyPrepare(notice.id);
    if (!replies.has(key)) {
      if (result?.token) window.notch.notices.replyCancel?.(result.token);
      return;
    }
    if (result?.ok) setReply(key, { status: 'ready', token: result.token, to: result.to, subject: result.subject });
    else setReply(key, { status: 'error', error: result?.error || 'No se pudo buscar el correo.' });
  } catch {
    setReply(key, { status: 'error', error: 'No se pudo buscar el correo.' });
  }
  focusReply(key);
}

async function sendReply(key) {
  const reply = replies.get(key);
  if (!reply || reply.status !== 'ready' || !reply.text.trim()) return;
  setReply(key, { status: 'sending', error: '' });
  try {
    const result = await window.notch.notices.replySend(reply.token, reply.text);
    if (result?.ok) {
      setReply(key, { status: 'sent', token: '', text: '' });
      setTimeout(() => {
        if (replies.get(key)?.status !== 'sent') return;
        replies.delete(key);
        renderList();
      }, 2500);
      return;
    }
    // El destino se usa una sola vez: para reintentar se vuelve a buscar el correo.
    setReply(key, { status: 'error', token: '', error: result?.error || 'No se pudo enviar la respuesta.' });
  } catch {
    setReply(key, { status: 'error', token: '', error: 'No se pudo enviar la respuesta.' });
  }
}

function cancelReply(key) {
  const reply = replies.get(key);
  if (reply?.token) window.notch.notices.replyCancel?.(reply.token);
  replies.delete(key);
  renderList();
}

function createReplyForm(key) {
  const reply = replies.get(key);
  const form = document.createElement('form');
  form.className = 'notice-reply';
  form.dataset.status = reply.status;
  form.addEventListener('click', (event) => event.stopPropagation());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void sendReply(key);
  });

  const to = document.createElement('p');
  to.className = 'notice-reply-to';
  to.textContent = {
    loading: 'Buscando el correo…',
    ready: `Para: ${reply.to} · ${reply.subject}`,
    sending: `Enviando a ${reply.to}…`,
    sent: `Respuesta enviada a ${reply.to}.`,
    error: reply.error,
  }[reply.status] || '';
  to.setAttribute('role', 'status');
  form.append(to);

  if (reply.status !== 'sent') {
    const input = document.createElement('textarea');
    input.className = 'notice-reply-input';
    input.rows = 3;
    input.maxLength = 5000;
    input.placeholder = 'Escribe tu respuesta…';
    input.setAttribute('aria-label', 'Respuesta al correo');
    input.value = reply.text;
    input.disabled = reply.status === 'sending';
    input.addEventListener('input', () => {
      const current = replies.get(key);
      if (current) current.text = input.value;
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelReply(key); return; }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void sendReply(key); }
      event.stopPropagation(); // los atajos de la isla no se disparan mientras escribes
    });

    const buttons = document.createElement('div');
    buttons.className = 'notice-actions';
    const send = document.createElement('button');
    send.type = reply.status === 'error' ? 'button' : 'submit';
    send.className = 'notice-action notice-reply-send';
    send.textContent = reply.status === 'error' ? 'Buscar otra vez' : 'Enviar';
    send.disabled = reply.status === 'loading' || reply.status === 'sending';
    if (reply.status === 'error') {
      const notice = notices.find((item) => item.id === reply.noticeId);
      send.disabled = !notice;
      send.addEventListener('click', () => { if (notice) void startReply(key, notice); });
    }
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'notice-action';
    cancel.textContent = 'Cancelar';
    cancel.disabled = reply.status === 'sending';
    cancel.addEventListener('click', () => cancelReply(key));
    buttons.append(send, cancel);
    form.append(input, buttons);
  }
  return form;
}

// -----------------------------------------------------------------------------
// Premium (tanda D): respuesta rápida a un aviso de chat. Michi propone un
// borrador y «Copiar y abrir» lo deja en el portapapeles y abre la app: el
// mensaje lo pegas y lo envías tú. Aquí no hay ningún botón que envíe.
// -----------------------------------------------------------------------------

function setDraft(key, patch) {
  const current = drafts.get(key);
  if (!current) return;
  drafts.set(key, { ...current, ...patch });
  renderList();
}

async function startDraft(key, notice, variant = 'auto') {
  const previous = drafts.get(key);
  const run = (previous?.run || 0) + 1;
  drafts.set(key, { noticeId: notice.id, status: 'loading', text: previous?.text || '', chips: previous?.chips || [], app: previous?.app || '', sender: notice.title, note: '', error: '', canOpen: notice.canOpen, run, variant: previous?.variant || 0 });
  renderList();
  try {
    const result = await window.notch.plus.replyDraft(notice.id, variant);
    const current = drafts.get(key);
    if (!current || current.run !== run || result?.cancelled) return;
    if (!result?.ok) { setDraft(key, { status: 'error', error: result?.error || 'No se pudo preparar el borrador.' }); return; }
    setDraft(key, {
      status: 'ready',
      text: result.draft || current.text,
      chips: Array.isArray(result.chips) ? result.chips.slice(0, 3).map(String) : [],
      app: String(result.app || ''),
      openLabel: String(result.openLabel || result.app || ''),
      note: result.ai ? '' : String(result.note || ''),
      ai: result.ai === true,
      canOpen: result.canOpen === true,
    });
  } catch {
    if (drafts.get(key)?.run === run) setDraft(key, { status: 'error', error: 'No se pudo preparar el borrador.' });
  }
  noticeRows.get(key)?.item.querySelector('.notice-draft-input')?.focus({ preventScroll: true });
}

async function copyDraft(key) {
  const current = drafts.get(key);
  if (!current || current.status === 'copying' || !current.text.trim()) return;
  setDraft(key, { status: 'copying', error: '' });
  try {
    const result = await window.notch.plus.replyCopy(current.noticeId, current.text);
    if (!result?.ok) { setDraft(key, { status: 'ready', error: result?.error || 'No se pudo copiar.' }); return; }
    const app = result.app || current.app || 'la app';
    const where = result.bridge ? `${result.bridge}, en el chat de ${app}` : app;
    setDraft(key, { status: 'copied', copiedNote: result.opened ? `Copiado. Pégalo en ${where} y envíalo tú.` : `Copiado. Abre ${where}, pégalo y envíalo tú.` });
    if (result.opened) {
      setTimeout(() => {
        drafts.delete(key);
        closeList();
        window.notch.collapse?.();
      }, 900);
    }
  } catch {
    setDraft(key, { status: 'ready', error: 'No se pudo copiar.' });
  }
}

function cancelDraft(key) {
  if (drafts.get(key)?.status === 'loading') window.notch.plus?.replyCancel?.();
  drafts.delete(key);
  renderList();
}

function createDraftForm(key) {
  const draft = drafts.get(key);
  const form = document.createElement('form');
  form.className = 'notice-reply notice-draft';
  form.dataset.status = draft.status;
  form.addEventListener('click', (event) => event.stopPropagation());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void copyDraft(key);
  });

  const app = draft.app || 'la app';

  // Cabecera: qué es y para quién, en una línea.
  const head = document.createElement('div');
  head.className = 'notice-draft-head';
  head.append(createIcon('i-compose'));
  const title = document.createElement('span');
  title.className = 'notice-draft-title';
  title.textContent = 'Borrador';
  const who = document.createElement('span');
  who.className = 'notice-draft-for';
  who.textContent = `para ${draft.sender}`;
  head.append(title, who);
  form.append(head);

  const input = document.createElement('textarea');
  input.className = 'notice-reply-input notice-draft-input';
  input.rows = 2;
  input.maxLength = 2000;
  input.placeholder = draft.status === 'loading' ? 'Michi está escribiendo…' : 'Escribe tu respuesta…';
  input.setAttribute('aria-label', `Borrador de respuesta para ${draft.sender}`);
  input.value = draft.text;
  input.disabled = draft.status === 'loading';
  input.addEventListener('input', () => {
    const current = drafts.get(key);
    if (current) current.text = input.value;
    copy.disabled = !input.value.trim();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelDraft(key); return; }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void copyDraft(key); }
    event.stopPropagation();
  });
  form.append(input);

  if (draft.chips?.length && draft.status !== 'loading') {
    const chips = document.createElement('div');
    chips.className = 'notice-draft-chips';
    for (const chip of draft.chips) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'notice-draft-chip';
      button.textContent = chip;
      button.setAttribute('aria-pressed', String(draft.text === chip));
      button.addEventListener('click', () => {
        const current = drafts.get(key);
        if (!current) return;
        current.text = chip;
        input.value = chip;
        copy.disabled = false;
        for (const other of chips.children) other.setAttribute('aria-pressed', String(other === button));
        input.focus({ preventScroll: true });
      });
      chips.append(button);
    }
    form.append(chips);
  }

  // Botón principal a lo ancho; las acciones secundarias van como texto.
  const copy = document.createElement('button');
  copy.type = 'submit';
  copy.className = 'notice-action notice-reply-send notice-draft-primary';
  if (draft.status === 'copied') {
    copy.append(createIcon('i-check-mark'));
    const label = document.createElement('span');
    label.textContent = 'Copiado';
    copy.append(label);
  } else {
    copy.textContent = draft.canOpen ? `Copiar y abrir ${draft.openLabel || app}` : 'Copiar';
  }
  copy.disabled = draft.status === 'loading' || draft.status === 'copying' || !draft.text.trim();

  const buttons = document.createElement('div');
  buttons.className = 'notice-actions notice-draft-actions';
  buttons.append(copy);
  const secondary = document.createElement('div');
  secondary.className = 'notice-draft-secondary';
  if (draft.ai !== false || draft.status === 'loading') {
    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'notice-draft-link';
    again.textContent = 'Otra versión';
    again.disabled = draft.status === 'loading';
    again.addEventListener('click', () => {
      const notice = notices.find((item) => item.id === draft.noticeId);
      const variant = DRAFT_VARIANTS[((draft.variant || 0) + 1) % DRAFT_VARIANTS.length];
      if (notice) {
        drafts.set(key, { ...draft, variant: DRAFT_VARIANTS.indexOf(variant) });
        void startDraft(key, notice, variant);
      }
    });
    secondary.append(again);
  }
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'notice-draft-link';
  cancel.textContent = draft.status === 'copied' ? 'Cerrar' : 'Cancelar';
  cancel.addEventListener('click', () => cancelDraft(key));
  secondary.append(cancel);
  buttons.append(secondary);
  form.append(buttons);

  // Nota al pie: recuerda que el envío es tuyo.
  const foot = document.createElement('p');
  foot.className = 'notice-reply-to notice-draft-foot';
  foot.setAttribute('role', 'status');
  foot.textContent = {
    loading: 'Michi está escribiendo un borrador…',
    ready: draft.error || draft.note || `Lo envías tú en ${app}.`,
    copying: 'Copiando…',
    copied: draft.copiedNote || 'Copiado.',
    error: draft.error,
  }[draft.status] || '';
  form.append(foot);
  return form;
}

/** <svg><use href="#i-..."></use></svg> */
function createIcon(id) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${id}`);
  svg.append(use);
  return svg;
}

let minuteScheduleTimer = null;
let fullscreenHidden = false;
let appPaused = false;

function canRunMinuteUpdates() {
  return isOpen() && !document.hidden && !fullscreenHidden && !appPaused;
}

function stopMinuteUpdate() {
  clearTimeout(minuteScheduleTimer);
  minuteScheduleTimer = null;
}

/** Programa la actualización de los textos relativos al segundo exacto :00 de cada minuto. */
export function scheduleMinuteUpdate() {
  stopMinuteUpdate();
  if (!canRunMinuteUpdates()) return;
  const now = new Date();
  const msToNext = (60 - now.getSeconds()) * 1000 - now.getMilliseconds();
  minuteScheduleTimer = setTimeout(() => {
    minuteScheduleTimer = null;
    if (!canRunMinuteUpdates()) return;
    refreshNoticeTimes();
    scheduleMinuteUpdate();
  }, Math.max(1000, msToNext));
}

function syncMinuteUpdates() {
  if (canRunMinuteUpdates()) {
    refreshNoticeTimes();
    scheduleMinuteUpdate();
  } else {
    stopMinuteUpdate();
  }
}

/** "ahora", "12 min", "1 h" o la fecha (Fase C1, actualizado una vez por minuto). */
export function timeAgo(time) {
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  try {
    return new Date(time).toLocaleDateString(state.settings.locale, { day: 'numeric', month: 'short' });
  } catch {
    return new Date(time).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  }
}

/** La campana se balancea al llegar un aviso con el panel abierto. */
function ringBell() {
  bellMotion?.cancel();
  bellMotion = animate(
    bellButton.querySelector?.('svg'),
    [
      { rotate: '0deg' },
      { rotate: '16deg' },
      { rotate: '-13deg' },
      { rotate: '8deg' },
      { rotate: '-4deg' },
      { rotate: '0deg' },
    ],
    { duration: 340 * getMotionScale(), easing: cssEasing('--spring-mark') }
  );
}

// -----------------------------------------------------------------------------
// Abrir y cerrar la lista
// -----------------------------------------------------------------------------

function isOpen() {
  return popover.classList.contains('is-open');
}

function openList(inPage = false) {
  if (inPage !== true && drawnList?.()) return;
  claimPanelPopover(closeList);
  renderList(); // con el punto azul en los que no habías visto...
  popover.classList.add('is-open');
  popover.inert = false;
  popover.setAttribute('aria-hidden', 'false');
  bellButton.setAttribute('aria-expanded', 'true');
  notices.forEach((notice) => {
    notice.unread = false; // ...que a partir de ahora cuentan como vistos
  });
  renderCount();
  popover.focus({ preventScroll: true });
  scheduleMinuteUpdate();
}

function closeList() {
  if (!isOpen()) return;
  stopMinuteUpdate();
  releasePanelPopover(closeList);
  popover.classList.remove('is-open');
  popover.inert = true;
  popover.setAttribute('aria-hidden', 'true');
  bellButton.setAttribute('aria-expanded', 'false');
}

export function initNotices() {
  bellButton.addEventListener('click', (event) => {
    event.stopPropagation(); // que el clic no cuente como "clic fuera" de la lista
    if (isOpen()) closeList();
    else openList();
  });
  clearButton.addEventListener('click', clearAll);

  // Clic en cualquier otro sitio del panel → se cierra la lista.
  document.addEventListener('click', (event) => {
    if (isOpen() && !popover.contains(event.target)) closeList();
  });

  // Esc con la lista abierta: cierra la lista, no el panel (panel.js lo respeta).
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && isOpen()) {
        event.preventDefault();
        closeList();
        bellButton.focus({ preventScroll: true });
      }
    },
    true
  );

  // Pulsar un aviso de la isla abre el panel con la lista desplegada.
  // (capture: así nos enteramos antes de que panel.js pida abrir el panel)
  island.addEventListener(
    'click',
    () => {
      // (la respuesta de la IA abre su conversación, no la lista)
      openOnExpand = !state.isExpanded && state.shape === 'alert' && !String(state.alertKey || '').startsWith('chat:');
      // si el clic era de un botón del aviso, el panel no se abre: la marca no puede quedarse para la próxima vez
      clearTimeout(openOnExpandTimer);
      openOnExpandTimer = setTimeout(() => { openOnExpand = false; }, 1500);
    },
    { capture: true }
  );
  onPanelChange((expanded) => {
    // La lista sale un momento después, cuando el panel ya está creciendo
    // (y así el mismo clic que abrió el panel no la cierra al llegar al documento).
    if (expanded && openOnExpand) {
      setTimeout(() => {
        // («Empezar», del aviso de Premium, abre el recorrido: la lista asomaba por detrás)
        if (state.isExpanded && !$('tour')?.open) openList();
      }, OPEN_LIST_DELAY);
    } else if (!expanded) {
      closeList();
    }
    openOnExpand = false;
  });
  onTabChange(closeList);

  window.notch.notices.onAdd((notice) => addNotice(notice));
  window.notch.notices.onRemove(removeByKey);
  document.addEventListener?.('visibilitychange', syncMinuteUpdates);
  window.notch?.onFullscreenChange?.((hidden) => {
    fullscreenHidden = Boolean(hidden);
    syncMinuteUpdates();
  });
  window.notch?.onPausedChange?.((paused) => {
    appPaused = Boolean(paused);
    syncMinuteUpdates();
  });
  renderCount();
}
