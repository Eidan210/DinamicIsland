'use strict';

// =============================================================================
//  main/plus/agent-steps.js — Pasos visibles del agente (Premium)
// -----------------------------------------------------------------------------
//  Cuando una IA usa tu PC, la isla enseña cada paso. Con «Pedirme permiso»
//  (activado de serie), un clic, lo que va a escribir o una tecla espera tu
//  «Permitir»; «Saltar» se lo niega y «Detener» acaba la tarea. Si no
//  contestas en 2 minutos, la tarea se detiene sola.
// =============================================================================

const core = require('./agent-steps-core');

const defaultDeps = {
  premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
  settings: () => require('../state').state.settings || {},
  send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id),
  now: () => Date.now(),
};
let deps = { ...defaultDeps };
const d = () => deps;

let run = { active: false, steps: [] };
let waiting = null;
let seq = 0;

function enabled() {
  return d().premium() && d().settings().agentSteps !== false;
}

function asksFirst() {
  return enabled() && d().settings().agentAskBeforeClick !== false;
}

/** ¿Este paso va a esperar tu «Permitir»? */
function waits(args = {}) {
  return asksFirst() && core.needsOk(args.action);
}

function view() {
  return { active: run.active, asks: asksFirst(), steps: run.steps.map(step => ({ ...step })), waiting: waiting ? waiting.id : null };
}

function publish() {
  if (enabled()) d().send('plus:agent-steps', view());
}

function begin() {
  finishWaiting('stop');
  run = { active: true, steps: [] };
  publish();
}

function mark(id, status) {
  run.steps = run.steps.map(step => (step.id === id ? { ...step, status } : step));
}

function finishWaiting(decision) {
  if (!waiting) return;
  const current = waiting;
  waiting = null;
  d().clearTimeout(current.timer);
  mark(current.id, decision === 'allow' ? 'done' : decision === 'skip' ? 'skipped' : 'stopped');
  current.resolve(decision);
}

/** La tarea terminó: lo que esperaba se detiene y la lista se queda unos segundos. */
function end(reason = '') {
  finishWaiting('stop');
  if (!run.active) return;
  run = { ...run, active: false, reason: String(reason || '').slice(0, 80) };
  publish();
}

/**
 * Antes de cada acción. Devuelve 'allow', 'skip' o 'stop'.
 * Las que no tocan nada (mirar, esperar, desplazar) pasan y quedan anotadas.
 */
function gate(args = {}) {
  if (!enabled()) return Promise.resolve('allow');
  if (!run.active) begin();
  const step = { id: `s${++seq}`, text: core.stepText(args), detail: core.stepDetail(args), action: args.action, careful: core.isCareful(args), at: d().now() };
  if (!asksFirst() || !core.needsOk(args.action)) {
    run.steps = core.pushStep(run.steps, { ...step, status: 'done' });
    publish();
    return Promise.resolve('allow');
  }
  finishWaiting('skip');
  run.steps = core.pushStep(run.steps, { ...step, status: 'waiting' });
  return new Promise(resolve => {
    waiting = { id: step.id, resolve, timer: d().setTimeout(() => finishWaiting('stop'), core.DECIDE_MS) };
    publish();
  });
}

/** Tu respuesta desde la isla. */
function decide(id, decision) {
  if (!waiting || waiting.id !== id || !['allow', 'skip', 'stop'].includes(decision)) return { ok: false };
  finishWaiting(decision);
  publish();
  return { ok: true };
}

function configureForTests(overrides) {
  deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps };
  run = { active: false, steps: [] };
  waiting = null;
}

module.exports = { skippedReply: core.skippedReply, gate, decide, begin, end, view, enabled, asksFirst, waits, configureForTests };
