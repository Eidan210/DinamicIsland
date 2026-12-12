// =============================================================================
//  renderer/modules/plus-panels.js — Premium · tanda B en la isla
// -----------------------------------------------------------------------------
//  Tres hojas que se abren desde Ctrl+K:
//    • Buscar en tu memoria (main/plus/recall.js): notas, reuniones, lo copiado
//      y la nota rápida; «Preguntar» deja que Qwen3 responda en tu equipo.
//    • Modo estudio (main/plus/study.js): tarjetas de repaso de tus apuntes y
//      repaso en cada descanso del Pomodoro.
//    • Tu día (main/plus/day.js): en qué apps se fue el tiempo hoy.
//  Y la hoja del traductor por selección (tanda C), que abre su atajo global.
//  Aquí solo se pinta; todo el texto se pone con textContent.
// =============================================================================

import { $, setText } from './utils.js';
import { state } from './state.js';
import { showTab } from './tabs.js';
import { openMemoryWorkspace } from './note.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Texto con las palabras buscadas resaltadas (<mark>), sin HTML. */
export function highlighted(text, terms) {
  const fragment = document.createDocumentFragment();
  const fold = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const source = String(text || '');
  const folded = fold(source);
  const usable = folded.length === source.length ? terms.filter(term => term.length >= 2) : [];
  let at = 0;
  while (at < source.length) {
    let next = -1;
    let length = 0;
    for (const term of usable) {
      const found = folded.indexOf(term, at);
      if (found !== -1 && (next === -1 || found < next)) { next = found; length = term.length; }
    }
    if (next === -1) { fragment.append(source.slice(at)); break; }
    if (next > at) fragment.append(source.slice(at, next));
    const mark = document.createElement('mark');
    mark.textContent = source.slice(next, next + length);
    fragment.append(mark);
    at = next + length;
  }
  return fragment;
}

function kindBadge(kind, label) {
  const badge = document.createElement('span');
  badge.className = 'plus-kind';
  badge.dataset.kind = kind;
  badge.textContent = label;
  return badge;
}

function openResult(result) {
  if (result.kind === 'note' || result.kind === 'meeting') openMemoryWorkspace(result.id);
  else if (result.kind === 'clip') { void window.notch.clipboard.copy(result.id); }
  else if (result.kind === 'quick') showTab('note');
}

