import { $, setText } from './utils.js';
import { renderNotePreview } from './note-format.js';
import { renderMarkdown } from './chat-markdown.js';
import { bindLocalSetup, localAiReady } from './local-ai.js';

const LABELS = { local: 'Qwen3', claude: 'Claude', gemini: 'Gemini', chatgpt: 'ChatGPT' };
const ERRORS = {
  title: 'Elige un título válido sin signos reservados.', exists: 'Ya existe una nota con ese título.',
  conflict: 'El archivo cambió fuera de Notch. Puedes copiar tu borrador o cargar el archivo.',
  'too-long': 'La nota supera el límite de 100.000 caracteres.', encoding: 'El archivo debe estar en UTF-8.',
  read: 'No se pudo leer el archivo.', write: 'No se pudo guardar. El borrador sigue abierto.',
  busy: 'Hay otra consulta en curso. Espera a que termine o detenla.',
  'no-sources': 'No encontré notas para responder. Prueba con un título o una palabra de la nota.',
  download: 'Descarga Qwen3 para consultar la memoria en tu equipo.',
};

const pane = $('note-pane-memory');
const list = $('memory-notes');
const search = $('memory-search');
const createForm = $('memory-create');
const titleInput = $('memory-title-input');
const editor = $('memory-editor');
const textarea = $('memory-body');
const preview = $('memory-preview');
const previewToggle = $('memory-preview-toggle');
const ai = $('memory-ai');
const aiToggle = $('memory-toggle-ai');
const question = $('memory-question-text');
const provider = $('memory-provider');
const scope = $('memory-scope');
const answer = $('memory-answer');
const status = $('memory-status');

let active;
let library = [];
let previewMode = false;
let askMode = false;
let switching = false;
let conflicted = false;
let pendingSave;
let saveTimer;
let searchTimer;
let searchVersion = 0;
let openVersion = 0;
let libraryVersion = 0;
let runningRequest;
let renderLocalSetup = () => {};

const api = () => window.notch.memory;
const linkKey = value => value.normalize('NFC').toLowerCase();

function feedback(text = '', error = false) {
  setText(status, text);
  status.dataset.error = String(error);
}

function writeError(result) { feedback(ERRORS[result?.error] || ERRORS.write, true); }

function entriesFor(container, notes) {
  container.hidden = notes.length === 0;
  container.lastElementChild.replaceChildren(...notes.map(note => noteButton(note)));
}

function noteButton(note, label = note.title) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'memory-link';
  button.textContent = label;
  button.title = note.title;
  button.addEventListener('click', () => { void selectNote(note.id, { showEditor: true }); });
  return button;
}

function renderPreview() {
  renderNotePreview(preview, textarea.value, { wikiLink: (target, alias) => {
    const linked = library.find(note => linkKey(note.title) === linkKey(target));
    return linked ? noteButton(linked, alias) : null;
  } });
}

function renderAsk() {
  const isLocal = provider.value === 'local';
  const busy = Boolean(runningRequest);
  scope.options[0].disabled = !active;
  if (!active && scope.value === 'current') scope.value = 'all';
  scope.disabled = busy;
  provider.disabled = busy;
  question.readOnly = busy;
  $('memory-ask').hidden = busy;
  $('memory-stop').hidden = !busy;
  $('memory-ask').disabled = !question.value.trim() || !library.length || (isLocal && !localAiReady());
  setText($('memory-privacy'), isLocal ? 'La pregunta y los extractos se procesan en tu equipo.'
    : `Se enviarán a ${LABELS[provider.value]} tu pregunta y hasta cuatro extractos de las notas consultadas.`);
  renderLocalSetup();
}

function renderEditor() {
  setText($('memory-heading'), askMode ? 'Consulta tus notas' : active?.title || 'Memoria');
  setText(aiToggle.lastElementChild, askMode ? 'Ver notas' : 'Consultar IA');
  aiToggle.setAttribute('aria-pressed', String(askMode));
  editor.hidden = askMode || !active;
  $('memory-editor-empty').hidden = askMode || Boolean(active);
  ai.hidden = !askMode;
  textarea.readOnly = switching || !active || Boolean(active.error);
  textarea.hidden = previewMode;
  preview.hidden = !previewMode;
  previewToggle.setAttribute('aria-pressed', String(previewMode));
  setText(previewToggle, previewMode ? 'Editar' : 'Vista previa');
  $('memory-archive').disabled = switching || !active?.revision || conflicted;
  $('memory-copy-draft').hidden = !conflicted;
  $('memory-reload-note').hidden = !conflicted;
  const target = active ? linkKey(active.title) : '';
  entriesFor($('memory-backlinks'), library.filter(note => note.id !== active?.id && note.links.some(link => linkKey(link) === target)));
  for (const button of list.querySelectorAll('button')) button.setAttribute('aria-current', String(button.dataset.id === active?.id));
  if (previewMode && !askMode && active) renderPreview();
  if (askMode) renderAsk();
}

