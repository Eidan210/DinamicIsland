// =============================================================================
//  main/plus/sdk-core.js — Avisos que mandan tus scripts y plugins
// -----------------------------------------------------------------------------
//  POST /notice al servidor local de Michi (127.0.0.1, con el token), o el
//  comando «michi-aviso "Título" "Texto"» que Michi deja en %APPDATA%\notch.
//    { "title": "Copia lista", "text": "Fotos de diciembre", "tone": "success", "id": "copia" }
//  Aquí se revisa lo que llega y se limita cuántos avisos por minuto.
// =============================================================================

'use strict';

const TONES = new Set(['info', 'success', 'warning']);
const PER_MINUTE = 10;

function text(value, max) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** Devuelve el aviso limpio o null. Nunca deja el tono «peligro» ni sonidos. */
function cleanNotice(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const title = text(body.title, 60);
  if (!title) return null;
  const rawId = typeof body.id === 'string' ? body.id.trim() : '';
  const id = /^[\w.-]{1,32}$/.test(rawId) ? rawId : '';
  return {
    key: `sdk:${id || title.toLowerCase().replace(/[^\w]+/g, '-').slice(0, 32)}`,
    title,
    text: text(body.text, 160),
    tone: TONES.has(body.tone) ? body.tone : 'info',
  };
}

/** Ventana de un minuto: true si aún cabe otro aviso. Muta `times`. */
function allow(times, now) {
  while (times.length && now - times[0] > 60000) times.shift();
  if (times.length >= PER_MINUTE) return false;
  times.push(now);
  return true;
}

module.exports = { cleanNotice, allow, PER_MINUTE };
