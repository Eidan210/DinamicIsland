// =============================================================================
//  main/audio.js — Las salidas de audio (altavoces, auriculares...)
// -----------------------------------------------------------------------------
//  El WinHelper nos manda la lista de salidas cada vez que cambia:
//    {"type":"audio-devices","devices":[{"id":"...","name":"...","isDefault":true}]}
//  y, cuando eliges otra en la página Música, le pedimos que la haga
//  predeterminada ("set-output <id>"). Si Windows no lo permite, sale un
//  aviso y todo sigue igual.
// =============================================================================

'use strict';

const { sendToRenderer } = require('./bridge');
const { onHelperMessage, onHelperStatus, sendToHelper } = require('./helper');
const { addNotice, clearNotice } = require('./notices');

const RESULT_TIMEOUT = 6000; // si el helper no contesta en 6 s, damos el cambio por fallido
// Forma de los ids de Windows: {0.0.0.00000000}.{guid}. Solo mandamos al
// helper ids con esta forma y que estén en la lista que él mismo nos dio.
const DEVICE_ID = /^\{[0-9.]+\}\.\{[0-9a-f-]+\}$/i;
const MAX_DEVICES = 32;
let hasDeviceSnapshot = false;
const recentConnections = new Map();
const CONNECTION_QUIET_MS = 5000; // Windows puede activar los perfiles estéreo y manos libres por separado.

const audio = {
  devices: [], // [{ id, name, isDefault }]
  pendingId: null, // la salida que estamos poniendo
  pendingTimer: null,
};

function getAudioState() {
  return { devices: audio.devices, pendingId: audio.pendingId };
}

function sendAudioState() {
  sendToRenderer('audio:state', getAudioState());
}

function cleanDevices(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((device) => device && typeof device.id === 'string' && DEVICE_ID.test(device.id))
    .slice(0, MAX_DEVICES)
    .map((device) => ({
      id: device.id,
      name: String(device.name || 'Salida de audio').slice(0, 120),
      isDefault: device.isDefault === true,
      kind: device.kind === 'headphones' ? 'headphones' : '',
    }));
}

function headphoneDetails(device) {
  if (/airpods/i.test(device.name) && !/airpods\s*max/i.test(device.name)) {
    // Windows suele publicar solo «AirPods» o el nombre personalizado de los Pro 2 del usuario.
    return { kind: 'airpods', title: 'AirPods Pro 2' };
  }
  if (device.kind === 'headphones' || /auricular|headphone|headset|casco|earbud|\bbuds\b|airpods|\bbeats\b/i.test(device.name)) {
    return { kind: 'headphones', title: device.name };
  }
  return null;
}

function connectionKey(device) {
  return device.name.toLocaleLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/hands[ -]?free|ag audio|stereo|auriculares?|headphones?|headset/gi, '')
    .replace(/[()\s-]+/g, ' ').trim();
}

function announceConnections(next) {
  if (!hasDeviceSnapshot) return; // Lo que ya estaba conectado al arrancar no es una conexión nueva.
  const previousIds = new Set(audio.devices.map(device => device.id));
  const previousNames = new Set(audio.devices.filter(headphoneDetails).map(connectionKey));
  const connectedNames = new Set(next.filter(headphoneDetails).map(connectionKey));
  const now = Date.now();
  for (const [key, time] of recentConnections) {
    if (!connectedNames.has(key) || now - time >= CONNECTION_QUIET_MS) recentConnections.delete(key);
  }
  const added = next.filter(device => !previousIds.has(device.id) && headphoneDetails(device))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  for (const device of added) {
    const key = connectionKey(device) || device.id;
    if (previousNames.has(key) || recentConnections.has(key)) continue;
    recentConnections.set(key, now);
    addNotice({ ...headphoneDetails(device), key: `audio-connected:${key}`, text: 'Conectados', tone: 'success', alert: true });
  }
}

/** La página pide usar otra salida. */
function setOutputDevice(id) {
  const device = audio.devices.find((item) => item.id === id);
  if (!device || device.isDefault || audio.pendingId) return;
  audio.pendingId = id;
  sendToHelper(`set-output ${id}`);
  sendAudioState();
  // Un helper antiguo (sin recompilar) no contesta: no nos quedamos esperando.
  audio.pendingTimer = setTimeout(() => finishChange(false), RESULT_TIMEOUT);
}

function finishChange(ok) {
  if (!audio.pendingId) return;
  clearTimeout(audio.pendingTimer);
  audio.pendingId = null;
  if (ok) {
    clearNotice('audio-output');
  } else {
    addNotice({
      key: 'audio-output',
      kind: 'error',
      tone: 'warning',
      title: 'No se pudo cambiar la salida de audio',
      text: 'Windows no lo permitió. Cámbiala en Configuración → Sistema → Sonido.',
      alert: true,
    });
  }
  sendAudioState();
}

onHelperMessage('audio-devices', (message) => {
  if (!Array.isArray(message.devices)) return;
  const next = cleanDevices(message.devices);
  announceConnections(next);
  hasDeviceSnapshot = true;
  audio.devices = next;
  sendAudioState();
});

onHelperMessage('audio-output-result', (message) => finishChange(message.ok === true));

onHelperStatus((status) => {
  if (status === 'ok') return; // la lista llega enseguida
  hasDeviceSnapshot = false;
  recentConnections.clear();
  audio.devices = [];
  finishChange(false);
  sendAudioState();
});

module.exports = { getAudioState, setOutputDevice };