// ---------------------------------------------------------------------------
//  Buscar en tu memoria
// ---------------------------------------------------------------------------
function initRecall(bindPanelDialog, trigger) {
  const dialog = $('recall-panel');
  const plus = window.notch?.plus;
  if (!dialog || !plus?.recall) return null;
  const form = $('recall-form');
  const input = $('recall-query');
  const askButton = $('recall-ask');
  const list = $('recall-results');
  const status = $('recall-status');
  const answer = $('recall-answer');
  let version = 0;
  let timer;
  let asking = false;
  let lastResults = [];

  const modal = bindPanelDialog(dialog, trigger, () => {
    version++;
    clearTimeout(timer);
    if (asking) plus.recallCancel();
    asking = false;
    input.value = '';
    list.replaceChildren();
    answer.hidden = true;
    setText(status, '');
  });

  function row(result, terms) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'gh-item';
    button.title = result.kind === 'clip' ? 'Copiar otra vez' : result.kind === 'quick' ? 'Abrir la nota rápida' : 'Abrir en Memoria';
    const text = document.createElement('span');
    text.className = 'gh-text';
    const title = document.createElement('strong');
    title.textContent = result.title;
    const snippet = document.createElement('small');
    snippet.append(highlighted(result.snippet, terms));
    text.append(title, snippet);
    button.append(kindBadge(result.kind, result.label), text);
    button.addEventListener('click', () => {
      modal.close();
      openResult(result);
    });
    li.append(button);
    return li;
  }

  async function search() {
    clearTimeout(timer);
    const current = ++version;
    const query = input.value.trim();
    const result = await plus.recall(query).catch(() => null);
    if (current !== version || !dialog.open) return;
    if (!result?.ok) { list.replaceChildren(); setText(status, result?.error || 'No pude buscar ahora.'); return; }
    lastResults = result.results;
    list.replaceChildren(...result.results.map(item => row(item, result.terms)));
    if (!result.total) setText(status, 'Aún no hay nada que buscar: tus notas, reuniones y lo que copies aparecerán aquí.');
    else if (query && !result.results.length) setText(status, 'No encontré nada con esas palabras.');
    else setText(status, query ? `${plural(result.results.length, 'resultado', 'resultados')} · todo se busca en este PC.`
      : `Busco en ${plural(result.total, 'elemento', 'elementos')}: notas, reuniones, lo copiado y la nota rápida.`);
  }

  async function ask() {
    const question = input.value.trim();
    if (!question || asking) return;
    asking = true;
    askButton.disabled = true;
    const current = version;
    answer.hidden = false;
    setText($('recall-answer-text'), 'Qwen3 está leyendo lo que encontró…');
    $('recall-sources').replaceChildren();
    const result = await plus.recallAsk(question).catch(() => null);
    asking = false;
    askButton.disabled = false;
    if (current !== version || !dialog.open) return;
    if (result?.error === 'cancelled') { answer.hidden = true; return; }
    if (!result?.ok) { setText($('recall-answer-text'), result?.error || 'No pude responder ahora.'); return; }
    setText($('recall-answer-text'), result.answer);
    $('recall-sources').replaceChildren(...(result.sources || []).map(source => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `[${source.n}] ${source.title}`;
      button.title = `${source.label} · abrir`;
      button.addEventListener('click', () => {
        const target = lastResults.find(item => item.kind === source.kind && item.id === source.id) || source;
        modal.close();
        openResult(target);
      });
      li.append(button);
      return li;
    }));
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(search, 140);
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    void ask();
  });

  return {
    open(query = '', { askNow = false } = {}) {
      if (!modal.open()) return false;
      input.value = query;
      void search();
      if (askNow && query) void ask();
      input.focus({ preventScroll: true });
      return true;
    },
  };
}

