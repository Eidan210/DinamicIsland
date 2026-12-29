import { state } from './state.js';
import { getCurrentTab, onTabChange } from './tabs.js';
import { claimPanelPopover, onPanelChange, releasePanelPopover } from './panel.js';
import { runOnBeat, stopOnBeat } from './beat.js';
import { cycleGamingScene } from './clawd.js';
import { updateShape, onShapeChange } from './island.js';
import { getMotionScale, setRollingText } from './utils.js';

const el = id => document.getElementById(id);
const text = (id, value) => { const node = el(id); if (node && node.textContent !== value) node.textContent = value; };
const decimal = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });
const valid = value => typeof value === 'number' && Number.isFinite(value);
const display = (value, digits = false) => valid(value) ? digits ? decimal.format(value) : String(Math.round(value)) : '—';
const history = [];
let lastSampleAt = 0;
let shown = false;
let initialized = false;
let pendingAction = false;
let localError = '';
let fullscreenHidden = false;
let appPaused = false;

function syncPrompt() {
  const node = el('gaming-invitation');
  if (!node) return;
  const offer = state.gaming.prompt;
  const visible = Boolean(offer && Date.now() < offer.expiresAt && state.shape === 'game-prompt');
  if (node.dataset.visible !== String(visible)) {
    node.dataset.visible = String(visible);
    node.inert = !visible;
    node.setAttribute('aria-hidden', String(!visible));
  }
  if (!visible) return;
  text('gaming-invitation-name', offer?.name || 'Juego detectado');
  el('gaming-invitation-accept').setAttribute('aria-label', `Activar modo Bestia para ${offer.name || 'este juego'}`);
  for (const id of ['gaming-invitation-accept', 'gaming-invitation-decline']) el(id).disabled = pendingAction;
}

