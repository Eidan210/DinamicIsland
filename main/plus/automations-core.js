// =============================================================================
//  main/plus/automations-core.js — Automatizaciones (Premium): reglas, sin Electron
// -----------------------------------------------------------------------------
//  «Cuando pase X, haz Y». Una lista corta y cerrada de disparadores y
//  acciones, para que una regla nunca pueda hacer algo peligroso:
//    Cuando: abres una app · es una hora · conectas o quitas el cargador ·
//            empiezas a jugar · se abre Michi
//    Haz:    empezar Focus · poner el volumen · silenciar · pausar o seguir la
//            música · enseñar un recordatorio · abrir una página (https)
// =============================================================================

'use strict';

const MAX_RULES = 20;
const COOLDOWN_MS = 60 * 1000;
const WHEN = ['app', 'time', 'charger', 'game', 'startup'];
const DO = ['focus', 'volume', 'mute', 'music', 'notice', 'open'];

const clean = (value, length) => typeof value === 'string' ? value.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, length) : '';

function cleanUrl(value) {
  const text = clean(value, 300);
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    if (url.username || url.password) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function cleanWhen(raw) {
  const type = WHEN.includes(raw?.type) ? raw.type : '';
  if (!type) return null;
  if (type === 'app') {
    const value = clean(raw.value, 60).replace(/\.exe$/i, '');
    return value ? { type, value } : null;
  }
  if (type === 'time') return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.value) ? { type, value: raw.value } : null;
  if (type === 'charger') return { type, value: raw.value === 'off' ? 'off' : 'on' };
  return { type, value: '' };
}

function cleanDo(raw) {
  const type = DO.includes(raw?.type) ? raw.type : '';
  if (!type) return null;
  if (type === 'volume') {
    const value = Math.round(Number(raw.value));
    return Number.isFinite(value) && value >= 0 && value <= 100 ? { type, value } : null;
  }
  if (type === 'music') return { type, value: raw.value === 'play' ? 'play' : 'pause' };
  if (type === 'notice') {
    const value = clean(raw.value, 120);
    return value ? { type, value } : null;
  }
  if (type === 'open') {
    const value = cleanUrl(raw.value);
    return value ? { type, value } : null;
  }
  return { type, value: '' };
}

/** Deja solo reglas válidas (lo usa config.js al leer settings.json). */
function normalizeRules(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const ids = new Set();
  for (const raw of list.slice(0, MAX_RULES)) {
    const when = cleanWhen(raw?.when);
    const action = cleanDo(raw?.do);
    if (!when || !action) continue;
    let id = typeof raw.id === 'string' && /^[a-z0-9]{1,16}$/.test(raw.id) ? raw.id : '';
    if (!id || ids.has(id)) id = `r${out.length}${Math.abs(hash(JSON.stringify([when, action]))).toString(36)}`.slice(0, 16);
    ids.add(id);
    out.push({ id, on: raw.on !== false, when, do: action });
  }
  return out;
}

function hash(text) {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) | 0;
  return h;
}

/**
 * ¿Qué reglas se disparan con este evento?
 * event: { type: 'app'|'time'|'charger'|'game'|'startup', value }
 * fired: Map id → última vez (para no repetir en menos de un minuto).
 */
function match(rules, event, { now, fired }) {
  const out = [];
  for (const rule of rules) {
    if (!rule.on || rule.when.type !== event.type) continue;
    if (rule.when.type === 'app' && rule.when.value.toLowerCase() !== String(event.value || '').toLowerCase()) continue;
    if ((rule.when.type === 'time' || rule.when.type === 'charger') && rule.when.value !== event.value) continue;
    const last = fired.get(rule.id);
    if (last !== undefined && now - last < COOLDOWN_MS) continue;
    fired.set(rule.id, now);
    out.push(rule);
  }
  return out;
}

const WHEN_TEXT = {
  app: (v) => `Al abrir ${v}`,
  time: (v) => `A las ${v}`,
  charger: (v) => (v === 'off' ? 'Al quitar el cargador' : 'Al conectar el cargador'),
  game: () => 'Al empezar a jugar',
  startup: () => 'Al abrir Michi',
};
const DO_TEXT = {
  focus: () => 'empezar Focus',
  volume: (v) => `poner el volumen al ${v} %`,
  mute: () => 'silenciar el sonido',
  music: (v) => (v === 'play' ? 'seguir la música' : 'pausar la música'),
  notice: (v) => `recordarte «${v}»`,
  open: (v) => `abrir ${v.replace(/^https?:\/\//, '').replace(/\/$/, '')}`,
};

/** «Al abrir Code, empezar Focus» */
function describeRule(rule) {
  return `${WHEN_TEXT[rule.when.type](rule.when.value)}, ${DO_TEXT[rule.do.type](rule.do.value)}`;
}

module.exports = { MAX_RULES, COOLDOWN_MS, WHEN, DO, cleanUrl, normalizeRules, match, describeRule };
