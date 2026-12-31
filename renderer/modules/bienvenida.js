// =============================================================================
//  renderer/modules/bienvenida.js — La primera vez que abres Michi
// -----------------------------------------------------------------------------
//  Dentro de la propia isla, en el mundo de Michi (michi-tarjeta.js): se presenta,
//  te pregunta cómo te llamas y en qué ciudad estás (para el clima) y termina con
//  tus atajos. Todo se puede saltar y sale una vez: quien ya usaba Michi no la ve
//  (main/config.js, `welcomeDone`). Ajustes › General › «Bienvenida de Michi» la
//  abre otra vez. Con Premium, el final es el recorrido (recorrido.js): prepara la
//  IA y la prueba de verdad.
//  Lo que se ve lo dibuja bienvenida-dibujo.js; los campos y los botones son de
//  verdad y van encima, transparentes.
// =============================================================================

import { $ } from './utils.js';
import { state } from './state.js';
import { onPanelChange, claimPanelPopover, releasePanelPopover } from './panel.js';
import { justChanged, leaveStage, now, repaint, setStage, still, takeStage, town } from './michi-tarjeta.js';
import { sm } from './michi-mundo.js';
import { prepareTour, startTour } from './recorrido.js';

const FIRST_LOOK_MS = 900; // deja ver la isla cerrada antes de abrirse
const SEEN_LOOK_MS = 450; // si la puso el instalador, ya se vio llegar
const CITY_WAIT_MS = 5000; // sin respuesta en este rato, se sigue: la ciudad se guarda sola cuando llegue
const TYPING_MS = 700; // dejaste de escribir: Michi busca la ciudad
const SHOW_CITY_MS = 1300; // si la buscó al darle a «Seguir», se deja ver antes de pasar
const PRESS_MS = 240;
const STEPS = ['hola', 'nombre', 'ciudad', 'fin'];
const LAST = 3;

/** «Control+Alt+T» → ['Ctrl', 'Alt', 'T'] */
export function keyCaps(accelerator) {
  return String(accelerator || '').split('+').filter(Boolean).map((key) => ({ Control: 'Ctrl', CommandOrControl: 'Ctrl', Super: 'Win', Shift: 'Mayús' }[key] || key));
}

