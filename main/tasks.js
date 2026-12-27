// =============================================================================
//  main/tasks.js — Tareas de la página Nota (Fase 12)
// -----------------------------------------------------------------------------
//  Se guardan de forma atómica en tu carpeta de datos de Notch:
//    %APPDATA%\Notch\tareas.json
//
//  Cada tarea tiene:
//    • id, texto, prioridad ('normal' | 'urgent') y hora opcional (HH:MM).
//    • Al marcarla como completada, baja al final tachada.
//    • Se purgan automáticamente al cambiar de día.
//    • Si vence una tarea urgente con hora, salta un aviso y luz roja en la isla.
// =============================================================================

'use strict';

const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { sendToRenderer } = require('./bridge');
const { addNotice } = require('./notices');
const { stripBom } = require('./config');

/** Tus ajustes de Ajustes › Tareas; sin ellos (pruebas), los de fábrica. */
function settings() {
  try { return require('./state').state.settings || {}; } catch { return {}; }
}

const MAX_TASK_CHARS = 240;
const MAX_TASKS = 100;
const MAX_DELAY = 2 ** 31 - 1;
const TIME_PATTERN = /^([01]?\d|2[0-3]):[0-5]\d$/;

let tasksData = {
  version: 1,
  lastPurgeDate: getTodayDateString(),
  tasks: [],
};

let saveQueue = Promise.resolve();
let dueTimer = null;
let stopped = false;
let resumeRegistered = false;
const notifiedDue = new Map(); // id → vencimiento que ya generó un aviso

function getTasksPath() {
  const base = (app && typeof app.getPath === 'function')
    ? app.getPath('userData')
    : path.join(process.env.APPDATA || require('node:os').tmpdir(), 'Notch');
  return path.join(base, 'tareas.json');
}

function getTodayDateString(d = new Date()) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function loadTasks() {
  const filePath = getTasksPath();
  try {
    const raw = stripBom(await fs.promises.readFile(filePath, 'utf8'));
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.tasks)) {
      tasksData = {
        version: 1,
        lastPurgeDate: String(parsed.lastPurgeDate || getTodayDateString()),
        tasks: parsed.tasks.filter((t) => t && typeof t.id === 'string' && typeof t.text === 'string'),
      };
    }
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn(`[tasks] No se pudo leer ${filePath}: ${err.message}`);
    }
  }

  purgeOldCompleted();
  if (!stopped) scheduleNextDueCheck();
  return getTasksState();
}

function purgeOldCompleted() {
  const today = getTodayDateString();
  if (tasksData.lastPurgeDate !== today) {
    if (settings().taskPurge !== false) tasksData.tasks = tasksData.tasks.filter((task) => {
      if (task.completed) notifiedDue.delete(task.id);
      return !task.completed;
    });
    tasksData.lastPurgeDate = today;
    saveTasks();
  }
}

function getTasksState() {
  // Orden: no completadas primero (urgentes arriba), completadas al final
  const active = tasksData.tasks.filter((t) => !t.completed);
  const completed = tasksData.tasks.filter((t) => t.completed);
  const today = getTodayDateString();

  active.sort((a, b) => {
    if (a.priority === 'urgent' && b.priority !== 'urgent') return -1;
    if (a.priority !== 'urgent' && b.priority === 'urgent') return 1;
    if (settings().taskOrder === 'time') {
      const when = (t) => (t.date || today) + (t.dueTime ? t.dueTime.padStart(5, '0') : '99');
      const order = when(a).localeCompare(when(b));
      if (order) return order;
    }
    return b.createdAt - a.createdAt;
  });

  completed.sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));

  return {
    tasks: [...active, ...completed],
    urgentCount: active.filter((t) => t.priority === 'urgent').length,
    completedCount: completed.length,
    totalCount: tasksData.tasks.length,
  };
}

function broadcast() {
  sendToRenderer('tasks:state', getTasksState());
}

async function saveTasks() {
  const job = saveQueue.then(async () => {
    const filePath = getTasksPath();
    const tempPath = `${filePath}.${Date.now()}.tmp`;
    try {
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      await fs.promises.writeFile(tempPath, JSON.stringify(tasksData, null, 2) + '\n', 'utf8');
      await fs.promises.rename(tempPath, filePath);
    } catch (err) {
      console.warn(`[tasks] Error guardando ${filePath}: ${err.message}`);
    }
  });
  saveQueue = job;
  return job;
}

function addTask({ text, priority = 'normal', dueTime = null, date = null }) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return { ok: false, error: 'empty' };
  if (cleanText.length > MAX_TASK_CHARS) return { ok: false, error: 'too-long' };
  if (tasksData.tasks.length >= MAX_TASKS) return { ok: false, error: 'full' };

  let validDueTime = null;
  if (typeof dueTime === 'string' && TIME_PATTERN.test(dueTime.trim())) {
    validDueTime = dueTime.trim();
  }

  let validDate = getTodayDateString();
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    validDate = date.trim();
  }

  const newTask = {
    id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    text: cleanText,
    priority: priority === 'urgent' ? 'urgent' : 'normal',
    dueTime: validDueTime,
    date: validDate,
    completed: false,
    completedAt: null,
    createdAt: Date.now(),
  };

  tasksData.tasks.unshift(newTask);
  saveTasks();
  scheduleNextDueCheck();
  broadcast();
  return { ok: true, task: newTask };
}

