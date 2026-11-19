// =============================================================================
//  main/links.js — Los links de config/links.json
// -----------------------------------------------------------------------------
//  Lee y valida los links. La página solo recibe nombre, inicial, color y
//  logo: para abrir uno pide su número y aquí lo abrimos con shell.openExternal.
//  Los logos salen de Simple Icons, sin conexión (main/link-logos.js).
// =============================================================================

'use strict';

const { shell } = require('electron');
const { createHash } = require('node:crypto');
const { readConfigJson, updateLinksConfig } = require('./config');
const { sendToRenderer } = require('./bridge');
const { findLogos } = require('./link-logos');

// Por seguridad, los links solo pueden ser páginas web o correos.
const ALLOWED_LINK_PROTOCOLS = ['http:', 'https:', 'mailto:'];

// Colores para los links que no indican "color" en links.json.
const LINK_PALETTE = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#748ffc', '#da77f2', '#f783ac'];

let links = []; // links ya validados (con su url): la página nunca recibe las urls

/** Lee links.json y se queda solo con los links válidos. Devuelve cuántos hay. */
function loadLinks() {
  const data = readConfigJson('links.json');
  if (data === undefined) {
    links = [];
  } else if (!Array.isArray(data)) {
    console.warn('[links] links.json debe ser una lista: [ { "name": "...", "url": "..." } ]');
    links = [];
  } else {
    links = data.map(normalizeLink).filter(Boolean);
  }
  addLogos(links);
  return links.length;
}

/**
 * Pone a cada link su logo (si lo hay). Sin "color" en links.json, el círculo
 * toma el color de la marca (el verde de Spotify, el rojo de YouTube...).
 */
function addLogos(list) {
  const logos = findLogos(list.map(({ name, url, iconRequest }) => ({ name, url, icon: iconRequest })));
  list.forEach((link, index) => {
    const logo = logos[index];
    link.logo = logo ? { path: logo.path, title: logo.title } : null;
    if (logo && !link.hasColor) {
      link.color = logo.hex;
      link.textColor = isLightColor(logo.hex) ? '#111111' : '#ffffff';
    }
  });
}

/** Revisa un link de links.json y completa lo que falte (color, inicial...). */
function normalizeLink(entry, index) {
  const label = `El link nº ${index + 1}`;
  if (!entry || typeof entry !== 'object') {
    console.warn(`[links] ${label} no es un objeto { ... }. Lo ignoro.`);
    return null;
  }

  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  if (!name) {
    console.warn(`[links] ${label} no tiene "name". Lo ignoro.`);
    return null;
  }

  let url = null;
  let localPath = null;
  if (typeof entry.path === 'string' && entry.path.trim()) {
    localPath = entry.path.trim();
  } else {
    try {
      url = new URL(String(entry.url ?? '').trim());
      if (!ALLOWED_LINK_PROTOCOLS.includes(url.protocol)) {
        console.warn(`[links] "${name}": solo se permiten links http://, https:// o mailto:. Lo ignoro.`);
        return null;
      }
    } catch {
      console.warn(`[links] "${name}": debe tener una "url" válida o una ruta "path" local. Lo ignoro.`);
      return null;
    }
  }

  const hasColor = isHexColor(entry.color);
  const color = hasColor ? expandHex(entry.color) : pickColor(name);
  // Array.from separa bien los emojis (que ocupan 2 "caracteres" en JS).
  const customInitial = typeof entry.initial === 'string' ? entry.initial.trim() : '';
  const initial = customInitial
    ? Array.from(customInitial).slice(0, 2).join('')
    : Array.from(name)[0].toUpperCase();

  return {
    id: createHash('sha256').update(JSON.stringify([name, url?.href || localPath, color, initial, entry.icon])).digest('hex').slice(0, 20),
    name,
    url: url ? url.href : null,
    path: localPath,
    color,
    hasColor,
    initial,
    textColor: isLightColor(color) ? '#111111' : '#ffffff', // texto legible sobre el color
    host: localPath ? 'local' : url.protocol === 'mailto:' ? url.pathname : url.hostname,
    iconRequest: readIconField(entry, name, Boolean(customInitial)),
  };
}

/**
 * El campo "icon" de links.json:
 *   "spotify" o "Google Drive" → ese logo de Simple Icons
 *   false o "none"             → sin logo (la inicial)
 *   (sin "icon")               → lo buscamos solos; si pusiste "initial", la inicial
 * Devuelve el texto, false (sin logo) o undefined (buscarlo solos).
 */
