// =============================================================================
//  main/calendar.js — Sincronización iCal (.ics / Google Calendar) y Agenda (Hito 3)
// -----------------------------------------------------------------------------
//  • Permite configurar un enlace .ics (Google Calendar, iCloud, Outlook) una
//    sola vez y sincronizarlo periódicamente con caché local atómica en:
//      %APPDATA%\Notch\calendario-cache.json
//  • Parsea eventos RFC 5545 (VEVENT, DTSTART/DTEND UTC/local/TZID, VALUE=DATE,
//    plegado de líneas, RRULE diario/semanal/mensual/anual y EXDATE).
//  • Unifica los eventos iCal con los bloques semanales de main/schedule.js.
//  • Programa recordatorios exactos antes de cada evento y sobrevive a la
//    suspensión/reanudación del equipo (powerMonitor 'resume').
// =============================================================================

'use strict';

const { app, powerMonitor } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const { state } = require('./state');
const { sendToRenderer } = require('./bridge');
const { addNotice } = require('./notices');
const { stripBom, saveSetting } = require('./config');
const schedule = require('./schedule');

const MAX_ICS_BYTES = 5 * 1024 * 1024; // 5 MB máximo por seguridad
const FETCH_TIMEOUT_MS = 12000;
const MAX_REDIRECTS = 5;
const MAX_TIMEOUT_MS = 2147483647; // Límite de 32 bits con signo en setTimeout de Node.js

let calendarCache = {
  version: 1,
  url: '',
  lastSyncAt: 0,
  lastError: '',
  rawIcs: '',
  events: [],
};

let syncing = false;
let saveQueue = Promise.resolve();
let syncIntervalTimer = null;
let reminderTimer = null;
const notifiedOccurrences = new Set();

function getCachePath() {
  const base = (app && typeof app.getPath === 'function')
    ? app.getPath('userData')
    : path.join(process.env.APPDATA || require('node:os').tmpdir(), 'Notch');
  return path.join(base, 'calendario-cache.json');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatLocalDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatLocalTime(d) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function normalizeIcsUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^webcals:\/\//i.test(trimmed)) return `https://${trimmed.slice(10)}`;
  if (/^webcal:\/\//i.test(trimmed)) return `https://${trimmed.slice(9)}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

function unescapeIcsText(str) {
  return String(str || '')
    .replace(/\\[nN]/g, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

/**
 * Divide una línea RFC 5545 "PROP;PARAM=VAL:VALUE" respetando comillas en parámetros.
 */
function parsePropertyLine(line) {
  let inQuotes = false;
  let colonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ':' && !inQuotes) {
      colonIdx = i;
      break;
    }
  }
  if (colonIdx === -1) return null;

  const left = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);
  const parts = left.split(';');
  const name = parts[0].trim().toUpperCase();
  const params = {};

  for (let i = 1; i < parts.length; i++) {
    const eq = parts[i].indexOf('=');
    if (eq === -1) continue;
    const pKey = parts[i].slice(0, eq).trim().toUpperCase();
    const pVal = parts[i].slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
    params[pKey] = pVal;
  }

  return { name, params, value: value.trim() };
}

/**
 * Convierte una hora nominal en una zona IANA (TZID) a su instante Date exacto.
 */
function resolveTimeZoneDate(year, month, day, hour, minute, second, tzid) {
  if (tzid) {
    try {
      const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: tzid,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
      const parts = {};
      for (const p of formatter.formatToParts(new Date(utcGuess))) {
        parts[p.type] = p.value;
      }
      const tzH = Number(parts.hour) === 24 ? 0 : Number(parts.hour);
      const asUtc = Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        tzH,
        Number(parts.minute),
        Number(parts.second)
      );
      const offsetMs = asUtc - utcGuess;
      return new Date(utcGuess - offsetMs);
    } catch {
      // Si el TZID es propietario de Windows/Exchange, caemos a hora local
    }
  }
  return new Date(year, month - 1, day, hour, minute, second, 0);
}

/**
 * Parsea un valor de fecha/hora iCal (YYYYMMDD, YYYYMMDDTHHMMSS, YYYYMMDDTHHMMSSZ).
 */