// ---------------------------------------------------------------------------
//  Modo estudio
// ---------------------------------------------------------------------------
function initStudy(bindPanelDialog, trigger) {
  const dialog = $('study-panel');
  const plus = window.notch?.plus;
  if (!dialog || !plus?.study) return null;
  const decksView = $('study-decks-view');
  const reviewView = $('study-review-view');
  const status = $('study-status');
  const select = $('study-note');
  const makeButton = $('study-make');
  let view = null;
  let review = null; // { id, title, cards, at, first, again }
  let pendingBreak = '';

  const modal = bindPanelDialog(dialog, trigger, () => {
    review = null;
    showDecks();
    setText(status, '');
  });

  function showDecks() {
    dialog.dataset.view = 'decks';
    decksView.hidden = false;
    reviewView.hidden = true;
  }

  function mini(label, onClick, { primary = false, title = '' } = {}) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'study-mini';
    if (primary) button.dataset.primary = '';
    button.textContent = label;
    if (title) button.title = title;
    button.addEventListener('click', onClick);
    return button;
  }

  function deckRow(deck) {
    const li = document.createElement('li');
    li.className = 'study-deck';
    const item = document.createElement('div');
    item.className = 'gh-item';
    const text = document.createElement('span');
    text.className = 'gh-text';
    const title = document.createElement('strong');
    title.textContent = deck.title;
    const meta = document.createElement('small');
    meta.textContent = `${plural(deck.total, 'tarjeta', 'tarjetas')} · ${deck.due ? `${deck.due} por repasar` : 'al día'}${deck.learned ? ` · ${deck.learned} aprendidas` : ''}`;
    text.append(title, meta);
    item.append(text);
    if (view?.active === deck.id) {
      const tag = document.createElement('span');
      tag.className = 'study-deck-tag';
      tag.textContent = 'Estudiando';
      item.append(tag);
    }
    const remove = mini('', async () => { await plus.studyRemove(deck.id).catch(() => null); void refresh(); }, { title: `Borrar «${deck.title}»` });
    remove.classList.add('study-remove');
    remove.setAttribute('aria-label', `Borrar el mazo ${deck.title}`);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-close');
    svg.append(use);
    remove.append(svg);
    const active = view?.active === deck.id;
    li.append(item,
      mini('Repasar', () => { void startReview(deck.id); }),
      mini(active ? 'Dejar' : 'Estudiar', async () => {
        const result = await plus.studyStart(active ? '' : deck.id).catch(() => null);
        if (result?.ok && !active) setText(status, `Focus en marcha con «${deck.title}». En cada descanso te enseño las tarjetas que tocan.`);
        else if (result?.ok) setText(status, 'Ya no repasaré en los descansos.');
        void refresh();
      }, { primary: !active, title: active ? 'Dejar de repasar en los descansos' : 'Arranca el Focus y repasa en cada descanso' }),
      remove);
    return li;
  }

  function render(next) {
    if (next) view = next;
    if (!view) return;
    $('study-decks').replaceChildren(...view.decks.map(deckRow));
    $('study-decks-empty').hidden = view.decks.length > 0;
    makeButton.disabled = Boolean(view.making) || !view.aiReady || !select.value;
    makeButton.textContent = view.making ? 'Preparando…' : 'Crear tarjetas';
    if (!view.aiReady && dialog.open && dialog.dataset.view === 'decks' && !status.textContent) {
      setText(status, 'Para crear tarjetas hace falta Qwen3: descárgalo en la Casa, en Funciones Premium.');
    }
  }

  async function refresh() {
    render(await plus.study().catch(() => null));
  }

  async function fillNotes() {
    const result = await window.notch.memory?.list('').catch(() => null);
    const notes = (result?.notes || []).filter(note => !note.error).slice(0, 80);
    const options = notes.map(note => {
      const option = document.createElement('option');
      option.value = note.id;
      option.textContent = note.title;
      return option;
    });
    if (!options.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'No hay notas en Memoria todavía';
      options.push(option);
    }
    select.replaceChildren(...options);
    render();
  }

  function showCard() {
    const card = review.cards[review.at];
    dialog.dataset.view = 'review';
    decksView.hidden = true;
    reviewView.hidden = false;
    setText($('study-progress'), `${review.early ? 'Repaso adelantado · ' : ''}Tarjeta ${review.at + 1} de ${review.cards.length} · ${review.title}`);
    setText($('study-q'), card.q);
    setText($('study-a'), card.a);
    $('study-a').hidden = true;
    $('study-show').hidden = false;
    $('study-again').hidden = true;
    $('study-knew').hidden = true;
    $('study-back').hidden = true;
    $('study-show').focus({ preventScroll: true });
  }

  function finish() {
    setText($('study-progress'), review.title);
    setText($('study-q'), '¡Repaso hecho!');
    setText($('study-a'), `${review.first} de ${review.total} a la primera. Las que fallaste vuelven antes.`);
    $('study-a').hidden = false;
    $('study-show').hidden = true;
    $('study-again').hidden = true;
    $('study-knew').hidden = true;
    $('study-back').hidden = false;
    $('study-back').focus({ preventScroll: true });
    void refresh();
  }

  async function startReview(id) {
    const result = await plus.studyReview(id).catch(() => null);
    if (!result?.ok || !result.cards.length) { setText(status, result?.error || 'Ese mazo no tiene tarjetas.'); return; }
    setText(status, '');
    review = { id: result.id, title: result.title, early: result.early, cards: result.cards, at: 0, first: 0, total: result.cards.length, failed: new Set() };
    showCard();
  }

  async function gradeCard(knew) {
    const card = review.cards[review.at];
    await plus.studyGrade(review.id, card.index, knew).catch(() => null);
    if (knew && !review.failed.has(card.index)) review.first++;
    if (!knew && !review.failed.has(card.index)) {
      review.failed.add(card.index);
      review.cards.push(card); // vuelve al final de este repaso
    }
    review.at++;
    if (review.at >= review.cards.length) finish();
    else showCard();
  }

  $('study-show').addEventListener('click', () => {
    $('study-a').hidden = false;
    $('study-show').hidden = true;
    $('study-again').hidden = false;
    $('study-knew').hidden = false;
    $('study-knew').focus({ preventScroll: true });
  });
  $('study-again').addEventListener('click', () => { void gradeCard(false); });
  $('study-knew').addEventListener('click', () => { void gradeCard(true); });
  $('study-back').addEventListener('click', () => { review = null; showDecks(); });
  select.addEventListener('change', () => render());
  makeButton.addEventListener('click', async () => {
    const noteId = select.value;
    if (!noteId) return;
    setText(status, 'Qwen3 está leyendo tus apuntes y preparando las tarjetas…');
    const result = await plus.studyMake(noteId).catch(() => null);
    if (result?.error === 'cancelled') { setText(status, ''); return; }
    setText(status, result?.ok
      ? `Listo: ${plural(result.deck.total, 'tarjeta', 'tarjetas')} de «${result.deck.title}»${result.truncated ? ' (la nota era larga: usé el principio)' : ''}.`
      : result?.error || 'No pude crear las tarjetas.');
    void refresh();
  });

  function openReviewIfReady() {
    if (!pendingBreak || !state.isExpanded || document.querySelector('dialog[open]')) return;
    const id = pendingBreak;
    pendingBreak = '';
    if (modal.open()) void startReview(id);
  }

  plus.onStudy?.(next => {
    render(next);
    if (next?.breakReview) {
      pendingBreak = next.breakReview;
      openReviewIfReady();
    }
  });
  window.notch.onExpandedChange?.(expanded => { if (expanded) setTimeout(openReviewIfReady, 380); });
  void refresh();

  return {
    open() {
      if (!modal.open()) return false;
      showDecks();
      setText(status, '');
      void refresh();
      void fillNotes();
      return true;
    },
    pending: () => Boolean(pendingBreak),
    reviewPending() {
      const id = pendingBreak;
      pendingBreak = '';
      if (id && modal.open()) void startReview(id);
    },
  };
}

