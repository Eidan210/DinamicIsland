// =============================================================================
//  renderer/modules/plus-memory.js — Michi te conoce y la línea de tiempo
//  (Premium)
// -----------------------------------------------------------------------------
//  «Michi te conoce»: aprende sola de lo que le cuentas en el chat (se puede
//  apagar) y también recuerda lo que escribes tú; cada cosa se olvida con un
//  toque, o todo a la vez. «Tu día › Línea de tiempo»: qué hiciste y cuándo, con
//  «Olvidar» en cada fila, «Olvidar la última hora» y «Olvidar este día».
//  Todo vive en este PC (main/plus/know-me.js y main/plus/timeline.js).
// =============================================================================

import { $, setText } from './utils.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Botón que pide un segundo toque antes de borrar (se rearma a los 4 s). */
function confirmButton(button, label, confirmLabel, action) {
  let armed = null;
  const reset = () => { clearTimeout(armed); armed = null; button.textContent = label; button.removeAttribute('data-armed'); };
  button.addEventListener('click', () => {
    if (!armed) {
      button.textContent = confirmLabel;
      button.dataset.armed = '';
      armed = setTimeout(reset, 4000);
      return;
    }
    reset();
    void action();
  });
  return reset;
}

// ---------------------------------------------------------------------------
//  Michi te conoce
// ---------------------------------------------------------------------------
const SVG_NS = 'http://www.w3.org/2000/svg';

function sourceTag(fact) {
  const auto = fact.source === 'auto';
  const tag = el('span', 'know-source');
  if (auto) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#i-sparkles');
    svg.append(use);
    tag.append(svg);
  }
  tag.append(document.createTextNode(auto ? 'Lo aprendió del chat' : 'Lo escribiste tú'));
  return tag;
}

export function fillKnowMe(view, list, empty) {
  list.replaceChildren(...(view?.facts || []).map((fact) => {
    const li = el('li', 'know-item');
    li.dataset.id = fact.id;
    li.dataset.source = fact.source === 'auto' ? 'auto' : 'manual';
    const body = el('div', 'know-body');
    body.append(el('span', 'know-text', fact.text), sourceTag(fact));
    const forget = el('button', 'know-forget', 'Olvidar');
    forget.type = 'button';
    forget.dataset.forget = fact.id;
    forget.setAttribute('aria-label', `Olvidar: ${fact.text}`);
    li.append(body, forget);
    return li;
  }));
  if (empty) empty.hidden = (view?.facts || []).length > 0;
}

export function knowStatus(view) {
  if (!view?.premium) return 'Michi te conoce es parte de Michi Premium.';
  if (!view.enabled) return 'Está apagado: el chat no lo usa. Enciéndelo en Ajustes › Funciones Premium.';
  return view.cloud
    ? 'Como lo permitiste, también va con tus mensajes a Claude, Gemini y ChatGPT.'
    : 'Lo usa Qwen3 en tu equipo. Con Claude, Gemini o ChatGPT, solo si lo permites en Ajustes.';
}

export function knowLead(view) {
  if (view && view.auto === false) return 'Apagado: solo recuerda lo que añades a mano. Se queda en este PC.';
  if (view?.decides === 'phrases') return 'Descarga Qwen3 en Chat › Local y la IA decidirá qué recordar. Por ahora, Michi reconoce frases como «me llamo…».';
  return 'La IA de tu equipo decide qué vale la pena recordar de lo que cuentas. Se queda en este PC.';
}

function initKnowMe(bindPanelDialog, trigger) {
  const dialog = $('know-panel');
  const plus = window.notch?.plus;
  if (!dialog || !plus?.knowMe || !trigger) return null;
  const input = $('know-input');
  const list = $('know-list');
  const status = $('know-status');
  let last = null;

  const modal = bindPanelDialog(dialog, trigger, () => { input.value = ''; });

  const auto = $('know-auto');
  const clear = $('know-clear');

  function render(view) {
    if (!view) return;
    last = view;
    fillKnowMe(view, list, $('know-empty'));
    const count = view.facts?.length || 0;
    setText($('know-count'), count ? `Lo que recuerda · ${count}` : 'Lo que recuerda');
    setText(status, knowStatus(view));
    setText($('know-lead'), knowLead(view));
    $('know-add').disabled = !view.premium;
    if (auto) { auto.checked = view.auto !== false; auto.disabled = !view.premium || !view.enabled; }
    if (clear) clear.hidden = count === 0;
  }

  auto?.addEventListener('change', async () => {
    const on = auto.checked;
    const saved = await window.notch?.saveSetting?.('knowMeAuto', on).catch(() => null);
    if (saved?.ok === false) { auto.checked = !on; return; }
    await refresh();
    setText(status, on ? 'Michi aprenderá de lo que le cuentes en el chat.' : 'Michi ya no aprenderá sola. Lo que recuerda sigue aquí.');
  });
  if (clear) {
    confirmButton(clear, 'Olvidar todo', '¿Seguro? Toca otra vez', async () => {
      const result = await plus.privacyClear?.('knowMe').catch(() => null);
      await refresh();
      if (result) setText(status, 'Michi olvidó todo lo que sabía de ti.');
    });
  }

  async function refresh() {
    render(await plus.knowMe().catch(() => null));
  }

  $('know-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) { input.focus({ preventScroll: true }); return; }
    const result = await plus.knowMeAdd(text).catch(() => null);
    if (!result?.ok) { setText(status, result?.error || 'No se pudo guardar.'); return; }
    input.value = '';
    render(result.view);
    setText(status, 'Listo. Michi lo tendrá en cuenta en el chat.');
  });
  list.addEventListener('click', async (event) => {
    const id = event.target.closest?.('[data-forget]')?.dataset.forget;
    if (!id) return;
    const result = await plus.knowMeForget(id).catch(() => null);
    if (result?.ok) { render(result.view); setText(status, 'Olvidado.'); }
  });
  plus.onKnowMe?.((view) => { if (dialog.open) render(view); });

  const api = {
    open() {
      if (!modal.open()) return false;
      void refresh();
      return true;
    },
    view: () => last,
  };
  // «Gestionar» en la línea «Memoria actualizada» del chat.
  window.addEventListener('michi:know-me-open', () => { api.open(); });
  return api;
}