/** El nombre tal como lo guarda Ajustes: una línea, sin símbolos raros y como mucho 24 letras. */
export function cleanName(text) {
  return String(text || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
}

/** Hasta tres sitios que se llaman igual («Santiago, Chile», «Santiago, España»…). */
export function choices(places) {
  const seen = new Set();
  return (Array.isArray(places) ? places : []).filter((place) => {
    const label = [place?.name, place?.where].filter(Boolean).join(', ');
    if (!place?.name || seen.has(label)) return false;
    seen.add(label);
    return true;
  }).slice(0, 3);
}

/** Desde cuándo se ve cada letra: las que ya estaban siguen quietas y solo las nuevas saltan. */
export function letterTimes(before, after, times, at) {
  const [a, b] = [[...before], [...after]];
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  return b.map((_, i) => (i < head ? times[i] : i >= b.length - tail ? times[a.length - (b.length - i)] : at) ?? at);
}

/** «Buenas tardes» (el mismo saludo que da la isla al arrancar). */
export function helloAt(hour) { return hour < 5 || hour >= 20 ? 'Buenas noches' : hour < 12 ? 'Buenos días' : 'Buenas tardes'; }

/** Las próximas horas, con la hora como la usas tú y de noche o de día. */
export function hoursOf(weather, hour12) {
  return (weather?.hours || []).slice(0, 3).map((o) => {
    const h = Number(o.hour);
    return { ...o, hour: hour12 ? `${h % 12 || 12} ${h < 12 ? 'a. m.' : 'p. m.'}` : o.hour, night: h < 6 || h >= 18 };
  });
}

let dialog = null, layer = null, live = null, nameInput = null, cityInput = null;
let card = null; // lo que el escenario necesita de aquí (michi-tarjeta.js)
let step = 0;
let wanted = false; // queda por enseñar: sale en cuanto se abra el panel
let premium = false;
let letters = { text: '', at: [], from: 0, line: 0, lineAt: -9 };
let hover = '', pressId = '', pressAt = -9;
let weather = null; // el clima de verdad, si ya tenías ciudad
// la ciudad que se está mirando: '' | 'busy' | 'found' | 'many' | 'unknown' | 'offline'
const NO_CITY = { state: '', at: 0, place: null, places: [], pick: 0, weather: null, query: '' };
let city = NO_CITY, wait = false, typing = 0, asked = 0;

const save = (key, value) => window.notch.saveSetting(key, value).catch(() => {});
const who = () => cleanName(nameInput.value);
const savedCity = () => state.settings.weatherPlace || state.settings.weatherCity || '';

// --- Lo que se dibuja ---
const field = (input) => ({ text: input.value, start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0, focused: document.activeElement === input, scroll: input.scrollLeft });

function frame(t) {
  const k = still() ? 1 : sm((t - letters.lineAt) / 0.35), hour = new Date().getHours();
  return {
    still: still(), hover, premium, who: who(), hello: helloAt(hour), weather,
    pressed: (id) => { const q = now() - pressAt; return still() || id !== pressId || q < 0 || q > PRESS_MS / 1000 ? 0 : Math.sin(q / (PRESS_MS / 1000) * Math.PI); },
    name: { ...field(nameInput), at: letters.at, line: letters.from + (letters.line - letters.from) * k },
    city: { ...city, ...field(cityInput), wait },
    shortcuts: [['Abrirme', keyCaps(state.settings.shortcut), 'cat'], ['Preguntar', keyCaps(state.settings.aiShortcut), 'ai'], ['Dictar', keyCaps(state.settings.voiceShortcut), 'mic'], ['Ajustes', ['Clic derecho'], 'set']].filter(([, keys]) => keys.length),
  };
}

function say(text) { if (live.textContent !== text) live.textContent = text; }

function nameChanged(at = now()) {
  const text = nameInput.value, line = sm(text.length / 5), k = sm((now() - letters.lineAt) / 0.35);
  letters = { text, at: letterTimes(letters.text, text, letters.at, at), from: letters.from + (letters.line - letters.from) * k, line, lineAt: now() };
  repaint();
}

// --- Los pasos ---
function go(next) {
  if (next === LAST && premium) { intoTour(); return; }
  step = next;
  dialog.dataset.step = String(step);
  setStage(STEPS[step]);
  nameInput.hidden = step !== 1;
  cityInput.hidden = step !== 2;
  focusMain();
  if (step === 2) enterCity();
  say([`Hola, soy Michi. Vivo aquí arriba, en tu pantalla.`, '¿Cómo te llamas?', `${who() ? `Mucho gusto, ${who()}. ` : ''}¿En qué ciudad estás? Es para el clima: solo se envía ese nombre, a Open-Meteo.`, `Listo${who() ? `, ${who()}` : ''}. Aquí arriba estoy si me necesitas.`][step]);
  repaint();
}

const focusMain = () => (step === 1 ? nameInput : step === 2 ? cityInput : layer.querySelector('[data-main]') || dialog).focus({ preventScroll: true });

async function next() {
  if (wait) return;
  if (step === 0) { go(1); return; }
  if (step === 1) {
    const name = who();
    if (name) void save('greetingName', name);
    go(2);
    return;
  }
  if (step === LAST) { finish({ close: true }); return; }
  const text = cityInput.value.trim();
  if (!text) { skipCity(); return; }
  if (!['found', 'many'].includes(city.state) || city.query !== text) {
    wait = true;
    repaint();
    const result = await look(text, { asked: true });
    wait = false;
    if (!dialog.open || step !== 2) return; // la cerraste, o seguiste sin esperar
    repaint();
    if (result === 'late') { void window.notch.weather.setCity(text).catch(() => {}); go(LAST); return; }
    if (city.state !== 'found') { if (city.state !== 'many') cityInput.select(); return; }
    keepPlace();
    setTimeout(() => { if (dialog.open && step === 2) go(LAST); }, SHOW_CITY_MS);
    return;
  }
  keepPlace();
  go(LAST);
}

/** Se guarda al seguir, no mientras escribes. La que ya tenías no se toca: puede haber otras con su nombre. */
function keepPlace() {
  const place = city.places[city.pick];
  if (place && !place.saved) void window.notch.weather.setPlace(place).catch(() => {});
}

function skipCity() {
  void save('weatherAsked', true); // ya se le preguntó: que no salga otro aviso pidiéndola
  go(LAST);
}

// --- La ciudad ---
function enterCity() {
  const { settings } = state;
  if (!cityInput.value || city.state) return;
  if (cityInput.value === settings.weatherPlace && Number.isFinite(settings.weatherLat)) void look(cityInput.value, { place: { name: settings.weatherPlace, lat: settings.weatherLat, lon: settings.weatherLon, saved: true } });
  else void look(cityInput.value.trim());
}

/** Busca la ciudad y su clima sin guardarla. Mientras escribes, un «no la encuentro» se calla: aún no terminas. */
async function look(text, { asked: loud = false, place = null } = {}) {
  clearTimeout(typing);
  const turn = asked += 1;
  city = { ...NO_CITY, state: 'busy', query: text };
  repaint();
  const result = await Promise.race([
    window.notch.weather.peek(place || text).catch(() => ({ ok: false, reason: 'offline' })),
    new Promise((resolve) => { setTimeout(resolve, CITY_WAIT_MS, 'late'); }),
  ]);
  if (turn !== asked) return 'old';
  if (result === 'late' || !result?.ok) {
    const problem = result === 'late' ? '' : result?.reason === 'unknown' ? 'unknown' : 'offline';
    city = { ...NO_CITY, state: loud ? problem : '', query: loud ? text : '' };
    if (loud && problem) say(problem === 'unknown' ? 'No encuentro esa ciudad. Prueba a escribirla de otra forma.' : 'Ahora no hay internet. Puedes ponerla después en Ajustes, en Widgets de Inicio.');
    repaint();
    return result;
  }
  const places = place ? [place] : choices(result.places);
  city = { state: places.length > 1 ? 'many' : 'found', at: now(), place: places[0], places, pick: 0, weather: toCard(result.weather), query: text };
  town.at ??= now();
  if (city.state === 'many') say('Hay más de una. ¿Cuál es la tuya?');
  else if (city.weather) say(`${text}: ${city.weather.temp} grados, ${city.weather.label}.`);
  repaint();
  return result;
}

const toCard = (w) => (w ? { ...w, hours: hoursOf(w, state.settings.hour12 === true) } : null);

async function pickPlace(index) {
  const place = city.places[index];
  if (!place || city.pick === index) return;
  city = { ...city, pick: index, place, weather: null };
  const turn = asked += 1;
  repaint();
  const result = await window.notch.weather.peek(place).catch(() => null);
  if (turn !== asked) return;
  city = { ...city, weather: toCard(result?.weather) };
  repaint();
}

function cityChanged() {
  clearTimeout(typing);
  asked += 1; // lo que venía en camino ya no vale
  city = NO_CITY;
  const text = cityInput.value.trim();
  if (text.length >= 3) typing = setTimeout(() => { if (dialog.open && step === 2 && !wait) void look(text); }, TYPING_MS);
  repaint();
}

// --- Abrir y cerrar ---
function press(id) {
  if (justChanged()) return; // un doble clic no se salta un paso
  pressId = id;
  pressAt = now();
  repaint();
  if (id.startsWith('place:')) { void pickPlace(Number(id.slice(6))); return; }
  // que se vea hundirse el botón
  setTimeout(() => { if (!dialog.open) return; if (id !== 'later') void next(); else if (step === 2) skipCity(); else if (premium) intoTour(); else finish(); }, 90);
}

function close() {
  if (!dialog.open) return;
  clearTimeout(typing);
  dialog.close();
  releasePanelPopover(close);
  if (!wanted) leaveStage(card);
}

/** Con Premium sigue el recorrido en el mismo escenario: Michi camina hasta el paso siguiente. */
function intoTour() {
  wanted = false;
  void save('welcomeDone', true);
  startTour({ closeWelcome: close });
}

/** `close`: desde «Empezar», la isla vuelve a su sitio. Si la saltas, queda el panel abierto. */
function finish({ close: toRest = false } = {}) {
  wanted = false;
  void save('welcomeDone', true);
  if (toRest) window.notch.collapse(); else close();
}

function open() {
  if (!dialog || dialog.open || !state.isExpanded || document.querySelector('dialog[open]')) return;
  nameInput.value = state.settings.greetingName || '';
  cityInput.value = savedCity();
  letters = { text: nameInput.value, at: [...nameInput.value].map(() => -9), from: 0, line: sm(nameInput.value.length / 5), lineAt: -9 };
  city = NO_CITY;
  wait = false;
  weather = null;
  town.at = null;
  asked += 1;
  if (savedCity()) void window.notch.weather.get().then((w) => { if (w?.enabled && !w.error) weather = w; }).catch(() => {});
  if (premium) prepareTour(); // saber si hay tarjeta gráfica tarda un poco
  claimPanelPopover(close);
  layer.replaceChildren();
  dialog.showModal();
  takeStage(card);
  go(0);
  setStage('hola', { fresh: true, delay: 0.12 });
}

/** ¿Toca enseñarla? Entonces sustituye al saludo de siempre. */
export function welcomePending() {
  return state.settings?.welcomeDone === false;
}

/** La primera vez: se ve la isla un momento y se abre sola. */
export function startWelcome({ seen = false } = {}) {
  want();
  setTimeout(() => { if (wanted && !state.isExpanded) window.notch.openWelcome(); else open(); }, seen ? SEEN_LOOK_MS : FIRST_LOOK_MS);
}

/** Se pide el escenario ya: la isla se abre directamente con ella. */
function want() {
  wanted = true;
  setStage('hola', { fresh: true, delay: 0.12 });
  if (!state.isExpanded) takeStage(card);
}

export function initWelcome() {
  dialog = $('welcome');
  if (!dialog) return;
  [layer, live, nameInput, cityInput] = ['welcome-buttons', 'welcome-live', 'welcome-name', 'welcome-city'].map($);
  card = { dialog, layer, frame, focusMain, fields: { nombre: nameInput, ciudad: cityInput } };
  $('welcome-form').addEventListener('submit', (event) => { event.preventDefault(); void next(); });
  nameInput.addEventListener('input', () => nameChanged());
  cityInput.addEventListener('input', cityChanged);
  document.addEventListener('selectionchange', () => { if (dialog.open) repaint(); });
  layer.addEventListener('click', (event) => { const id = event.target.closest('button')?.dataset.id; if (id) press(id); });
  layer.addEventListener('pointerover', (event) => { hover = event.target.closest('button')?.dataset.id || ''; repaint(); });
  layer.addEventListener('pointerout', () => { hover = ''; repaint(); });
  document.addEventListener('pointerleave', () => { if (hover) { hover = ''; repaint(); } });
  dialog.addEventListener('pointerdown', () => { delete dialog.dataset.tabbing; });
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(); }); // Esc: no insiste
  // la isla no debe leer estas teclas como suyas
  dialog.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); finish(); return; }
    if (event.key === 'Tab') dialog.dataset.tabbing = 'true'; // el aro del foco, solo si vas con el teclado
    if (event.key === 'Enter' && (event.target === nameInput || event.target === cityInput)) { event.preventDefault(); if (!event.repeat) press('go'); }
  });
  // cerraste el panel a medias: vuelve la próxima vez que lo abras
  onPanelChange((expanded) => { if (expanded && wanted) open(); });
  const learn = (edition) => { premium = edition === 'premium'; };
  void window.notch.getEdition?.().then(learn).catch(() => {});
  window.notch.onEditionChange?.(learn);
  window.notch.onShowWelcome?.(() => { want(); if (state.isExpanded) open(); });
}
