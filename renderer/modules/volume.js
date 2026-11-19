// =============================================================================
//  renderer/modules/volume.js — El volumen de Windows en la isla
// -----------------------------------------------------------------------------
//  Cada vez que cambias el volumen (teclas, rueda, mezclador...), el WinHelper
//  avisa a main.js y nos llega aquí:
//    • Con el panel cerrado, la isla se convierte 1,5 s en una barra de volumen.
//    • Con el panel abierto, la barra sale 1,5 s en lugar de la fecha.
//  Windows 11 sigue enseñando su indicador (no se puede ocultar). Si prefieres
//  solo el de Windows: "volumeIndicator": false en settings.json.
// =============================================================================

import { $, setText } from './utils.js';
import { state } from './state.js';
import { showVolume, updateShape } from './island.js';
import { onPanelChange } from './panel.js';
import { describeOutput, onAudioChange } from './outputs.js';

const VOLUME_MS = 1500;

const volumeEl = $('volume');
const volumeValue = $('volume-value');
const volumeName = $('volume-name');
const volumeDeviceIcon = $('volume-device-icon');
const volumeProgress = $('volume-progress');
const topbar = $('topbar');
const topbarVolume = $('topbar-volume');
const topbarValue = $('topbar-volume-value');
const topbarDeviceIcon = $('topbar-volume-icon');

let topbarTimer = null;

function renderOutputDevice() {
  const output = describeOutput();
  volumeEl.dataset.device = output.kind;
  topbarVolume.dataset.device = output.kind;
  setText(volumeName, output.name);
  volumeDeviceIcon.setAttribute('href', `#${output.icon}`);
  topbarDeviceIcon.setAttribute('href', `#${output.icon}`);
  const viewBox = output.kind === 'airpods' ? '0 0 568 716' : '0 0 24 24';
  volumeDeviceIcon.ownerSVGElement?.setAttribute('viewBox', viewBox);
  topbarDeviceIcon.ownerSVGElement?.setAttribute('viewBox', viewBox);
  volumeProgress.setAttribute('aria-label', `Volumen de ${output.name}`);
  topbarVolume.setAttribute('aria-label', `Volumen de ${output.name}`);
  topbarVolume.title = `Volumen · ${output.name}`;
}

function renderVolume() {
  const { level, muted } = state.volume;
  const percent = Math.round(level * 100);

  // Isla
  volumeEl.style.setProperty('--volume', muted ? '0' : String(level));
  volumeEl.dataset.muted = String(muted);
  volumeEl.dataset.level = percent === 0 ? 'zero' : level < 0.5 ? 'low' : 'high';
  // Al mantener una tecla pulsada, la barra continúa desde su posición visible;
  // los números cambian sin reiniciar rodillos ni alterar el ancho de la tarjeta.
  setText(volumeValue, muted ? 'Silencio' : `${percent}%`);
  volumeProgress.setAttribute('aria-valuenow', String(muted ? 0 : percent));
  volumeProgress.setAttribute('aria-valuetext', muted ? 'Silencio' : `${percent}%`);

  // Barra superior del panel
  topbarVolume.style.setProperty('--volume', muted ? '0' : String(level));
  topbarVolume.dataset.muted = String(muted);
  setText(topbarValue, muted ? 'Silencio' : `${percent}%`);
  topbarVolume.setAttribute('aria-valuenow', String(muted ? 0 : percent));
  topbarVolume.setAttribute('aria-valuetext', muted ? 'Silencio' : `${percent}%`);
}

/** Guarda el volumen sin enseñarlo (al arrancar). */
export function loadInitialVolume(volume) {
  if (!volume || !Number.isFinite(volume.level)) return;
  state.volume = { level: Math.min(1, Math.max(0, volume.level)), muted: volume.muted === true };
  renderOutputDevice();
  renderVolume();
}

function onVolumeChange(volume) {
  if (!volume || !Number.isFinite(volume.level)) return;
  state.volume = { level: Math.min(1, Math.max(0, volume.level)), muted: volume.muted === true };
  renderVolume();
  if (!state.settings.volumeIndicator) return;

  if (state.isExpanded) {
    topbar.classList.add('is-volume');
    topbarVolume.setAttribute('aria-hidden', 'false');
    clearTimeout(topbarTimer);
    topbarTimer = setTimeout(() => { topbar.classList.remove('is-volume');topbarVolume.setAttribute('aria-hidden', 'true'); }, VOLUME_MS);
  } else {
    // Si sigues cambiándolo, la barra se queda: cada cambio le da otro 1,5 s.
    showVolume(VOLUME_MS);
    updateShape();
  }
}

export function initVolume() {
  onAudioChange(renderOutputDevice);
  renderOutputDevice();
  window.notch.volume.onChange(onVolumeChange);
  onPanelChange((expanded) => {
    if (expanded) return;
    clearTimeout(topbarTimer);
    topbar.classList.remove('is-volume');
    topbarVolume.setAttribute('aria-hidden', 'true');
  });
}
