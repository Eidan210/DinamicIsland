import { $, setText } from './utils.js';
import { state } from './state.js';
import { claimPanelPopover, releasePanelPopover } from './panel.js';
import { getVisibleTabs, showTab } from './tabs.js';
import { openMemoryWorkspace } from './note.js';
import { togglePomodoro } from './pomodoro.js';
import { asksTimer } from './timers.js';
import { bindLocalSetup, localAiReady } from './local-ai.js';
import { enableClipboardAi } from './clipboard.js';
import { initMusicPulse } from './music-pulse.js';
import { initQuickControls } from './quick-controls.js';
import { initGithubPanel } from './github-panel.js';
import { initRecorder } from './recorder.js';
import { initPlusPanels } from './plus-panels.js';
import { initPlusWrite } from './plus-write.js';
import { initPlusAgentSteps } from './plus-agent-steps.js';
import { initPlusMemory } from './plus-memory.js';
import { initSpringFeel } from './spring-feel.js';
import { initPlusMeeting } from './plus-meeting.js';
import { initPlusTerminal } from './plus-terminal.js';
import { initPlusLive } from './plus-live.js';
import { initPlusCommits } from './plus-commits.js';
import { initPlusWeatherScene } from './plus-weather-scene.js';
import { initPlusGestures } from './plus-gestures.js';

let quickControls = null;
let githubPanel = null;
let recorder = null;
let plusPanels = {}; // buscar en tu memoria, modo estudio y tu día (tanda B)
let plusWrite = null; // escribe por ti y rellenar formularios (tanda H)
let plusMemory = null; // Michi te conoce y línea de tiempo (tanda I)
let pluginCommands = []; // órdenes de los plugins encendidos (las ejecuta main.js desde su plugin.json)

const SVG_NS = 'http://www.w3.org/2000/svg';
// Subtítulos en vivo y notas de reunión (lo cuenta el proceso principal).
let listen = { mode: null, phase: 'idle' };
const PAGE_ACTIONS = {
  home: ['Inicio', 'Tus widgets y accesos', 'i-nav-home'],
  music: ['Música', 'Reproducción y salidas de audio', 'i-nav-music'],
  ai: ['IA', 'Sesiones y conversación', 'i-nav-ai'],
  focus: ['Focus', 'Temporizador y sesiones de concentración', 'i-timer'],
  agenda: ['Agenda', 'Calendario y próximos eventos', 'i-w-event'],
  clipboard: ['Portapapeles', 'Historial y bandeja de archivos', 'i-copy'],
  note: ['Nota', 'Nota rápida, tareas y biblioteca', 'i-w-note'],
  gaming: ['Gaming', 'Actividad y herramientas de juego', 'i-gaming'],
};

function bindPanelDialog(dialog, trigger, onClose) {
  let opener;
  function close() {
    if (!dialog.open) return;
    dialog.close();
    releasePanelPopover(close);
    onClose();
    if (state.isExpanded && opener?.isConnected) opener.focus({ preventScroll: true });
    if (!state.isExpanded) document.activeElement?.blur();
    opener = null;
  }

  dialog.querySelector('[data-dialog-close]').addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  trigger.hidden = false;

  return {
    close,
    open() {
      if (dialog.open || !state.isExpanded || document.querySelector('dialog[open]')) return false;
      const focused = document.activeElement;
      opener = focused && focused !== document.body ? focused : trigger;
      claimPanelPopover(close);
      dialog.showModal();
      return true;
    },
  };
}

function runListen(mode) {
  // El proceso principal avisa en la isla si no se puede (sin Whisper, sin Premium…).
  window.notch.plus.toggleListen(mode).catch(() => {});
}

// Perfiles (Premium · tanda E): los mismos textos que main/plus/profiles-core.js.
const PROFILE_ACTIONS = [
  ['clase', 'Clase', 'No molestar, sin letras y empieza un Focus'],
  ['gaming', 'Gaming', 'Modo juego y no molestar'],
  ['noche', 'Noche', 'Sin brillo y no molestar'],
];
const PROFILE_NAMES = Object.fromEntries(PROFILE_ACTIONS.map(([id, name]) => [id, name]));

