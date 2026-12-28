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

  onRendererRequest('plus:ai-remove-old', () => getLocalAi().removePrevious(), { casa: true });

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
  onRendererRequest('plus:live-cancel', id => require('./live').cancel(String(id || '').slice(0, 320)));

  // Tanda 4: niveles, GitHub, automatizaciones (también la Casa) y grabador (solo la isla).
  onRendererRequest('plus:xp-get', () => require('./xp').getXp(), { casa: true });
  onRendererRequest('plus:github-get', () => require('./github').describe(), { casa: true });
  onRendererRequest('plus:github-refresh', () => require('./github').refresh(), { casa: true });
  onRendererRequest('plus:github-token', value => require('./github').setToken(typeof value === 'string' ? value.slice(0, 300) : ''), { casa: true });
  onRendererRequest('plus:github-open', url => require('./github').open(String(url || '')));
  onRendererRequest('plus:auto-get', () => require('./automations').list(), { casa: true });
  onRendererRequest('plus:auto-save', rules => require('./automations').save(Array.isArray(rules) ? rules.slice(0, 20) : []), { casa: true });
  onRendererRequest('plus:recorder-get', () => require('./recorder').describe());
  onRendererRequest('plus:recorder-start', () => {
    const { state } = require('../state');
    return require('./recorder').start({ audio: state.settings?.recorderAudio !== false });
  });
  onRendererMessage('plus:recorder-chunk', (id, data) => { require('./recorder').chunk(Number(id), data); });
  onRendererRequest('plus:recorder-stop', (id, cancelled) => require('./recorder').finish(Number(id), { cancelled: cancelled === true }));
  onRendererRequest('plus:recorder-show', () => require('./recorder').showLast());

  // Tanda 5: plugins (los comandos salen del plugin.json, nunca de la página) y sincronización.
  onRendererRequest('plus:plugins-get', () => require('./plugins').list(), { casa: true });
  onRendererRequest('plus:plugin-toggle', (id, on) => require('./plugins').setEnabled(String(id || '').slice(0, 40), on === true), { casa: true });
  onRendererRequest('plus:plugin-run', (id, command) => require('./plugins').run(String(id || '').slice(0, 40), String(command || '').slice(0, 40)), { casa: true });
  onRendererRequest('plus:plugins-folder', () => require('./plugins').openFolder(), { casa: true });
  onRendererRequest('plus:plugins-example', () => require('./plugins').createExample(), { casa: true });
  onRendererRequest('plus:sync-get', () => require('./sync').describe(), { casa: true });
  onRendererRequest('plus:sync-choose', () => require('./sync').chooseFolder(), { casa: true });
  onRendererRequest('plus:sync-now', () => require('./sync').syncNow(), { casa: true });
  onRendererRequest('plus:sync-set', value => {
    const next = {};
    if (typeof value?.enabled === 'boolean') next.enabled = value.enabled;
    if (Array.isArray(value?.sections)) next.sections = value.sections.slice(0, 10).map(String);
    if (value?.forget === true) { next.folder = ''; next.enabled = false; }
    return require('./sync').configure(next);
  }, { casa: true });

  // 12 funciones más · tanda A: Michi con personalidad y copia de seguridad (Casa).
  onRendererRequest('plus:mood-get', () => require('./mood').describe(), { casa: true });
  onRendererRequest('plus:mood-add-repo', () => require('./mood').addRepo(), { casa: true });
  onRendererRequest('plus:mood-remove-repo', folder => require('./mood').removeRepo(String(folder || '').slice(0, 400)), { casa: true });
  onRendererRequest('plus:commits-get', () => require('./commits').describe(), { casa: true });
  // Tanda E · perfiles e isla por pantalla
  onRendererRequest('plus:profiles-get', () => require('./profiles').describe(), { casa: true });
  onRendererRequest('plus:profile-apply', id => require('./profiles').apply(String(id || '').slice(0, 20)), { casa: true });
  onRendererRequest('plus:profile-restore', () => require('./profiles').restore(), { casa: true });
  onRendererRequest('plus:screens-get', () => require('./screens').describe(), { casa: true });
  onRendererRequest('plus:streak-get', () => require('./streak').describe(), { casa: true });
  // Tanda H · pasos visibles del agente, escribe por ti y formularios (isla).
  onRendererRequest('plus:agent-steps-get', () => require('./agent-steps').view());
  onRendererRequest('plus:agent-decide', value => require('./agent-steps').decide(String(value?.id || '').slice(0, 20), String(value?.decision || '')));
  onRendererRequest('plus:write-get', () => require('./write').describe());
  onRendererRequest('plus:write', value => require('./write').write({ ask: String(value?.ask || '').slice(0, 400), tone: String(value?.tone || ''), variant: Number(value?.variant) || 0 }));
  onRendererRequest('plus:write-rewrite', value => require('./write').rewrite({ text: String(value?.text || '').slice(0, 2000), action: String(value?.action || '') }));
  onRendererRequest('plus:write-cancel', () => require('./write').cancel());
  onRendererRequest('plus:write-clipboard', () => require('./write').fromClipboard());
  onRendererRequest('plus:write-copy', text => require('./write').copy(String(text || '').slice(0, 2000)));
  onRendererRequest('plus:form-prompt', () => {
    if (!require('../edition').isPremiumEdition()) return { ok: false, error: 'Rellenar formularios es parte de Michi Premium.' };
    const profile = require('../state').state.settings?.formProfile;
    const core = require('./forms-core');
    const fields = core.filledFields(profile).length;
    if (!fields) return { ok: false, error: 'Primero escribe tus datos para formularios en Ajustes › Funciones Premium.' };
    return { ok: true, prompt: core.buildFillPrompt(profile), fields };
  });
  // Tanda I · Michi te conoce, línea de tiempo, olvidar con un toque y privacidad (isla y Casa).
  onRendererRequest('plus:know-me-get', () => require('./know-me').describe(), { casa: true });
  onRendererRequest('plus:know-me-add', text => require('./know-me').add(String(text || '').slice(0, 400)), { casa: true });
  onRendererRequest('plus:know-me-undo', id => require('./know-me').undo(String(id || '').slice(0, 20)), { casa: true });
  onRendererRequest('plus:know-me-forget', id => require('./know-me').forget(String(id || '').slice(0, 20)), { casa: true });
  onRendererRequest('plus:timeline-get', date => require('./timeline').describe(String(date || '').slice(0, 10)), { casa: true });
  onRendererRequest('plus:timeline-forget', id => require('./timeline').forget(String(id || '').slice(0, 24)), { casa: true });
  onRendererRequest('plus:timeline-forget-day', date => require('./timeline').forgetDay(String(date || '').slice(0, 10)), { casa: true });
  onRendererRequest('plus:timeline-forget-hour', () => require('./timeline').forgetLastHour(), { casa: true });
  onRendererRequest('plus:privacy-get', () => require('./privacy').describe(), { casa: true });
  onRendererRequest('plus:privacy-clear', id => require('./privacy').clear(String(id || '').slice(0, 20)), { casa: true });
  onRendererRequest('plus:backup-export', () => require('./backup').exportBackup(), { casa: true });
  onRendererRequest('plus:backup-open', () => require('./backup').openBackup(), { casa: true });
  onRendererRequest('plus:backup-restore', keys => require('./backup').restoreBackup(Array.isArray(keys) ? keys.slice(0, 10).map(String) : []), { casa: true });
  onRendererRequest('plus:backup-cancel', () => require('./backup').cancelRestore(), { casa: true });

  // 12 funciones más · tanda B: búsqueda en tu memoria y modo estudio (isla), historial del día (isla y Casa).
  onRendererRequest('plus:recall', query => require('./recall').search(typeof query === 'string' ? query.slice(0, 200) : ''));
  onRendererRequest('plus:recall-ask', question => require('./recall').ask(typeof question === 'string' ? question.slice(0, 200) : ''));
  onRendererMessage('plus:recall-cancel', () => require('./recall').cancelAsk());
  onRendererRequest('plus:study-get', () => require('./study').describe());
  onRendererRequest('plus:study-make', noteId => require('./study').makeDeck(typeof noteId === 'string' ? noteId.slice(0, 200) : ''));
  onRendererMessage('plus:study-cancel', () => require('./study').cancelMake());
  onRendererRequest('plus:study-review', id => require('./study').review(String(id || '').slice(0, 40)));
  onRendererRequest('plus:study-grade', (id, index, knew) => require('./study').grade(String(id || '').slice(0, 40), Number(index), knew === true));
  onRendererRequest('plus:study-remove', id => require('./study').removeDeck(String(id || '').slice(0, 40)));
  onRendererRequest('plus:study-start', id => require('./study').startStudy(String(id || '').slice(0, 40)));
  onRendererRequest('plus:day-get', () => require('./day').describe(), { casa: true });
  onRendererRequest('plus:day-clear', () => require('./day').clearHistory(), { casa: true });
  // Tanda C: traductor por selección, calendario en la isla y dictado con puntuación
  onRendererRequest('plus:translate-sel-get', () => require('./translate-sel').describe());
  onRendererRequest('plus:translate-sel-target', to => require('./translate-sel').retarget(String(to || '')));
  onRendererRequest('plus:translate-sel-copy', () => require('./translate-sel').copy());
  onRendererRequest('plus:translate-sel-replace', () => require('./translate-sel').replace());
  onRendererMessage('plus:translate-sel-close', () => require('./translate-sel').close());
  onRendererRequest('plus:meeting-get', () => require('./meeting').describe(), { casa: true });
  onRendererRequest('plus:meeting-join', id => require('./meeting').join(String(id || '')));
  // Tanda D: respuesta rápida. Solo propone y copia: nunca envía ni pega en el chat.
  onRendererRequest('plus:reply-draft', (id, variant) => (Number.isSafeInteger(id)
    ? require('./quick-reply').draft(id, { variant: typeof variant === 'string' ? variant.slice(0, 12) : 'auto' })
    : { ok: false, error: 'Aviso no válido.' }));
  onRendererRequest('plus:reply-copy', (id, text) => (Number.isSafeInteger(id)
    ? require('./quick-reply').copyAndOpen(id, typeof text === 'string' ? text.slice(0, 2000) : '')
    : { ok: false, error: 'Aviso no válido.' }));
  onRendererMessage('plus:reply-cancel', () => require('./quick-reply').cancel());

  // Agente escrito (Ctrl+K › «Pedírselo a Michi»): el mismo intérprete que la voz.
  onRendererRequest('plus:agent', text => require('../hey-michi').askMichi(String(text || '')));
}

module.exports = { registerPlusIpc };