function metric(id, value) {
  const node = el(id)?.querySelector('.gaming-reading');
  if (!node || node.dataset.rollText === value) return;
  if (shown && getMotionScale()) setRollingText(node, value);
  else {
    node.textContent = value;
    node.dataset.rollText = value;
  }
}
function setMeter(id, value) {
  const style = el(id)?.style;
  const level = `${Math.round(Math.min(100, Math.max(0, value || 0)))}%`;
  if (style && style.getPropertyValue('--level') !== level) style.setProperty('--level', level);
}
function drawHistory(gpu, at) {
  if (at === lastSampleAt) return;
  lastSampleAt = at;
  const point = el('gaming-gpu-point');
  const hasReading = valid(gpu?.utilization);
  point.toggleAttribute('hidden', !hasReading);
  if (!hasReading) {
    history.length = 0;
    el('gaming-gpu-line').setAttribute('d', '');
    el('gaming-gpu-area').setAttribute('d', '');
    return;
  }
  history.push(Math.min(100, Math.max(0, gpu.utilization)));
  if (history.length > 30) history.shift();
  const step = 108 / Math.max(8, history.length - 1);
  const points = history.map((v, i) => [114 - (history.length - i - 1) * step, 28 - v * .23]);
  const path = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  el('gaming-gpu-line').setAttribute('d', path);
  el('gaming-gpu-area').setAttribute('d', points.length > 1 ? `${path} L114,32 L${points[0][0].toFixed(1)},32 Z` : '');
  point.setAttribute('cy', points.at(-1)[1].toFixed(1));
}
function renderClock() {
  const gaming = state.gaming;
  const age = gaming.telemetry?.at ? Math.max(0, Date.now() - gaming.telemetry.at) : Infinity;
  const stale = age > 12000;
  const panel = el('gaming');
  if (panel.dataset.stale !== String(stale)) panel.dataset.stale = String(stale);
  text('gaming-live-text', stale ? 'Telemetría' : 'En vivo');
  text('gaming-freshness', !Number.isFinite(age) ? 'Sin datos' : stale ? 'Última lectura' : 'Actualizada');
  if (gaming.phase === 'active' && gaming.startedAt) {
    const seconds = Math.max(0, Math.floor((Date.now() - gaming.startedAt) / 1000));
    const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    text('gaming-session', `Sesión ${time} · al terminar, restaura tus ajustes`);
  }
}
function render() {
  const gaming = state.gaming;
  const phase = gaming.phase || 'idle';
  const source = gaming.source || {};
  const busy = ['starting', 'active', 'restoring'].includes(phase);
  const unavailable = !source.available;
  const recovery = source.recoveryNeeded && !busy;
  el('gaming').dataset.connected = String(!unavailable);
  text('gaming-status', unavailable ? 'Sin script' : { idle: 'Listo', starting: 'Preparando', active: 'Activo', restoring: 'Restaurando', error: 'Revisar' }[phase] || 'Listo');
  text('gaming-launch-label', unavailable ? 'Elegir script' : recovery ? 'Recuperar ajustes' : phase === 'active' ? 'Terminar sesión' : phase === 'starting' ? 'Cancelar inicio' : phase === 'restoring' ? 'Restaurando…' : 'Activar Bestia');
  el('gaming-launch').disabled = phase === 'restoring' || pendingAction;
  el('gaming-launch').setAttribute('aria-busy', String(['starting', 'restoring'].includes(phase)));
  el('gaming-choose-script').disabled = busy || pendingAction;
  el('gaming-restore').hidden = !recovery;
  el('gaming-config').disabled = unavailable;
  text('gaming-source-path', source.path || 'Selecciona tu MODO_BESTIA_PRO.bat');
  el('gaming-source-path').title = source.path || '';
  if (phase !== 'active') text('gaming-session', phase === 'restoring' ? 'Un momento: guardando la restauración' : phase === 'starting' ? 'Windows puede pedir permisos de administrador' : 'Ajustes reversibles · permisos de Windows al activar');
  const sample = gaming.telemetry;
  const g = sample?.gpu;
  text('gaming-gpu-name', g?.name?.replace(/^NVIDIA GeForce /, '').replace(/ Laptop GPU$/, ' Laptop') || (sample ? 'GPU NVIDIA sin telemetría' : unavailable ? 'Conecta MODO BESTIA PRO' : 'Conectando con tu equipo…'));
  metric('gaming-gpu', display(g?.utilization));
  metric('gaming-cpu', display(sample?.cpu));
  metric('gaming-power', display(g?.power, true));
  metric('gaming-vram', display(valid(g?.vramUsedMB) ? g.vramUsedMB / 1024 : null, true));
  text('gaming-gpu-temp', `${display(g?.temperature)} °C`);
  text('gaming-cores', sample?.cores ? `${sample.cores} hilos` : '');
  const ram = sample?.ramTotalGB > 0 ? 100 * sample.ramUsedGB / sample.ramTotalGB : null;
  const disk = sample?.disk?.totalGB > 0 ? 100 * sample.disk.usedGB / sample.disk.totalGB : null;
  metric('gaming-ram-use', display(ram));
  text('gaming-ram', `${display(sample?.ramUsedGB, true)} de ${display(sample?.ramTotalGB)} GB`);
  metric('gaming-disk', display(disk));
  text('gaming-disk-used', `${display(sample?.disk?.usedGB)} GB`);
  el('gaming-disk-row').hidden = !valid(disk);
  setMeter('gaming-ram-bar', ram);
  setMeter('gaming-disk-bar', disk);
  // sin una gráfica que se pueda medir, sus filas no se quedan ahí con rayas
  for (const row of document.querySelectorAll('.gaming-metric[data-needs-gpu]')) row.hidden = !g;
  text('gaming-vram-total', `${display(valid(g?.vramTotalMB) ? g.vramTotalMB / 1024 : null, true)} GB`);
  text('gaming-power-limit', valid(g?.powerLimit) ? `de ${display(g.powerLimit)} W` : '');
  setMeter('gaming-gpu-bar', g?.utilization);
  setMeter('gaming-cpu-bar', sample?.cpu);
  setMeter('gaming-vram-bar', g?.vramTotalMB ? 100 * g.vramUsedMB / g.vramTotalMB : 0);
  drawHistory(g, sample?.at);
  const game = sample?.games?.[0];
  text('gaming-game', game?.name || 'Sin juego activo');
  text('gaming-game-status', game ? 'Jugando' : phase === 'active' ? 'Modo Bestia activo' : 'En espera');
  let advice = source.configuredGames ? `${source.configuredGames} juegos en detección automática` : 'Configura los juegos en Mis juegos.';
  let warning = false;
  if (sample?.acOnline === false) { advice = 'Conecta el cargador para aprovechar el perfil.'; warning = true; }
  else if (valid(g?.temperature) && (g.temperature >= 85 || (g.reasons & 0x60))) { advice = 'Temperatura alta: comprueba ventilación y límites.'; warning = true; }
  else if (g?.vramTotalMB && g.vramUsedMB / g.vramTotalMB >= .92) { advice = 'VRAM casi llena: reduce texturas o resolución.'; warning = true; }
  else if (game && sample.cpu >= 90) advice = 'CPU exigida: limita procesos de fondo o los FPS.';
  else if (game && g?.utilization >= 95) advice = 'GPU al máximo: baja efectos para ganar margen.';
  else if (game) advice = 'Vigila el uso y la temperatura durante tu partida.';
  text('gaming-advice', advice);
  el('gaming-insight').dataset.warning = String(warning);
  const scriptWarning = phase === 'active' ? gaming.warnings?.find(warning => warning.kind === 'FALLO') || gaming.warnings?.at(-1) : null;
  const message = localError || (unavailable ? source.error || 'Elige tu script (.bat) y aquí lo activas con un toque.' : ['error', 'starting', 'restoring'].includes(phase) ? gaming.message : scriptWarning?.text || '');
  text('gaming-message', message || '');
  el('gaming-message').hidden = !message || !el('gaming-details').hidden;
  text('gaming-details-message', localError);
  el('gaming-details-message').hidden = !localError;
  // Un script que aún no se ha elegido es un primer paso, no un error: se ve en tono neutro.
  el('gaming-message').dataset.error = String(Boolean(localError || scriptWarning) || phase === 'error' || (unavailable && source.missing !== true));
  el('gaming-launch').title = busy ? 'Al terminar se restauran los ajustes guardados por el script' : 'Inicia la opción 1 con el perfil 3 · requiere permisos de administrador';
  renderClock();
}

