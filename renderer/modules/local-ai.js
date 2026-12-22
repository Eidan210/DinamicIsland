import { $, setText } from './utils.js';

let status = { phase: 'loading' };
let initialized = false;
const listeners = new Set();

function update(next) {
  status = next || { phase: 'unavailable' };
  for (const listener of listeners) listener(status);
}

export function localAiReady() { return status.phase === 'ready'; }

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
    const { phase, received = 0, total, verifying } = status;
    panel.hidden = !visible() || phase === 'ready';
    const downloading = phase === 'downloading';
    progress.hidden = !downloading;
    progress.max = total || 1;
    progress.value = received;
    action.hidden = ['loading', 'unavailable'].includes(phase);
    action.disabled = false;
    setText(action, downloading ? 'Pausar' : phase === 'error' || received ? 'Reanudar' : 'Descargar Qwen3');
    const percentage = Math.min(100, Math.floor(received / (total || 1) * 100));
    const helper = {
      loading: 'Comprobando el modelo…',
      missing: 'Qwen3 · 2,5 GB · Una sola descarga',
      unavailable: 'El motor local se incluye en el instalador para Windows x64.',
      error: status.error || 'No se pudo completar la descarga.',
      downloading: verifying ? 'Verificando Qwen3…' : `Descargando Qwen3 · ${percentage} %`,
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
