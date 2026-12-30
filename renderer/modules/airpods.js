import { $, setRollingText, createMotionGroup, cssEasing, getMotionScale } from './utils.js';
import { state } from './state.js';
import { onAudioChange } from './outputs.js';
import { claimPanelPopover, onPanelChange, releasePanelPopover } from './panel.js';
import { onTabChange, syncTallState } from './tabs.js';
import { updateShape } from './island.js';

const pane = $('airpods-panel'), button = $('airpods-button');
const panelMotion = createMotionGroup();
const modeButtons = [...pane.querySelectorAll('[data-airpods-mode]')];
let telemetry = {}, pendingMode = null, failure = '', freshnessTimer = null, refreshGeneration = 0;
let stateGeneration = 0;
let refreshing = false, fullscreenHidden = false, paused = false;
let repairing = false;
const visible = () => state.airpodsOpen && !document.hidden && !fullscreenHidden && !paused;
const MODE_LABELS = { off: 'Desactivado', cancellation: 'Cancelación de ruido', transparency: 'Modo ambiente', adaptive: 'Audio adaptativo' };
const isAirPods = device => /airpods/i.test(device?.name || '') && !/airpods\s*max/i.test(device?.name || '');

export function setAirPodsState(next) { telemetry = next && typeof next === 'object' ? next : {};render(); }

/** Cuándo se leyó la batería, en pocas palabras. */
function batteryAge(updatedAt, source, now = Date.now()) {
  const minutes = Math.floor((now - (updatedAt || 0)) / 60000);
  if (!(updatedAt > 0) || minutes < 0) return 'Sin lectura reciente';
  const when = minutes < 1 ? 'ahora' : minutes < 60 ? `hace ${minutes} min` : `hace ${Math.floor(minutes / 60)} h`;
  return `${source === 'nearby' ? 'Batería aprox.' : 'Batería'} · ${when}`;
}

/** Lo mismo que enseña esta página, para la pantalla dibujada (michi-audifonos.js). */
export function getAirPodsView() {
  const devices = state.audio?.devices || [], device = devices.find(item => isAirPods(item) && item.isDefault) || devices.find(isAirPods);
  const connected = Boolean(device || telemetry.connected), status = telemetry.controlStatus || 'unavailable';
  const recent = Date.now() - (telemetry.updatedAt || 0) < 120000;
  const nearby = !connected && telemetry.source === 'nearby' && recent;
  return {
    name: telemetry.name || device?.name || 'AirPods Pro 2',
    connected, nearby, status,
    isOutput: Boolean(device?.isDefault),
    otherOutput: Boolean(device && !device.isDefault),
    output: devices.find(item => item.isDefault)?.name || '',
    switching: Boolean(state.audio?.pendingId),
    ambiguous: telemetry.status === 'ambiguous',
    canControl: telemetry.connected === true && telemetry.canControlNoise === true,
    canRepair: !$('airpods-repair').hidden,
    needsSetup: !$('airpods-setup').hidden,
    allowOff: telemetry.allowOff === true,
    mode: telemetry.mode || '', pending: pendingMode, failure, refreshing, repairing,
    battery: telemetry.battery || null,
    age: refreshing || telemetry.status === 'scanning' ? 'Buscando…' : connected || nearby ? batteryAge(telemetry.updatedAt, telemetry.source) : 'Sin lectura reciente',
  };
}

