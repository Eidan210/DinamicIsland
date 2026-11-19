// =============================================================================
//  renderer/modules/ai-quick.js — Interfaz de IA rápida estilo Sentient OS (Fase 14)
// -----------------------------------------------------------------------------
//  Controla la caja de comandos ai-input (560x120), el chip de app previa,
//  el envío al chat de IA, el botón de copia y el pegado nativo en la app anterior.
// =============================================================================

import { $, shortModel, animate, cssEasing, getMotionScale } from './utils.js';
import { state } from './state.js';
import { updateShape, onShapeChange } from './island.js';
import { testLight, stopLightByName, syncQuickAiLight } from './light.js';
import { runOnBeat, stopOnBeat } from './beat.js';
import { showComputerOutcome, clearComputerOutcome } from './computer.js';
import { evaluateQuickExpression } from './quick-eval.js';
import { TRANSLATE_LANGUAGES, languageLabelByCode } from './translate-langs.js';
import { createUndoHistory } from './undo-history.js';

const TRANSLATE_MAX_CHARS = 800;
const TRANSLATE_FROM_STORAGE_KEY = 'notch.translate.from';
const TRANSLATE_TO_STORAGE_KEY = 'notch.translate.to';

let quickViewEl;
let appChipEl;
let chipLabelEl;
let chipRemoveEl;
let attachBtnEl;
let screenPreviewWrapEl;
let screenPreviewImgEl;
let screenPreviewRemoveEl;
let inputEl;
let statusEl;
let statusTextEl;
let cancelBtnEl;
let responseWrapEl;
let responseEl;
let actionsEl;
let copyBtnEl;
let pasteBtnEl;
let closeBtnEl;
let modelBadgeEl;

// Elementos Hito 1: Quick Math/Divisas, Traductor y Undo/Redo
let askPaneEl;
let translateToggleEl;
let translateTitleEl;
let calcCardEl;
let calcValueEl;
let calcSourceEl;
let calcCopyEl;
let calcTipEl;
let translatePaneEl;
let translateFromEl;
let translateToEl;
let translateDetectedEl;
let translateSwapEl;
let translateSourceEl;
let translateCountEl;
let translateTargetEl;
let translateCopyEl;
let translateCopyTipEl;
let translateMetaEl;

// Elementos Hito 2: Smart OCR (Imagen 4)
let ocrTriggerBtnEl;
let ocrPaneEl;
let ocrAskInputEl;
let ocrTranslateBtnEl;
let ocrAskBtnEl;
let ocrTextEl;
let ocrWarningEl;
let ocrWarningTextEl;
let ocrLangSettingsBtnEl;
let ocrStatusEl;
let ocrCopyBtnEl;
let ocrCopyTipEl;
let ocrCloseBtnEl;

let attachedScreenData = null;
let currentActiveApp = null;
let includeApp = true;
let isWorking = false;
const quickAnimations = new Set();
let fullscreenHidden = false;
let appPaused = false;
let focusTimer = null;
let queryGeneration = 0;
let submitBtnEl;
let quickProvider = null;
let queryGroup = null;
const quickReplies = new Map();
let queryComputer = false;
let queryPrompt = '';
let detachedRun = null;
let pendingRestoreResult = null;

let currentMode = 'ask'; // 'ask' | 'translate' | 'ocr'
let askUndo = null;
let translateUndo = null;
let ocrAskUndo = null;
let currentOcrData = null;
let currentOcrText = '';
let ocrCopyTimer = null;
let lastCopyAnnouncement = '';
let cachedRatesSnapshot = null;
let ratesFetchedAt = 0;
let ratesPromise = null;
let currentCalcResult = null;
let calcCopyTimer = null;
let translateCopyTimer = null;
let translateDebounceTimer = null;
let translateGeneration = 0;
let lastDetectedCode = null;
let lastComposeWidth = 0;
let resyncHeightTimer = null;
const translateCache = new Map();

