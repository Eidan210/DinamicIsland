// =============================================================================
//  renderer/modules/note.js — La nota rápida y tareas (página Nota, Ctrl+Alt+6)
// -----------------------------------------------------------------------------
//  Un control segmentado arriba permite alternar entre:
//    • Nota: cuadro de texto que se guarda solo en nota.md
//    • Tareas: lista rápida de tareas pendientes/urgentes (tasks.js)
//  Al abrir la página con su atajo, el cursor se coloca automáticamente.
//  El widget de Home (renderer/widgets/note.js) enseña el principio de la nota.
// =============================================================================

import { $, animate, bindSegmentKeys, cssEasing, getMotionScale, plural, setText, syncSegmentTabs } from './utils.js';
import { state } from './state.js';
import { onPanelChange } from './panel.js';
import { getCurrentTab, onTabChange, showTab } from './tabs.js';
import { initTasksModule, loadInitialTasks } from './tasks.js';
import { renderNotePreview, noteFormatEdit } from './note-format.js';
import { playClipboardMotion } from './clipboard-motion.js';
import { initMemory, openMemory, saveMemory } from './memory.js';

const SAVE_DELAY = 500; // ms sin escribir antes de guardar
const STATUS_TEXT = {
  idle: 'Lista para escribir',
  typing: 'Sin guardar…',
  saving: 'Guardando…',
  saved: 'Guardado en tu equipo',
  error: 'No se pudo guardar',
};

const SEGMENTS = ['note', 'tasks', 'memory'];
let currentSegment = 'note';

const notePage = $('note-page');
const noteSegmentIndicator = $('note-segment-indicator');
const segmentButtons = [...document.querySelectorAll('#note-segments .segment')];

const noteEl = $('note');
const textarea = $('note-text');
const statusEl = $('note-status');
const countEl = $('note-count');

let saveTimer = null;
const changeListeners = [];
let dirty = false; // ¿hay cambios sin guardar?
let editable = false; // hasta cargar la nota no se puede escribir (no la pisamos)
let caretPlaced = false;
let previewMode = false;
let revision = 0;
let saveQueue = Promise.resolve();
let copyTimer = null;
let segmentEntrance = null;

function setStatus(status, text = STATUS_TEXT[status] || '') {
  if (noteEl) noteEl.dataset.state = status;
  if (statusEl) setText(statusEl, text);
  const retry = $('note-retry');
  if (retry) retry.hidden = status !== 'error';
  changeListeners.forEach((listener) => listener());
}

/** El texto de la nota. */
export function getNoteText() {
  return textarea ? textarea.value : '';
}

/** Cómo va la nota: 'idle', 'typing', 'saving', 'saved', 'error' o 'readonly'. */
export function getNoteStatus() {
  return noteEl?.dataset?.state || 'idle';
}

export function getNoteStatusText() {
  return statusEl?.textContent || STATUS_TEXT[getNoteStatus()] || '';
}

/** Lo mismo en dos palabras, para la casilla del Inicio (el texto largo no cabía entero). */
export function getNoteTileText() {
  const short = { typing: 'Escribiendo…', saving: 'Guardando…', saved: 'Guardada', error: 'No se guardó' }[getNoteStatus()];
  if (short) return short;
  const words = countWords(getNoteText());
  return words ? plural(words, 'palabra', 'palabras') : 'Escribe algo';
}

/** Avisa a `listener()` cuando la nota cambia de estado (al cargarla, al escribir, al guardar...). */
export function onNoteChange(listener) {
  changeListeners.push(listener);
}

/** Contamos como palabra lo que tenga alguna letra o número (no los guiones de una lista). */
function countWords(text) {
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

function updateCount() {
  if (!textarea || !countEl) return;
  const words = countWords(textarea.value);
  setText(countEl, plural(words, 'palabra', 'palabras'));
  if ($('note-reading-time')) setText($('note-reading-time'), !words ? '' : words < 200 ? 'Menos de 1 min de lectura' : `${Math.ceil(words / 200)} min de lectura`);
  if ($('note-copy')) $('note-copy').disabled = !textarea.value.length;
}

/** Pone la nota guardada en el cuadro (al arrancar). */
export function loadNote(result) {
  if (!textarea) return;
  revision++;
  if (!result || result.error) {
    // Si no se pudo leer, no dejamos escribir: así nunca se borra lo que tenías.
    editable = false;
    textarea.readOnly = true;
    document.querySelectorAll('[data-note-format]').forEach(button=>button.disabled=true);
    const reason =
      result?.error === 'too-big' ? 'nota.md pesa más de 1 MB: ábrela con otro editor' : 'No se pudo abrir nota.md';
    setStatus('readonly', reason);
    return;
  }
  textarea.value = String(result.text || '');
  editable = true;
  textarea.readOnly = false;
  document.querySelectorAll('[data-note-format]').forEach(button=>button.disabled=previewMode);
  updateCount();
  setStatus('idle');
  if (previewMode) renderNotePreview($('note-preview'), textarea.value);
}

function onInput() {
  if (!editable) return;
  dirty = true;
  revision++;
  updateCount();
  setStatus('typing');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNote, SAVE_DELAY);
}