function paletteActions(pages) {
  const actions = [];
  // [nombre, detalle, icono, qué hace, grupo, clave para «Recientes» (no cambia aunque el nombre sí)]
  const add = (group, [name, detail, icon, run], key = name) => actions.push([name, detail, icon, run, group, key]);
  if (pages.includes('focus')) {
    const { status, minutes } = state.pomodoro;
    const name = status === 'running' ? 'Pausar Focus' : status === 'paused' ? 'Reanudar Focus' : 'Iniciar Focus';
    add('Hacer ahora', [name, `Temporizador · ${minutes || 25} min`, 'i-timer', () => {
      showTab('focus');
      togglePomodoro();
    }], 'focus');
  }
  if (pages.includes('ai')) add('Hacer ahora', ['Abrir Chat', 'Conversar con tu modelo', 'i-nav-ai', () => {
    showTab('ai');
    $('ai-mode-chat').click();
  }]);
  if (pages.includes('note')) add('Hacer ahora', ['Abrir Memoria', 'Biblioteca de notas Markdown', 'i-w-note', () => openMemoryWorkspace()]);
  for (const page of pages) add('Ir a', [...PAGE_ACTIONS[page], () => showTab(page)], `pagina:${page}`);
  if (window.notch.media?.setFloating) {
    const open = state.settings?.floatingPlayer === true;
    add('Hacer ahora', [open ? 'Cerrar reproductor flotante' : 'Reproductor flotante', open ? 'Quitar la ventanita de música' : 'Canción y letra en una ventanita que puedes mover',
      'i-app-window', () => { void window.notch.media.setFloating(!open); }], 'flotante');
  }
  if (window.notch.plus?.toggleListen) {
    const busy = listen.phase !== 'idle';
    const subtitles = busy && listen.mode === 'subtitles';
    const meeting = busy && listen.mode === 'meeting';
    add('Hacer ahora', [subtitles ? 'Quitar subtítulos' : 'Subtítulos en vivo',
      subtitles ? 'Dejar de escuchar el audio del equipo' : 'Texto de lo que suena en videos y llamadas, traducido',
      'i-lyrics', () => runListen('subtitles')], 'subtitulos');
    add('Hacer ahora', [meeting ? (listen.phase === 'saving' ? 'Guardando notas…' : 'Terminar reunión') : 'Notas de reunión',
      meeting ? 'Guardar resumen, tareas y transcripción en Memoria' : 'Escucha la llamada y tu micrófono, y resume en Memoria',
      'i-mic', () => runListen('meeting')], 'reunion');
  }
  const plusOn = plusPanels.available?.() === true;
  if (plusOn && plusPanels.study?.pending()) actions.unshift(['Repasar tarjetas', 'Toca repaso en este descanso', 'i-library', () => plusPanels.study.reviewPending(), 'Hacer ahora', 'repasar']);
  if (plusOn && plusPanels.recall) add('Tu memoria y tu día', ['Buscar en tu memoria', 'Notas, reuniones y lo que copiaste', 'i-search', () => plusPanels.recall.open()]);
  if (plusOn && plusPanels.study) add('Escribir y estudiar', ['Modo estudio', 'Focus con tarjetas de repaso de tus apuntes', 'i-library', () => plusPanels.study.open()]);
  if (plusOn && plusWrite && state.settings?.writeForYou !== false) {
    add('Escribir y estudiar', ['Escribe por ti', 'Un correo, un mensaje o un texto: Michi lo escribe y tú lo copias', 'i-w-note', () => plusWrite.open('write')]);
    add('Escribir y estudiar', ['Mejorar mi texto', 'Corregir, más formal, más corto o más amable', 'i-w-note', () => plusWrite.open('rewrite')]);
  }
  if (plusOn && plusWrite) add('Escribir y estudiar', ['Rellenar este formulario', 'Con tus datos; la IA no lo envía y cada clic te pide permiso', 'i-monitor', () => { void plusWrite.fillForm(); }]);
  if (plusOn && plusPanels.day) add('Tu memoria y tu día', ['Tu día', 'En qué apps se fue el tiempo hoy', 'i-bar-chart', () => plusPanels.day.open()]);
  if (plusOn && plusPanels.day && plusMemory?.timeline && state.settings?.timeline !== false) {
    add('Tu memoria y tu día', ['Línea de tiempo', 'Qué hiciste y cuándo; cada cosa se olvida con un toque', 'i-bar-chart', () => { if (plusPanels.day.open()) plusMemory.timeline.show('timeline'); }]);
    add('Tu memoria y tu día', ['Olvidar la última hora', 'Quita lo de la última hora de tu día y de lo copiado', 'i-reset', () => { if (plusPanels.day.open()) plusMemory.timeline.show('timeline', { armHour: true }); }]);
  }
  if (plusOn && plusMemory?.knowMe) add('Tu memoria y tu día', ['Michi te conoce', 'Lo que Michi sabe de ti, para el chat', 'i-nav-ai', () => plusMemory.knowMe.open()]);
  if (plusOn && window.notch.plus?.profileApply) {
    const active = state.settings?.activeProfile || 'none';
    if (active !== 'none') add('Modos', ['Volver a lo normal', `Quitar el perfil ${PROFILE_NAMES[active] || ''}`.trim(), 'i-reset', () => { void window.notch.plus.profileRestore(); }]);
    for (const [id, name, detail] of PROFILE_ACTIONS) {
      if (id !== active) add('Modos', [`Perfil ${name}`, detail, 'i-layouts', () => { void window.notch.plus.profileApply(id); }]);
    }
  }
  if (quickControls) add('Tu equipo', ['Control rápido', 'CPU, RAM, brillo, Bluetooth y volumen por app', 'i-monitor', () => quickControls.open()]);
  if (githubPanel?.available()) add('Tu equipo', ['GitHub', 'Revisiones que te piden y tus PR', 'i-pull', () => githubPanel.open()]);
  if (recorder?.available()) {
    add('Hacer ahora', recorder.isRecording()
      ? ['Detener grabación', 'Guardar el video en la carpeta Vídeos\\Michi', 'i-record', () => recorder.stop()]
      : ['Grabar pantalla', 'Pantalla principal, se guarda en Vídeos\\Michi', 'i-record', () => { void recorder.start(); }], 'grabar');
  }
  for (const command of pluginCommands) {
    add('Plugins', [command.title, command.subtitle || command.plugin, 'i-bolt', () => { void window.notch.plus.runPlugin(command.pluginId, command.id); }]);
  }
  add('Tu equipo', ['Ajustes', 'Preferencias de Michi', 'i-gear', () => window.notch.openCasaDeClawd()]);
  // junta cada grupo, en el orden en que aparece su primera acción
  const order = ['Hacer ahora', 'Ir a', ...new Set(actions.map((a) => a[4]))];
  return actions.sort((a, z) => order.indexOf(a[4]) - order.indexOf(z[4]));
}