function readStorage(key, fallback) {
  try {
    return typeof localStorage !== 'undefined' ? (localStorage.getItem(key) || fallback) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch { /* ignorar en entorno sin almacenamiento */ }
}

function ensureCurrencyRates() {
  const freshEnough = cachedRatesSnapshot && Date.now() - ratesFetchedAt < 10 * 60 * 1000;
  if (freshEnough) return Promise.resolve(cachedRatesSnapshot);
  if (ratesPromise) return ratesPromise;
  const getter = window.notch?.aiQuick?.getCurrencyRates;
  if (typeof getter !== 'function') return Promise.resolve(cachedRatesSnapshot);

  ratesPromise = Promise.resolve(getter())
    .then((res) => {
      if (res && res.rates) {
        cachedRatesSnapshot = res;
        ratesFetchedAt = Date.now();
        syncQuickEval();
      }
      return cachedRatesSnapshot;
    })
    .catch(() => cachedRatesSnapshot)
    .finally(() => {
      ratesPromise = null;
    });
  return ratesPromise;
}

function showButtonCopyFeedback(buttonEl, tipEl, timerRefSetter, getTimer, ok = true) {
  if (!buttonEl) return;
  clearTimeout(getTimer());
  delete buttonEl.dataset.copied;
  delete buttonEl.dataset.failed;
  if (tipEl) tipEl.textContent = '';
  void buttonEl.offsetWidth;
  if (ok) buttonEl.dataset.copied = '';
  else buttonEl.dataset.failed = '';
  let message = ok ? '¡Copiado!' : 'Error al copiar';
  if (message === lastCopyAnnouncement) message += '\u00A0';
  lastCopyAnnouncement = message;
  const applyTip = () => { if (tipEl) tipEl.textContent = message; };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(applyTip);
  else applyTip();
  timerRefSetter(
    setTimeout(() => {
      delete buttonEl.dataset.copied;
      delete buttonEl.dataset.failed;
      if (tipEl) tipEl.textContent = '';
    }, 1500)
  );
}

function copyTextSafe(text) {
  if (!text) return false;
  try {
    navigator?.clipboard?.writeText?.(text);
    return true;
  } catch {
    return false;
  }
}

function syncAskContainerHeight() {
  const islandEl = $('island');
  if (!islandEl || !islandEl.style) return;
  if (!state.aiQuickOpen || state.shape !== 'ai-input' || currentMode !== 'ask' || islandEl.dataset.aiExpanded === 'true') {
    islandEl.style.removeProperty('--ai-quick-h');
    return;
  }
  const headEl = quickViewEl?.querySelector('.ai-input-head');
  const composeWrap = quickViewEl?.querySelector('.ai-quick-compose');
  const optsEl = quickViewEl?.querySelector('.quick-options');
  if (!quickViewEl || !headEl?.offsetHeight || !composeWrap?.offsetHeight) return;

  const baseMin = currentCalcResult ? 252 : (isWorking ? 208 : 196);
  const previewH = screenPreviewWrapEl && !screenPreviewWrapEl.hidden ? (screenPreviewWrapEl.offsetHeight || 44) + 10 : 0;
  const calcH = calcCardEl && !calcCardEl.hidden ? (calcCardEl.offsetHeight || 46) + 10 : 0;
  const optsH = optsEl ? (optsEl.offsetHeight || 28) + 10 : 38;
  const statusH = statusEl && !statusEl.hidden ? (statusEl.offsetHeight || 28) + 12 : 0;

  // Padding vertical de .ai-input-view (32px) + gap entre bloques (12px) + margen inferior respirable (14px)
  const measured = 32 + headEl.offsetHeight + 12 + previewH + composeWrap.offsetHeight + calcH + optsH + statusH + 14;
  islandEl.style.setProperty('--ai-quick-h', `${Math.max(baseMin, Math.ceil(measured))}px`);
}

function syncQuickEval() {
  if (!inputEl) return;
  const raw = inputEl.value || '';
  if (/=\s*$/.test(raw) && !cachedRatesSnapshot) {
    void ensureCurrencyRates();
  }
  const result = currentMode === 'ask' && !isWorking ? evaluateQuickExpression(raw, cachedRatesSnapshot) : null;
  currentCalcResult = result;
  const islandEl = $('island');

  if (!result) {
    if (calcCardEl) calcCardEl.hidden = true;
    if (islandEl) delete islandEl.dataset.calcActive;
    syncAskContainerHeight();
    return;
  }

  if (calcValueEl) calcValueEl.textContent = result.formatted;
  if (calcSourceEl) calcSourceEl.textContent = result.sourceText;
  if (calcCardEl) calcCardEl.hidden = false;
  if (islandEl) islandEl.dataset.calcActive = 'true';
  syncAskContainerHeight();
}

function setTranslating(active) {
  if (translatePaneEl) {
    if (active) translatePaneEl.dataset.translating = 'true';
    else delete translatePaneEl.dataset.translating;
  }
  if (translateMetaEl && active) {
    translateMetaEl.textContent = `Traduciendo con ${activeProviderLabel()}…`;
  }
}

function activeProviderLabel() {
  const provider = quickProvider || state.settings.chatProvider || 'gemini';
  if (provider === 'claude') return 'Claude';
  if (state.settings.geminiCli === 'gemini') return 'Gemini';
  return 'Gemini / Antigravity';
}

function updateTranslateMeta(providerLabel) {
  if (!translateMetaEl) return;
  const label = providerLabel || activeProviderLabel();
  translateMetaEl.textContent = `Traducido con ${label} · Ctrl+Z deshacer · Ctrl+Shift+Z rehacer`;
}

function updateTranslateCounter() {
  if (!translateSourceEl || !translateCountEl) return;
  const len = (translateSourceEl.value || '').length;
  translateCountEl.textContent = `${len}/${TRANSLATE_MAX_CHARS}`;
  if (len >= 720) translateCountEl.dataset.nearLimit = 'true';
  else delete translateCountEl.dataset.nearLimit;
}

function clearTranslateResult(placeholderText = 'La traducción aparecerá aquí') {
  setTranslating(false);
  if (translateTargetEl) {
    translateTargetEl.textContent = placeholderText;
    translateTargetEl.dataset.empty = 'true';
    delete translateTargetEl.dataset.error;
  }
  if (translateCopyEl) translateCopyEl.disabled = true;
  if (translateDetectedEl) {
    translateDetectedEl.hidden = true;
    translateDetectedEl.textContent = '';
  }
  updateTranslateMeta();
}

function setMode(nextMode, { focus = true, prefillFromAsk = false, prefillText = '' } = {}) {
  const normalized = nextMode === 'translate' ? 'translate' : nextMode === 'ocr' ? 'ocr' : 'ask';
  currentMode = normalized;
  const isTranslate = normalized === 'translate';
  const isOcr = normalized === 'ocr';

  if (quickViewEl) quickViewEl.dataset.mode = normalized;
  const islandEl = $('island');
  if (islandEl) islandEl.dataset.aiMode = normalized;

  if (translateToggleEl) {
    translateToggleEl.setAttribute('aria-pressed', String(isTranslate));
    translateToggleEl.title = isTranslate ? 'Volver a Ask Notch (Tab)' : 'Cambiar a Traductor (Tab)';
  }
  if (translateTitleEl) translateTitleEl.hidden = !isTranslate;
  if (askPaneEl) askPaneEl.hidden = normalized !== 'ask';
  if (translatePaneEl) translatePaneEl.hidden = !isTranslate;
  if (ocrPaneEl) ocrPaneEl.hidden = !isOcr;

  if (isOcr) {
    clearTimeout(translateDebounceTimer);
    setTranslating(false);
    window.notch?.aiQuick?.cancelTranslate?.();
    if (statusEl) statusEl.hidden = true;
    if (responseWrapEl) responseWrapEl.hidden = true;
    if (islandEl) {
      delete islandEl.dataset.calcActive;
      delete islandEl.dataset.aiExpanded;
      islandEl.style?.removeProperty('--ai-quick-h');
    }
    if (focus && ocrAskInputEl) {
      setTimeout(() => {
        if (state.aiQuickOpen && currentMode === 'ocr') {
          ocrAskInputEl.focus({ preventScroll: true });
        }
      }, 20);
    }
    return;
  }

  if (isTranslate) {
    if (statusEl) statusEl.hidden = true;
    if (responseWrapEl) responseWrapEl.hidden = true;
    if (islandEl) {
      delete islandEl.dataset.calcActive;
      delete islandEl.dataset.aiExpanded;
      islandEl.style?.removeProperty('--ai-quick-h');
    }
    updateTranslateMeta();

    const explicitText = typeof prefillText === 'string' && prefillText.trim() ? prefillText.trim() : '';
    if (explicitText && translateSourceEl) {
      const clipped = explicitText.slice(0, TRANSLATE_MAX_CHARS);
      if (translateUndo) translateUndo.setValueProgrammatic(clipped);
      else translateSourceEl.value = clipped;
    } else if (prefillFromAsk && translateSourceEl && !(translateSourceEl.value || '').trim() && inputEl) {
      const askDraft = (inputEl.value || '').trim();
      if (askDraft && !/=\s*$/.test(askDraft)) {
        const clipped = askDraft.slice(0, TRANSLATE_MAX_CHARS);
        if (translateUndo) translateUndo.setValueProgrammatic(clipped);
        else translateSourceEl.value = clipped;
      }
    }
    updateTranslateCounter();
    handleTranslateSourceChanged();
    if (focus && translateSourceEl) {
      setTimeout(() => {
        if (state.aiQuickOpen && currentMode === 'translate') {
          translateSourceEl.focus({ preventScroll: true });
        }
      }, 20);
    }
  } else {
    clearTimeout(translateDebounceTimer);
    setTranslating(false);
    window.notch?.aiQuick?.cancelTranslate?.();
    if (responseWrapEl && responseEl?.textContent?.trim()) {
      responseWrapEl.hidden = false;
      if (islandEl) islandEl.dataset.aiExpanded = 'true';
    }
    syncQuickInput();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => { if (state.aiQuickOpen && currentMode === 'ask') syncQuickInput(); });
    }
    if (focus && inputEl) {
      setTimeout(() => {
        if (state.aiQuickOpen && currentMode === 'ask') {
          inputEl.focus({ preventScroll: true });
        }
      }, 20);
    }
  }
}

