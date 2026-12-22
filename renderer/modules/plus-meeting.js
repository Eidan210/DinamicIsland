// =============================================================================
//  renderer/modules/plus-meeting.js — Calendario en la isla (Michi Premium)
// -----------------------------------------------------------------------------
//  El proceso principal (main/plus/meeting.js) avisa de qué evento toca. Aquí se
//  escribe lo que dibuja la isla (michi-isla.js: «reunion» y «reunionAbierta»):
//  la cámara del color de la app, cuánto falta y el botón «Unirse» si es una
//  videollamada de Meet, Teams, Zoom o Webex. A la hora se abre sola 5 segundos.
//  La actividad de HTML sigue debajo: su botón es el que abre la llamada.
// =============================================================================

import { $ } from './utils.js';
import { state } from './state.js';
import { updateShape } from './island.js';

const MINUTE = 60 * 1000;
const GRACE_MS = 10 * MINUTE;
const OPEN_MS = 5000; // a la hora se abre sola este rato

// El color de cada app: c el de la cámara y el botón; t2, el de «Empieza ahora» sobre su brillo
const APPS = {
  Meet: { name: 'Google Meet', c: [52, 168, 83] },
  Teams: { name: 'Microsoft Teams', c: [123, 131, 235], t2: [169, 175, 255] },
  Zoom: { name: 'Zoom', c: [45, 140, 255], t2: [140, 190, 255] },
  Webex: { name: 'Webex', c: [22, 163, 148], t2: [94, 214, 198] },
};
const EVENT = { name: '', c: [90, 167, 255], t2: [150, 200, 255], icon: 'cal' }; // un evento sin videollamada