function render() {
  const previousMode = pane.dataset.mode;
  const previouslyConnected = pane.dataset.connected === 'true';
  const device = state.audio?.devices?.find(device => isAirPods(device) && device.isDefault)
    || state.audio?.devices?.find(isAirPods);
  const connected = Boolean(device || telemetry.connected);
  const canControl = telemetry.connected === true && telemetry.canControlNoise === true;
  const controlStatus = telemetry.controlStatus || 'unavailable';
  const serviceMissing = ['service-unavailable', 'unavailable', 'permission-denied', 'connection-timeout'].includes(controlStatus);
  const age = Date.now() - (telemetry.updatedAt || 0);
  const fresh = Number.isFinite(telemetry.updatedAt) && telemetry.updatedAt > 0 && age >= 0 && (age < 120000 || (telemetry.source === 'bridge' && telemetry.connected));
  const nearby = !connected && telemetry.source === 'nearby' && fresh;
  button.dataset.connected = String(connected);
  pane.dataset.connected = String(connected);
  pane.dataset.mode = canControl ? telemetry.mode || 'unknown' : 'unknown';
  pane.dataset.scanning = String(telemetry.status === 'scanning');
  pane.dataset.controllable = String(canControl);
  pane.dataset.error = String(Boolean(failure));
  pane.setAttribute('aria-busy', String(refreshing || repairing || Boolean(pendingMode)));
  $('airpods-title').textContent = telemetry.name || device?.name || 'AirPods Pro 2';
  if ($('airpods-live')) $('airpods-live').textContent = canControl ? 'Control disponible' : connected ? 'Audio conectado' : nearby ? 'Cerca de tu PC' : 'Sin conexión';
  $('airpods-refresh').disabled = refreshing;
  $('airpods-refresh').textContent = refreshing ? 'Consultando…' : canControl ? 'Actualizar batería' : 'Reintentar conexión';
  $('airpods-setup').hidden = canControl || !serviceMissing;
  $('airpods-repair').hidden = canControl || serviceMissing || controlStatus === 'connecting';
  $('airpods-repair').disabled = repairing || Boolean(pendingMode);
  $('airpods-repair').textContent = repairing ? 'Reconectando…' : 'Reconectar controles';
  $('airpods-connection').textContent = device?.isDefault ? 'Tu salida de audio' : connected ? 'Conectados' : nearby ? 'Detectados · Sin conectar' : 'Listos para conectar';
  for (const row of pane.querySelectorAll('[data-airpods-battery]')) {
    const value = telemetry.battery?.[row.dataset.airpodsBattery];
    const level = fresh && Number.isInteger(value?.level) && value.level >= 0 && value.level <= 100 ? value.level : null;
    const charging = level !== null && value?.charging === true;
    setRollingText(row.querySelector('strong'), level === null ? '—' : `${level}%`);
    row.dataset.charging = String(charging);
    row.dataset.known = String(level !== null);
    row.style.setProperty('--battery-level', `${level ?? 0}%`);
    row.dataset.low = String(level !== null && level <= 20);
    row.querySelector('.airpods-battery-state').textContent = level === null ? 'Sin dato' : charging ? 'Cargando' : level <= 20 ? 'Batería baja' : 'Batería';
    row.title = `${row.querySelector('span').textContent}: ${level === null ? 'sin lectura reciente' : `${level}%${value.charging ? ', cargando' : ''}`}`;
  }
  $('airpods-freshness').textContent = telemetry.status === 'ambiguous' ? 'Hay varios AirPods cerca. Acerca tu estuche.'
    : fresh && telemetry.source ? `${telemetry.source === 'nearby' ? 'Batería cercana · aprox. de 10%' : 'Batería del dispositivo'} · ${age < 60000 ? 'ahora' : `hace ${Math.floor(age / 60000)} min`}`
    : 'Abre el estuche cerca del PC para leer la batería';
  $('airpods-current-mode').textContent = canControl && MODE_LABELS[telemetry.mode]
    ? MODE_LABELS[telemetry.mode]
    : connected ? 'Modos de escucha' : 'Conecta tus AirPods';
  modeButtons.forEach(item => {
    item.disabled = !canControl || repairing || Boolean(pendingMode) || (item.dataset.airpodsMode === 'off' && !telemetry.allowOff);
    item.setAttribute('aria-pressed', String(canControl && telemetry.mode === item.dataset.airpodsMode));
    item.dataset.pending = String(item.dataset.airpodsMode === pendingMode);
    item.title = !canControl ? 'Requiere una conexión de control con NTPods' : item.dataset.airpodsMode === 'off' && !telemetry.allowOff ? 'Activa el modo Apagado en los ajustes de tus AirPods' : MODE_LABELS[item.dataset.airpodsMode];
  });
  $('airpods-hint').textContent = failure || (repairing ? 'Reconectando el control de tus AirPods…' : pendingMode ? 'Aplicando el modo en tus AirPods…'
    : canControl ? 'Elige cómo escuchar. El cambio se confirma con tus AirPods.'
    : controlStatus === 'permission-denied' ? 'Windows bloqueó el acceso a NTPods. Revisa su instalación y vuelve a conectar.'
    : serviceMissing ? 'El control NTPods no está disponible. Configúralo para detectar el modo y cambiarlo desde la isla.'
    : controlStatus === 'stale' ? 'El audio sigue conectado, pero los controles perdieron el enlace. Pulsa Reconectar controles.'
    : controlStatus === 'syncing' ? 'AirPods conectados. Esperando la lectura del modo de ruido…'
    : connected ? 'El audio está conectado. Pulsa Reconectar controles para activar el enlace con tus AirPods.'
    : 'Conecta tus AirPods en Bluetooth. Abre el estuche cerca del PC para consultar la batería.');
  $('airpods-use').hidden = !device || device.isDefault;
  $('airpods-use').disabled = Boolean(state.audio?.pendingId);
  $('airpods-scan-status').textContent = canControl ? 'Sincronizado con los controles del tallo · NTPods'
    : serviceMissing ? 'El audio Bluetooth y el control de ruido usan conexiones distintas.'
    : telemetry.status === 'scanning' ? 'Buscando batería por Bluetooth…'
    : telemetry.status === 'unavailable' ? 'La lectura Bluetooth no está disponible en este momento.'
    : 'La lectura cercana requiere abrir el estuche junto al PC.';
  if (visible() && connected && (!previouslyConnected || (canControl && previousMode !== pane.dataset.mode))) {
    animateModeConfirmation();
  }
}

