'use strict';

const { sendToRenderer } = require('./bridge');
const { onHelperMessage, onHelperStatus, sendToHelper } = require('./helper');
const { addNotice } = require('./notices');

let call = { status: 'idle', available: 'starting', id: '', app: '', caller: '', startedAt: 0, canOpen: false };
let pendingOpen = null;
function finishOpen(result) {
  if (!pendingOpen) return;
  clearTimeout(pendingOpen.timer);const resolve = pendingOpen.resolve;pendingOpen = null;resolve(result);
}
const clean = (value, max) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, max) : '';
function getCallState() { return { ...call }; }
function publish() { sendToRenderer('calls:state', getCallState()); }

onHelperMessage('call', message => {
  if (!['ringing', 'active', 'idle'].includes(message.status)) return;
  const id = typeof message.id === 'string' ? message.id : '';
  if (message.status !== 'idle' && !/^[a-z\d-]{1,64}$/i.test(id)) return;
  const before = call;
  const continuing = id && id === before.id;
  call = message.status === 'idle'
    ? { status: 'idle', available: 'ok', id: '', app: '', caller: '', startedAt: 0, canOpen: false }
    : { status: message.status, available: 'ok', id, app: clean(message.app, 40) || 'Llamada', caller: clean(message.caller, 100),
      startedAt: message.status === 'active' ? continuing && before.startedAt || Date.now() : 0, canOpen: message.canOpen === true };
  if (pendingOpen && call.id !== pendingOpen.id) finishOpen({ ok: false, error: 'call-ended' });
  if (call.status === 'ringing' && (!continuing || before.status !== 'ringing')) {
    addNotice({ key: `call:${id}`, kind: 'call', title: 'Llamada entrante', text: [call.caller, call.app].filter(Boolean).join(' · ') });
  }
  publish();
});
onHelperMessage('call-open-result', message => {
  if (pendingOpen && message.id === pendingOpen.id) finishOpen(message.ok === true ? { ok: true } : { ok: false, error: 'open-failed' });
});
onHelperMessage('calls-status', message => {
  if (!['ok', 'unavailable'].includes(message.status)) return;
  if (message.status === 'unavailable') call = { status: 'idle', available: 'unavailable', id: '', app: '', caller: '', startedAt: 0, canOpen: false };
  else call = { ...call, available: message.status };
  if (call.status === 'idle') finishOpen({ ok: false, error: 'unavailable' });
  publish();
});
onHelperStatus(status => {
  if (status === 'ok') return;
  call = { status: 'idle', available: status, id: '', app: '', caller: '', startedAt: 0, canOpen: false };publish();
  finishOpen({ ok: false, error: 'disconnected' });
});

function openCall(id) {
  if (!call.canOpen || call.status === 'idle' || id !== call.id) return { ok: false, error: 'call-ended' };
  if (pendingOpen) return { ok: false, error: 'busy' };
  return new Promise(resolve => {
    pendingOpen = { id, resolve, timer: setTimeout(() => finishOpen({ ok: false, error: 'timeout' }), 3000) };
    sendToHelper(`call-open ${id}`);
  });
}

module.exports = { getCallState, openCall };