/** «en 9 min», «en 0:45», «Ahora», «hace 3 min» (igual que meeting-core.js). */
export function countdownText(startMs, now = Date.now()) {
  const diff = startMs - now;
  if (diff > 60 * MINUTE) {
    const minutes = Math.ceil(diff / MINUTE);
    return `en ${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
  }
  if (diff >= MINUTE) return `en ${Math.ceil(diff / MINUTE)} min`;
  if (diff > 0) return `en 0:${String(Math.ceil(diff / 1000)).padStart(2, '0')}`;
  const late = Math.floor(-diff / MINUTE);
  return late < 1 ? 'Ahora' : `hace ${late} min`;
}

function hourOf(ms, hour12) {
  const at = new Date(ms);
  const h = at.getHours();
  const m = String(at.getMinutes()).padStart(2, '0');
  return hour12 ? { text: `${h % 12 || 12}:${m}`, half: h < 12 ? 'a. m.' : 'p. m.' } : { text: `${h}:${m}`, half: '' };
}

/** «4:30 – 4:45 p. m.», «11:30 a. m. – 12:15 p. m.» o «16:30 – 16:45». Sin hora de fin, solo la de inicio. */
export function rangeText(startMs, endMs, hour12) {
  const from = hourOf(startMs, hour12);
  const to = endMs > startMs ? hourOf(endMs, hour12) : null;
  const first = to && from.half === to.half ? from.text : [from.text, from.half].filter(Boolean).join(' ');
  return to ? `${first} – ${[to.text, to.half].filter(Boolean).join(' ')}` : first;
}

/** Lo que dibuja la isla de una reunión en cada momento. */
export function meetingData(meeting, now = Date.now(), { hour12 = false, label = '' } = {}) {
  if (!meeting) return null;
  const app = (meeting.canJoin && APPS[meeting.provider]) || EVENT;
  const secs = Math.ceil((meeting.startMs - now) / 1000);
  const late = Math.floor((now - meeting.startMs) / MINUTE);
  const phase = secs >= 60 ? 'soon' : secs > 0 ? 'last' : 'on';
  const minutes = `en ${Math.ceil(secs / 60)} min`;
  const short = `0:${String(Math.max(0, secs)).padStart(2, '0')}`;
  const starting = phase === 'on' && late < 1; // el primer minuto: «Empieza ahora», con un brillo suave
  return {
    phase,
    c: app.c, ...(app.t2 ? { t2: app.t2 } : {}), ...(app.icon ? { icon: app.icon } : {}),
    title: meeting.title,
    sub: [rangeText(meeting.startMs, meeting.openEnd || starting ? 0 : meeting.endMs, hour12), app.name].filter(Boolean).join(' · '),
    value: phase === 'soon' ? minutes : phase === 'last' ? short : starting ? 'Ahora' : `hace ${late} min`,
    status: phase === 'soon' ? `Empieza ${minutes}` : phase === 'last' ? `Empieza en ${short}` : starting ? 'Empieza ahora' : `Empezó hace ${late} min`,
    join: Boolean(meeting.canJoin),
    label: label || 'Unirse',
    now: starting,
  };
}

export function initPlusMeeting() {
  const plus = window.notch?.plus;
  const title = $('activity-meeting-title');
  const time = $('activity-meeting-time');
  const join = $('activity-meeting-join');
  if (!plus?.meeting || !title || !time || !join) return null;
  let timer = null;
  let startTimer = null;
  let openTimer = null;
  let opened = ''; // la reunión que ya se abrió sola: una vez basta
  let joining = false;

  /** Llegó la hora: la isla se abre sola unos segundos (con «No molestar» no). */
  function atStart() {
    const meeting = state.meeting;
    if (!meeting) return;
    const key = `${meeting.id}|${meeting.startMs}`;
    const late = Date.now() - meeting.startMs;
    if (late < 0 || late > MINUTE || opened === key) return;
    opened = key;
    if (state.settings.doNotDisturb === true) return;
    state.meetingOpenUntil = Date.now() + OPEN_MS;
    clearTimeout(openTimer);
    openTimer = setTimeout(() => updateShape(), OPEN_MS + 30);
    updateShape();
  }

  function paint() {
    const meeting = state.meeting;
    if (!meeting) return;
    const now = Date.now();
    if (now >= meeting.untilMs) {
      set(null);
      return;
    }
    const text = countdownText(meeting.startMs, now);
    if (time.textContent !== text) time.textContent = text;
    time.dataset.soon = String(meeting.startMs - now <= 2 * MINUTE);
  }

  function set(view) {
    const meeting = view && view.id && Number.isFinite(view.startMs)
      ? { ...view, untilMs: Math.min(Number(view.endMs) || view.startMs + 30 * MINUTE, view.startMs + GRACE_MS) }
      : null;
    state.meeting = meeting && Date.now() < meeting.untilMs ? meeting : null;
    clearInterval(timer);
    clearTimeout(startTimer);
    timer = startTimer = null;
    if (state.meeting) {
      title.textContent = state.meeting.title;
      title.title = state.meeting.time ? `${state.meeting.title} · ${state.meeting.time}` : state.meeting.title;
      join.hidden = !state.meeting.canJoin;
      join.textContent = 'Unirse';
      join.setAttribute('aria-label', state.meeting.provider ? `Unirse a la reunión en ${state.meeting.provider}` : 'Unirse a la reunión');
      paint();
      timer = setInterval(paint, 1000);
      startTimer = setTimeout(atStart, Math.max(0, state.meeting.startMs - Date.now()) + 20);
    } else {
      title.textContent = '';
      time.textContent = '';
      join.hidden = true;
      state.meetingOpenUntil = 0;
    }
    updateShape();
  }

  join.addEventListener('click', async (event) => {
    event.stopPropagation();
    if (joining || !state.meeting) return;
    joining = true;
    join.disabled = true;
    join.textContent = 'Abriendo…';
    const result = await plus.meetingJoin(state.meeting.id).catch(() => ({ ok: false }));
    if (!result?.ok) join.textContent = 'No se pudo';
    setTimeout(() => {
      joining = false;
      join.disabled = false;
      join.textContent = 'Unirse';
      updateShape();
    }, 2200);
  });

  plus.onMeeting?.(set);
  plus.meeting().then(view => { if (view?.event) set(view.event); }).catch(() => { });
  return { set, paint, atStart };
}
