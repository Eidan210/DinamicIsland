// =============================================================================
//  main/plus/translate-sel-core.js — Traductor por selección, sin Electron
// -----------------------------------------------------------------------------
//  Limpia el texto seleccionado y decide a qué idioma traducirlo: con «auto»,
//  lo que está en español va al inglés y todo lo demás al español.
// =============================================================================

'use strict';

// El traductor de Notch acepta hasta 800 caracteres por petición.
const MAX_CHARS = 800;
const TARGETS = Object.freeze(['auto', 'es', 'en', 'pt', 'fr', 'de', 'it', 'ja', 'ko', 'zh']);
const DEFAULT_SHORTCUT = 'Control+Alt+R';

const SPANISH = new Set('el la los las de del que y en un una es por para con no se lo al como pero más mas está esta son muy también ya hay qué cómo porque cuando donde yo tú usted nosotros'.split(' '));
const ENGLISH = new Set('the and is of to in that it for you with on are this be was have not but what all can will your from they we at by an or if do my so'.split(' '));

/** ¿El texto parece español? (letras propias y palabras frecuentes). */
function looksSpanish(text) {
  const value = String(text || '').toLowerCase();
  let score = /[ñ¿¡]/.test(value) ? 3 : 0;
  if (/[áéíóú]/.test(value)) score += 1;
  for (const word of value.split(/[^\p{L}]+/u)) {
    if (SPANISH.has(word)) score += 1;
    if (ENGLISH.has(word)) score -= 1;
  }
  return score > 0;
}

function cleanTarget(value) {
  const code = String(value || '').trim();
  return TARGETS.includes(code) ? code : 'auto';
}

/** El idioma de destino para este texto. */
function pickTarget(text, setting) {
  const target = cleanTarget(setting);
  if (target !== 'auto') return target;
  return looksSpanish(text) ? 'en' : 'es';
}

/** El texto seleccionado, sin espacios de sobra y con el límite del traductor. */
function cleanSelection(raw) {
  const text = String(raw || '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim();
  if (text.length <= MAX_CHARS) return { text, cut: false };
  const slice = text.slice(0, MAX_CHARS);
  const space = slice.lastIndexOf(' ');
  return { text: (space > MAX_CHARS * 0.7 ? slice.slice(0, space) : slice).trim(), cut: true };
}

module.exports = { MAX_CHARS, TARGETS, DEFAULT_SHORTCUT, looksSpanish, cleanTarget, pickTarget, cleanSelection };
