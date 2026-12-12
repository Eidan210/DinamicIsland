// =============================================================================
//  main/plus/ipc.js — Canales de las funciones Premium nuevas (prefijo plus:)
// -----------------------------------------------------------------------------
//  Van aparte de main/ipc.js para que se vea de un vistazo qué puede pedir la
//  página de estas funciones. Cada canal corresponde a window.notch.plus en
//  preload.js.
// =============================================================================

'use strict';

const { onRendererMessage, onRendererRequest } = require('../bridge');
const { getLocalAi, aiSnapshot } = require('../local-ai');
const { isPremiumEdition } = require('../edition');

const PACKS = new Set(['text', 'vision']);

function registerPlusIpc() {
  onRendererRequest('plus:ai-get', () => ({ ...aiSnapshot(), premium: isPremiumEdition() }), { casa: true });
  onRendererRequest('plus:ai-download', pack => {
    if (!PACKS.has(pack)) return { ok: false };
    if (pack === 'vision' && !isPremiumEdition()) return { ok: false, error: 'Qwen3-VL es parte de Michi Premium.' };
    return pack === 'vision' ? getLocalAi().downloadVision() : getLocalAi().download();
  }, { casa: true });
  onRendererMessage('plus:ai-cancel', pack => {
    if (pack === 'vision') getLocalAi().cancelVisionDownload();
    else if (pack === 'text') getLocalAi().cancelDownload();
  }, { casa: true });

  // Portapapeles inteligente: solo la isla.
  onRendererRequest('plus:clip-ai', (id, action) => require('./clip-ai').runClipAi(String(id), String(action)));
  onRendererMessage('plus:clip-ai-cancel', () => require('./clip-ai').cancelClipAi());

  // Subtítulos en vivo y notas de reunión: la isla (Ctrl+K) y la Casa.
  onRendererRequest('plus:listen-get', () => require('./listen').describe(), { casa: true });
  onRendererRequest('plus:listen-toggle', mode => require('./listen').toggle(String(mode)), { casa: true });

  // Isla al ritmo de la música: solo la isla dice cuándo se ve la música.
  onRendererMessage('plus:pulse-want', value => require('./pulse').setWanted(value === true));

  // Tanda 3: monitor del PC, control rápido y actividades en vivo (solo la isla).
  onRendererMessage('plus:monitor-want', value => require('./monitor').setWanted(value === true));
  onRendererRequest('plus:controls-get', () => require('./controls').describe());
  onRendererRequest('plus:app-volume', (pid, value) => require('./controls').setAppVolume(Number(pid), Number(value)));
  onRendererRequest('plus:app-mute', (pid, muted) => require('./controls').setAppMute(Number(pid), muted === true));
  onRendererRequest('plus:master-volume', value => require('./controls').setMasterVolume(Number(value)));
  onRendererRequest('plus:master-mute', muted => require('./controls').setMasterMute(muted === true));
  onRendererRequest('plus:bluetooth', on => require('./controls').setBluetooth(on === true));
  onRendererRequest('plus:brightness', value => require('./controls').setBrightness(Number(value)));
  onRendererRequest('plus:live-get', () => require('./live').list());

  // Agente escrito (Ctrl+K › «Pedírselo a Michi»): el mismo intérprete que la voz.
  onRendererRequest('plus:agent', text => require('../hey-michi').askMichi(String(text || '')));
}

module.exports = { registerPlusIpc };
