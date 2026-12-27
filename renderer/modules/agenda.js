// =============================================================================
//  renderer/modules/agenda.js — Pestaña dedicada «Agenda» (Hito 3 · Imagen 6)
// -----------------------------------------------------------------------------
//  Resumen del día, lista de eventos y tareas, y calendario semanal o mensual.
// =============================================================================

import { $, setText, capitalize, createMotionGroup, cssEasing, getMotionScale } from './utils.js';
import { state } from './state.js';
import { onClockTick } from './clock.js';
import { setTasks as syncNoteTasks } from './tasks.js';
import { reactClawd } from './clawd.js';
import { getCurrentTab, onTabChange } from './tabs.js';
import { claimPanelPopover, onPanelChange, releasePanelPopover } from './panel.js';

let selectedDateStr = formatLocalDate(new Date());
let calendarCursor = new Date();
let calendarMode = 'month'; // 'week' | 'month'
let dayFilter = 'all';
let selectedTaskId = null;
let editingTaskId = null;
let taskDate = null;
let urgentDraft = false;
let taskPending = false;
let lastClockMinute = -1;
let editingEvent = null; // evento de Outlook o Google abierto en el editor
let eventPending = false;
const calendarMotion = createMotionGroup();

let tasksData = { tasks: [], urgentCount: 0, completedCount: 0, totalCount: 0 };
let calendarData = {
  configured: false,
  url: '',
  syncing: false,
  lastSyncAt: 0,
  lastError: '',
  events: [],
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatLocalDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseLocalDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
}

function getMonday(d) {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  date.setDate(diff);
  return date;
}

function getTaskEffectiveDate(task, todayStr) {
  if (task && typeof task.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(task.date)) {
    return task.date;
  }
  return todayStr;
}

function getTasksForDate(dateStr, todayStr = formatLocalDate(new Date())) {
  const all = Array.isArray(tasksData.tasks) ? tasksData.tasks : [];
  return all.filter((t) => getTaskEffectiveDate(t, todayStr) === dateStr);
}

function getEventsForDate(dateStr) {
  const all = Array.isArray(calendarData.events) ? calendarData.events : [];
  return all.filter((ev) => ev && ev.date === dateStr);
}

function getActivityCounts(dateStr, todayStr) {
  const eventCount = getEventsForDate(dateStr).length;
  const taskCount = getTasksForDate(dateStr, todayStr).length;
  return { eventCount, taskCount };
}

function formatCounts(events, tasks) {
  return `${events} ${events === 1 ? 'evento' : 'eventos'} · ${tasks} ${tasks === 1 ? 'tarea' : 'tareas'}`;
}

function moveCalendarPeriod(direction) {
  const next = new Date(calendarCursor);
  if (calendarMode === 'month') {
    next.setDate(1);
    next.setMonth(next.getMonth() + direction);
  } else {
    next.setDate(next.getDate() + direction * 7);
  }
  calendarCursor = next;
  renderRightCalendar();
  revealCalendar(`${direction * 14}px 0`);
}

function setCalendarMode(mode) {
  if (mode === calendarMode) return;
  calendarMode = mode;
  renderRightCalendar();
  revealCalendar('0 7px');
}

function revealCalendar(translate) {
  if (!state.isExpanded || getCurrentTab() !== 'agenda') return;
  const scale = getMotionScale();
  if (!scale) return;
  calendarMotion.play($('agenda-cal-grid'), [
    { opacity: .42, translate },
    { opacity: 1, translate: '0 0' },
  ], { duration: 260 * scale, easing: cssEasing('--spring-smooth') });
  calendarMotion.play($('agenda-cal-period'), [
    { opacity: .5 }, { opacity: 1 },
  ], { duration: 190 * scale, easing: 'ease-out' });
}

function formatDateHeader(dateStr) {
  const dateObj = parseLocalDate(dateStr);
  const todayStr = formatLocalDate(new Date());
  const locale = state.settings?.locale || 'es-ES';
  let weekday = '';
  let shortDate = '';
  try {
    weekday = capitalize(new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(dateObj));
    shortDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(dateObj);
  } catch {
    weekday = capitalize(new Intl.DateTimeFormat('es-ES', { weekday: 'long' }).format(dateObj));
    shortDate = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(dateObj);
  }
  return {
    eyebrow: dateStr === todayStr ? `Hoy · ${weekday}` : weekday,
    label: shortDate,
  };
}

function formatMonthLabel(dateObj, mode) {
  const locale = state.settings?.locale || 'es-ES';
  try {
    if (mode === 'week') {
      const monday = getMonday(dateObj);
      const sunday = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(
        new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6)
      );
      const start = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(monday);
      return `${start} – ${sunday}`;
    }
    return capitalize(new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(dateObj));
  } catch {
    return `${dateObj.getMonth() + 1}/${dateObj.getFullYear()}`;
  }
}

