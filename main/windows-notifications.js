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

  const sender = rawTitle || appName;
  const body = rawBody;
  const appId = typeof msg.appId === 'string' ? msg.appId.trim() : '';
  const appIcon = typeof msg.icon === 'string' && msg.icon.startsWith('data:image/') ? msg.icon : '';
  const appColor = resolveAppBrandColor(appId, appName);

  let fullscreenActive = Boolean(state.fullscreenHidden);
  if (!fullscreenActive) {
    try {
      fullscreenActive = Boolean(require('./window').isFullscreenActive?.());
    } catch {}
  }
  const systemDnd = Boolean(msg.dndActive) && settings.respectSystemDnd !== false;
  const showPopupAlert = !systemDnd && !fullscreenActive;

  return addNotice({
    kind: 'windows-notification',
    tone: 'info',
    variant: 'notification',
    title: sender,
    text: body,
    appId,
    appName,
    appIcon,
    appColor,
    timeLabel: 'ahora',
    alert: showPopupAlert,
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
};
