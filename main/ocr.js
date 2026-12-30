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
// la píldora del escaneo (renderer/ocr-select.js, PILL): la isla sale de ella al abrir la tarjeta
const SCAN_PILL = { w: 372, h: 46, r: 23 };
let openTimer = null;
function clearOpenTimer() { if (openTimer) clearTimeout(openTimer); openTimer = null; }

const ocrState = {
  capturing: false,
  hiddenForCapture: false,
  availableLanguages: [],
  lastText: '',
  lastError: null,
  lastResult: null,
  lastActions: [],
};

/** La captura que viajó a la isla, revisada: solo una imagen JPEG/PNG en data: y renglones con cajas de 0 a 1. */
function cleanCapture(cap) {
  if (!cap || typeof cap !== 'object' || typeof cap.src !== 'string') return null;
  if (!/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(cap.src) || cap.src.length > 2_500_000) return null;
  const n = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
  const lines = Array.isArray(cap.lines) ? cap.lines.slice(0, 40).map((l) => ({ t: String(l?.t || '').slice(0, 400), x: n(l?.x), y: n(l?.y), w: n(l?.w), h: n(l?.h) })) : [];
  return { src: cap.src, width: Math.max(1, Math.round(Number(cap.width) || 1)), height: Math.max(1, Math.round(Number(cap.height) || 1)), lines, zone: cap.zone === true };
}

/** Fechas, teléfonos, correos y enlaces del texto: los botones de la tarjeta. */
function actionsFor(text) {
  try {
    return require('./ocr-acciones').detect(text, { now: Date.now(), hour12: state.settings?.hour12 === true });
  } catch (err) {
    try { require('./diag-log').diag('ocr', `no se pudieron leer las acciones: ${err && err.message}`); } catch {}
    return [];
  }
}

function restoreWindowAfterCapture({ card = false } = {}) {
  showFadedIsland({ card });
  if (!ocrState.hiddenForCapture) return;
  ocrState.hiddenForCapture = false;
  try {
    const { win } = state;
    if (win && !win.isDestroyed() && !state.isPaused && !state.fullscreenHidden) {
      win.showInactive?.();
    }
  } catch {}
}

// La pantalla del escaneo se quita cuando la isla ya pintó su tarjeta (o a los 2,5 s, por si no avisa).
const CARD_WAIT_MS = 2500;
let cardWaiters = [];
function waitCardShown(ms = CARD_WAIT_MS) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); cardWaiters = cardWaiters.filter((f) => f !== done); resolve(); };
    const timer = setTimeout(done, ms);
    timer.unref?.();
    cardWaiters.push(done);
  });
}
function cardShown() {
  for (const done of cardWaiters.slice()) done();
}

// Con el lector preciso la isla se vuelve invisible, su ventana se oculta solo mientras se captura la
// pantalla (así nunca sale en la imagen) y vuelve enseguida, todavía invisible y sin recibir el ratón.
// Al copiar, la isla ya está viva y abre su tarjeta al momento, sin pasar por su forma de reposo.
let islandFaded = Promise.resolve();
let fadedForScan = false;
let fadeWaiters = [];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function fadeIslandForScan() {
  const { win } = state;
  if (!win || win.isDestroyed() || (typeof win.isVisible === 'function' && !win.isVisible())) { islandFaded = Promise.resolve(); return; }
  fadedForScan = true;
  try { win.setIgnoreMouseEvents(true); } catch {}
  islandFaded = new Promise((resolve) => {
    const done = () => { clearTimeout(timer); fadeWaiters = fadeWaiters.filter((f) => f !== done); resolve(); };
    const timer = setTimeout(done, 300); // por si la página no contesta: la captura no espera más
    timer.unref?.();
    fadeWaiters.push(done);
  });
  sendToRenderer('ocr:island-fade', true);
}
/** La página de la isla ya pintó la isla invisible. */
function islandFadedOut() {
  for (const done of fadeWaiters.slice()) done();
}
/** Justo antes de capturar: la isla ya invisible, se oculta su ventana (así nunca sale en la captura). */
async function hideFadedIslandForCapture() {
  await islandFaded;
  if (!fadedForScan) return;
  await pause(40);
  const { win } = state;
  if (win && !win.isDestroyed() && typeof win.isVisible === 'function' && win.isVisible()) {
    ocrState.hiddenForCapture = true;
    win.hide?.();
  }
}
/** Ya capturada la pantalla, la ventana vuelve (la isla sigue invisible) antes de que salga la pantalla del
 * escaneo: lo viejo que Windows pueda enseñar de ella sale ahí, donde ya estaba la isla, y al copiar la isla
 * está viva y abre su tarjeta al momento. */
