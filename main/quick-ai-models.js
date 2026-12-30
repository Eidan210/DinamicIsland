'use strict';

const MODELS = {
  gemini: { fast: 'flash-lite', balanced: 'flash', deep: 'pro' },
  claude: { fast: 'haiku', balanced: 'sonnet', deep: 'sonnet' }, // nombres cortos: siempre el último de cada uno
};

const TEXT_EDIT = /^(?:(?:por favor|puedes|podrias|ayudame a|necesito|quiero que|please|could you|can you)\s+)*(?:traduc(?:e|ir|eme|elo)|traduzcas?|traduccion|translate|resume(?:me|lo)?|resumir|summari[sz]e|condense|corrige|corregir|revisa la ortografia|mejora la redaccion|proofread|rephrase|reescribe|reformula|parafrasea)\b/;
const DEEP_WORK = /\b(?:analiza|analisis|analizar|compara|comparar|comparacion|investiga|investigar|razona|razonamiento|disena|arquitectura|diagnostica|depura|depurar|implementa|refactoriza|audita|escribe (?:un )?(?:codigo|algoritmo|programa)|paso a paso|en profundidad|en detalle|analy[sz]e|compare|research|reasoning|debug|implement|refactor|in depth|step by step)\b/;
const BRIEF_QUESTION = /^(?:hola|gracias|(?:que|quien|cual|cuando|donde) (?:es|son|fue|queda|significa|quiere decir)|define|definicion|what (?:is|does)|who (?:is|was)|when was)\b/;

function classifyQuickTask(text, source) {
  // Las instrucciones pesan más que el texto a traducir o el bloque extraído por OCR.
  const prompt = text.replace(/^\[Contexto:[^\n]*\]\r?\n/, '').trim();
  const [request] = prompt.split(/\r?\n|:\s/, 1);
  const instruction = request.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/^[¿¡\s]+/, '');
  if (TEXT_EDIT.test(instruction) && !/\b(?:y|and)\s+(?:analiza|compara|investiga|analy[sz]e|compare|research)\b/.test(instruction)) return 'fast';
  if (DEEP_WORK.test(instruction)) return 'deep';
  if (source === 'ocr' || (prompt.length <= 150 && BRIEF_QUESTION.test(instruction))) return 'fast';
  return prompt.length > 1400 ? 'deep' : 'balanced';
}

function quickModel(backend, tier) {
  if (backend === 'agy') return require('./agy-modelos').quick(tier); // los que tenga tu Antigravity
  return MODELS[backend]?.[tier] || '';
}

function quickBackendOrder(tier, { chatProvider, geminiCli, computer = false, image = false } = {}) {
  if (computer) return chatProvider === 'claude' ? ['claude', 'agy'] : ['agy', 'claude'];
  // Con la captura de «Pantalla»: tu proveedor primero y después los que mejor reciben imágenes.
  if (image) {
    const order = ['gemini', 'claude', 'codex', 'agy'];
    const own = geminiCli === 'agy' ? 'agy' : 'gemini';
    const first = { claude: 'claude', chatgpt: 'codex' }[chatProvider] || own;
    return [first, ...order.filter(name => name !== first)];
  }
  const google = geminiCli === 'gemini' ? ['gemini', 'agy'] : ['agy', 'gemini'];
  const order = tier === 'fast' ? ['gemini', 'claude', 'agy']
    : chatProvider === 'claude' ? ['claude', ...google] : [...google, 'claude'];
  return chatProvider === 'chatgpt' ? ['codex', ...order] : [...order, 'codex'];
}

module.exports = { classifyQuickTask, quickModel, quickBackendOrder };
