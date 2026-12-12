// =============================================================================
//  renderer/modules/plus-write.js — «Escribe por ti» y «Rellenar este
//  formulario» (Premium)
// -----------------------------------------------------------------------------
//  La hoja escribe un texto nuevo o mejora uno tuyo con Qwen3 en tu PC; el
//  borrador sale en su propia vista, con versiones y «Original / Mejorado»;
//  se edita aquí y «Copiar» lo deja en el portapapeles.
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

const TONES = { normal: 'Normal', formal: 'Formal', amable: 'Amable', breve: 'Breve' };
const ACTIONS = { corregir: 'Corregido', formal: 'Más formal', breve: 'Más corto', amable: 'Más amable' };

/** «Formal», «Corregido»…: el título del borrador. */
export function resultTitle(mode, value) {
  return mode === 'write' ? `Borrador · ${TONES[value] || 'Normal'}` : ACTIONS[value] || 'Mejorado';
}

/** «2 de 3» y si se puede ir atrás o adelante. */
export function pageOf(index, total) {
  const count = Math.max(1, total);
  const at = Math.max(0, Math.min(count - 1, index));
  return { text: `${at + 1} de ${count}`, prev: at > 0, next: at < count - 1 };
}

export function initPlusWrite(bindPanelDialog, trigger) {
  const dialog = $('write-panel');
  const plus = window.notch?.plus;
  if (!dialog || !plus?.write || !trigger) return null;
  const form = $('write-form');
  const modes = dialog.querySelector('.write-modes');
  const askInput = $('write-ask');
  const go = $('write-go');
  const result = $('write-result');
  const output = $('write-output');
  const card = $('write-card');
  const glow = $('write-glow');
  const status = $('write-status');
  const missing = $('write-missing');
  const fromClip = $('write-from-clip');
  const pager = $('write-pager');
  const compare = $('write-compare');
  const tones = radioGroup($('write-tones'));
  const actions = radioGroup($('write-actions'));
  const IDLE = 'Qwen3 escribe en tu PC. Tú decides dónde pegarlo: Michi no envía nada.';
  let mode = 'write';
  let variant = 0;
  let busy = false;
  // Las versiones de este pedido: puedes ir y volver entre ellas, y lo que edites se queda.
  let versions = [];
  let current = 0;
  let original = '';
  let showing = 'result';
  let sweep = null;

  function setView(view) {
    const result$ = view === 'result';
    dialog.dataset.view = view;
    form.hidden = result$;
    if (modes) modes.hidden = result$;
    result.hidden = !result$;
  }

  function setBusy(next) {
    busy = next;
    go.disabled = next;
    $('write-again').disabled = next;
    card.dataset.busy = String(next);
    output.placeholder = next ? (mode === 'write' ? 'Michi está escribiendo…' : 'Michi está mejorando tu texto…') : '';
    sweep?.cancel();
    sweep = null;
    // Un brillo de colores recorre el borde mientras escribe (quieto con movimiento reducido).
    if (next && glow?.animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      sweep = glow.animate([{ backgroundPosition: '0% 50%' }, { backgroundPosition: '100% 50%' }], { duration: 1600, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' });
    }
  }

  function paintVersion() {
    const entry = versions[current];
    if (!entry) return;
    const page = pageOf(current, versions.length);
    pager.hidden = versions.length < 2;
    setText($('write-page'), page.text);
    $('write-prev').disabled = !page.prev;
    $('write-next').disabled = !page.next;
    setText($('write-result-title'), entry.title);
    compare.hidden = mode !== 'rewrite';
    for (const button of compare.querySelectorAll('[data-show]')) button.setAttribute('aria-selected', String(button.dataset.show === showing));
    const original$ = mode === 'rewrite' && showing === 'original';
    output.value = original$ ? original : entry.text;
    output.readOnly = original$;
    output.setAttribute('aria-label', original$ ? 'Tu texto original' : 'Borrador');
    missing.hidden = original$ || !entry.missing?.length;
    setText(missing, entry.missing?.length ? `Falta: ${entry.missing.join(', ')}` : '');
    missing.title = entry.missing?.length ? `Completa antes de enviarlo: ${entry.missing.join(', ')}` : '';
  }

  function reset() {
    versions = [];
    current = 0;
    original = '';
    showing = 'result';
    output.value = '';
    output.readOnly = false;
    setView('ask');
  }

  const modal = bindPanelDialog(dialog, trigger, () => {
    if (busy) void plus.writeCancel();
    setBusy(false);
    variant = 0;
    askInput.value = '';
    reset();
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

  function show(answer, choice) {
    if (answer?.cancelled) return;
    if (!answer?.ok) {
      setText(status, answer?.error || 'No pude escribir ahora.');
      if (!versions.length) setView('ask');
      else paintVersion();
      return;
    }
    versions.push({ text: answer.text, missing: answer.missing || [], title: resultTitle(mode, choice) });
    current = versions.length - 1;
    showing = 'result';
    paintVersion();
    setText(status, 'Revísalo, cámbialo y cópialo. Michi no lo pega ni lo envía.');
  }

  async function run() {
    const text = askInput.value.trim();
    if (!text || busy) return;
    const choice = mode === 'write' ? tones.value() : actions.value();
    if (!versions.length) original = text;
    setView('result');
    if (!versions.length) {
      setText($('write-result-title'), resultTitle(mode, choice));
      output.value = '';
      output.readOnly = true;
      compare.hidden = true;
      pager.hidden = true;
      missing.hidden = true;
    }
    setBusy(true);
    setText(status, mode === 'write' ? 'Michi está escribiendo…' : 'Michi está mejorando tu texto…');
    try {
      show(mode === 'write'
        ? await plus.write(text, choice, variant)
        : await plus.writeRewrite(text, choice), choice);
    } catch { setText(status, 'No pude escribir ahora.'); if (!versions.length) setView('ask'); }
    output.readOnly = mode === 'rewrite' && showing === 'original';
    setBusy(false);
  }

  form.addEventListener('submit', event => { event.preventDefault(); variant = 0; versions = []; void run(); });
  $('write-again').addEventListener('click', () => { variant += 1; void run(); });
  $('write-back').addEventListener('click', () => { if (!busy) { reset(); askInput.focus({ preventScroll: true }); } });
  $('write-prev').addEventListener('click', () => { if (current > 0) { current -= 1; paintVersion(); } });
  $('write-next').addEventListener('click', () => { if (current < versions.length - 1) { current += 1; paintVersion(); } });
  for (const button of compare.querySelectorAll('[data-show]')) {
    button.addEventListener('click', () => { showing = button.dataset.show; paintVersion(); });
  }
  // Lo que cambies en el borrador se queda en esa versión.
  output.addEventListener('input', () => { if (!output.readOnly && versions[current]) versions[current].text = output.value; });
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
      reset();
      setMode(next);
      askInput.focus({ preventScroll: true });
      return true;
    },
    /** «Rellenar este formulario»: la petición queda en el chat para que la mandes tú. */
    async fillForm() {
      const answer = await plus.formPrompt().catch(() => null);
      if (!answer?.ok) {
        if (modal.open()) { reset(); setMode('write'); setText(status, answer?.error || 'No pude preparar el formulario.'); }
        return;
      }
      showTab('ai');
      $('ai-mode-chat')?.click();
      prefillChat(answer.prompt, { computer: true, notice: 'Revisa la petición y pulsa Enviar. Cada clic te pedirá permiso y nada se manda solo.' });
    },
  };
}
