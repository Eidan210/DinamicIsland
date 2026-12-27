// =============================================================================
//  main/plus/know-me-core.js — Michi te conoce (Premium): la lógica
// -----------------------------------------------------------------------------
//  Una lista corta de cosas sobre ti. Unas las escribes tú («prefiero
//  respuestas cortas»); otras las aprende Michi sola de lo que le cuentas en el
//  chat («me llamo…», «estoy aprendiendo Java», «vivo en Bogotá»), como la
//  memoria de los asistentes conocidos. Solo de tus propias palabras: nunca de
//  lo que lees, de las respuestas de la IA ni de lo que pegas. Nada de salud,
//  dinero, edad, creencias ni secretos. Cada cosa se olvida con un toque y todo
//  se queda en este PC (conoce.json).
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

const KEY = /^[a-z]{2,12}$/;

function cleanStored(raw) {
  const state = newState();
  if (!raw || !Array.isArray(raw.facts)) return state;
  for (const fact of raw.facts.slice(0, MAX_FACTS)) {
    const clean = cleanFact(fact?.text);
    if (!clean.text || typeof fact.id !== 'string' || !/^k[a-z0-9]{1,16}$/.test(fact.id)) continue;
    const item = { id: fact.id, text: clean.text, at: Number(fact.at) || 0 };
    if (fact.source === 'auto') {
      if (SENSITIVE.test(clean.text)) continue;
      item.source = 'auto';
      if (typeof fact.key === 'string' && KEY.test(fact.key)) item.key = fact.key;
    }
    state.facts.push(item);
  }
  return state;
}

const ERRORS = {
  empty: 'Escribe algo que quieras que Michi recuerde.',
  secret: 'Eso parece una contraseña, un documento o un número de cuenta. Michi no guarda esas cosas.',
  full: `Michi ya recuerda ${MAX_FACTS} cosas. Olvida alguna para añadir otra.`,
  repeated: 'Michi ya recuerda eso.',
};

let serial = 0;
const newId = now => `k${Number(now || 0).toString(36)}${(serial++ % 1296).toString(36)}`;

function addFact(state, value, now) {
  const clean = cleanFact(value);
  if (clean.error) return { ok: false, error: ERRORS[clean.error] };
  if (state.facts.some(fact => fold(fact.text) === fold(clean.text))) return { ok: false, error: ERRORS.repeated };
  if (state.facts.length >= MAX_FACTS) return { ok: false, error: ERRORS.full };
  const fact = { id: newId(now), text: clean.text, at: Number(now) || 0 };
  state.facts.unshift(fact);
  return { ok: true, fact };
}

// ---------------------------------------------------------------------------
//  Memoria automática: lo que Michi aprende sola de lo que le cuentas
// ---------------------------------------------------------------------------
const MAX_LEARN = 3;
const MAX_MESSAGE = 600; // un texto más largo suele ser algo pegado, no algo tuyo
// Temas que no se aprenden solos (si quieres, los escribes tú a mano).
const SENSITIVE = /salud|enferm|diagn[oó]st|m[eé]dic|medicament|terapia|psic[oó]l|psiqui|depresi|ansiedad|embaraz|religi|iglesia|pol[ií]tic|partido|sexual|sexo|novi[oa]\b|pareja|deuda|debo plata|salario|sueldo|dinero|plata\b|banco|pr[eé]stamo|abus|suicid|autolesi|droga|alcohol|antecedente|polic[ií]a|c[aá]rcel|demanda|abogad|migra|\bvisa\b|papeles|ilegal|\bedad\b|\ba[ñn]os\b|nac[ií]/i;
// Pedidos para escribir, traducir o imaginar: lo que dicen no es sobre ti.
const NOT_ABOUT_YOU = /^\s*(escribe|escr[ií]beme|redacta|traduce|tradu[cz]|corrige|resume|res[uú]me|imagina|finge|haz de cuenta|act[uú]a como|simula|genera|inventa|haz un|haz una|crea un|crea una|dame un|dame una|completa)\b/i;
const NOW = /\b(hoy|ma[ñn]ana|ahora|ahorita|ayer|esta (semana|tarde|noche)|este (fin|rato)|en un rato|luego|todav[ií]a no|por ahora)\b/i;
const VAGUE = /^(esto|eso|esta|este|esa|ese|aquello|lo que|tu |tus |la respuesta|tu respuesta|que |cuando |si |como )/i;