function applyOcrPayload(ocrData) {
  if (isWorking) {
    queryGeneration++;
    queryComputer = false;
    detachedRun = null;
    isWorking = false;
    window.notch.chat?.cancel?.();
    stopLightByName('aiWorking');
    setQuickPhase('idle');
  }
  currentOcrData = ocrData && typeof ocrData === 'object' ? ocrData : {};
  currentOcrText = typeof currentOcrData.text === 'string' ? currentOcrData.text.trim() : '';

  if (ocrAskUndo) ocrAskUndo.setValueProgrammatic('', { reset: true });
  else if (ocrAskInputEl) ocrAskInputEl.value = '';
  const isError = currentOcrData.ok === false;
  const isLangMissing =
    currentOcrData.error === 'ocr_no_language_pack' ||
    currentOcrData.error === 'ocr_language_missing';
  const hasText = !isError && !currentOcrData.empty && Boolean(currentOcrText);

  if (ocrPaneEl) {
    if (isError) ocrPaneEl.dataset.state = 'error';
    else if (!hasText) ocrPaneEl.dataset.state = 'empty';
    else ocrPaneEl.dataset.state = 'ready';
  }

  if (isError) {
    if (ocrTextEl) {
      ocrTextEl.hidden = true;
      ocrTextEl.textContent = '';
    }
    if (ocrWarningEl) ocrWarningEl.hidden = false;
    if (ocrWarningTextEl) {
      ocrWarningTextEl.textContent =
        currentOcrData.message ||
        'Falta el paquete de idioma OCR en Windows. Instálalo en Configuración → Hora e idioma → Idioma y región.';
    }
    if (ocrLangSettingsBtnEl) ocrLangSettingsBtnEl.hidden = !isLangMissing;
    if (ocrStatusEl) {
      ocrStatusEl.textContent = isLangMissing
        ? 'Smart OCR · Falta paquete de idioma OCR en Windows'
        : 'Smart OCR · Error de captura';
    }
  } else if (!hasText) {
    if (ocrWarningEl) ocrWarningEl.hidden = true;
    if (ocrTextEl) {
      ocrTextEl.hidden = false;
      ocrTextEl.dataset.empty = 'true';
      ocrTextEl.textContent =
        currentOcrData.message || 'No se detectó texto reconocible en el área seleccionada.';
    }
    if (ocrStatusEl) ocrStatusEl.textContent = 'Smart OCR · Sin texto detectado';
  } else {
    if (ocrWarningEl) ocrWarningEl.hidden = true;
    if (ocrTextEl) {
      ocrTextEl.hidden = false;
      delete ocrTextEl.dataset.empty;
      ocrTextEl.textContent = currentOcrText;
    }
    if (ocrStatusEl) ocrStatusEl.textContent = 'Smart OCR · Copied to clipboard';
  }

  if (ocrCopyBtnEl) ocrCopyBtnEl.disabled = !hasText;
  if (ocrTranslateBtnEl) ocrTranslateBtnEl.disabled = !hasText;
  if (ocrAskBtnEl) ocrAskBtnEl.disabled = !hasText;
  if (ocrAskInputEl) ocrAskInputEl.disabled = !hasText;

  setMode('ocr', { focus: hasText });
}

function sendOcrToTranslator() {
  if (!currentOcrText) return;
  setMode('translate', { focus: true, prefillText: currentOcrText });
}

function askAboutOcrText() {
  if (!currentOcrText || isWorking) return;
  const question = (ocrAskInputEl?.value || '').trim();
  const promptToAsk = question
    ? `${question}\n\n${currentOcrText}`
    : `Explica de forma breve y clara este texto:\n\n${currentOcrText}`;
  setMode('ask', { focus: false });
  if (askUndo) askUndo.setValueProgrammatic(promptToAsk, { caretEnd: true });
  else if (inputEl) inputEl.value = promptToAsk;
  syncQuickInput();
  void submitQuery();
}

function scheduleTranslation(delayMs = 320) {
  clearTimeout(translateDebounceTimer);
  const raw = (translateSourceEl?.value || '').slice(0, TRANSLATE_MAX_CHARS);
  const trimmed = raw.trim();
  const from = translateFromEl?.value || 'auto';
  const to = translateToEl?.value || 'en';
  const provider = quickProvider || state.settings.chatProvider || 'gemini';

  if (!trimmed) {
    translateGeneration++;
    window.notch?.aiQuick?.cancelTranslate?.();
    lastDetectedCode = null;
    clearTranslateResult('La traducción aparecerá aquí');
    return;
  }

  const cacheKey = `${provider}|${from}|${to}|${trimmed}`;
  if (translateCache.has(cacheKey)) {
    const cached = translateCache.get(cacheKey);
    setTranslating(false);
    applyTranslationResult(cached);
    return;
  }

  setTranslating(true);
  if (translateTargetEl) delete translateTargetEl.dataset.error;
  if (translateTargetEl && translateTargetEl.dataset.empty === 'true') {
    translateTargetEl.textContent = 'Traduciendo…';
  }

  const gen = ++translateGeneration;
  translateDebounceTimer = setTimeout(async () => {
    translateDebounceTimer = null;
    if (gen !== translateGeneration || !state.aiQuickOpen || currentMode !== 'translate') return;

    const translator = window.notch?.aiQuick?.translate;
    if (typeof translator !== 'function') {
      setTranslating(false);
      return;
    }

    setTranslating(true);
    if (translateTargetEl && !translateTargetEl.textContent?.trim()) {
      translateTargetEl.textContent = 'Traduciendo…';
      translateTargetEl.dataset.empty = 'true';
    }

    try {
      const res = await translator({ text: raw, from, to, provider });
      if (gen !== translateGeneration || !state.aiQuickOpen || currentMode !== 'translate') return;
      if (!res || res.cancelled) {
        setTranslating(false);
        return;
      }
      if (!res.ok) {
        setTranslating(false);
        updateTranslateMeta();
        if (translateTargetEl) {
          translateTargetEl.textContent = `⚠️ ${res.error || 'No se pudo traducir'}`;
          translateTargetEl.dataset.empty = 'false';
          translateTargetEl.dataset.error = 'true';
        }
        if (translateCopyEl) translateCopyEl.disabled = true;
        return;
      }
      setTranslating(false);
      translateCache.set(cacheKey, res);
      if (translateCache.size > 40) {
        const oldestKey = translateCache.keys().next().value;
        translateCache.delete(oldestKey);
      }
      applyTranslationResult(res);
    } catch (err) {
      if (gen !== translateGeneration) return;
      setTranslating(false);
      updateTranslateMeta();
      if (translateTargetEl) {
        translateTargetEl.textContent = `⚠️ ${err?.message || 'Error traduciendo'}`;
        translateTargetEl.dataset.empty = 'false';
        translateTargetEl.dataset.error = 'true';
      }
      if (translateCopyEl) translateCopyEl.disabled = true;
    }
  }, delayMs);
}

