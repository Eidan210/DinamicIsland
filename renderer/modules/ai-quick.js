// =============================================================================
//  renderer/modules/ai-quick.js — Interfaz de IA rápida estilo Sentient OS (Fase 14)
// -----------------------------------------------------------------------------
//  Controla la caja de comandos ai-input (560x120), el chip de app previa,
//  el envío al chat de IA, el botón de copia y el pegado nativo en la app anterior.
// =============================================================================

import { $, shortModel, createMotionGroup, getMotionScale, setText } from './utils.js';
import { renderMarkdown } from './chat-markdown.js';
import { transientCue } from './transient-motion.js';
import { state } from './state.js';
import { updateShape, onShapeChange } from './island.js';
import { testLight, stopLightByName, syncQuickAiLight } from './light.js';
import { runOnBeat, stopOnBeat } from './beat.js';
import { showComputerOutcome, clearComputerOutcome } from './computer.js';
import { quickRequestFailed, setQuickAnswers } from './ia-fondo.js';
import { evaluateQuickExpression } from './quick-eval.js';
import { announceTyping, announceOpening, stopTyping } from './local-ai.js';
import { revealWords, INK } from './answer-reveal.js';
import { TRANSLATE_LANGUAGES, languageLabelByCode } from './translate-langs.js';
import { createUndoHistory } from './undo-history.js';
import { createFocusKeeper } from './quick-focus.js';
import { playClipboardMotion, stopClipboardMotion } from './clipboard-motion.js';
import { showPasteHandoff } from './key-cue.js';
import { initOcrCard, showOcrCard, hideOcrCard, ocrCardCopyText, ocrCardTranslate, ocrCardAsk, ocrCardShowing } from './ocr-tarjeta.js';

const TRANSLATE_MAX_CHARS = 800;
const TRANSLATE_FROM_STORAGE_KEY = 'notch.translate.from';
const TRANSLATE_TO_STORAGE_KEY = 'notch.translate.to';
const PROVIDER_LABELS = { gemini: 'Gemini', claude: 'Claude', chatgpt: 'ChatGPT', local: 'Qwen local', both: 'Gemini + Claude' };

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
const CAPTURE_ERROR = 'No se pudo capturar la pantalla. Prueba otra vez.';
let currentActiveApp = null;
let includeApp = true;
let isWorking = false;
const quickAnimations = createMotionGroup();
const quickFades = createMotionGroup();
let fullscreenHidden = false;
let appPaused = false;
let focusTimer = null;
let queryGeneration = 0;
let submitBtnEl;
let quickProvider = 'auto';
let queryRoute = null;
let queryGroup = null;
const quickReplies = new Map();
let answerText = '';
let answerView = '';
let revealState = { text: '', from: 0, at: 0 }; // la entrada progresiva de la respuesta
let stepsSignature = '';
let queryTask = 'ask';
let queryComputer = false;
let queryPrompt = '';
let detachedRun = null;
let pendingRestoreResult = null;

let openingTimer = null;
let currentMode = 'ask'; // 'ask' | 'translate' | 'ocr'
let focusKeeper = null;
let askUndo = null;
let translateUndo = null;
let ocrAskUndo = null;
let currentOcrData = null;
let currentOcrText = '';
const copyFeedback = new Map();
let cachedRatesSnapshot = null;
let ratesFetchedAt = 0;
let ratesPromise = null;
let currentCalcResult = null;
let translateDebounceTimer = null;
let translateGeneration = 0;
let lastDetectedCode = null;
let lastComposeWidth = 0;
let resyncHeightTimer = null;
let askHeadEl = null;
let askComposeEl = null;
let askOptsEl = null;
let askHeightRaf = 0;
let lastQuickHeight = '';
let lastQuickInputVal = null;
let lastQuickInputHeight = '';
let lastHasInput = null;
let lastSubmitState = '';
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

function clearCopyFeedback(buttonEl) {
  const feedback = copyFeedback.get(buttonEl);
  if (!feedback) return;
  clearTimeout(feedback.timer);
  stopClipboardMotion(feedback.motionTarget);
  delete buttonEl.dataset.copied;
  delete buttonEl.dataset.failed;
  if (feedback.label) feedback.label.textContent = feedback.original;
  copyFeedback.delete(buttonEl);
}

async function copyQuickResult(text, buttonEl, tipEl, fallback) {
  if (!text || !buttonEl) return false;
  clearCopyFeedback(buttonEl);
  const label = tipEl || buttonEl.querySelector('span');
  const motionTarget = buttonEl.querySelector('svg') || buttonEl;
  const feedback = { label, original: label?.textContent, motionTarget, timer: null };
  copyFeedback.set(buttonEl, feedback);

  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {}
  if (!ok && fallback) {
    try { ok = (await fallback(text))?.ok === true; } catch {}
  }
  if (copyFeedback.get(buttonEl) !== feedback || !state.aiQuickOpen) return false;
  if (ok) buttonEl.dataset.copied = '';
  else buttonEl.dataset.failed = '';
  if (label) label.textContent = ok ? 'Copiado' : 'Error al copiar';
  if (ok) playClipboardMotion(motionTarget);
  feedback.timer = setTimeout(() => clearCopyFeedback(buttonEl), 1500);
  return ok;
}

function cancelAskHeightRaf() {
  if (askHeightRaf && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(askHeightRaf);
  }
  askHeightRaf = 0;
}

function applyExpandedHeight(islandEl) {
  // con respuesta: la isla mide lo que mide la respuesta (hasta 404 px), sin un hueco negro debajo
  const view = quickViewEl;
  if (!view) return;
  let h = 32;
  for (const el of view.children) {
    if (el.hidden || !el.offsetHeight) continue;
    if (el === responseWrapEl) {
      const body = el.querySelector('.ai-input-response');
      const extra = [...el.children].filter((c) => c !== body && !c.hidden).reduce((a, c) => a + c.offsetHeight + 6, 0);
      h += (body ? body.scrollHeight : 0) + extra + 26 + 10;
    } else if (el.classList.contains('ai-input-body')) {
      h += [...el.children].filter((c) => !c.hidden && c.offsetHeight).reduce((a, c) => a + c.offsetHeight + 10, 0);
    } else h += el.offsetHeight + 10;
  }
  const next = `${Math.max(232, Math.min(404, Math.ceil(h)))}px`;
  if (next !== lastQuickHeight) { lastQuickHeight = next; islandEl.style.setProperty('--ai-quick-h', next); }
}