/**
 * Resultados de fuera de Michi para la paleta: apps del menú Inicio (abrir y
 * fijar en Accesos), tus carpetas y archivos por nombre. Main decide qué se
 * puede abrir; aquí solo llegan nombres y fichas.
 */
export function systemEntries(system) {
  if (!system?.ok) return [];
  const out = [];
  const apps = (system.apps || []).slice(0, 5);
  for (const app of apps) {
    out.push([app.name, 'App', 'i-app-window', () => { void window.notch.search.openApp(app.appId); }, 'Apps', `app:${app.appId}`]);
    // Como en Spotlight: solo el mejor resultado ofrece fijarse, para no llenar la lista.
    if (app !== apps[0]) continue;
    out.push([app.pinned ? `Quitar ${app.name} de Inicio` : `Fijar ${app.name} en Inicio`,
      app.pinned ? 'Deja de verse en el widget Carpetas y apps' : 'Aparece en el widget Carpetas y apps',
      'i-pin', () => { void window.notch.search.pin(app.appId, !app.pinned); }, 'Apps']);
  }
  for (const folder of (system.folders || []).slice(0, 3)) {
    out.push([folder.label, 'Carpeta', 'i-folder', () => { void window.notch.search.openFolder(folder.id); }, 'Carpetas y archivos']);
  }
  for (const file of (system.files || []).slice(0, 5)) {
    const open = (file.actions || []).find(action => action.type === 'open-file');
    const show = (file.actions || []).find(action => action.type === 'show-file');
    const action = open || show;
    if (!action) continue;
    out.push([file.name, open ? `Archivo en ${file.folder}` : `Archivo en ${file.folder} · se muestra en el Explorador`, 'i-doc',
      () => { void window.notch.search.fileAction(action); }, 'Carpetas y archivos']);
  }
  return out;
}