function showIslandStillFaded() {
  if (!fadedForScan || !ocrState.hiddenForCapture) return;
  ocrState.hiddenForCapture = false;
  const { win } = state;
  try { if (win && !win.isDestroyed() && !state.isPaused && !state.fullscreenHidden) win.showInactive?.(); } catch {}
}
function showFadedIsland({ card = false } = {}) {
  if (!fadedForScan) return;
  fadedForScan = false;
  // con la tarjeta pedida, la isla sigue invisible hasta que ya tiene la forma de la tarjeta
  sendToRenderer('ocr:island-fade', card ? 'card' : false);
  const { win } = state;
  try { if (win && !win.isDestroyed() && !state.aiQuickOpen && !state.isExpanded) win.setIgnoreMouseEvents(true, { forward: true }); } catch {}
}
/** El lector de Windows captura con su ayudante: la ventana sigue oculta y la isla vuelve a verse al terminar. */
function hideIslandForNativeCapture() {
  const { win } = state;
  if (win && !win.isDestroyed() && typeof win.isVisible === 'function' && win.isVisible()) {
    ocrState.hiddenForCapture = true;
    win.hide?.();
  }
  showFadedIsland();
}

// La pantalla de «Copiar texto» tapa el monitor entero y Windows la toma por un juego en pantalla
// completa: Michi escondía la isla y, como al quitarla no cambiaba la ventana activa, no volvía (había
// que llamarla con Ctrl + Alt + T). Mientras está abierta (y un momento después) eso no cuenta, y al
// quitarla el ayudante vuelve a mirar.
const OWN_SCREEN_GRACE_MS = 1500;
let ownScreen = false;
let ownScreenUntil = 0;
let fullscreenAtStart = false;
function startOwnScreen() {
  ownScreen = true;
  fullscreenAtStart = Boolean(state.fullscreenHidden);
  sendToHelper('fullscreen pause');
}
function endOwnScreen() {
  if (!ownScreen) return;
  ownScreen = false;
  ownScreenUntil = Date.now() + OWN_SCREEN_GRACE_MS;
  // si aun así se marcó «pantalla completa» por la pantalla de Michi, se quita (antes ya no lo estaba)
  if (!fullscreenAtStart && state.fullscreenHidden) {
    try { require('./window').setFullscreenHidden(false); } catch {}
  }
  sendToHelper('fullscreen resume');
}
/** ¿Lo que el ayudante ve en pantalla completa es la pantalla de «Copiar texto»? Entonces no es un juego. */
function ownScreenUp() {
  if (ownScreen && !ocrSelect.isOpen() && !ocrState.capturing) endOwnScreen(); // por si algo la cerró sin avisar
  return ownScreen || Date.now() < ownScreenUntil;
}