function renderLeftBlock() {
  const ratioEl = $('agenda-todo-ratio');
  const weekdayEl = $('agenda-date-weekday');
  const dateLabelEl = $('agenda-selected-date');
  const syncStatusEl = $('agenda-sync-status');
  const icalDotEl = $('agenda-ical-dot');
  const editBtn = $('agenda-edit-task-btn');

  const todayStr = formatLocalDate(new Date());
  const dayTasks = getTasksForDate(selectedDateStr, todayStr);
  const doneCount = dayTasks.filter((task) => task.completed).length;
  const totalCount = dayTasks.length;

  setText(ratioEl, `${doneCount}/${totalCount}`);
  const progress = totalCount > 0 ? doneCount / totalCount : 0;
  $('agenda-progress-fill')?.style?.setProperty('--agenda-progress', String(progress));
  const leftEl = $('agenda-left');
  if (leftEl) leftEl.dataset.allDone = String(totalCount > 0 && doneCount === totalCount);

  const { eyebrow, label } = formatDateHeader(selectedDateStr);
  setText(weekdayEl, eyebrow);
  setText(dateLabelEl, label);

  const hasUrl = Boolean(calendarData.configured || state.settings?.calendarIcsUrl);
  if (icalDotEl) {
    icalDotEl.hidden = !hasUrl;
    icalDotEl.dataset.status = calendarData.lastError ? 'error' : 'ok';
  }

  if (syncStatusEl) {
    if (calendarData.syncing) {
      setText(syncStatusEl, 'Sincronizando iCal…');
    } else if (calendarData.lastError) {
      setText(syncStatusEl, 'Error iCal · revisar enlace');
    } else if (hasUrl) {
      const icalCount = calendarData.icalCount ?? (calendarData.events || []).filter((e) => e.source === 'ical').length;
      setText(syncStatusEl, `Calendario .ics · ${icalCount} ${icalCount === 1 ? 'evento' : 'eventos'}`);
    } else {
      setText(syncStatusEl, 'Conectar calendario .ics');
    }
  }

  if (editBtn) {
    editBtn.disabled = dayTasks.length === 0;
  }

  const addEventBtn = $('agenda-add-event-btn');
  if (addEventBtn) addEventBtn.hidden = getSyncAccounts().length === 0;
}

const EVENT_SOURCE_LABELS = { schedule: 'Horario', outlook: 'Outlook', google: 'Google' };

function getSyncAccounts() {
  return Array.isArray(calendarData.syncAccounts) ? calendarData.syncAccounts : [];
}

function isEditableEvent(ev) {
  return Boolean(ev && ev.editable === true && ev.accountId && ev.remoteId
    && getSyncAccounts().some((account) => account.id === ev.accountId));
}