/** Guarda ya, si hay cambios. */
async function saveNote() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!dirty || !editable || !textarea) return;
  dirty = false;
  const version = revision;
  const text = textarea.value;
  updateCount();
  setStatus('saving');

  let result = null;
  try {
    const job = saveQueue.then(() => window.notch.note.save(text));
    saveQueue = job.catch(() => {});
    result = await job;
  } catch {
    result = { ok: false };
  }
  if (dirty || version !== revision) return;
  if (result?.ok) {
    setStatus('saved');
  } else {
    dirty = true; // se reintentará en el próximo guardado
    setStatus('error', result?.error === 'too-long' ? 'Es demasiado larga para guardarla' : STATUS_TEXT.error);
  }
}

/** Pone el cursor en la nota (la primera vez, al final del texto). */
function focusNote() {
  if (!editable || !textarea) return;
  // Esperamos un fotograma: el panel tiene que ser visible para recibir el foco.
  requestAnimationFrame(() => {
    if (!state.isExpanded || getCurrentTab() !== 'note' || currentSegment !== 'note') return;
    if (document.activeElement?.closest?.('#tabbar')) return;
    if (previewMode) {$('note-preview').focus({preventScroll:true});return}
    textarea.focus({ preventScroll: true });
    if (!caretPlaced) {
      caretPlaced = true;
      const end = textarea.value.length;
      textarea.setSelectionRange(end, end);
      textarea.scrollTop = textarea.scrollHeight;
    }
  });
}

function formatNote(kind) {
  if (!editable || previewMode) return;
  const edit = noteFormatEdit(textarea.value, textarea.selectionStart, textarea.selectionEnd, kind);
  if (!edit || textarea.value.length - (edit.end-edit.start) + edit.replacement.length > textarea.maxLength) return;
  textarea.focus({preventScroll:true}); textarea.setSelectionRange(edit.start,edit.end);
  let inserted = false;
  try {inserted=document.execCommand('insertText',false,edit.replacement)} catch {}
  if (!inserted) {textarea.setRangeText(edit.replacement,edit.start,edit.end,'end');onInput()}
  textarea.setSelectionRange(edit.selectionStart,edit.selectionEnd);
}

function togglePreview() {
  previewMode = !previewMode;
  const preview=$('note-preview'), button=$('note-preview-toggle');
  if (previewMode) {renderNotePreview(preview,textarea.value);saveNote()}
  preview.hidden=!previewMode;textarea.hidden=previewMode;
  noteEl.dataset.preview=String(previewMode);
  button.setAttribute('aria-pressed',String(previewMode));button.textContent=previewMode?'Editar':'Vista previa';
  document.querySelectorAll('[data-note-format]').forEach(control=>control.disabled=previewMode||!editable);
  if(previewMode)preview.focus({preventScroll:true});else focusNote();
}

/** Cambia la sección activa de Notas. */
export function setNoteSegment(name, { focusInput = true, noteId } = {}) {
  if (!SEGMENTS.includes(name)) return;
  const previous = currentSegment;
  currentSegment = name;
  if (notePage) notePage.dataset.segment = name;

  syncSegmentTabs(segmentButtons, name);

  const visible = state.isExpanded && getCurrentTab() === 'note';
  moveNoteSegmentIndicator(visible);
  if (previous === 'memory' && name !== previous) void saveMemory();
  if (previous === 'note' && name !== previous) void saveNote();

  if (name === 'note') {
    if (focusInput) focusNote();
  } else if (name === 'tasks') {
    const tasksInput = $('tasks-input');
    if (visible && tasksInput && focusInput) {
      requestAnimationFrame(() => {
        if (state.isExpanded && getCurrentTab() === 'note' && currentSegment === 'tasks') {
          tasksInput.focus({ preventScroll: true });
        }
      });
    }
  } else if (visible) {
    void openMemory(noteId);
  }

  if (name !== previous && visible) {
    segmentEntrance?.cancel();
    const activePane = notePage?.querySelector(`.note-pane[data-note-pane="${name}"]`);
    if (activePane) {
      const direction = SEGMENTS.indexOf(name) > SEGMENTS.indexOf(previous) ? 1 : -1;
      segmentEntrance = animate(
        activePane,
        [
          { opacity: .55, translate: `${7 * direction}px 0` },
          { opacity: 1, translate: '0 0' },
        ],
        { duration: Math.round(260 * getMotionScale()), easing: cssEasing('--spring-smooth') }
      );
    }
  }
}