function parseIcsDate(rawVal, params = {}) {
  const val = String(rawVal || '').trim();
  if (!val) return null;

  // Formato solo fecha (Todo el día): YYYYMMDD
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(val);
  if (dateOnly || (params.VALUE && params.VALUE.toUpperCase() === 'DATE')) {
    const m = dateOnly || /^(\d{4})(\d{2})(\d{2})/.exec(val);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const dateObj = new Date(year, month - 1, day, 0, 0, 0, 0);
    if (Number.isNaN(dateObj.getTime())) return null;
    return { dateObj, allDay: true };
  }

  // Formato fecha y hora: YYYYMMDDTHHMM[SS][Z]
  const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(val);
  if (!dtMatch) return null;

  const year = Number(dtMatch[1]);
  const month = Number(dtMatch[2]);
  const day = Number(dtMatch[3]);
  const hour = Number(dtMatch[4]);
  const minute = Number(dtMatch[5]);
  const second = Number(dtMatch[6] || '0');
  const isUtc = Boolean(dtMatch[7]);

  const dateObj = isUtc
    ? new Date(Date.UTC(year, month - 1, day, hour, minute, second, 0))
    : resolveTimeZoneDate(year, month, day, hour, minute, second, params.TZID);

  if (Number.isNaN(dateObj.getTime())) return null;
  return { dateObj, allDay: false };
}

function parseRrule(rruleStr) {
  const rule = {};
  for (const part of String(rruleStr || '').split(';')) {
    const [k, v] = part.split('=');
    if (!k || !v) continue;
    rule[k.trim().toUpperCase()] = v.trim().toUpperCase();
  }
  return rule;
}

const ICAL_DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/**
 * Expande ocurrencias de un evento con RRULE dentro de la ventana [windowStartMs, windowEndMs].
 */
function expandRecurringEvent(rawEvent, windowStartMs, windowEndMs) {
  const rule = parseRrule(rawEvent.rrule);
  const freq = rule.FREQ;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) {
    return [rawEvent];
  }

  const interval = Math.max(1, Number(rule.INTERVAL) || 1);
  const maxCount = rule.COUNT ? Math.min(400, Math.max(1, Number(rule.COUNT))) : 400;
  const untilParsed = rule.UNTIL ? parseIcsDate(rule.UNTIL, {}) : null;
  const untilMs = untilParsed ? untilParsed.dateObj.getTime() + (untilParsed.allDay ? 86399999 : 0) : Infinity;

  const durationMs = Math.max(0, rawEvent.endMs - rawEvent.startMs);
  const startBase = new Date(rawEvent.startMs);
  const exdates = rawEvent.exdates || new Set();
  const occurrences = [];

  const byDayTokens = rule.BYDAY
    ? rule.BYDAY.split(',').map((tok) => tok.replace(/^[+-]?\d+/, '').trim()).filter((d) => d in ICAL_DOW)
    : [];

  let generated = 0;

  if (freq === 'WEEKLY' && byDayTokens.length > 0) {
    const targetDows = byDayTokens.map((d) => ICAL_DOW[d]);
    const baseMidnight = new Date(startBase.getFullYear(), startBase.getMonth(), startBase.getDate()).getTime();
    const maxDays = 400;
    for (let dayOffset = 0; dayOffset <= maxDays && generated < maxCount; dayOffset++) {
      const candidate = new Date(startBase);
      candidate.setDate(startBase.getDate() + dayOffset);
      const candMs = candidate.getTime();
      if (candMs > untilMs || candMs > windowEndMs) break;

      const weeksSinceStart = Math.floor((new Date(candidate.getFullYear(), candidate.getMonth(), candidate.getDate()).getTime() - baseMidnight) / (7 * 86400000));
      if (weeksSinceStart < 0 || weeksSinceStart % interval !== 0) continue;
      if (!targetDows.includes(candidate.getDay())) continue;

      generated++;
      const dateKey = formatLocalDate(candidate);
      if (exdates.has(dateKey)) continue;
      if (candMs + durationMs < windowStartMs) continue;

      occurrences.push(buildOccurrence(rawEvent, candidate, durationMs));
    }
    return occurrences;
  }

  for (let step = 0; step < 400 && generated < maxCount; step++) {
    const candidate = new Date(startBase);
    if (freq === 'DAILY') candidate.setDate(startBase.getDate() + step * interval);
    else if (freq === 'WEEKLY') candidate.setDate(startBase.getDate() + step * 7 * interval);
    else if (freq === 'MONTHLY') candidate.setMonth(startBase.getMonth() + step * interval);
    else if (freq === 'YEARLY') candidate.setFullYear(startBase.getFullYear() + step * interval);

    const candMs = candidate.getTime();
    if (candMs > untilMs || candMs > windowEndMs) break;
    generated++;

    const dateKey = formatLocalDate(candidate);
    if (exdates.has(dateKey)) continue;
    if (candMs + durationMs < windowStartMs) continue;

    occurrences.push(buildOccurrence(rawEvent, candidate, durationMs));
  }

  return occurrences;
}