function applyAskContainerHeight() {
  const islandEl = $('island');
  if (!islandEl || !islandEl.style) return;
  if (state.aiQuickOpen && state.shape === 'ai-input' && currentMode === 'ask' && islandEl.dataset.aiExpanded === 'true') {
    applyExpandedHeight(islandEl);
    return;
  }
  if (!state.aiQuickOpen || state.shape !== 'ai-input' || currentMode !== 'ask' || islandEl.dataset.aiExpanded === 'true') {
    if (lastQuickHeight !== '') {
      lastQuickHeight = '';
      islandEl.style.removeProperty('--ai-quick-h');
    }
    return;
  }
  const headEl = askHeadEl || quickViewEl?.querySelector('.ai-input-head');
  const composeWrap = askComposeEl || quickViewEl?.querySelector('.ai-quick-compose');
  const optsEl = askOptsEl || quickViewEl?.querySelector('.quick-options');
  const headH = headEl?.offsetHeight || 0;
  const composeH = composeWrap?.offsetHeight || 0;
  if (!quickViewEl || !headH || !composeH) return;

  const previewOffsetH = screenPreviewWrapEl && !screenPreviewWrapEl.hidden ? screenPreviewWrapEl.offsetHeight : 0;
  const calcOffsetH = calcCardEl && !calcCardEl.hidden ? calcCardEl.offsetHeight : 0;
  const optsOffsetH = optsEl ? optsEl.offsetHeight : 0;
  const statusOffsetH = statusEl && !statusEl.hidden ? statusEl.offsetHeight : 0;

  const baseMin = currentCalcResult ? 236 : 160;
  const previewH = screenPreviewWrapEl && !screenPreviewWrapEl.hidden ? (previewOffsetH || 44) + 10 : 0;
  const calcH = calcCardEl && !calcCardEl.hidden ? (calcOffsetH || 46) + 10 : 0;
  const optsH = optsEl ? (optsOffsetH || 28) + 10 : 38;
  const statusH = statusEl && !statusEl.hidden ? (statusOffsetH || 28) + 12 : 0;

  // Padding vertical de .ai-input-view (32px) + gap entre bloques (12px) + margen inferior respirable (14px)
  const measured = 32 + headH + 12 + previewH + composeH + calcH + optsH + statusH + 14;
  const nextHeight = `${Math.max(baseMin, Math.ceil(measured))}px`;
  if (nextHeight !== lastQuickHeight) {
    lastQuickHeight = nextHeight;
    islandEl.style.setProperty('--ai-quick-h', nextHeight);
  }
}

function syncAskContainerHeight() {
  const islandEl = $('island');
  if (!islandEl || !islandEl.style) return;
  if (!state.aiQuickOpen || state.shape !== 'ai-input' || currentMode !== 'ask') {
    cancelAskHeightRaf();
    if (lastQuickHeight !== '') {
      lastQuickHeight = '';
      islandEl.style.removeProperty('--ai-quick-h');
    }
    return;
  }
  if (typeof requestAnimationFrame === 'function') {
    if (!askHeightRaf) {
      askHeightRaf = requestAnimationFrame(() => {
        askHeightRaf = 0;
        applyAskContainerHeight();
      });
    }
  } else {
    applyAskContainerHeight();
  }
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
  if (translateMetaEl && active) translateMetaEl.textContent = 'Traduciendo…';
}

function activeQuickProvider() {
  const selection = selectedProvider();
  if (selection !== 'auto') return selection;
  const preferred = state.settings.chatProvider;
  return queryRoute?.provider || (['claude', 'chatgpt', 'local'].includes(preferred) ? preferred : 'gemini');
}

function selectedProvider() {
  return currentMode === 'translate' && quickProvider === 'both' ? 'auto' : quickProvider;
}

/** ¿La pregunta la contestaría la IA de tu equipo? */
function asksLocal() {
  const selection = selectedProvider();
  return selection === 'local' || (selection === 'auto' && state.settings?.chatProvider === 'local');
}

function syncProviderSelect() {
  const select = $('ai-quick-provider');
  if (!select) return;
  const both = select.querySelector?.('option[value="both"]');
  if (both) both.hidden = both.disabled = currentMode === 'translate';
  select.value = selectedProvider();
}

/** ¿Pide manejar el equipo? Con una captura adjunta, «mi pantalla» es esa captura: solo cuenta pedir una acción. */
function asksToUseComputer(text, attached = false) {
  const [request] = text.split(/\r?\n|:\s/, 1);
  const instruction = request.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/^[¿¡\s]+/, '');
  return /^(?:(?:por favor|puedes|podrias|please|can you|could you)\s+)*(?:abre|abrir|cierra|lanzar|inicia|haz clic|pulsa|presiona|desplazate|captura|mueve el (?:raton|cursor)|open|launch|close|click|press|scroll|take a screenshot)\b/.test(instruction)
    || !attached && /\b(?:mi (?:pc|computador[ao]?|pantalla|escritorio|portapapeles)|el navegador|en windows|my (?:computer|pc|screen|desktop|clipboard))\b/.test(instruction);
}

function modelLabel(provider, model) {
  const name = (provider === 'claude' && state.chat?.models?.claude?.[model]) || shortModel(model);
  if (!name) return '';
  if (provider === 'claude') return `Claude ${name[0].toUpperCase()}${name.slice(1)}`;
  if (model === 'flash-lite') return 'Gemini Flash-Lite';
  if (model === 'flash') return 'Gemini Flash';
  if (model === 'pro') return 'Gemini Pro';
  return name;
}

function setAnswer(text, { label = '', rich = false } = {}) {
  answerText = text;
  const source = $('ai-answer-source');
  if (source) {
    source.hidden = !label || !text.trim();
    setText(source, label);
  }
  if (!responseEl) return;
  const view = `${rich}|${text}`;
  if (view === answerView) return;
  // si la respuesta sigue creciendo, solo entra lo nuevo; si es otra, entra toda; si es la misma
  // con otro formato, la entrada sigue donde iba
  const now = Date.now();
  if (revealState.text && text === revealState.text) {
    // misma respuesta: se repinta sin empezar de nuevo
  } else if (revealState.text && text.startsWith(revealState.text)) {
    revealState = { text, from: (responseEl.textContent || '').length, at: now };
  } else {
    revealState = { text, from: 0, at: now };
  }
  answerView = view;
  if (rich && text.trim() && responseEl.replaceChildren) responseEl.replaceChildren(renderMarkdown(text));
  else setText(responseEl, text);
  if (text.trim()) { try { revealWords(responseEl, revealState.from, INK[label] || '', now - revealState.at); } catch {} }
  if (responseEl.dataset) responseEl.dataset.formatted = String(rich);
}

function renderQuickProgress(replies) {
  const progress = $('ai-quick-progress');
  const list = $('ai-quick-steps');
  if (!progress || !list) return;
  const comparing = quickProvider === 'both' && replies.length > 1;
  const steps = replies.flatMap(reply => (reply.steps || []).map(step =>
    comparing ? `${PROVIDER_LABELS[reply.provider]} · ${step}` : step));
  const signature = steps.join('\n');
  if (signature === stepsSignature) return;
  stepsSignature = signature;
  progress.hidden = !steps.length;
  if (!steps.length) progress.open = false;
  list.replaceChildren(...steps.map(step => {
    const item = document.createElement('li');
    item.textContent = step;
    return item;
  }));
}

