// =============================================================================
//  renderer/modules/michi-avisos.js — Los avisos vivos de la isla dibujada
// -----------------------------------------------------------------------------
//  La isla se convierte en lo que te cuenta: un vaso de agua, una pila, tu línea
//  del tiempo, la noche… Aquí se decide qué escena toca para cada aviso, con qué
//  datos y qué hacen sus botones. El dibujo está en vendor/michi-isla.js
//  («Avisos vivos») y el bucle y los clics, en michi-lienzo.js.
//
//  No pasan por aquí los que ya tienen su propio dibujo: notificaciones de Windows,
//  llamadas, audífonos, descargas y comandos, temporizadores, la racha y la IA.
// =============================================================================

import { state } from './state.js';
import { showAlert, updateShape } from './island.js';
import { drawSymbol } from './michi-simbolos.js';
import { pressGame } from './michi-juego.js';

const POUR_MS = 1500; // lo que tarda en verse caer el vaso y subir el nivel
const AFTER_DRINK_MS = 2600;
const TONE = { success: 'ok', warning: 'ojo', danger: 'error', info: 'info' };
const COLORS = { sun: [255, 176, 64], sky: [110, 150, 255], blue: [90, 150, 255], green: [48, 209, 88], red: [255, 69, 58], violet: [150, 120, 255] };
// Con estos, un dato lleva su propio icono en vez de la «i»
const OWN_ICON = { github: 'i-pull', xp: 'i-star', gamer: 'i-gaming', sync: 'i-cloud-sync', recorder: 'i-record', auto: 'i-bolt', plugin: 'i-bolt', pomodoro: 'i-timer', timer: 'i-timer', keyboard: 'i-keyboard', ai: 'i-claude', weather: 'i-w-weather', monitor: 'i-monitor', commits: 'i-github' };

/** «08:00» → «8:00», o «5:30» si usas 12 horas. */
export function hourText(time, hour12 = false) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time || ''));
  if (!m) return String(time || '');
  const h = Number(m[1]);
  return `${hour12 ? h % 12 || 12 : h}:${m[2]}`;
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const firstSentence = (text) => String(text || '').split('. ')[0].replace(/\.$/, '');

/** «Tu día»: el tiempo, lo primero que tienes y lo pendiente, en columnas que se leen de un vistazo. */
export function dayColumns(detail, hour12 = false) {
  const cols = [];
  const { weather, event, tasks, apps, total } = detail || {};
  if (total) cols.push({ big: total, small: 'con el PC', c: COLORS.violet });
  for (const app of (apps || []).slice(0, 2)) cols.push({ big: app.time, small: clip(app.label, 18), c: cols.length > 1 ? COLORS.green : COLORS.blue });
  if (weather) {
    const clear = weather.icon === 'sun';
    cols.push({ icon: clear && weather.night ? 'moon' : weather.icon || 'cloud', big: `${weather.temp}°`, small: weather.label || 'Ahora', c: clear && !weather.night ? COLORS.sun : COLORS.sky });
  }
  if (event) {
    const more = event.count > 1 ? ` +${event.count - 1}` : '';
    cols.push({ big: event.allDay ? 'Hoy' : hourText(event.time, hour12), small: clip(event.title, 17 - more.length) + more, c: COLORS.blue });
  } else if (!total) cols.push({ big: 'Libre', small: 'tu agenda', c: COLORS.blue });
  if (tasks?.open) cols.push({ big: String(tasks.open), small: (tasks.open === 1 ? 'tarea' : 'tareas') + (tasks.urgent ? ` · ${tasks.urgent} urgente${tasks.urgent === 1 ? '' : 's'}` : ''), c: tasks.urgent ? COLORS.red : COLORS.green });
  return cols;
}

/**
 * Qué escena toca para un aviso y con qué datos, o null si se dibuja de otra manera.
 * `ctx`: { name, hour12, level } → tu nombre, el formato de hora y la batería (0 a 1).
 */
