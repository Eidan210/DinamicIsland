// =============================================================================
//  main/keyboard.js — Gestión de eventos de teclado (Fase 11)
// -----------------------------------------------------------------------------
//  Recibe los eventos de Raw Input desde WinHelper:
//    • shift (down: true/false)
//    • caps-lock (active: true/false)
//    • copy, cut, paste
//    • right-ctrl-double-tap
// =============================================================================

'use strict';

const { onHelperMessage, sendToHelper } = require('./helper');
const { sendToRenderer } = require('./bridge');
const { toggleExpanded } = require('./window');

// Ctrl+C no demuestra que se copiara algo (en una terminal sin selección es "interrumpir"). Si el
// historial del portapapeles está escuchando, el aviso de "Copiado/Cortado" espera hasta este tiempo
// a que el helper confirme que el portapapeles cambió de verdad.
const CONFIRM_MS = 500;
let pendingCopy = null; // { message, timer } del último Ctrl+C / Ctrl+X sin confirmar

function flushPending(confirmed) {
  if (!pendingCopy) return;
  clearTimeout(pendingCopy.timer);
  const { message } = pendingCopy;
  pendingCopy = null;
  sendToRenderer('keyboard:event', { ...message, confirmed });
}

/** clipboard.js avisa: el helper dice que el portapapeles cambió (confirma el Ctrl+C / Ctrl+X pendiente). */
function noteClipboardChange() {
  flushPending(true);
}

function isClipboardWatching() {
  try {
    return require('./clipboard').isClipboardWatching();
  } catch {
    return false;
  }
}

function initKeyboard() {
  onHelperMessage('keyboard', (message) => {
    if (!message || typeof message !== 'object') return;
    const { action } = message;

    // Doble Ctrl derecho (Fase 11 / Fase 14)
    if (action === 'right-ctrl-double-tap') {
      const { state } = require('./state');
      if (state.settings && state.settings.aiQuickReplyRightCtrl) {
        const aiQuick = require('./ai-quick');
        aiQuick.handleRightCtrlDoubleTap();
      } else {
        toggleExpanded();
      }
    }

    if (action === 'copy' || action === 'cut') {
      if (!isClipboardWatching()) {
        sendToRenderer('keyboard:event', { ...message, confirmed: false }); // sin señal: la isla usa la luz de siempre
        return;
      }
      // Mantener pulsado repite el evento: se queda con el primero (la misma acción no se reinicia).
      if (pendingCopy && pendingCopy.message.action === action) return;
      flushPending(false); // un Ctrl+C anterior que nadie confirmó y llega un Ctrl+X
      pendingCopy = { message, timer: setTimeout(() => flushPending(false), CONFIRM_MS) };
      return;
    }

    // Reenviar a la interfaz
    sendToRenderer('keyboard:event', message);
  });
}

function setKeyboardEnabled(enabled) {
  sendToHelper(enabled ? 'keyboard on' : 'keyboard off');
}

module.exports = { initKeyboard, setKeyboardEnabled, noteClipboardChange, CONFIRM_MS };
