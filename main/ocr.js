// =============================================================================
//  main/ocr.js — Smart OCR local sin conexión (Hito 2 · Imagen 4)
// -----------------------------------------------------------------------------
//  Coordina el selector interactivo multi-monitor de WinHelper (OcrModule.cs),
//  copia automáticamente el texto extraído al portapapeles y abre la tarjeta
//  Smart OCR dentro de Ask Notch con acceso directo a IA y al Traductor.
// =============================================================================

'use strict';

const { clipboard, shell } = require('electron');
const { state } = require('./state');
const { sendToRenderer } = require('./bridge');
const { sendToHelper, onHelperMessage, onHelperStatus, getHelperStatus } = require('./helper');
const { addNotice, clearNotice } = require('./notices');
// Lector preciso (PaddleOCR en un proceso aparte) y su pantalla de selección; sin modelos, el de Windows
const ocrSelect = require('./ocr-select');
const preciseClient = require('./ocr-paddle/client');

// Si el ayudante no abre el selector en este tiempo (se colgó o perdió la orden), Michi deja de
// esperarlo: antes se quedaba «capturando» y el siguiente atajo cancelaba en vez de abrir.
const OPEN_TIMEOUT_MS = 6000;
let openTimer = null;
function clearOpenTimer() { if (openTimer) clearTimeout(openTimer); openTimer = null; }

const ocrState = {
  capturing: false,
  hiddenForCapture: false,
  availableLanguages: [],
  lastText: '',
  lastError: null,
  lastResult: null,
};

function restoreWindowAfterCapture() {
  if (!ocrState.hiddenForCapture) return;
  ocrState.hiddenForCapture = false;
  try {
    const { win } = state;
    if (win && !win.isDestroyed() && !state.isPaused && !state.fullscreenHidden) {
      win.showInactive?.();
    }
  } catch {}
}

function getOcrStatus() {
  return {
    capturing: ocrState.capturing,
    helperReady: getHelperStatus() === 'ok',
    shortcut: state.settings?.ocrShortcut || 'Control+Alt+O',
    language: state.settings?.ocrLanguage || 'auto',
    availableLanguages: ocrState.availableLanguages.slice(),
    lastText: ocrState.lastText,
    lastError: ocrState.lastError,
  };
}

function updateLanguagesList(list) {
  if (!Array.isArray(list)) return;
  ocrState.availableLanguages = list
    .map((item) => ({
      tag: String(item?.tag || '').trim(),
      name: String(item?.name || item?.tag || '').trim(),
    }))
    .filter((item) => Boolean(item.tag));
  if (ocrState.availableLanguages.length > 0) {
    clearNotice('ocr-language-pack');
  }
}

