'use strict';

// =============================================================================
//  main/plus/agent-steps-core.js — Pasos visibles del agente (lógica pura)
// -----------------------------------------------------------------------------
//  Cada acción de la IA sobre tu PC se vuelve un paso con texto claro. Los que
//  tocan algo (clic, escribir, teclas, arrastrar) esperan tu «Permitir». Los
//  que parecen enviar, pagar o confirmar salen marcados para que los mires
//  dos veces.
// =============================================================================

const NEEDS_OK = ['click', 'double_click', 'right_click', 'drag', 'type', 'key'];
const MAX_STEPS = 8;
const DECIDE_MS = 2 * 60 * 1000;
const CAREFUL = /\b(enviar|env[ií]a|submit|send|publicar|post|comprar|pagar|pay|buy|confirmar|confirm|aceptar|accept|firmar|sign|borrar|eliminar|delete|guardar|save|siguiente|next)\b/i;

const clip = (value, max) => {
  const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

function needsOk(action) {
  return NEEDS_OK.includes(action);
}

/** El texto del paso: el motivo que da la IA o uno claro según la acción. */
function stepText(args = {}) {
  const reason = clip(args.reason, 80);
  if (reason) return reason.charAt(0).toUpperCase() + reason.slice(1);
  switch (args.action) {
    case 'screenshot': return 'Mirar la pantalla';
    case 'wait': return 'Esperar a la aplicación';
    case 'move': return 'Mover el ratón';
    case 'scroll': return args.direction === 'up' ? 'Subir en la página' : 'Bajar en la página';
    case 'click': return 'Hacer clic';
    case 'double_click': return 'Abrir con doble clic';
    case 'right_click': return 'Abrir el menú';
    case 'drag': return 'Arrastrar';
    case 'type': return `Escribir «${clip(args.text, 40)}»`;
    case 'key': return `Pulsar ${(args.keys || []).join('+')}`;
    default: return 'Usar tu equipo';
  }
}

/** Lo que hará de verdad al escribir o pulsar teclas: el motivo que da la IA no basta para darle permiso. */
function stepDetail(args = {}) {
  if (args.action === 'type') return clip(args.text, 600);
  if (args.action === 'key' && args.keys?.length) return args.keys.join(' + ');
  return '';
}

/** ¿Podría este paso enviar, pagar o confirmar algo? */
function isCareful(args = {}) {
  if (args.action === 'key' && (args.keys || []).includes('ENTER')) return true;
  if (args.action === 'type' && /\n/.test(String(args.text || ''))) return true;
  return CAREFUL.test(String(args.reason || ''));
}

/** Añade un paso y deja solo los últimos. */
function pushStep(steps, step) {
  return [...steps, step].slice(-MAX_STEPS);
}

/** Lo que la IA lee cuando no le dejas dar el paso. */
function skippedReply() {
  return 'La persona no permitió este paso. No lo repitas igual: dile qué querías hacer y por qué, o prueba otra forma.';
}

module.exports = { NEEDS_OK, MAX_STEPS, DECIDE_MS, needsOk, stepText, stepDetail, isCareful, pushStep, skippedReply };
