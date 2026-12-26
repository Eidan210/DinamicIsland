// =============================================================================
//  renderer/modules/plus-agent-steps.js — Pasos visibles del agente (Premium)
// -----------------------------------------------------------------------------
//  Debajo del aviso «Gemini/Claude está usando tu PC» sale la lista de pasos.
//  Cuando un paso espera tu permiso: Permitir, Saltar o Detener. Todo el texto
//  se pone con textContent.
// =============================================================================

import { $, setText } from './utils.js';

const LINGER_MS = 4000;

/** Pinta la lista de pasos en un <ol>. */
export function fillSteps(list, steps) {
  list.replaceChildren(...steps.map(step => {
    const li = document.createElement('li');
    li.className = 'agent-step';
    li.dataset.status = step.status;
    if (step.careful) li.dataset.careful = 'true';
    const dot = document.createElement('span');
    dot.className = 'agent-step-dot';
    dot.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.className = 'agent-step-text';
    text.textContent = step.text;
    const state = document.createElement('span');
    state.className = 'agent-step-state';
    state.textContent = { done: 'Hecho', waiting: 'Espera tu permiso', skipped: 'Saltado', stopped: 'Detenido' }[step.status] || '';
    li.append(dot, text, state);
    if (step.status === 'waiting' && step.detail) {
      const detail = document.createElement('span');
      detail.className = 'agent-step-detail';
      detail.textContent = step.detail;
      li.append(detail);
    }
    return li;
  }));
}

export function initPlusAgentSteps() {
  const panel = $('agent-steps');
  const plus = window.notch?.plus;
  if (!panel || !plus?.onAgentSteps) return null;
  const list = $('agent-steps-list');
  const ask = $('agent-steps-ask');
  const warn = $('agent-steps-warn');
  const allow = $('agent-allow');
  let view = null;
  let hideTimer = null;

  function render(next) {
    view = next;
    clearTimeout(hideTimer);
    if (!view || (!view.active && !view.steps?.length)) { panel.hidden = true; return; }
    panel.hidden = false;
    panel.dataset.active = String(Boolean(view.active));
    setText($('agent-steps-mode'), view.asks ? 'Te pide permiso en cada clic' : 'Sin pedir permiso');
    fillSteps(list, view.steps || []);
    const waiting = (view.steps || []).find(step => step.id === view.waiting);
    ask.hidden = !waiting;
    warn.hidden = !waiting?.careful;
    if (waiting) allow.focus({ preventScroll: true });
    if (!view.active) {
      setText($('agent-steps-title'), view.reason ? `Pasos de la IA · ${view.reason}` : 'Pasos de la IA');
      hideTimer = setTimeout(() => { panel.hidden = true; }, LINGER_MS);
    } else setText($('agent-steps-title'), 'Pasos de la IA');
  }

  const decide = decision => {
    if (!view?.waiting) return;
    ask.hidden = true;
    void plus.agentDecide(view.waiting, decision);
  };
  allow.addEventListener('click', event => { event.stopPropagation(); decide('allow'); });
  $('agent-skip').addEventListener('click', event => { event.stopPropagation(); decide('skip'); });
  $('agent-stop').addEventListener('click', event => { event.stopPropagation(); decide('stop'); });

  plus.onAgentSteps(render);
  plus.agentSteps?.().then(value => { if (value?.active) render(value); }).catch(() => {});
  return { render };
}