// ---------------------------------------------------------------------------
//  Tu día
// ---------------------------------------------------------------------------
export function fillDay(view, { total, kinds, week, apps, empty }) {
  setText(total, view.total ? view.totalText : '0 min');
  kinds.replaceChildren(...view.kinds.slice(0, 2).map(kind => {
    const li = document.createElement('li');
    li.textContent = `${kind.label} ${kind.text}`;
    return li;
  }));
  const most = Math.max(1, ...view.week.map(day => day.ms));
  week.replaceChildren(...view.week.map((day, index) => {
    const li = document.createElement('li');
    if (index === view.week.length - 1) li.dataset.today = '';
    li.style.setProperty('--day-share', String(Math.round((day.ms / most) * 100) / 100));
    li.title = `${day.date}`;
    const bar = document.createElement('i');
    const letter = document.createElement('small');
    letter.textContent = day.letter;
    li.append(bar, letter);
    return li;
  }));
  const top = Math.max(1, ...view.apps.map(app => app.ms));
  apps.replaceChildren(...view.apps.slice(0, 4).map(app => {
    const li = document.createElement('li');
    li.className = 'day-app';
    li.style.setProperty('--day-share', String(Math.round((app.ms / top) * 100) / 100));
    const name = document.createElement('strong');
    name.textContent = app.label;
    const time = document.createElement('span');
    time.textContent = app.text;
    li.append(name, time, document.createElement('i'));
    return li;
  }));
  if (empty) empty.hidden = view.apps.length > 0;
}

function initDay(bindPanelDialog, trigger) {
  const dialog = $('day-panel');
  const plus = window.notch?.plus;
  if (!dialog || !plus?.day) return null;
  const modal = bindPanelDialog(dialog, trigger, () => {});

  async function refresh() {
    const view = await plus.day().catch(() => null);
    if (!view || !dialog.open) return;
    fillDay(view, { total: $('day-total'), kinds: $('day-kinds'), week: $('day-week'), apps: $('day-apps'), empty: $('day-empty') });
    if (dialog.dataset.view === 'timeline') return; // la línea de tiempo escribe su propia nota
    setText($('day-status'), !view.premium ? 'Tu día es parte de Michi Premium.'
      : !view.enabled ? 'El historial está apagado. Enciéndelo en la Casa, en Funciones Premium.'
        : 'Solo cuento el nombre de la app mientras usas el PC. Se queda en este equipo.');
  }

  plus.onDay?.(() => { if (dialog.open) void refresh(); });
  return {
    open() {
      if (!modal.open()) return false;
      void refresh();
      return true;
    },
  };
}