function applyTranslationResult(res) {
  if (!res) return;
  const from = translateFromEl?.value || 'auto';
  lastDetectedCode = res.detectedLanguage || null;

  if (translateTargetEl) {
    const outputText = res.text || '';
    translateTargetEl.textContent = outputText || 'La traducción aparecerá aquí';
    translateTargetEl.dataset.empty = String(!outputText);
    delete translateTargetEl.dataset.error;
  }
  if (translateCopyEl) translateCopyEl.disabled = !Boolean(res.text);
  if (translateDetectedEl) {
    if (from === 'auto' && res.detectedLanguage) {
      translateDetectedEl.textContent = `· ${res.detectedLabel || languageLabelByCode(res.detectedLanguage)}`;
      translateDetectedEl.hidden = false;
    } else {
      translateDetectedEl.hidden = true;
      translateDetectedEl.textContent = '';
    }
  }
  if (res.providerLabel) updateTranslateMeta(res.providerLabel);
}

function handleTranslateSourceChanged() {
  if (translateSourceEl && translateSourceEl.value.length > TRANSLATE_MAX_CHARS) {
    translateSourceEl.value = translateSourceEl.value.slice(0, TRANSLATE_MAX_CHARS);
  }
  updateTranslateCounter();
  if (currentMode === 'translate' && state.aiQuickOpen) {
    scheduleTranslation(320);
  }
}

function syncQuickInput() {
  if (!inputEl) return;
  if (submitBtnEl) submitBtnEl.disabled = isWorking || !inputEl.value.trim();
  if (quickViewEl) quickViewEl.dataset.hasInput = String(Boolean(inputEl.value.trim()));
  inputEl.style.height = 'auto';
  inputEl.style.height = `${Math.min(76, Math.max(38, inputEl.scrollHeight))}px`;
  syncQuickEval();
}

