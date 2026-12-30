// =============================================================================
//  renderer/casa-ias.js — Ajustes › Chat e IA: «Tus IAs», cada una con su botón
// -----------------------------------------------------------------------------
//  Las palabras salen de ia-links.js y el estado, de main/ia-conexion.js. Aquí se
//  pintan las filas: el texto y los botones se funden al cambiar, el nombre se
//  desliza y, al conectar, una luz verde cruza la fila.
// =============================================================================

import { rowsOf } from './ia-links.js';

const ICONS = { chatgpt: 'i-openai', agy: 'i-antigravity', gemini: 'i-gemini' };
const ASK_MS = 12000; // si no respondes, la pregunta de desconectar se retira sola
const GUARD_MS = 600; // «Instalar» y «Cancelar» salen donde estaba «Conectar»: un doble clic no debe pulsarlos
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
const CHECK = '<svg class="ia-check" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12"/><path d="M7 12.5l3.8 3.8 6.7-7.6"/></svg>';

export function initIaRows() {
  const list = document.getElementById('ia-rows');
  const api = window.notch?.ia;
  if (!list || !api) return;
  const sheet = document.getElementById('ia-sheet');
  const hint = document.getElementById('chatgpt-codex-hint');
  const section = document.getElementById('sec-ia');
  const nodes = new Map(); // id → { row, copy, face, actions, key, at }
  let state = null;
  let asking = '';
  let askTimer = 0;
  let sheetTimer = 0;
  const visible = () => section?.classList.contains('is-active') && !document.hidden;

  function ask(id) {
    clearTimeout(askTimer);
    asking = id;
    if (id) askTimer = setTimeout(() => ask(''), ASK_MS);
    draw();
  }

  function press(id, action, event, node) {
    if (event.detail > 0 && performance.now() - node.at < GUARD_MS) return;
    if (action === 'usage') { void api.openUsage(); return; }
    if (action === 'ask') { ask(id); return; }
    if (action === 'keep') { ask(''); return; }
    ask('');
    if (action === 'connect') void api.connect(id);
    if (action === 'install') void api.install();
    if (action === 'cancel') void api.cancel(id);
    if (action === 'disconnect') void api.disconnect(id);
  }

  function create(id) {
    const row = el('div', 'ia-row');
    row.dataset.ia = id;
    const logo = el('span', 'ia-logo');
    logo.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#${ICONS[id]}"></use></svg>`;
    const copy = el('div', 'ia-copy');
    const title = el('h4', 'ia-name');
    const text = el('div', 'ia-text');
    text.setAttribute('role', 'status');
    copy.append(title, text);
    row.append(logo, copy, el('div', 'ia-actions'));
    list.append(row);
    return { row, title, text, actions: row.lastChild, key: '', at: 0 };
  }

  function paint(node, view) {
    const key = JSON.stringify(view);
    if (node.key === key) return;
    const first = !node.key;
    const sameFace = node.face === view.key;
    const moved = !first && !sameFace && !calm();
    const before = node.title.offsetTop;
    const hadFocus = node.actions.contains(document.activeElement);

    // lo de antes se va mientras entra lo nuevo
    if (moved) {
      for (const part of [node.text, node.actions]) {
        const ghost = part.cloneNode(true);
        const colors = [...part.querySelectorAll('p')].map((line) => getComputedStyle(line).color); // se va con su color
        ghost.querySelectorAll('p').forEach((line, i) => { line.style.setProperty('color', colors[i], 'important'); });
        ghost.removeAttribute('role');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.inert = true;
        ghost.classList.add('ia-ghost');
        Object.assign(ghost.style, { left: `${part.offsetLeft}px`, top: `${part.offsetTop}px`, width: `${part.offsetWidth}px`, height: `${part.offsetHeight}px` });
        part.after(ghost);
        ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-out', fill: 'forwards' }).finished.finally(() => ghost.remove());
      }
    }

    node.row.dataset.face = view.key;
    node.row.dataset.tone = view.tone;
    node.title.textContent = view.title || view.name;
    const line = el('p', '', view.text);
    const parts = [line];
    if (view.extra === 'check' && view.buttons.length) line.insertAdjacentHTML('afterbegin', CHECK);
    if (view.link) {
      const more = el('p', 'ia-more');
      if (view.note) more.append(el('span', '', view.note), document.createTextNode(' · '));
      const link = el('button', 'ia-link', view.link);
      link.type = 'button';
      link.addEventListener('click', () => void api.openUsage());
      more.append(link);
      parts.push(more);
    }
    if (view.extra === 'bar') parts.push(el('span', 'ia-bar'));
    node.text.replaceChildren(...parts);

    const actions = [];
    if (view.extra === 'spin') actions.push(el('span', 'ia-spin'));
    if (view.extra === 'check' && !view.buttons.length) { const big = el('span', 'ia-done'); big.innerHTML = CHECK; actions.push(big); }
    for (const button of view.buttons) {
      const item = el('button', button.main ? 'btn-primary' : 'btn-secondary', button.label);
      item.type = 'button';
      item.setAttribute('aria-label', `${button.label} (${view.name})`);
      item.addEventListener('click', (event) => press(view.id, button.id, event, node));
      actions.push(item);
    }
    node.actions.replaceChildren(...actions);
    if (hadFocus) node.actions.querySelector('button:last-child')?.focus({ preventScroll: true });

    if (moved) {
      const enter = [{ opacity: 0 }, { opacity: 1 }];
      const timing = { duration: 190, delay: 80, easing: 'ease-out', fill: 'backwards' };
      node.text.animate(enter, timing);
      node.actions.animate(enter, timing);
      const shift = before - node.title.offsetTop;
      if (shift) node.title.animate([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.22,1,.36,1)' });
      if (view.key === 'on' && !/^(?:bye|check|error)/.test(node.face)) {
        const glow = el('span', 'ia-glow');
        node.row.append(glow);
        glow.animate([{ transform: 'translateX(-60%)', opacity: 0 }, { opacity: 1, offset: 0.35 }, { transform: 'translateX(60%)', opacity: 0 }], { duration: 1100, easing: 'cubic-bezier(.22,1,.36,1)' }).finished.finally(() => glow.remove());
        for (const check of node.row.querySelectorAll('.ia-check')) check.animate([{ scale: 0 }, { scale: 1.14, offset: 0.45 }, { scale: 1 }], { duration: 480, easing: 'ease-out' });
      }
    }
    Object.assign(node, { key, face: view.key });
    if (!sameFace) node.at = first ? 0 : performance.now();
  }

  function draw() {
    if (!state) return;
    const views = rowsOf(state, asking);
    for (const [id, node] of nodes) if (!views.some((view) => view.id === id)) { node.row.remove(); nodes.delete(id); }
    for (const view of views) {
      if (!nodes.has(view.id)) nodes.set(view.id, create(view.id));
      const node = nodes.get(view.id);
      clearTimeout(node.later);
      // Gemini se conecta con Antigravity: su luz sale justo después
      if (view.key === 'on' && node.face === 'wait' && nodes.get('agy')?.row.querySelector('.ia-glow')) node.later = setTimeout(paint, 350, node, view);
      else paint(node, view);
    }
    if (hint) hint.hidden = Boolean(state.chatgpt);
    clearTimeout(sheetTimer);
    if (state.chatgpt?.intro && sheet && !sheet.open) sheetTimer = setTimeout(() => { if (visible() && !sheet.open) sheet.showModal(); }, 1800); // después de ver que conectó
  }
  const learn = (next) => { if (next?.agy) { state = next; draw(); } };

  sheet?.addEventListener('close', () => void api.introSeen());
  document.getElementById('ia-sheet-ok')?.addEventListener('click', () => sheet.close());
  document.getElementById('ia-sheet-usage')?.addEventListener('click', () => { void api.openUsage(); sheet.close(); });

  api.onChange(learn);
  // cada vez que entras en Chat e IA (o vuelves a la ventana) se mira cómo está de verdad
  const look = () => { if (visible()) void api.getState().then(learn).catch(() => {}); };
  if (section) new MutationObserver(look).observe(section, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('focus', look);
  void api.getState().then(learn).catch(() => {});
}
