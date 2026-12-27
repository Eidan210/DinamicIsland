// =============================================================================
//  renderer/claude-link.js — Conectar Claude Code: las palabras y los dos pasos
// -----------------------------------------------------------------------------
//  Lo usan la isla (Sesiones de Claude Code) y Ajustes › Agentes, para que digan
//  lo mismo. El primer toque pregunta; el segundo, «Permitir», es el que cambia
//  el archivo (main/claude-connect.js, que guarda antes una copia).
// =============================================================================

const ASK_MS = 12000; // si no respondes, la pregunta se retira sola
const FILE = '~/.claude/settings.json';

const ERRORS = {
  broken: 'Tu settings.json de Claude Code tiene un error. Arréglalo y prueba otra vez.',
  changed: 'Ese archivo cambió justo ahora. Prueba otra vez.',
  write: 'No pude guardar el archivo. Prueba otra vez.',
};
const BLOCKED = {
  disabled: 'Claude Code tiene los hooks apagados (disableAllHooks): enciéndelos para que llegue algo.',
  urls: 'Claude Code no deja avisar a Michi: añade http://127.0.0.1:* en allowedHttpHookUrls.',
};

export function createClaudeLink(api, { now = Date.now, onChange = () => {} } = {}) {
  let state = 'unknown';
  let blocked = '';
  let phase = 'idle'; // 'idle' | 'ask' | 'busy' | 'done' | 'error'
  let error = '';
  let backup = '';
  let at = 0;
  let reading = null;

  const go = (next) => { phase = next; at = now(); onChange(); };
  const learn = (status) => { if (status?.state) { state = status.state; blocked = status.blocked || ''; } };

  function refresh() {
    reading ||= Promise.resolve(api()?.claudeStatus?.()).then(learn).catch(() => {}).finally(() => { reading = null; onChange(); });
    return reading;
  }

  function view() {
    if (phase === 'ask' && now() - at > ASK_MS) phase = 'idle';
    const on = state === 'on';
    const base = { on, phase, blocked, saved: Boolean(backup), canDisconnect: on || state === 'old' };
    if (phase === 'busy') return { ...base, tone: '', button: 'Un momento…', short: 'Conectando…', text: 'Conectando…' };
    if (phase === 'ask') return { ...base, tone: 'ask', button: 'Permitir', short: 'Guarda antes una copia', text: `Michi añadirá sus avisos a ${FILE}. Antes guarda una copia de lo que tienes, y lo demás no se toca.` };
    if (phase === 'error') return { ...base, tone: 'error', button: 'Reintentar', short: error === 'broken' ? 'Tu archivo tiene un error' : 'No se pudo conectar', text: ERRORS[error] || ERRORS.write };
    if (on && blocked) return { ...base, tone: 'error', button: '', short: 'Tiene los avisos apagados', text: BLOCKED[blocked] };
    if (on) return { ...base, tone: 'ok', button: '', short: 'Listo · abre Claude Code', text: `Conectado. Abre Claude Code y lo verás en la isla.${backup ? ` La copia de lo anterior es ${backup}.` : ''}` };
    if (state === 'old') return { ...base, tone: '', button: 'Actualizar', short: 'La conexión cambió', text: 'Claude Code apunta a un puerto o una clave de antes. Actualízalo para que vuelvan a llegar los avisos.' };
    if (state === 'broken') return { ...base, tone: 'error', button: 'Reintentar', short: 'Tu archivo tiene un error', text: ERRORS.broken };
    return { ...base, tone: '', button: 'Conectar', short: 'Sin conectar', text: 'Mira en la isla lo que hace Claude Code y responde a sus permisos y preguntas sin cambiar de ventana.' };
  }

  async function run(name) {
    go('busy');
    let result = null;
    try { result = await api()?.[name]?.(); } catch { result = null; }
    learn(result?.status);
    error = result?.error || (result?.ok ? '' : 'write');
    backup = result?.ok && name === 'claudeConnect' ? result.backup || '' : '';
    go(result?.ok ? 'done' : 'error');
    return result?.ok === true;
  }

  /** El botón: primero pregunta y, si dices que sí, conecta. */
  function press() {
    const { phase: current, button } = view();
    if (current === 'busy' || !button) return Promise.resolve(false);
    if (current === 'ask') return run('claudeConnect');
    go('ask');
    return Promise.resolve(false);
  }

  return { refresh, view, press, cancel: () => go('idle'), disconnect: () => run('claudeDisconnect') };
}
