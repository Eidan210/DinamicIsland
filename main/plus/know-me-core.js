// =============================================================================
//  main/plus/know-me-core.js — Michi te conoce (Premium): la lógica
// -----------------------------------------------------------------------------
//  Una lista corta de cosas que TÚ le pides a Michi que recuerde de ti
//  («prefiero respuestas cortas», «estudio Java en Campuslands»). Michi nunca
//  las adivina ni las saca de lo que lees: solo guarda lo que escribes tú, y
//  cada una se olvida con un toque. Se quedan en este PC (conoce.json).
//  Sin Electron: lo prueba test/plus-tanda-i.test.js.
// =============================================================================

'use strict';

const MAX_FACTS = 40;
const MAX_LEN = 160;

// Lo que no debe guardarse nunca: contraseñas, documentos, tarjetas y cuentas.
const SECRET = /contrase[ñn]a|password|\bclave\b|\bpin\b|c[ée]dula|pasaporte|tarjeta|\bcvv\b|n[úu]mero de cuenta|cuenta bancaria|\bc[óo]digo de (verificaci[óo]n|seguridad)/i;
const LONG_NUMBER = /\d[\d\s-]{7,}\d/;

const fold = text => String(text || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** { text } limpio o { error } ('empty' | 'secret'). */
function cleanFact(value) {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(recuerda|acu[ée]rdate( de)?)\s+que\s+/i, '').slice(0, MAX_LEN).trim();
  if (!text) return { error: 'empty' };
  if (SECRET.test(text) || LONG_NUMBER.test(text)) return { error: 'secret' };
  return { text: text.charAt(0).toUpperCase() + text.slice(1) };
}

function newState() {
  return { facts: [] };
}

function cleanStored(raw) {
  const state = newState();
  if (!raw || !Array.isArray(raw.facts)) return state;
  for (const fact of raw.facts.slice(0, MAX_FACTS)) {
    const clean = cleanFact(fact?.text);
    if (!clean.text || typeof fact.id !== 'string' || !/^k[a-z0-9]{1,16}$/.test(fact.id)) continue;
    state.facts.push({ id: fact.id, text: clean.text, at: Number(fact.at) || 0 });
  }
  return state;
}

const ERRORS = {
  empty: 'Escribe algo que quieras que Michi recuerde.',
  secret: 'Eso parece una contraseña, un documento o un número de cuenta. Michi no guarda esas cosas.',
  full: `Michi ya recuerda ${MAX_FACTS} cosas. Olvida alguna para añadir otra.`,
  repeated: 'Michi ya recuerda eso.',
};

function addFact(state, value, now) {
  const clean = cleanFact(value);
  if (clean.error) return { ok: false, error: ERRORS[clean.error] };
  if (state.facts.some(fact => fold(fact.text) === fold(clean.text))) return { ok: false, error: ERRORS.repeated };
  if (state.facts.length >= MAX_FACTS) return { ok: false, error: ERRORS.full };
  const fact = { id: `k${Number(now).toString(36)}${state.facts.length.toString(36)}`, text: clean.text, at: Number(now) || 0 };
  state.facts.unshift(fact);
  return { ok: true, fact };
}

function removeFact(state, id) {
  const before = state.facts.length;
  state.facts = state.facts.filter(fact => fact.id !== id);
  return state.facts.length !== before;
}

/** Nota para la IA. Vacía si no hay nada que recordar. */
function promptNote(facts) {
  if (!Array.isArray(facts) || !facts.length) return '';
  return 'Cosas que el usuario te pidió que recordaras de él (úsalas solo si vienen al caso y no las repitas sin motivo):\n'
    + facts.map(fact => `- ${fact.text}`).join('\n');
}

module.exports = { MAX_FACTS, MAX_LEN, ERRORS, cleanFact, newState, cleanStored, addFact, removeFact, promptNote };