export function noticeScene(notice, { name = '', hour12 = false, level = null } = {}) {
  if (!notice || ['windows-notification', 'airpods', 'headphones', 'live', 'chat', 'call'].includes(notice.kind) || notice.variant === 'notification') return null;
  const { kind, tone, title, text, key = '', detail } = notice;
  if (kind === 'water') {
    const [, ml, goal] = /^(\d+)\/(\d+)/.exec(text) || [];
    const target = Number(detail?.target || goal);
    if (key === 'water:goal' && target) return ['avisoAgua', { title, sub: `Tus ${target} ml de hoy`, from: target, to: target, target, done: true }];
    const from = Number(detail?.ml ?? ml);
    if (target && Number.isFinite(from)) return ['avisoAgua', { title, title2: '¡Bien ahí!', from, to: from + (Number(detail?.cup) || 250), target, button: 'Ya tomé' }];
  }
  if (kind === 'battery' && level != null) return ['bateria', { title, sub: firstSentence(text), level, charging: false }];
  if (kind === 'calendar' && key.startsWith('calendar:') && detail?.time) return ['avisoAgenda', { title: detail.title || title, sub: text.split(' · ')[0], time: hourText(detail.time, hour12) }];
  if (kind === 'schedule' && detail?.time) {
    const time = hourText(detail.time, hour12);
    return ['avisoAgenda', { title: detail.title || title, sub: `${/^1:/.test(time) ? 'Es la' : 'Son las'} ${time}`, time }];
  }
  if (kind === 'task') return ['avisoTarea', { title, sub: text, urgent: tone === 'danger' }];
  if (key === 'wellbeing:eyes') return ['avisoVista', { title, sub: text }];
  if (key === 'wellbeing:posture') return ['avisoPostura', { title, sub: text }];
  if (key === 'mood:late') return ['avisoTarde', { title: `Ya es tarde${name ? `, ${name}` : ''}`, sub: text.replace(/^Ya es tarde\.\s*/, '') }];
  if (kind === 'summary' && detail) {
    const cols = dayColumns(detail, hour12);
    if (cols.length > 1) return ['avisoDia', { cols }]; // con un solo dato se lee mejor como una frase
  }
  return ['avisoSimple', { title, sub: text, tone: TONE[tone] || 'info', icon: tone === 'info' || kind === 'xp' ? OWN_ICON[kind] || '' : '' }];
}

// -----------------------------------------------------------------------------
//  Lo que usa michi-lienzo.js
// -----------------------------------------------------------------------------

let seen = { notice: null, scene: null };

/** La escena del aviso que está en la isla: [estado, datos]. Los datos son los mismos mientras dure. */
function current() {
  const notice = state.alertNotice;
  if (seen.notice !== notice) {
    const name = String(state.settings?.greetingName || '').trim();
    seen = { notice, scene: noticeScene(notice, { name, hour12: state.settings?.hour12 === true, level: state.battery?.level }) };
  }
  return seen.scene;
}

/** El dibujo del aviso que está en la isla, o '' si va de otra manera. */
export const pickScene = () => current()?.[0] || '';

export const isScene = (proto) => proto.startsWith('aviso') && proto !== 'aviso' || proto === 'bateria';

const alertButtons = () => [...document.querySelectorAll('#alert-actions .alert-action')];

/** Pasa los datos de la escena al dibujo. Devuelve los de antes si llegó otro aviso de la misma clase. */
export function feedScene(proto, d) {
  let data = null;
  if (proto === 'bateria' && state.shape === 'charging') {
    const { level, charging } = state.battery;
    data = seen.power?.charging === charging ? Object.assign(seen.power, { level }) : { charging };
    seen.power = Object.assign(data, { title: charging ? 'Cargando' : 'Batería', sub: `Queda un ${Math.round(level * 100)} %`, level });
  } else {
    const scene = state.shape === 'alert' ? current() : null;
    if (scene?.[0] !== proto) return null; // ya se está yendo: conserva los suyos
    data = scene[1];
    const labels = alertButtons().map((button) => button.textContent); // también «No se pudo»
    if (proto === 'bateria') data.button = labels[0] || '';
    if (proto === 'avisoSimple') {
      if (String(labels) !== String(data.buttons || '')) { data.buttons = labels; data.lines = null; }
      if (data.icon && !data.draw) data.draw = (ctx, size, color, width) => drawSymbol(ctx, data.icon, 0, 0, size, color, width);
    }
  }
  d.av = d.av || {};
  const before = d.av[proto];
  d.av[proto] = data;
  return before && before !== data ? before : null;
}

let pourUntil = 0;
/** Si acabas de pulsar «Ya tomé», lo que falta para que se vea subir el agua (la meta espera a eso). */
export const pourLeft = (now = Date.now()) => Math.max(0, pourUntil - now);

/** Un botón de la escena. `t`: el reloj del dibujo. Devuelve true si ya hizo su trabajo. */
export function pressScene(proto, id, d, t) {
  if (proto === 'avisoJuego') return pressGame(id);
  if (id.startsWith('aviso:')) {
    alertButtons()[Number(id.slice(6))]?.click();
    return true;
  }
  const water = d.av?.avisoAgua;
  if (id !== 'drink' || !water || water.pressAt != null) return id === 'drink';
  water.pressAt = t;
  water.drankAt = t + (d.still ? 0 : 0.14);
  pourUntil = Date.now() + (d.still ? 0 : POUR_MS);
  showAlert(AFTER_DRINK_MS, { variant: 'notch-drop' }); // da tiempo a verlo
  updateShape();
  Promise.resolve(window.notch?.water?.drink?.()).then((now) => {
    if (Number.isFinite(now?.consumedMl)) water.to = now.consumedMl;
    else throw new Error('sin respuesta');
  }).catch(() => { // no se guardó: el vaso vuelve a como estaba y el botón también
    water.pressAt = water.drankAt = null;
    pourUntil = 0;
  });
  return true;
}