function animateQuick(element, keyframes = [{ opacity: 0, transform: 'translateY(6px) scale(0.985)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }], options = {}) {
  if (!element || !state.aiQuickOpen || state.shape !== 'ai-input' || document.hidden || fullscreenHidden || appPaused || !getMotionScale()) return;
  const effect = animate(element, keyframes, {
    duration: 280 * getMotionScale(), easing: cssEasing('--ease-out'), ...options,
  });
  if (!effect) return;
  quickAnimations.add(effect);
  effect.onfinish = effect.oncancel = () => quickAnimations.delete(effect);
}

function syncQuickMotion() {
  const visible = state.aiQuickOpen && state.shape === 'ai-input' && !document.hidden && !fullscreenHidden && !appPaused;
  if (quickViewEl) quickViewEl.dataset.motionActive = String(visible && Boolean(getMotionScale()));
  if (!visible || !getMotionScale()) for (const effect of [...quickAnimations]) effect.cancel();
  if (visible && isWorking && getMotionScale()) {
    runOnBeat('ai-quick-status', step => {
      quickViewEl.dataset.signalStep = String(step % 8);
    }, { onStop: () => { delete quickViewEl.dataset.signalStep; } });
  } else stopOnBeat('ai-quick-status');
}

function setQuickPhase(phase) {
  if (!quickViewEl) return;
  state.quickPhase = phase;
  quickViewEl.dataset.phase = phase;
  const islandEl = $('island');
  const stageEl = $('stage');
  if (islandEl) islandEl.dataset.quickPhase = phase;
  if (stageEl) stageEl.dataset.quickPhase = phase;
  quickViewEl.setAttribute('aria-busy', String(phase === 'working' || phase === 'writing'));
  if (inputEl) inputEl.readOnly = phase === 'working' || phase === 'writing';
  if ($('ai-quick-provider')) $('ai-quick-provider').disabled = phase === 'working' || phase === 'writing';
  syncQuickInput();
  syncQuickMotion();
  const provider = quickProvider || state.settings.chatProvider || 'gemini';
  if (state.aiQuickOpen) syncQuickAiLight(provider, phase);
}

export function initAiQuick() {
  quickViewEl = $('ai-input-view');
  appChipEl = $('ai-input-app-chip');
  chipLabelEl = $('ai-chip-label');
  chipRemoveEl = $('ai-chip-remove');
  attachBtnEl = $('ai-input-attach-btn');
  screenPreviewWrapEl = $('ai-screen-preview-wrap');
  screenPreviewImgEl = $('ai-screen-preview-img');
  screenPreviewRemoveEl = $('ai-screen-preview-remove');
  inputEl = $('ai-quick-input');
  submitBtnEl = $('ai-quick-submit');
  statusEl = $('ai-input-status');
  statusTextEl = $('ai-status-text');
  cancelBtnEl = $('ai-cancel-btn');
  responseWrapEl = $('ai-input-response-wrap');
  responseEl = $('ai-input-response');
  actionsEl = responseWrapEl?.querySelector('.ai-input-actions') || null;
  copyBtnEl = $('ai-btn-copy');
  pasteBtnEl = $('ai-btn-paste');
  closeBtnEl = $('ai-input-close-btn');
  modelBadgeEl = $('ai-input-model-badge');
  askPaneEl = $('ai-ask-pane');
  translateToggleEl = $('ai-translate-toggle');
  translateTitleEl = $('ai-translate-title');
  calcCardEl = $('ai-calc-card');
  calcValueEl = $('ai-calc-value');
  calcSourceEl = $('ai-calc-source');
  calcCopyEl = $('ai-calc-copy');
  calcTipEl = $('ai-calc-tip');
  translatePaneEl = $('ai-translate-pane');
  translateFromEl = $('ai-translate-from');
  translateToEl = $('ai-translate-to');
  translateDetectedEl = $('ai-translate-detected');
  translateSwapEl = $('ai-translate-swap');
  translateSourceEl = $('ai-translate-source');
  translateCountEl = $('ai-translate-count');
  translateTargetEl = $('ai-translate-target');
  translateCopyEl = $('ai-translate-copy');
  translateCopyTipEl = $('ai-translate-copy-tip');
  translateMetaEl = $('ai-translate-meta');

  ocrTriggerBtnEl = $('ai-ocr-trigger-btn');
  ocrPaneEl = $('ai-ocr-pane');
  ocrAskInputEl = $('ai-ocr-ask-input');
  ocrTranslateBtnEl = $('ai-ocr-translate-btn');
  ocrAskBtnEl = $('ai-ocr-ask-btn');
  ocrTextEl = $('ai-ocr-text');
  ocrWarningEl = $('ai-ocr-warning');
  ocrWarningTextEl = $('ai-ocr-warning-text');
  ocrLangSettingsBtnEl = $('ai-ocr-lang-settings');
  ocrStatusEl = $('ai-ocr-status');
  ocrCopyBtnEl = $('ai-ocr-copy');
  ocrCopyTipEl = $('ai-ocr-copy-tip');
  ocrCloseBtnEl = $('ai-ocr-close');

  if (!quickViewEl) return;

  // Poblar selectores de idiomas (Detectar + 28 idiomas)
  if (translateFromEl && typeof translateFromEl.appendChild === 'function' && typeof document.createElement === 'function') {
    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = 'Detectar idioma';
    translateFromEl.appendChild(autoOpt);
    for (const lang of TRANSLATE_LANGUAGES) {
      const opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = lang.label;
      translateFromEl.appendChild(opt);
    }
    translateFromEl.value = readStorage(TRANSLATE_FROM_STORAGE_KEY, 'auto');
  }
  if (translateToEl && typeof translateToEl.appendChild === 'function' && typeof document.createElement === 'function') {
    for (const lang of TRANSLATE_LANGUAGES) {
      const opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = lang.label;
      translateToEl.appendChild(opt);
    }
    translateToEl.value = readStorage(TRANSLATE_TO_STORAGE_KEY, 'en');
  }

  // Historial Deshacer / Rehacer (Ctrl+Z / Ctrl+Shift+Z) en Ask Notch, Traductor y Smart OCR
  askUndo = createUndoHistory(inputEl, { onChange: () => syncQuickInput() });
  translateUndo = createUndoHistory(translateSourceEl, { onChange: () => handleTranslateSourceChanged() });
  ocrAskUndo = createUndoHistory(ocrAskInputEl);

  window.notch.aiQuick.onEditAction?.((action) => {
    if (!state.aiQuickOpen || state.shape !== 'ai-input') return;
    if (currentMode === 'translate') {
      if (translateUndo?.applyAction(action)) {
        translateSourceEl?.focus({ preventScroll: true });
      }
    } else if (currentMode === 'ocr') {
      if (ocrAskUndo?.applyAction(action)) {
        ocrAskInputEl?.focus({ preventScroll: true });
      }
    } else if (askUndo?.applyAction(action)) {
      inputEl?.focus({ preventScroll: true });
    }
  });

  $('ai-quick-provider')?.addEventListener('change', event => {
    quickProvider = event.target.value;
    updateModelBadge();
    if (currentMode === 'translate') scheduleTranslation(50);
  });
  submitBtnEl?.addEventListener('click', submitQuery);
  inputEl?.addEventListener('input', syncQuickInput);

  translateToggleEl?.addEventListener('click', () => {
    if (isWorking) return;
    setMode(currentMode === 'ask' ? 'translate' : 'ask', { prefillFromAsk: currentMode === 'ask' });
  });

  calcCopyEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!currentCalcResult?.copyText) return;
    copyTextSafe(currentCalcResult.copyText);
    showButtonCopyFeedback(calcCopyEl, calcTipEl, (t) => { calcCopyTimer = t; }, () => calcCopyTimer);
  });

  calcValueEl?.addEventListener('click', () => {
    const sel = window.getSelection?.()?.toString?.() ?? '';
    if (sel.trim() || !currentCalcResult?.copyText) return;
    copyTextSafe(currentCalcResult.copyText);
    showButtonCopyFeedback(calcCopyEl, calcTipEl, (t) => { calcCopyTimer = t; }, () => calcCopyTimer);
  });

  translateFromEl?.addEventListener('change', () => {
    writeStorage(TRANSLATE_FROM_STORAGE_KEY, translateFromEl.value);
    if (translateDetectedEl) {
      translateDetectedEl.hidden = true;
      translateDetectedEl.textContent = '';
    }
    scheduleTranslation(40);
  });

  translateToEl?.addEventListener('change', () => {
    writeStorage(TRANSLATE_TO_STORAGE_KEY, translateToEl.value);
    scheduleTranslation(40);
  });

  translateSwapEl?.addEventListener('click', () => {
    if (!translateFromEl || !translateToEl) return;
    const prevTo = translateToEl.value || 'en';
    const currentFrom = translateFromEl.value || 'auto';
    const effectiveFrom = currentFrom === 'auto'
      ? (lastDetectedCode && lastDetectedCode !== prevTo ? lastDetectedCode : (prevTo === 'en' ? 'es' : 'en'))
      : currentFrom;
    if (effectiveFrom === prevTo) return;

    translateFromEl.value = prevTo;
    translateToEl.value = effectiveFrom;
    writeStorage(TRANSLATE_FROM_STORAGE_KEY, prevTo);
    writeStorage(TRANSLATE_TO_STORAGE_KEY, effectiveFrom);
    lastDetectedCode = null;
    if (translateDetectedEl) {
      translateDetectedEl.hidden = true;
      translateDetectedEl.textContent = '';
    }

    const hadTarget =
      translateTargetEl &&
      translateTargetEl.dataset.empty !== 'true' &&
      translateTargetEl.dataset.error !== 'true' &&
      translateTargetEl.textContent?.trim();
    if (hadTarget && translateSourceEl) {
      const swappedSource = hadTarget.slice(0, TRANSLATE_MAX_CHARS);
      translateUndo?.setValueProgrammatic(swappedSource);
      updateTranslateCounter();
      scheduleTranslation(40);
    } else {
      scheduleTranslation(40);
    }
  });

  translateSourceEl?.addEventListener('input', handleTranslateSourceChanged);

  translateCopyEl?.addEventListener('click', () => {
    if (!translateTargetEl || translateTargetEl.dataset.empty === 'true' || translateTargetEl.dataset.error === 'true') return;
    const text = translateTargetEl.textContent || '';
    if (!text.trim()) return;
    copyTextSafe(text);
    showButtonCopyFeedback(translateCopyEl, translateCopyTipEl, (t) => { translateCopyTimer = t; }, () => translateCopyTimer);
  });

  // Hito 2: Smart OCR (Imagen 4)
  ocrTriggerBtnEl?.addEventListener('click', () => {
    window.notch?.ocr?.start?.();
  });

  ocrTranslateBtnEl?.addEventListener('click', () => {
    sendOcrToTranslator();
  });

  ocrAskBtnEl?.addEventListener('click', () => {
    askAboutOcrText();
  });

  ocrAskInputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeQuick();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      e.stopPropagation();
      askAboutOcrText();
    }
  });

  ocrCopyBtnEl?.addEventListener('click', () => {
    if (!currentOcrText) return;
    copyTextSafe(currentOcrText);
    window.notch?.ocr?.copy?.(currentOcrText);
    if (ocrStatusEl) ocrStatusEl.textContent = 'Smart OCR · Copied to clipboard';
    showButtonCopyFeedback(ocrCopyBtnEl, ocrCopyTipEl, (t) => { ocrCopyTimer = t; }, () => ocrCopyTimer);
  });

  ocrCloseBtnEl?.addEventListener('click', () => {
    closeQuick();
  });

  ocrLangSettingsBtnEl?.addEventListener('click', () => {
    window.notch?.ocr?.openLanguageSettings?.();
  });

  window.notch.ocr?.onResult?.((payload) => {
    if (state.aiQuickOpen && payload) {
      applyOcrPayload(payload);
    }
  });

  quickViewEl.addEventListener('keydown', (e) => {
    if (!state.aiQuickOpen || state.shape !== 'ai-input') return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeQuick();
      return;
    }
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && e.keyCode !== 229 && !isWorking) {
      e.preventDefault();
      e.stopPropagation();
      if (currentMode === 'ocr') {
        if (currentOcrText) sendOcrToTranslator();
        else setMode('ask');
        return;
      }
      setMode(currentMode === 'ask' ? 'translate' : 'ask', { prefillFromAsk: currentMode === 'ask' });
    }
  });
  quickViewEl.querySelectorAll('[data-quick-prompt]').forEach(button => button.addEventListener('click', () => {
    if (isWorking) return;
    const nextPrompt = button.dataset.quickPrompt;
    if (askUndo) askUndo.setValueProgrammatic(nextPrompt, { caretEnd: true });
    else inputEl.value = nextPrompt;
    syncQuickInput();
    inputEl.focus({ preventScroll: true });
    inputEl.setSelectionRange(inputEl.value.length, inputEl.value.length);
  }));

  // Escuchar apertura desde el proceso principal
  window.notch.aiQuick.onShow((data) => {
    state.aiQuickOpen = true;
    quickProvider = state.settings.chatProvider || 'gemini';
    if ($('ai-quick-provider')) $('ai-quick-provider').value = quickProvider;
    currentActiveApp = data?.activeApp || null;
    includeApp = Boolean(currentActiveApp && currentActiveApp.appName);

    if (includeApp && appChipEl) {
      appChipEl.hidden = false;
      if (chipLabelEl) chipLabelEl.textContent = `Viendo ${currentActiveApp.appName}`;
    } else if (appChipEl) {
      appChipEl.hidden = true;
    }

    updateShape();
    clearComputerOutcome();
    // Limpiar estado de consulta anterior
    resetQueryUI();
    void ensureCurrencyRates();

    const restored = pendingRestoreResult && !data?.prompt && !data?.ocr && data?.mode !== 'ocr' && (Date.now() - pendingRestoreResult.at) < 5000
      ? pendingRestoreResult
      : null;
    pendingRestoreResult = null;

    if (data?.mode === 'ocr' || data?.ocr) {
      updateModelBadge();
      applyOcrPayload(data.ocr || {});
    } else if (restored) {
      quickProvider = restored.provider || quickProvider;
      if ($('ai-quick-provider')) $('ai-quick-provider').value = quickProvider;
      if (askUndo) askUndo.setValueProgrammatic(restored.prompt || '', { reset: true });
      else if (inputEl) inputEl.value = restored.prompt || '';
      if (responseEl) responseEl.textContent = restored.error ? `⚠️ ${restored.error}` : (restored.text || '');
      if (responseWrapEl) responseWrapEl.hidden = !Boolean(responseEl?.textContent?.trim());
      const island = $('island');
      if (island && responseWrapEl && !responseWrapEl.hidden) island.dataset.aiExpanded = 'true';
      updateModelBadge();
      syncQuickInput();
      setQuickPhase(restored.error ? 'error' : 'done');
      syncActionButtons(!restored.error);
    } else {
      const nextVal = data?.prompt || '';
      if (askUndo) askUndo.setValueProgrammatic(nextVal, { reset: true, selectAll: !data?.prompt });
      else if (inputEl) inputEl.value = nextVal;

      updateModelBadge();
      syncQuickInput();
    }
    const islandEl = $('island');
    if (islandEl && islandEl.scrollTop) islandEl.scrollTop = 0;
    animateQuick(quickViewEl, [{ opacity: 0, transform: 'translateY(-4px) scale(0.985)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }], { duration: 240 * getMotionScale() });
    animateQuick(quickViewEl.querySelector('.ai-input-body'));
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => { if (state.aiQuickOpen && currentMode === 'ask') syncQuickInput(); });
    }
    clearTimeout(resyncHeightTimer);
    resyncHeightTimer = setTimeout(() => {
      resyncHeightTimer = null;
      if (state.aiQuickOpen && currentMode === 'ask') syncQuickInput();
    }, 280);
    clearTimeout(focusTimer);
    focusTimer = setTimeout(() => {
      focusTimer = null;
      if (!state.aiQuickOpen || state.shape !== 'ai-input') return;
      if (currentMode === 'ocr') {
        if (ocrAskInputEl && !ocrAskInputEl.disabled) {
          ocrAskInputEl.focus({ preventScroll: true });
        }
        return;
      }
      if (inputEl) {
        inputEl.focus({ preventScroll: true });
        if (islandEl && islandEl.scrollTop) islandEl.scrollTop = 0;
        if (data?.prompt) inputEl.setSelectionRange(inputEl.value.length, inputEl.value.length);
        else inputEl.select();
      }
    }, 60);
  });

  // Escuchar cierre desde el proceso principal
  window.notch.aiQuick.onHide(() => {
    if (isWorking && queryComputer) {
      detachedRun = {
        group: queryGroup,
        generation: queryGeneration,
        provider: quickProvider || state.settings.chatProvider || 'gemini',
        prompt: queryPrompt || inputEl?.value || '',
        replies: new Map(quickReplies),
        expectingUserGroup: !queryGroup,
      };
    } else {
      if (isWorking) window.notch.chat?.cancel?.();
      detachedRun = null;
      queryComputer = false;
    }
    state.aiQuickOpen = false;
    updateShape();
    resetQueryUI();
  });

  // Botón cerrar (Esc)
  if (closeBtnEl) {
    closeBtnEl.addEventListener('click', () => {
      closeQuick();
    });
  }

  // Descartar chip de app activa
  if (chipRemoveEl) {
    chipRemoveEl.addEventListener('click', (e) => {
      e.stopPropagation();
      includeApp = false;
      if (appChipEl) appChipEl.hidden = true;
    });
  }

  // Adjuntar captura de pantalla
  if (attachBtnEl) {
    attachBtnEl.addEventListener('click', async () => {
      try {
        const dataUrl = await window.notch.aiQuick.captureScreen();
        if (dataUrl) {
          attachedScreenData = dataUrl;
          if (screenPreviewImgEl) screenPreviewImgEl.src = dataUrl;
          if (screenPreviewWrapEl) screenPreviewWrapEl.hidden = false;
          syncAskContainerHeight();
        }
      } catch (err) {
        console.warn('[ai-quick] Error capturando pantalla:', err);
      }
    });
  }

  // Quitar captura
  if (screenPreviewRemoveEl) {
    screenPreviewRemoveEl.addEventListener('click', (e) => {
      e.stopPropagation();
      attachedScreenData = null;
      if (screenPreviewWrapEl) screenPreviewWrapEl.hidden = true;
      syncAskContainerHeight();
    });
  }

  // Recalcular altura del textarea cuando #island termina su morph de ancho (mini -> 568px).
  if (inputEl && typeof ResizeObserver === 'function') {
    lastComposeWidth = inputEl.clientWidth || 0;
    const widthObserver = new ResizeObserver(() => {
      const nextWidth = inputEl.clientWidth || 0;
      if (Math.abs(nextWidth - lastComposeWidth) < 1) return;
      lastComposeWidth = nextWidth;
      if (state.aiQuickOpen && state.shape === 'ai-input' && currentMode === 'ask') {
        syncQuickInput();
      }
    });
    widthObserver.observe(inputEl);
  }
  $('island')?.addEventListener('transitionend', (e) => {
    if (e.propertyName === 'width' && state.aiQuickOpen && state.shape === 'ai-input' && currentMode === 'ask') {
      syncQuickInput();
    }
  });

  // Teclado en el input
  if (inputEl) {
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeQuick();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        if (currentCalcResult && !e.ctrlKey && !e.metaKey) {
          copyTextSafe(currentCalcResult.copyText);
          showButtonCopyFeedback(calcCopyEl, calcTipEl, (t) => { calcCopyTimer = t; }, () => calcCopyTimer);
          return;
        }
        submitQuery();
      }
    });
  }

  // Cancelar consulta en progreso
  if (cancelBtnEl) {
    cancelBtnEl.addEventListener('click', () => {
      queryComputer = false;
      detachedRun = null;
      window.notch.chat.cancel();
      finishWorking(true);
    });
  }

  // Botón copiar
  if (copyBtnEl) {
    copyBtnEl.addEventListener('click', () => {
      const text = responseEl ? (responseEl.textContent || '') : '';
      if (isWorking || !text.trim()) return;
      navigator.clipboard.writeText(text);
      const span = copyBtnEl.querySelector('span');
      const orig = span ? span.textContent : '';
      if (span) span.textContent = '¡Copiado!';
      setTimeout(() => {
        if (span) span.textContent = orig;
      }, 1500);
    });
  }

  // Botón pegar en la app anterior
  if (pasteBtnEl) {
    pasteBtnEl.addEventListener('click', () => {
      const text = responseEl ? (responseEl.textContent || '') : '';
      if (isWorking || !text.trim()) return;
      window.notch.aiQuick.pasteToApp(text);
      state.aiQuickOpen = false;
      updateShape();
      resetQueryUI();
    });
  }

  // Escuchar streaming del chat
  window.notch.chat.onUpdate(({ message: msg, busy }) => {
    if (!state.aiQuickOpen && detachedRun && msg) {
      if (msg.role === 'user') {
        if (detachedRun.expectingUserGroup) {
          detachedRun.group = msg.id;
          detachedRun.expectingUserGroup = false;
        }
        return;
      }
      if (msg.role !== 'assistant') return;
      if (detachedRun.group && msg.group !== detachedRun.group) return;
      detachedRun.replies.set(msg.provider || 'assistant', msg);
      const replies = [...detachedRun.replies.values()];
      const stillStreaming = replies.some(reply => reply.status === 'streaming');
      if (busy === true) return;
      if (busy !== false && (stillStreaming || (detachedRun.provider === 'both' && detachedRun.replies.size < 2))) return;

      const finished = detachedRun;
      detachedRun = null;
      queryComputer = false;
      const cancelled = replies.length > 0 && replies.every(reply => reply.status === 'cancelled');
      if (cancelled) return;

      const errorReply = replies.find(reply => reply.status === 'error');
      const textReply = replies.find(reply => Boolean(reply.text && reply.text.trim()));
      const fullText = replies
        .map(reply => reply.text || (reply.status === 'error' ? reply.error || 'No se pudo completar la tarea.' : ''))
        .filter(Boolean)
        .join('\n\n') || (errorReply?.error || 'Listo en tu equipo.');
      const errorMessage = errorReply && !textReply ? (errorReply.error || 'Error procesando solicitud') : null;
      const summaryLine = (errorMessage || fullText).replace(/\s+/g, ' ').trim();
      const clipped = summaryLine.length > 82 ? `${summaryLine.slice(0, 81)}…` : summaryLine;

      showComputerOutcome({
        outcomeState: errorMessage ? 'error' : 'done',
        provider: finished.provider,
        title: errorMessage ? 'No se pudo completar' : 'Listo en tu equipo',
        detail: clipped,
        actionLabel: errorMessage ? 'Ver detalle' : 'Ver respuesta',
        durationMs: errorMessage ? 9000 : 6000,
        onAction: () => {
          pendingRestoreResult = {
            at: Date.now(),
            prompt: finished.prompt,
            provider: finished.provider,
            text: fullText,
            error: errorMessage,
          };
          window.notch.aiQuick.open?.();
        },
      });
      return;
    }

    if (!state.aiQuickOpen || !isWorking) return;
    if (msg?.role === 'user') { queryGroup = msg.id;return; }
    if (!msg || msg.role !== 'assistant') return;
    if (queryGroup && msg.group !== queryGroup) return;

    const firstResponse = responseWrapEl?.hidden;
    quickReplies.set(msg.provider || 'assistant', msg);
    const replies = [...quickReplies.values()];
    const hasResponseText = replies.some(reply => Boolean(reply.text && reply.text.trim()));
    const hasErrorReply = replies.some(reply => reply.status === 'error');
    if (statusTextEl) statusTextEl.textContent = msg.activity || (hasResponseText ? 'Escribiendo…' : 'Pensando…');
    if (hasResponseText && quickViewEl?.dataset.phase !== 'writing') setQuickPhase('writing');

    if (hasResponseText || hasErrorReply) {
      if (responseEl) responseEl.textContent = quickProvider === 'both' && !(replies.length === 1 && replies[0].provider === 'both')
        ? replies.map(reply => `${reply.provider === 'claude' ? 'Claude' : 'Gemini'}\n${reply.text || (reply.status === 'error' ? reply.error || 'No se pudo responder.' : 'Pensando…')}`).join('\n\n')
        : msg.text || (msg.status === 'error' ? msg.error || 'No se pudo responder.' : '');
      if (responseWrapEl) responseWrapEl.hidden = false;
      syncActionButtons(false);
      if (firstResponse) animateQuick(responseWrapEl);
      const island = $('island');
      if (island) island.dataset.aiExpanded = 'true';
    } else {
      if (responseEl) responseEl.textContent = '';
      if (responseWrapEl) responseWrapEl.hidden = true;
      syncActionButtons(false);
    }

    const stillStreaming = replies.some(reply => reply.status === 'streaming');
    if (busy === true) return;
    if (busy !== false && (stillStreaming || (quickProvider === 'both' && quickReplies.size < 2))) return;
    if (quickProvider === 'both') {
      const allErrored = replies.length > 0 && replies.every(reply => reply.status === 'error');
      finishWorking(
        replies.every(reply => reply.status === 'cancelled'),
        allErrored ? (replies.find(reply => reply.error)?.error || 'Error procesando solicitud') : null
      );
      return;
    }

    if (msg.status === 'done') {
      finishWorking(false);
    } else if (msg.status === 'error') {
      finishWorking(false, msg.error || 'Error procesando solicitud');
    } else if (msg.status === 'cancelled') {
      finishWorking(true);
    }
  });
  onShapeChange(syncQuickMotion);
  document.addEventListener('visibilitychange', syncQuickMotion);
  const motionObserver = new MutationObserver(syncQuickMotion);
  motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
  window.notch.onFullscreenChange?.((hidden) => { fullscreenHidden = hidden; syncQuickMotion(); });
  window.notch.onPausedChange?.((paused) => { appPaused = paused; syncQuickMotion(); });
}