function showAsk(visible, focus = false) {
  askMode = visible;
  renderEditor();
  if (focus) (visible ? question : aiToggle).focus({ preventScroll: true });
}

async function renderList(refreshLibrary = false) {
  if (!api()) return;
  const version = ++searchVersion;
  const query = search.value.trim();
  const [result, complete] = await Promise.all([
    api().list(query).catch(() => null),
    query && refreshLibrary ? api().list('').catch(() => null) : null,
  ]);
  const snapshot = query ? complete : result;
  if (snapshot?.ok && version > libraryVersion) {
    library = snapshot.notes;
    libraryVersion = version;
  }
  if (version !== searchVersion) { renderEditor(); return; }
  const notes = result?.notes || [];
  list.replaceChildren(...notes.map(note => {
    const row = document.createElement('li');
    const button = noteButton(note);
    button.dataset.id = note.id;
    row.append(button);
    return row;
  }));
  const empty = $('memory-list-empty');
  empty.hidden = notes.length > 0;
  setText(empty, result?.ok ? (query ? 'No hay coincidencias' : 'Todavía no hay notas') : 'No se pudo leer la biblioteca');
  renderEditor();
}

function loadNote(note) {
  active = note;
  textarea.value = note?.text || '';
  conflicted = false;
  feedback(note?.error ? ERRORS[note.error] || ERRORS.read : '', Boolean(note?.error));
  renderEditor();
}

async function selectNote(id, { showEditor = false, discard = false } = {}) {
  if (!api() || switching) return;
  switching = true;
  renderEditor();
  try {
    if (!discard && !await saveMemory()) return;
    const note = await api().read(id).catch(() => null);
    loadNote(note);
    if (!note) feedback('El archivo ya no está en la biblioteca.', true);
    if (showEditor) showAsk(false);
  } finally {
    switching = false;
    renderEditor();
  }
}

export async function saveMemory() {
  clearTimeout(saveTimer);
  if (!api()) return true;
  if (pendingSave) return (await pendingSave) && saveMemory();
  if (!active?.revision || textarea.value === active.text) return true;
  if (conflicted) return false;
  const draft = textarea.value;
  feedback('Guardando…');
  const operation = api().save(active.id, draft, active.revision).catch(() => null).then(result => {
    if (!result?.ok || !result.note?.revision) {
      conflicted = result?.error === 'conflict';
      writeError(result);
      renderEditor();
      return false;
    }
    active = result.note;
    feedback(textarea.value === draft ? 'Guardada en tu equipo' : 'Editando…');
    void renderList(true);
    return true;
  });
  pendingSave = operation;
  try { return await operation; }
  finally { if (pendingSave === operation) pendingSave = null; }
}

export async function openMemory(id) {
  if (!api()) return;
  const version = ++openVersion;
  if (id) search.value = '';
  await renderList(true);
  if (version !== openVersion) return;
  if (id) await selectNote(id, { showEditor: true });
  else if (active && textarea.value === active.text) await selectNote(active.id);
  else if (!active && library.length) await selectNote(library[0].id);
}

function showCreate(show) {
  createForm.hidden = !show;
  $('memory-new').setAttribute('aria-expanded', String(show));
  if (show) titleInput.focus({ preventScroll: true });
  else $('memory-new').focus({ preventScroll: true });
}

async function createNote(event) {
  event.preventDefault();
  if (switching || !titleInput.value.trim()) return;
  switching = true;
  renderEditor();
  try {
    if (!await saveMemory()) return;
    const result = await api().create(titleInput.value).catch(() => null);
    if (!result?.ok) { writeError(result); return; }
    titleInput.value = '';
    showCreate(false);
    search.value = '';
    previewMode = false;
    loadNote(result.note);
    showAsk(false);
    void renderList(true);
  } finally {
    switching = false;
    renderEditor();
    if (createForm.hidden && !askMode && !editor.hidden) textarea.focus({ preventScroll: true });
  }
}