// ---------------------------------------------------------------------------
//  Tu día › Línea de tiempo
// ---------------------------------------------------------------------------
export function fillTimeline(view, list, empty) {
  list.replaceChildren(...(view?.entries || []).map((entry) => {
    const li = el('li', 'timeline-item');
    li.dataset.kind = entry.kind;
    const body = el('div', 'timeline-text');
    body.append(el('strong', '', entry.text));
    if (entry.detail) body.append(el('small', '', entry.detail));
    const forget = el('button', 'know-forget', 'Olvidar');
    forget.type = 'button';
    forget.dataset.forget = entry.id;
    forget.setAttribute('aria-label', `Olvidar: ${entry.text}`);
    li.append(el('time', 'timeline-time', entry.time), el('i', 'timeline-dot'), body, forget);
    return li;
  }));
  if (empty) empty.hidden = (view?.entries || []).length > 0;
}

function initTimeline() {
  const dialog = $('day-panel');
  const plus = window.notch?.plus;
  if (!dialog || !plus?.timeline || !$('timeline-body')) return null;
  const list = $('timeline-list');
  const days = $('timeline-days');
  const note = $('day-status');
  let view = 'summary';
  let date = '';
  let message = '';

  function statusFor(data) {
    if (message) return message;
    if (!data?.premium) return 'La línea de tiempo es parte de Michi Premium.';
    if (!data.enabled) return 'La línea de tiempo está apagada. Enciéndela en Ajustes › Funciones Premium.';
    return 'Solo el nombre de cada app, tus Focus, tus tareas y lo que preguntaste. 7 días, en este PC.';
  }

  function render(data) {
    if (!data) return;
    date = data.date;
    days.replaceChildren(...data.days.slice(0, 7).map((day) => {
      const chip = el('button', 'write-chip', day.label);
      chip.type = 'button';
      chip.setAttribute('role', 'radio');
      chip.setAttribute('aria-checked', String(day.date === data.date));
      chip.dataset.date = day.date;
      return chip;
    }));
    fillTimeline(data, list, $('timeline-empty'));
    $('timeline-forget-day').disabled = !data.entries.length;
    if (view === 'timeline') setText(note, statusFor(data));
  }

  async function refresh() {
    render(await plus.timeline(date).catch(() => null));
  }

  function show(next) {
    view = next;
    message = '';
    for (const button of dialog.querySelectorAll('.day-modes .write-mode')) button.setAttribute('aria-selected', String(button.dataset.view === view));
    $('day-summary').hidden = view !== 'summary';
    $('timeline-body').hidden = view !== 'timeline';
    dialog.dataset.view = view;
    if (view === 'timeline') void refresh();
    else void plus.day?.().then((data) => {
      if (view === 'summary' && data) setText(note, !data.premium ? 'Tu día es parte de Michi Premium.'
        : !data.enabled ? 'El historial está apagado. Enciéndelo en Ajustes › Funciones Premium.'
          : 'Solo cuento el nombre de la app mientras usas el PC. Se queda en este equipo.');
    }).catch(() => {});
  }

  for (const button of dialog.querySelectorAll('.day-modes .write-mode')) button.addEventListener('click', () => show(button.dataset.view));
  days.addEventListener('click', (event) => {
    const chip = event.target.closest?.('[data-date]');
    if (!chip) return;
    date = chip.dataset.date;
    message = '';
    void refresh();
  });
  list.addEventListener('click', async (event) => {
    const id = event.target.closest?.('[data-forget]')?.dataset.forget;
    if (!id) return;
    const result = await plus.timelineForget(id).catch(() => null);
    if (result?.ok) { message = 'Olvidado.'; await refresh(); }
  });
  const resetHour = confirmButton($('timeline-forget-hour'), 'Olvidar la última hora', '¿Seguro? Olvidar', async () => {
    const result = await plus.timelineForgetHour().catch(() => null);
    if (!result?.ok) return;
    const clips = result.clips ? ` y ${result.clips} ${result.clips === 1 ? 'cosa copiada' : 'cosas copiadas'}` : '';
    message = `Olvidé la última hora: ${result.entries} ${result.entries === 1 ? 'momento' : 'momentos'}${clips}.`;
    await refresh();
  });
  const resetDay = confirmButton($('timeline-forget-day'), 'Olvidar este día', '¿Seguro? Olvidar', async () => {
    const result = await plus.timelineForgetDay(date).catch(() => null);
    if (result?.ok) { message = 'Olvidé ese día.'; await refresh(); }
  });
  plus.onTimeline?.(() => { if (dialog.open && view === 'timeline') void refresh(); });
  dialog.addEventListener('close', () => { resetHour(); resetDay(); message = ''; date = ''; show('summary'); });

  return {
    show(next = 'timeline', { armHour = false } = {}) {
      date = '';
      show(next);
      if (armHour) requestAnimationFrame(() => $('timeline-forget-hour').focus({ preventScroll: true }));
    },
  };
}

export function initPlusMemory(bindPanelDialog, trigger) {
  return { knowMe: initKnowMe(bindPanelDialog, trigger), timeline: initTimeline() };
}