function buildOccurrence(rawEvent, startDateObj, durationMs) {
  const startMs = startDateObj.getTime();
  const endMs = startMs + durationMs;
  const endDateObj = new Date(endMs);
  const dateStr = formatLocalDate(startDateObj);
  return {
    id: `${rawEvent.uid}_${dateStr}_${rawEvent.allDay ? 'allday' : formatLocalTime(startDateObj)}`,
    uid: rawEvent.uid,
    title: rawEvent.title,
    description: rawEvent.description || '',
    location: rawEvent.location || '',
    date: dateStr,
    time: rawEvent.allDay ? 'Todo el día' : formatLocalTime(startDateObj),
    endTime: rawEvent.allDay ? '' : formatLocalTime(endDateObj),
    allDay: Boolean(rawEvent.allDay),
    startMs,
    endMs,
    source: 'ical',
  };
}

/**
 * Parsea un texto .ics completo y devuelve las ocurrencias dentro de la ventana.
 */
function parseIcs(icsText, { now = new Date(), windowPastDays = 31, windowFutureDays = 62 } = {}) {
  const raw = stripBom(String(icsText || ''));
  if (!raw.includes('BEGIN:VCALENDAR') && !raw.includes('BEGIN:VEVENT')) {
    return [];
  }

  // RFC 5545 §3.1: desdoblar líneas continuadas con espacio o tabulador
  const unfolded = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
  const lines = unfolded.split('\n');

  const nowMs = now.getTime();
  const windowStartMs = nowMs - windowPastDays * 86400000;
  const windowEndMs = nowMs + windowFutureDays * 86400000;

  const results = [];
  let inEvent = false;
  let current = null;
  let autoIdx = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.toUpperCase() === 'BEGIN:VEVENT') {
      inEvent = true;
      autoIdx++;
      current = {
        uid: `ical_${autoIdx}`,
        title: '',
        description: '',
        location: '',
        status: 'CONFIRMED',
        dtstart: null,
        dtend: null,
        rrule: '',
        exdates: new Set(),
      };
      continue;
    }

    if (line.toUpperCase() === 'END:VEVENT') {
      if (inEvent && current && current.dtstart && current.status !== 'CANCELLED') {
        const startMs = current.dtstart.dateObj.getTime();
        const defaultDuration = current.dtstart.allDay ? 86400000 : 3600000;
        const endMs = current.dtend ? Math.max(startMs, current.dtend.dateObj.getTime()) : startMs + defaultDuration;
        const baseEvent = {
          uid: current.uid,
          title: current.title || 'Evento sin título',
          description: current.description,
          location: current.location,
          allDay: current.dtstart.allDay,
          startMs,
          endMs,
          rrule: current.rrule,
          exdates: current.exdates,
        };

        if (current.rrule) {
          const expanded = expandRecurringEvent(baseEvent, windowStartMs, windowEndMs);
          results.push(...expanded);
        } else if (endMs >= windowStartMs && startMs <= windowEndMs) {
          results.push(buildOccurrence(baseEvent, current.dtstart.dateObj, endMs - startMs));
        }
      }
      inEvent = false;
      current = null;
      continue;
    }

    if (!inEvent || !current) continue;

    const prop = parsePropertyLine(line);
    if (!prop) continue;

    if (prop.name === 'UID' && prop.value) {
      current.uid = prop.value;
    } else if (prop.name === 'SUMMARY') {
      current.title = unescapeIcsText(prop.value);
    } else if (prop.name === 'DESCRIPTION') {
      current.description = unescapeIcsText(prop.value);
    } else if (prop.name === 'LOCATION') {
      current.location = unescapeIcsText(prop.value);
    } else if (prop.name === 'STATUS') {
      current.status = prop.value.toUpperCase();
    } else if (prop.name === 'DTSTART') {
      current.dtstart = parseIcsDate(prop.value, prop.params);
    } else if (prop.name === 'DTEND') {
      current.dtend = parseIcsDate(prop.value, prop.params);
    } else if (prop.name === 'RRULE') {
      current.rrule = prop.value;
    } else if (prop.name === 'EXDATE') {
      for (const token of prop.value.split(',')) {
        const ex = parseIcsDate(token.trim(), prop.params);
        if (ex) current.exdates.add(formatLocalDate(ex.dateObj));
      }
    }
  }

  results.sort((a, b) => a.startMs - b.startMs);
  return results;
}

