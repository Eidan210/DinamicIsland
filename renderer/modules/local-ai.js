import { $, setText } from './utils.js';

let status = { phase: 'loading' };
let initialized = false;
const listeners = new Set();

function update(next) {
  status = next || { phase: 'unavailable' };
  for (const listener of listeners) listener(status);
}

export function localAiReady() { return status.phase === 'ready'; }
/** «Qwen3.5 4B», o el que esté respondiendo. */
export function localAiName() { return status.name || 'Qwen'; }
const gb = bytes => `${((bytes || 0) / 1e9).toFixed(1).replace('.', ',')} GB`;

const TYPING_EVERY_MS = 1500;
let typingAt = -Infinity;
let typingTimer = null;
/** Escribes una pregunta para la IA local: Michi abre el motor mientras tanto (como mucho un aviso cada 1,5 s). */
export function announceTyping(text, quick = false) {
  clearTimeout(typingTimer);
  if (!text.trim() || !localAiReady()) return;
  const wait = typingAt + TYPING_EVERY_MS - performance.now();
  const tell = () => { typingAt = performance.now(); window.notch.chat?.typing?.(text, quick); };
  if (wait <= 0) tell();
  else typingTimer = setTimeout(tell, wait);
}

/** Vas a preguntarle: Michi abre el motor ya, sin esperar a la primera letra. Si no preguntas, lo cierra solo. */
export function announceOpening(quick = false) {
  if (!localAiReady() || performance.now() - typingAt < TYPING_EVERY_MS) return;
  typingAt = performance.now();
  window.notch.chat?.typing?.('', quick);
}

/** Ya la mandaste: un aviso pendiente no debe volver a abrir el motor. */
export function stopTyping() { clearTimeout(typingTimer); }

export function bindLocalSetup(id, visible, onChange) {
  const panel = $(id);
  const api = window.notch.localAi;
  if (!panel || !api) return () => {};
  const text = panel.querySelector('[data-local-text]');
  const progress = panel.querySelector('[data-local-progress]');
  const action = panel.querySelector('[data-local-action]');

  const render = () => {
    const { phase, received = 0, total, verifying, reuse } = status;
    const name = localAiName().replace(/ \d+B$/, '');
    panel.hidden = !visible() || phase === 'ready';
    const downloading = phase === 'downloading';
    progress.hidden = !downloading;
    progress.max = total || 1;
    progress.value = received;
    action.hidden = ['loading', 'unavailable'].includes(phase);
    action.disabled = false;
    setText(action, downloading ? 'Pausar' : phase === 'error' || received ? 'Reanudar' : reuse ? `Usar ${name}` : `Descargar ${name}`);
    const percentage = Math.min(100, Math.floor(received / (total || 1) * 100));
    const helper = {
      loading: 'Comprobando el modelo…',
      missing: reuse ? `${name} · Ya está en tu PC, de la prueba de modelos` : `${name} · ${gb(total)} · Una sola descarga`,
      unavailable: 'El motor local se incluye en el instalador para Windows x64.',
      error: status.error || 'No se pudo completar la descarga.',
      downloading: verifying ? `Verificando ${name}…` : `Descargando ${name} · ${percentage} %`,
    };
    setText(text, helper[phase] || '');
  };
  action.addEventListener('click', () => {
    if (status.phase === 'downloading') {
      api.cancelDownload();
      action.disabled = true;
      return;
    }
    action.disabled = true;
    void api.download().catch(() => update({ phase: 'error', error: 'No se pudo iniciar la descarga.' }));
  });
  listeners.add(() => { render(); onChange?.(); });
  if (!initialized) {
    initialized = true;
    const before = status;
    api.onStatus(update);
    void api.getState().then(next => { if (status === before) update(next); }).catch(() => update(null));
  }
  render();
  return render;
}