function readIconField(entry, name, hasCustomInitial) {
  const { icon } = entry;
  if (icon === false || icon === null) return false;
  if (typeof icon === 'string') {
    const text = icon.trim();
    return !text || text.toLowerCase() === 'none' ? false : text;
  }
  if (icon !== undefined) console.warn(`[links] "${name}": "icon" debe ser un texto ("spotify") o false. Lo ignoro.`);
  return hasCustomInitial ? false : undefined;
}

/** Lo que ve la página: todo menos la url (para abrir un link, pide su número). */
function getLinksForRenderer() {
  return links.map(({ id, name, color, initial, textColor, host, logo }) => ({ id, name, color, initial, textColor, host, logo }));
}

function getLinkDetails(id) {
  const link = links.find(item => item.id === id);
  return link ? { id: link.id, name: link.name, url: link.path || link.url, local: Boolean(link.path), color: link.hasColor ? link.color : '' } : null;
}

function saveLink(id, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'invalid' };
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  if (!name || name.length > 80) return { ok: false, error: 'invalid-name' };
  if (typeof value.url !== 'string' || value.url.length > 2048) return { ok: false, error: 'invalid-url' };
  if (value.color && !isHexColor(value.color)) return { ok: false, error: 'invalid-color' };
  const result = updateLinksConfig(data => {
    const normalized = data.map(normalizeLink);
    const index = id ? normalized.findIndex(item => item?.id === id) : -1;
    if (id && index < 0) return { error: 'not-found' };
    if (!id && normalized.filter(Boolean).length >= 64) return { error: 'full' };
    const previous = index >= 0 ? normalized[index] : null;
    const local = previous?.path && value.url.trim() === previous.path;
    let url = value.url.trim();
    if (!local) {
      if (!/^[a-z][a-z\d+.-]*:/i.test(url)) url = `https://${url}`;
      try {
        const parsed = new URL(url);
        if (!ALLOWED_LINK_PROTOCOLS.includes(parsed.protocol) || parsed.username || parsed.password || (parsed.protocol !== 'mailto:' && !parsed.hostname) || (parsed.protocol === 'mailto:' && !parsed.pathname.includes('@'))) return { error: 'invalid-url' };
        url = parsed.href;
      } catch { return { error: 'invalid-url' }; }
      if (normalized.some((item, at) => at !== index && item?.url === url)) return { error: 'duplicate' };
    }
    const entry = { ...(index >= 0 ? data[index] : {}), name };
    if (!local) { entry.url = url; delete entry.path; }
    if (value.color) entry.color = expandHex(value.color); else delete entry.color;
    const next = [...data];
    if (index >= 0) next[index] = entry; else next.push(entry);
    return next;
  });
  if (!result.ok) return result;
  loadLinks();
  const list = getLinksForRenderer();
  sendToRenderer('links:changed', list);
  return { ok: true, links: list };
}

function removeLink(id) {
  const result = updateLinksConfig(data => {
    const index = data.findIndex((item, at) => normalizeLink(item, at)?.id === id);
    return index < 0 ? { error: 'not-found' } : data.filter((_, at) => at !== index);
  });
  if (!result.ok) return result;
  loadLinks();
  const list = getLinksForRenderer();
  sendToRenderer('links:changed', list);
  return { ok: true, links: list };
}

function openLink(index) {
  const link = Number.isInteger(index) ? links[index] : undefined;
  if (!link) return;
  if (link.path) {
    shell.openPath(link.path).then((err) => {
      if (err) console.warn(`[links] No se pudo abrir ruta ${link.path}: ${err}`);
    }).catch((error) => {
      console.warn(`[links] Error abriendo ruta ${link.path}: ${error.message}`);
    });
  } else if (link.url) {
    shell.openExternal(link.url).catch((error) => {
      console.warn(`[links] No se pudo abrir ${link.url}: ${error.message}`);
    });
  }
}

function isHexColor(value) {
  return typeof value === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim());
}

/** "#abc" → "#aabbcc" */
function expandHex(value) {
  const hex = value.trim().slice(1);
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  return `#${full.toLowerCase()}`;
}

/** Elige siempre el mismo color de la paleta para el mismo nombre. */
function pickColor(text) {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return LINK_PALETTE[hash % LINK_PALETTE.length];
}

/** ¿Es un color claro? (entonces el texto encima va en negro) */
function isLightColor(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
}

module.exports = { loadLinks, getLinksForRenderer, openLink, getLinkDetails, saveLink, removeLink };
