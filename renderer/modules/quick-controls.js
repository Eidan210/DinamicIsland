// =============================================================================
//  renderer/modules/quick-controls.js — Control rápido (Premium)
// -----------------------------------------------------------------------------
//  Un diálogo de módulos, como un centro de control: Bluetooth y salida de
//  audio, el estado del PC en anillos (cada 2 s solo mientras está abierto),
//  pantalla, sonido general, el volumen de cada app que suena y lo que está en
//  marcha (descargas y «michi-actividad»). Lo de Windows lo hace el proceso
//  principal (main/plus/controls.js).
// =============================================================================

import { $, setText } from './utils.js';

const decimal = value => String(value).replace('.', ',');
const clamp = value => Math.max(0, Math.min(100, Math.round(Number(value) || 0)));

/** Pinta el relleno blanco de un deslizador grueso. */
function paintFat(input) {
  input.style.setProperty('--v', String(clamp(input.value)));
}

function setRing(name, value, note) {
  const ring = document.querySelector(`.qc-ring[data-meter="${name}"]`);
  if (!ring) return;
  const known = Number.isFinite(value);
  setText($(`qc-${name}`), known ? `${Math.round(value)}%` : '—');
  ring.style.setProperty('--qc-value', String(known ? clamp(value) : 0));
  ring.dataset.hot = String(known && value >= 90);
  const noteEl = $(`qc-${name}-note`);
  if (noteEl && note) setText(noteEl, note);
}

/** Lo que manda main/plus/monitor.js: { cpu, ram:{usedGb,totalGb,percent}, disk:{freeGb,totalGb,percent} } */
export function renderMonitor(sample) {
  if (!sample) return;
  setRing('cpu', sample.cpu);
  const ram = sample.ram;
  setRing('ram', ram?.percent, ram ? `RAM · ${decimal(ram.usedGb)} GB` : 'RAM');
  const disk = sample.disk;
  setRing('disk', disk?.percent, disk ? `Disco · ${decimal(disk.freeGb)} GB` : 'Disco');
}

function speakerIcon(muted) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#${muted ? 'i-speaker-slash' : 'i-speaker'}"></use></svg>`;
}

function appRow(app, api, refresh) {
  const row = document.createElement('li');
  row.className = 'qc-app';
  row.dataset.active = String(app.active === true);
  row.dataset.muted = String(app.muted === true);
  const range = document.createElement('input');
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.step = '1';
  range.value = String(app.volume);
  range.setAttribute('aria-label', `Volumen de ${app.name}`);
  range.title = `${app.name} · ${app.volume}%`;
  paintFat(range);
  const name = document.createElement('span');
  name.className = 'qc-app-name';
  name.textContent = app.name;
  // Con poco volumen el nombre queda sobre la parte gris: que se lea igual.
  const labelLight = () => { row.dataset.lightLabel = String(Number(range.value) < 45); };
  labelLight();
  const mute = document.createElement('button');
  mute.type = 'button';
  mute.className = 'qc-mute';
  mute.setAttribute('aria-pressed', String(app.muted === true));
  mute.setAttribute('aria-label', app.muted ? `Activar el sonido de ${app.name}` : `Silenciar ${app.name}`);
  mute.title = app.muted ? 'Activar sonido' : 'Silenciar';
  mute.innerHTML = speakerIcon(app.muted);
  let timer;
  range.addEventListener('input', () => {
    paintFat(range);
    labelLight();
    range.title = `${app.name} · ${range.value}%`;
    clearTimeout(timer);
    timer = setTimeout(() => api.setAppVolume(app.pid, Number(range.value)).catch(() => {}), 120);
  });
  mute.addEventListener('click', () => {
    api.setAppMute(app.pid, app.muted !== true).then(refresh).catch(() => {});
  });
  row.append(range, mute, name);
  return row;
}

function liveRow(item) {
  const row = document.createElement('li');
  row.className = 'qc-live-item';
  row.dataset.state = item.state;
  row.dataset.kind = item.kind;
  const title = document.createElement('strong');
  title.textContent = item.title;
  title.title = item.title;
  const detail = document.createElement('small');
  detail.textContent = item.detail;
  row.append(title, detail);
  if (Number.isFinite(item.progress)) {
    row.style.setProperty('--qc-progress', String(item.progress));
    row.append(document.createElement('i'));
  }
  return row;
}

/** La lista de main/plus/live.js. */
export function renderLive(items) {
  const list = $('qc-live');
  if (!list) return;
  const rows = Array.isArray(items) ? items : [];
  list.replaceChildren(...rows.map(liveRow));
  $('qc-live-section').hidden = rows.length === 0;
}

