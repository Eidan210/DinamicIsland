const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup() {
  const messages = {}, sent = [], commands = [], notices = [];let status;
  const context = { module: { exports: {} }, Date, setTimeout, clearTimeout, require(name) {
    if (name === './bridge') return { sendToRenderer: (name, value) => sent.push([name, value]) };
    if (name === './helper') return { onHelperMessage: (name, fn) => messages[name] = fn, onHelperStatus: fn => status = fn, sendToHelper: command => commands.push(command) };
    if (name === './notices') return { addNotice: notice => notices.push(notice) };
    throw new Error(name);
  } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../main/calls'), 'utf8'), context);
  return { ...context.module.exports, message: messages.call, openResult: messages['call-open-result'], availability: messages['calls-status'], helper: value => status(value), sent, commands, notices };
}
test('una llamada persiste hasta terminar y solo crea un aviso al entrar', () => {
  const app = setup();
  const call = { id: 'abc123', status: 'ringing', app: 'WhatsApp', caller: 'María', canOpen: true };
  app.message(call);app.message(call);assert.equal(app.notices.length, 1);assert.equal(app.getCallState().status, 'ringing');
  app.message({ ...call, status: 'active' });const startedAt = app.getCallState().startedAt;assert.ok(startedAt > 0);
  app.message({ ...call, status: 'active' });assert.equal(app.getCallState().startedAt, startedAt);
  app.message({ status: 'idle' });assert.equal(app.getCallState().id, '');assert.equal(app.getCallState().canOpen, false);
});
test('abrir una llamada espera la confirmación y los ids caducados no envían órdenes', async () => {
  const app = setup();app.message({ id: 'abc123', status: 'ringing', app: 'Teams', canOpen: true });
  assert.equal(app.openCall('abc123\nnext').ok, false);assert.equal(app.openCall('anterior').ok, false);assert.equal(app.commands.length, 0);
  const opening = app.openCall('abc123');assert.equal(app.commands[0], 'call-open abc123');assert.equal(app.openCall('abc123').error, 'busy');
  app.openResult({ id: 'other', ok: true });app.openResult({ id: 'abc123', ok: true });assert.equal((await opening).ok, true);
  app.message({ status: 'idle' });assert.equal(app.openCall('abc123').ok, false);
});
test('si una llamada termina al abrirla se resuelve sin dejar botones esperando', async () => {
  const app = setup();app.message({ id: 'abc123', status: 'ringing', canOpen: true });
  const opening = app.openCall('abc123');app.message({ status: 'idle' });assert.equal((await opening).error, 'call-ended');
  app.message({ id: 'abc456', status: 'active', canOpen: true });const failure = app.openCall('abc456');app.openResult({ id: 'abc456', ok: false });assert.equal((await failure).error, 'open-failed');
});
test('un helper caído o un detector no disponible limpia la llamada para no dejarla pegada', () => {
  const app = setup();app.message({ id: 'abc123', status: 'ringing' });app.helper('error');
  assert.equal(app.getCallState().status, 'idle');assert.equal(app.getCallState().available, 'error');
  app.message({ id: 'abc123', status: 'active' });app.availability({ status: 'unavailable' });assert.equal(app.getCallState().status, 'idle');
});
test('eventos incompletos no fabrican llamadas y los nombres se acotan sin interpretar contenido', () => {
  const app = setup();app.message({ id: 'abc123', status: 'unknown' });app.message({ status: 'ringing' });app.message({ id: 'a\nnext', status: 'ringing' });assert.equal(app.sent.length, 0);
  app.message({ id: 'abc123', status: 'ringing', caller: '<b>Hola</b>\n' + 'x'.repeat(150) });
  assert.equal(app.getCallState().caller.length, 100);assert.ok(app.getCallState().caller.startsWith('<b>Hola</b>'));assert.ok(!app.getCallState().caller.includes('\n'));
});
