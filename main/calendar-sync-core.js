// =============================================================================
//  main/calendar-sync-core.js — Piezas puras de la sincronización con Outlook y Google
// -----------------------------------------------------------------------------
//  Sin Electron ni red: inicio de sesión OAuth con PKCE, direcciones de las APIs
//  y conversión de eventos entre el formato de Microsoft Graph / Google Calendar
//  y el de la Agenda de Michi. main/calendar-accounts.js hace las llamadas.
// =============================================================================

'use strict';

const crypto = require('node:crypto');

const PROVIDERS = {
  microsoft: {
    label: 'Outlook',
    authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scopes: ['offline_access', 'User.Read', 'Calendars.ReadWrite'],
    // Solo si se permite responder correos desde los avisos.
    mailScopes: ['Mail.Read', 'Mail.Send'],
    api: 'https://graph.microsoft.com/v1.0',
  },
  google: {
    label: 'Google Calendar',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scopes: ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events'],
    mailScopes: ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send'],
    api: 'https://www.googleapis.com/calendar/v3',
    gmail: 'https://gmail.googleapis.com/gmail/v1/users/me',
    userInfo: 'https://openidconnect.googleapis.com/v1/userinfo',
  },
};

const WINDOW_PAST_DAYS = 31;
const WINDOW_FUTURE_DAYS = 62;
const MAX_TITLE = 255;

const base64url = (buffer) => Buffer.from(buffer).toString('base64url');

/** PKCE (RFC 7636): verificador aleatorio y su reto S256. */
function createPkce() {
  const verifier = base64url(crypto.randomBytes(48));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge, state: base64url(crypto.randomBytes(24)) };
}

/** Permisos que se piden: los del calendario y, si se pidió, los del correo. */
function scopesFor(provider, { mail = false } = {}) {
  const info = PROVIDERS[provider];
  return mail ? [...info.scopes, ...info.mailScopes] : [...info.scopes];
}

function buildAuthUrl(provider, { clientId, redirectUri, challenge, state, mail = false }) {
  const info = PROVIDERS[provider];
  if (!info) throw new Error('Proveedor desconocido');
  const url = new URL(info.authUrl);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', scopesFor(provider, { mail }).join(' '));
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  if (provider === 'google') {
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
  } else {
    url.searchParams.set('prompt', 'select_account');
  }
  return url.toString();
}

/** Cuerpo x-www-form-urlencoded para cambiar el código o renovar el token. */
function tokenRequestBody(provider, { clientId, clientSecret, code, verifier, redirectUri, refreshToken, mail = false }) {
  const body = new URLSearchParams({ client_id: clientId });
  if (refreshToken) {
    body.set('grant_type', 'refresh_token');
    body.set('refresh_token', refreshToken);
  } else {
    body.set('grant_type', 'authorization_code');
    body.set('code', code);
    body.set('code_verifier', verifier);
    body.set('redirect_uri', redirectUri);
  }
  if (provider === 'microsoft') body.set('scope', scopesFor('microsoft', { mail }).join(' '));
  // Google pide el «secreto» también a las apps de escritorio; para ellas no es secreto.
  if (provider === 'google' && clientSecret) body.set('client_secret', clientSecret);
  return body;
}

/** Guarda la respuesta del token con su caducidad absoluta (1 minuto de margen). */
function tokensFrom(response, previous = {}, now = Date.now()) {
  if (!response || typeof response.access_token !== 'string') throw new Error('Respuesta de token no válida');
  const seconds = Number(response.expires_in) || 3600;
  return {
    accessToken: response.access_token,
    refreshToken: typeof response.refresh_token === 'string' ? response.refresh_token : previous.refreshToken || '',
    expiresAt: now + Math.max(60, seconds - 60) * 1000,
  };
}

// -----------------------------------------------------------------------------
// Fechas
// -----------------------------------------------------------------------------

const pad2 = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const localTime = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

function syncWindow(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - WINDOW_PAST_DAYS);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + WINDOW_FUTURE_DAYS);
  return { start, end };
}

function dateFromParts(dateStr) {
  const match = DATE.exec(dateStr || '');
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return localDate(date) === dateStr ? date : null;
}

/** Fecha local + hora local de la Agenda → Date. */
function localDateTime(dateStr, timeStr) {
  const day = dateFromParts(dateStr);
  const match = TIME.exec(timeStr || '');
  if (!day || !match) return null;
  day.setHours(Number(match[1]), Number(match[2]), 0, 0);
  return day;
}