function startOcrCapture(options = {}) {
  if (ocrState.capturing) {
    cancelOcrCapture();
    return { ok: true, toggledOff: true };
  }

  const precise = preciseReader();
  const helperStatus = getHelperStatus();
  if (helperStatus !== 'ok' && !precise) {
    const message =
      'El helper de Windows no está disponible para capturar texto. Compílalo con: npm run build:helper';
    const payload = {
      ok: false,
      error: 'helper_not_ready',
      message,
      availableLanguages: ocrState.availableLanguages.slice(),
    };
    ocrState.lastError = { error: 'helper_not_ready', message };
    ocrState.lastResult = payload;
    try {
      require('./ai-quick').openAiQuick({ mode: 'ocr', ocr: payload });
    } catch {}
    return { ok: false, error: 'helper_not_ready' };
  }

  // Cerrar superficies abiertas de Notch antes de congelar la pantalla en WinHelper
  try {
    if (state.isExpanded) {
      const { setExpanded } = require('./window');
      setExpanded(false, { restoreFocus: false });
    }
    if (state.aiQuickOpen) {
      const aiQuick = require('./ai-quick');
      aiQuick.closeAiQuick({ restoreFocus: false });
    }
    const voice = require('./voice');
    voice.cancelVoice?.();
    const { win } = state;
    if (win && !win.isDestroyed() && typeof win.isVisible === 'function' && win.isVisible()) {
      ocrState.hiddenForCapture = true;
      win.hide?.();
    }
  } catch {}

  const requestedLanguage =
    (typeof options.language === 'string' && options.language.trim()) ||
    state.settings?.ocrLanguage ||
    'auto';

  ocrState.capturing = true;
  ocrState.lastError = null;

  // Lector preciso (PaddleOCR): pantalla nueva de selección. Si falla, el de Windows.
  if (precise) {
    const select = ocrSelect;
    select.initIpc();
    sendToRenderer('ocr:status', getOcrStatus());
    void select.open({
      onDone: (text, action) => handleOcrMessage({ event: 'result', text, then: action, engine: 'paddle' }),
      onCancel: () => handleOcrMessage({ event: 'cancelled' }),
      onFallback: (why) => {
        if (!ocrState.capturing) return;
        if (getHelperStatus() !== 'ok') {
          handleOcrMessage({ event: 'error', error: 'ocr_failed', message: 'No se pudo leer la pantalla. Vuelve a intentarlo en un momento.' });
          return;
        }
        try { require('./diag-log').diag('ocr', `uso el lector de Windows: ${why}`); } catch {}
        startNativeCapture(requestedLanguage);
      },
    }).then((opened) => { if (!opened && ocrState.capturing) startNativeCapture(requestedLanguage); });
    return { ok: true };
  }

  startNativeCapture(requestedLanguage);
  return { ok: true };
}

/** ¿Está el lector preciso instalado? (los modelos van con la app; si faltan, se usa el de Windows) */
function preciseReader() {
  try { return preciseClient.isAvailable(); } catch { return false; }
}

/** El selector de siempre, con el lector de Windows (WinHelper). */
function startNativeCapture(requestedLanguage) {
  clearOpenTimer();
  if (typeof setTimeout === 'function') openTimer = setTimeout(() => {
    openTimer = null;
    if (!ocrState.capturing) return;
    ocrState.capturing = false;
    restoreWindowAfterCapture();
    try { require('./diag-log').diag('ocr', 'el selector no se abrió a tiempo'); } catch {}
    sendToRenderer('ocr:status', getOcrStatus());
  }, OPEN_TIMEOUT_MS);
  openTimer?.unref?.();
  sendToHelper(`ocr capture ${JSON.stringify({ language: requestedLanguage })}`);
  sendToRenderer('ocr:status', getOcrStatus());
}

function cancelOcrCapture() {
  if (ocrSelect.isOpen()) { ocrSelect.close('cancel'); return { ok: true }; }
  if (!ocrState.capturing) return { ok: true };
  clearOpenTimer();
  ocrState.capturing = false;
  restoreWindowAfterCapture();
  sendToHelper('ocr cancel');
  sendToRenderer('ocr:status', getOcrStatus());
  return { ok: true };
}

function copyOcrText(text) {
  const value = typeof text === 'string' && text.trim() ? text : ocrState.lastText;
  if (!value) return { ok: false };
  try {
    clipboard.writeText(value);
    return { ok: true, text: value };
  } catch {
    return { ok: false };
  }
}

