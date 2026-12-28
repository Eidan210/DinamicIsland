'use strict';

// La conversación tal como la lee la IA de tu equipo: turno por turno, como la espera un modelo de chat. Cada pregunta
// solo añade al final, así que el motor sigue donde iba. Antes iba toda en un solo texto que terminaba distinto en cada
// turno, y Qwen3.5 no sabe retroceder a mitad de un texto: volvía a leer la charla casi entera antes de contestar.

const MAX_CHARS = 12_000; // lo que siempre se manda, como mínimo, de una charla larga
const STEP_CHARS = 3_000; // se recorta de a tramos: mientras el principio no cambie, no hay que releerla

/**
 * `history`: los mensajes del chat. `next`: lo que estás escribiendo y aún no mandas.
 * Devuelve [{ role, content }], siempre empezando por ti y alternando.
 */
function localTurns(history, { next = '', labels = {} } = {}) {
  const turns = [];
  let others = ''; // lo que contestaron Claude, Gemini o ChatGPT va con tu siguiente mensaje: no lo dijo este modelo
  const add = (role, text) => {
    if (turns.at(-1)?.role === role) turns.at(-1).content += `\n\n${text}`; // la respuesta de en medio falló o se canceló
    else turns.push({ role, content: text });
  };
  for (const message of history) {
    if (message.quick || !message.text || message.status !== 'done') continue;
    if (message.role === 'user') { add('user', others + message.text); others = ''; }
    else if (message.provider === 'local') add('assistant', message.text);
    else others += `(${labels[message.provider] || 'Otro asistente'} respondió: ${message.text})\n\n`;
  }
  if (next) add('user', others + next);

  const extra = turns.reduce((sum, turn) => sum + turn.content.length, 0) - MAX_CHARS - STEP_CHARS;
  let drop = extra > 0 ? Math.ceil(extra / STEP_CHARS) * STEP_CHARS : 0;
  while (turns.length > 1 && (drop > 0 || turns[0].role !== 'user')) drop -= turns.shift().content.length;
  return turns;
}

module.exports = { localTurns, MAX_CHARS, STEP_CHARS };