/** La isla en la pantalla (en puntos): su centro, su borde de arriba y el zoom de la ventana. */
function islandSpot() {
  try {
    const { win } = state;
    if (!win || win.isDestroyed() || (typeof win.isVisible === 'function' && !win.isVisible()) || state.isPaused) return null;
    const b = win.getBounds();
    const k = win.webContents?.getZoomFactor?.() || ((state.settings?.scale || 100) / 100);
    return { cx: b.x + b.width / 2, top: b.y + 12 * k, k };
  } catch {
    return null;
  }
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
  // el lector se abre ya, mientras la isla se aparta y se captura la pantalla (no después)
  if (precise) { try { require('./ocr-paddle/client').warm?.(); } catch {} }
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

  // dónde está la isla antes de ocultarla: la pantalla de «Copiar texto» pinta ahí su píldora
  const island = islandSpot();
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
    if (precise) fadeIslandForScan();
    else if (win && !win.isDestroyed() && typeof win.isVisible === 'function' && win.isVisible()) {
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
    startOwnScreen();
    select.initIpc();
    sendToRenderer('ocr:status', getOcrStatus());
    void select.open({
      island,
      beforeCapture: hideFadedIslandForCapture,
      onClosed: endOwnScreen,
      afterCapture: showIslandStillFaded,
      animations: state.settings?.animations,
      onDone: (text, action, capture) => {
        // con la isla oculta a propósito (o en pantalla completa) no hay tarjeta que esperar
        const { win } = state;
        const showing = win && !win.isDestroyed() && !state.isPaused && !(state.fullscreenHidden && fullscreenAtStart);
        const shown = showing ? waitCardShown() : null;
        handleOcrMessage({ event: 'result', text, then: action, engine: 'paddle', from: island ? SCAN_PILL : null, capture });
        return shown;
      },
      onCancel: () => handleOcrMessage({ event: 'cancelled' }),
      onFallback: (why) => {
        if (!ocrState.capturing) return;
        if (getHelperStatus() !== 'ok') {
          handleOcrMessage({ event: 'error', error: 'ocr_failed', message: 'No se pudo leer la pantalla. Vuelve a intentarlo en un momento.' });
          return;
        }
        try { require('./diag-log').diag('ocr', `uso el lector de Windows: ${why}`); } catch {}
        hideIslandForNativeCapture();
        startNativeCapture(requestedLanguage);
      },
    }).then((opened) => {
      if (opened) return;
      endOwnScreen();
      if (ocrState.capturing) { hideIslandForNativeCapture(); startNativeCapture(requestedLanguage); }
    });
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

/** Abre el enlace número `index` de la última lectura (la dirección la saca main del texto, no la página). */
function openOcrLink(index) {
  const links = ocrState.lastActions.filter((a) => a.kind === 'link');
  const link = links[Number(index)];
  if (!link) return { ok: false };
  let url;
  try { url = new URL(link.url); } catch { return { ok: false }; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false };
  try {
    shell?.openExternal?.(url.href);
    return { ok: true, host: url.hostname };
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

    const actions = rawText ? actionsFor(rawText) : [];
    ocrState.lastActions = actions;
    const capture = cleanCapture(msg.capture);
    const payload = {
      ok: true,
      empty: !rawText,
      text: rawText,
      copied,
      language: msg.language || '',
      languageName: msg.languageName || '',
      fallbackLanguageUsed: Boolean(msg.fallbackLanguageUsed),
      // Traducir o Preguntar desde la pantalla de selección: la isla sigue con eso
      then: ['translate', 'ask', 'explain'].includes(msg.then) ? msg.then : '',
      // la captura de verdad (lo elegido, recortado) y lo que Michi reconoce en el texto
      capture,
      actions,
      engine: msg.engine === 'paddle' ? 'paddle' : 'windows',
      // la isla se abre desde la píldora del escaneo (la que pintó la pantalla de «Copiar texto»)
      from: msg.from && Number.isFinite(msg.from.w) ? { w: msg.from.w, h: msg.from.h, r: msg.from.r } : null,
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
    // la isla vuelve ya con la tarjeta pedida: sale desde la píldora del escaneo, sin pasar por su reposo
    restoreWindowAfterCapture({ card: true });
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
  cardShown,
  ownScreenUp,
  islandFadedOut,
  initOcr,
  startOcrCapture,
  cancelOcrCapture,
  getOcrStatus,
  copyOcrText,
  openOcrLink,
  openOcrLanguageSettings,
  handleOcrMessage,
};