function renderCenterList() {
  const listEl = $('agenda-combined-list');
  const emptyEl = $('agenda-empty');
  const countsEl = $('agenda-center-counts');
  const titleEl = $('agenda-center-title');
  if (!listEl) return;

  const todayStr = formatLocalDate(new Date());
  const dayEvents = getEventsForDate(selectedDateStr);
  const dayTasks = getTasksForDate(selectedDateStr, todayStr);

  // Si hay una tarea seleccionada que ya no existe en el día actual, limpiamos selección
  if (selectedTaskId && !dayTasks.some((t) => t.id === selectedTaskId)) {
    selectedTaskId = dayTasks[0]?.id || null;
  } else if (!selectedTaskId && dayTasks.length > 0) {
    selectedTaskId = dayTasks[0].id;
  }

  setText(titleEl, selectedDateStr === todayStr ? 'Hoy en tu agenda' : `Agenda · ${formatDateHeader(selectedDateStr).label}`);
  setText(countsEl, formatCounts(dayEvents.length, dayTasks.length));

  // Combinar y ordenar cronológicamente:
  // 1. Eventos todo el día
  // 2. Eventos y tareas con hora (por HH:MM)
  // 3. Tareas sin hora (urgentes primero, luego pendientes, completadas al final)
  const combined = [];

  for (const ev of dayEvents) {
    const minutes = !ev.allDay && ev.time && /^\d{1,2}:\d{2}$/.test(ev.time)
      ? ev.time.split(':').map(Number).reduce((h, m) => h * 60 + m)
      : (ev.allDay ? -1 : 24 * 60 + 10);
    combined.push({ kind: 'event', minutes, item: ev });
  }

  for (const task of dayTasks) {
    const hasTime = task.dueTime && /^\d{1,2}:\d{2}$/.test(task.dueTime);
    const minutes = hasTime
      ? task.dueTime.split(':').map(Number).reduce((h, m) => h * 60 + m)
      : (task.completed ? 24 * 60 + 200 : 24 * 60 + 50);
    combined.push({ kind: 'task', minutes, item: task });
  }

  combined.sort((a, b) => {
    if (a.minutes !== b.minutes) return a.minutes - b.minutes;
    if (a.kind !== b.kind) return a.kind === 'event' ? -1 : 1;
    if (a.kind === 'task' && a.minutes >= 24 * 60) {
      return Number(b.item.priority === 'urgent') - Number(a.item.priority === 'urgent');
    }
    return 0;
  });

  const visible = dayFilter === 'all' ? combined : combined.filter((entry) => entry.kind === dayFilter);
  const activeButton = document.activeElement;
  listEl.replaceChildren();
  if (emptyEl) emptyEl.hidden = visible.length > 0;
  if (visible.length === 0) {
    setText($('agenda-empty-title'), {
      all: 'Sin actividades para este día',
      event: 'Sin eventos para este día',
      task: 'Sin tareas para este día',
    }[dayFilter]);
    setText($('agenda-empty-sub'), {
      all: 'Crea una tarea o conecta tu calendario.',
      event: 'Los eventos del horario y del calendario .ics aparecen aquí.',
      task: 'Usa Nueva tarea para programar algo este día.',
    }[dayFilter]);
  }

  for (const entry of visible) {
    const li = document.createElement('li');
    if (entry.kind === 'event') {
      const ev = entry.item;
      const editable = isEditableEvent(ev);
      li.className = `agenda-item is-event${ev.source === 'schedule' ? ' is-schedule' : ' is-ical'}${editable ? ' is-editable' : ''}`;
      li.dataset.eventId = ev.id;

      const tag = document.createElement('span');
      tag.className = 'agenda-event-tag';
      tag.textContent = EVENT_SOURCE_LABELS[ev.source] || 'iCal';

      if (editable) {
        li.tabIndex = 0;
        li.setAttribute('role', 'button');
        li.setAttribute('aria-label', `Editar ${ev.title} en ${tag.textContent}`);
        li.addEventListener('click', () => openEventDrawer(ev));
        li.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          openEventDrawer(ev);
        });
      }

      const title = document.createElement('span');
      title.className = 'agenda-item-title';
      title.textContent = ev.title;
      if (ev.location) title.title = `${ev.title} · ${ev.location}`;

      const time = document.createElement('time');
      time.className = 'agenda-item-time';
      time.textContent = ev.allDay ? 'Todo el día' : (ev.time || '--:--');

      li.append(tag, title, time);
    } else {
      const task = entry.item;
      const isSelected = task.id === selectedTaskId;
      li.className = `agenda-item is-task${task.completed ? ' is-completed' : ''}${task.priority === 'urgent' ? ' is-urgent' : ''}${isSelected ? ' is-selected' : ''}`;
      li.dataset.taskId = task.id;

      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'agenda-task-check';
      checkBtn.setAttribute('role', 'checkbox');
      checkBtn.setAttribute('aria-checked', String(Boolean(task.completed)));
      checkBtn.setAttribute('aria-label', task.text);
      checkBtn.title = task.completed ? 'Marcar como pendiente' : 'Completar tarea';
      if (task.completed) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
        use.setAttribute('href', '#i-check-mark');
        svg.appendChild(use);
        checkBtn.appendChild(svg);
      }

      checkBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          const completing = !task.completed;
          await window.notch.tasks.toggle(task.id);
          if (completing && typeof reactClawd === 'function') reactClawd('taskDone');
        } catch (err) {
          console.warn('[agenda] Error alternando tarea:', err);
        }
      });

      const title = document.createElement('span');
      title.className = 'agenda-item-title';
      title.textContent = task.text;

      const editInline = document.createElement('button');
      editInline.type = 'button';
      editInline.className = 'agenda-task-inline-edit';
      editInline.title = 'Editar esta tarea';
      editInline.setAttribute('aria-label', `Editar ${task.text}`);
      const editSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      editSvg.setAttribute('viewBox', '0 0 24 24');
      editSvg.setAttribute('aria-hidden', 'true');
      const editUse = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      editUse.setAttribute('href', '#i-compose');
      editSvg.appendChild(editUse);
      editInline.appendChild(editSvg);
      editInline.addEventListener('click', (e) => {
        e.stopPropagation();
        selectedTaskId = task.id;
        openTaskDrawer('edit', task);
      });

      const time = document.createElement('time');
      time.className = 'agenda-item-time';
      time.textContent = task.dueTime || 'Tarea';

      li.addEventListener('click', () => {
        selectedTaskId = task.id;
        renderCenterList();
      });
      li.addEventListener('dblclick', () => {
        selectedTaskId = task.id;
        openTaskDrawer('edit', task);
      });

      li.append(checkBtn, title, editInline, time);
    }

    listEl.appendChild(li);
    if (entry.kind === 'task' && activeButton?.parentElement?.dataset.taskId === li.dataset.taskId) {
      li.querySelector?.(`.${activeButton.className}`)?.focus({ preventScroll: true });
    }
  }
}

function renderRightCalendar(now = new Date()) {
  const gridEl = $('agenda-cal-grid');
  const periodEl = $('agenda-cal-period');
  const weekBtn = $('agenda-mode-week');
  const monthBtn = $('agenda-mode-month');
  if (!gridEl) return;

  if (weekBtn && monthBtn) {
    const isWeek = calendarMode === 'week';
    weekBtn.classList.toggle('is-active', isWeek);
    weekBtn.setAttribute('aria-pressed', String(isWeek));
    monthBtn.classList.toggle('is-active', !isWeek);
    monthBtn.setAttribute('aria-pressed', String(!isWeek));
  }

  gridEl.dataset.mode = calendarMode;
  setText(periodEl, formatMonthLabel(calendarCursor, calendarMode));

  const todayStr = formatLocalDate(now);
  gridEl.replaceChildren();

  if (calendarMode === 'week') {
    const monday = getMonday(calendarCursor);
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      gridEl.appendChild(createDayCell(d, d.getMonth(), todayStr));
    }
  } else {
    const year = calendarCursor.getFullYear();
    const month = calendarCursor.getMonth();
    const firstOfMonth = new Date(year, month, 1, 12, 0, 0, 0);
    const startMonday = getMonday(firstOfMonth);
    // 35 o 42 celdas (5 o 6 semanas según el mes)
    const lastOfMonth = new Date(year, month + 1, 0, 12, 0, 0, 0);
    const daysSpan = Math.round((lastOfMonth.getTime() - startMonday.getTime()) / 86400000) + 1;
    const totalCells = daysSpan > 35 ? 42 : 35;

    for (let i = 0; i < totalCells; i++) {
      const d = new Date(startMonday);
      d.setDate(startMonday.getDate() + i);
      gridEl.appendChild(createDayCell(d, month, todayStr));
    }
  }

  const days = [...gridEl.children];
  if (!days.some((day) => day.tabIndex === 0)) {
    const first = days.find((day) => !day.classList.contains('is-outside'));
    if (first) first.tabIndex = 0;
  }
  renderTimeStrip(now);
}

