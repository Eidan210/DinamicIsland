// =============================================================================
//  renderer/modules/michi-actividades.js — Las actividades de la isla dibujada
// -----------------------------------------------------------------------------
//  Descargas, copias, comandos, la próxima reunión y los temporizadores: qué
//  forma toca, con qué datos se dibuja y qué hace cada botón. El dibujo está en
//  vendor/michi-isla.js («actividad», «reunion», «cuenta»… y sus formas abiertas)
//  y el bucle, el puntero y los clics, en michi-lienzo.js. Aquí no se pinta nada.
//
//  Cada actividad tiene su forma cerrada y, al dejar el puntero encima, la
//  abierta con los detalles y sus botones.
// =============================================================================

import { state } from './state.js';
import { drawData, finishData } from './plus-live.js';
import { meetingData } from './plus-meeting.js';
import { countData, timerAction } from './timers.js';
import { BEAT } from './timbre.js';

/** Actividad (island.js: getActivities) → su forma cerrada. */
const CLOSED = { meeting: 'reunion', pomodoro: 'temporizador', timer: 'cuenta', terminal: 'actividad', download: 'actividad' };

/** Forma cerrada → la que se abre al dejar el puntero encima. */
const OPENS = { reunion: 'reunionAbierta', temporizador: 'focoVivo', cuenta: 'cuentaAbierta', actividad: 'actividadAbierta' };

/** Las formas abiertas: mientras se ven, la isla no está en reposo. */
export const OPEN_SHAPES = new Set(Object.values(OPENS));

/** Las que entran pieza a pieza: el dibujo necesita saber cuánto llevan en pantalla. */
const ENTERING = new Set([...OPEN_SHAPES, 'actividadLista', 'cuentaFin', 'cuentaAviso']);
export const enters = (proto) => ENTERING.has(proto);

const $ = (id) => document.getElementById(id);

/** ¿Se abre al pasar el puntero? (la que ya se abrió sola se queda abierta mientras lo tengas encima) */
export function canOpen(proto) {
  return Boolean(OPENS[proto]) || OPEN_SHAPES.has(proto);
}

/** El dibujo de una actividad: cerrada, o abierta si tienes el puntero encima (o si se abrió sola: una reunión que empieza). */
export function pickActivity(kind, open, now = Date.now()) {
  const closed = CLOSED[kind];
  const alone = kind === 'meeting' && now < state.meetingOpenUntil;
  return closed ? ((open || alone) && OPENS[closed]) || closed : '';
}

/** El dibujo de un aviso de actividad: «En marcha», «Descarga lista», «Compilar falló», «Temporizador de 10 min». */
export function pickAlert(alertEl) {
  // la confirmación; «el equipo estaba dormido» es un aviso normal
  if (alertEl?.dataset.kind === 'timer') return alertEl.dataset.mode === 'note' ? 'cuentaAviso' : '';
  if (alertEl?.dataset.kind !== 'live') return '';
  if (alertEl.dataset.tone === 'info') return 'actividadAbierta';
  return alertEl.dataset.tone === 'success' || alertEl.dataset.tone === 'danger' ? 'actividadLista' : '';
}

// -----------------------------------------------------------------------------
//  Descargas, copias y comandos
// -----------------------------------------------------------------------------

/** La actividad que se está viendo: la del aviso o la que manda en la isla. */
function liveItem() {
  if (state.shape === 'alert') return state.liveItems.find((item) => `live:${item.id}` === state.alertKey) || null;
  return document.getElementById('island')?.dataset.activity === 'download' ? state.download : state.terminal;
}

function alertButtons() {
  return [...document.querySelectorAll('#alert-actions .alert-action')];
}

/** Los botones del aviso, como los dibuja la isla: «Abrir» en blanco y «Mostrar» como una carpeta. */
export function alertLook(buttons, ok) {
  if (!buttons.length) return ok ? [] : [{ id: 'panel', label: 'Ver' }];
  return buttons.map((button, i) => ({
    id: `aviso:${i}`,
    label: button.label,
    main: ok && i === 0,
    icon: i > 0 && button.type === 'show-file' && button.label === 'Mostrar',
  }));
}