function renderQuickAnswer(replies, rich = false) {
  const comparing = quickProvider === 'both' && !(replies.length === 1 && replies[0].provider === 'both');
  if (!comparing) {
    const reply = replies[0];
    const label = PROVIDER_LABELS[reply?.provider] || '';
    setAnswer(reply?.text || '', { label, rich });
    return;
  }
  const repliesWithText = replies.filter(reply => reply.text?.trim());
  const sections = (rich ? replies.filter(reply => reply.text?.trim() || reply.status === 'error') : replies).map(reply => {
    const label = PROVIDER_LABELS[reply.provider] || 'IA';
    const body = reply.text || (reply.status === 'error' ? reply.error || 'No se pudo responder.' : 'Preparando respuesta…');
    return `${rich ? '### ' : ''}${label}\n${body}`;
  });
  setAnswer(sections.join('\n\n'), { rich });
  answerText = repliesWithText.map(reply => `${PROVIDER_LABELS[reply.provider]}\n${reply.text}`).join('\n\n');
}

function updateTranslateMeta(result) {
  if (!translateMetaEl) return;
  translateMetaEl.title = result?.model || '';
  if (result?.provider === 'local') translateMetaEl.textContent = 'Mismo idioma';
  else if (result?.providerLabel) translateMetaEl.textContent = `Traducido con ${modelLabel(result.provider, result.model) || result.providerLabel}`;
  else translateMetaEl.textContent = 'Ctrl+Z deshacer · Ctrl+Shift+Z rehacer';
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
  const previousMode = currentMode;
  const changed = normalized !== previousMode;
  currentMode = normalized;
  const isTranslate = normalized === 'translate';
  const isOcr = normalized === 'ocr';

  if (quickViewEl) quickViewEl.dataset.mode = normalized;
  const islandEl = $('island');
  if (islandEl) islandEl.dataset.aiMode = normalized;

  if (translateToggleEl) {
    translateToggleEl.setAttribute('aria-pressed', String(isTranslate));
    translateToggleEl.title = isTranslate ? 'Volver a Pregúntale a Michi (Tab)' : 'Cambiar a Traductor (Tab)';
  }
  if (translateTitleEl) translateTitleEl.hidden = !isTranslate;
  if (askPaneEl) askPaneEl.hidden = normalized !== 'ask';
  if (translatePaneEl) translatePaneEl.hidden = !isTranslate;
  if (ocrPaneEl) ocrPaneEl.hidden = !isOcr;
  if (changed) {
    quickAnimations.cancel();
    quickFades.cancel();
    syncProviderSelect();
    updateModelBadge();
    const order = ['ask', 'translate', 'ocr'];
    const x = 18 * Math.sign(order.indexOf(normalized) - order.indexOf(previousMode));
    animateQuick(isTranslate ? translatePaneEl : isOcr ? ocrPaneEl : askPaneEl, 'mode', { x });
  }

  if (isOcr) {
    clearTimeout(translateDebounceTimer);
    setTranslating(false);
    window.notch?.aiQuick?.cancelTranslate?.();
    cancelAskHeightRaf();
    lastQuickHeight = '';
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
    cancelAskHeightRaf();
    lastQuickHeight = '';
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

/** «Inglés · 2 líneas»: el idioma que leyó y cuánto texto encontró. */
// El idioma que da Windows es el del lector de texto (el del sistema), no el del texto:
// «People» salía como «Español». Se adivina del propio texto y, si no está claro, no se dice.
const LANG_WORDS = {
  Español: ['de', 'la', 'que', 'el', 'en', 'y', 'los', 'se', 'del', 'las', 'un', 'por', 'con', 'no', 'una', 'su', 'para', 'es', 'al', 'lo', 'como', 'más', 'pero', 'sus', 'le', 'ya', 'o', 'este', 'sí', 'porque', 'esta', 'entre', 'cuando', 'muy', 'sin', 'sobre', 'también', 'me', 'hasta', 'hay', 'donde', 'desde', 'todo', 'nos', 'durante', 'uno', 'ni', 'contra', 'ese', 'eso', 'mi', 'qué', 'tu', 'te'],
  Inglés: ['the', 'and', 'of', 'to', 'in', 'is', 'you', 'that', 'it', 'for', 'on', 'with', 'are', 'this', 'be', 'as', 'at', 'have', 'was', 'your', 'from', 'or', 'by', 'not', 'but', 'what', 'all', 'can', 'will', 'my', 'we', 'they', 'an', 'if', 'do', 'there', 'their', 'has', 'more', 'about', 'how', 'out', 'up', 'when', 'which', 'who', 'get', 'join', 'people', 'server', 'help', 'settings', 'player', 'players', 'friends'],
};
export function guessTextLanguage(text) {
  const words = String(text || '').toLowerCase().match(/[a-záéíóúüñ']+/g) || [];
  const score = { Español: /[áéíóúñ¿¡]/i.test(text) ? 2 : 0, Inglés: 0 };
  for (const w of words) for (const [lang, list] of Object.entries(LANG_WORDS)) if (list.includes(w)) score[lang]++;
  const [best, second] = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (best[1] === 0 || best[1] === second[1]) return '';
  return words.length < 3 && best[1] < 2 && best[0] === 'Español' ? '' : best[0];
}

function ocrMeta(data, text) {
  const lang = guessTextLanguage(text);
  const lines = text.split(/\n/).filter((line) => line.trim()).length;
  const words = text.split(/\s+/).filter(Boolean).length;
  const parts = [];
  if (lang) parts.push(lang.charAt(0).toUpperCase() + lang.slice(1));
  parts.push(lines > 1 ? `${lines} líneas` : `${words} ${words === 1 ? 'palabra' : 'palabras'}`);
  return parts.join(' · ');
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
  if ($('island')) delete $('island').dataset.ocrSize;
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
        ? 'Falta el paquete de idioma para leer texto en Windows'
        : 'No se pudo capturar la pantalla';
    }
  } else if (!hasText) {
    if (ocrWarningEl) ocrWarningEl.hidden = true;
    if (ocrTextEl) {
      ocrTextEl.hidden = false;
      ocrTextEl.dataset.empty = 'true';
      ocrTextEl.textContent =
        currentOcrData.message || 'No se detectó texto reconocible en el área seleccionada.';
    }
    if (ocrStatusEl) ocrStatusEl.textContent = 'No encontré texto en la captura';
  } else {
    if (ocrWarningEl) ocrWarningEl.hidden = true;
    if (ocrTextEl) {
      ocrTextEl.hidden = false;
      delete ocrTextEl.dataset.empty;
      ocrTextEl.textContent = currentOcrText;
      // la tarjeta abre arriba del todo y sin nada seleccionado (antes salía todo marcado en azul)
      freshOcrText();
    }
    // la tarjeta crece con el texto: una palabra no deja un cuadro grande y vacío
    const lines = currentOcrText.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 62)), 0);
    const isl = $('island');
    if (isl) isl.dataset.ocrSize = lines <= 1 ? 's' : lines <= 3 ? 'm' : 'l';
    if (ocrStatusEl) ocrStatusEl.textContent = 'Texto copiado';
  }
  // la pantalla del escaneo espera a que la isla ya se vea con su tarjeta para quitarse
  tellCardShown();

  const metaEl = $('ai-ocr-meta');
  if (metaEl) metaEl.textContent = hasText ? ocrMeta(currentOcrData, currentOcrText) : isError ? (isLangMissing ? 'Se instala gratis en la configuración de Windows' : 'Vuelve a intentarlo en un momento') : 'Prueba con una zona más grande';
  if (ocrCopyBtnEl) ocrCopyBtnEl.disabled = !hasText;
  if (ocrTranslateBtnEl) ocrTranslateBtnEl.disabled = !hasText;
  if (ocrAskBtnEl) ocrAskBtnEl.disabled = !hasText;
  if (ocrAskInputEl) ocrAskInputEl.disabled = !hasText;

  setMode('ocr', { focus: false });
  // la tarjeta del borrador: la captura de verdad, lo que sigue (agendar, copiar, abrir) y la vista completa
  showOcrCard(currentOcrData);
}

