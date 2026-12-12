// =============================================================================
//  renderer/modules/github-panel.js — Panel de GitHub (Premium)
// -----------------------------------------------------------------------------
//  Lo que te piden revisar y tus PR abiertos con el estado de sus pruebas. Lo
//  lee el proceso principal (main/plus/github.js) con tu token; aquí solo se
//  pinta. Los enlaces se abren en el navegador y solo si son de github.com.
// =============================================================================

import { $, setText } from './utils.js';

const CHECKS = {
  failure: ['Fallan las pruebas', 'failure'],
  pending: ['Pruebas en curso', 'pending'],
  success: ['Pruebas en verde', 'success'],
  none: ['Sin pruebas', 'none'],
};

function ago(ms, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - ms) / 60000));
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return `hace ${days} ${days === 1 ? 'día' : 'días'}`;
}

function row(pull, { mine = false } = {}) {
  const li = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'gh-item';
  button.title = `Abrir en GitHub · ${pull.repo} #${pull.number}`;
  if (mine) {
    const [label, state] = CHECKS[pull.checks] || CHECKS.none;
    const dot = document.createElement('span');
    dot.className = 'gh-dot';
    dot.dataset.state = state;
    dot.title = label;
    dot.setAttribute('aria-label', label);
    button.append(dot);
  }
  const text = document.createElement('span');
  text.className = 'gh-text';
  const title = document.createElement('strong');
  title.textContent = pull.draft ? `Borrador · ${pull.title}` : pull.title;
  const meta = document.createElement('small');
  meta.textContent = `${pull.repo} #${pull.number}${!mine && pull.author ? ` · ${pull.author}` : ''} · ${ago(pull.updatedAt)}`;
  text.append(title, meta);
  button.append(text);
  button.addEventListener('click', () => { void window.notch.plus.openGithub(pull.url); });
  li.append(button);
  return li;
}

function fill(list, empty, pulls, options) {
  list.replaceChildren(...pulls.map(pull => row(pull, options)));
  empty.hidden = pulls.length > 0;
}

export function statusText(view) {
  if (!view?.premium) return 'El panel de GitHub es parte de Michi Premium.';
  if (!view.hasToken) return 'Conecta GitHub en la Casa, en Funciones Premium, con un token de solo lectura.';
  if (view.phase === 'loading') return 'Leyendo GitHub…';
  if (view.phase === 'error') return view.error || 'No se pudo leer GitHub.';
  if (view.checkedAt) {
    const unread = Number.isInteger(view.unread) ? ` · ${view.unread} ${view.unread === 1 ? 'notificación' : 'notificaciones'} sin leer` : '';
    return `Actualizado ${ago(view.checkedAt)}${unread}`;
  }
  return '';
}

export function initGithubPanel(bindPanelDialog) {
  const dialog = $('github-panel');
  const trigger = $('github-open');
  const plus = window.notch?.plus;
  if (!dialog || !trigger || !plus?.github) return null;
  let view = null;

  function render(next) {
    if (next) view = next;
    if (!view) return;
    // El botón de arriba solo aparece cuando hay token y Premium.
    trigger.hidden = !(view.premium && view.hasToken);
    const pending = (view.reviews || []).length;
    const badge = $('github-count');
    badge.hidden = !pending;
    setText(badge, String(pending));
    setText($('github-user'), view.user?.login ? `@${view.user.login}` : '');
    fill($('gh-reviews'), $('gh-reviews-empty'), view.reviews || [], {});
    fill($('gh-mine'), $('gh-mine-empty'), view.mine || [], { mine: true });
    setText($('github-status'), statusText(view));
    dialog.dataset.phase = view.phase || 'off';
  }

  const modal = bindPanelDialog(dialog, trigger, () => {});
  trigger.hidden = true;
  trigger.addEventListener('click', () => {
    if (modal.open() && view?.checkedAt && Date.now() - view.checkedAt > 60_000) void plus.githubRefresh();
  });
  $('github-refresh').addEventListener('click', () => { void plus.githubRefresh(); });
  plus.onGithub(render);
  void plus.github().then(render).catch(() => {});
  return { open: () => modal.open(), available: () => Boolean(view?.premium && view?.hasToken) };
}
