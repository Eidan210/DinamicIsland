// =============================================================================
//  main/plus/quick-reply.js — Respuesta rápida a avisos de chat (Premium)
// -----------------------------------------------------------------------------
//  En un aviso de WhatsApp, Discord, Telegram… (o del teléfono), «Borrador»
//  pide a Qwen3, en este PC, una respuesta corta. Tú la editas y «Copiar y
//  abrir» la deja en el portapapeles y abre la app: la pegas y la envías tú.
//  Michi nunca envía el mensaje ni lo pega en el chat. La lógica, en
//  quick-reply-core.js.
// =============================================================================

'use strict';

const core = require('./quick-reply-core');

const DRAFT_TIMEOUT_MS = 15000;
const MAX_COPY = 2000;

let deps = null;
function defaultDeps() {
  return {
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    settings: () => require('../state').state.settings || {},
    notices: () => require('../notices').getNotices(),
    localAi: () => require('../local-ai').getLocalAi(),
    writeClipboard: (text) => require('electron').clipboard.writeText(String(text)),
    openApp: (appId) => require('../windows-notifications').openNotificationApp(appId),
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let draftRun = 0;
let controller = null;

/** La app a la que se contesta: la del teléfono o la de chat del PC. */
function appFor(notice) {
  if (!notice) return '';
  if (notice.fromPhone) return notice.phoneApp || 'tu teléfono';
  return core.chatAppOf(notice);
}

/** ¿El aviso puede mostrar «Borrador»? */
function canDraft(notice) {
  if (!d().premium() || d().settings().quickReplyDrafts === false || !notice) return false;
  if (notice.fromPhone) return Boolean(notice.phoneApp) || Boolean(String(notice.text || '').trim());
  return Boolean(core.chatAppOf(notice));
}

function findNotice(noticeId) {
  return d().notices().find((item) => item.id === noticeId) || null;
}

function aiReady() {
  if (d().settings().quickReplyAi === false) return false;
  try { return d().localAi().textReady() === true; } catch { return false; }
}

/** Propone un borrador. Devuelve { ok, draft, chips, app, ai, note } o { ok:false, error }. */
async function draft(noticeId, { variant = 'auto' } = {}) {
  if (!d().premium()) return { ok: false, error: 'La respuesta rápida es parte de Michi Premium.' };
  const notice = findNotice(noticeId);
  if (!notice) return { ok: false, error: 'Ese aviso ya no está.' };
  if (!canDraft(notice)) return { ok: false, error: 'Este aviso no es de una app de chat.' };
  const app = appFor(notice);
  const lines = core.conversationLines(d().notices(), notice);
  const chips = core.quickChips(lines[lines.length - 1] || notice.text);
  // Para un aviso del teléfono se abre Enlace Móvil (o el puente que sea), no la app del teléfono.
  const openLabel = notice.fromPhone ? notice.phoneBridge || 'Enlace Móvil' : app;
  const base = { ok: true, app, openLabel, sender: notice.title, chips, canOpen: notice.canOpen === true };
  if (!aiReady()) {
    const note = d().settings().quickReplyAi === false
      ? 'Elige una respuesta rápida o escribe la tuya.'
      : 'Para que Michi escriba el borrador, descarga Qwen3 en la Casa (Funciones Premium).';
    return { ...base, draft: '', ai: false, note };
  }

  const mine = ++draftRun;
  controller?.abort();
  controller = new AbortController();
  const timer = setTimeout(() => controller?.abort(), DRAFT_TIMEOUT_MS);
  try {
    const messages = core.buildDraftRequest({ sender: notice.title, app, lines, variant: ['auto', 'short', 'formal'].includes(variant) ? variant : 'auto' });
    const output = await d().localAi().complete(messages, controller.signal, { maxTokens: 160, temperature: variant === 'auto' ? 0.7 : 0.5 });
    if (mine !== draftRun) return { ok: false, cancelled: true };
    const text = core.cleanDraft(output);
    if (!text) return { ...base, draft: '', ai: false, note: 'Michi no supo qué proponer. Elige una respuesta rápida o escribe la tuya.' };
    return { ...base, draft: text, ai: true };
  } catch {
    if (mine !== draftRun) return { ok: false, cancelled: true };
    return { ...base, draft: '', ai: false, note: 'Qwen3 tardó demasiado. Elige una respuesta rápida o escribe la tuya.' };
  } finally {
    clearTimeout(timer);
  }
}

function cancel() {
  draftRun += 1;
  controller?.abort();
  controller = null;
}

/** Copia el texto y abre la app del aviso. No envía ni pega nada. */
function copyAndOpen(noticeId, text) {
  if (!d().premium()) return { ok: false, error: 'La respuesta rápida es parte de Michi Premium.' };
  const value = String(text || '').trim().slice(0, MAX_COPY);
  if (!value) return { ok: false, error: 'Escribe la respuesta primero.' };
  const notice = findNotice(noticeId);
  if (!notice) return { ok: false, error: 'Ese aviso ya no está.' };
  try { d().writeClipboard(value); } catch { return { ok: false, error: 'No se pudo copiar el texto.' }; }
  let opened = false;
  if (notice.canOpen && notice.appId) {
    try { opened = d().openApp(notice.appId)?.ok === true; } catch { opened = false; }
  }
  const bridge = notice.fromPhone ? notice.phoneBridge || 'Enlace Móvil' : '';
  return { ok: true, copied: true, opened, app: appFor(notice), bridge };
}

function configureForTests(overrides) {
  cancel();
  deps = overrides ? { ...defaultDeps(), ...overrides } : null;
}

module.exports = { canDraft, appFor, draft, cancel, copyAndOpen, configureForTests };
