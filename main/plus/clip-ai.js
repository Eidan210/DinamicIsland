// =============================================================================
//  main/plus/clip-ai.js — Resumir o traducir un elemento del portapapeles con
//  Qwen en tu equipo (Premium). Una petición a la vez; se puede cancelar.
// =============================================================================

'use strict';

const core = require('./clip-ai-core');

let current = null;

async function runClipAi(id, action, deps = {}) {
  const { isPremiumEdition } = deps.edition || require('../edition');
  const history = deps.clipboard || require('../clipboard');
  const { getLocalAi } = deps.localAi || require('../local-ai');
  if (!isPremiumEdition()) return { ok: false, error: 'Resumir y traducir lo copiado es parte de Michi Premium.' };
  if (!core.isAction(action)) return { ok: false, error: 'Acción desconocida.' };
  const ai = getLocalAi();
  if (!ai.textReady()) return { ok: false, error: 'Descarga Qwen en Ajustes › Funciones Premium para usarlo sin internet.' };
  const item = history.readClip(String(id));
  if (!item) return { ok: false, error: 'Este elemento ya no está disponible.' };
  let request;
  try { request = core.buildRequest(action, item.text); } catch (error) { return { ok: false, error: error.message }; }
  current?.abort();
  const controller = new AbortController();
  current = controller;
  try {
    const options = { maxTokens: request.maxTokens, temperature: 0.2 };
    let answer = core.cleanAnswer(await ai.complete(request.messages, controller.signal, options));
    const again = core.translateAgain(request, answer);
    if (again) answer = core.unquote(await ai.complete(again, controller.signal, options)) || answer;
    if (controller.signal.aborted) return { ok: false, error: 'cancelled' };
    if (!answer) return { ok: false, error: 'El modelo local no devolvió nada. Inténtalo otra vez.' };
    return { ok: true, action, label: core.ACTIONS[action].label, text: answer, truncated: request.truncated };
  } catch (error) {
    return { ok: false, error: controller.signal.aborted ? 'cancelled' : error.message || 'El modelo local no pudo responder.' };
  } finally {
    if (current === controller) current = null;
  }
}

function cancelClipAi() {
  current?.abort();
}

module.exports = { runClipAi, cancelClipAi };