function selectDay(dateStr, { focus = false } = {}) {
  selectedDateStr = dateStr;
  calendarCursor = parseLocalDate(dateStr);
  renderAgenda();
  if (focus) $('agenda-cal-grid')?.querySelector?.(`[data-date="${dateStr}"]`)?.focus({ preventScroll: true });
}

function createDayCell(dateObj, activeMonth, todayStr) {
  const dateStr = formatLocalDate(dateObj);
  const isToday = dateStr === todayStr;
  const isSelected = dateStr === selectedDateStr;
  const isOutside = dateObj.getMonth() !== activeMonth;
  const { eventCount, taskCount } = getActivityCounts(dateStr, todayStr);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `agenda-day-cell${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}${isOutside ? ' is-outside' : ''}`;
  btn.dataset.date = dateStr;
  btn.tabIndex = isSelected ? 0 : -1;
  if (isToday) btn.setAttribute('aria-current', 'date');
  btn.setAttribute('aria-pressed', String(isSelected));
  btn.setAttribute('aria-label', `${dateObj.getDate()}/${dateObj.getMonth() + 1}/${dateObj.getFullYear()}, ${formatCounts(eventCount, taskCount)}`);

  const num = document.createElement('span');
  num.className = 'agenda-day-num';
  num.textContent = String(dateObj.getDate());

  const dots = document.createElement('span');
  dots.className = 'agenda-day-dots';
  dots.setAttribute('aria-hidden', 'true');

  if (eventCount) {
    const evDot = document.createElement('i');
    evDot.className = 'agenda-cal-dot is-event';
    dots.appendChild(evDot);
  }
  if (taskCount) {
    const taskDot = document.createElement('i');
    taskDot.className = 'agenda-cal-dot is-task';
    dots.appendChild(taskDot);
  }

  if (calendarMode === 'week') {
    const { eyebrow } = formatDateHeader(dateStr);
    const weekday = document.createElement('span');
    weekday.className = 'agenda-weekday-name';
    weekday.textContent = isToday ? 'Hoy' : eyebrow;
    const counts = document.createElement('span');
    counts.className = 'agenda-weekday-counts';
    counts.textContent = eventCount || taskCount ? formatCounts(eventCount, taskCount) : 'Libre';
    btn.append(num, weekday, counts);
  } else {
    btn.append(num, dots);
  }
  btn.addEventListener('click', () => selectDay(dateStr, { focus: true }));
  return btn;
}

