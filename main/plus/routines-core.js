'use strict';

// =============================================================================
//  main/plus/routines-core.js — Comandos de voz propios (Premium), la lógica
// -----------------------------------------------------------------------------
//  Tú eliges la frase («modo clase», «buenas noches») y qué hace Michi al oírla:
//  cambiar de perfil, empezar o parar Focus, la música, abrir una app o decir
//  una frase. Solo una lista cerrada de pasos: nada de comandos ni scripts.
//  Se usa con «Hey Michi» y con «Pedírselo a Michi» en la paleta (Ctrl+K).
//  Sin Electron: lo prueba test/plus-tanda-f.test.js.
// =============================================================================

const { normalize, stripWake } = require('../hey-michi-core');

const MAX_ROUTINES = 12;
const MAX_STEPS = 4;
const STEP_VALUES = {
  profile: ['clase', 'gaming', 'noche', 'restore'],
  focus: ['start', 'stop'],
  media: ['play', 'pause', 'next'],
};
const STEP_TYPES = ['profile', 'focus', 'media', 'open', 'say'];

const DEFAULT_ROUTINES = [
  { phrase: 'modo clase', steps: [{ type: 'profile', value: 'clase' }, { type: 'say', value: 'Modo clase listo. Suerte.' }] },
  { phrase: 'modo juego', steps: [{ type: 'profile', value: 'gaming' }] },
  { phrase: 'buenas noches', steps: [{ type: 'profile', value: 'noche' }, { type: 'media', value: 'pause' }, { type: 'say', value: 'Buenas noches.' }] },
  { phrase: 'vuelve a lo normal', steps: [{ type: 'profile', value: 'restore' }] },
];

const plain = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function cleanStep(raw) {
  if (!raw || typeof raw !== 'object' || !STEP_TYPES.includes(raw.type)) return null;
  if (STEP_VALUES[raw.type]) return STEP_VALUES[raw.type].includes(raw.value) ? { type: raw.type, value: raw.value } : null;
  const value = plain(raw.value, raw.type === 'open' ? 60 : 120);
  return value ? { type: raw.type, value } : null;
}

/** Deja la lista de settings.json en algo seguro (frases únicas, pasos válidos). */
function cleanRoutines(raw) {
  if (!Array.isArray(raw)) return DEFAULT_ROUTINES.map(routine => ({ ...routine, steps: routine.steps.map(step => ({ ...step })) }));
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (out.length >= MAX_ROUTINES) break;
    if (!item || typeof item !== 'object') continue;
    const phrase = plain(item.phrase, 40);
    const key = normalize(phrase);
    if (key.length < 3 || seen.has(key)) continue;
    const steps = (Array.isArray(item.steps) ? item.steps : []).map(cleanStep).filter(Boolean).slice(0, MAX_STEPS);
    if (!steps.length) continue;
    seen.add(key);
    out.push({ phrase, steps });
  }
  return out;
}

/**
 * ¿La frase oída es uno de tus comandos? Vale la frase exacta o la frase dentro
 * de una orden corta («pon el modo clase»). Gana la frase más larga.
 */
function matchRoutine(heard, routines) {
  const text = stripWake(heard);
  if (!text) return null;
  let best = null;
  for (const routine of cleanRoutines(routines)) {
    const key = normalize(routine.phrase);
    const exact = text === key;
    const inside = !exact && text.length <= key.length + 14 && new RegExp(`(?:^| )${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: |$)`).test(text);
    if ((exact || inside) && (!best || key.length > normalize(best.phrase).length)) best = routine;
  }
  return best;
}

const PROFILE_SAY = { clase: 'Modo clase', gaming: 'Modo juego', noche: 'Modo noche', restore: 'Todo como antes' };
const MEDIA_SAY = { play: 'música en marcha', pause: 'música en pausa', next: 'siguiente canción' };

/** Texto corto de un paso, para la Casa («Perfil Clase», «Abre Spotify»). */
function describeStep(step) {
  switch (step.type) {
    case 'profile': return step.value === 'restore' ? 'Volver a lo normal' : `Perfil ${PROFILE_SAY[step.value].replace('Modo ', '').replace(/^./, c => c.toUpperCase())}`;
    case 'focus': return step.value === 'start' ? 'Empezar Focus' : 'Parar Focus';
    case 'media': return MEDIA_SAY[step.value].replace(/^./, c => c.toUpperCase());
    case 'open': return `Abrir ${step.value}`;
    case 'say': return `Decir «${step.value}»`;
    default: return '';
  }
}

/** La respuesta de la isla tras el comando: la frase «say» o un resumen. */
function replyFor(routine, results) {
  const said = routine.steps.find(step => step.type === 'say');
  const failed = results.filter(result => result && result.ok === false);
  if (failed.length) return `«${routine.phrase}»: ${failed.map(result => result.reason).join(' ')}`.slice(0, 160);
  if (said) return said.value;
  const first = routine.steps[0];
  if (first.type === 'profile') return `${PROFILE_SAY[first.value]}.`;
  return `Hecho: «${routine.phrase}».`;
}

module.exports = { MAX_ROUTINES, MAX_STEPS, STEP_TYPES, STEP_VALUES, DEFAULT_ROUTINES, cleanStep, cleanRoutines, matchRoutine, describeStep, replyFor };