/**
 * Descarga un archivo .ics desde http/https/webcal o lee un archivo .ics local.
 */
function fetchIcsContent(rawUrl, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
      reject(new Error('URL vacía'));
      return;
    }

    // Soporte para archivos .ics locales si existen en disco
    if (!/^(https?|webcals?):\/\//i.test(trimmed) && fs.existsSync(trimmed)) {
      fs.promises.readFile(trimmed, 'utf8').then(resolve, reject);
      return;
    }

    const normalized = normalizeIcsUrl(trimmed);
    if (!normalized) {
      reject(new Error('El enlace debe comenzar por https:// o webcal://'));
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(normalized);
    } catch {
      reject(new Error('Enlace .ics no válido'));
      return;
    }

    const client = parsedUrl.protocol === 'http:' ? http : https;
    const req = client.get(
      parsedUrl,
      {
        timeout: FETCH_TIMEOUT_MS,
        headers: {
          'User-Agent': 'Michi-DynamicIsland/1.0',
          Accept: 'text/calendar, text/plain, */*',
        },
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          if (redirectCount >= MAX_REDIRECTS) {
            reject(new Error('Demasiadas redirecciones al descargar el calendario'));
            return;
          }
          const nextUrl = new URL(res.headers.location, parsedUrl).toString();
          fetchIcsContent(nextUrl, redirectCount + 1).then(resolve, reject);
          return;
        }

        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`Respuesta HTTP ${res.statusCode} al descargar el calendario`));
          return;
        }

        const chunks = [];
        let totalBytes = 0;
        res.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_ICS_BYTES) {
            req.destroy(new Error('El archivo .ics supera el límite de 5 MB'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolve(Buffer.concat(chunks).toString('utf8'));
        });
        res.on('error', reject);
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Tiempo de espera agotado al conectar con el calendario'));
    });
    req.on('error', reject);
  });
}

/**
 * Expande los eventos semanales recurrentes de main/schedule.js como ocurrencias fechadas
 * para que aparezcan junto a los eventos de Google Calendar / iCal en la vista Agenda.
 */
function expandScheduleEvents(now = new Date(), pastDays = 14, futureDays = 35) {
  const schedState = schedule.getScheduleState?.() || { events: [] };
  const weekly = Array.isArray(schedState.events) ? schedState.events : [];
  if (!weekly.length) return [];

  const result = [];
  const baseDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

  for (let offset = -pastDays; offset <= futureDays; offset++) {
    const dayDate = new Date(baseDate);
    dayDate.setDate(baseDate.getDate() + offset);
    const dow = dayDate.getDay();
    const dateStr = formatLocalDate(dayDate);

    for (const ev of weekly) {
      if (!ev || !ev.enabled || !Array.isArray(ev.days) || !ev.days.includes(dow)) continue;
      const [h, m] = String(ev.time || '08:00').split(':').map(Number);
      const startObj = new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), h || 0, m || 0, 0, 0);
      const startMs = startObj.getTime();
      result.push({
        id: `sched_${ev.id}_${dateStr}`,
        uid: `sched_${ev.id}`,
        title: ev.title,
        description: '',
        location: '',
        date: dateStr,
        time: ev.time || '08:00',
        endTime: '',
        allDay: false,
        startMs,
        endMs: startMs + 3600000,
        source: 'schedule',
      });
    }
  }

  return result;
}