function animateModeConfirmation() {
  const scale = getMotionScale();
  if (!scale) return;
  const spring = cssEasing('--spring-smooth');
  panelMotion.play(pane.querySelector('.airpods-wavefront'), [
    { opacity: 0, scale: '.33 .65' },
    { opacity: .95, scale: '.72 .9', offset: .32 },
    { opacity: 0, scale: '1.44 1.21' },
  ], { duration: 740 * scale, easing: 'ease-out' });
  panelMotion.play($('airpods-current-mode'), [
    { opacity: .32, translate: '0 6px' },
    { opacity: 1, translate: '0 0' },
  ], { duration: 320 * scale, easing: spring });
  panelMotion.play(pane.querySelector('[data-airpods-mode][aria-pressed="true"] svg'), [
    { scale: .76, rotate: '-9deg' },
    { scale: 1.16, rotate: '4deg', offset: .52 },
    { scale: 1, rotate: '0deg' },
  ], { duration: 390 * scale, easing: spring });
}

async function refresh() {
  if (refreshing || !visible()) return;
  const generation = ++refreshGeneration;
  const beforeState = stateGeneration;
  refreshing = true;failure = '';render();
  try {
    const result = await window.notch.airpods.refresh();
    if (generation === refreshGeneration && beforeState === stateGeneration && visible()) setAirPodsState(result);
  } catch {
    if (generation === refreshGeneration && state.airpodsOpen) { failure = 'No se pudo consultar Bluetooth. Vuelve a intentarlo.';render(); }
  } finally { if (generation === refreshGeneration) { refreshing = false;render(); } }
}

function syncVisibility() {
  clearInterval(freshnessTimer);freshnessTimer = null;
  if (!visible()) {
    panelMotion.cancel();
    refreshGeneration++;refreshing = false;
    if (state.airpodsOpen) window.notch.airpods.stopScan();
    return;
  }
  freshnessTimer = setInterval(render, 10000);
  refresh();
}

export function closeAirPods({ restoreFocus = false } = {}) {
  if (!state.airpodsOpen) return;
  releasePanelPopover(closeAirPods);
  state.airpodsOpen = false;refreshGeneration++;refreshing = false;
  panelMotion.cancel();
  clearInterval(freshnessTimer);freshnessTimer = null;
  pane.classList.remove('is-open');pane.inert = true;pane.setAttribute('aria-hidden', 'true');
  button.setAttribute('aria-expanded', 'false');
  window.notch.airpods.stopScan();syncTallState();updateShape();
  if (restoreFocus) button.focus({ preventScroll: true });
}

