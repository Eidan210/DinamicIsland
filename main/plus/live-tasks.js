// =============================================================================
//  main/plus/live-tasks.js — Los comandos de «michi-actividad» en Windows
// -----------------------------------------------------------------------------
//  Lo que no puede hacer Electron solo, se lo pide al WinHelper (TaskModule.cs):
//    • info: de qué ventana salió el comando y desde cuándo corre su proceso.
//    • stop: lo cancela, con todo lo que abrió. Solo si ese proceso sigue siendo
//      el mismo: Windows reparte otra vez los números de los que ya cerraron.
//    • show: trae su terminal al frente.
// =============================================================================

'use strict';

const WAIT_MS = 4000;

let deps = null;
function defaultDeps() {
  const helper = require('../helper');
  return {
    helperReady: () => helper.getHelperStatus() === 'ok',
    sendToHelper: helper.sendToHelper,
    onHelperMessage: helper.onHelperMessage,
    setTimeout, clearTimeout,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

const waiting = new Map(); // «orden número» → resolve
let subscribed = false;

function subscribe() {
  if (subscribed) return;
  subscribed = true;
  d().onHelperMessage('task', message => {
    const key = `${message.command} ${message.id}`;
    const resolve = waiting.get(key);
    waiting.delete(key);
    resolve?.(message);
  });
}

/** Manda una orden y espera su respuesta (null si el ayudante no está o no contesta). */
function ask(command, id, extra = []) {
  if (!d().helperReady()) return Promise.resolve(null);
  subscribe();
  const key = `${command} ${id}`;
  waiting.get(key)?.(null);
  return new Promise(resolve => {
    const timer = d().setTimeout(() => { if (waiting.get(key) === done) waiting.delete(key); resolve(null); }, WAIT_MS);
    timer?.unref?.();
    function done(message) { d().clearTimeout(timer); resolve(message); }
    waiting.set(key, done);
    d().sendToHelper([command, id, ...extra].join(' '));
  });
}

const whole = value => Number.isSafeInteger(value) && value > 0;

/** @returns {Promise<{ started: number, hwnd: number, window: number } | null>} */
async function info(pid) {
  if (!whole(pid)) return null;
  const reply = await ask('task-info', pid);
  if (!reply?.ok || !whole(reply.started)) return null;
  const known = whole(reply.hwnd) && whole(reply.window);
  return { started: reply.started, hwnd: known ? reply.hwnd : 0, window: known ? reply.window : 0 };
}

async function stop({ pid, started } = {}) {
  if (!whole(pid) || !whole(started)) return false;
  return (await ask('task-stop', pid, [started]))?.ok === true;
}

async function show({ hwnd, pid } = {}) {
  if (!whole(hwnd) || !whole(pid)) return false;
  return (await ask('task-show', hwnd, [pid]))?.ok === true;
}

function configureForTests(next) {
  deps = next;
  waiting.clear();
  subscribed = false;
}

module.exports = { info, stop, show, configureForTests };