/** Premium: eventos de Outlook y Google conectados (main/calendar-accounts.js). */
function accountEvents() {
  try { return require('./calendar-accounts').getAccountEvents() || []; } catch { return []; }
}

function syncAccountsSummary() {
  try {
    const status = require('./calendar-accounts').describe();
    if (!status.premium) return [];
    return status.accounts.map((account) => ({ id: account.id, label: account.label, email: account.email }));
  } catch {
    return [];
  }
}

function getCombinedEvents(now = new Date()) {
  const icalEvents = Array.isArray(calendarCache.events) ? calendarCache.events : [];
  const scheduleEvents = expandScheduleEvents(now);
  const all = [...icalEvents, ...accountEvents(), ...scheduleEvents];
  all.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.allDay && !b.allDay) return -1;
    if (!a.allDay && b.allDay) return 1;
    return a.startMs - b.startMs;
  });
  return all;
}

function getCalendarState(now = new Date()) {
  const configuredUrl = String(state.settings?.calendarIcsUrl || calendarCache.url || '').trim();
  return {
    configured: Boolean(configuredUrl),
    url: configuredUrl,
    syncing,
    lastSyncAt: calendarCache.lastSyncAt || 0,
    lastError: calendarCache.lastError || '',
    events: getCombinedEvents(now),
    icalCount: Array.isArray(calendarCache.events) ? calendarCache.events.length : 0,
    reminderMinutes: Number(state.settings?.calendarReminderMinutes ?? 10),
    remindersEnabled: state.settings?.calendarReminders !== false,
    syncAccounts: syncAccountsSummary(),
  };
}

function broadcast() {
  sendToRenderer('calendar:state', getCalendarState());
}

async function saveCalendarCache() {
  const job = saveQueue.then(async () => {
    const filePath = getCachePath();
    const tempPath = `${filePath}.${Date.now()}.tmp`;
    try {
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      await fs.promises.writeFile(tempPath, JSON.stringify(calendarCache, null, 2) + '\n', 'utf8');
      await fs.promises.rename(tempPath, filePath);
    } catch (err) {
      console.warn(`[calendar] Error guardando caché ${filePath}: ${err.message}`);
    }
  });
  saveQueue = job;
  return job;
}

async function loadCalendarCache(now = new Date()) {
  const filePath = getCachePath();
  try {
    const raw = stripBom(await fs.promises.readFile(filePath, 'utf8'));
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const rawIcs = typeof parsed.rawIcs === 'string' ? parsed.rawIcs : '';
      const events = rawIcs
        ? parseIcs(rawIcs, { now })
        : (Array.isArray(parsed.events) ? parsed.events : []);
      calendarCache = {
        version: 1,
        url: typeof parsed.url === 'string' ? parsed.url : '',
        lastSyncAt: Number(parsed.lastSyncAt) || 0,
        lastError: typeof parsed.lastError === 'string' ? parsed.lastError : '',
        rawIcs,
        events,
      };
    }
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn(`[calendar] No se pudo leer ${filePath}: ${err.message}`);
    }
  }

  scheduleNextReminder(now);
  return getCalendarState(now);
}

/**
 * Sincroniza el calendario desde el enlace .ics configurado o desde un texto/URL dado.
 */
