// =============================================================================
//  renderer/casa-plus.js — Casa › Funciones Premium
// -----------------------------------------------------------------------------
//  Pinta el estado de los modelos de IA en el equipo (Qwen3 y Qwen3-VL) que
//  devuelve main/plus/ipc.js y deja descargarlos o detener la descarga.
//  También enciende y apaga los subtítulos en vivo y las notas de reunión.
// =============================================================================

const $ = id => document.getElementById(id);
const notch = window.notch;

const gb = bytes => (bytes / 1e9).toFixed(1).replace('.', ',') + ' GB';

/** Texto y botón de una tarjeta según la fase de su descarga. */
export function describePack(status, { premium = true, vision = false } = {}) {
  const total = Number(status?.total) || 0;
  if (vision && !premium) return { detail: 'Es parte de Michi Premium. Activa tu licencia para descargarlo.', button: null };
  switch (status?.phase) {
    case 'ready':
      return { detail: vision ? 'Listo. «¿Qué es esto?» ya puede ver tu pantalla.' : 'Listo. Responde, resume y traduce en tu equipo.', button: null };
    case 'downloading': {
      if (status.verifying) return { detail: 'Comprobando que los archivos llegaron completos…', button: null };
      const percent = total ? Math.min(100, Math.floor((Number(status.received) || 0) / total * 100)) : 0;
      return { detail: `Descargando… ${percent} % de ${gb(total)}`, button: 'Detener' };
    }
    case 'unavailable':
      return { detail: 'Esta versión de Michi no trae el motor de IA local.', button: null };
    case 'error':
      return { detail: status.error || 'No se pudo completar la descarga.', button: 'Reintentar' };
    default:
      return {
        detail: vision ? `Para «¿Qué es esto?». Se descarga una vez (${gb(total)}) y funciona sin internet.`
          : `Para responder sin internet. Se descarga una vez (${gb(total)}).`,
        button: 'Descargar',
      };
  }
}

function renderCard(pack, status, premium) {
  const card = $(`plus-ai-${pack}`);
  if (!card || !status) return;
  card.dataset.state = status.phase || 'missing';
  const { detail, button } = describePack(status, { premium, vision: pack === 'vision' });
  $(`plus-ai-${pack}-detail`).textContent = detail;
  const action = $(`btn-plus-ai-${pack}`);
  action.hidden = !button;
  if (button) action.textContent = button;
  action.className = button === 'Detener' ? 'btn-secondary' : 'btn-primary';
}

let premium = false;
function render(snapshot) {
  if (!snapshot) return;
  if (typeof snapshot.premium === 'boolean') premium = snapshot.premium;
  renderCard('text', snapshot.text, premium);
  renderCard('vision', snapshot.vision, premium);
}

/** Texto y botón de las tarjetas de escucha. */
export function describeListen(status, mode, now = Date.now()) {
  const active = status?.mode === mode && status.phase !== 'idle';
  const minutes = active && status.startedAt ? Math.max(0, Math.floor((now - status.startedAt) / 60_000)) : 0;
  if (mode === 'subtitles') {
    if (!active) return { detail: 'Texto de lo que suena en videos y llamadas, abajo en la pantalla.', button: 'Activar', state: 'idle', disabled: busyElsewhere(status, mode) };
    return { detail: status.phase === 'starting' ? 'Abriendo el audio del equipo…' : 'Activos. Salen abajo cuando suena algo.', button: 'Quitar', state: 'running' };
  }
  if (!active) {
    const last = status?.note ? ` Última: «${status.note}».` : '';
    return { detail: `Escucha la llamada y tu micrófono, y al terminar guarda en Memoria el resumen, las tareas y la transcripción.${last}`, button: 'Empezar', state: 'idle', disabled: busyElsewhere(status, mode) };
  }
  if (status.phase === 'saving') return { detail: 'Resumiendo con Qwen3 y guardando en Memoria…', button: 'Guardando…', state: 'saving', disabled: true };
  const count = Number(status.segments) || 0;
  return { detail: `Tomando notas · ${minutes} min · ${count} ${count === 1 ? 'frase' : 'frases'}.`, button: 'Terminar y guardar', state: 'running' };
}

function busyElsewhere(status, mode) {
  return Boolean(status && status.phase !== 'idle' && status.mode && status.mode !== mode);
}

let listenStatus = null;
function renderListen(status) {
  if (status) listenStatus = status;
  if (!listenStatus) return;
  for (const mode of ['subtitles', 'meeting']) {
    const view = describeListen(listenStatus, mode);
    $(`plus-listen-${mode}`).dataset.state = view.state;
    $(`plus-listen-${mode}-detail`).textContent = view.detail;
    const button = $(`btn-plus-listen-${mode}`);
    button.textContent = view.button;
    button.disabled = Boolean(view.disabled) || listenStatus.premium === false;
    button.className = view.state === 'idle' ? 'btn-primary' : 'btn-secondary';
  }
}

function load() {
  void notch.plus.listenState?.().then(renderListen).catch(() => {});
  void notch.plus.aiState().then(render).catch(() => {});
}

function init() {
  if (!$('sec-plus') || !notch?.plus) return;
  for (const pack of ['text', 'vision']) {
    $(`btn-plus-ai-${pack}`).addEventListener('click', () => {
      if ($(`plus-ai-${pack}`).dataset.state === 'downloading') notch.plus.cancelAi(pack);
      else void notch.plus.downloadAi(pack).then(load).catch(load);
    });
  }
  notch.plus.onAi(render);
  for (const mode of ['subtitles', 'meeting']) {
    $(`btn-plus-listen-${mode}`).addEventListener('click', () => { void notch.plus.toggleListen(mode).then(load).catch(load); });
  }
  notch.plus.onListen?.(renderListen);
  setInterval(() => { if (listenStatus?.mode === 'meeting' && listenStatus.phase === 'listening') renderListen(); }, 30_000);
  notch.onEditionChange?.(load);
  document.querySelector('[data-section="sec-plus"]')?.addEventListener('click', load);
  load();
}

init();
