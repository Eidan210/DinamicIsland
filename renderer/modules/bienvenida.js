// =============================================================================
//  renderer/modules/bienvenida.js — La primera vez que abres Michi
// -----------------------------------------------------------------------------
//  Tres pasos cortos dentro de la propia isla: cómo te llamas, en qué ciudad
//  estás (para el clima) y cómo se abre. Todo se puede saltar y sale una vez:
//  quien ya usaba Michi no la ve (main/config.js, `welcomeDone`).
//  Ajustes › General › «Bienvenida de Michi» la abre otra vez.
//  Con Premium, el tercer paso es el recorrido (recorrido.js): prepara la IA y
//  la prueba de verdad, en vez de la lista de atajos.
// =============================================================================

import { $ } from './utils.js';
import { state } from './state.js';
import { onPanelChange, claimPanelPopover, releasePanelPopover } from './panel.js';
import { followIsland } from './michi-lienzo.js';
import { prepareTour, startTour } from './recorrido.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;
const FIRST_LOOK_MS = 900; // deja ver la isla cerrada antes de abrirse
const SEEN_LOOK_MS = 450; // si la puso el instalador, ya se vio llegar
const CITY_WAIT_MS = 5000; // sin respuesta en este rato, se sigue: la ciudad se guarda sola cuando llegue
const LAST = 2;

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

let dialog = null;
let step = 0;
let wanted = false; // queda por enseñar: sale en cuanto se abra el panel
let busy = false;
let raf = 0;
let premium = false;

const save = (key, value) => window.notch.saveSetting(key, value).catch(() => {});

function paint() {
  const name = cleanName($('welcome-name').value);
  dialog.dataset.step = String(step);
  dialog.querySelectorAll('.welcome-step').forEach((section, index) => { section.hidden = index !== step; });
  dialog.querySelectorAll('.welcome-dots i').forEach((dot, index) => { dot.dataset.on = String(index === step); });
  $('welcome-place-title').textContent = name ? `Mucho gusto, ${name}` : '¿En qué ciudad estás?';
  $('welcome-done-title').textContent = name ? `Todo listo, ${name}` : 'Todo listo';
  $('welcome-skip').hidden = step === LAST;
  $('welcome-skip').textContent = step === 0 ? 'Saltar' : 'Ahora no';
  $('welcome-next').textContent = busy ? 'Buscando…' : step === LAST ? 'Empezar' : 'Seguir';
  $('welcome-next').disabled = busy;
}

function go(next) {
  if (next === LAST && premium) { intoTour(); return; }
  step = next;
  paint();
  const target = step === 0 ? $('welcome-name') : step === 1 ? $('welcome-city') : $('welcome-next');
  target.focus({ preventScroll: true });
}

function say(text) { $('welcome-note').textContent = text; }
const cityNote = () => `${cleanName($('welcome-name').value) ? '¿En qué ciudad estás? ' : ''}Es para el clima: solo se envía ese nombre, a Open-Meteo.`;

function pickPlace(places) {
  const box = $('welcome-places');
  box.replaceChildren(...places.map((place) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = place.where || place.name; // el nombre ya lo escribiste: lo que cambia es dónde está
    button.addEventListener('click', async () => { await window.notch.weather.setPlace(place).catch(() => {}); go(2); });
    return button;
  }));
  box.hidden = places.length === 0;
}

async function next() {
  if (busy) return;
  if (step === 0) {
    const name = cleanName($('welcome-name').value);
    if (name) void save('greetingName', name);
    say(cityNote());
    go(1);
    return;
  }
  if (step === LAST) { finish(); return; }
  const city = $('welcome-city').value.trim();
  if (!city) { skipCity(); return; }
  busy = true;
  paint();
  const result = await Promise.race([
    window.notch.weather.setCity(city).catch(() => null),
    new Promise((resolve) => { setTimeout(resolve, CITY_WAIT_MS, 'late'); }),
  ]);
  busy = false;
  if (!dialog.open || step !== 1) return; // la cerraste, o seguiste sin esperar
  paint();
  if (result === 'late') { go(2); return; }
  if (!result?.ok) {
    say(result?.reason === 'unknown' ? 'No encuentro esa ciudad. Prueba a escribirla de otra forma.' : 'Ahora no hay internet. Puedes ponerla después en Ajustes, en Widgets de Inicio.');
    $('welcome-city').select();
    return;
  }
  const same = choices(result.places);
  if (same.length > 1) {
    say('Hay más de una. ¿Cuál es la tuya?');
    pickPlace(same);
    $('welcome-places').firstElementChild.focus({ preventScroll: true });
  } else go(2);
}