/** Graph devuelve «2026-12-11T15:00:00.0000000» en UTC cuando lo pedimos así. */
function graphUtc(value) {
  if (typeof value !== 'string' || !value) return null;
  const iso = /[zZ]|[+-]\d{2}:\d{2}$/.test(value) ? value : `${value.replace(/\.\d+$/, '')}Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function occurrence({ provider, accountId, remoteId, title, location, joinUrl, start, end, allDay, etag, changedAt }) {
  const startDate = allDay ? dateFromParts(start) : start;
  const endDate = allDay ? dateFromParts(end) : end;
  if (!startDate || !endDate) return null;
  const startMs = startDate.getTime();
  const endMs = Math.max(startMs, endDate.getTime());
  return {
    id: `${provider}:${accountId}:${remoteId}`,
    uid: `${provider}:${remoteId}`,
    title: String(title || '(Sin título)').slice(0, MAX_TITLE),
    // Premium · calendario en la isla: el enlace de la videollamada (Meet, Teams…)
    description: /^https:\/\/\S+$/.test(String(joinUrl || '')) ? String(joinUrl).slice(0, 500) : '',
    location: String(location || '').slice(0, 255),
    date: localDate(startDate),
    time: allDay ? 'Todo el día' : localTime(startDate),
    endTime: allDay ? '' : localTime(new Date(endMs)),
    allDay: Boolean(allDay),
    startMs,
    endMs,
    source: provider === 'microsoft' ? 'outlook' : 'google',
    accountId,
    remoteId,
    etag: etag || '',
    changedAt: Number(changedAt) || 0,
    editable: true,
  };
}

// -----------------------------------------------------------------------------
// Microsoft Graph
// -----------------------------------------------------------------------------

function graphDeltaUrl(now = new Date()) {
  const { start, end } = syncWindow(now);
  const url = new URL(`${PROVIDERS.microsoft.api}/me/calendarView/delta`);
  url.searchParams.set('startDateTime', start.toISOString());
  url.searchParams.set('endDateTime', end.toISOString());
  return url.toString();
}

/** Un evento de Graph → ocurrencia de la Agenda (o null si se borró o está cancelado). */
function fromGraph(item, accountId) {
  if (!item || typeof item.id !== 'string' || item['@removed'] || item.isCancelled) return null;
  const allDay = item.isAllDay === true;
  const start = allDay ? String(item.start?.dateTime || '').slice(0, 10) : graphUtc(item.start?.dateTime);
  const end = allDay ? String(item.end?.dateTime || '').slice(0, 10) : graphUtc(item.end?.dateTime);
  // En Graph el fin de un evento de todo el día es el día siguiente (exclusivo).
  const lastDay = allDay && dateFromParts(end) ? localDate(new Date(dateFromParts(end).getTime() - 1)) : end;
  return occurrence({
    provider: 'microsoft', accountId, remoteId: item.id, title: item.subject,
    location: item.location?.displayName, joinUrl: item.onlineMeeting?.joinUrl || item.onlineMeetingUrl,
    start, end: allDay ? (lastDay < start ? start : lastDay) : end, allDay,
    etag: item['@odata.etag'], changedAt: Date.parse(item.lastModifiedDateTime || '') || 0,
  });
}

/** Aplica una página de delta: altas, cambios y bajas por id remoto. */
function applyGraphDelta(eventsById, items, accountId) {
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item.id !== 'string') continue;
    const next = fromGraph(item, accountId);
    if (next) eventsById.set(item.id, next);
    else eventsById.delete(item.id);
  }
  return eventsById;
}

function toGraph(draft) {
  if (draft.allDay) {
    const start = dateFromParts(draft.date);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
    return {
      subject: draft.title,
      isAllDay: true,
      start: { dateTime: `${draft.date}T00:00:00`, timeZone: 'UTC' },
      end: { dateTime: `${localDate(end)}T00:00:00`, timeZone: 'UTC' },
    };
  }
  const start = localDateTime(draft.date, draft.time);
  const end = localDateTime(draft.date, draft.endTime);
  return {
    subject: draft.title,
    isAllDay: false,
    start: { dateTime: start.toISOString().replace(/\.\d+Z$/, ''), timeZone: 'UTC' },
    end: { dateTime: end.toISOString().replace(/\.\d+Z$/, ''), timeZone: 'UTC' },
  };
}

// -----------------------------------------------------------------------------
// Google Calendar
// -----------------------------------------------------------------------------

function googleListUrl(now = new Date(), pageToken = '') {
  const { start, end } = syncWindow(now);
  const url = new URL(`${PROVIDERS.google.api}/calendars/primary/events`);
  url.searchParams.set('singleEvents', 'true');
  url.searchParams.set('timeMin', start.toISOString());
  url.searchParams.set('timeMax', end.toISOString());
  url.searchParams.set('maxResults', '250');
  if (pageToken) url.searchParams.set('pageToken', pageToken);
  return url.toString();
}

function fromGoogle(item, accountId) {
  if (!item || typeof item.id !== 'string' || item.status === 'cancelled') return null;
  const allDay = typeof item.start?.date === 'string';
  let start;
  let end;
  if (allDay) {
    start = item.start.date;
    const exclusive = dateFromParts(item.end?.date);
    end = exclusive ? localDate(new Date(exclusive.getTime() - 1)) : start;
    if (end < start) end = start;
  } else {
    start = new Date(item.start?.dateTime || '');
    end = new Date(item.end?.dateTime || '');
    if (Number.isNaN(start.getTime())) return null;
    if (Number.isNaN(end.getTime())) end = start;
  }
  return occurrence({
    provider: 'google', accountId, remoteId: item.id, title: item.summary, location: item.location,
    joinUrl: item.hangoutLink || (Array.isArray(item.conferenceData?.entryPoints)
      ? item.conferenceData.entryPoints.find(point => point?.entryPointType === 'video')?.uri : ''),
    start, end, allDay, etag: item.etag, changedAt: Date.parse(item.updated || '') || 0,
  });
}

function toGoogle(draft) {
  if (draft.allDay) {
    const start = dateFromParts(draft.date);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
    return { summary: draft.title, start: { date: draft.date }, end: { date: localDate(end) } };
  }
  return {
    summary: draft.title,
    start: { dateTime: localDateTime(draft.date, draft.time).toISOString() },
    end: { dateTime: localDateTime(draft.date, draft.endTime).toISOString() },
  };
}

// -----------------------------------------------------------------------------
// Lo que llega de la Agenda
// -----------------------------------------------------------------------------

/** Revisa un evento escrito en la Agenda. Devuelve { draft } o { error }. */
function validateDraft(input) {
  if (!input || typeof input !== 'object') return { error: 'Faltan los datos del evento.' };
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, MAX_TITLE) : '';
  if (!title) return { error: 'Escribe un nombre para el evento.' };
  const date = typeof input.date === 'string' ? input.date : '';
  if (!dateFromParts(date)) return { error: 'La fecha no es válida.' };
  const allDay = input.allDay === true;
  if (allDay) return { draft: { title, date, allDay: true } };
  const time = typeof input.time === 'string' ? input.time : '';
  const endTime = typeof input.endTime === 'string' && input.endTime ? input.endTime : '';
  if (!TIME.test(time)) return { error: 'Elige la hora de inicio.' };
  let end = endTime;
  if (!end) {
    const plusHour = localDateTime(date, time);
    plusHour.setHours(plusHour.getHours() + 1);
    end = localDate(plusHour) === date ? localTime(plusHour) : '23:59';
  }
  if (!TIME.test(end) || end <= time) return { error: 'La hora de fin tiene que ser después del inicio.' };
  return { draft: { title, date, time, endTime: end, allDay: false } };
}

/**
 * Choque: el evento cambió en el calendario después de la última sincronización
 * y también se editó en Michi. Gana el cambio más reciente; la edición de la
 * Agenda se hace ahora, así que gana salvo que el remoto venga del futuro.
 */
function resolveConflict({ remoteChangedAt, localEditedAt }) {
  return Number(localEditedAt) >= Number(remoteChangedAt) ? 'local' : 'remote';
}

module.exports = {
  PROVIDERS,
  WINDOW_PAST_DAYS,
  WINDOW_FUTURE_DAYS,
  createPkce,
  scopesFor,
  buildAuthUrl,
  tokenRequestBody,
  tokensFrom,
  syncWindow,
  graphDeltaUrl,
  fromGraph,
  applyGraphDelta,
  toGraph,
  googleListUrl,
  fromGoogle,
  toGoogle,
  validateDraft,
  resolveConflict,
  localDate,
  localTime,
};
