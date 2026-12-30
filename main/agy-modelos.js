// =============================================================================
//  main/agy-modelos.js — Los modelos que tiene de verdad TU Antigravity
// -----------------------------------------------------------------------------
//  Google cambia los nombres a menudo (Helium es «gemini-helium-xhigh», y Neon,
//  «gemini-4-neon-xhigh»), y agy se niega a responder si el nombre no existe. Por
//  eso Michi no se los inventa: se los pide con `agy models` y guarda la lista.
//    • elegido que ya no está → el mismo modelo con el nivel más parecido;
//    • si tampoco → sin nombre: responde el que tengas puesto en Antigravity.
//  La lista de respaldo solo se usa mientras agy aún no ha contestado.
// =============================================================================

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
let electron = null;
try { electron = require('electron'); } catch {}

const KEEP_MS = 12 * 60 * 60 * 1000;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const FALLBACK = [
  { id: 'gemini-helium-low', name: 'Gemini Helium (Low)' },
  { id: 'gemini-helium-medium', name: 'Gemini Helium (Medium)' },
  { id: 'gemini-helium-high', name: 'Gemini Helium (High)' },
  { id: 'gemini-helium-xhigh', name: 'Gemini Helium (XHigh)' },
];
const QUICK_FAMILIES = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash'];
const QUICK_EFFORT = { fast: 'low', balanced: 'medium', deep: 'xhigh' };

let known = null; // { at, models }
let asking = null;

/** Lo que imprime `agy models`: un nombre por línea y, detrás, cómo se llama. */
function parseModels(output) {
  const models = [];
  for (const line of String(output || '').replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/)) {
    const match = /^\s*(?:[*•-]\s+)?((?:gemini|claude|gpt)-[a-z0-9._-]{1,55})(?:\s+(\S.*?))?\s*$/.exec(line);
    if (match && !models.some((model) => model.id === match[1])) models.push({ id: match[1], name: (match[2] || match[1]).slice(0, 60) });
  }
  return models;
}

/** «gemini-4-helium-…» era el nombre que ponía Michi; nunca existió. */
const rename = (id) => String(id || '').replace(/^gemini-4-helium(?=-|$)/, 'gemini-helium');

function split(id) {
  const match = /^(.+)-(low|medium|high|xhigh|max)$/.exec(id);
  return match ? { family: match[1], effort: EFFORTS.indexOf(match[2]) } : { family: id, effort: -1 };
}

/** El nombre que se le puede mandar a agy; '' = el que tengas puesto en Antigravity. */
function resolve(wanted, models = realModels()) {
  const id = rename(wanted);
  if (!/^(?:gemini|claude|gpt)-/.test(id)) return ''; // «flash», «pro»… son de Gemini CLI
  if (!models || models.some((model) => model.id === id)) return id; // sin lista aún: si no existe, ai-chat lo repite sin nombre
  const { family, effort } = split(id);
  const same = models.filter((model) => split(model.id).family === family);
  if (!same.length) return '';
  const target = effort < 0 ? EFFORTS.indexOf('medium') : effort;
  return same.reduce((best, model) => (Math.abs(split(model.id).effort - target) < Math.abs(split(best.id).effort - target) ? model : best)).id;
}

/** El modelo para la IA rápida según lo difícil que sea la pregunta. */
function quick(tier, models = realModels()) {
  for (const family of QUICK_FAMILIES) {
    const id = resolve(`${family}-${QUICK_EFFORT[tier] || 'medium'}`, models);
    if (id) return id;
  }
  return '';
}

const file = () => path.join(electron?.app?.getPath ? electron.app.getPath('userData') : path.join(os.tmpdir(), 'notch-dev'), 'agy-modelos.json');

function load() {
  if (known) return;
  try {
    const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
    const models = parseModels((saved.models || []).map((model) => `${model.id}  ${model.name}`).join('\n'));
    if (models.length) known = { at: Number(saved.at) || 0, models };
  } catch {}
}
function getModels() { load(); return known?.models || FALLBACK; }
/** ¿Son los de tu Antigravity o los de respaldo? */
const realModels = () => { load(); return known?.models || null; };
const isReal = () => Boolean(realModels());

/** Guarda lo que contestó agy. Devuelve si cambió. */
function learn(models) {
  if (!models.length) return false;
  const changed = JSON.stringify(models) !== JSON.stringify(known?.models);
  known = { at: Date.now(), models };
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(known), 'utf8');
  } catch (error) { console.warn(`[antigravity] No se pudo guardar la lista de modelos: ${error.code || error.message}`); }
  return changed;
}

/** Vuelve a preguntar si la lista es vieja (o si agy acaba de rechazar un nombre). */
function refresh({ force = false } = {}) {
  load();
  if (!force && known && Date.now() - known.at < KEEP_MS) return Promise.resolve(false);
  asking ||= require('./antigravity').listModels().then(learn).catch(() => false).finally(() => { asking = null; });
  return asking;
}

/** El error de agy cuando no conoce el nombre que le dieron. */
const isUnknownModel = (error) => /invalid model selection|model\b[^.]*\bis not recognized|unknown model|model\b[^.]*\bnot (?:found|available|supported)/i.test(String(error || ''));

module.exports = { FALLBACK, parseModels, rename, resolve, quick, getModels, isReal, learn, refresh, isUnknownModel };