const fold = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// Lo último que usaste desde el buscador: solo acciones y apps, y solo en este PC.
const RECENT_KEY = 'michi-recientes', RECENT_MAX = 4;
function readRecent() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((r) => r && typeof r.key === 'string'); } catch { return []; }
}
/** La lista que queda al usar esa acción: ella arriba, sin repetirse. */
export function nextRecent(list, [name, , , , , key]) {
  if (!key) return list;
  return [{ key, name: String(name).slice(0, 80) }, ...list.filter((r) => r.key !== key)].slice(0, RECENT_MAX + 2);
}
/** «Recientes»: las que siguen existiendo hoy; las apps se vuelven a abrir por su ficha. */
export function recentEntries(list, base, openApp) {
  return list.map(({ key, name }) => {
    const known = base.find((entry) => entry[5] === key);
    if (known) return [...known.slice(0, 4), 'Recientes', key];
    return key.startsWith('app:') && openApp ? [name, 'App', 'i-app-window', () => openApp(key.slice(4)), 'Recientes', key] : null;
  }).filter(Boolean).slice(0, RECENT_MAX);
}

function groupRow(name) {
  const row = document.createElement('li');
  row.className = 'action-palette-group';
  row.setAttribute('role', 'presentation');
  row.textContent = name;
  return row;
}

