// =============================================================================
//  renderer/modules/quick-controls.js — Control rápido (Premium)
// -----------------------------------------------------------------------------
//  Un diálogo con el estado del PC (CPU, RAM y disco, cada 2 s solo mientras
//  está abierto), el brillo, el Bluetooth, la salida de audio, el volumen de
//  cada app que suena y lo que está en marcha (descargas y «michi-actividad»).
//  Lo de Windows lo hace el proceso principal (main/plus/controls.js).
// =============================================================================

import { $, setText } from './utils.js';

const decimal = value => String(value).replace('.', ',');
const percent = value => (Number.isFinite(value) ? `${Math.round(value)} %` : '—');

function setMeter(name, value, note) {
  const meter = document.querySelector(`.qc-meter[data-meter="${name}"]`);
  if (!meter) return;
  setText($(`qc-${name}`), percent(value));
  meter.style.setProperty('--qc-fill', String(Number.isFinite(value) ? Math.max(0, Math.min(100, value)) / 100 : 0));
  meter.dataset.hot = String(Number.isFinite(value) && value >= 90);
  const noteEl = $(`qc-${name}-note`);
  if (noteEl) setText(noteEl, note || '');
}

/** Lo que manda main/plus/monitor.js: { cpu, ram:{usedGb,totalGb,percent}, disk:{freeGb,totalGb,percent} } */
export function renderMonitor(sample) {
  if (!sample) return;
  setMeter('cpu', sample.cpu);
  const ram = sample.ram;
  setMeter('ram', ram?.percent, ram ? `${decimal(ram.usedGb)} de ${decimal(ram.totalGb)} GB` : '');
  const disk = sample.disk;
  setMeter('disk', disk?.percent, disk ? `${decimal(disk.freeGb)} GB libres` : '');
}

function appRow(app, api, refresh) {
  const row = document.createElement('li');
  row.className = 'qc-app';
  row.dataset.active = String(app.active === true);
  const name = document.createElement('span');
  name.className = 'qc-app-name';
  name.textContent = app.name;
  name.title = app.name;
  const range = document.createElement('input');
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.step = '1';
  range.value = String(app.volume);
  range.setAttribute('aria-label', `Volumen de ${app.name}`);
  const mute = document.createElement('button');
  mute.type = 'button';
  mute.className = 'qc-mute';
  mute.setAttribute('aria-pressed', String(app.muted === true));
  mute.setAttribute('aria-label', app.muted ? `Activar el sonido de ${app.name}` : `Silenciar ${app.name}`);
  mute.title = app.muted ? 'Activar sonido' : 'Silenciar';
  mute.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#${app.muted ? 'i-speaker-slash' : 'i-speaker'}"></use></svg>`;
  let timer;
  range.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => api.setAppVolume(app.pid, Number(range.value)).catch(() => {}), 120);
  });
  mute.addEventListener('click', () => {
    api.setAppMute(app.pid, app.muted !== true).then(refresh).catch(() => {});
  });
  row.append(name, range, mute);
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
    const bar = document.createElement('i');
    bar.style.setProperty('--qc-fill', String(item.progress));
    row.append(bar);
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
  const brightnessValue = $('qc-brightness-value');
  const bluetooth = $('qc-bluetooth');
  const output = $('qc-output');
  const status = $('qc-status');
  let version = 0;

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
    $('qc-bluetooth-row').hidden = !state.bluetooth?.available;
    bluetooth.setAttribute('aria-checked', String(state.bluetooth?.on === true));
    const hasBrightness = Number.isFinite(state.brightness);
    $('qc-brightness-row').hidden = !hasBrightness;
    if (hasBrightness) {
      brightness.value = String(state.brightness);
      setText(brightnessValue, String(state.brightness));
    }
  }

  async function refreshOutputs() {
    const audio = await window.notch.audio?.getState?.().catch(() => null);
    const devices = audio?.devices || [];
    $('qc-output-row').hidden = devices.length < 2;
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
    setText(brightnessValue, brightness.value);
    clearTimeout(brightnessTimer);
    brightnessTimer = setTimeout(() => api.setBrightness(Number(brightness.value)).catch(() => {}), 200);
  });
  bluetooth.addEventListener('click', async () => {
    const next = bluetooth.getAttribute('aria-checked') !== 'true';
    bluetooth.disabled = true;
    const reply = await api.setBluetooth(next).catch(() => null);
    bluetooth.disabled = false;
    if (reply?.ok) bluetooth.setAttribute('aria-checked', String(reply.bluetooth?.on === true));
    else setText(status, 'Windows no dejó cambiar el Bluetooth. Puede que otra app lo esté usando.');
  });
  output.addEventListener('change', () => window.notch.audio?.setOutput?.(output.value));

  return { open, close: modal.close };
}
