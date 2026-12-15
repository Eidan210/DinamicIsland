import { $, createMotionGroup, cssEasing, getMotionScale, setText } from './utils.js';
import { state } from './state.js';
import { updateShape } from './island.js';
import { onPanelChange } from './panel.js';

const card = $('call-card'), open = $('call-open');
const callMotion = createMotionGroup();
let timer = null, generation = 0, opening = false, failed = false;

export function setCallState(next) {
  if (!next || !['idle', 'ringing', 'active'].includes(next.status)) return;
  const previousStatus = state.call.status;
  const same = next.id && next.id === state.call.id && !(state.call.status === 'active' && next.status === 'ringing');
  state.call = { ...next, dismissed: Boolean(same && state.call.dismissed) };
  if (!same) failed = false;
  render();updateShape();
  if (card.inert) callMotion.cancel();
  else if (previousStatus === 'ringing' && next.status === 'active') {
    callMotion.play($('call-source'), [
      { opacity: .35, translate: '0 4px' }, { opacity: 1, translate: '0 0' },
    ], { duration: 240 * getMotionScale(), easing: cssEasing('--spring-smooth') });
  }
}

function elapsed() {
  const seconds = Math.max(0, Math.floor((Date.now() - state.call.startedAt) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
function labelText(call) {
  const kind = call.status === 'active' ? 'En llamada' : 'Llamada entrante';
  return call.app ? `${call.app} · ${kind}` : kind;
}
function lineText(call) {
  if (failed) return 'Ábrela desde su aplicación';
  return call.status === 'active' ? elapsed() : 'Sonando…';
}
// Iniciales como en los contactos: "María José" → "MJ"; un número no tiene.
export function callInitials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(word => /\p{L}/u.test(word));
  return words.slice(0, 2).map(word => Array.from(word.replace(/^[^\p{L}]+/u, ''))[0] || '').join('').toLocaleUpperCase('es');
}
function render() {
  const call = state.call;
  const visible = ['ringing', 'active'].includes(call.status) && !call.dismissed;
  card.dataset.visible = String(visible);card.dataset.status = call.status;card.dataset.failed = String(failed);
  card.inert = !visible;card.setAttribute('aria-hidden', String(!visible));
  // Al colgar, la tarjeta se va con el último nombre en vez de quedarse en blanco.
  if (visible) {
    setText($('call-label'), labelText(call));
    setText($('call-caller'), call.caller || call.app || 'Llamada');
    setText($('call-source'), lineText(call));
    const initials = callInitials(call.caller || call.app);
    setText($('call-monogram'), initials);
    card.dataset.monogram = String(Boolean(initials));
  }
  open.disabled = !call.canOpen || opening;
  open.setAttribute('aria-label', `Ver llamada${call.app ? ` en ${call.app}` : ''}`);
  clearInterval(timer);timer = null;
  if (visible && call.status === 'active' && !document.hidden) timer = setInterval(() => { if (!failed) setText($('call-source'), elapsed()); }, 1000);
}

export function initCalls() {
  window.notch.calls.onChange(next => { generation++;setCallState(next); });
  const initial = generation;
  window.notch.calls.getState().then(next => { if (generation === initial) setCallState(next); }).catch(() => {});
  open.addEventListener('click', async event => {
    event.stopPropagation();
    if (open.disabled || opening) return;
    const id = state.call.id;opening = true;failed = false;render();
    try { const result = await window.notch.calls.open(id);if (!result?.ok && id === state.call.id) failed = true; }
    catch { if (id === state.call.id) failed = true; }
    finally { opening = false;render(); }
  });
  $('call-dismiss').addEventListener('click', event => {
    event.stopPropagation();state.call.dismissed = true;render();updateShape();
  });
  card.addEventListener('click', event => event.stopPropagation());
  document.addEventListener('visibilitychange', render);
  onPanelChange(render);
  render();
}
