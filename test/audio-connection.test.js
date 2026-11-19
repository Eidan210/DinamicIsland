'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const speaker = { id: '{0.0.0.00000000}.{00000000-0000-0000-0000-000000000001}', name: 'Altavoces (Realtek Audio)', isDefault: true };
const airpods = { id: '{0.0.0.00000000}.{00000000-0000-0000-0000-000000000002}', name: 'Headphones (AirPods Pro 2 Stereo)', isDefault: true };
function setup() {
  const handlers = {}, notices = [];
  let onStatus, now = 10000;
  const mocks = {
    './helper': { onHelperMessage: (type, fn) => { handlers[type] = fn; }, onHelperStatus: fn => { onStatus = fn; }, sendToHelper() {} },
    './bridge': { sendToRenderer() {} },
    './notices': { addNotice: notice => notices.push(notice), clearNotice() {} },
  };
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../main/audio.js'), 'utf8');
  vm.runInNewContext(`(function(require,module){${source}\n})`, { Date: { now: () => now }, setTimeout, clearTimeout })
    (name => mocks[name], module);
  return { notices, audio: module.exports, devices: devices => handlers['audio-devices']({ devices }), status: value => onStatus(value), advance: ms => { now += ms; } };
}

test('la lista inicial de salidas no anuncia conexiones que ya existían', () => {
  const env = setup();
  env.devices([speaker, airpods]);
  assert.equal(env.notices.length, 0);
  assert.equal(env.audio.getAudioState().devices.length, 2);
});

test('conectar los AirPods muestra su modelo una sola vez, sin avisar al cambiar la salida', () => {
  const env = setup();
  env.devices([speaker]);
  env.devices([speaker, airpods]);
  assert.equal(env.notices.length, 1);
  assert.equal(env.notices[0].title, 'AirPods Pro 2');
  assert.equal(env.notices[0].kind, 'airpods');
  assert.equal(env.notices[0].text, 'Conectados');
  assert.equal(env.notices[0].alert, true);
  env.devices([speaker, airpods]);
  env.devices([{ ...speaker, isDefault: false }, airpods]);
  assert.equal(env.notices.length, 1);
});

test('los perfiles estéreo y manos libres de los mismos AirPods no duplican el aviso', () => {
  const env = setup();
  const handsFree = { ...airpods, id: airpods.id.replace(/2\}$/, '3}'), name: 'Headset (AirPods Pro 2 Hands-Free AG Audio)' };
  env.devices([speaker]);
  env.devices([speaker, airpods, handsFree]);
  env.devices([speaker, handsFree]);
  env.devices([speaker, airpods, handsFree]);
  assert.equal(env.notices.length, 1);
});

test('desconectar y volver a conectar los mismos AirPods avisa incluso sin esperar', () => {
  const env = setup();
  env.devices([speaker]);
  env.devices([speaker, airpods]);
  env.devices([speaker]);
  env.devices([speaker, airpods]);
  assert.equal(env.notices.length, 2);
});

test('reiniciar el helper no convierte su inventario en conexiones nuevas', () => {
  const env = setup();
  env.devices([speaker]);
  env.devices([speaker, airpods]);
  env.status('error');
  assert.equal(env.audio.getAudioState().devices.length, 0);
  env.status('ok');
  env.devices([speaker, airpods]);
  assert.equal(env.notices.length, 1);
});

test('el tipo de Windows reconoce nombres personalizados y descarta otras salidas o mensajes inválidos', () => {
  const env = setup();
  const custom = { ...airpods, name: 'Mi música', kind: 'headphones' };
  env.devices([speaker]);
  env.devices([speaker, { ...airpods, name: 'Pantalla HDMI' }]);
  assert.equal(env.notices.length, 0);
  env.devices([speaker]);
  env.devices([speaker, custom]);
  assert.equal(env.notices.length, 1);
  assert.equal(env.notices[0].title, 'Mi música');
  assert.equal(env.notices[0].kind, 'headphones');
  env.devices(null);
  assert.equal(env.audio.getAudioState().devices.length, 2);
  env.devices([speaker, custom, { id: 'invalid', name: 'AirPods Pro 2' }]);
  assert.equal(env.notices.length, 1);
});