async function syncCalendar(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const targetUrl = typeof options.url === 'string'
    ? options.url.trim()
    : String(state.settings?.calendarIcsUrl || '').trim();

  // Permite inyectar icsText directo en pruebas o importación local
  if (typeof options.icsText === 'string') {
    const parsedEvents = parseIcs(options.icsText, { now });
    calendarCache = {
      version: 1,
      url: targetUrl || calendarCache.url || 'local://ics',
      lastSyncAt: now.getTime(),
      lastError: '',
      rawIcs: options.icsText,
      events: parsedEvents,
    };
    await saveCalendarCache();
    scheduleNextReminder(now);
    broadcast();
    return { ok: true, count: parsedEvents.length, state: getCalendarState(now) };
  }

  if (!targetUrl) {
    calendarCache = {
      version: 1,
      url: '',
      lastSyncAt: 0,
      lastError: '',
      rawIcs: '',
      events: [],
    };
    await saveCalendarCache();
    scheduleNextReminder(now);
    broadcast();
    return { ok: true, count: 0, state: getCalendarState(now) };
  }

  syncing = true;
  broadcast();

  try {
    const icsText = await fetchIcsContent(targetUrl);
    if (!icsText.includes('BEGIN:VCALENDAR') && !icsText.includes('BEGIN:VEVENT')) {
      throw new Error('El enlace no contiene un calendario iCal (.ics) válido');
    }
    const parsedEvents = parseIcs(icsText, { now });
    calendarCache = {
      version: 1,
      url: targetUrl,
      lastSyncAt: now.getTime(),
      lastError: '',
      rawIcs: icsText,
      events: parsedEvents,
    };
    syncing = false;
    await saveCalendarCache();
    scheduleNextReminder(now);
    broadcast();
    return { ok: true, count: parsedEvents.length, state: getCalendarState(now) };
  } catch (err) {
    syncing = false;
    calendarCache.lastError = err.message || 'No se pudo sincronizar el calendario';
    scheduleNextReminder(now);
    broadcast();
    return { ok: false, error: calendarCache.lastError, state: getCalendarState(now) };
  }
}

/**
 * Guarda el enlace .ics en settings.json (una sola vez) y sincroniza al instante.
 */
async function setCalendarUrl(url, options = {}) {
  const cleanUrl = String(url || '').trim();
  if (cleanUrl && !normalizeIcsUrl(cleanUrl) && !fs.existsSync(cleanUrl)) {
    return { ok: false, error: 'Introduce un enlace .ics válido (https:// o webcal://)' };
  }

  if (state.settings) {
    state.settings.calendarIcsUrl = cleanUrl;
  }
  saveSetting('calendarIcsUrl', cleanUrl);
  sendToRenderer('settings:changed', state.settings);

  const res = await syncCalendar({ ...options, url: cleanUrl });
  setupPeriodicSync();
  return res;
}

/**
 * Encuentra el próximo evento de iCal que requiere aviso previo en la isla.
 */
function findNextCalendarReminder(events, now = new Date(), reminderMinutes = 10) {
  const nowMs = now.getTime();
  const leadMs = Math.max(0, Number(reminderMinutes) || 0) * 60000;
  let earliestTriggerMs = null;
  let targetEvent = null;

  for (const ev of events || []) {
    if (!ev || ev.allDay || ev.source === 'schedule' || !Number.isFinite(ev.startMs)) continue;
    if (notifiedOccurrences.has(ev.id)) continue;

    // Si el evento ya pasó hace más de 5 minutos, lo ignoramos
    if (ev.startMs < nowMs - 5 * 60000) continue;

    const triggerMs = ev.startMs - leadMs;
    if (earliestTriggerMs === null || triggerMs < earliestTriggerMs) {
      earliestTriggerMs = triggerMs;
      targetEvent = ev;
    }
  }

  if (!targetEvent) return null;
  return {
    event: targetEvent,
    triggerMs: earliestTriggerMs,
    diffMs: Math.max(0, earliestTriggerMs - nowMs),
  };
}

function fireEventReminder(ev, now = new Date()) {
  if (!ev || notifiedOccurrences.has(ev.id)) return null;
  notifiedOccurrences.add(ev.id);

  const minutesUntilStart = Math.round((ev.startMs - now.getTime()) / 60000);
  const whenText = minutesUntilStart > 1
    ? `Empieza en ${minutesUntilStart} min · ${ev.time}`
    : minutesUntilStart === 1
      ? `Empieza en 1 min · ${ev.time}`
      : `Empieza ahora · ${ev.time}`;

  const notice = addNotice({
    key: `calendar:${ev.id}`,
    kind: 'calendar',
    tone: 'info',
    title: `Agenda · ${ev.title}`,
    text: whenText,
    alert: true,
    detail: { title: ev.title, time: ev.time },
  });
  sendToRenderer('light:trigger', 'focusDone');
  return notice;
}

