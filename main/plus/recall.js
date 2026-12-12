// =============================================================================
//  main/plus/recall.js — Búsqueda en tu memoria (Premium)
// -----------------------------------------------------------------------------
//  Junta lo que ya guarda Michi en este PC (notas de Memoria y de reunión, lo
//  último que copiaste y la nota rápida) y lo ordena con recall-core.js. Si
//  pides una respuesta, la escribe Qwen3 en tu equipo con esos extractos:
//  nada de esto sale del PC.
// =============================================================================

'use strict';

const core = require('./recall-core');

let deps = null;
function defaultDeps() {
  const { state } = require('../state');
  return {
    now: () => Date.now(),
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    clipboardOn: () => state.settings?.clipboard !== false,
    notes: () => require('../memory-vault').getNotchVault().entries(),
    clips: () => { try { return require('../clipboard').listClipTexts(); } catch { return []; } },
    quickNote: () => require('../note').readNote(),
    localAi: () => require('../local-ai').getLocalAi(),
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let current = null;

/** Todo lo que se puede buscar, con el mismo formato. */
async function gather() {
  const docs = [];
  try {
    for (const note of await d().notes()) {
      docs.push({ kind: core.noteKind(note.title), id: note.id, title: note.title, text: note.text, modified: note.modified });
    }
  } catch { }
  if (d().clipboardOn()) {
    for (const clip of d().clips() || []) {
      const firstLine = String(clip.text).trim().split('\n')[0].slice(0, 70);
      docs.push({ kind: 'clip', id: clip.id, title: clip.source ? `${firstLine} · ${clip.source}` : firstLine, text: clip.text, modified: clip.time });
    }
  }
  try {
    const quick = await d().quickNote();
    if (quick?.text?.trim()) docs.push({ kind: 'quick', id: 'nota', title: 'Nota rápida', text: quick.text, modified: d().now() - 8 * 24 * 3600 * 1000 });
  } catch { }
  return docs;
}

async function search(query) {
  if (!d().premium()) return { ok: false, error: 'Buscar en tu memoria es parte de Michi Premium.' };
  const text = typeof query === 'string' ? query.trim().slice(0, 200) : '';
  const docs = await gather();
  const { terms, results } = core.rank(docs, text, { now: d().now() });
  return { ok: true, query: text, terms, results, total: docs.length };
}

/** Respuesta corta de Qwen3 con las fuentes que cita. */
async function ask(question) {
  if (!d().premium()) return { ok: false, error: 'Buscar en tu memoria es parte de Michi Premium.' };
  const text = typeof question === 'string' ? question.trim().slice(0, 200) : '';
  if (core.keywords(text).length === 0) return { ok: false, error: 'Escribe qué quieres encontrar, por ejemplo «qué dijo el profe sobre JPA».' };
  const ai = d().localAi();
  if (!ai.textReady()) return { ok: false, error: 'Para responder hace falta Qwen3: descárgalo en la Casa, en Funciones Premium. La búsqueda funciona sin él.' };
  const docs = await gather();
  const { results } = core.rank(docs, text, { now: d().now() });
  if (!results.length) return { ok: true, answer: 'No encontré nada sobre eso en tus notas, reuniones ni en lo que copiaste.', sources: [] };
  const request = core.buildAskRequest(text, docs, results);
  current?.abort();
  const controller = new AbortController();
  current = controller;
  try {
    const raw = await ai.complete(request.messages, controller.signal, { maxTokens: request.maxTokens, temperature: 0.2 });
    if (controller.signal.aborted) return { ok: false, error: 'cancelled' };
    const { answer, cited } = core.cleanAnswer(raw, request.sources.length);
    if (!answer) return { ok: false, error: 'El modelo local no devolvió nada. Inténtalo otra vez.' };
    return { ok: true, answer, sources: request.sources.filter(source => !cited.length || cited.includes(source.n)) };
  } catch (error) {
    return { ok: false, error: controller.signal.aborted ? 'cancelled' : error?.message || 'El modelo local no pudo responder.' };
  } finally {
    if (current === controller) current = null;
  }
}

function cancelAsk() {
  current?.abort();
}

function configureForTests(next) {
  deps = next;
  current = null;
}

module.exports = { search, ask, cancelAsk, gather, configureForTests };