/** Mientras se escanea la isla no se ve: su ventana se oculta ya vacía y vuelve sin enseñar la isla vieja. */
function fadeIslandForScan(on) {
  const root = document.documentElement;
  if (!root?.dataset) return;
  if (on === true) {
    root.dataset.ocrScan = 'true';
    // dos cuadros: el primero aplica el cambio y el segundo ya está en pantalla. Si la ventana no está
    // pintando (Windows la cree tapada o la frena el modo de eficiencia), avisa igual a los 50 ms: antes la
    // captura esperaba 300 ms de más
    let told = false;
    const tell = () => { if (told) return; told = true; window.notch?.ocr?.islandFaded?.(); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(tell));
    setTimeout(tell, typeof requestAnimationFrame === 'function' ? 50 : 0);
  } else if (on === 'card' && typeof requestAnimationFrame === 'function') {
    // vuelve a verse cuando ya tiene la forma de la tarjeta (al volver la ventana, la página tarda un
    // momento en cambiar de forma y se vería la isla en reposo)
    const since = Date.now();
    const check = () => {
      if (root.dataset.ocrScan !== 'true') return;
      if ($('island')?.dataset?.shape === 'ai-input' || Date.now() - since > 1500) delete root.dataset.ocrScan;
      else requestAnimationFrame(check);
    };
    check();
  } else {
    delete root.dataset.ocrScan;
  }
}

function tellCardShown() {
  // (si la isla aún está invisible por el escaneo, se espera a que vuelva a verse)
  const say = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    if (document.documentElement?.dataset?.ocrScan === 'true') { setTimeout(say, 16); return; }
    window.notch?.ocr?.cardShown?.();
  }));
  if (typeof requestAnimationFrame !== 'function') return;
  if (!document.hidden) { say(); return; }
  const onVisible = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', onVisible); say(); };
  document.addEventListener('visibilitychange', onVisible);
}

/** Texto nuevo en la tarjeta de «Copiar texto»: arriba, sin selección y con su barra fina escondida. */
function freshOcrText() {
  const box = ocrTextEl?.parentElement;
  const sel = window.getSelection?.();
  if (sel?.rangeCount && typeof ocrTextEl?.contains === 'function' && ocrTextEl.contains(sel.anchorNode)) sel.removeAllRanges();
  if (document.activeElement === ocrTextEl) ocrTextEl.blur?.();
  if (box && typeof box.toggleAttribute === 'function') {
    box.scrollTop = 0;
    requestAnimationFrame(() => ocrScrollFades(box));
    setTimeout(() => ocrScrollFades(box), 450);
  }
}

/** Arriba o abajo hay más texto: se desvanece en vez de cortarse; al desplazar se ve la barra fina. */
function ocrScrollFades(box) {
  const more = box.scrollHeight - box.clientHeight;
  box.toggleAttribute('data-more-up', box.scrollTop > 2);
  box.toggleAttribute('data-more-down', more > 2 && box.scrollTop < more - 2);
}
let ocrScrollTimer = null;
function onOcrScroll(e) {
  const box = e.currentTarget;
  ocrScrollFades(box);
  box.setAttribute('data-scrolling', '');
  clearTimeout(ocrScrollTimer);
  ocrScrollTimer = setTimeout(() => box.removeAttribute('data-scrolling'), 800);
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
  void submitQuery('ocr');
}