function updateModelBadge() {
  if (!modelBadgeEl) return;
  const provider = quickProvider || state.settings.chatProvider || 'gemini';
  state.quickProvider = provider;
  const computer = $('quick-computer');
  if (computer) {
    const supported = provider !== 'both' && (provider === 'claude' || state.settings.geminiCli !== 'gemini');
    computer.disabled = !supported;
    computer.closest('label').title = supported
      ? 'Usa tu computador cuando lo pidas. Detener: Ctrl+Alt+Esc.'
      : 'Elige Agy o Claude para usar el computador. Esta opción permite conversar.';
  }
  if (quickViewEl) quickViewEl.dataset.provider = provider;
  const islandEl = $('island');
  const stageEl = $('stage');
  if (islandEl) islandEl.dataset.quickProvider = provider;
  if (stageEl) stageEl.dataset.quickProvider = provider;
  if (provider === 'claude') {
    modelBadgeEl.textContent = `Claude ${state.settings.claudeModel || 'Sonnet'}`;
  } else if (provider === 'both') {
    modelBadgeEl.textContent = 'Gemini + Claude';
  } else {
    modelBadgeEl.textContent = shortModel(state.settings.geminiModel) || 'Gemini';
  }
  if (state.aiQuickOpen) {
    syncQuickAiLight(provider, quickViewEl?.dataset.phase || (isWorking ? 'working' : 'idle'));
  }
}

