// =============================================================================
//  main/ocr-acciones.js — Lo que Michi reconoce en el texto copiado
// -----------------------------------------------------------------------------
//  Sin Electron, para poder probarlo. Del texto que leyó «Copiar texto» saca el
//  paso que sigue: fechas (para agendar), teléfonos y correos (para copiarlos
//  solos) y enlaces (para abrirlos). La tarjeta de la isla los muestra como
//  botones; agendar siempre pide que confirmes la fecha y la hora antes de guardar.
// =============================================================================

'use strict';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const WEEKDAYS_EN = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const SHORT_DAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const SHORT_MONTH = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

const MAX_DATES = 3;
const MAX_EACH = 2;

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Sin tildes y en minúsculas, con la misma longitud (para poder volver al texto original). */
function fold(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function foldKeep(text) {
  // NFD cambia la longitud: se pliega letra por letra para que los índices sigan valiendo
  return Array.from(String(text || '')).map((ch) => fold(ch).slice(0, 1) || ch).join('');
}

const MONTH_RE = `(${MONTHS.join('|')}|setiembre|${MONTHS_EN.join('|')}|${MON_EN.join('|')})\\.?`;
function monthIndex(word) {
  const w = String(word || '').replace(/\.$/, '');
  if (w === 'setiembre') return 8;
  let i = MONTHS.indexOf(w);
  if (i >= 0) return i;
  i = MONTHS_EN.indexOf(w);
  if (i >= 0) return i;
  return MON_EN.indexOf(w.slice(0, 3));
}
const WEEKDAY_RE = `(${WEEKDAYS.join('|')}|${WEEKDAYS_EN.join('|')})`;
function weekdayIndex(word) {
  const i = WEEKDAYS.indexOf(word);
  return i >= 0 ? i : WEEKDAYS_EN.indexOf(word);
}

// «16 de enero», «sábado 16 de enero de 2027», «el 5 de marzo»
const DAY_MONTH = new RegExp(`\\b(?:${WEEKDAY_RE}[,\\s]+)?(\\d{1,2})\\s+de\\s+${MONTH_RE}(?:\\s+(?:de|del)\\s+(\\d{4}))?`, 'g');
// «January 16, 2027», «Saturday, Jan 16»
const MONTH_DAY = new RegExp(`\\b(?:${WEEKDAY_RE}[,\\s]+)?${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'g');
// «16 January 2027»
const DAY_MONTH_EN = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE}(?:,?\\s+(\\d{4}))?\\b`, 'g');
// «16/01/2027», «16-1-27», «16.01», «2027-01-16»
const NUMERIC = /(?<![\d/.:-])(\d{1,2})([/.-])(\d{1,2})(?:\2(\d{2}|\d{4}))?(?![\d/.:-]|\s*(?:%|€|\$))/g;
const ISO = /(?<![\d/-])(\d{4})-(\d{2})-(\d{2})(?![\d/-])/g;
// «hoy», «mañana», «pasado mañana», «el viernes», «este jueves», «el próximo lunes»
const RELATIVE = new RegExp(`\\b(pasado manana|manana|hoy|today|tomorrow|(?:el|este|esta|proximo|next|this|on)\\s+(?:proximo\\s+)?${WEEKDAY_RE})\\b`, 'g');

// horas: «10:00 a. m.», «4 p. m.», «16:30», «a las 4», «3pm», «a las 9 y media de la noche»
const TIME = /(?<![\d:/.])(?:a\s+las?\s+|at\s+|las\s+)?(\d{1,2})(?:[:.h](\d{2}))?(?:\s*(a\.?\s*m\.?|p\.?\s*m\.?|am|pm|hrs?\b|h\b))?(?:\s+y\s+(media|cuarto))?(?:\s+(?:de\s+la|en\s+la|por\s+la)\s+(manana|tarde|noche))?(?![\d:/])/g;

function readTimes(folded) {
  const out = [];
  TIME.lastIndex = 0;
  let m;
  while ((m = TIME.exec(folded))) {
    const lead = /^(a\s+las?|at|las)\s+/.test(m[0]);
    const hour = Number(m[1]);
    const hasMin = m[2] != null;
    const mer = m[3] ? m[3].replace(/[\s.]/g, '') : '';
    const part = m[5] || '';
    // un número suelto no es una hora: hace falta «:mm», a. m./p. m., «a las» o «de la tarde»
    if (!hasMin && !mer && !lead && !part && !m[4]) continue;
    if (mer === 'hr' || mer === 'hrs') { if (!hasMin) continue; }
    let h = hour;
    let min = hasMin ? Number(m[2]) : m[4] === 'media' ? 30 : m[4] === 'cuarto' ? 15 : 0;
    if (min > 59 || h > 24) continue;
    if (/^p/.test(mer) && h < 12) h += 12;
    if (/^a/.test(mer) && h === 12) h = 0;
    if ((part === 'tarde' || part === 'noche') && h < 12) h += 12;
    if (h === 24) h = 0;
    if (h > 23) continue;
    out.push({ index: m.index, end: m.index + m[0].length, time: `${pad(h)}:${pad(min)}`, sure: Boolean(mer || part || hour > 12 || hasMin && hour >= 13) });
  }
  return out;
}

function nextOccurrence(month, day, today) {
  const d = new Date(today.getFullYear(), month, day);
  if (d.getMonth() !== month) return null;
  if (d < today) d.setFullYear(d.getFullYear() + 1);
  return d.getMonth() === month ? d : null;
}

function fullYear(y) {
  if (y == null) return null;
  const n = Number(y);
  return n < 100 ? 2000 + n : n;
}

/**
 * Fechas del texto. Cada una: { date: 'AAAA-MM-DD', time: 'HH:MM' | null, index, end, past, unsure, note }.
 * past: ya pasó (con año escrito). unsure: la fecha se puede leer de dos formas o el día de la semana no cuadra.
 */
function findDates(text, now = Date.now()) {
  const src = String(text || '');
  const f = foldKeep(src);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const found = [];
  const add = (item) => {
    if (!item || !item.date) return;
    if (found.some((x) => !(item.end <= x.index || item.index >= x.end))) return; // ya leído por otra regla
    found.push(item);
  };
  const named = (m, wd, dayStr, monStr, yearStr) => {
    const month = monthIndex(monStr);
    const day = Number(dayStr);
    if (month < 0 || day < 1 || day > 31) return null;
    const year = fullYear(yearStr);
    let date;
    let past = false;
    if (year) {
      date = new Date(year, month, day);
      if (date.getMonth() !== month) return null;
      past = date < today;
    } else {
      date = nextOccurrence(month, day, today);
      if (!date) return null;
    }
    let unsure = false;
    let note = '';
    if (wd) {
      const want = weekdayIndex(wd);
      if (want >= 0 && want !== date.getDay()) {
        unsure = true;
        note = `El ${day} de ${MONTHS[month]} de ${date.getFullYear()} es ${WEEKDAYS[date.getDay()].replace('miercoles', 'miércoles').replace('sabado', 'sábado')}, no ${wd.replace('miercoles', 'miércoles').replace('sabado', 'sábado')}`;
      }
    }
    return { date: iso(date), index: m.index, end: m.index + m[0].length, past, unsure, note };
  };
  let m;
  ISO.lastIndex = 0;
  while ((m = ISO.exec(f))) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getMonth() !== Number(m[2]) - 1) continue;
    add({ date: iso(d), index: m.index, end: m.index + m[0].length, past: d < today, unsure: false, note: '' });
  }
  DAY_MONTH.lastIndex = 0;
  while ((m = DAY_MONTH.exec(f))) add(named(m, m[1], m[2], m[3], m[4]));
  MONTH_DAY.lastIndex = 0;
  while ((m = MONTH_DAY.exec(f))) add(named(m, m[1], m[3], m[2], m[4]));
  DAY_MONTH_EN.lastIndex = 0;
  while ((m = DAY_MONTH_EN.exec(f))) add(named(m, null, m[1], m[2], m[3]));
  NUMERIC.lastIndex = 0;
  while ((m = NUMERIC.exec(f))) {
    // 4.30 o 10.15 suele ser una hora o un precio: con punto solo si lleva año
    if (m[2] === '.' && !m[4]) continue;
    const a = Number(m[1]);
    const b = Number(m[3]);
    if (!a || !b) continue;
    // en Colombia se escribe día/mes; si los dos caben como mes, se avisa de que puede ser al revés
    let day = a;
    let month = b - 1;
    let unsure = false;
    let note = '';
    if (b > 12 && a <= 12) { day = b; month = a - 1; }
    else if (a <= 12 && b <= 12 && a !== b) {
      unsure = true;
      note = `${m[1]}${m[2]}${m[3]} puede ser el ${a} de ${MONTHS[b - 1]} o el ${b} de ${MONTHS[a - 1]}`;
    }
    if (month < 0 || month > 11 || day > 31) continue;
    const year = fullYear(m[4]);
    let date;
    let past = false;
    if (year) {
      date = new Date(year, month, day);
      if (date.getMonth() !== month) continue;
      past = date < today;
    } else {
      // sin año, «1/2» o «3-4» casi nunca son fechas (fracciones, marcadores): hace falta la barra
      if (m[2] !== '/') continue;
      date = nextOccurrence(month, day, today);
      if (!date) continue;
    }
    add({ date: iso(date), index: m.index, end: m.index + m[0].length, past, unsure, note });
  }
  RELATIVE.lastIndex = 0;
  while ((m = RELATIVE.exec(f))) {
    const w = m[1];
    // «a las 9 de la mañana» es una hora, no el día de mañana
    if (w === 'manana' && /(?:de|por|en)\s+la\s+$/.test(f.slice(Math.max(0, m.index - 8), m.index))) continue;
    const d = new Date(today);
    if (w === 'hoy' || w === 'today') { /* hoy */ }
    else if (w === 'manana' || w === 'tomorrow') d.setDate(d.getDate() + 1);
    else if (w === 'pasado manana') d.setDate(d.getDate() + 2);
    else {
      const day = weekdayIndex(m[2]);
      if (day < 0) continue;
      d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7 || 7));
    }
    add({ date: iso(d), index: m.index, end: m.index + m[0].length, past: false, unsure: false, note: '', relative: true });
  }
  found.sort((x, y) => x.index - y.index);

  // la hora va con la fecha si está en la misma línea, justo después (o justo antes)
  const times = readTimes(f).filter((t) => !found.some((d) => !(t.end <= d.index || t.index >= d.end)));
  for (const d of found) {
    const lineStart = src.lastIndexOf('\n', d.index - 1) + 1;
    let lineEnd = src.indexOf('\n', d.end);
    if (lineEnd < 0) lineEnd = src.length;
    // también la línea siguiente, cuando la fecha cierra su línea («Sábado 16 de enero\n10:00 a. m.»)
    const nextEnd = (() => { const e = src.indexOf('\n', lineEnd + 1); return e < 0 ? src.length : e; })();
    // en la línea siguiente solo si esa línea empieza por la hora («10:00 a. m.»), no si es otra cosa
    const nextLine = src.slice(lineEnd + 1, nextEnd);
    const after = times.find((t) => t.index >= d.end && t.index - d.end <= 40 && (t.index < lineEnd
      || (src.slice(d.end, lineEnd).trim() === '' && t.index === lineEnd + 1 + (nextLine.length - nextLine.trimStart().length))));
    const before = times.find((t) => t.end <= d.index && t.index >= lineStart && d.index - t.end <= 12);
    const t = after || before;
    d.time = t ? t.time : null;
    if (t) { d.index = Math.min(d.index, t.index); d.end = Math.max(d.end, t.end); }
    // con hora escrita, «hoy a las 9» a las 3 de la tarde ya pasó
    if (d.relative && d.time && d.date === iso(today)) {
      const [hh, mm] = d.time.split(':').map(Number);
      const at = new Date(now);
      if (hh * 60 + mm < at.getHours() * 60 + at.getMinutes()) d.past = true;
    }
  }
  // la misma fecha y hora dicha dos veces es una sola
  const seen = new Set();
  return found.filter((d) => { const k = `${d.date} ${d.time || ''}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, MAX_DATES);
}

/** «sáb 16, 10:00» (o «16 ene» si no es de este mes de cerca). */
function shortWhen(date, time, now = Date.now(), hour12 = false) {
  const [y, mo, da] = date.split('-').map(Number);
  const d = new Date(y, mo - 1, da);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const days = Math.round((d - today) / 86400000);
  let when;
  if (days === 0) when = 'hoy';
  else if (days === 1) when = 'mañana';
  else if (days > 1 && days < 7) when = `${SHORT_DAY[d.getDay()]} ${da}`;
  else when = `${da} ${SHORT_MONTH[mo - 1]}${y !== today.getFullYear() && Math.abs(days) > 300 ? ` ${y}` : ''}`;
  if (days >= 7 && days < 40) when = `${SHORT_DAY[d.getDay()]} ${da}`;
  if (!time) return when;
  return `${when}, ${formatTime(time, hour12)}`;
}

function formatTime(time, hour12 = false) {
  const [h, m] = time.split(':').map(Number);
  if (!hour12) return `${pad(h)}:${pad(m)}`;
  const suffix = h < 12 ? 'a. m.' : 'p. m.';
  return `${h % 12 || 12}:${pad(m)} ${suffix}`;
}

// teléfonos: 7 a 15 cifras con espacios, guiones o puntos; no precios, fechas ni horas
const PHONE = /(?<![\w$€£.,/:-])(\+?\(?\d[\d ().-]{5,18}\d)(?![\w%€$:/-])/g;
function findPhones(text) {
  const out = [];
  const src = String(text || '');
  PHONE.lastIndex = 0;
  let m;
  while ((m = PHONE.exec(src))) {
    const raw = m[1].trim();
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) continue;
    if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(raw)) continue; // una fecha
    if (/\d\.\d{3}(?:\.\d{3})*$/.test(raw) && !/\s/.test(raw)) continue; // 85.000 o 1.250.000: un precio
    const before = src.slice(Math.max(0, m.index - 12), m.index);
    if (/[$€£]\s*$|\b(?:cop|usd|eur|precio|valor|total)\s*:?\s*$/i.test(before)) continue;
    if (/^\d+$/.test(raw) && digits.length > 10) continue; // un número de pedido o de cuenta, no un teléfono
    if (out.some((p) => p.digits === digits)) continue;
    out.push({ value: raw, digits, index: m.index });
    if (out.length >= MAX_EACH) break;
  }
  return out;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}/g;
function findEmails(text) {
  const out = [];
  EMAIL.lastIndex = 0;
  let m;
  while ((m = EMAIL.exec(String(text || '')))) {
    const value = m[0].replace(/[.]+$/, '');
    if (out.some((e) => e.value.toLowerCase() === value.toLowerCase())) continue;
    out.push({ value, index: m.index });
    if (out.length >= MAX_EACH) break;
  }
  return out;
}

// enlaces: con https:// o www., o un dominio con una terminación conocida (no archivos como informe.pdf)
const TLDS = 'com|co|org|net|io|dev|app|ai|es|mx|ar|cl|pe|edu|gov|info|me|tv|ly|gg|xyz|site|store|shop|online|tech|blog|us|uk|ca|de|fr|it|br|eu|link|page|so|to|fm|nz|au|in|jp';
const URL_RE = new RegExp(`(?<![@\\w.-])((?:https?:\\/\\/)?(?:www\\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:${TLDS})(?::\\d{2,5})?(?:\\/[^\\s<>"'«»]*)?)`, 'gi');
function findLinks(text) {
  const out = [];
  const src = String(text || '');
  URL_RE.lastIndex = 0;
  let m;
  while ((m = URL_RE.exec(src))) {
    let raw = m[1].replace(/[),.;:!?»]+$/, '');
    if (src[m.index + m[0].length] === '@') continue; // parte de un correo
    const host = raw.replace(/^https?:\/\//i, '').split(/[/:]/)[0].toLowerCase();
    if (!host.includes('.')) continue;
    const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let parsed;
    try { parsed = new URL(url); } catch { continue; }
    if (!/^https?:$/.test(parsed.protocol)) continue;
    if (out.some((l) => l.url === parsed.href)) continue;
    out.push({ url: parsed.href, host: host.replace(/^www\./, ''), index: m.index });
    if (out.length >= MAX_EACH) break;
  }
  return out;
}

/** El título del evento para agendar (siempre lo puedes cambiar antes de guardar). */
const GREETING = /^(?:hola|buen[oa]s|hi|hello|hey|estimad|querid|saludos|dear)\b/i;
function eventTitle(text, date) {
  const src = String(text || '');
  const good = (l) => {
    EMAIL.lastIndex = 0;
    return l && l.length >= 3 && /[a-záéíóúñ]{3}/i.test(l) && !EMAIL.test(l);
  };
  const tidy = (s) => s.replace(/[·|•–—]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:[,:;-]\s*)+/, '').replace(/(?:\s*[,:;-])+$/, '')
    .replace(/(?:^|\s+)(?:el|la|los|las|de|del|a|a las|on|at|the|el dia|para|desde|hasta)$/i, '').trim();
  const words = (s) => (s.match(/[a-záéíóúñ]{2,}/gi) || []).length;
  // la frase donde está la fecha (hasta un punto, punto y coma o salto de línea)
  const cut = /[.;\n](?:\s|$)|\n/g;
  let start = 0;
  let m;
  while ((m = cut.exec(src)) && m.index < date.index) start = m.index + m[0].length;
  cut.lastIndex = date.end;
  const endM = cut.exec(src);
  const end = endM ? endM.index : src.length;
  const before = tidy(src.slice(start, date.index));
  const after = tidy(src.slice(date.end, end));
  // 1) «La demo es el viernes … en la sala 2»: lo que dice la frase, sin la fecha
  if (words(before) >= 2 && !GREETING.test(before)) return clip(tidy(`${before} ${words(after) <= 6 ? after : ''}`));
  // 2) un cartel o una invitación: el título va en las líneas justo antes de la fecha
  const lineStart = src.lastIndexOf('\n', date.index - 1) + 1;
  const prev = src.slice(0, lineStart).split('\n').map((l) => l.trim());
  const head = [];
  for (let i = prev.length - 1; i >= 0 && head.length < 2; i--) {
    const l = prev[i];
    if (!l) { if (head.length) break; continue; }
    const digits = (l.match(/\d/g) || []).length;
    if (l.length > 50 || digits / l.length > 0.25 || GREETING.test(l) || /[,:]$/.test(l) || !good(l)) break;
    head.unshift(l);
  }
  if (head.length && head.join(' ').length <= 60) return clip(tidy(head.join(' ')));
  // 3) lo que sigue a la fecha en su frase («Entrega 15/01» → «Entrega»; «… 18:00 Cierre del mes»)
  const rest = tidy(`${before} ${after}`);
  if (good(rest)) return clip(rest);
  // 4) la primera línea con palabras
  for (const l of src.split('\n').map((x) => x.trim())) {
    if (good(l) && !GREETING.test(l)) return clip(tidy(l));
  }
  return '';
}
function clip(s) {
  const t = s.replace(/[:.\s]+$/, '');
  const c = t.charAt(0).toUpperCase() + t.slice(1);
  return c.length > 60 ? `${c.slice(0, 59).replace(/\s+\S*$/, '').trimEnd()}…` : c;
}

/**
 * Todos los pasos que siguen, en el orden en que salen en el texto.
 * [{ kind: 'date', date, time, title, label, past, unsure, note }, { kind: 'phone', value, label },
 *  { kind: 'email', value, label }, { kind: 'link', url, host, label }]
 */
function detect(text, { now = Date.now(), hour12 = false } = {}) {
  const src = String(text || '').slice(0, 20000);
  if (!src.trim()) return [];
  const out = [];
  const emails = findEmails(src);
  // un correo no es un enlace ni un teléfono
  const masked = emails.reduce((s, e) => s.slice(0, e.index) + ' '.repeat(e.value.length) + s.slice(e.index + e.value.length), src);
  for (const d of findDates(masked, now)) {
    const title = eventTitle(src, d);
    out.push({ kind: 'date', date: d.date, time: d.time || null, title, past: d.past, unsure: d.unsure, note: d.note, index: d.index, label: `Agendar ${shortWhen(d.date, d.time, now, hour12)}` });
  }
  const dateSpans = out.map((d) => [d.index, d.index + 1]);
  for (const p of findPhones(masked)) {
    if (dateSpans.some(([a]) => a === p.index)) continue;
    out.push({ kind: 'phone', value: p.value, index: p.index, label: `Copiar ${p.value}` });
  }
  for (const e of emails) out.push({ kind: 'email', value: e.value, index: e.index, label: 'Copiar correo' });
  for (const l of findLinks(masked)) out.push({ kind: 'link', url: l.url, host: l.host, index: l.index, label: 'Abrir enlace' });
  return out.sort((a, b) => a.index - b.index).map(({ index, ...rest }) => rest);
}

module.exports = { detect, findDates, findPhones, findEmails, findLinks, eventTitle, shortWhen, formatTime };
