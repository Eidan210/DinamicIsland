'use strict';

// =============================================================================
//  main/plus/forms-core.js — Rellenar formularios (lógica pura)
// -----------------------------------------------------------------------------
//  Tus datos para formularios se guardan solo en este PC. Con ellos se arma
//  la petición para la IA que usa tu equipo: rellena los campos y se detiene
//  sin enviar. La petición aparece en el chat para que la leas antes de
//  mandarla, y cada clic espera tu «Permitir».
//  No guarda contraseñas, números de documento ni de tarjeta.
// =============================================================================

const FIELDS = [
  ['name', 'Nombre completo', 80],
  ['email', 'Correo', 120],
  ['phone', 'Teléfono', 30],
  ['school', 'Universidad o colegio', 80],
  ['program', 'Carrera o curso', 80],
  ['city', 'Ciudad', 60],
];
const SECRET = /\b(contrase[nñ]a|password|clave|pin|cvv|tarjeta|c[eé]dula|pasaporte|documento)\b/i;

const plain = (value, max) => String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

/** Solo los campos conocidos, como texto corto. */
function cleanProfile(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const out = {};
  for (const [key, , max] of FIELDS) out[key] = plain(source[key], max);
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) out.email = '';
  return out;
}

function filledFields(profile) {
  const clean = cleanProfile(profile);
  return FIELDS.filter(([key]) => clean[key]).map(([key, label]) => [label, clean[key]]);
}

/** La petición que se deja escrita en el chat (tú la mandas). */
function buildFillPrompt(profile, note = '') {
  const fields = filledFields(profile);
  const extra = plain(note, 200);
  const lines = [
    'Rellena el formulario que tengo abierto en pantalla con estos datos míos:',
    ...fields.map(([label, value]) => `- ${label}: ${value}`),
  ];
  if (extra && !SECRET.test(extra)) lines.push(`Además: ${extra}`);
  lines.push('Escribe solo en los campos que correspondan y deja vacío lo que no sepas.');
  lines.push('No pulses Enviar, Guardar, Siguiente ni Enter para mandarlo: cuando termines, detente y dime qué llenaste y qué quedó vacío para que yo lo revise.');
  return lines.join('\n');
}

module.exports = { FIELDS, cleanProfile, filledFields, buildFillPrompt };
