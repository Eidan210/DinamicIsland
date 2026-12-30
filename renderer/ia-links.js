// =============================================================================
//  renderer/ia-links.js — Ajustes › Chat e IA: qué dice cada fila de «Tus IAs»
// -----------------------------------------------------------------------------
//  Solo palabras y botones según el estado de main/ia-conexion.js; quien los pone
//  en pantalla es casa-ias.js. Se prueba en test/ia-links.test.js.
//    button: { id, label, main }  ·  extra: '' | 'spin' | 'bar' | 'check'
// =============================================================================

const b = (id, label, main = false) => ({ id, label, main });
const AGAIN = 'Reintentar';

const PROBLEMS = {
  chatgpt: {
    limit: ['Llegaste al límite de tu plan. Míralo en ChatGPT o pregunta con otra IA.', b('usage', 'Ver uso', true)],
    plan: ['Esta cuenta no sirve aquí. Hace falta un plan Plus o Pro.', b('connect', 'Otra cuenta', true)],
    session: ['Tu sesión de ChatGPT se cerró. Entra otra vez y sigues donde ibas.', b('connect', 'Entrar', true)],
  },
  google: {
    session: ['Tu sesión de Google se cerró. Entra otra vez y sigues donde ibas.', b('connect', 'Entrar', true)],
    slow: ['Antigravity no contestó. Prueba otra vez.', b('connect', AGAIN, true)],
    install: ['No se pudo instalar. Revisa tu internet y prueba otra vez.', b('connect', AGAIN, true)],
  },
  any: {
    closed: ['Cerraste la página antes de terminar. No quedó conectado.', b('connect', AGAIN, true)],
    net: ['No hay conexión. Revisa tu internet y prueba otra vez.', b('connect', AGAIN, true)],
    failed: ['No se pudo conectar. Prueba otra vez.', b('connect', AGAIN, true)],
  },
};
const problem = (who, error) => PROBLEMS[who][error] || PROBLEMS.any[error] || PROBLEMS.any.failed;

const face = (key, text, buttons = [], rest = {}) => ({ key, text, buttons, tone: '', extra: '', ...rest });

/** `asking`: pulsaste «Desconectar» en esa fila y falta tu sí. */
export function rowsOf(state, asking = '') {
  const { chatgpt, agy, gemini } = state;
  const rows = [];

  if (chatgpt) {
    const offText = 'Usa tu plan Plus o Pro. No instalas nada.';
    let row;
    if (chatgpt.step === 'web') row = face('web', 'Entra en la página que se abrió en tu navegador.', [b('cancel', 'Cancelar')], { extra: 'spin' });
    else if (asking === 'chatgpt') row = face('bye', 'Michi borra la conexión de este PC. Tu cuenta sigue igual.', [b('keep', 'Ahora no'), b('disconnect', 'Desconectar')], { title: '¿Dejar de usarlo en Michi?' });
    else if (chatgpt.error) {
      const [text, button] = problem('chatgpt', chatgpt.error);
      row = face(`error-${chatgpt.error}`, text, chatgpt.step === 'on' ? [b('ask', 'Desconectar'), button] : [button], { tone: 'error' });
    } else if (chatgpt.step === 'on') {
      row = face('on', 'Conectado con tu plan de ChatGPT', [b('ask', 'Desconectar')], {
        tone: 'ok', extra: 'check', link: 'Gestionar uso',
        note: chatgpt.kept === false ? 'Hasta que cierres Michi: Windows no deja guardarla' : chatgpt.email || '',
      });
    } else row = face('off', offText, [b('connect', 'Continuar con ChatGPT', true)]);
    rows.push({ id: 'chatgpt', name: 'ChatGPT', ...row });
  }

  let google;
  const looking = agy.checking === true && agy.step === 'off';
  if (looking) google = face('check', 'Mirando si ya está en tu PC…', [], { extra: 'spin' });
  else if (agy.step === 'ask' && agy.old) google = face('ask', 'Tu Antigravity es de una versión antigua. Michi baja la nueva de la página oficial.', [b('cancel', 'Ahora no'), b('install', 'Actualizar', true)]);
  else if (agy.step === 'ask') google = face('ask', 'Falta el programa de Google. Michi lo baja de la página oficial y lo instala.', [b('cancel', 'Ahora no'), b('install', 'Instalar', true)]);
  else if (agy.step === 'install') google = face('install', `${agy.old ? 'Actualizando' : 'Instalando'} Antigravity…`, [b('cancel', 'Cancelar')], { extra: 'bar' });
  else if (agy.step === 'web' && agy.checking) google = face('seek', 'Mirando si ya está en tu PC…', [b('cancel', 'Cancelar')], { extra: 'spin' });
  else if (agy.step === 'web') google = face('web', 'Entra con Google en la página que se abrió.', [b('cancel', 'Cancelar')], { extra: 'spin' });
  else if (agy.step === 'on' && asking === 'agy') google = face('bye', 'También se va Gemini. Antigravity sigue en tu PC con tu cuenta.', [b('keep', 'Ahora no'), b('disconnect', 'Desconectar')], { title: '¿Dejar de usarlo en Michi?' });
  else if (agy.step === 'on') google = face('on', 'Conectado con tu cuenta de Google', [b('ask', 'Desconectar')], { tone: 'ok', extra: 'check' });
  else if (agy.error) { const [text, button] = problem('google', agy.error); google = face(`error-${agy.error}`, text, [button], { tone: 'error' }); }
  else google = face('off', 'Con tu cuenta de Google. También conecta Gemini.', [b('connect', 'Conectar', true)]);
  rows.push({ id: 'agy', name: 'Antigravity', ...google });

  let gem;
  if (gemini.step === 'on') gem = face('on', 'Conectado por Antigravity', [], { tone: 'ok', extra: 'check' });
  else if (gemini.step === 'wait' || looking) gem = face(looking ? 'check' : 'wait', 'Se conecta junto con Antigravity.');
  else if (gemini.error) { const [text, button] = problem('google', gemini.error); gem = face(`error-${gemini.error}`, text, [button], { tone: 'error' }); }
  else gem = face('off', 'Se conecta por Antigravity: entras una sola vez.', [b('connect', 'Conectar', true)]);
  rows.push({ id: 'gemini', name: 'Gemini', ...gem });
  return rows;
}
