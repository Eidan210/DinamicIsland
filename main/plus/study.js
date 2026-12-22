// =============================================================================
//  main/plus/study.js — Modo estudio (Premium)
// -----------------------------------------------------------------------------
//  Pomodoro + tarjetas de repaso. Eliges una nota de Memoria, Qwen3 (en tu
//  equipo) saca las tarjetas y se guardan en estudio.json. Al empezar a
//  estudiar arranca el Focus; en cada descanso Michi abre el repaso de las
//  tarjetas que tocan. La lógica, en study-core.js.
// =============================================================================

'use strict';

const core = require('./study-core');

let deps = null;
function defaultDeps() {
  const fs = require('node:fs');
  const path = require('node:path');
  const { app } = require('electron');
  const file = () => path.join(app.getPath('userData'), 'estudio.json');
  return {
    now: () => Date.now(),
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    read: () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; } },
    write: (data) => {
      const target = file();
      const temporary = `${target}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(temporary, target);
    },
    readNote: (id) => require('../memory-vault').getNotchVault().read(id),
    localAi: () => require('../local-ai').getLocalAi(),
    startFocus: () => {
      const pomodoro = require('../pomodoro');
      if (pomodoro.getPomodoroState().status !== 'running') pomodoro.startPomodoro();
    },
    onBreak: (fn) => require('../pomodoro').onPomodoroPhase((phase) => { if (phase === 'break') fn(); }),
    addNotice: require('../notices').addNotice,
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
    newId: () => require('node:crypto').randomUUID().slice(0, 12),
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let store = null;
let making = null; // { noteId, controller }
let listening = false;

function load() {
  if (!store) store = core.cleanStore(d().read());
  return store;
}

function save() {
  try { d().write(store); } catch { }
}

const findDeck = (id) => load().decks.find(deck => deck.id === String(id || ''));

function describe() {
  const now = d().now();
  let aiReady = false;
  try { aiReady = Boolean(d().localAi().textReady()); } catch { }
  return {
    premium: d().premium(),
    aiReady,
    making: making?.noteId || '',
    active: load().active,
    decks: load().decks.map(deck => ({ id: deck.id, noteId: deck.noteId, title: deck.title, ...core.deckStats(deck, now) })),
  };
}

function broadcast(extra = {}) {
  d().send('plus:study', { ...describe(), ...extra });
}

/** Saca las tarjetas de una nota con Qwen3 y guarda el mazo (sustituye al de la misma nota). */
async function makeDeck(noteId) {
  if (!d().premium()) return { ok: false, error: 'El modo estudio es parte de Michi Premium.' };
  if (making) return { ok: false, error: 'Ya estoy preparando unas tarjetas. Espera un momento.' };
  const id = typeof noteId === 'string' ? noteId.slice(0, 200) : '';
  const ai = d().localAi();
  if (!ai.textReady()) return { ok: false, error: 'Para sacar las tarjetas hace falta Qwen3: descárgalo en la Casa, en Funciones Premium.' };
  const note = await d().readNote(id);
  if (!note || note.error || !note.text?.trim()) return { ok: false, error: 'No pude leer esa nota de Memoria.' };
  let request;
  try { request = core.buildCardsRequest(note.title, note.text); } catch (error) { return { ok: false, error: error.message }; }
  const controller = new AbortController();
  making = { noteId: id, controller };
  broadcast();
  try {
    const raw = await ai.complete(request.messages, controller.signal, { maxTokens: request.maxTokens, temperature: 0.3, keepWarmMs: 90_000 });
    if (controller.signal.aborted) return { ok: false, error: 'cancelled' };
    const cards = core.parseCards(raw);
    if (cards.length < 2) return { ok: false, error: 'Qwen3 no devolvió tarjetas que se puedan usar. Prueba otra vez o con una nota más larga.' };
    const decks = load().decks.filter(deck => deck.noteId !== id);
    const deck = core.newDeck({ id: d().newId(), noteId: id, title: note.title, cards, now: d().now() });
    store.decks = [deck, ...decks].slice(0, core.MAX_DECKS);
    if (!store.decks.some(other => other.id === store.active)) store.active = '';
    save();
    return { ok: true, deck: { id: deck.id, title: deck.title, ...core.deckStats(deck, d().now()) }, truncated: request.truncated };
  } catch (error) {
    return { ok: false, error: controller.signal.aborted ? 'cancelled' : error?.message || 'El modelo local no pudo responder.' };
  } finally {
    making = null;
    broadcast();
  }
}

function cancelMake() {
  making?.controller.abort();
}

/** Las tarjetas que tocan. Si no toca ninguna, las de caja más baja (repaso adelantado). */
function review(deckId) {
  const deck = findDeck(deckId);
  if (!deck) return { ok: false, error: 'Ese mazo ya no existe.' };
  const now = d().now();
  let cards = core.dueCards(deck, now);
  const early = cards.length === 0;
  if (early) cards = core.dueCards(deck, Infinity);
  return { ok: true, id: deck.id, title: deck.title, early, cards: cards.map(({ q, a, box, index }) => ({ q, a, box, index })) };
}

function grade(deckId, index, knew) {
  const deck = findDeck(deckId);
  const card = deck?.cards[Number(index)];
  if (!card) return { ok: false };
  deck.cards[Number(index)] = core.grade(card, knew === true, d().now());
  save();
  return { ok: true, box: deck.cards[Number(index)].box, stats: core.deckStats(deck, d().now()) };
}

function removeDeck(deckId) {
  const before = load().decks.length;
  store.decks = store.decks.filter(deck => deck.id !== String(deckId || ''));
  if (store.active === String(deckId || '')) store.active = '';
  if (store.decks.length !== before) { save(); broadcast(); }
  return { ok: true };
}

/** Empieza a estudiar: este mazo queda activo y arranca el Focus. '' lo deja. */
function startStudy(deckId) {
  if (!d().premium()) return { ok: false, error: 'El modo estudio es parte de Michi Premium.' };
  const id = String(deckId || '');
  if (id && !findDeck(id)) return { ok: false, error: 'Ese mazo ya no existe.' };
  load().active = id;
  save();
  if (id) d().startFocus();
  broadcast();
  return { ok: true, active: id };
}

/** Empezó un descanso: si estudias, toca repasar. */
function onBreak() {
  if (!d().premium()) return;
  const deck = findDeck(load().active);
  if (!deck) return;
  const due = core.dueCards(deck, d().now()).length;
  d().addNotice({
    key: 'plus:study', kind: 'pomodoro', tone: 'info', variant: 'notch-drop', alert: true,
    title: 'Descanso · repaso',
    text: due ? `${due === 1 ? 'Toca 1 tarjeta' : `Tocan ${Math.min(due, core.PER_BREAK)} tarjetas`} de «${deck.title}». Abre la isla para repasar.`
      : `Ya repasaste «${deck.title}». Si quieres, adelanta un repaso desde la isla.`,
  });
  broadcast({ breakReview: deck.id });
}

function startStudyMode() {
  if (listening) return;
  listening = true;
  d().onBreak(onBreak);
}

function configureForTests(next) {
  deps = next;
  store = null;
  making = null;
  listening = false;
}

module.exports = { describe, makeDeck, cancelMake, review, grade, removeDeck, startStudy, startStudyMode, configureForTests, _internal: { onBreak } };
