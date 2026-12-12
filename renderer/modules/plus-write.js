// =============================================================================
//  renderer/modules/plus-write.js — «Escribe por ti» y «Rellenar este
//  formulario» (Premium)
// -----------------------------------------------------------------------------
//  La hoja escribe un texto nuevo o mejora uno tuyo con Qwen3 en tu PC; el
//  borrador se edita aquí y «Copiar» lo deja en el portapapeles.
//  «Rellenar este formulario» deja la petición escrita en el chat, con «Usar
//  mi PC» marcado: la lees, la mandas tú y cada clic te pide permiso.
// =============================================================================

import { $, setText } from './utils.js';
import { showTab } from './tabs.js';
import { prefillChat } from './chat.js';

function radioGroup(group, onChange) {
  const buttons = [...group.querySelectorAll('[role="radio"]')];
  const pick = button => {
    for (const other of buttons) other.setAttribute('aria-checked', String(other === button));
    onChange?.(button.dataset.value);
  };
  for (const button of buttons) button.addEventListener('click', () => pick(button));
  return { value: () => buttons.find(b => b.getAttribute('aria-checked') === 'true')?.dataset.value, pick: value => { const b = buttons.find(x => x.dataset.value === value); if (b) pick(b); } };
}

export function initPlusWrite(bindPanelDialog, trigger) {
  const dialog = $('write-panel');
  const plus = window.notch?.plus;
  if (!dialog || !plus?.write || !trigger) return null;
  const form = $('write-form');
  const askInput = $('write-ask');
  const go = $('write-go');
  const result = $('write-result');
  const output = $('write-output');
  const status = $('write-status');
  const missing = $('write-missing');
  const fromClip = $('write-from-clip');
  const tones = radioGroup($('write-tones'));
  const actions = radioGroup($('write-actions'));
  const IDLE = 'Qwen3 escribe en tu PC. Tú decides dónde pegarlo: Michi no envía nada.';
  let mode = 'write';
  let variant = 0;
  let busy = false;

  const modal = bindPanelDialog(dialog, trigger, () => {
    if (busy) void plus.writeCancel();
    busy = false;
    variant = 0;
    askInput.value = '';
    output.value = '';
    result.hidden = true;
    setText(status, IDLE);
  });

  function setMode(next) {
    mode = next;
    dialog.dataset.mode = mode;
    for (const button of dialog.querySelectorAll('.write-mode')) button.setAttribute('aria-selected', String(button.dataset.mode === mode));
    $('write-tones').hidden = mode !== 'write';
    $('write-actions').hidden = mode !== 'rewrite';
    fromClip.hidden = mode !== 'rewrite';
    setText($('write-ask-label'), mode === 'write' ? '¿Qué quieres escribir?' : 'Tu texto');
    askInput.placeholder = mode === 'write'
      ? 'Un correo al profe de cálculo pidiendo una semana más para el taller'
      : 'Pega aquí lo que escribiste, o usa lo que copiaste';
    setText(go, mode === 'write' ? 'Escribir' : 'Mejorar');
  }
  for (const button of dialog.querySelectorAll('.write-mode')) button.addEventListener('click', () => setMode(button.dataset.mode));

  function show(answer) {
    if (answer?.cancelled) return;
    if (!answer?.ok) { setText(status, answer?.error || 'No pude escribir ahora.'); return; }
    result.hidden = false;
    output.value = answer.text;
    missing.hidden = !answer.missing?.length;
    setText(missing, answer.missing?.length ? `Completa antes de enviarlo: ${answer.missing.join(', ')}` : '');
    setText(status, 'Revísalo, cámbialo y cópialo. Michi no lo pega ni lo envía.');
    requestAnimationFrame(() => result.scrollIntoView({ block: 'nearest' }));
  }

  async function run() {
    const text = askInput.value.trim();
    if (!text || busy) return;
    busy = true;
    go.disabled = true;
    $('write-again').disabled = true;
    setText(status, mode === 'write' ? 'Michi está escribiendo…' : 'Michi está mejorando tu texto…');
    try {
      show(mode === 'write'
        ? await plus.write(text, tones.value(), variant)
        : await plus.writeRewrite(text, actions.value()));
    } catch { setText(status, 'No pude escribir ahora.'); }
    busy = false;
    go.disabled = false;
    $('write-again').disabled = false;
  }

  form.addEventListener('submit', event => { event.preventDefault(); variant = 0; void run(); });
  $('write-again').addEventListener('click', () => { variant += 1; void run(); });
  fromClip.addEventListener('click', async () => {
    const clip = await plus.writeClipboard().catch(() => null);
    if (clip?.text) { askInput.value = clip.text; askInput.focus({ preventScroll: true }); }
    else setText(status, 'No hay texto copiado.');
  });
  $('write-copy').addEventListener('click', async () => {
    const copied = await plus.writeCopy(output.value).catch(() => null);
    setText(status, copied?.ok ? 'Copiado. Pégalo donde quieras con Ctrl+V.' : 'No había nada que copiar.');
  });

  return {
    open(next = 'write') {
      if (!modal.open()) return false;
      setMode(next);
      askInput.focus({ preventScroll: true });
      return true;
    },
    /** «Rellenar este formulario»: la petición queda en el chat para que la mandes tú. */
    async fillForm() {
      const answer = await plus.formPrompt().catch(() => null);
      if (!answer?.ok) {
        if (modal.open()) { setMode('write'); setText(status, answer?.error || 'No pude preparar el formulario.'); }
        return;
      }
      showTab('ai');
      $('ai-mode-chat')?.click();
      prefillChat(answer.prompt, { computer: true, notice: 'Revisa la petición y pulsa Enviar. Cada clic te pedirá permiso y nada se manda solo.' });
    },
  };
}