function syncActionButtons(show = false) {
  const hasText = Boolean(responseEl?.textContent?.trim());
  const enabled = Boolean(show && hasText && !isWorking);
  if (actionsEl) actionsEl.hidden = !enabled;
  if (copyBtnEl) copyBtnEl.disabled = !enabled;
  if (pasteBtnEl) pasteBtnEl.disabled = !enabled;
}

function resetQueryUI() {
  queryGeneration++;
  translateGeneration++;
  clearTimeout(translateDebounceTimer);
  translateDebounceTimer = null;
  clearTimeout(resyncHeightTimer);
  resyncHeightTimer = null;
  setTranslating(false);
  window.notch?.aiQuick?.cancelTranslate?.();
  queryGroup = null;quickReplies.clear();
  clearTimeout(focusTimer);
  focusTimer = null;
  if (!state.aiQuickOpen && quickViewEl?.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  currentCalcResult = null;
  lastDetectedCode = null;
  currentOcrData = null;
  currentOcrText = '';
  if (calcCardEl) calcCardEl.hidden = true;
  if (ocrPaneEl) ocrPaneEl.hidden = true;
  if (ocrWarningEl) ocrWarningEl.hidden = true;
  if (ocrTextEl) ocrTextEl.textContent = '';
  if (ocrAskUndo) ocrAskUndo.setValueProgrammatic('', { reset: true });
  else if (ocrAskInputEl) ocrAskInputEl.value = '';
  if (currentMode !== 'ask') setMode('ask', { focus: false });
  if (translateUndo) translateUndo.setValueProgrammatic('', { reset: true });
  else if (translateSourceEl) translateSourceEl.value = '';
  clearTranslateResult('La traducción aparecerá aquí');
  updateTranslateCounter();
  attachedScreenData = null;
  if (screenPreviewWrapEl) screenPreviewWrapEl.hidden = true;
  if (statusEl) statusEl.hidden = true;
  if (responseWrapEl) responseWrapEl.hidden = true;
  if (responseEl) responseEl.textContent = '';
  const island = $('island');
  const stageEl = $('stage');
  if (island) {
    delete island.dataset.aiExpanded;
    delete island.dataset.calcActive;
    delete island.dataset.aiMode;
    island.style?.removeProperty('--ai-quick-h');
    if (!state.aiQuickOpen) {
      delete island.dataset.quickProvider;
      delete island.dataset.quickPhase;
    }
  }
  if (stageEl && !state.aiQuickOpen) {
    delete stageEl.dataset.quickProvider;
    delete stageEl.dataset.quickPhase;
  }
  isWorking = false;
  syncActionButtons(false);
  stopLightByName('aiWorking');
  setQuickPhase('idle');
  if (!state.aiQuickOpen && state.shape !== 'voice') {
    syncQuickAiLight(quickProvider || state.settings.chatProvider || 'gemini', 'idle');
  }
}

function closeQuick() {
  queryComputer = false;
  queryPrompt = '';
  detachedRun = null;
  pendingRestoreResult = null;
  clearComputerOutcome();
  if (isWorking) window.notch.chat?.cancel?.();
  window.notch.aiQuick.close();
  state.aiQuickOpen = false;
  updateShape();
  resetQueryUI();
}

async function submitQuery() {
  if (isWorking) return;
  const rawText = inputEl ? (inputEl.value || '').trim() : '';
  let text = rawText;
  if (!text) return;
  const useComputer = Boolean($('quick-computer')?.checked && !$('quick-computer').disabled);
  queryComputer = useComputer;
  queryPrompt = rawText;
  detachedRun = null;
  pendingRestoreResult = null;
  clearComputerOutcome();
  queryGroup = null;quickReplies.clear();
  if (responseEl) responseEl.textContent = '';
  if (responseWrapEl) responseWrapEl.hidden = true;

  if (includeApp && currentActiveApp && currentActiveApp.appName) {
    text = `[Contexto: usuario usando ${currentActiveApp.appName}${currentActiveApp.title ? ` - "${currentActiveApp.title}"` : ''}]\n${text}`;
  }

  isWorking = true;
  syncActionButtons(false);
  const generation = ++queryGeneration;
  if (statusEl) statusEl.hidden = false;
  if (statusTextEl) statusTextEl.textContent = 'Trabajando…';
  setQuickPhase('working');
  animateQuick(statusEl);
  testLight('aiWorking');

  try {
    const res = await window.notch.chat.send(text, { provider: quickProvider || state.settings.chatProvider || 'gemini', claudeModel: state.settings.claudeModel, geminiModel: state.settings.geminiModel, geminiCli: state.settings.geminiCli, computer: useComputer });
    if (generation !== queryGeneration || !state.aiQuickOpen) return;
    if (!res || !res.ok) {
      finishWorking(false, 'No se pudo iniciar la consulta: ' + (res?.error || 'desconocido'));
    }
  } catch (err) {
    if (generation !== queryGeneration || !state.aiQuickOpen) return;
    finishWorking(false, err.message);
  }
}

function finishWorking(cancelled = false, errorMessage = null) {
  isWorking = false;
  if (statusEl) statusEl.hidden = true;
  stopLightByName('aiWorking');
  setQuickPhase(cancelled ? 'cancelled' : errorMessage ? 'error' : 'done');

  if (cancelled) {
    if (responseEl && !responseEl.textContent?.trim()) {
      if (responseWrapEl) responseWrapEl.hidden = true;
      const island = $('island');
      if (island) delete island.dataset.aiExpanded;
    }
    syncActionButtons(true);
  } else if (errorMessage) {
    if (responseEl) responseEl.textContent = `⚠️ ${errorMessage}`;
    if (responseWrapEl) responseWrapEl.hidden = false;
    const island = $('island');
    if (island) island.dataset.aiExpanded = 'true';
    syncActionButtons(false);
  } else {
    syncQuickAiLight(quickProvider || state.settings.chatProvider || 'gemini', 'done');
    syncActionButtons(true);
    animateQuick(actionsEl);
  }
}