export function initQuickControls(bindPanelDialog) {
  const api = window.notch.plus;
  const trigger = $('quick-controls-open');
  const dialog = $('quick-controls');
  if (!api?.controls || !trigger || !dialog) return null;
  const brightness = $('qc-brightness');
  const master = $('qc-master');
  const masterMute = $('qc-master-mute');
  const bluetooth = $('qc-bluetooth');
  const output = $('qc-output');
  const status = $('qc-status');
  let version = 0;
  let masterMuted = false;

  function showMaster(state) {
    master.disabled = !state;
    masterMute.disabled = !state;
    if (!state) return;
    master.value = String(state.volume);
    paintFat(master);
    masterMuted = state.muted === true;
    masterMute.setAttribute('aria-pressed', String(masterMuted));
    masterMute.setAttribute('aria-label', masterMuted ? 'Activar el sonido' : 'Silenciar todo');
    masterMute.innerHTML = speakerIcon(masterMuted);
    $('qc-master-row').title = state.name ? `Sonido · ${state.name} · ${state.volume}%` : `Sonido · ${state.volume}%`;
  }

  function showBluetooth(state) {
    const available = state?.available === true;
    bluetooth.disabled = !available;
    bluetooth.setAttribute('aria-checked', String(available && state.on === true));
    setText($('qc-bluetooth-state'), !available ? 'No disponible' : state.on ? 'Activado' : 'Desactivado');
  }

  async function refresh() {
    const mine = ++version;
    const state = await api.controls().catch(() => null);
    if (mine !== version || !dialog.open) return;
    if (!state?.ok) {
      setText(status, state?.error === 'premium' ? 'Control rápido es de Michi Premium.' : 'Windows no respondió. Vuelve a abrirlo en un momento.');
      return;
    }
    setText(status, '');
    const apps = state.apps || [];
    $('qc-apps').replaceChildren(...apps.map(app => appRow(app, api, refresh)));
    $('qc-apps-empty').hidden = apps.length > 0;
    showMaster(state.master);
    showBluetooth(state.bluetooth);
    const hasBrightness = Number.isFinite(state.brightness);
    brightness.disabled = !hasBrightness;
    $('qc-brightness-row').title = hasBrightness ? `Pantalla · ${state.brightness}%` : 'Solo la pantalla del portátil deja cambiar el brillo';
    if (hasBrightness) brightness.value = String(state.brightness);
    paintFat(brightness);
  }

  async function refreshOutputs() {
    const audio = await window.notch.audio?.getState?.().catch(() => null);
    const devices = audio?.devices?.length ? audio.devices : [{ id: '', name: 'Predeterminada', isDefault: true }];
    output.disabled = devices.length < 2;
    output.replaceChildren(...devices.map(device => {
      const option = document.createElement('option');
      option.value = device.id;
      option.textContent = device.name;
      option.selected = device.isDefault === true;
      return option;
    }));
  }

  const modal = bindPanelDialog(dialog, trigger, () => {
    version++;
    api.wantMonitor(false);
  });

  function open() {
    if (!modal.open()) return false;
    api.wantMonitor(true);
    refresh();
    refreshOutputs();
    api.liveList?.().then(renderLive).catch(() => {});
    return true;
  }

  trigger.addEventListener('click', open);
  api.onMonitor?.(renderMonitor);
  api.onLive?.(renderLive);
  window.notch.audio?.onChange?.(() => { if (dialog.open) refreshOutputs(); });

  let brightnessTimer;
  brightness.addEventListener('input', () => {
    paintFat(brightness);
    clearTimeout(brightnessTimer);
    brightnessTimer = setTimeout(() => api.setBrightness(Number(brightness.value)).catch(() => {}), 200);
  });
  let masterTimer;
  master.addEventListener('input', () => {
    paintFat(master);
    clearTimeout(masterTimer);
    masterTimer = setTimeout(() => api.setMasterVolume?.(Number(master.value)).catch(() => {}), 120);
  });
  masterMute.addEventListener('click', async () => {
    const reply = await api.setMasterMute?.(!masterMuted).catch(() => null);
    if (reply?.ok) showMaster(reply.master);
  });
  bluetooth.addEventListener('click', async () => {
    const next = bluetooth.getAttribute('aria-checked') !== 'true';
    bluetooth.disabled = true;
    const reply = await api.setBluetooth(next).catch(() => null);
    bluetooth.disabled = false;
    if (reply?.ok) showBluetooth(reply.bluetooth);
    else setText(status, 'Windows no dejó cambiar el Bluetooth. Puede que otra app lo esté usando.');
  });
  output.addEventListener('change', () => window.notch.audio?.setOutput?.(output.value));

  return { open, close: modal.close };
}