function feedLive(proto, d, now) {
  const item = liveItem();
  const title = $('alert-title')?.textContent || '';
  const text = $('alert-body')?.textContent || '';
  if (proto === 'actividadLista') {
    const ok = $('alert')?.dataset.tone !== 'danger';
    const buttons = alertLook(alertButtons().map((el) => ({ type: el.dataset.action, label: el.textContent })), ok);
    d.fin = finishData(item, { ok, title, text, buttons });
    return;
  }
  // el aviso «En marcha» puede llegar sin su actividad (por ejemplo, con la terminal apagada en los ajustes)
  d.act = drawData(item, now) || (state.shape === 'alert' ? { kind: 'task', name: text, frac: null, value: '', sub: title, canStop: false } : d.act);
}

function pressLive(id) {
  if (id === 'cancel') {
    const item = liveItem();
    if (item) void window.notch?.plus?.liveCancel?.(item.id);
    return true;
  }
  if (id.startsWith('aviso:')) {
    alertButtons()[Number(id.slice(6))]?.click();
    return true;
  }
  return false; // «Ver» sin terminal que enseñar: el clic sigue su camino y abre el panel con la lista de avisos
}

// -----------------------------------------------------------------------------
//  La próxima reunión
// -----------------------------------------------------------------------------

function feedMeeting(d, now) {
  // lo que dice el botón de verdad: «Unirse», «Abriendo…» o «No se pudo»
  d.meet = meetingData(state.meeting, now, { hour12: state.settings.hour12 === true, label: $('activity-meeting-join')?.textContent }) || d.meet;
}

function pressMeeting(id) {
  if (id === 'join') $('activity-meeting-join')?.click();
  return id === 'join';
}

// -----------------------------------------------------------------------------
//  Temporizadores y alarmas
// -----------------------------------------------------------------------------

const TIMER_ACTIONS = { more: 'add', pause: 'toggle', stop: 'stop', done: 'done', repeat: 'repeat' };

function feedCount(proto, d, now) {
  if (proto === 'cuentaAviso') {
    d.note = { title: $('alert-title')?.textContent || '', sub: $('alert-body')?.textContent || '', done: $('alert')?.dataset.tone === 'success' };
    return;
  }
  d.count = countData(proto === 'cuentaFin' ? state.ringing : state.timer, now) || d.count;
}

function pressCount(proto, id) {
  const timer = proto === 'cuentaFin' ? state.ringing : proto === 'cuentaAbierta' ? state.timer : null;
  if (!timer || !TIMER_ACTIONS[id]) return false;
  timerAction(timer.id, TIMER_ACTIONS[id]);
  return true;
}

/** La isla vibra al compás del timbre (px): una ráfaga corta por compás. Con el puntero encima no, para que los botones no se muevan. */
export function shake(proto, seconds, d) {
  if (proto !== 'cuentaFin' || d.still || state.mouseInteractive || !state.ringing || state.ringing.quiet) return 0;
  const p = seconds % BEAT;
  return p < 0.56 ? 2.4 * Math.sin((Math.PI * p) / 0.56) * Math.sin(p * Math.PI * 2 * 14) : 0;
}

// -----------------------------------------------------------------------------
//  Lo que usa michi-lienzo.js
// -----------------------------------------------------------------------------

/** Pasa al dibujo los datos de la actividad que toca (lo que ya no se ve conserva los suyos mientras se desvanece). */
export function feedActivity(proto, d, now) {
  if (proto.startsWith('actividad')) feedLive(proto, d, now);
  else if (proto.startsWith('reunion')) feedMeeting(d, now);
  else if (proto.startsWith('cuenta')) feedCount(proto, d, now);
}

/** Un botón dibujado. Devuelve true si ya hizo su trabajo (el clic no abre el panel). */
export function pressActivity(proto, id) {
  if (proto.startsWith('actividad')) return pressLive(id);
  if (proto.startsWith('reunion')) return pressMeeting(id);
  if (proto.startsWith('cuenta')) return pressCount(proto, id);
  return false;
}

/** ¿Tiene algo que se mueve deprisa? En reposo se pinta menos veces lo que casi no cambia (lienzo-ritmo.js). */
export function isLively(proto, d) {
  if (proto === 'actividad') return !d.act?.end && (d.act?.kind === 'task' || d.act?.frac == null);
  if (proto === 'reunion') return d.meet?.phase !== 'soon'; // late el último minuto; al empezar, Michi saluda
  if (proto === 'cuenta') return !d.count?.paused && d.count?.left <= 10; // los últimos segundos laten
  if (proto === 'cuentaFin') return !state.ringing?.quiet;
  return true;
}