async function archiveNote() {
  if (!active || switching) return;
  switching = true;
  renderEditor();
  try {
    if (!await saveMemory()) return;
    const result = await api().archive(active.id, active.revision).catch(() => null);
    if (!result?.ok) { writeError(result); return; }
    loadNote(null);
    feedback('Nota movida a la papelera de la biblioteca.');
    await renderList(true);
  } finally { switching = false; renderEditor(); }
}

async function ask(event) {
  event.preventDefault();
  const input = question.value.trim();
  if (runningRequest || !input || !library.length || (provider.value === 'local' && !localAiReady())) return;
  const request = crypto.randomUUID();
  runningRequest = request;
  answer.hidden = true;
  answer.replaceChildren();
  entriesFor($('memory-sources'), []);
  feedback('Buscando en tus notas…');
  renderAsk();
  const saved = await saveMemory();
  if (runningRequest !== request) return;
  const result = saved && await api().ask(input, { id: active?.id, all: scope.value === 'all', provider: provider.value, request }).catch(() => null);
  if (runningRequest !== request || result?.ok) return;
  runningRequest = null;
  if (saved) feedback(ERRORS[result?.error] || 'No se pudo iniciar la consulta.', true);
  renderAsk();
}

function onAnswer(reply) {
  if (!runningRequest || reply?.memory !== runningRequest) return;
  const busy = reply.status === 'streaming';
  const text = reply.text || '';
  answer.hidden = !text.trim();
  if (busy) setText(answer, text);
  else if (text.trim()) answer.replaceChildren(renderMarkdown(text));
  if ($('memory-sources').hidden) entriesFor($('memory-sources'), reply.sources || []);
  const message = { streaming: `Consultando con ${LABELS[reply.provider]}…`, done: `Respuesta de ${LABELS[reply.provider]}`,
    cancelled: 'Consulta detenida', error: reply.error || 'El modelo no pudo responder.' };
  feedback(message[reply.status], reply.status === 'error');
  if (!busy) runningRequest = null;
  if (!ai.hidden) renderAsk();
}

export function initMemory() {
  if (!pane || !api()) return;
  renderLocalSetup = bindLocalSetup('memory-local-setup', () => askMode && provider.value === 'local', () => { if (askMode) renderAsk(); });
  $('memory-new').addEventListener('click', () => showCreate(createForm.hidden));
  titleInput.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); showCreate(false); }
  });
  createForm.addEventListener('submit', createNote);
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderList, 150);
  });
  $('memory-refresh').addEventListener('click', () => openMemory());
  $('memory-folder').addEventListener('click', async () => {
    const result = await api().openFolder().catch(() => null);
    if (!result?.ok) feedback('No se pudo abrir la carpeta de Markdown.', true);
  });
  textarea.addEventListener('input', () => {
    if (!conflicted) feedback('Editando…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveMemory, 350);
  });
  textarea.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void saveMemory(); }
  });
  previewToggle.addEventListener('click', () => {
    previewMode = !previewMode;
    renderEditor();
    (previewMode ? preview : textarea).focus({ preventScroll: true });
    void saveMemory();
  });
  $('memory-archive').addEventListener('click', archiveNote);
  $('memory-copy-draft').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(textarea.value); feedback('Borrador copiado. Puedes cargar el archivo.'); }
    catch { feedback('No se pudo copiar el borrador.', true); }
  });
  $('memory-reload-note').addEventListener('click', () => { if (active) void selectNote(active.id, { discard: true }); });
  aiToggle.addEventListener('click', () => {
    showAsk(!askMode, true);
    if (askMode) void saveMemory();
  });
  provider.addEventListener('change', renderAsk);
  question.addEventListener('input', renderAsk);
  $('memory-question').addEventListener('submit', ask);
  $('memory-stop').addEventListener('click', () => {
    api().cancel(runningRequest);
    runningRequest = null;
    feedback('Consulta detenida');
    renderAsk();
    question.focus({ preventScroll: true });
  });
  api().onAnswer(onAnswer);
  window.addEventListener('beforeunload', saveMemory);
}