function scheduleNextReminder(now = new Date()) {
  clearTimeout(reminderTimer);
  reminderTimer = null;

  if (state.settings && state.settings.calendarReminders === false) return null;

  const reminderMinutes = Number(state.settings?.calendarReminderMinutes ?? 10);
  const found = findNextCalendarReminder([...(calendarCache.events || []), ...accountEvents()], now, reminderMinutes);
  if (!found) return null;

  if (found.diffMs <= 1000) {
    fireEventReminder(found.event, now);
    return scheduleNextReminder(new Date(now.getTime() + 1000));
  }

  const delay = Math.min(found.diffMs, MAX_TIMEOUT_MS);
  reminderTimer = setTimeout(() => {
    reminderTimer = null;
    const currentNow = new Date();
    if (found.triggerMs <= currentNow.getTime() + 1500) {
      fireEventReminder(found.event, currentNow);
    }
    scheduleNextReminder(currentNow);
  }, delay);

  if (reminderTimer.unref) reminderTimer.unref();
  return found;
}

/**
 * Al despertar de suspensión/hibernación, revisa recordatorios vencidos o inminentes
 * y reprograma el temporizador sin perder ningún aviso.
 */
function onSystemResume(now = new Date()) {
  if (calendarCache.rawIcs) {
    calendarCache.events = parseIcs(calendarCache.rawIcs, { now });
  }

  if (state.settings?.calendarReminders !== false) {
    const reminderMinutes = Number(state.settings?.calendarReminderMinutes ?? 10);
    const leadMs = Math.max(0, reminderMinutes) * 60000;
    const nowMs = now.getTime();

    for (const ev of calendarCache.events || []) {
      if (!ev || ev.allDay || notifiedOccurrences.has(ev.id)) continue;
      // Si el evento empieza dentro de la ventana de preaviso o empezó hace menos de 5 min durante la suspensión
      if (ev.startMs >= nowMs - 5 * 60000 && ev.startMs - leadMs <= nowMs) {
        fireEventReminder(ev, now);
      }
    }
  }

  scheduleNextReminder(now);
  broadcast();

  // Si la caché tiene más antigüedad que el intervalo de sincronización, actualizamos en segundo plano
  const syncMinutes = Math.max(5, Number(state.settings?.calendarSyncMinutes) || 30);
  const url = String(state.settings?.calendarIcsUrl || '').trim();
  if (url && now.getTime() - (calendarCache.lastSyncAt || 0) >= syncMinutes * 60000) {
    syncCalendar({ now }).catch(() => {});
  }
}

function setupPeriodicSync() {
  clearInterval(syncIntervalTimer);
  syncIntervalTimer = null;

  const url = String(state.settings?.calendarIcsUrl || '').trim();
  if (!url) return;

  const minutes = Math.max(5, Math.min(720, Number(state.settings?.calendarSyncMinutes) || 30));
  syncIntervalTimer = setInterval(() => {
    syncCalendar().catch(() => {});
  }, minutes * 60000);
  if (syncIntervalTimer.unref) syncIntervalTimer.unref();
}

function onSettingsChanged(previous = {}) {
  const prevUrl = String(previous.calendarIcsUrl || '').trim();
  const nextUrl = String(state.settings?.calendarIcsUrl || '').trim();

  if (prevUrl !== nextUrl) {
    syncCalendar({ url: nextUrl }).catch(() => {});
  } else {
    scheduleNextReminder(new Date());
    broadcast();
  }
  setupPeriodicSync();
}

function stopCalendar() {
  clearInterval(syncIntervalTimer);
  syncIntervalTimer = null;
  clearTimeout(reminderTimer);
  reminderTimer = null;
}

function initCalendar() {
  loadCalendarCache().then(() => {
    const url = String(state.settings?.calendarIcsUrl || '').trim();
    if (url) {
      syncCalendar({ url }).catch(() => {});
    }
    setupPeriodicSync();
  });

  if (powerMonitor && typeof powerMonitor.on === 'function') {
    powerMonitor.on('resume', () => onSystemResume(new Date()));
  }
}

/** Las cuentas sincronizadas cambiaron: recordatorios y Agenda al día. */
function refreshCombined() {
  scheduleNextReminder();
  broadcast();
}

module.exports = {
  refreshCombined,
  initCalendar,
  stopCalendar,
  loadCalendarCache,
  getCalendarState,
  syncCalendar,
  setCalendarUrl,
  parseIcs,
  parseIcsDate,
  findNextCalendarReminder,
  scheduleNextReminder,
  onSystemResume,
  onSettingsChanged,
};
