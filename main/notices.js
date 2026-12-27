// =============================================================================
//  main/notices.js — Los avisos de Notch (centro de avisos)
// -----------------------------------------------------------------------------
//  Los avisos que nacen en el proceso principal (Pomodoro terminado, un error
//  en settings.json, un atajo que no se pudo registrar, el helper que falta...)
//  se guardan aquí y se mandan a la página. Ella los enseña en el centro de
//  avisos del panel y, si son importantes, también en la isla unos segundos.
//
//  Solo viven en memoria: al cerrar Notch se olvidan. Los avisos de llamadas
//  se generan aparte a partir de los controles de llamada que expone la app.
// =============================================================================

'use strict';

const { sendToRenderer } = require('./bridge');

// Botones del aviso: se cargan solo si el aviso trae alguno.
function noticeActions(actions) {
  if (!Array.isArray(actions) || !actions.length) return {};
  const clean = require('./notice-actions-core').cleanActions(actions);
  return clean.length ? { actions: clean } : {};
}

const MAX_NOTICES = 30; // guardamos solo los últimos

const notices = [];
let nextId = 1;
let noticeFilter = null;

/** Lo usa el modo gamer: devuelve 'hold' para que un aviso no baje a la isla. */
function setNoticeFilter(fn) {
  noticeFilter = typeof fn === 'function' ? fn : null;
}

/**
 * Añade un aviso y se lo manda a la página.
 * @param {object} notice
 * @param {string} notice.title   el texto principal
 * @param {string} [notice.text]  una línea de detalle
 * @param {string} [notice.kind]  de qué va: 'pomodoro', 'battery', 'error'... (elige el icono)
 * @param {'info'|'success'|'warning'|'danger'} [notice.tone]  el color
 * @param {boolean} [notice.alert]  además, enseñarlo en la isla unos segundos
 * @param {object[]} [notice.actions]  hasta 2 botones de notice-actions.js
 * @param {object} [notice.detail]  los datos sueltos (hora, ml…) para la escena de la isla (michi-avisos.js)
 * @param {string} [notice.key]   si ya hay un aviso con esta clave, este lo sustituye
 *                                 (así un mismo error no se repite diez veces)
 */
function addNotice({
  title,
  text = '',
  kind = 'info',
  tone = 'info',
  alert = false,
  key = '',
  mode = '',
  variant = '',
  appId = '',
  appName = '',
  appIcon = '',
  appColor = '',
  timeLabel = '',
  conversation = '',
  canOpen = false,
  canReply = false,
  canDraft = false,
  fromPhone = false,
  phoneApp = '',
  phoneBridge = '',
  actions = [],
  detail = null,
}) {
  if (key) removeFromList(key);
  const notice = {
    id: nextId++,
    key,
    kind,
    tone,
    title: String(title),
    text: String(text),
    alert: alert === true,
    ...(['off', 'cancellation', 'transparency', 'adaptive'].includes(mode) ? { mode } : {}),
    ...(variant ? { variant: String(variant) } : {}),
    ...(appId ? { appId: String(appId) } : {}),
    ...(appName ? { appName: String(appName) } : {}),
    ...(appIcon ? { appIcon: String(appIcon) } : {}),
    ...(appColor ? { appColor: String(appColor) } : {}),
    ...(timeLabel ? { timeLabel: String(timeLabel) } : {}),
    ...(conversation ? { conversation: String(conversation) } : {}),
    ...(canOpen === true ? { canOpen: true } : {}),
    ...(canReply === true ? { canReply: true } : {}),
    ...(canDraft === true ? { canDraft: true } : {}),
    ...(fromPhone === true ? { fromPhone: true } : {}),
    ...(fromPhone === true && phoneApp ? { phoneApp: String(phoneApp).slice(0, 40) } : {}),
    ...(fromPhone === true && phoneBridge ? { phoneBridge: String(phoneBridge).slice(0, 40) } : {}),
    ...noticeActions(actions),
    ...(detail && typeof detail === 'object' ? { detail } : {}),
    time: Date.now(),
  };
  // Modo gamer (Premium): mientras juegas, el aviso se guarda sin bajar a la isla.
  if (notice.alert && noticeFilter) {
    try { if (noticeFilter(notice) === 'hold') notice.alert = false; } catch { /* un filtro roto no debe perder avisos */ }
  }
  notices.push(notice);
  if (notices.length > MAX_NOTICES) notices.shift();

  console.log(`[aviso] ${notice.title}${notice.text ? ` — ${notice.text}` : ''}`);
  sendToRenderer('notice:add', notice);
  return notice;
}

/** Quita el aviso con esta clave (p. ej. cuando el error ya se arregló). */
function clearNotice(key) {
  if (removeFromList(key)) sendToRenderer('notice:remove', key);
}

function removeFromList(key) {
  const index = notices.findIndex((notice) => notice.key === key);
  if (index === -1) return false;
  notices.splice(index, 1);
  return true;
}

/** "Quitar" un aviso concreto desde la lista del panel. */
function dismissNotice(id) {
  const index = notices.findIndex((notice) => notice.id === id);
  if (index === -1) return false;
  notices.splice(index, 1);
  return true;
}

/** Todos los avisos guardados (la página los pide al arrancar). */
function getNotices() {
  return notices.slice();
}

/** "Borrar todo" en el centro de avisos. */
function clearAllNotices() {
  notices.length = 0;
}

module.exports = { addNotice, clearNotice, dismissNotice, getNotices, clearAllNotices, setNoticeFilter };
