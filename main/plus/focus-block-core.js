// =============================================================================
//  main/plus/focus-block-core.js — Focus con bloqueo (Premium), la lógica
// -----------------------------------------------------------------------------
//  Durante un bloque de Focus, si pasas a una app o a una página de tu lista,
//  la isla la minimiza y te lo recuerda. Las páginas se reconocen por el título
//  de la ventana del navegador (YouTube, Instagram…): no se toca el archivo
//  hosts ni hace falta ser administrador. Sin Electron: lo prueba
//  test/plus-tanda3.test.js.
// =============================================================================

'use strict';

const BROWSERS = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'opera_gx', 'vivaldi', 'arc', 'zen', 'librewolf', 'waterfox']);
const DEFAULT_SITES = 'youtube.com, instagram.com, tiktok.com, facebook.com, reddit.com';
// Nombres que los títulos usan en lugar del dominio.
const SITE_NAMES = { 'x.com': ['x', 'twitter'], 'twitter.com': ['x', 'twitter'], 'web.whatsapp.com': ['whatsapp'], 'netflix.com': ['netflix'] };

/** "Discord, steam.exe ,  " → ["discord", "steam"] */
function parseApps(text) {
  return [...new Set(String(text || '').split(/[,;\n]/).map(item => item.trim().toLowerCase().replace(/\.exe$/, ''))
    .filter(item => /^[\p{L}\p{N} ._-]{2,60}$/u.test(item)))].slice(0, 30);
}

/** "https://www.YouTube.com/feed, tiktok.com" → ["youtube.com", "tiktok.com"] */
function parseSites(text) {
  return [...new Set(String(text || '').split(/[,;\s]+/).map(item => item.trim().toLowerCase()
    .replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, ''))
    .filter(item => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(item)))].slice(0, 30);
}

/** Las palabras que delatan un sitio en el título: youtube.com → ["youtube"]. */
function siteWords(site) {
  if (SITE_NAMES[site]) return SITE_NAMES[site];
  const labels = site.split('.');
  const name = labels.length > 1 ? labels[labels.length - 2] : labels[0];
  return name.length >= 4 ? [name] : [site];
}

const escapeRe = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function titleHas(title, word) {
  // Palabra suelta: «x» en «Inicio / X» sí, en «Excel» no.
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(word)}([^\\p{L}\\p{N}]|$)`, 'iu').test(title);
}

/**
 * ¿La ventana en primer plano está en la lista?
 * @returns {null|{kind:'app'|'site', name:string}}
 */
function matchBlocked({ rawName, appName, title }, { apps = [], sites = [] }) {
  const proc = String(rawName || '').toLowerCase().replace(/\.exe$/, '');
  if (!proc) return null;
  const friendly = String(appName || '').toLowerCase();
  const app = apps.find(item => item === proc || (friendly && item === friendly));
  if (app) return { kind: 'app', name: appName || rawName };
  if (!BROWSERS.has(proc)) return null;
  const text = String(title || '');
  const site = sites.find(item => siteWords(item).some(word => titleHas(text, word)));
  return site ? { kind: 'site', name: site } : null;
}

/** Solo durante un bloque de Focus en marcha (no en los descansos). */
function focusActive(pomodoro) {
  return pomodoro?.status === 'running' && pomodoro.phase === 'focus';
}

module.exports = { BROWSERS, DEFAULT_SITES, parseApps, parseSites, siteWords, matchBlocked, focusActive };
