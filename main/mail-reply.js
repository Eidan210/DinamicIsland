// =============================================================================
//  main/mail-reply.js — Responder un correo desde su aviso en la isla (Premium)
// -----------------------------------------------------------------------------
//  Necesita una cuenta de Outlook o Google conectada en la Casa con el permiso
//  de correo (main/calendar-accounts.js). En dos pasos, para no responder al
//  correo equivocado:
//    1. prepare(id): busca el correo del aviso y devuelve a quién y con qué
//       asunto se respondería. La isla lo enseña antes de escribir.
//    2. send(token, texto): manda la respuesta a ese correo y a nadie más.
//  No se guarda nada del correo: el destino vive 10 minutos en memoria.
// =============================================================================

'use strict';

const crypto = require('node:crypto');
const core = require('./mail-reply-core');

const TARGET_TTL_MS = 10 * 60 * 1000;
const targets = new Map(); // token → { accountId, provider, message, noticeId, expires }

function isPremium() {
  try { return require('./edition').isPremiumEdition() === true; } catch { return false; }
}

const accountsModule = () => require('./calendar-accounts');

/** Cuenta con permiso de correo para el aviso, prefiriendo el mismo proveedor. */
function accountFor(notice) {
  const provider = core.mailProviderFor(notice);
  if (!provider || !isPremium()) return null;
  let list = [];
  try { list = accountsModule().mailAccounts(); } catch {}
  return list.find((account) => account.provider === provider) || null;
}

/** ¿El aviso puede mostrar «Responder»? */
function canReplyTo(notice) {
  return Boolean(accountFor(notice));
}

function prune(now = Date.now()) {
  for (const [token, target] of targets) if (target.expires <= now) targets.delete(token);
}

async function findMessage(account, notice) {
  const request = (url, options) => accountsModule().mailRequest(account.id, url, options);
  if (account.provider === 'microsoft') {
    const json = await request(core.graphSearchUrl(notice.title));
    const candidates = (Array.isArray(json?.value) ? json.value : []).map(core.fromGraphMessage).filter(Boolean);
    return core.pickMessage(candidates, notice);
  }
  const list = await request(core.gmailSearchUrl(notice.title));
  const ids = (Array.isArray(list?.messages) ? list.messages : []).slice(0, 8).map((item) => item?.id).filter((id) => typeof id === 'string');
  const candidates = [];
  for (const id of ids) candidates.push(core.fromGmailMessage(await request(core.gmailMessageUrl(id))));
  return core.pickMessage(candidates.filter(Boolean), notice);
}

/** Paso 1: busca el correo del aviso. Devuelve { ok, token, to, subject } o { ok:false, error }. */
async function prepare(noticeId) {
  if (!isPremium()) return { ok: false, error: 'Responder correos es parte de Michi Premium.' };
  const notice = require('./notices').getNotices().find((item) => item.id === noticeId);
  if (!notice) return { ok: false, error: 'Ese aviso ya no está.' };
  const account = accountFor(notice);
  if (!account) return { ok: false, error: 'Permite responder correos en la Casa, sección Avisos.' };
  try {
    const message = await findMessage(account, notice);
    if (!message) return { ok: false, error: 'No encontré ese correo en tu bandeja. Ábrelo en la app para responder.' };
    prune();
    const token = crypto.randomBytes(18).toString('base64url');
    targets.set(token, { accountId: account.id, provider: account.provider, message, noticeId, expires: Date.now() + TARGET_TTL_MS });
    return {
      ok: true,
      token,
      to: message.fromName ? `${message.fromName} <${message.fromAddress}>` : message.fromAddress,
      subject: core.replySubject(message.subject || ''),
      from: account.email,
    };
  } catch (err) {
    return { ok: false, error: err.message || 'No se pudo buscar el correo.' };
  }
}

/** Paso 2: manda la respuesta al correo que se enseñó en el paso 1. */
async function send(token, text) {
  if (!isPremium()) return { ok: false, error: 'Responder correos es parte de Michi Premium.' };
  prune();
  const target = typeof token === 'string' ? targets.get(token) : null;
  if (!target) return { ok: false, error: 'Pasó demasiado tiempo. Toca Responder otra vez.' };
  const { text: body, error } = core.validateReplyText(text);
  if (error) return { ok: false, error };
  targets.delete(token); // un destino, una respuesta
  const request = (url, options) => accountsModule().mailRequest(target.accountId, url, options);
  try {
    if (target.provider === 'microsoft') {
      await request(core.graphReplyUrl(target.message.id), { method: 'POST', body: { comment: body } });
    } else {
      await request(`${core.GMAIL}/messages/send`, { method: 'POST', body: core.buildGmailReply(target.message, body) });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message || 'No se pudo enviar la respuesta.' };
  }
}

function cancel(token) {
  targets.delete(token);
}

module.exports = { canReplyTo, prepare, send, cancel };