/** Corta el valor en la primera coma de cambio de tema y lo deja limpio. */
function trimValue(value) {
  return String(value || '')
    .split(/\s+(?:pero|aunque|as[ií] que|entonces|porque|y quiero|y necesito|y me|y no|y tambi[eé]n)\s+|[,;:()"«»]/i)[0]
    .replace(/[.!¡…\s]+$/u, '').trim().slice(0, 80);
}

function nameValue(value) {
  const match = /^([A-ZÁÉÍÓÚÑ][\p{L}'-]{1,24})(\s+[A-ZÁÉÍÓÚÑ][\p{L}'-]{1,24})?/u.exec(String(value || '').trim());
  return match ? match[0] : '';
}

// [patrón, cómo se guarda, clave] — con clave, lo nuevo reemplaza a lo de antes.
const RULES = [
  [/\b(?:me llamo|mi nombre es|puedes llamarme|ll[aá]mame)\s+(.+)/i, v => (v = nameValue(v)) && `Se llama ${v}`, 'name'],
  [/\bvivo en\s+(.+)/i, v => `Vive en ${v}`, 'city'],
  [/\bsoy de\s+([A-ZÁÉÍÓÚÑ].+)/u, v => `Es de ${v}`, 'from'],
  [/\btrabajo (como|en|de)\s+(.+)/i, (v, prep) => `Trabaja ${prep.toLowerCase()} ${v}`, 'work'],
  [/\bestoy aprendiendo\s+(.+)/i, v => `Está aprendiendo ${v}`],
  [/\b(?:estudio|estoy estudiando)\s+(.+)/i, v => `Estudia ${v}`],
  [/\bprogramo en\s+(.+)/i, v => `Programa en ${v}`],
  [/\bprefiero\s+(.+)/i, v => `Prefiere ${v}`],
  [/\b(no\s+)?me (gusta|gustan|encanta|encantan)\s+(.+)/i, (v, no, verb) => `${no ? 'No le' : 'Le'} ${verb.toLowerCase()} ${v}`],
  [/\b(?:resp[oó]ndeme|cont[eé]stame|h[aá]blame)\s+siempre\s+(.+)/i, v => `Quiere que le respondas ${v}`],
  [/\bsiempre\s+(?:resp[oó]ndeme|cont[eé]stame|h[aá]blame)\s+(.+)/i, v => `Quiere que le respondas ${v}`],
  [/\bmi cumplea[ñn]os es (?:el\s+)?(.+)/i, v => `Su cumpleaños es el ${v}`, 'bday'],
  [/\b(?:recuerda|acu[eé]rdate de|no olvides)\s+que\s+(.+)/i, v => v],
];
const FORGET = /\b(?:olvida|ol[vb][ií]date de|ya no recuerdes)\s+(?:que\s+|lo de\s+|lo que te dije de\s+)?(.+)/i;

/** Lo que se puede aprender de un mensaje tuyo: { learn: [{ text, key }], forget: [texto] }. */
function extractFacts(message) {
  const out = { learn: [], forget: [] };
  const text = String(message || '');
  if (!text.trim() || text.length > MAX_MESSAGE || /```|https?:\/\//.test(text) || NOT_ABOUT_YOU.test(text)) return out;
  if (SECRET.test(text) || LONG_NUMBER.test(text)) return out;
  const sentences = text.split(/(?<=[.!?¿¡])\s+|\n+|\s+y\s+(?=(?:estoy|vivo|trabajo|estudio|prefiero|programo|soy de|me llamo|me gusta|me encanta|no me|mi cumplea))/i);
  for (const raw of sentences) {
    const sentence = raw.replace(/^[\s¡,-]+/, '').replace(/^(hola|oye|bueno|pues|mira|ok|vale|eh)[\s,!]+/i, '').trim();
    if (!sentence || /[?¿]/.test(sentence)) continue;
    if (/^(si|cuando|imagina|supongamos)\b/i.test(sentence) || NOT_ABOUT_YOU.test(sentence)) continue;
    const forget = FORGET.exec(sentence);
    if (forget) {
      const value = trimValue(forget[1]);
      if (value.length >= 3 && !VAGUE.test(value)) out.forget.push(value);
      continue;
    }
    if (SENSITIVE.test(text)) continue; // si el mensaje toca un tema delicado, no aprende nada de él
    for (const [pattern, shape, key] of RULES) {
      const match = pattern.exec(sentence);
      if (!match) continue;
      const groups = match.slice(1);
      const value = trimValue(groups.at(-1));
      if (value.length < 2 || VAGUE.test(value) || (key !== 'bday' && NOW.test(value))) break;
      const fact = shape(value, ...groups.slice(0, -1));
      const clean = cleanFact(fact);
      if (clean.text && !SENSITIVE.test(clean.text)) out.learn.push(key ? { text: clean.text, key } : { text: clean.text });
      break; // una cosa por frase
    }
  }
  out.learn = out.learn.slice(0, MAX_LEARN);
  return out;
}

// Verbos que cambian entre «yo» y «él/ella»: no sirven para saber qué olvidar.
const STOP = new Set(['vivo', 'vive', 'estoy', 'esta', 'aprendiendo', 'trabajo', 'trabaja', 'prefiero', 'prefiere', 'gusta', 'gustan',
  'encanta', 'encantan', 'llamo', 'llama', 'estudio', 'estudia', 'estudiando', 'programo', 'programa', 'siempre', 'mucho', 'tambien']);
const WORDS = text => fold(text).split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= 4 && !STOP.has(word));

/** Si está llena, lo aprendido más viejo deja sitio. false si no se puede: lo que escribiste tú no se borra solo. */
function makeRoom(state) {
  if (state.facts.length < MAX_FACTS) return true;
  const autos = state.facts.filter(fact => fact.source === 'auto');
  if (!autos.length) return false;
  const oldest = autos.reduce((a, b) => (b.at < a.at ? b : a));
  state.facts = state.facts.filter(fact => fact !== oldest);
  return true;
}

/** Aprende de un mensaje con las frases fijas. Devuelve { learned: [fact], forgotten: [fact] }. */
function learn(state, message, now) {
  const found = extractFacts(message);
  const result = { learned: [], forgotten: [] };
  for (const value of found.forget) {
    const words = WORDS(value);
    if (!words.length) continue;
    const gone = state.facts.filter(fact => { const own = fold(fact.text); return words.every(word => own.includes(word)); });
    if (!gone.length || gone.length > 3) continue; // si encaja con demasiadas, no adivina
    state.facts = state.facts.filter(fact => !gone.includes(fact));
    result.forgotten.push(...gone);
  }
  for (const item of found.learn) {
    if (state.facts.some(fact => fold(fact.text) === fold(item.text))) continue;
    if (item.key) {
      const old = state.facts.filter(fact => fact.key === item.key && fact.source === 'auto');
      if (old.length) state.facts = state.facts.filter(fact => !old.includes(fact));
    }
    if (!makeRoom(state)) continue;
    const fact = { id: newId(now), text: item.text, at: Number(now) || 0, source: 'auto' };
    if (item.key) fact.key = item.key;
    state.facts.unshift(fact);
    result.learned.push(fact);
  }
  return result;
}

function removeFact(state, id) {
  const before = state.facts.length;
  state.facts = state.facts.filter(fact => fact.id !== id);
  return state.facts.length !== before;
}

/** Nota para la IA. Vacía si no hay nada que recordar. */
function promptNote(facts) {
  if (!Array.isArray(facts) || !facts.length) return '';
  return 'Lo que sabes del usuario: unas cosas te las pidió recordar y otras las contó en el chat (úsalas solo si vienen al caso y no las repitas sin motivo; si dos se contradicen, vale la primera, que es la más nueva):\n'
    + facts.map(fact => `- ${fact.text}`).join('\n');
}

module.exports = { MAX_FACTS, MAX_LEN, MAX_MESSAGE, ERRORS, SECRET, LONG_NUMBER, SENSITIVE, NOT_ABOUT_YOU, NOW, fold, newId, cleanFact, newState,
  cleanStored, addFact, removeFact, makeRoom, promptNote, extractFacts, learn };