function updateTask(id, changes = {}) {
  if (!changes || typeof changes !== 'object') return { ok: false, error: 'invalid' };
  const task = tasksData.tasks.find((t) => t.id === id);
  if (!task) return { ok: false, error: 'not-found' };

  if (Object.prototype.hasOwnProperty.call(changes, 'text')) {
    const cleanText = String(changes.text || '').trim();
    if (!cleanText) return { ok: false, error: 'empty' };
    if (cleanText.length > MAX_TASK_CHARS) return { ok: false, error: 'too-long' };
    task.text = cleanText;
  }

  if (Object.prototype.hasOwnProperty.call(changes, 'priority')) {
    task.priority = changes.priority === 'urgent' ? 'urgent' : 'normal';
  }

  if (Object.prototype.hasOwnProperty.call(changes, 'dueTime')) {
    if (changes.dueTime === null || changes.dueTime === '') {
      task.dueTime = null;
    } else if (typeof changes.dueTime === 'string' && TIME_PATTERN.test(changes.dueTime.trim())) {
      task.dueTime = changes.dueTime.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(changes, 'date')) {
    if (changes.date === null || changes.date === '') {
      task.date = getTodayDateString();
    } else if (typeof changes.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(changes.date.trim())) {
      task.date = changes.date.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(changes, 'completed')) {
    task.completed = Boolean(changes.completed);
    task.completedAt = task.completed ? (task.completedAt || Date.now()) : null;
  }

  saveTasks();
  scheduleNextDueCheck();
  broadcast();
  return { ok: true, task };
}

function toggleTask(id) {
  const task = tasksData.tasks.find((t) => t.id === id);
  if (!task) return { ok: false };
  task.completed = !task.completed;
  task.completedAt = task.completed ? Date.now() : null;
  saveTasks();
  scheduleNextDueCheck();
  broadcast();
  // Premium: terminar una tarea le da experiencia al Michi (una vez al día por tarea).
  if (task.completed) { try { require('./plus/xp').award('task', 1, `task:${task.id}`); } catch {} }
  if (task.completed) { try { require('./plus/timeline').note('task', `Terminaste «${task.text}»`); } catch {} }
  return { ok: true, completed: task.completed };
}

function removeTask(id) {
  const index = tasksData.tasks.findIndex((t) => t.id === id);
  if (index === -1) return { ok: false };
  tasksData.tasks.splice(index, 1);
  notifiedDue.delete(id);
  saveTasks();
  scheduleNextDueCheck();
  broadcast();
  return { ok: true };
}

function scheduleNextDueCheck() {
  clearTimeout(dueTimer);
  dueTimer = null;
  if (stopped) return;
  const now = new Date();
  const today = getTodayDateString(now);
  let nextAt = Infinity;
  const alerts = settings().taskAlerts || 'urgent';
  if (alerts === 'off') return;

  for (const task of tasksData.tasks) {
    const urgent = task.priority === 'urgent';
    if (task.completed || (!urgent && alerts !== 'all') || typeof task.dueTime !== 'string' || !TIME_PATTERN.test(task.dueTime)) continue;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(task.date || '') ? task.date : today;
    const dueAt = new Date(date + 'T' + task.dueTime.padStart(5, '0') + ':00').getTime();
    if (!Number.isFinite(dueAt) || notifiedDue.get(task.id) === dueAt) continue;
    if (dueAt > now.getTime()) {
      nextAt = Math.min(nextAt, dueAt);
      continue;
    }
    notifiedDue.set(task.id, dueAt);
    // las normales avisan en su momento; si ya pasó hace rato (Michi estaba cerrado, o acabas de activarlo) no molestan
    if (!urgent && now.getTime() - dueAt > 5 * 60000) continue;
    addNotice({
      key: 'task:' + task.id,
      kind: 'task',
      tone: urgent ? 'danger' : 'info',
      title: urgent ? 'Tarea urgente vencida' : 'Es la hora de tu tarea',
      text: task.text,
      alert: true,
    });
    if (urgent) sendToRenderer('light:urgentTask', { taskId: task.id, text: task.text });
  }

  if (Number.isFinite(nextAt)) {
    dueTimer = setTimeout(scheduleNextDueCheck, Math.min(MAX_DELAY, Math.max(100, nextAt - now.getTime() + 100)));
    dueTimer?.unref?.();
  }
}

/** Cambiaste algo en Ajustes › Tareas. */
function onSettingsChanged() {
  if (stopped) return;
  scheduleNextDueCheck();
  broadcast();
}

function onSystemResume() {
  if (stopped) return;
  purgeOldCompleted();
  scheduleNextDueCheck();
  broadcast();
}

function initTasks() {
  stopped = false;
  loadTasks().then(() => {
    if (!stopped) broadcast();
  });
  try {
    const { powerMonitor } = require('electron');
    if (!resumeRegistered && powerMonitor && typeof powerMonitor.on === 'function') {
      powerMonitor.on('resume', onSystemResume);
      resumeRegistered = true;
    }
  } catch {}
}

function stopTasks() {
  stopped = true;
  clearTimeout(dueTimer);
  dueTimer = null;
  if (resumeRegistered) {
    try {
      const { powerMonitor } = require('electron');
      powerMonitor?.removeListener?.('resume', onSystemResume);
    } catch {}
    resumeRegistered = false;
  }
}

module.exports = {
  onSettingsChanged,
  initTasks,
  stopTasks,
  loadTasks,
  getTasksState,
  addTask,
  updateTask,
  toggleTask,
  removeTask,
  onSystemResume,
};
