// =============================================================================
//  renderer/modules/plus-meeting.js — Calendario en la isla (Michi Premium)
// -----------------------------------------------------------------------------
//  El proceso principal (main/plus/meeting.js) avisa de qué evento toca; aquí
//  se pinta en la isla con su cuenta atrás (cada segundo) y el botón «Unirse»
//  cuando es una videollamada de Meet, Teams, Zoom o Webex.
// =============================================================================

import { $ } from './utils.js';
import { state } from './state.js';
import { updateShape } from './island.js';

const MINUTE = 60 * 1000;
const GRACE_MS = 10 * MINUTE;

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

export function initPlusMeeting() {
  const plus = window.notch?.plus;
  const title = $('activity-meeting-title');
  const time = $('activity-meeting-time');
  const join = $('activity-meeting-join');
  if (!plus?.meeting || !title || !time || !join) return null;
  let timer = null;
  let joining = false;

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
    timer = null;
    if (state.meeting) {
      title.textContent = state.meeting.title;
      title.title = state.meeting.time ? `${state.meeting.title} · ${state.meeting.time}` : state.meeting.title;
      join.hidden = !state.meeting.canJoin;
      join.textContent = 'Unirse';
      join.setAttribute('aria-label', state.meeting.provider ? `Unirse a la reunión en ${state.meeting.provider}` : 'Unirse a la reunión');
      paint();
      timer = setInterval(paint, 1000);
    } else {
      title.textContent = '';
      time.textContent = '';
      join.hidden = true;
    }
    updateShape();
  }

  join.addEventListener('click', async (event) => {
    event.stopPropagation();
    if (joining || !state.meeting) return;
    joining = true;
    join.disabled = true;
    const result = await plus.meetingJoin(state.meeting.id).catch(() => ({ ok: false }));
    join.textContent = result?.ok ? 'Abriendo…' : 'No se pudo';
    setTimeout(() => {
      joining = false;
      join.disabled = false;
      join.textContent = 'Unirse';
    }, 2200);
  });

  plus.onMeeting?.(set);
  plus.meeting().then(view => { if (view?.event) set(view.event); }).catch(() => { });
  return { set, paint };
}