function paletteRow(entry, index) {
  const [name, detail, icon] = entry;
  const row = document.createElement('li');
  row.id = `action-palette-result-${index}`;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', 'false');
  row.dataset.index = String(index);
  row.dataset.icon = icon;
  const badge = document.createElement('span');
  badge.className = 'action-palette-icon';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${icon}`);
  svg.append(use);
  badge.append(svg);
  const labels = document.createElement('span');
  labels.className = 'action-palette-labels';
  const title = document.createElement('strong');
  const description = document.createElement('small');
  title.textContent = name;
  description.textContent = detail;
  labels.append(title, description);
  row.append(badge, labels);
  return row;
}

function initActionPalette() {
  const trigger = $('action-palette-open');
  const dialog = $('action-palette');
  const query = $('action-palette-query');
  const list = $('action-palette-results');
  const status = $('action-palette-status');
  let base = [];
  let notesAllowed = false;
  let entries = [];
  let rows = [];
  let active = -1;
  let searchVersion = 0;
  let searchTimer;
  const modal = bindPanelDialog(dialog, trigger, () => {
    searchVersion++;
    clearTimeout(searchTimer);
    query.value = '';
    list.replaceChildren();
    query.removeAttribute('aria-activedescendant');
  });

  function select(index, scroll = false) {
    rows[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const row = rows[active];
    if (!row) {
      query.removeAttribute('aria-activedescendant');
      return;
    }
    row.setAttribute('aria-selected', 'true');
    query.setAttribute('aria-activedescendant', row.id);
    // con la primera de un grupo se ve también su título
    if (scroll) (index === 0 ? list.firstElementChild : row).scrollIntoView({ block: 'nearest', container: 'nearest' });
  }

  function render(actions, notes, { searching = false, readFailed = false, keepActive = false, systemSearch = false } = {}) {
    const selected = keepActive ? entries[active] : null;
    entries = [...actions, ...notes];
    rows = entries.map(paletteRow);
    const cells = [];
    entries.forEach((entry, i) => {
      if (entry[4] && entry[4] !== entries[i - 1]?.[4]) cells.push(groupRow(entry[4]));
      cells.push(rows[i]);
    });
    list.replaceChildren(...cells);
    // cuánto ocupa todo: la isla dibujada crece hasta ahí (michi-lienzo.js)
    dialog.dataset.alto = String(130 + rows.length * 39 + (cells.length - rows.length) * 27 + (entries.length ? 0 : 30));
    list.scrollTop = 0;
    select(entries.length ? Math.max(0, entries.indexOf(selected)) : -1, Boolean(selected));
    const message = readFailed ? 'No se pudo leer la biblioteca.' : searching ? (systemSearch ? 'Buscando apps y archivos…' : 'Buscando en Memoria…')
      : entries.length ? '' : 'Sin coincidencias.';
    status.hidden = !message;
    setText(status, message);
  }

  function search() {
    clearTimeout(searchTimer);
    const version = ++searchVersion;
    const value = query.value.trim();
    const words = fold(value).split(/\s+/).filter(Boolean);
    const actions = base.filter(([name, detail, , , group]) => words.every(word => fold(`${name} ${detail} ${group || ''}`).includes(word)));
    if (!value) actions.unshift(...recentEntries(readRecent(), base, window.notch.search?.openApp ? (id) => { void window.notch.search.openApp(id); } : null));
    // al escribir, primero lo que empieza así («mus» → Música), sin separar los grupos
    else actions.sort((a, z) => Number(fold(z[0]).startsWith(words[0])) - Number(fold(a[0]).startsWith(words[0]))).forEach((entry, i) => { actions[i] = [...entry.slice(0, 4), 'Acciones', entry[5]]; });
    // Lo que no es una acción de la lista se lo puedes pedir a Michi: abrir apps, ordenar ventanas, buscar archivos…
    // Una pregunta («¿qué dijo el profe sobre JPA?») se puede buscar en tu memoria.
    if (value.length >= 3 && plusPanels.available?.() && plusPanels.recall && /[?¿]/.test(value)) {
      const question = value.slice(0, 200);
      actions.unshift(['Preguntar a tu memoria', `«${question.length > 60 ? `${question.slice(0, 60)}…` : question}»`, 'i-search',
        () => plusPanels.recall.open(question, { askNow: true }), 'Con lo que escribiste']);
    }
    if (value.length >= 3 && window.notch.plus?.askMichi) {
      const order = value.slice(0, 300);
      const detail = `«${order.length > 60 ? `${order.slice(0, 60)}…` : order}»`;
      const ask = () => window.notch.plus.askMichi(order);
      // «10 minutos» o «alarma a las 7», lo primero: Intro lo pone
      if (asksTimer(order)) actions.unshift(['Poner temporizador o alarma', detail, 'i-timer', ask, 'Con lo que escribiste']);
      else actions.push(['Pedírselo a Michi', detail, 'i-w-ai', ask, 'Con lo que escribiste']);
    }
    const findNotes = notesAllowed && Boolean(value);
    const findSystem = Boolean(window.notch.search?.query) && value.length >= 2;
    render(actions, [], { searching: findNotes || findSystem, systemSearch: findSystem && !findNotes });
    if (!findNotes && !findSystem) return;
    searchTimer = setTimeout(async () => {
      const [result, system] = await Promise.all([
        findNotes ? window.notch.memory.list(value).catch(() => null) : null,
        findSystem ? window.notch.search.query(value).catch(() => null) : null,
      ]);
      if (version !== searchVersion || !dialog.open) return;
      const notes = (result?.notes || []).filter(note => !note.error).slice(0, 8)
        .map(note => [note.title, 'Nota de Memoria', 'i-w-note', () => openMemoryWorkspace(note.id), 'Notas']);
      render(actions, [...systemEntries(system), ...notes], { keepActive: true, readFailed: findNotes && !result?.ok });
    }, 140);
  }

  function open() {
    if (!modal.open()) return;
    const pages = getVisibleTabs();
    base = paletteActions(pages);
    notesAllowed = pages.includes('note') && Boolean(window.notch.memory);
    search();
    query.focus({ preventScroll: true });
  }

  function run(index) {
    const action = entries[index]?.[3];
    if (!action) return;
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(nextRecent(readRecent(), entries[index]))); } catch { /* sin sitio: no se recuerda */ }
    modal.close();
    action();
  }

  trigger.addEventListener('click', open);
  // Un clic fuera del buscador lo cierra (el fondo de un modal cuenta como el propio diálogo). Al soltar y no
  // al pulsar: si ya estuviera cerrado, el clic acabaría en lo de detrás y plegaría la isla o cambiaría de pestaña.
  const outside = event => {
    if (event.target !== dialog) return false;
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  };
  let pressedOutside = false; // soltar fuera al seleccionar lo que escribiste no lo cierra
  dialog.addEventListener('pointerdown', event => { pressedOutside = outside(event); });
  dialog.addEventListener('click', event => { if (pressedOutside && outside(event)) modal.close(); });
  query.addEventListener('input', search);
  query.addEventListener('keydown', event => {
    if (event.isComposing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Enter') { run(active); return; }
    if (!entries.length) return;
    const next = (active + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length;
    select(next, true);
  });
  list.addEventListener('pointerdown', event => { if (event.target.closest('[role="option"]')) event.preventDefault(); });
  list.addEventListener('click', event => {
    const row = event.target.closest('[data-index]');
    if (row) run(Number(row.dataset.index));
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.repeat || !state.isExpanded ||
        !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
    if (document.querySelector('#chat-note-draft[open]')) return;
    event.preventDefault();
    if (dialog.open) query.focus({ preventScroll: true });
    else open();
  });
  return { open: () => { if (dialog.open) query.focus({ preventScroll: true }); else open(); } };
}

const DRAFT_ERRORS = {
  busy: 'Espera a que termine la respuesta actual y vuelve a intentarlo.',
  empty: 'Hace falta una respuesta en el chat para preparar la nota.',
  draft: 'Qwen3 no devolvió un borrador utilizable. Puedes volver a intentarlo.',
  title: 'Usa un título válido para un archivo. Evita dos puntos, barras y corchetes.',
  exists: 'Ya hay una nota con ese título. Cámbialo y vuelve a guardar.',
  invalid: 'Añade un título y algo de contenido a la nota.',
};

function initChatNoteDraft() {
  const trigger = $('chat-suggest-note');
  const dialog = $('chat-note-draft');
  const form = $('chat-note-draft-form');
  const title = $('chat-note-draft-title');
  const body = $('chat-note-draft-text');
  const generateButton = $('chat-note-draft-generate');
  const savedButton = $('chat-note-draft-view');
  const saveButton = $('chat-note-draft-save');
  const status = $('chat-note-draft-status');
  const api = window.notch.premium;
  let request;
  let savedId;
  let session;
  let saving = false;

  const modal = bindPanelDialog(dialog, trigger, () => {
    if (request) api.cancelNote(request);
    request = null;
    session = null;
    savedId = null;
    saving = false;
    form.reset();
    form.hidden = true;
    savedButton.hidden = true;
    setText(status, '');
  });
  const renderSetup = bindLocalSetup('chat-note-draft-setup',
    () => dialog.open && form.hidden && !request && !savedId,
    () => renderGenerate());
  trigger.disabled = state.chat.busy || !state.chat.messages.some(message =>
    message.role === 'assistant' && message.status === 'done' && message.text?.trim());

  function renderGenerate() {
    generateButton.hidden = !dialog.open || !form.hidden || Boolean(request || savedId) || !localAiReady();
  }

  async function generate() {
    if (!dialog.open || request || !localAiReady()) return;
    const id = crypto.randomUUID();
    request = id;
    generateButton.hidden = true;
    renderSetup();
    setText(status, 'Qwen3 está preparando el borrador…');
    const result = await api.suggestNote(id).catch(() => null);
    if (request !== id || !dialog.open) return;
    request = null;
    if (result?.ok) {
      title.value = result.draft.title;
      body.value = result.draft.text;
      form.hidden = false;
      saveButton.disabled = false;
      setText(status, '');
      title.focus({ preventScroll: true });
    } else {
      setText(status, DRAFT_ERRORS[result?.error] || 'No se pudo preparar la nota.');
    }
    renderSetup();
    renderGenerate();
  }

  trigger.addEventListener('click', () => {
    if (!modal.open()) return;
    session = {};
    renderSetup();
    renderGenerate();
    if (localAiReady()) void generate();
  });
  generateButton.addEventListener('click', generate);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || !dialog.open) return;
    const current = session;
    saving = saveButton.disabled = true;
    setText(status, 'Guardando en Memoria…');
    const result = await api.saveNote(title.value, body.value).catch(() => null);
    if (current !== session || !dialog.open) return;
    saving = saveButton.disabled = false;
    if (!result?.ok || !result.id) {
      setText(status, DRAFT_ERRORS[result?.error] || 'No se pudo guardar la nota.');
      return;
    }
    savedId = result.id;
    form.reset();
    form.hidden = true;
    setText(status, 'Guardada como Markdown en Memoria.');
    savedButton.hidden = !getVisibleTabs().includes('note');
    (savedButton.hidden ? dialog.querySelector('[data-dialog-close]') : savedButton).focus({ preventScroll: true });
  });
  savedButton.addEventListener('click', () => {
    const id = savedId;
    if (!id) return;
    modal.close();
    openMemoryWorkspace(id);
  });
  window.notch.chat.onClear(modal.close);
  window.notch.chat.onRestore(modal.close);
}

export function initPremiumTools() {
  quickControls = initQuickControls(bindPanelDialog);
  githubPanel = initGithubPanel(bindPanelDialog);
  if (window.notch.plus?.plugins) {
    const keepPlugins = view => {
      pluginCommands = (view?.premium ? view.plugins || [] : [])
        .filter(plugin => plugin.status === 'on')
        .flatMap(plugin => plugin.commands.map(command => ({ ...command, pluginId: plugin.id, plugin: plugin.name })))
        .slice(0, 40);
    };
    window.notch.plus.plugins().then(keepPlugins).catch(() => {});
    window.notch.plus.onPlugins(keepPlugins);
  }
  recorder = initRecorder();
  plusPanels = initPlusPanels(bindPanelDialog);
  {
    const trigger = $('action-palette-open');
    const keep = trigger?.hidden;
    plusWrite = initPlusWrite(bindPanelDialog, trigger);
    plusMemory = initPlusMemory(bindPanelDialog, trigger);
    if (trigger) trigger.hidden = keep;
  }
  initPlusAgentSteps();
  initSpringFeel(() => state.settings, callback => window.notch.onSettingsChange?.(callback));
  initPlusMeeting();
  initPlusTerminal();
  initPlusLive();
  initPlusCommits();
  initPlusWeatherScene();
  const palette = initActionPalette();
  initPlusGestures({ openPalette: palette.open });
  initChatNoteDraft();
  const explain = $('quick-explain');
  if (explain) explain.hidden = false;
  enableClipboardAi();
  initMusicPulse();
  window.notch.plus?.onListen?.(value => { if (value) listen = value; });
  window.notch.plus?.listenState?.().then(value => { if (value) listen = value; }).catch(() => {});
}