export function setGamingState(value) {
  if (!value || typeof value !== 'object') return;
  const previous = state.gaming;
  state.gaming = value;
  const phase = value.phase || 'idle';
  if (el('gaming').dataset.phase !== phase) {
    el('gaming').dataset.phase = phase;
    document.documentElement.dataset.gamingPhase = phase;
    el('island').dataset.gamingPhase = phase;
  }
  if (shown) render();
  if (previous.phase !== value.phase || previous.prompt?.id !== value.prompt?.id || previous.follow?.phase !== value.follow?.phase) updateShape();
}
function syncVisibility() {
  const visible = state.isExpanded && getCurrentTab() === 'gaming' && !document.hidden && !fullscreenHidden && !appPaused;
  if (visible === shown) return;
  shown = visible;
  window.notch.gaming?.setVisible(visible);
  if (visible) {
    render();
    runOnBeat('gaming-hud', beat => { if (beat % 8 === 0) renderClock(); });
  } else {
    stopOnBeat('gaming-hud');
  }
}
async function perform(action) {
  if (pendingAction || !window.notch.gaming) return;
  pendingAction = true; localError = ''; render();
  try {
    const result = await window.notch.gaming[action]();
    if (result) setGamingState(result);
    if (['restore', 'chooseScript'].includes(action)) closeDetails({ restoreFocus: true });
  }
  catch (error) { localError = error?.message?.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '') || 'No se pudo completar la acción.'; }
  finally { pendingAction = false; render(); }
}
function closeDetails({ restoreFocus = false } = {}) {
  const details = el('gaming-details');
  if (details.hidden) return;
  releasePanelPopover(closeDetails);
  details.hidden = true;
  el('gaming-columns').inert = false;
  const button = el('gaming-info');
  button.setAttribute('aria-expanded', 'false');
  if (restoreFocus) button.focus({ preventScroll: true });
  render();
}

function openDetails() {
  claimPanelPopover(closeDetails);
  el('gaming-details').hidden = false;
  el('gaming-info').setAttribute('aria-expanded', 'true');
  el('gaming-columns').inert = true;
  el('gaming-details-close').focus({ preventScroll: true });
  render();
}
export function initGaming() {
  if (initialized || !el('gaming') || !window.notch.gaming) return;
  initialized = true;
  window.notch.gaming.onChange(setGamingState);
  onShapeChange(syncPrompt);
  for (const [id, action] of [['gaming-invitation-accept', 'acceptOffer'], ['gaming-invitation-decline', 'declineOffer']]) {
    el(id)?.addEventListener('click', async event => {
      event.stopPropagation();
      const offer = state.gaming.prompt;
      if (!offer || pendingAction) return;
      pendingAction = true; syncPrompt();
      try { const result = await window.notch.gaming[action](offer.id); if (result) setGamingState(result); }
      catch { localError = 'No se pudo iniciar Gaming. Puedes reintentarlo desde la pestaña Gaming.'; }
      finally { pendingAction = false; syncPrompt(); if (shown) render(); }
    });
  }
  el('gaming-invitation')?.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); el('gaming-invitation-decline').click(); }
  });
  el('gaming-invitation')?.addEventListener('click', event => event.stopPropagation());
  el('gaming-launch').addEventListener('click', () => {
    const { phase, source } = state.gaming;
    perform(!source?.available ? 'chooseScript' : ['starting', 'active'].includes(phase) ? 'stop' : source?.recoveryNeeded ? 'restore' : 'start');
  });
  el('gaming-info').addEventListener('click', openDetails);
  el('gaming-details-close').addEventListener('click', () => closeDetails({ restoreFocus: true }));
  el('gaming-details').addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeDetails({ restoreFocus: true });
  });
  el('gaming-choose-script').addEventListener('click', () => perform('chooseScript'));
  el('gaming-restore').addEventListener('click', () => perform('restore'));
  el('gaming-pet').addEventListener('click', cycleGamingScene);
  document.querySelectorAll('[data-gaming-tool]').forEach(button => button.addEventListener('click', async () => {
    try { await window.notch.gaming.openTool(button.dataset.gamingTool); }
    catch { localError = 'No se pudo abrir este acceso. Comprueba que esté disponible en tu PC.'; render(); }
  }));
  onTabChange((tab) => {
    if (tab !== 'gaming') closeDetails();
    syncVisibility();
  });
  onPanelChange((expanded) => {
    if (!expanded) closeDetails();
    syncVisibility();
  });
  document.addEventListener('visibilitychange', syncVisibility);
  window.notch.onFullscreenChange?.(value => { fullscreenHidden = value; syncVisibility(); });
  window.notch.onPausedChange?.(value => { appPaused = value; syncVisibility(); });
  window.addEventListener('beforeunload', () => { window.notch.gaming.setVisible(false); stopOnBeat('gaming-hud'); });
  render();
}
