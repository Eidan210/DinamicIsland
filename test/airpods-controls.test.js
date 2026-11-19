const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createAirPodsBridge } = require('../main/airpods-bridge');

function manager() {
  const messages = {}, commands = [], notices = [];
  let starts = 0;
  let bridgeCallback;
  const context = {
    module: { exports: {} }, Buffer, Date,
    require(name) {
      if (name === './bridge') return { sendToRenderer() {} };
      if (name === './notices') return { addNotice: notice => notices.push(notice) };
      if (name === './helper') return { onHelperMessage: (name, callback) => messages[name] = callback, onHelperStatus() {}, sendToHelper: command => commands.push(command) };
      if (name === './airpods-bridge') return { MODES: { off: 1, cancellation: 2, transparency: 3, adaptive: 4 }, createAirPodsBridge: ({ onState }) => { bridgeCallback = onState;return { start() { starts++; }, stop() {}, setMode() {} }; } };
      throw new Error(name);
    },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../main/airpods'), 'utf8'), context);
  return { ...context.module.exports, messages, commands, notices, starts: () => starts, bridgeState: state => bridgeCallback(state) };
}

test('los modos físicos generan avisos confirmados con el panel cerrado y sin repetir lecturas iniciales', () => {
  const app = manager();app.initAirPods();assert.equal(app.starts(), 1);
  app.bridgeState({ connected: true, anc: 3 });assert.equal(app.notices.length, 0);
  app.bridgeState({ connected: true, anc: 3, battery: { left: 70 } });assert.equal(app.notices.length, 0);
  app.bridgeState({ connected: true, anc: 2 });
  assert.equal(app.notices[0].mode, 'cancellation');assert.equal(app.notices[0].text, 'Cancelación de ruido');assert.equal(app.notices[0].alert, true);
  app.bridgeState({ connected: true, anc: 2 });assert.equal(app.notices.length, 1);
  app.bridgeState({ connected: true, anc: 3 });assert.equal(app.notices.at(-1).mode, 'transparency');
  app.bridgeState({ connected: true, anc: 4 });assert.equal(app.notices.at(-1).mode, 'adaptive');
  app.bridgeState({ connected: true, anc: 1 });assert.equal(app.notices.at(-1).mode, 'off');
  const count = app.notices.length;app.bridgeState(null);app.bridgeState({ connected: true, anc: 2 });assert.equal(app.notices.length, count);
  app.bridgeState({ connected: true, anc: 3, link_stale: true });assert.equal(app.notices.length, count);
  app.bridgeState({ connected: true, anc: 3 });assert.equal(app.notices.length, count);
});

test('el servicio de AirPods vuelve a conectarse automáticamente y para al cerrar Notch', async () => {
  const sockets = [], states = [];
  class Socket extends EventEmitter {
    setEncoding() {} write() {}
    destroy() { if (!this.dead) { this.dead = true;this.emit('close'); } }
  }
  const bridge = createAirPodsBridge({ timeoutMs: 500, retryMs: 5, onState: state => states.push(state), connect: () => { const socket = new Socket();sockets.push(socket);return socket; } });
  bridge.start();sockets[1].emit('connect');sockets[0].emit('data','{"event":"state","connected":true,"anc":3}\n');
  sockets[0].destroy();assert.equal(states.at(-1), null);
  await new Promise(resolve => setTimeout(resolve, 20));assert.equal(sockets.length, 4);
  sockets[3].emit('connect');sockets[2].emit('data','{"event":"state","connected":true,"anc":2}\n');assert.equal(states.at(-1).anc, 2);
  bridge.stop();await new Promise(resolve => setTimeout(resolve, 20));assert.equal(sockets.length, 4);
});
function packet({ status = 0x20, battery = 0x85, caseByte = 0x47, model = 0x1420 } = {}) {
  const bytes = Buffer.alloc(27);
  bytes.set([7, 25, 1, model >> 8, model & 255, status, battery, caseByte]);
  return bytes.toString('hex');
}

test('la batería de Pro 2 distingue ambos lados, carga, cero y ausencia de lectura', () => {
  const { decodePro2 } = manager();
  const left = decodePro2(packet());
  assert.equal(left.left, 80);assert.equal(left.right, 50);assert.equal(left.case, 70);assert.equal(left.case_charging, true);
  const right = decodePro2(packet({ status: 0, model: 0x2420, battery: 0x09, caseByte: 0x1f }));
  assert.equal(right.left, 90);assert.equal(right.right, 0);assert.equal(right.right_charging, true);assert.equal(right.case, null);
  assert.equal(decodePro2(packet({ battery: 0xff })).left, null);
  assert.equal(decodePro2(packet({ model: 0x0e20 })), null);
  assert.equal(decodePro2('071901'), null);assert.equal(decodePro2('z'.repeat(54)), null);
});

test('la lectura cercana caduca y dos AirPods con señal parecida no se mezclan', () => {
  const app = manager();app.refreshAirPods();
  app.messages['airpods-ble']({ address: '001122334455', rssi: -80, data: packet() });
  assert.equal(app.getAirPodsState().source, null);
  app.messages['airpods-ble']({ address: '001122334455', rssi: -40, data: packet() });
  const state = app.getAirPodsState();
  assert.equal(state.source, 'nearby');assert.equal(state.battery.left.level, 80);assert.equal(state.canControlNoise, false);
  assert.equal(app.getAirPodsState(state.updatedAt + 120001).battery.left.level, null);
  app.messages['airpods-ble']({ address: '112233445566', rssi: -42, data: packet({ battery: 0x33 }) });
  assert.equal(app.getAirPodsState().status, 'ambiguous');assert.equal(app.getAirPodsState().battery.left.level, null);
  app.stopAirPodsScan();assert.deepEqual(app.commands, ['airpods-scan on', 'airpods-scan off']);
});

test('la conexión de control confirma modo y batería, y descarta un enlace roto', () => {
  const app = manager();
  app.bridgeState({ connected: true, anc: 3, allow_off: false, battery: { left: 0, right: 73, case: 140 }, dev_name: 'Mis AirPods' });
  const state = app.getAirPodsState();
  assert.equal(state.canControlNoise, true);assert.equal(state.mode, 'transparency');assert.equal(state.battery.left.level, 0);assert.equal(state.battery.right.level, 73);assert.equal(state.battery.case.level, null);
  app.bridgeState({ connected: true, link_stale: true, anc: 2 });assert.equal(app.getAirPodsState().canControlNoise, false);
  app.bridgeState(null);assert.equal(app.getAirPodsState().mode, null);
});

function bridgeFixture(timeoutMs = 80) {
  const sockets = [], states = [];
  class Socket extends EventEmitter {
    writes = [];dead = false;
    setEncoding() {}
    write(value) { this.writes.push(JSON.parse(value)); }
    destroy() { if (!this.dead) { this.dead = true;this.emit('close'); } }
  }
  const bridge = createAirPodsBridge({ timeoutMs, onState: state => states.push(state), connect: () => { const socket = new Socket();sockets.push(socket);return socket; } });
  bridge.start();sockets[1].emit('connect');
  const state = (values = {}) => sockets[0].emit('data', JSON.stringify({ event: 'state', connected: true, anc: 3, allow_off: true, ...values }) + '\n');
  return { bridge, sockets, states, state };
}

test('el puente espera la confirmación, acepta mensajes fragmentados y solo envía modos admitidos', async () => {
  const { bridge, sockets, states, state } = bridgeFixture();
  sockets[0].emit('data', '{"event":"state","connected":true,');
  sockets[0].emit('data', '"anc":3,"allow_off":true}\n');
  assert.equal(states.at(-1).anc, 3);
  assert.equal((await bridge.setMode('cualquier-comando')).ok, false);
  assert.equal((await bridge.setMode('__proto__')).error, 'invalid-mode');
  assert.equal((await bridge.setMode('constructor')).error, 'invalid-mode');
  const request = bridge.setMode('cancellation');
  assert.deepEqual(sockets[1].writes.at(-1), { cmd: 'set_anc', mode: 2 });
  assert.equal((await bridge.setMode('adaptive')).error, 'busy');
  state({ anc: 2 });assert.equal((await request).ok, true);
  bridge.start();assert.deepEqual(sockets[1].writes.at(-1), { cmd: 'get_state' });
  bridge.stop();
});

test('timeout, desconexión y Off deshabilitado devuelven un fallo recuperable', async () => {
  const { bridge, state, sockets } = bridgeFixture(20);
  state({ allow_off: false });assert.equal((await bridge.setMode('off')).error, 'unsupported-mode');
  assert.equal((await bridge.setMode('cancellation')).error, 'timeout');
  const pending = bridge.setMode('adaptive');sockets[0].destroy();
  assert.equal((await pending).error, 'disconnected');
  assert.equal((await bridge.setMode('transparency')).error, 'unavailable');
  bridge.stop();
});

test('el comportamiento de minimizar se valida y se puede desactivar', () => {
  const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');
  assert.equal(DEFAULT_SETTINGS.dockWhenMinimized, true);
  assert.equal(validateSettings({}).dockWhenMinimized, true);
  assert.equal(validateSettings({ dockWhenMinimized: false }).dockWhenMinimized, false);
});

test('hello espera al lector tanto si se conecta antes como después del escritor', () => {
  for (const order of [[1, 0], [0, 1]]) {
    const sockets = [];
    class Socket extends EventEmitter {
      writes = [];
      setEncoding() {}
      write(value) { this.writes.push(JSON.parse(value)); }
      destroy() {}
    }
    const bridge = createAirPodsBridge({ onState() {}, connect() { const s = new Socket();sockets.push(s);return s; } });
    bridge.start();
    sockets[order[0]].emit('connect');
    assert.deepEqual(sockets[1].writes, [], 'no pierde el estado inicial enviando hello demasiado pronto');
    sockets[order[1]].emit('connect');
    assert.deepEqual(sockets[1].writes, [{cmd:'hello',kind:'tray'}]);
    sockets[0].emit('connect');
    assert.equal(sockets[1].writes.length, 1, 'no duplica la suscripción');
    bridge.stop();
  }
});

test('la ausencia del servicio y el acceso bloqueado tienen diagnósticos distintos', () => {
  for (const [code, status] of [['ENOENT','service-unavailable'], ['EACCES','permission-denied']]) {
    const sockets = [], reports = [];
    class Socket extends EventEmitter { setEncoding() {} destroy() {} }
    const bridge = createAirPodsBridge({ onState() {}, onStatus: state => reports.push(state), connect() { const s = new Socket();sockets.push(s);return s; } });
    bridge.start();sockets[0].emit('error', Object.assign(new Error(code), {code}));
    assert.equal(bridge.getStatus().status, status);
    assert.equal(reports.at(-1).errorCode, code);
    bridge.stop();assert.equal(bridge.getStatus().status, 'idle');
  }
});

test('reparar una conexión estancada espera un estado nuevo y permite volver a cambiar de modo', async () => {
  const {bridge, sockets, state} = bridgeFixture();
  state({link_stale:true});assert.equal(bridge.getStatus().status, 'stale');
  const repaired = bridge.repairConnection();
  assert.deepEqual(sockets[1].writes.at(-1), {cmd:'repair_connection'});
  assert.equal((await bridge.repairConnection()).error, 'busy');
  state({connected:false});
  state({anc:3});assert.equal((await repaired).ok, true);
  assert.equal(bridge.getStatus().status, 'ready');
  const changed = bridge.setMode('cancellation');state({anc:2});assert.equal((await changed).ok, true);
  bridge.stop();
});