function openOcrLanguageSettings() {
  try {
    shell?.openExternal?.('ms-settings:regionlanguage');
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

function handleOcrMessage(msg) {
  if (!msg || typeof msg !== 'object') return;

  if (Array.isArray(msg.languages)) {
    updateLanguagesList(msg.languages);
  } else if (Array.isArray(msg.availableLanguages)) {
    updateLanguagesList(msg.availableLanguages);
  }

  const event = String(msg.event || '');
  if (event === 'languages') {
    sendToRenderer('ocr:status', getOcrStatus());
    return;
  }

  if (event !== 'languages') clearOpenTimer();

  if (event === 'overlay-open') {
    ocrState.capturing = true;
    restoreWindowAfterCapture();
    sendToRenderer('ocr:status', getOcrStatus());
    return;
  }

  if (event === 'cancelled') {
    ocrState.capturing = false;
    restoreWindowAfterCapture();
    sendToRenderer('ocr:status', getOcrStatus());
    return;
  }

  // aún estaba leyendo la captura anterior: se dice en vez de no hacer nada
  if (event === 'busy') {
    ocrState.capturing = false;
    restoreWindowAfterCapture();
    addNotice({ key: 'ocr-busy', kind: 'info', tone: 'info', title: 'Copiar texto', text: 'Aún estoy leyendo la zona anterior. Prueba otra vez en un momento.', alert: true });
    sendToRenderer('ocr:status', getOcrStatus());
    return;
  }

  if (event === 'result') {
    ocrState.capturing = false;
    restoreWindowAfterCapture();
    const rawText = typeof msg.text === 'string' ? msg.text.trim() : '';
    ocrState.lastText = rawText;
    ocrState.lastError = null;

    let copied = false;
    if (rawText) {
      try {
        clipboard.writeText(rawText);
        copied = true;
      } catch {}
    }

    const payload = {
      ok: true,
      empty: !rawText,
      text: rawText,
      copied,
      language: msg.language || '',
      languageName: msg.languageName || '',
      fallbackLanguageUsed: Boolean(msg.fallbackLanguageUsed),
      // Traducir o Preguntar desde la pantalla de selección: la isla sigue con eso
      then: msg.then === 'translate' || msg.then === 'ask' ? msg.then : '',
      engine: msg.engine === 'paddle' ? 'paddle' : 'windows',
      hasVisualContent: msg.hasVisualContent !== false,
      availableLanguages: ocrState.availableLanguages.slice(),
      message: !rawText ? 'No se detectó texto reconocible en el área seleccionada.' : '',
    };
    ocrState.lastResult = payload;
    sendToRenderer('ocr:result', payload);
    sendToRenderer('ocr:status', getOcrStatus());

    try {
      require('./ai-quick').openAiQuick({ mode: 'ocr', ocr: payload });
    } catch {}
    return;
  }

  if (event === 'error') {
    ocrState.capturing = false;
    restoreWindowAfterCapture();
    const errCode = String(msg.error || 'ocr_failed');
    const isLangMissing = errCode === 'ocr_no_language_pack' || errCode === 'ocr_language_missing';
    const defaultMsg = isLangMissing
      ? 'Falta el paquete de idioma OCR en Windows. Instálalo en Configuración → Hora e idioma → Idioma y región.'
      : 'No se pudo completar el reconocimiento de texto.';
    const message = typeof msg.message === 'string' && msg.message.trim() ? msg.message.trim() : defaultMsg;

    ocrState.lastError = { error: errCode, message };

    if (isLangMissing) {
      addNotice({
        key: 'ocr-language-pack',
        kind: 'error',
        tone: 'warning',
        title: 'Falta paquete de idioma OCR en Windows',
        text: message,
        alert: false,
      });
    }

    const payload = {
      ok: false,
      error: errCode,
      requestedLanguage: msg.requestedLanguage || state.settings?.ocrLanguage || 'auto',
      message,
      availableLanguages: ocrState.availableLanguages.slice(),
    };
    ocrState.lastResult = payload;
    sendToRenderer('ocr:result', payload);
    sendToRenderer('ocr:status', getOcrStatus());

    try {
      require('./ai-quick').openAiQuick({ mode: 'ocr', ocr: payload });
    } catch {}
  }
}

function initOcr() {
  onHelperMessage('ocr', handleOcrMessage);
  onHelperStatus((status) => {
    if (status === 'ok') {
      sendToHelper('ocr languages');
    } else if (ocrState.capturing) {
      ocrState.capturing = false;
    }
    sendToRenderer('ocr:status', getOcrStatus());
  });
}

module.exports = {
  initOcr,
  startOcrCapture,
  cancelOcrCapture,
  getOcrStatus,
  copyOcrText,
  openOcrLanguageSettings,
  handleOcrMessage,
};