export function initAirPods() {
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (state.airpodsOpen) return closeAirPods();
    claimPanelPopover(closeAirPods);
    state.airpodsOpen = true;pane.classList.add('is-open');pane.inert = false;pane.setAttribute('aria-hidden', 'false');
    button.setAttribute('aria-expanded', 'true');syncTallState();updateShape();render();syncVisibility();
    const scale = getMotionScale();
    const spring = cssEasing('--spring-smooth');
    const frames = [
      ['.airpods-product', { translate: '0 24px', scale: .61, rotate: '-17deg' }, 75, 690],
      ['.airpods-batteries', { translate: '0 11px' }, 170, 415],
      ['.airpods-control-heading', { translate: '12px 0', scale: .985 }, 90, 390],
      ['.airpods-modes', { translate: '15px 7px', scale: .964 }, 140, 450],
    ];
    frames.forEach(([selector, from, delay, duration]) => {
      panelMotion.play(pane.querySelector(selector), [
        { opacity: 0, ...from },
        { opacity: 1, translate: '0 0', scale: 1, rotate: '0deg' },
      ], {
        duration: duration * scale, delay: delay * scale, easing: spring, fill: 'backwards',
      });
    });
    $('airpods-close').focus({ preventScroll: true });
  });
  $('airpods-close').addEventListener('click', () => closeAirPods({ restoreFocus: true }));
  $('airpods-refresh').addEventListener('click', refresh);
  $('airpods-bluetooth').addEventListener('click', () => window.notch.airpods.openBluetooth());
  $('airpods-setup').addEventListener('click', () => window.notch.airpods.openSetup());
  $('airpods-repair').addEventListener('click', async () => {
    if (repairing || pendingMode) return;
    repairing = true;failure = '';render();
    try {
      const result = await window.notch.airpods.repair();
      if (result?.state) setAirPodsState(result.state);
      if (!result?.ok) failure = result?.error === 'timeout' ? 'No se recuperó el control. Abre NTPods y comprueba la conexión de los AirPods.' : 'No se pudo reconectar el control. Comprueba que NTPods esté abierto.';
    } catch { failure = 'No se pudo reconectar el control de los AirPods.'; }
    finally { repairing = false;render(); }
  });
  $('airpods-use').addEventListener('click', () => {
    const output = state.audio.devices.find(isAirPods);
    if (output) window.notch.audio.setOutput(output.id);
  });
  modeButtons.forEach(item => item.addEventListener('click', async () => {
    if (item.disabled || pendingMode) return;
    pendingMode = item.dataset.airpodsMode;failure = '';render();
    try {
      const result = await window.notch.airpods.setMode(pendingMode);
      if (result?.state) setAirPodsState(result.state);
      if (!result?.ok) failure = ({ timeout: 'Los AirPods no confirmaron el cambio. Vuelve a intentarlo.', disconnected: 'Se perdió la conexión con los AirPods.', 'unsupported-mode': 'Activa la opción Apagado en los ajustes de tus AirPods para usarla.', busy: 'Hay otro cambio de modo en curso. Espera un momento.', unavailable: 'El control de AirPods no está conectado.' })[result?.error] || 'No se confirmó el cambio. Comprueba la conexión y vuelve a intentarlo.';
    } catch { failure = 'No se pudo enviar el cambio a los AirPods.'; }
    finally { pendingMode = null;render(); }
  }));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && state.airpodsOpen) { event.preventDefault();event.stopPropagation();closeAirPods({ restoreFocus: true }); }
  }, true);
  document.addEventListener('click', event => {
    if (state.airpodsOpen && !pane.contains(event.target) && !button.contains(event.target)) closeAirPods();
  });
  pane.addEventListener('click', event => event.stopPropagation());
  onAudioChange(render);
  onPanelChange(expanded => { if (!expanded) closeAirPods(); });
  onTabChange(() => closeAirPods());
  document.addEventListener('visibilitychange', syncVisibility);
  window.notch.onFullscreenChange?.(hidden => { fullscreenHidden = hidden;syncVisibility(); });
  window.notch.onPausedChange?.(value => { paused = value;syncVisibility(); });
  window.notch.airpods.onChange(next => { stateGeneration++;setAirPodsState(next); });
  const initial = stateGeneration;
  window.notch.airpods.getState().then(next => { if (stateGeneration === initial) setAirPodsState(next); }).catch(() => render());
  render();
}