// ---------------------------------------------------------------------------
//  Tanda C · traductor por selección (main/plus/translate-sel.js)
// ---------------------------------------------------------------------------
const LANGUAGE_LABELS = { es: 'Español', en: 'Inglés', pt: 'Portugués', fr: 'Francés', de: 'Alemán', it: 'Italiano', ja: 'Japonés', ko: 'Coreano', zh: 'Chino' };

function initTranslate(bindPanelDialog, trigger) {
  const dialog = $('tsel-panel');
  const plus = window.notch?.plus;
  if (!dialog || !plus?.translateSel) return null;
  const from = $('tsel-from');
  const to = $('tsel-to');
  const original = $('tsel-original');
  const translation = $('tsel-translation');
  const copy = $('tsel-copy');
  const replace = $('tsel-replace');
  const status = $('tsel-status');
  let view = { phase: 'idle' };
  let waiting = false;
  const modal = bindPanelDialog(dialog, trigger, () => {
    waiting = false;
    plus.translateSelClose?.();
  });

  function render() {
    const done = view.phase === 'done';
    setText(from, view.fromLabel || (view.phase === 'translating' ? 'Detectando' : 'Texto'));
    if (view.to && LANGUAGE_LABELS[view.to]) to.value = view.to;
    setText(original, view.original || '');
    translation.dataset.pending = String(!done);
    setText(translation, done ? view.translation : view.phase === 'error' ? '' : 'Traduciendo…');
    copy.disabled = !done;
    replace.disabled = !done;
    const notes = [];
    if (view.phase === 'error') notes.push(view.error || 'No se pudo traducir el texto.');
    if (done && view.providerLabel) notes.push(`Traducido con ${view.providerLabel}`);
    if (view.cut) notes.push('Solo los primeros 800 caracteres');
    setText(status, notes.join(' · '));
  }

  function show() {
    if (dialog.open) return;
    if (state.isExpanded && modal.open()) {
      waiting = false;
      return;
    }
    waiting = true;
  }

  plus.onTranslateSel?.(next => {
    if (!next || next.phase === 'idle') return;
    view = next;
    render();
    show();
  });
  window.notch.onExpandedChange?.(expanded => {
    if (!expanded) {
      if (dialog.open) modal.close();
      return;
    }
    if (waiting) setTimeout(show, 380);
  });

  to.addEventListener('change', () => {
    view = { ...view, phase: 'translating', to: to.value, fromLabel: view.fromLabel };
    render();
    plus.translateSelTarget(to.value).catch(() => {});
  });
  copy.addEventListener('click', async () => {
    const result = await plus.translateSelCopy().catch(() => null);
    setText(status, result?.ok ? 'Traducción copiada.' : 'No se pudo copiar.');
  });
  replace.addEventListener('click', async () => {
    replace.disabled = true;
    setText(status, 'Pegando la traducción…');
    const result = await plus.translateSelReplace().catch(() => null);
    if (!result?.ok) {
      replace.disabled = false;
      setText(status, result?.error || 'No se pudo reemplazar el texto.');
    }
  });
  return { show, render: next => { view = next; render(); } };
}

export function initPlusPanels(bindPanelDialog) {
  // Las hojas se abren desde Ctrl+K: el «disparador» es el botón de la paleta.
  const trigger = $('action-palette-open');
  if (!trigger) return {};
  const keep = trigger.hidden;
  const panels = {
    recall: initRecall(bindPanelDialog, trigger),
    study: initStudy(bindPanelDialog, trigger),
    day: initDay(bindPanelDialog, trigger),
    translate: initTranslate(bindPanelDialog, trigger),
  };
  trigger.hidden = keep; // bindPanelDialog lo enseña; aquí no le toca decidir
  // Las filas de Ctrl+K solo salen con Premium (el proceso principal lo comprueba igualmente).
  let premium = false;
  window.notch.plus?.study?.().then(view => { premium = Boolean(view?.premium); }).catch(() => {});
  window.notch.plus?.onStudy?.(view => { if (view) premium = Boolean(view.premium); });
  panels.available = () => premium;
  return panels;
}
