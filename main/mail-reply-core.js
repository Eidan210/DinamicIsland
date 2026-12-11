// =============================================================================
//  main/mail-reply-core.js — Piezas puras para responder correos desde un aviso
// -----------------------------------------------------------------------------
//  Sin Electron ni red. Un aviso de Windows de Outlook, Correo o Gmail trae el
//  remitente (título) y el asunto o un trozo del mensaje (texto). Con eso:
//    • se busca el correo en la bandeja (Microsoft Graph o Gmail),
//    • se elige el que mejor encaja (reciente y con las mismas palabras),
//    • y se arma la respuesta. En Gmail, un mensaje RFC 2822 sin saltos de
//      línea colados en las cabeceras.
// =============================================================================

'use strict';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const MAX_REPLY = 5000;
const RECENT_MS = 3 * 60 * 60 * 1000; // el correo llegó hace menos de 3 horas

const MAIL_APP = /outlook|windowscommunicationsapps|windowslive\.mail|\bmail\b|correo|gmail|thunderbird/i;

/** ¿El aviso viene de una app de correo? Devuelve 'microsoft', 'google' o ''. */
function mailProviderFor({ appId = '', appName = '', text = '' } = {}) {
  const who = `${appId} ${appName}`;
  if (/gmail/i.test(who) || /mail\.google\.com/i.test(text)) return 'google';
  if (MAIL_APP.test(who)) return 'microsoft';
  return '';
}

const clean = (value, max = 200) => String(value || '').replace(/[\r\n"\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function words(value) {
  return new Set(String(value || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9ñ@.]+/i)
    .filter((word) => word.length >= 3));
}

function graphSearchUrl(sender) {
  const url = new URL(`${GRAPH}/me/mailFolders/inbox/messages`);
  url.searchParams.set('$search', `"from:${clean(sender, 120)}"`);
  url.searchParams.set('$top', '10');
  url.searchParams.set('$select', 'id,subject,from,receivedDateTime,bodyPreview,conversationId');
  return url.toString();
}

function fromGraphMessage(item) {
  if (!item || typeof item.id !== 'string') return null;
  return {
    id: item.id,
    threadId: String(item.conversationId || ''),
    subject: String(item.subject || ''),
    preview: String(item.bodyPreview || ''),
    fromName: String(item.from?.emailAddress?.name || ''),
    fromAddress: String(item.from?.emailAddress?.address || ''),
    receivedMs: Date.parse(item.receivedDateTime || '') || 0,
  };
}

function gmailSearchUrl(sender) {
  const url = new URL(`${GMAIL}/messages`);
  url.searchParams.set('q', `in:inbox newer_than:1d from:"${clean(sender, 120)}"`);
  url.searchParams.set('maxResults', '8');
  return url.toString();
}

function gmailMessageUrl(id) {
  const url = new URL(`${GMAIL}/messages/${encodeURIComponent(id)}`);
  url.searchParams.set('format', 'metadata');
  for (const header of ['From', 'Subject', 'Message-ID', 'References', 'Reply-To']) url.searchParams.append('metadataHeaders', header);
  return url.toString();
}

/** «Ana Pérez <ana@example.com>» → { name, address } */
function parseAddress(value) {
  const text = String(value || '').trim();
  const match = /^(.*)<([^<>\s]+@[^<>\s]+)>\s*$/.exec(text);
  if (match) return { name: match[1].trim().replace(/^"|"$/g, '').trim(), address: match[2] };
  return /^[^\s@<>]+@[^\s@<>]+$/.test(text) ? { name: '', address: text } : { name: text, address: '' };
}

function fromGmailMessage(item) {
  if (!item || typeof item.id !== 'string') return null;
  const headers = Object.fromEntries((item.payload?.headers || []).map((header) => [String(header.name).toLowerCase(), String(header.value || '')]));
  const from = parseAddress(headers['reply-to'] || headers.from);
  const sender = parseAddress(headers.from);
  return {
    id: item.id,
    threadId: String(item.threadId || ''),
    subject: headers.subject || '',
    preview: String(item.snippet || ''),
    fromName: sender.name,
    fromAddress: from.address,
    messageId: headers['message-id'] || '',
    references: headers.references || '',
    receivedMs: Number(item.internalDate) || 0,
  };
}

/**
 * Elige el correo que corresponde al aviso: del mismo remitente, reciente y con
 * palabras del aviso en el asunto o el inicio. Si nada encaja bien, null.
 */
function pickMessage(candidates, notice, now = Date.now()) {
  const noticeWords = words(notice?.text);
  const senderWords = words(notice?.title);
  let best = null;
  for (const message of Array.isArray(candidates) ? candidates : []) {
    if (!message || !message.fromAddress) continue;
    if (now - message.receivedMs > RECENT_MS || message.receivedMs - now > 5 * 60 * 1000) continue;
    const nameWords = words(`${message.fromName} ${message.fromAddress}`);
    const sameSender = [...senderWords].some((word) => nameWords.has(word));
    if (!sameSender) continue;
    const textWords = words(`${message.subject} ${message.preview}`);
    const shared = [...noticeWords].filter((word) => textWords.has(word)).length;
    const score = noticeWords.size ? shared / noticeWords.size : 0;
    if (noticeWords.size && score < 0.3) continue;
    const rank = score * 10 - (now - message.receivedMs) / RECENT_MS;
    if (!best || rank > best.rank) best = { rank, message };
  }
  return best ? best.message : null;
}

function validateReplyText(value) {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
  if (!text) return { error: 'Escribe la respuesta.' };
  if (text.length > MAX_REPLY) return { error: `La respuesta pasa de ${MAX_REPLY} caracteres.` };
  return { text };
}

const replySubject = (subject) => (/^\s*(re|rv|aw)\s*:/i.test(subject) ? subject : `Re: ${subject}`).replace(/[\r\n]+/g, ' ').trim();

/** Codifica una cabecera con caracteres fuera de ASCII (RFC 2047). */
function encodeHeader(value) {
  const text = String(value || '').replace(/[\r\n]+/g, ' ');
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

const headerSafe = (value) => String(value || '').replace(/[\r\n]+/g, ' ').trim();

/** Respuesta de Gmail lista para users.messages.send ({ raw, threadId }). */
function buildGmailReply(message, text) {
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+$/.test(message?.fromAddress || '')) throw new Error('El correo no tiene una dirección a la que responder.');
  const references = [headerSafe(message.references), headerSafe(message.messageId)].filter(Boolean).join(' ').slice(-1900);
  const lines = [
    `To: ${headerSafe(message.fromAddress)}`,
    `Subject: ${encodeHeader(replySubject(message.subject || ''))}`,
    ...(message.messageId ? [`In-Reply-To: ${headerSafe(message.messageId)}`] : []),
    ...(references ? [`References: ${references}`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(text.replace(/\n/g, '\r\n'), 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n'),
  ];
  return { raw: Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url'), threadId: message.threadId || undefined };
}

function graphReplyUrl(id) {
  return `${GRAPH}/me/messages/${encodeURIComponent(id)}/reply`;
}

module.exports = {
  GMAIL,
  MAX_REPLY,
  mailProviderFor,
  graphSearchUrl,
  fromGraphMessage,
  gmailSearchUrl,
  gmailMessageUrl,
  parseAddress,
  fromGmailMessage,
  pickMessage,
  validateReplyText,
  replySubject,
  encodeHeader,
  buildGmailReply,
  graphReplyUrl,
};
