// =============================================================================
//  main/windows-notifications.js — Notificaciones de Windows en la isla (Hito 2 · Imagen 7)
// -----------------------------------------------------------------------------
//  Recibe las notificaciones capturadas de forma reactiva por NotificationsModule.cs
//  en WinHelper (sin requerir MSIX) y las presenta calmadamente en una píldora
//  compacta sobre el notch (icono/color de app, remitente, cuerpo y "ahora"),
//  respetando los ajustes de Avisos y No Molestar en Casa de Clawd.
// =============================================================================

'use strict';

const { state } = require('./state');
const { sendToHelper, onHelperMessage, onHelperStatus, getHelperStatus } = require('./helper');
const { addNotice } = require('./notices');

// Premium se consulta al momento: la licencia puede activarse con Michi abierto.
// Premium: «Responder» en avisos de correo si hay una cuenta con permiso de correo.
function canReplyTo(notice) {
  try { return require('./mail-reply').canReplyTo(notice) === true; } catch { return false; }
}

// Premium (tanda D): «Borrador» en avisos de chat y del teléfono; Michi nunca envía.
function canDraftFor(notice) {
  try { return require('./plus/quick-reply').canDraft(notice) === true; } catch { return false; }
}

/** Premium: ¿viene del teléfono? { bridge, app, title, body } o null. */
function phoneNoticeFor(notice) {
  if (!isPremiumEdition()) return null;
  try { return require('./plus/quick-reply-core').fromPhone(notice); } catch { return null; }
}

function isPremiumEdition() {
  try { return require('./edition').isPremiumEdition() === true; } catch { return false; }
}

