'use strict';

const { sendToRenderer } = require('./bridge');
const { onHelperMessage, onHelperStatus, sendToHelper } = require('./helper');
const { createAirPodsBridge, MODES } = require('./airpods-bridge');
const { addNotice } = require('./notices');

const BATTERY_MAX_AGE = 120000;
const nearby = new Map();
let bridgeState = null, bleStatus = 'idle', lastBle = null, scanning = false;
const level = value => Number.isInteger(value) && value >= 0 && value <= 100 ? value : null;
const batteryOf = raw => Object.fromEntries(['left', 'right', 'case'].map(key => [key, { level: level(raw?.[key]), charging: raw?.[`${key}_charging`] === true }]));

/** Datos de proximidad Apple 0x07/0x19: lecturas aproximadas, no una identidad verificada. */
function decodePro2(data) {
  if (typeof data !== 'string' || !/^[a-f\d]{54}$/i.test(data)) return null;
  const bytes = Buffer.from(data, 'hex');
  if (bytes[0] !== 7 || bytes[1] !== 25 || bytes[2] !== 1 || ![0x1420, 0x2420].includes(bytes.readUInt16BE(3))) return null;
  const leftSender = Boolean(bytes[5] & 0x20);
  const sender = bytes[6] >> 4, other = bytes[6] & 15, charge = bytes[7] >> 4;
  const percent = value => value <= 10 ? value * 10 : null;
  return {
    left: percent(leftSender ? sender : other), right: percent(leftSender ? other : sender), case: percent(bytes[7] & 15),
    left_charging: Boolean(charge & (leftSender ? 1 : 2)), right_charging: Boolean(charge & (leftSender ? 2 : 1)), case_charging: Boolean(charge & 4),
  };
}

function getAirPodsState(now = Date.now()) {
  const controlStatus = bridge.getStatus?.().status;
  const live = bridgeState?.connected === true && bridgeState.link_stale !== true && (!controlStatus || controlStatus === 'ready');
  const fresh = lastBle && now - lastBle.at < BATTERY_MAX_AGE;
  return {
    connected: live, canControlNoise: live && [1, 2, 3, 4].includes(bridgeState.anc),
    mode: live ? Object.keys(MODES).find(key => MODES[key] === bridgeState.anc) || null : null,
    allowOff: live && bridgeState.allow_off === true,
    battery: batteryOf(live ? bridgeState.battery : fresh && bleStatus !== 'ambiguous' ? lastBle.battery : null),
    source: live ? 'bridge' : fresh && bleStatus !== 'ambiguous' ? 'nearby' : null,
    updatedAt: live ? bridgeState.at : fresh ? lastBle.at : 0,
    status: live ? 'connected' : bleStatus,
    controlStatus: controlStatus || (live ? 'ready' : 'unavailable'),
    name: live ? String(bridgeState.dev_name || 'AirPods Pro 2').slice(0, 120) : 'AirPods Pro 2',
  };
}
function broadcast() { sendToRenderer('airpods:state', getAirPodsState()); }
const MODE_LABELS = { off: 'Control de ruido desactivado', cancellation: 'Cancelación de ruido', transparency: 'Modo ambiente', adaptive: 'Audio adaptativo' };
const bridge = createAirPodsBridge({ onStatus: () => broadcast(), onState: next => {
  const previous = getAirPodsState();
  bridgeState = next ? { ...next, at: Date.now() } : null;
  const current = getAirPodsState();
  // El primer estado y una reconexión son una lectura inicial, no un cambio de modo.
  if (previous.canControlNoise && current.canControlNoise && previous.mode !== current.mode && previous.name === current.name) {
    addNotice({ key: 'airpods-noise-mode', kind: 'airpods', title: 'AirPods Pro 2', text: MODE_LABELS[current.mode], mode: current.mode, tone: 'success', alert: true });
  }
  broadcast();
} });

function initAirPods() { bridge.start(); }

function refreshAirPods() {
  scanning = true;bleStatus = 'scanning';nearby.clear();
  sendToHelper('airpods-scan on');bridge.start();broadcast();
  return getAirPodsState();
}
function stopAirPodsScan() { scanning = false;sendToHelper('airpods-scan off'); }
function stopAirPods() { stopAirPodsScan();bridge.stop();nearby.clear();lastBle = null; }

onHelperMessage('airpods-ble', message => {
  if (!scanning || !Number.isFinite(message.rssi) || message.rssi < -65 || !/^[a-f\d]{12}$/i.test(message.address || '')) return;
  const battery = decodePro2(message.data);
  if (!battery) return;
  const now = Date.now();
  for (const [key, entry] of nearby) if (now - entry.at > 10000) nearby.delete(key);
  if (nearby.size >= 16 && !nearby.has(message.address)) return;
  nearby.set(message.address, { battery, at: now, rssi: message.rssi });
  const candidates = [...nearby.values()].sort((a, b) => b.rssi - a.rssi);
  if (candidates.length > 1 && candidates[0].rssi - candidates[1].rssi < 8) bleStatus = 'ambiguous';
  else { lastBle = candidates[0];bleStatus = 'nearby'; }
  broadcast();
});
onHelperMessage('airpods-scan', message => {
  if (['unavailable', 'scanning', 'idle'].includes(message.status) && bleStatus !== 'ambiguous') bleStatus = message.status;
  broadcast();
});
onHelperStatus(status => { if (status !== 'ok') { scanning = false;lastBle = null;nearby.clear();bleStatus = 'unavailable';broadcast(); } });

async function setNoiseMode(mode) { const result = await bridge.setMode(mode);return { ...result, state: getAirPodsState() }; }
async function repairConnection() { const result = await bridge.repairConnection();return { ...result, state: getAirPodsState() }; }

module.exports = { decodePro2, getAirPodsState, initAirPods, refreshAirPods, stopAirPodsScan, stopAirPods, setNoiseMode, repairConnection };