function scheduleTranslation(delayMs = 320) {
  clearTimeout(translateDebounceTimer);
  const gen = ++translateGeneration;
  window.notch?.aiQuick?.cancelTranslate?.();
  const raw = (translateSourceEl?.value || '').slice(0, TRANSLATE_MAX_CHARS);
  const trimmed = raw.trim();
  const from = translateFromEl?.value || 'auto';
  const to = translateToEl?.value || 'en';
  const selection = selectedProvider();
  const provider = selection === 'auto' && state.settings.chatProvider === 'local' ? 'local' : selection;

  if (!trimmed) {
    lastDetectedCode = null;
    clearTranslateResult('La traducción aparecerá aquí');
    return;
  }

  const cacheKey = `${provider}|${state.settings.geminiCli || ''}|${from}|${to}|${trimmed}`;
  if (translateCache.has(cacheKey)) {
    const cached = translateCache.get(cacheKey);
    setTranslating(false);
    applyTranslationResult(cached);
    return;
  }

  setTranslating(true);
  if (translateCopyEl) translateCopyEl.disabled = true;
  if (translateTargetEl) delete translateTargetEl.dataset.error;
  if (translateTargetEl && translateTargetEl.dataset.empty === 'true') {
    translateTargetEl.textContent = 'Traduciendo…';
  }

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
          translateTargetEl.textContent = res.error || 'No se pudo traducir';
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
        translateTargetEl.textContent = err?.message || 'Error traduciendo';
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
  updateTranslateMeta(res);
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

function syncQuickInput(options = {}) {
  if (!inputEl) return;
  const forceMeasure = Boolean(options && options.forceMeasure);
  const raw = inputEl.value || '';
  const hasInput = Boolean(raw.trim());
  if (quickViewEl && hasInput !== lastHasInput) {
    lastHasInput = hasInput;
    quickViewEl.dataset.hasInput = String(hasInput);
  }
  if (raw === '') {
    if (lastQuickInputHeight !== '38px') {
      lastQuickInputHeight = '38px';
      inputEl.style.height = '38px';
    }
    lastQuickInputVal = '';
  } else if (forceMeasure || raw !== lastQuickInputVal || lastQuickInputHeight === '') {
    lastQuickInputVal = raw;
    inputEl.style.height = 'auto';
    const nextH = `${Math.min(76, Math.max(38, inputEl.scrollHeight))}px`;
    if (nextH !== lastQuickInputHeight || inputEl.style.height !== nextH) {
      lastQuickInputHeight = nextH;
      inputEl.style.height = nextH;
    }
  }
  syncQuickEval();
  if (submitBtnEl) {
    const disabled = isWorking || !hasInput;
    const label = currentCalcResult ? 'Copiar resultado' : 'Enviar consulta';
    const nextState = `${disabled}|${label}`;
    if (nextState !== lastSubmitState) {
      lastSubmitState = nextState;
      submitBtnEl.disabled = disabled;
      submitBtnEl.setAttribute('aria-label', label);
      submitBtnEl.title = label;
    }
  }
}

function animateQuick(element, role = 'label', variant) {
  if (!element || !state.aiQuickOpen || state.shape !== 'ai-input' || fullscreenHidden || appPaused) return;
  const scale = getMotionScale();
  if (!scale) return;
  const { frames, opacity, options } = transientCue(role, variant);
  const delay = options.delay * scale;
  quickAnimations.play(element, frames, { ...options, duration: options.duration * scale, delay });
  quickFades.play(element, opacity, { duration: 190 * scale, delay, easing: 'ease-out', fill: 'backwards' });
}

function syncQuickMotion() {
  const visible = state.aiQuickOpen && state.shape === 'ai-input' && !document.hidden && !fullscreenHidden && !appPaused;
  if (quickViewEl) quickViewEl.dataset.motionActive = String(visible && Boolean(getMotionScale()));
  if (!visible || !getMotionScale()) {
    quickAnimations.cancel();
    quickFades.cancel();
  }
  if (visible && isWorking && getMotionScale()) {
    runOnBeat('ai-quick-status', step => {
      quickViewEl.dataset.signalStep = String(step % 8);
    }, { onStop: () => { delete quickViewEl.dataset.signalStep; } });
  } else stopOnBeat('ai-quick-status');
}

function setQuickPhase(phase) {
  if (!quickViewEl) return;
  askHeadEl = quickViewEl.querySelector('.ai-input-head') || null;
  askComposeEl = quickViewEl.querySelector('.ai-quick-compose') || null;
  askOptsEl = quickViewEl.querySelector('.quick-options') || null;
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
  const provider = activeQuickProvider();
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
  const ocrBox = ocrTextEl?.parentElement;
  if (typeof ocrBox?.addEventListener === 'function') ocrBox.addEventListener('scroll', onOcrScroll, { passive: true });
  window.notch?.ocr?.onIslandFade?.(fadeIslandForScan);
  ocrWarningEl = $('ai-ocr-warning');
  ocrWarningTextEl = $('ai-ocr-warning-text');
  ocrLangSettingsBtnEl = $('ai-ocr-lang-settings');
  ocrStatusEl = $('ai-ocr-status');
  ocrCopyBtnEl = $('ai-ocr-copy');
  ocrCopyTipEl = $('ai-ocr-copy-tip');
  ocrCloseBtnEl = $('ai-ocr-close');
  initOcrCard({
    close: () => closeQuick(),
    copy: async (text) => {
      let ok = false;
      try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); ok = true; } } catch {}
      if (!ok) { try { ok = (await window.notch?.ocr?.copy?.(text))?.ok === true; } catch {} }
      return ok;
    },
    // «Elegir otra zona»: la tarjeta se cierra y vuelve la pantalla de «Copiar texto»
    pickAgain: () => { closeQuick(); setTimeout(() => window.notch?.ocr?.start?.(), 260); },
    chatOptions: () => ({
      provider: quickProvider,
      claudeModel: state.settings.claudeModel,
      geminiModel: state.settings.geminiModel,
      geminiCli: state.settings.geminiCli,
      computer: false,
    }),
    translateProvider: () => {
      const selection = selectedProvider();
      return selection === 'auto' && state.settings.chatProvider === 'local' ? 'local' : selection;
    },
    hour12: () => state.settings?.hour12 === true,
  });

  if (!quickViewEl) return;
  askHeadEl = quickViewEl.querySelector('.ai-input-head') || null;
  askComposeEl = quickViewEl.querySelector('.ai-quick-compose') || null;
  askOptsEl = quickViewEl.querySelector('.quick-options') || null;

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
    queryRoute = null;
    updateModelBadge();
    if (currentMode === 'translate') scheduleTranslation(50);
  });
  submitBtnEl?.addEventListener('click', () => {
    if (currentCalcResult) copyQuickResult(currentCalcResult.copyText, calcCopyEl, calcTipEl);
    else void submitQuery();
  });
  inputEl?.addEventListener('input', syncQuickInput);
  inputEl?.addEventListener('input', () => {
    if (currentMode === 'ask' && asksLocal()) announceTyping(inputEl.value, true);
  });
  $('ai-quick-retry')?.addEventListener('click', () => {
    if (isWorking || quickViewEl.dataset.phase !== 'error') return;
    inputEl?.focus({ preventScroll: true });
    void submitQuery(queryTask);
  });

  translateToggleEl?.addEventListener('click', () => {
    if (isWorking) return;
    setMode(currentMode === 'ask' ? 'translate' : 'ask', { prefillFromAsk: currentMode === 'ask' });
  });

  calcCopyEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    copyQuickResult(currentCalcResult?.copyText, calcCopyEl, calcTipEl);
  });

  calcValueEl?.addEventListener('click', () => {
    const sel = window.getSelection?.()?.toString?.() ?? '';
    if (sel.trim()) return;
    copyQuickResult(currentCalcResult?.copyText, calcCopyEl, calcTipEl);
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
    copyQuickResult(text, translateCopyEl, translateCopyTipEl);
  });

  // Hito 2: Smart OCR (Imagen 4)
  ocrTriggerBtnEl?.addEventListener('click', () => {
    window.notch?.ocr?.start?.();
  });

  // Traducir: sobre la misma imagen, en su sitio (el traductor de siempre sigue con Tab)
  ocrTranslateBtnEl?.addEventListener('click', () => {
    ocrCardTranslate();
  });

  // Preguntar: la respuesta sale en la tarjeta y señala la línea de donde salió
  ocrAskBtnEl?.addEventListener('click', () => {
    ocrCardAsk();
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
      ocrCardAsk();
    }
  });

  ocrCopyBtnEl?.addEventListener('click', async () => {
    // las líneas que elegiste (o la traducción, si la estás viendo); si no, todo
    const text = ocrCardCopyText() || currentOcrText;
    const ok = await copyQuickResult(text, ocrCopyBtnEl, ocrCopyTipEl, window.notch?.ocr?.copy);
    if (ok && currentMode === 'ocr' && text === currentOcrText && ocrStatusEl) {
      ocrStatusEl.textContent = 'Texto copiado';
    }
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
  $('quick-explain')?.addEventListener('click', () => {
    if (!isWorking) void submitQuery('explain');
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
    quickProvider = 'auto';
    syncProviderSelect();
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
    const resumed = detachedRun && !restored && !data?.prompt && !data?.ocr && data?.mode !== 'ocr';

    if (data?.mode === 'ocr' || data?.ocr) {
      updateModelBadge();
      // elegido en la pantalla de «Copiar texto»: Traducir o Preguntar siguen en la tarjeta (vista completa)
      applyOcrPayload(data.ocr || {});
    } else if (restored) {
      quickProvider = restored.selection || 'auto';
      queryRoute = restored.route;
      syncProviderSelect();
      if (askUndo) askUndo.setValueProgrammatic(restored.prompt || '', { reset: true });
      else if (inputEl) inputEl.value = restored.prompt || '';
      setAnswer(restored.error ? '' : (restored.text || ''), {
        label: PROVIDER_LABELS[restored.route?.provider], rich: true,
      });
      renderQuickProgress(restored.route ? [restored.route] : []);
      if (responseWrapEl) responseWrapEl.hidden = !answerText.trim();
      const island = $('island');
      if (island && responseWrapEl && !responseWrapEl.hidden) island.dataset.aiExpanded = 'true';
      updateModelBadge();
      if (restored.error) showQuickError(restored.error);
      syncQuickInput();
      setQuickPhase(restored.error ? 'error' : 'done');
      syncActionButtons(!restored.error);
    } else if (resumed) {
      resumeRun();
    } else {
      const nextVal = data?.prompt || '';
      if (askUndo) askUndo.setValueProgrammatic(nextVal, { reset: true, selectAll: !data?.prompt });
      else if (inputEl) inputEl.value = nextVal;

      updateModelBadge();
      syncQuickInput();
      // La abriste para preguntar: el modelo se va cargando, cuando ya terminó la animación de abrir.
      clearTimeout(openingTimer);
      openingTimer = setTimeout(() => {
        if (state.aiQuickOpen && !isWorking && currentMode !== 'ocr' && asksLocal()) announceOpening(true);
      }, 350);
    }
    const islandEl = $('island');
    if (islandEl && islandEl.scrollTop) islandEl.scrollTop = 0;
    animateQuick(quickViewEl.querySelector('.ai-input-head'), 'header');
    if (currentMode !== 'ocr') animateQuick(currentMode === 'translate' ? translatePaneEl : askPaneEl, 'editor');
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => { if (state.aiQuickOpen && currentMode === 'ask') syncQuickInput(); });
    }
    clearTimeout(resyncHeightTimer);
    resyncHeightTimer = setTimeout(() => {
      resyncHeightTimer = null;
      if (state.aiQuickOpen && currentMode === 'ask') syncQuickInput();
    }, 280);
    const openedWith = inputEl?.value || '';
    if (currentMode === 'ask') {
      // la tarjeta tarda un poco en poder recibir el teclado: se insiste hasta que lo tenga
      focusKeeper?.hold({ takeover: true, onReady: () => {
        if (islandEl && islandEl.scrollTop) islandEl.scrollTop = 0;
        const length = inputEl.value.length;
        if (data?.prompt) inputEl.setSelectionRange(length, length);
        else if (inputEl.value === openedWith) inputEl.select(); // si ya escribiste algo, no se marca
      } });
    }
    clearTimeout(focusTimer);
    focusTimer = setTimeout(() => {
      focusTimer = null;
      if (!state.aiQuickOpen || state.shape !== 'ai-input' || currentMode !== 'ocr') return;
      if (ocrAskInputEl && !ocrAskInputEl.disabled) ocrAskInputEl.focus({ preventScroll: true });
    }, 60);
  });

  // Escuchar cierre desde el proceso principal
  window.notch.aiQuick.onHide(() => {
    detachRun();
    state.aiQuickOpen = false;
    focusKeeper?.stop();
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
          if (!isWorking && statusEl && statusTextEl?.textContent === CAPTURE_ERROR) statusEl.hidden = true;
          syncAskContainerHeight();
        } else if (!isWorking) {
          showQuickError(CAPTURE_ERROR);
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
        syncQuickInput({ forceMeasure: true });
      }
    });
    widthObserver.observe(inputEl);
  }
  const settleComposer = () => {
    if (state.aiQuickOpen && state.shape === 'ai-input' && currentMode === 'ask') {
      syncQuickInput({ forceMeasure: true });
    }
  };
  $('island')?.addEventListener('island-morph-end', settleComposer);
  $('island')?.addEventListener('transitionend', (e) => {
    if (e.propertyName === 'width') settleComposer();
  });

  // Teclado en el input
  if (inputEl) {
    focusKeeper = createFocusKeeper(inputEl, {
      open: () => state.aiQuickOpen && state.shape === 'ai-input',
      wanted: () => state.aiQuickOpen && state.shape === 'ai-input' && currentMode === 'ask',
      onEscape: () => closeQuick(),
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeQuick();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        if (currentCalcResult && !e.ctrlKey && !e.metaKey) {
          copyQuickResult(currentCalcResult.copyText, calcCopyEl, calcTipEl);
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
      if (isWorking || copyBtnEl.disabled || !answerText.trim()) return;
      copyQuickResult(answerText, copyBtnEl);
    });
  }

  // Botón pegar en la app anterior
  if (pasteBtnEl) {
    pasteBtnEl.addEventListener('click', () => {
      if (isWorking || pasteBtnEl.disabled || !answerText.trim()) return;
      window.notch.aiQuick.pasteToApp(answerText);
      state.aiQuickOpen = false;
      updateShape();
      resetQueryUI();
      showPasteHandoff();
    });
  }

  // (también la respuesta que sale en la tarjeta de Leer pantalla: la estás viendo, no hace falta avisarla)
  setQuickAnswers({ open: openQuickAnswer, showing: group => ocrCardShowing(group) || (isWorking ? !queryGroup || queryGroup === group : [...quickReplies.values()].some(reply => reply.group === group)) });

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
      if (!detachedRun.computer || window.MICHI_REAL) { // el aviso lo da la isla (ia-fondo.js); aquí se guarda para retomarla si la abres
        detachedRun.replies.set(msg.provider || 'assistant', msg);
        if (busy === false) detachedRun = null;
        return;
      }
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
        provider: (textReply || errorReply)?.provider || finished.provider,
        title: errorMessage ? 'No se pudo completar' : 'Listo en tu equipo',
        detail: clipped,
        actionLabel: errorMessage ? 'Ver detalle' : 'Ver respuesta',
        durationMs: errorMessage ? 9000 : 6000,
        onAction: () => {
          pendingRestoreResult = {
            at: Date.now(),
            prompt: finished.prompt,
            selection: finished.selection,
            route: textReply || errorReply,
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
    if (!queryGroup || msg.group !== queryGroup) return;

    if (quickProvider !== 'both' && (queryRoute?.provider !== msg.provider || queryRoute?.model !== msg.model)) {
      queryRoute = msg;
      updateModelBadge();
    }

    const firstResponse = responseWrapEl?.hidden;
    quickReplies.set(msg.provider || 'assistant', msg);
    const replies = [...quickReplies.values()];
    const hasResponseText = replies.some(reply => Boolean(reply.text && reply.text.trim()));
    const step = msg.activity || msg.steps?.at(-1) || (hasResponseText ? 'Escribiendo la respuesta…' : 'Preparando la respuesta…');
    const status = quickProvider === 'both' && PROVIDER_LABELS[msg.provider] ? `${PROVIDER_LABELS[msg.provider]} · ${step}` : step;
    if (statusTextEl) setText(statusTextEl, status);
    renderQuickProgress(replies);
    if (hasResponseText && quickViewEl?.dataset.phase !== 'writing') setQuickPhase('writing');

    if (hasResponseText) {
      renderQuickAnswer(replies);
      if (responseWrapEl) responseWrapEl.hidden = false;
      syncActionButtons(false);
      if (firstResponse) animateQuick(responseWrapEl, 'result');
      const island = $('island');
      if (island) island.dataset.aiExpanded = 'true';
      syncAskContainerHeight();
    } else {
      setAnswer('');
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
  const provider = activeQuickProvider();
  state.quickProvider = provider;
  const textOnly = selectedProvider() === 'chatgpt' || provider === 'local';
  // la captura la reciben Gemini, Claude y ChatGPT; la IA del equipo mira la pantalla con «¿Qué es esto?»
  if (attachBtnEl) attachBtnEl.hidden = provider === 'local';
  if (screenPreviewWrapEl && attachedScreenData) screenPreviewWrapEl.hidden = provider === 'local';
  const computer = $('quick-computer');
  if (computer) {
    const supported = provider !== 'local' && (quickProvider === 'auto' || provider === 'claude' || (provider === 'gemini' && state.settings.geminiCli !== 'gemini'));
    computer.disabled = !supported;
    const label = computer.closest('label');
    if (label) {
      label.hidden = textOnly;
      label.title = supported ? 'Usa tu computador cuando lo pidas. Detén el control con Ctrl+Alt+Esc.'
        : 'Elige Antigravity o Claude para usar el computador.';
    }
  }
  if (quickViewEl) quickViewEl.dataset.provider = provider;
  const islandEl = $('island');
  const stageEl = $('stage');
  if (islandEl) islandEl.dataset.quickProvider = provider;
  if (stageEl) stageEl.dataset.quickProvider = provider;
  if (modelBadgeEl) {
    let label = '';
    if (currentMode === 'ask') {
      if (provider === 'both') label = PROVIDER_LABELS.both;
      else if (provider === 'chatgpt') label = state.chat?.account ? 'ChatGPT' : 'Codex';
      else if (provider === 'local') label = 'Qwen';
      else if (queryRoute?.model) label = modelLabel(provider, queryRoute.model);
      else if (quickProvider === 'claude') label = modelLabel(provider, state.settings.claudeModel || 'sonnet');
      else if (quickProvider === 'gemini') label = modelLabel(provider, state.settings.geminiModel) || 'Gemini';
    }
    modelBadgeEl.textContent = label;
    modelBadgeEl.title = queryRoute?.model || '';
    modelBadgeEl.hidden = !label;
  }
  if (state.aiQuickOpen) {
    syncQuickAiLight(provider, quickViewEl?.dataset.phase || (isWorking ? 'working' : 'idle'));
  }
}

function syncActionButtons(show = false) {
  const hasText = Boolean(answerText.trim());
  const enabled = Boolean(show && hasText && !isWorking);
  if (actionsEl) actionsEl.hidden = !enabled;
  if (copyBtnEl) copyBtnEl.disabled = !enabled;
  if (pasteBtnEl) pasteBtnEl.disabled = !enabled;
}

function resetQueryUI() {
  cancelAskHeightRaf();
  lastQuickHeight = '';
  lastQuickInputVal = null;
  lastQuickInputHeight = '';
  lastHasInput = null;
  lastSubmitState = '';
  for (const button of copyFeedback.keys()) clearCopyFeedback(button);
  queryGeneration++;
  queryRoute = null;
  translateGeneration++;
  clearTimeout(translateDebounceTimer);
  translateDebounceTimer = null;
  clearTimeout(resyncHeightTimer);
  resyncHeightTimer = null;
  setTranslating(false);
  window.notch?.aiQuick?.cancelTranslate?.();
  queryGroup = null;
  quickReplies.clear();
  renderQuickProgress([]);
  clearTimeout(focusTimer);
  focusTimer = null;
  if (!state.aiQuickOpen && quickViewEl?.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  currentCalcResult = null;
  lastDetectedCode = null;
  currentOcrData = null;
  currentOcrText = '';
  hideOcrCard();
  if ($('island')) delete $('island').dataset.ocrSize;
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
  setAnswer('');
  const retry = $('ai-quick-retry');
  if (retry) retry.hidden = true;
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
    syncQuickAiLight(activeQuickProvider(), 'idle');
  }
}

/** Se cierra a media respuesta: sigue de fondo y la isla lo cuenta (ia-fondo.js). Se detiene con su botón. */
function detachRun() {
  if (!isWorking) return;
  detachedRun = {
    group: queryGroup,
    generation: queryGeneration,
    computer: queryComputer,
    provider: activeQuickProvider(),
    selection: quickProvider,
    prompt: queryPrompt || inputEl?.value || '',
    replies: new Map(quickReplies),
    expectingUserGroup: !queryGroup,
  };
}

/** Vuelves a abrirla y aún está respondiendo: sigue donde iba, con lo que lleve escrito. */
function resumeRun() {
  const run = detachedRun;
  detachedRun = null;
  isWorking = true;
  queryGroup = run.group;
  queryComputer = run.computer;
  queryPrompt = run.prompt;
  queryTask = 'ask';
  quickProvider = run.selection || 'auto';
  const replies = [...run.replies.values()];
  queryRoute = replies.at(-1) || null;
  quickReplies.clear();
  for (const [key, reply] of run.replies) quickReplies.set(key, reply);
  syncProviderSelect();
  if (askUndo) askUndo.setValueProgrammatic(run.prompt, { reset: true });
  else if (inputEl) inputEl.value = run.prompt;
  updateModelBadge();
  const written = replies.some(reply => reply.text?.trim());
  if (written) renderQuickAnswer(replies);
  if (responseWrapEl) responseWrapEl.hidden = !written;
  if (written && $('island')) $('island').dataset.aiExpanded = 'true';
  if (statusEl) statusEl.hidden = false;
  if (statusTextEl) setText(statusTextEl, written ? 'Escribiendo la respuesta…' : 'Preparando la respuesta…');
  if (cancelBtnEl) cancelBtnEl.hidden = false;
  renderQuickProgress(replies);
  setQuickPhase(written ? 'writing' : 'working');
  testLight('aiWorking');
  syncQuickInput();
}

/** Abre la IA rápida con una respuesta que llegó mientras estaba cerrada. */
function openQuickAnswer(run) {
  const replies = [...run.replies.values()];
  if (run.phase === 'ready' || run.phase === 'error') {
    pendingRestoreResult = {
      at: Date.now(),
      prompt: run.request?.prompt || run.prompt,
      selection: run.request?.selection || 'auto',
      route: replies.find(reply => reply.text?.trim()) || replies[0],
      text: replies.map(reply => reply.text || '').filter(Boolean).join('\n\n'),
      error: run.phase === 'error' ? run.text : null,
    };
  }
  window.notch.aiQuick.open?.();
}

function closeQuick() {
  pendingRestoreResult = null;
  clearComputerOutcome();
  detachRun();
  window.notch.aiQuick.close();
  state.aiQuickOpen = false;
  updateShape();
  resetQueryUI();
}

async function submitQuery(quickTask = 'ask') {
  if (isWorking) return;
  const explain = quickTask === 'explain';
  const rawText = inputEl ? (inputEl.value || '').trim() : '';
  let text = rawText;
  if (!text && !explain) return;
  stopTyping();
  const computer = $('quick-computer');
  const attached = quickTask === 'ask' && activeQuickProvider() !== 'local' ? attachedScreenData : null;
  const useComputer = quickTask === 'ask' && Boolean(computer?.checked && !computer.disabled)
    && ((quickProvider !== 'auto' && !attached) || asksToUseComputer(rawText, Boolean(attached)));
  queryComputer = useComputer;
  const image = useComputer ? null : attached; // «Pantalla»: la captura de la miniatura va con la pregunta
  queryTask = quickTask;
  queryPrompt = explain ? rawText || '¿Qué es esto?' : rawText;
  queryRoute = null;
  detachedRun = null;
  pendingRestoreResult = null;
  clearComputerOutcome();
  queryGroup = null;
  quickReplies.clear();
  renderQuickProgress([]);
  setAnswer('');
  if (responseWrapEl) responseWrapEl.hidden = true;
  // una consulta nueva: la tarjeta vuelve a su tamaño (sin el hueco de la respuesta anterior)
  if ($('island')) delete $('island').dataset.aiExpanded;
  syncAskContainerHeight();

  if (!explain && includeApp && currentActiveApp && currentActiveApp.appName) {
    text = `[Contexto: usuario usando ${currentActiveApp.appName}${currentActiveApp.title ? ` - "${currentActiveApp.title}"` : ''}]\n${text}`;
  }

  isWorking = true;
  syncActionButtons(false);
  const generation = ++queryGeneration;
  if (statusEl) statusEl.hidden = false;
  if (cancelBtnEl) cancelBtnEl.hidden = false;
  const retry = $('ai-quick-retry');
  if (retry) retry.hidden = true;
  if (statusTextEl) setText(statusTextEl, explain || image ? 'Mirando tu pantalla…'
    : quickProvider === 'auto' ? 'Eligiendo modelo…' : `Conectando con ${PROVIDER_LABELS[quickProvider]}…`);
  updateModelBadge();
  setQuickPhase('working');
  animateQuick(statusEl);
  testLight('aiWorking');

  const options = {
    provider: quickProvider,
    claudeModel: state.settings.claudeModel,
    geminiModel: state.settings.geminiModel,
    geminiCli: state.settings.geminiCli,
    computer: useComputer,
    quickTask,
    ...(image ? { image } : {}),
  };
  setQuickAnswers({ request: { prompt: queryPrompt, selection: quickProvider, text, options } });
  try {
    const res = await window.notch.chat.send(text, options);
    if (!state.aiQuickOpen) {
      if (!res?.ok && detachedRun?.generation === generation) { detachedRun = null; quickRequestFailed(res?.error === 'busy' ? 'Hay otra consulta en curso.' : res?.error); }
      return;
    }
    if (generation !== queryGeneration) return;
    if (!res || !res.ok) {
      const message = { busy: 'Hay otra consulta en curso. Espera a que termine o detenla antes de reintentar.',
        'too-long': 'Acorta la consulta antes de enviarla.', empty: 'Escribe una consulta para continuar.' }[res?.error];
      finishWorking(false, message || res?.error || 'No se pudo iniciar la consulta.');
    }
  } catch (err) {
    if (generation !== queryGeneration || !state.aiQuickOpen) return;
    finishWorking(false, err.message);
  }
}

function showQuickError(errorMessage) {
  if (statusEl) statusEl.hidden = false;
  if (cancelBtnEl) cancelBtnEl.hidden = true;
  if (statusTextEl) setText(statusTextEl, String(errorMessage || ''));
  if (statusEl) statusEl.title = [...quickReplies.values()].find(reply => reply.errorDetail)?.errorDetail || '';
}

function finishWorking(cancelled = false, errorMessage = null) {
  isWorking = false;
  if (statusEl) statusEl.hidden = true;
  if (errorMessage) showQuickError(errorMessage);
  const retry = $('ai-quick-retry');
  // Usando tu PC solo se repite si no alcanzó a hacer nada: una acción a medias no se hace dos veces
  const acted = queryComputer && [...quickReplies.values()].some(reply => (reply.steps || []).some(step => /herramienta/.test(step)));
  if (retry) retry.hidden = !errorMessage || acted || !queryPrompt;
  stopLightByName('aiWorking');
  if (answerText.trim() && quickReplies.size) renderQuickAnswer([...quickReplies.values()], true);
  setQuickPhase(cancelled ? 'cancelled' : errorMessage ? 'error' : 'done');

  if (!answerText.trim()) {
    if (responseWrapEl) responseWrapEl.hidden = true;
    const island = $('island');
    if (island) delete island.dataset.aiExpanded;
  }
  syncActionButtons(true);
  if (answerText.trim() && !errorMessage && !cancelled) animateQuick(actionsEl, 'action');
}