// Identificador de app de Windows (AUMID): letras, cifras y . _ - ! { } \ y espacios.
// Se abre con explorer.exe shell:AppsFolder\<AUMID>, sin consola de por medio.
const AUMID_PATTERN = /^[A-Za-z0-9{][A-Za-z0-9 ._\-!{}\\]{0,199}$/;
const MAX_SEEN_APPS = 60;
// Apps que mandaron avisos en esta sesión (solo id, nombre, icono y color; nunca los mensajes).
const seenApps = new Map();

const notifState = {
  helperStatus: 'off',
  dbAvailable: false,
  winrtAvailable: false,
  dndActive: false,
};

function resolveAppBrandColor(appId = '', appName = '') {
  const haystack = `${appId} ${appName}`.toLowerCase();
  if (haystack.includes('whatsapp') || haystack.includes('message') || haystack.includes('sms')) return '#30d158';
  if (haystack.includes('telegram')) return '#2aabee';
  if (haystack.includes('discord')) return '#5865f2';
  if (haystack.includes('slack')) return '#e01e5a';
  if (haystack.includes('teams')) return '#6264a7';
  if (haystack.includes('outlook') || haystack.includes('mail') || haystack.includes('correo')) return '#0a84ff';
  if (haystack.includes('calendar') || haystack.includes('calendario')) return '#ff9f0a';
  if (haystack.includes('spotify') || haystack.includes('music')) return '#1db954';
  if (haystack.includes('chrome')) return '#4285f4';
  if (haystack.includes('msedge') || haystack.includes('edge')) return '#0ea5e9';
  if (haystack.includes('firefox')) return '#ff7139';
  if (haystack.includes('code') || haystack.includes('github') || haystack.includes('antigravity')) return '#38bdf8';
  return '#30d158'; // Verde calmado de referencia (Imagen 7)
}

function rememberApp(appId, appName, appIcon, appColor) {
  if (!appId) return;
  seenApps.delete(appId);
  seenApps.set(appId, { id: appId, name: appName, icon: appIcon, color: appColor, lastSeen: Date.now() });
  while (seenApps.size > MAX_SEEN_APPS) seenApps.delete(seenApps.keys().next().value);
}

function mutedApps() {
  const list = state.settings?.mutedNotificationApps;
  return Array.isArray(list) ? list : [];
}

/** Premium: el usuario eligió que esta app no pase a la isla. */
function isAppMuted(appId) {
  if (!appId || !isPremiumEdition()) return false;
  const key = appId.toLowerCase();
  return mutedApps().some((item) => item.id.toLowerCase() === key);
}

function canOpenApp(appId) {
  return process.platform === 'win32' && AUMID_PATTERN.test(appId) && !appId.includes('..');
}

/** Las apps que se pueden silenciar en la Casa: las vistas en esta sesión y las ya silenciadas. */
function getNotificationApps() {
  const premium = isPremiumEdition();
  const muted = new Set(mutedApps().map((item) => item.id.toLowerCase()));
  const apps = [...seenApps.values()].reverse().map((app) => ({
    id: app.id, name: app.name, icon: app.icon, color: app.color, muted: muted.has(app.id.toLowerCase()),
  }));
  for (const item of mutedApps()) {
    if (!seenApps.has(item.id)) apps.push({ id: item.id, name: item.name, icon: '', color: resolveAppBrandColor(item.id, item.name), muted: true });
  }
  return { premium, apps };
}

/** Premium: abre la app del aviso. Solo apps que mandaron un aviso en esta sesión. */
function openNotificationApp(appId) {
  if (!isPremiumEdition()) return { ok: false, error: 'edition' };
  if (typeof appId !== 'string' || !seenApps.has(appId)) return { ok: false, error: 'unknown' };
  if (!canOpenApp(appId)) return { ok: false, error: 'unsupported' };
  try {
    const child = require('node:child_process').spawn('explorer.exe', [`shell:AppsFolder\\${appId}`], {
      detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  } catch {
    return { ok: false, error: 'open-failed' };
  }
}

function shouldListenNotifications() {
  const settings = state.settings || {};
  return settings.windowsNotifications !== false && settings.doNotDisturb !== true;
}

function syncHelperSubscription() {
  if (getHelperStatus() !== 'ok') return;
  sendToHelper(shouldListenNotifications() ? 'notifications on' : 'notifications off');
}

function onSettingsChanged(previous = {}) {
  const curr = state.settings || {};
  if (
    previous.windowsNotifications !== curr.windowsNotifications ||
    previous.doNotDisturb !== curr.doNotDisturb
  ) {
    syncHelperSubscription();
  }
}

function handleWindowsNotification(msg) {
  if (!msg || typeof msg !== 'object') return null;

  const settings = state.settings || {};
  if (settings.windowsNotifications === false) return null;
  if (settings.doNotDisturb === true) return null;
  if (state.isPaused || state.paused) return null;
  if (msg.appMuted === true) return null;

  const rawTitle = typeof msg.title === 'string' ? msg.title.trim() : '';
  const rawBody = typeof msg.body === 'string' ? msg.body.trim() : '';
  const appName = typeof msg.appName === 'string' && msg.appName.trim() ? msg.appName.trim() : 'Windows';
  if (!rawTitle && !rawBody) return null;

  let sender = rawTitle || appName;
  let body = rawBody;
  const appId = typeof msg.appId === 'string' ? msg.appId.trim() : '';
  const appIcon = typeof msg.icon === 'string' && msg.icon.startsWith('data:image/') ? msg.icon : '';
  let appColor = resolveAppBrandColor(appId, appName);
  rememberApp(appId, appName, appIcon, appColor);
  if (isAppMuted(appId)) return null;

  // Premium (tanda D): avisos del teléfono que llegan por Enlace Móvil, Intel Unison
  // o KDE Connect. Se separa de qué app del teléfono vienen y quién escribe.
  const phone = phoneNoticeFor({ appId, appName, title: rawTitle, body: rawBody });
  let shownAppName = appName;
  if (phone) {
    sender = phone.title || sender;
    body = phone.body;
    shownAppName = phone.app || appName;
    if (phone.app) appColor = resolveAppBrandColor(phone.app, phone.app);
  }

  let fullscreenActive = Boolean(state.fullscreenHidden);
  if (!fullscreenActive) {
    try {
      fullscreenActive = Boolean(require('./window').isFullscreenActive?.());
    } catch {}
  }
  const systemDnd = Boolean(msg.dndActive) && settings.respectSystemDnd !== false;
  const showPopupAlert = !systemDnd && !fullscreenActive && !(phone && settings.phoneNotices === false);

  return addNotice({
    kind: 'windows-notification',
    tone: 'info',
    variant: 'notification',
    title: sender,
    text: body,
    appId,
    appName: shownAppName,
    appIcon,
    appColor,
    timeLabel: 'ahora',
    alert: showPopupAlert,
    conversation: sender.slice(0, 120),
    canOpen: isPremiumEdition() && canOpenApp(appId),
    canReply: canReplyTo({ appId, appName, title: sender, text: body }),
    canDraft: canDraftFor({ appId, appName: shownAppName, title: sender, text: body, fromPhone: Boolean(phone), phoneApp: phone?.app || '' }),
    ...(phone ? { fromPhone: true, phoneApp: phone.app, phoneBridge: phone.bridge } : {}),
  });
}

function handleNotificationsStatus(msg) {
  if (!msg || typeof msg !== 'object') return;
  notifState.helperStatus = String(msg.state || 'off');
  notifState.dbAvailable = Boolean(msg.dbAvailable);
  notifState.winrtAvailable = Boolean(msg.winrtAvailable);
  notifState.dndActive = Boolean(msg.dndActive);
}

function getNotificationsStatus() {
  return {
    ...notifState,
    enabled: shouldListenNotifications(),
    doNotDisturb: Boolean(state.settings?.doNotDisturb),
    respectSystemDnd: state.settings?.respectSystemDnd !== false,
  };
}

function initWindowsNotifications() {
  onHelperMessage('windows-notification', handleWindowsNotification);
  onHelperMessage('notifications-status', handleNotificationsStatus);
  onHelperStatus((status) => {
    if (status === 'ok') {
      syncHelperSubscription();
    } else {
      notifState.helperStatus = 'off';
    }
  });
}

module.exports = {
  initWindowsNotifications,
  onSettingsChanged,
  handleWindowsNotification,
  handleNotificationsStatus,
  resolveAppBrandColor,
  getNotificationsStatus,
  syncHelperSubscription,
  getNotificationApps,
  openNotificationApp,
  isAppMuted,
};
