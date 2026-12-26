'use strict';
// =============================================================================
//  main/ai-errores.js — Lo que dice Michi cuando una IA falla
//
//  Los programas de Claude y Gemini cuentan sus fallos en inglés y con palabras
//  de programador. Aquí se pasan a una frase en español que diga qué hacer. El
//  texto original no se pierde: queda en `detail` (se ve al pasar el puntero).
// =============================================================================

const RULES = [
  [/\b(?:401|unauthori[sz]ed)\b|authenticat|not (?:logged|signed) in|isn't signed in|please run \/login|log ?in (?:again|first|required)|invalid (?:api|x-api).?key|credentials?|oauth|token (?:has )?expired/i,
    (ai) => `${ai} no tiene la sesión iniciada. Ábrelo una vez en la terminal, entra con tu cuenta y pulsa Reintentar.`],
  [/\b429\b|rate.?limit|usage.?limit|limit reached|quota|resource.?exhausted|out of credits?|credit balance/i,
    (ai) => `Llegaste al límite de uso de ${ai}. Espera un rato o elige otra IA.`],
  [/overloaded|\b(?:500|502|503|529)\b|service unavailable|internal server error|unavailable/i,
    (ai) => `${ai} está saturado ahora mismo. Prueba en un momento.`],
  [/ENOTFOUND|ECONN|EAI_AGAIN|ETIMEDOUT|getaddrinfo|fetch failed|network|offline|socket hang up|connection (?:error|refused|reset|closed)|unable to connect|timed? ?out/i,
    (ai) => `No hay conexión con ${ai}. Revisa tu internet y vuelve a intentarlo.`],
  [/model\b[^.]*\b(?:not (?:found|exist|supported|available)|does not exist|invalid|unknown)|(?:unknown|invalid) model|\b404\b/i,
    (ai) => `${ai} no reconoce el modelo elegido. Escoge otro modelo e inténtalo otra vez.`],
  [/unknown (?:option|argument)|unexpected argument|unrecognized (?:option|argument)/i,
    (ai) => `La versión instalada de ${ai} es antigua. Actualízala y vuelve a intentarlo.`],
  [/\b403\b|forbidden|permission denied|access denied/i,
    (ai) => `${ai} no dio permiso para responder con esta cuenta.`],
  [/prompt is too long|context (?:length|window)|too many tokens/i,
    () => 'La conversación es demasiado larga. Empieza una nueva o acorta el mensaje.'],
];

// Los avisos que ya escribe Michi (y cualquier error que venga en español) se quedan como están
const SPANISH = /\b(?:para|con|de|del|la|el|los|las|un|una|sin|tu|se|en|que)\b/gi;
const isSpanish = (text) => /[áéíóúñ¿¡«]/i.test(text) || new Set((text.match(SPANISH) || []).map((word) => word.toLowerCase())).size >= 2;

const plain = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** @returns {{ message: string, detail: string }} la frase para ti y, si cambió, el texto original */
function friendlyAiError(raw, ai = 'La IA') {
  const text = plain(raw);
  if (!text) return { message: `${ai} no pudo responder. Vuelve a intentarlo.`, detail: '' };
  if (isSpanish(text)) return { message: String(raw), detail: '' };
  const rule = RULES.find(([pattern]) => pattern.test(text));
  return { message: rule ? rule[1](ai) : `${ai} no pudo responder. Vuelve a intentarlo.`, detail: text.slice(0, 600) };
}

/** ¿La «respuesta» es en realidad el mismo aviso de error? (Claude lo manda dos veces) */
function isErrorText(text, error) {
  const a = plain(text).toLowerCase();
  const b = plain(error).toLowerCase();
  if (!a || !b) return false;
  return a === b || (Math.min(a.length, b.length) >= 16 && (a.startsWith(b) || b.startsWith(a)));
}

module.exports = { friendlyAiError, isErrorText };
