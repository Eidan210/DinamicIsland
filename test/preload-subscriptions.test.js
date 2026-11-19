const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const vm = require('node:vm');
const fs = require('node:fs');

function setup() {
  const ipc = new EventEmitter(), errors = [];let api;
  const context = { console: { error: (...args) => errors.push(args) }, require(name) {
    if (name !== 'electron') throw new Error(name);
    return { ipcRenderer: ipc, contextBridge: { exposeInMainWorld: (_name, value) => api = value }, webUtils: {} };
  } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../preload'), 'utf8'), context);
  return { ipc, api, errors };
}

test('muchos módulos comparten un listener IPC y todos reciben fullscreen y pausa', () => {
  const { ipc, api } = setup();const received = [], remove = [];
  for (let index = 0; index < 30; index++) remove.push(api.onFullscreenChange(value => received.push([index, value])));
  assert.equal(ipc.listenerCount('notch:fullscreen'), 1);
  ipc.emit('notch:fullscreen', {}, true);assert.equal(received.length, 30);assert.ok(received.every(entry => entry[1] === true));
  remove.forEach(unsubscribe => unsubscribe());assert.equal(ipc.listenerCount('notch:fullscreen'), 0);
  const stopped = api.onPausedChange(value => received.push(['paused', value]));ipc.emit('notch:paused', {}, true);assert.deepEqual(received.at(-1), ['paused', true]);stopped();
});
test('cancelar dos veces una suscripción no afecta a una nueva del mismo canal', () => {
  const { ipc, api } = setup();let received = 0;
  const old = api.onFullscreenChange(() => received++);old();
  const current = api.onFullscreenChange(() => received++);old();ipc.emit('notch:fullscreen', {}, false);
  assert.equal(received, 1);assert.equal(ipc.listenerCount('notch:fullscreen'), 1);current();
});
test('el fallo de un módulo no bloquea otros y no se entregan eventos a suscriptores cancelados', () => {
  const { ipc, api, errors } = setup();let received = 0;
  const stopBroken = api.onFullscreenChange(() => { throw new Error('módulo fallido'); });
  const stopValid = api.onFullscreenChange(() => received++);
  ipc.emit('notch:fullscreen', {}, true);assert.equal(received, 1);assert.equal(errors.length, 1);
  stopBroken();stopValid();ipc.emit('notch:fullscreen', {}, false);assert.equal(received, 1);
});
test('registrar la misma función dos veces mantiene cancelaciones independientes', () => {
  const { ipc, api } = setup();let received = 0;const handler = () => received++;
  const first = api.calls.onChange(handler), second = api.calls.onChange(handler);
  first();ipc.emit('calls:state', {}, { status: 'ringing' });assert.equal(received, 1);second();assert.equal(ipc.listenerCount('calls:state'), 0);
});