function renderTimeStrip(now = new Date(), { events = true } = {}) {
  const markerEl = $('agenda-time-marker');
  const fillEl = $('agenda-time-fill');
  const eventsTrackEl = $('agenda-time-events');
  if (!markerEl) return;

  // Escala visual 06 .. 24 (con 00..06 mapeado suavemente al inicio para cubrir las 24h)
  const hours = now.getHours() + now.getMinutes() / 60;
  // Mapeamos [6, 24] a [0%, 100%] (horas < 6 quedan acotadas al borde izquierdo)
  const ratio = Math.max(0, Math.min(1, (hours - 6) / 18));
  const pct = `${(ratio * 100).toFixed(1)}%`;

  markerEl.style.setProperty('--time-pos', pct);
  markerEl.title = `Hora actual · ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  markerEl.hidden = selectedDateStr !== formatLocalDate(now);
  if (fillEl) {
    fillEl.style.setProperty('--time-pos', pct);
    fillEl.hidden = markerEl.hidden;
  }

  if (events && eventsTrackEl) {
    eventsTrackEl.replaceChildren();
    const dayEvents = getEventsForDate(selectedDateStr);
    for (const ev of dayEvents) {
      if (ev.allDay || !ev.time || !/^\d{1,2}:\d{2}$/.test(ev.time)) continue;
      const [eh, em] = ev.time.split(':').map(Number);
      const evHours = eh + em / 60;
      const evRatio = Math.max(0, Math.min(1, (evHours - 6) / 18));
      const pip = document.createElement('i');
      pip.className = 'agenda-time-event-pip';
      pip.style.left = `${(evRatio * 100).toFixed(1)}%`;
      pip.title = `${ev.time} · ${ev.title}`;
      eventsTrackEl.appendChild(pip);
    }
  }
}

function closeAgendaDrawers() {
  const taskDrawer = $('agenda-task-drawer');
  const icalDrawer = $('agenda-ical-drawer');
  if (taskDrawer && !taskDrawer.hidden) closeTaskDrawer();
  const eventDrawer = $('agenda-event-drawer');
  if (eventDrawer && !eventDrawer.hidden) closeEventDrawer();
  if (icalDrawer && !icalDrawer.hidden) {
    icalDrawer.hidden = true;
    $('agenda-ical-btn')?.setAttribute('aria-expanded', 'false');
  }
  if (typeof releasePanelPopover === 'function') releasePanelPopover(closeAgendaDrawers);
}

export function openTaskDrawer(mode = 'add', task = null) {
  const taskDrawer = $('agenda-task-drawer');
  const icalDrawer = $('agenda-ical-drawer');
  const formTitle = $('agenda-task-form-title');
  const titleInput = $('agenda-task-title');
  const timeInput = $('agenda-task-time');
  const urgentBtn = $('agenda-task-urgent');
  const deleteBtn = $('agenda-task-delete');

  if (!taskDrawer || !titleInput || taskPending) return;
  if (typeof claimPanelPopover === 'function') claimPanelPopover(closeAgendaDrawers);
  if (icalDrawer) icalDrawer.hidden = true;
  $('agenda-ical-btn')?.setAttribute('aria-expanded', 'false');
  hideEventDrawer();

  if (mode === 'edit' && task) {
    editingTaskId = task.id;
    taskDate = task.date || null;
    setText(formTitle, 'Editar tarea');
    titleInput.value = task.text || '';
    if (timeInput) timeInput.value = task.dueTime || '';
    urgentDraft = task.priority === 'urgent';
    if (deleteBtn) deleteBtn.hidden = false;
  } else {
    editingTaskId = null;
    taskDate = selectedDateStr;
    setText(formTitle, 'Nueva tarea');
    titleInput.value = '';
    if (timeInput) timeInput.value = '';
    urgentDraft = false;
    if (deleteBtn) deleteBtn.hidden = true;
  }

  const dateLabel = $('agenda-task-when');
  if (dateLabel) setText(dateLabel, taskDate ? formatDateHeader(taskDate).label : 'Sin fecha');
  setTaskFeedback('');
  if (urgentBtn) urgentBtn.setAttribute('aria-pressed', String(urgentDraft));
  taskDrawer.hidden = false;
  titleInput.focus({ preventScroll: true });
}

export function closeTaskDrawer() {
  const taskDrawer = $('agenda-task-drawer');
  if (taskDrawer) taskDrawer.hidden = true;
  editingTaskId = null;
  taskDate = null;
  if ($('agenda-ical-drawer')?.hidden !== false && typeof releasePanelPopover === 'function') {
    releasePanelPopover(closeAgendaDrawers);
  }
}

function setTaskFeedback(message) {
  const feedback = $('agenda-task-feedback');
  if (!feedback) return;
  setText(feedback, message);
  feedback.hidden = !message;
}

function setTaskPending(pending) {
  taskPending = pending;
  for (const id of ['agenda-task-save', 'agenda-task-delete', 'agenda-task-cancel']) {
    const button = $(id);
    if (button) button.disabled = pending;
  }
}

// -----------------------------------------------------------------------------
// Eventos de Outlook y Google (Premium): crear, editar y borrar desde la Agenda
// -----------------------------------------------------------------------------

function setEventFeedback(message) {
  const feedback = $('agenda-event-feedback');
  if (!feedback) return;
  setText(feedback, message);
  feedback.hidden = !message;
}

function setEventPending(pending) {
  eventPending = pending;
  for (const id of ['agenda-event-save', 'agenda-event-delete', 'agenda-event-cancel']) {
    const button = $(id);
    if (button) button.disabled = pending;
  }
}

function hideEventDrawer() {
  const drawer = $('agenda-event-drawer');
  if (drawer) drawer.hidden = true;
  editingEvent = null;
}

export function openEventDrawer(ev = null) {
  const drawer = $('agenda-event-drawer');
  const titleInput = $('agenda-event-title');
  const accounts = getSyncAccounts();
  if (!drawer || !titleInput || eventPending || taskPending || accounts.length === 0) return;
  if (ev && !isEditableEvent(ev)) return;
  if (typeof claimPanelPopover === 'function') claimPanelPopover(closeAgendaDrawers);
  const taskDrawer = $('agenda-task-drawer');
  if (taskDrawer && !taskDrawer.hidden) {
    taskDrawer.hidden = true;
    editingTaskId = null;
    taskDate = null;
  }
  const icalDrawer = $('agenda-ical-drawer');
  if (icalDrawer) icalDrawer.hidden = true;
  $('agenda-ical-btn')?.setAttribute('aria-expanded', 'false');

  editingEvent = ev;
  const date = ev ? ev.date : selectedDateStr;
  drawer.dataset.date = date;
  setText($('agenda-event-form-title'), ev ? 'Editar evento' : 'Nuevo evento');
  const account = ev ? accounts.find((item) => item.id === ev.accountId) : null;
  setText($('agenda-event-when'), `${formatDateHeader(date).label}${account ? ` · ${account.label}` : ''}`);
  titleInput.value = ev ? ev.title || '' : '';
  const startInput = $('agenda-event-start');
  const endInput = $('agenda-event-end');
  if (startInput) startInput.value = ev && !ev.allDay ? ev.time || '' : '';
  if (endInput) endInput.value = ev && !ev.allDay ? ev.endTime || '' : '';

  const select = $('agenda-event-account');
  if (select) {
    select.replaceChildren(...accounts.map((item) => {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = `${item.label} · ${item.email || 'cuenta'}`;
      return option;
    }));
    select.hidden = Boolean(ev) || accounts.length < 2;
  }
  const deleteBtn = $('agenda-event-delete');
  if (deleteBtn) deleteBtn.hidden = !ev;
  setEventFeedback('');
  drawer.hidden = false;
  titleInput.focus({ preventScroll: true });
}

export function closeEventDrawer() {
  hideEventDrawer();
  const others = ['agenda-task-drawer', 'agenda-ical-drawer'].every((id) => $(id)?.hidden !== false);
  if (others && typeof releasePanelPopover === 'function') releasePanelPopover(closeAgendaDrawers);
}

function readEventDraft() {
  const title = $('agenda-event-title')?.value.trim() || '';
  const time = $('agenda-event-start')?.value || '';
  const endTime = $('agenda-event-end')?.value || '';
  const date = $('agenda-event-drawer')?.dataset.date || selectedDateStr;
  return time ? { title, date, time, endTime, allDay: false } : { title, date, allDay: true };
}

async function submitEventDraft() {
  if (eventPending) return;
  const draft = readEventDraft();
  if (!draft.title) return;
  const api = window.notch?.calendar;
  if (!api?.createEvent) return;
  setEventFeedback('');
  setEventPending(true);
  try {
    const result = editingEvent
      ? await api.updateEvent(editingEvent.accountId, editingEvent.remoteId, draft)
      : await api.createEvent($('agenda-event-account')?.value || getSyncAccounts()[0]?.id, draft);
    if (result?.ok) closeEventDrawer();
    else setEventFeedback(result?.error || 'No se pudo guardar el evento.');
  } catch {
    setEventFeedback('No se pudo guardar el evento. Inténtalo de nuevo.');
  } finally {
    setEventPending(false);
  }
}

async function deleteEditingEvent() {
  if (!editingEvent || eventPending) return;
  const { accountId, remoteId } = editingEvent;
  setEventPending(true);
  try {
    const result = await window.notch.calendar.deleteEvent(accountId, remoteId);
    if (result?.ok) closeEventDrawer();
    else setEventFeedback(result?.error || 'No se pudo borrar el evento.');
  } catch {
    setEventFeedback('No se pudo borrar el evento.');
  } finally {
    setEventPending(false);
  }
}

export function openIcalDrawer() {
  const icalDrawer = $('agenda-ical-drawer');
  const taskDrawer = $('agenda-task-drawer');
  const input = $('agenda-ical-input');
  const feedback = $('agenda-ical-feedback');
  const btn = $('agenda-ical-btn');
  if (!icalDrawer || taskPending) return;
  if (taskDrawer && !taskDrawer.hidden) closeTaskDrawer();
  hideEventDrawer();

  const isHidden = !icalDrawer.hidden;
  if (!isHidden && typeof claimPanelPopover === 'function') claimPanelPopover(closeAgendaDrawers);
  icalDrawer.hidden = isHidden;
  btn?.setAttribute('aria-expanded', String(!isHidden));
  if (isHidden && typeof releasePanelPopover === 'function') releasePanelPopover(closeAgendaDrawers);

  if (!isHidden) {
    if (input) input.value = calendarData.url || state.settings?.calendarIcsUrl || '';
    if (feedback) {
      setText(
        feedback,
        calendarData.lastError
          ? `Error: ${calendarData.lastError}`
          : calendarData.configured
            ? 'Calendario conectado. Se sincroniza automáticamente en segundo plano.'
            : 'Pega una sola vez tu enlace .ics de Google Calendar o iCal.'
      );
    }
    input?.focus({ preventScroll: true });
  }
}

export function renderAgenda(now = new Date()) {
  renderLeftBlock();
  renderCenterList();
  renderRightCalendar(now);
}

export function setAgendaTasks(next) {
  if (!next || !Array.isArray(next.tasks)) return;
  tasksData = next;
  syncNoteTasks(next);
  renderAgenda();
}

export function setAgendaCalendar(next) {
  if (!next || typeof next !== 'object') return;
  calendarData = {
    ...calendarData,
    ...next,
    events: Array.isArray(next.events) ? next.events : [],
  };
  renderAgenda();
}

export async function loadInitialAgenda() {
  try {
    const [tasksRes, calRes] = await Promise.allSettled([
      window.notch?.tasks?.get?.(),
      window.notch?.calendar?.get?.(),
    ]);
    if (tasksRes.status === 'fulfilled' && tasksRes.value) {
      tasksData = tasksRes.value;
      syncNoteTasks(tasksRes.value);
    }
    if (calRes.status === 'fulfilled' && calRes.value) {
      calendarData = { ...calendarData, ...calRes.value };
    }
  } catch (err) {
    console.warn('[agenda] Error cargando estado inicial de Agenda:', err);
  }
  renderAgenda();
}

export function initAgenda() {
  const addBtn = $('agenda-add-task-btn');
  const editBtn = $('agenda-edit-task-btn');
  const taskForm = $('agenda-task-form');
  const taskCancel = $('agenda-task-cancel');
  const taskUrgent = $('agenda-task-urgent');
  const taskDelete = $('agenda-task-delete');

  const icalBtn = $('agenda-ical-btn');
  const icalForm = $('agenda-ical-form');
  const icalClose = $('agenda-ical-close');
  const icalSyncNow = $('agenda-ical-sync-now');

  const weekBtn = $('agenda-mode-week');
  const monthBtn = $('agenda-mode-month');
  const prevBtn = $('agenda-cal-prev');
  const nextBtn = $('agenda-cal-next');
  const periodBtn = $('agenda-cal-period');
  const calendarGrid = $('agenda-cal-grid');
  const filterButtons = document.querySelectorAll?.('[data-agenda-filter]') || [];

  for (const button of filterButtons) {
    button.addEventListener('click', () => {
      dayFilter = button.dataset.agendaFilter;
      for (const choice of filterButtons) choice.setAttribute('aria-pressed', String(choice === button));
      renderCenterList();
    });
  }

  calendarGrid?.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !event.target.dataset?.date) return;
    const verticalStep = calendarMode === 'week' ? 1 : 7;
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -verticalStep, ArrowDown: verticalStep };
    const offset = offsets[event.key];
    if (typeof offset !== 'number') return;
    event.preventDefault();
    event.stopPropagation();
    const day = parseLocalDate(event.target.dataset.date);
    day.setDate(day.getDate() + offset);
    selectDay(formatLocalDate(day), { focus: true });
  });

  $('view-agenda')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const taskDrawer = $('agenda-task-drawer');
    const calendarDrawer = $('agenda-ical-drawer');
    const eventDrawer = $('agenda-event-drawer');
    if (eventDrawer && !eventDrawer.hidden) {
      event.preventDefault();
      if (eventPending) return;
      closeEventDrawer();
      $('agenda-add-event-btn')?.focus({ preventScroll: true });
    } else if (taskDrawer && !taskDrawer.hidden) {
      event.preventDefault();
      if (taskPending) return;
      const trigger = editingTaskId ? editBtn : addBtn;
      closeTaskDrawer();
      trigger?.focus({ preventScroll: true });
    } else if (calendarDrawer && !calendarDrawer.hidden) {
      event.preventDefault();
      calendarDrawer.hidden = true;
      icalBtn?.setAttribute('aria-expanded', 'false');
      if ($('agenda-task-drawer')?.hidden !== false && typeof releasePanelPopover === 'function') {
        releasePanelPopover(closeAgendaDrawers);
      }
      icalBtn?.focus({ preventScroll: true });
    }
  });

  addBtn?.addEventListener('click', () => openTaskDrawer('add'));
  $('agenda-add-event-btn')?.addEventListener('click', () => openEventDrawer(null));
  $('agenda-event-cancel')?.addEventListener('click', closeEventDrawer);
  $('agenda-event-delete')?.addEventListener('click', () => void deleteEditingEvent());
  $('agenda-event-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    void submitEventDraft();
  });

  editBtn?.addEventListener('click', () => {
    const todayStr = formatLocalDate(new Date());
    const dayTasks = getTasksForDate(selectedDateStr, todayStr);
    const target = dayTasks.find((t) => t.id === selectedTaskId) || dayTasks[0];
    if (target) {
      selectedTaskId = target.id;
      openTaskDrawer('edit', target);
    }
  });

  taskCancel?.addEventListener('click', closeTaskDrawer);

  taskUrgent?.addEventListener('click', () => {
    urgentDraft = !urgentDraft;
    taskUrgent.setAttribute('aria-pressed', String(urgentDraft));
  });

  taskDelete?.addEventListener('click', async () => {
    if (!editingTaskId || taskPending) return;
    const id = editingTaskId;
    setTaskPending(true);
    try {
      const result = await window.notch.tasks.remove(id);
      if (result?.ok) closeTaskDrawer();
      else setTaskFeedback('No se pudo eliminar la tarea.');
    } catch {
      setTaskFeedback('No se pudo eliminar la tarea.');
    } finally {
      setTaskPending(false);
    }
  });

  taskForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (taskPending) return;
    const titleInput = $('agenda-task-title');
    const timeInput = $('agenda-task-time');
    const text = titleInput ? titleInput.value.trim() : '';
    if (!text) return;

    const dueTime = timeInput?.value ? timeInput.value.trim() : null;
    const priority = urgentDraft ? 'urgent' : 'normal';

    const draft = { text, dueTime, priority };
    setTaskFeedback('');
    setTaskPending(true);
    try {
      const result = editingTaskId
        ? await window.notch.tasks.update(editingTaskId, draft)
        : await window.notch.tasks.add({ ...draft, date: taskDate });
      if (result?.ok) {
        if (result.task?.id) selectedTaskId = result.task.id;
        closeTaskDrawer();
      } else {
        setTaskFeedback('No se pudo guardar la tarea. Inténtalo de nuevo.');
      }
    } catch {
      setTaskFeedback('No se pudo guardar la tarea. Inténtalo de nuevo.');
    } finally {
      setTaskPending(false);
    }
  });

  icalBtn?.addEventListener('click', openIcalDrawer);
  icalClose?.addEventListener('click', () => {
    const icalDrawer = $('agenda-ical-drawer');
    if (icalDrawer) icalDrawer.hidden = true;
    icalBtn?.setAttribute('aria-expanded', 'false');
    if ($('agenda-task-drawer')?.hidden !== false && typeof releasePanelPopover === 'function') {
      releasePanelPopover(closeAgendaDrawers);
    }
  });

  function setIcalFeedback(feedback, ok, message) {
    if (!feedback) return;
    if (ok && typeof document.createElementNS === 'function' && typeof feedback.replaceChildren === 'function') {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('class', 'agenda-feedback-icon');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#i-check-mark');
      svg.appendChild(use);
      const label = document.createElement('span');
      setText(label, message);
      feedback.replaceChildren(svg, label);
      return;
    }
    setText(feedback, message);
  }

  icalForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('agenda-ical-input');
    const feedback = $('agenda-ical-feedback');
    const url = input ? input.value.trim() : '';
    if (feedback) setText(feedback, 'Sincronizando calendario…');
    try {
      const res = await window.notch.calendar.setUrl(url);
      if (res?.ok) {
        if (res.state) setAgendaCalendar(res.state);
        if (feedback) {
          setIcalFeedback(feedback, Boolean(url), url ? `Conectado (${res.count || 0} eventos)` : 'Calendario desconectado');
        }
        setTimeout(() => {
          const icalDrawer = $('agenda-ical-drawer');
          if (icalDrawer) icalDrawer.hidden = true;
          icalBtn?.setAttribute('aria-expanded', 'false');
          if ($('agenda-task-drawer')?.hidden !== false && typeof releasePanelPopover === 'function') {
            releasePanelPopover(closeAgendaDrawers);
          }
        }, 650);
      } else if (feedback) {
        setText(feedback, res?.error || 'No se pudo conectar el enlace .ics');
      }
    } catch (err) {
      if (feedback) setText(feedback, err.message || 'Error al guardar enlace .ics');
    }
  });

  icalSyncNow?.addEventListener('click', async () => {
    const feedback = $('agenda-ical-feedback');
    if (feedback) setText(feedback, 'Sincronizando ahora…');
    try {
      const res = await window.notch.calendar.sync();
      if (res?.state) setAgendaCalendar(res.state);
      if (feedback) {
        setIcalFeedback(feedback, Boolean(res?.ok), res?.ok ? `Sincronizado (${res.count || 0} eventos)` : (res?.error || 'Error al sincronizar'));
      }
    } catch (err) {
      if (feedback) setText(feedback, err.message || 'Error al sincronizar');
    }
  });

  weekBtn?.addEventListener('click', () => setCalendarMode('week'));
  monthBtn?.addEventListener('click', () => setCalendarMode('month'));

  prevBtn?.addEventListener('click', () => moveCalendarPeriod(-1));
  nextBtn?.addEventListener('click', () => moveCalendarPeriod(1));

  periodBtn?.addEventListener('click', () => {
    const now = new Date();
    selectedDateStr = formatLocalDate(now);
    calendarCursor = now;
    renderAgenda(now);
    revealCalendar('0 7px');
  });
  onPanelChange(expanded => { if (!expanded) calendarMotion.cancel(); });
  onTabChange(tab => { if (tab !== 'agenda') calendarMotion.cancel(); });

  window.notch?.tasks?.onChange?.(setAgendaTasks);
  window.notch?.calendar?.onChange?.(setAgendaCalendar);
  window.notch?.schedule?.onChange?.(() => {
    window.notch?.calendar?.get?.().then((st) => {
      if (st) setAgendaCalendar(st);
    }).catch(() => {});
  });

  onClockTick((now) => {
    if (!state.isExpanded || !$('view-agenda')?.classList.contains('is-active')) return;
    const minute = Math.floor(now.getTime() / 60000);
    if (minute === lastClockMinute) return;
    lastClockMinute = minute;
    renderTimeStrip(now, { events: false });
  });
}

/**
 * Lo que dibuja el panel del borrador (michi-lienzo.js): el mes del calendario,
 * el día elegido y lo que tiene ese día (eventos y tareas, en orden).
 */
export function getAgendaView(now = new Date()) {
  const todayStr = formatLocalDate(now);
  const cursor = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth(), 1);
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const days = new Date(year, month + 1, 0).getDate();
  const busy = [];
  for (let day = 1; day <= days; day++) {
    const dateStr = formatLocalDate(new Date(year, month, day));
    const { eventCount, taskCount } = getActivityCounts(dateStr, todayStr);
    if (eventCount + taskCount > 0) busy.push(day);
  }
  const minutesOf = (value) => (value && /^\d{1,2}:\d{2}$/.test(value) ? value.split(':').map(Number).reduce((h, m) => h * 60 + m) : null);
  const items = [
    ...getEventsForDate(selectedDateStr).map((ev) => ({ kind: 'event', title: ev.title || 'Evento', time: ev.allDay ? 'Todo el día' : [ev.time, ev.endTime].filter(Boolean).join(' – '), at: ev.allDay ? -1 : minutesOf(ev.time) ?? 24 * 60, color: ev.color || '' })),
    // las que no tienen hora, al final y en el orden de la página: urgentes, pendientes y hechas
    ...getTasksForDate(selectedDateStr, todayStr).map((task) => ({ kind: 'task', id: task.id, title: task.text || 'Tarea', time: task.dueTime || '', at: minutesOf(task.dueTime) ?? 24 * 60 + (task.completed ? 200 : task.priority === 'urgent' ? 40 : 50), done: Boolean(task.completed), urgent: task.priority === 'urgent' })),
  ].sort((a, b) => a.at - b.at);
  const selected = parseLocalDate(selectedDateStr);
  return {
    year,
    month,
    days,
    firstWeekday: (new Date(year, month, 1).getDay() + 6) % 7, // lunes = 0
    today: todayStr.startsWith(`${year}-${String(month + 1).padStart(2, '0')}`) ? now.getDate() : 0,
    selectedDay: selected.getFullYear() === year && selected.getMonth() === month ? selected.getDate() : 0,
    selectedIsToday: selectedDateStr === todayStr,
    selected,
    busy,
    items,
  };
}

/** Una tarea para el día elegido, escrita en la Agenda dibujada. Devuelve si se guardó. */
export async function addAgendaTask(draft) {
  try { return Boolean((await window.notch.tasks.add({ ...draft, date: selectedDateStr }))?.ok); } catch { return false; }
}

export async function toggleAgendaTask(id) {
  try { await window.notch.tasks.toggle(id); } catch { /* la lista no cambia: se ve que no se marcó */ }
}

/** El editor de una tarea (hora, urgente, eliminar) sigue en su página. */
export function editAgendaTask(id) {
  const task = tasksData.tasks?.find((item) => item.id === id);
  if (task) { selectedTaskId = id; openTaskDrawer('edit', task); }
}

/** Elige un día del mes que se ve (clic en el calendario dibujado). */
export function selectAgendaDay(day) {
  const dateStr = formatLocalDate(new Date(calendarCursor.getFullYear(), calendarCursor.getMonth(), day));
  selectDay(dateStr);
}

/** Mes anterior (-1) o siguiente (1). */
export function moveAgendaMonth(delta) {
  calendarCursor = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + delta, 1);
  renderAgenda();
}
