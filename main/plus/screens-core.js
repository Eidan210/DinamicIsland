'use strict';

// Isla por pantalla (Premium). Lógica pura: qué pantalla toca y qué enseña la mini isla.

const SCREEN_MODES = ['fixed', 'follow', 'all'];
const FOLLOW_POLL_MS = 700;
const FOLLOW_DWELL = 2; // lecturas seguidas en otra pantalla antes de mover la isla
const MINI_WIDTH = 236;
const MINI_HEIGHT = 46;

function cleanScreenMode(value) {
  return SCREEN_MODES.includes(value) ? value : 'fixed';
}

function containsPoint(bounds, point) {
  return point.x >= bounds.x && point.x < bounds.x + bounds.width && point.y >= bounds.y && point.y < bounds.y + bounds.height;
}

/** La pantalla bajo el punto, o null. */
function displayAt(displays, point) {
  return (displays || []).find(display => containsPoint(display.bounds, point)) || null;
}

/**
 * «Sigue al ratón»: decide si mover la isla. Solo con la isla cerrada y tras
 * FOLLOW_DWELL lecturas seguidas en la misma pantalla nueva (no salta al cruzar).
 */
function followStep(memo, { displays, point, currentId, expanded }) {
  const under = displayAt(displays, point);
  const id = under ? String(under.id) : null;
  if (!id || id === String(currentId) || expanded) return { memo: { candidate: null, count: 0 }, moveTo: null };
  const count = memo?.candidate === id ? memo.count + 1 : 1;
  if (count >= FOLLOW_DWELL) return { memo: { candidate: null, count: 0 }, moveTo: id };
  return { memo: { candidate: id, count }, moveTo: null };
}

/** Dónde va la mini isla: centrada arriba de la pantalla. */
function miniBounds(display) {
  const area = display.workArea || display.bounds;
  return { x: Math.round(area.x + (area.width - MINI_WIDTH) / 2), y: area.y + 6, width: MINI_WIDTH, height: MINI_HEIGHT };
}

function pad(n) { return String(n).padStart(2, '0'); }

/** Lo que enseña la mini isla: hora, canción y Focus. Texto ya recortado. */
function miniState({ now = new Date(), hour12 = false, music = null, pomodoro = null } = {}) {
  let hours = now.getHours();
  let suffix = '';
  if (hour12) { suffix = hours >= 12 ? ' p. m.' : ' a. m.'; hours = hours % 12 || 12; }
  const time = `${hour12 ? hours : pad(hours)}:${pad(now.getMinutes())}${suffix}`;
  const track = music && music.title ? {
    title: String(music.title).slice(0, 60),
    artist: String(music.artist || '').slice(0, 60),
    playing: music.status === 'playing',
  } : null;
  let focus = '';
  if (pomodoro && (pomodoro.status === 'running' || pomodoro.status === 'paused') && Number.isFinite(pomodoro.remainingMs)) {
    const secs = Math.max(0, Math.ceil(pomodoro.remainingMs / 1000));
    focus = `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`;
  }
  return { time, track, focus, paused: pomodoro?.status === 'paused' };
}

/** Pantallas que llevan mini isla: todas menos la de la isla principal. */
function miniDisplays(displays, mainId) {
  return (displays || []).filter(display => String(display.id) !== String(mainId));
}

module.exports = { SCREEN_MODES, FOLLOW_POLL_MS, FOLLOW_DWELL, MINI_WIDTH, MINI_HEIGHT, cleanScreenMode, displayAt, followStep, miniBounds, miniState, miniDisplays };