function skipCity() {
  void save('weatherAsked', true); // ya se le preguntó: que no salga otro aviso pidiéndola
  go(2);
}

function close() {
  if (!dialog.open) return;
  cancelAnimationFrame(raf);
  dialog.close();
  releasePanelPopover(close);
}

/** Con Premium sigue el recorrido, en el mismo sitio: esta tarjeta se va cuando él ya la tapa. */
function intoTour() {
  wanted = false;
  void save('welcomeDone', true);
  startTour({ closeWelcome: close });
}

function finish() {
  wanted = false;
  void save('welcomeDone', true);
  close();
}

// Michi saluda: el mismo gatito de la isla, dibujado solo mientras se ve
function drawMichi(ms) {
  if (!dialog.open || !M?.H?.kitten) return;
  const canvas = $('welcome-michi');
  const still = document.documentElement.dataset.reduceMotion === 'true';
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  if (canvas.height !== Math.round(150 * ratio)) { canvas.width = canvas.height = Math.round(150 * ratio); }
  const ctx = canvas.getContext('2d');
  const t = ms / 1000;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, 150, 150);
  const wave = !still && t % 4 < 1.9;
  M.H.kitten(ctx, step === 1 ? 'sentado' : 'saludando', 75, 80 + (still ? 0 : Math.sin(t * 2.2) * 1.5), 92, 0, step === 1 ? { look: still ? 0 : Math.sin(t * 0.9) } : { tilt: wave ? Math.sin(t * 8) * 0.06 : 0 });
  if (!still) raf = requestAnimationFrame(drawMichi);
}

/** `growing`: la isla empieza a abrirse ahora mismo, y la bienvenida crece con ella (Inicio no llega a verse). */
function open({ growing = false } = {}) {
  if (!dialog || dialog.open || !state.isExpanded || document.querySelector('dialog[open]')) return;
  $('welcome-name').value = state.settings.greetingName || '';
  $('welcome-city').value = state.settings.weatherPlace || state.settings.weatherCity || '';
  say(cityNote());
  pickPlace([]);
  for (const [id, key] of [['welcome-key-open', 'shortcut'], ['welcome-key-ai', 'aiShortcut'], ['welcome-key-voice', 'voiceShortcut']]) {
    const caps = keyCaps(state.settings[key]);
    $(id).replaceChildren(...caps.map((text) => Object.assign(document.createElement('kbd'), { textContent: text })));
    $(id).closest('li').hidden = caps.length === 0;
  }
  // el buscador es Premium: sin él, el tercer consejo es el dictado
  const search = $('action-palette-open')?.hidden === false;
  $('welcome-tip-search').hidden = !search;
  if (search) $('welcome-key-voice').closest('li').hidden = true;
  busy = false;
  if (premium) prepareTour(); // saber si hay tarjeta gráfica tarda un poco
  claimPanelPopover(close);
  delete dialog.dataset.grows;
  dialog.showModal();
  if (growing) followIsland(dialog);
  go(0);
  raf = requestAnimationFrame(drawMichi);
}

/** ¿Toca enseñarla? Entonces sustituye al saludo de siempre. */
export function welcomePending() {
  return state.settings?.welcomeDone === false;
}

/** La primera vez: se ve la isla un momento y se abre sola. */
export function startWelcome({ seen = false } = {}) {
  wanted = true;
  setTimeout(() => { if (wanted && !state.isExpanded) window.notch.openWelcome(); else open(); }, seen ? SEEN_LOOK_MS : FIRST_LOOK_MS);
}

export function initWelcome() {
  dialog = $('welcome');
  if (!dialog) return;
  $('welcome-form').addEventListener('submit', (event) => { event.preventDefault(); void next(); });
  $('welcome-skip').addEventListener('click', () => { if (step > 0) skipCity(); else if (premium) intoTour(); else finish(); });
  $('welcome-city').addEventListener('input', () => { say(cityNote()); pickPlace([]); });
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(); }); // Esc: no insiste
  // la isla no debe leer estas teclas como suyas
  dialog.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); finish(); }
  });
  // cerraste el panel a medias: vuelve la próxima vez que lo abras
  onPanelChange((expanded) => { if (expanded && wanted) open({ growing: true }); });
  const learn = (edition) => { premium = edition === 'premium'; };
  void window.notch.getEdition?.().then(learn).catch(() => {});
  window.notch.onEditionChange?.(learn);
  window.notch.onShowWelcome?.(() => { wanted = true; if (state.isExpanded) open(); });
}
