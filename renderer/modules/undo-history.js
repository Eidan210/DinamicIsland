// =============================================================================
//  renderer/modules/undo-history.js — Historial Deshacer/Rehacer para Ask Notch
// -----------------------------------------------------------------------------
//  Soporta Ctrl+Z y Ctrl+Shift+Z (además de Ctrl+Y y menú contextual) incluso
//  cuando se aplican chips rápidos, atajos o traducciones programáticas.
// =============================================================================

export function createUndoHistory(textareaEl, { maxEntries = 120, coalesceMs = 450, onChange } = {}) {
  const stack = [
    {
      value: textareaEl?.value ?? '',
      start: textareaEl?.selectionStart ?? 0,
      end: textareaEl?.selectionEnd ?? 0,
      at: Date.now(),
      kind: 'init',
    },
  ];
  let index = 0;
  let applying = false;

  function current() {
    return stack[index];
  }

  function snapshotFromElement(kind = 'input') {
    const val = textareaEl?.value ?? '';
    return {
      value: val,
      start: Number.isInteger(textareaEl?.selectionStart) ? textareaEl.selectionStart : val.length,
      end: Number.isInteger(textareaEl?.selectionEnd) ? textareaEl.selectionEnd : val.length,
      at: Date.now(),
      kind,
    };
  }

  function push(entry) {
    if (!entry) return;
    const cur = current();
    if (cur && cur.value === entry.value) {
      cur.start = entry.start;
      cur.end = entry.end;
      return;
    }

    // Descartar historial futuro si editamos tras haber hecho Deshacer.
    if (index < stack.length - 1) {
      stack.splice(index + 1);
    }

    const canCoalesce =
      cur &&
      entry.kind === 'typing' &&
      cur.kind === 'typing' &&
      entry.at - cur.at <= coalesceMs &&
      Math.abs(entry.value.length - cur.value.length) === 1 &&
      !(/\s/.test(entry.value.slice(-1)) && entry.value.length > cur.value.length);

    if (canCoalesce) {
      stack[index] = entry;
    } else {
      stack.push(entry);
      if (stack.length > maxEntries) {
        stack.shift();
      } else {
        index++;
      }
    }
  }

  function applyEntry(entry) {
    if (!textareaEl || !entry) return false;
    applying = true;
    try {
      textareaEl.value = entry.value;
      if (typeof textareaEl.setSelectionRange === 'function') {
        const len = entry.value.length;
        const start = Math.max(0, Math.min(len, entry.start ?? len));
        const end = Math.max(0, Math.min(len, entry.end ?? len));
        textareaEl.setSelectionRange(start, end);
      }
      onChange?.(entry.value);
      return true;
    } finally {
      applying = false;
    }
  }

  function undo() {
    if (index <= 0) return false;
    index--;
    return applyEntry(stack[index]);
  }

  function redo() {
    if (index >= stack.length - 1) return false;
    index++;
    return applyEntry(stack[index]);
  }

  function setValueProgrammatic(newValue, { caretEnd = true, selectAll = false, reset = false } = {}) {
    if (!textareaEl) return;
    const text = String(newValue ?? '');
    if (reset) {
      stack.length = 0;
      const entry = { value: text, start: 0, end: selectAll ? text.length : text.length, at: Date.now(), kind: 'program' };
      stack.push(entry);
      index = 0;
      applyEntry(entry);
      return;
    }
    push(snapshotFromElement('program'));
    textareaEl.value = text;
    const pos = caretEnd ? text.length : 0;
    const entry = {
      value: text,
      start: selectAll ? 0 : pos,
      end: text.length,
      at: Date.now(),
      kind: 'program',
    };
    push(entry);
    applyEntry(entry);
  }

  function handleInput(event) {
    if (applying || !textareaEl) return;
    const inputType = event?.inputType || '';
    const isSingleStepTyping =
      inputType === 'insertText' ||
      inputType === 'deleteContentBackward' ||
      inputType === 'deleteContentForward';
    push(snapshotFromElement(isSingleStepTyping ? 'typing' : 'edit'));
  }

  function handleKeyDown(event) {
    if (!event) return false;
    const mod = (event.ctrlKey || event.metaKey) && !event.altKey;
    if (!mod) return false;
    const key = String(event.key || '').toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) return redo();
      return undo();
    }
    if (key === 'y' && !event.shiftKey) {
      event.preventDefault();
      return redo();
    }
    return false;
  }

  if (textareaEl && typeof textareaEl.addEventListener === 'function') {
    textareaEl.addEventListener('input', handleInput);
    textareaEl.addEventListener('keydown', handleKeyDown);
  }

  return {
    undo,
    redo,
    setValueProgrammatic,
    canUndo: () => index > 0,
    canRedo: () => index < stack.length - 1,
    applyAction: (action) => (action === 'redo' ? redo() : action === 'undo' ? undo() : false),
    recordCurrent: () => push(snapshotFromElement('edit')),
  };
}
