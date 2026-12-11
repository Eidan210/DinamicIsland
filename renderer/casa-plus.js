// =============================================================================
//  renderer/casa-plus.js — Casa › Funciones Premium
// -----------------------------------------------------------------------------
//  Pinta el estado de los modelos de IA en el equipo (Qwen3 y Qwen3-VL) que
//  devuelve main/plus/ipc.js y deja descargarlos o detener la descarga.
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

function load() {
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
  notch.onEditionChange?.(load);
  document.querySelector('[data-section="sec-plus"]')?.addEventListener('click', load);
  load();
}

init();