export function openMemoryWorkspace(id) {
  showTab('note');
  setNoteSegment('memory', { noteId: id });
}

/** Desplaza el indicador deslizante del segmento activo. */
export function moveNoteSegmentIndicator(withAnimation) {
  if (!noteSegmentIndicator) return;
  const active = segmentButtons.find((btn) => btn.dataset.segment === currentSegment);
  if (!active) return;
  noteSegmentIndicator.classList.toggle('no-animation', !withAnimation);
  noteSegmentIndicator.style.setProperty('--indicator-x', `${active.offsetLeft}px`);
  noteSegmentIndicator.style.setProperty('--indicator-width', `${active.offsetWidth}px`);
}

export function initNote() {
  if (textarea) {
    textarea.readOnly = true; // hasta que loadNote ponga lo guardado
    textarea.addEventListener('input', onInput);
  }
  document.querySelectorAll('[data-note-format]').forEach(button=>{
    button.addEventListener('mousedown',event=>event.preventDefault());
    button.addEventListener('click',()=>formatNote(button.dataset.noteFormat));
  });
  $('note-preview-toggle')?.addEventListener('click',togglePreview);
  $('note-retry')?.addEventListener('click', saveNote);
  $('note-copy')?.addEventListener('click',async (event) => {
    const button = event.currentTarget;
    let result = 'Copiado';
    try {
      await navigator.clipboard.writeText(textarea.value);
      playClipboardMotion(button);
    }
    catch { result = 'No se pudo copiar'; }
    setText(button, result);
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => setText(button, 'Copiar'), 1500);
  });
  document.addEventListener('keydown',event=>{
    if (!state.isExpanded||getCurrentTab()!=='note'||currentSegment!=='note'||(!event.ctrlKey&&!event.metaKey))return;
    if(event.key.toLowerCase()==='s'){event.preventDefault();saveNote()}
    else if(event.key.toLowerCase()==='b'&&document.activeElement===textarea){event.preventDefault();formatNote('bold')}
  });

  syncSegmentTabs(segmentButtons, currentSegment);
  bindSegmentKeys(segmentButtons, (button) => setNoteSegment(button.dataset.segment, { focusInput: false }));
  segmentButtons.forEach((btn) => {
    btn.addEventListener('click', () => setNoteSegment(btn.dataset.segment));
  });
  moveNoteSegmentIndicator(false);

  // Módulo de tareas (Fase 12)
  initTasksModule();
  loadInitialTasks();
  initMemory();

  onTabChange((tab, previousTab) => {
    if (previousTab === 'note') { void saveNote(); void saveMemory(); }
    if (tab === 'note' && state.isExpanded) {
      moveNoteSegmentIndicator(false);
      if (currentSegment === 'note') focusNote();
      else if (currentSegment === 'tasks') {
        const input = $('tasks-input');
        if (input) requestAnimationFrame(() => {
          if (state.isExpanded && getCurrentTab() === 'note' && currentSegment === 'tasks' && !document.activeElement?.closest?.('#tabbar')) input.focus({ preventScroll: true });
        });
      } else void openMemory();
    }
  });

  onPanelChange((expanded) => {
    if (!expanded) {
      saveNote();
      void saveMemory();
    } else if (getCurrentTab() === 'note') {
      moveNoteSegmentIndicator(false);
      if (currentSegment === 'note') focusNote();
      else if (currentSegment === 'tasks') {
        const input = $('tasks-input');
        if (input) requestAnimationFrame(() => {
          if (state.isExpanded && getCurrentTab() === 'note' && currentSegment === 'tasks' && !document.activeElement?.closest?.('#tabbar')) input.focus({ preventScroll: true });
        });
      } else void openMemory();
    }
  });

  document.addEventListener('contextmenu', () => saveNote());
  window.addEventListener('beforeunload', () => saveNote());
}
