// =============================================================================
//  main/floating-player-core.js — Reproductor flotante (lógica pura)
// -----------------------------------------------------------------------------
//  Qué ve la ventanita (canción, carátula, letra) y dónde se queda cuando la
//  arrastras. Sin Electron: lo prueba test/ideas-tanda-e.test.js.
// =============================================================================

'use strict';

const SIZE = { compact: { width: 360, height: 152 }, lyrics: { width: 360, height: 312 } };
const COMMANDS = new Set(['toggle', 'next', 'previous', 'lyrics', 'close']);
const MAX_LINES = 400;
const MAX_TEXT = 200;
const MAX_PLAIN = 6000;
const MARGIN = 16;

const text = (value, max = MAX_TEXT) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function sizeFor(showLyrics) {
  return showLyrics ? SIZE.lyrics : SIZE.compact;
}

/** Solo una carátula JPEG/PNG en base64 (la que da el helper). */
function cleanArt(art) {
  return typeof art === 'string' && /^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(art) && art.length < 2_000_000 ? art : null;
}

/** Lo que pinta la ventana: texto limpio, nunca rutas ni HTML. */
function playerView(music, lyrics, showLyrics, lyricsOffset = 0) {
  const media = music && typeof music === 'object' ? music : {};
  const status = String(media.status || 'none');
  const hasTrack = ['playing', 'paused'].includes(status) && Boolean(text(media.title));
  const view = {
    hasTrack,
    playing: status === 'playing',
    title: hasTrack ? text(media.title) : '',
    artist: hasTrack ? text(media.artist) : '',
    app: hasTrack ? text(media.appName, 40) : '',
    art: hasTrack ? cleanArt(media.art) : null,
    position: Number.isFinite(media.position) ? Math.max(0, media.position) : 0,
    duration: Number.isFinite(media.duration) ? Math.max(0, media.duration) : 0,
    rate: Number.isFinite(media.rate) && media.rate > 0 ? media.rate : 1,
    timestamp: Number.isFinite(media.timestamp) ? media.timestamp : Date.now(),
    canToggle: hasTrack && media.canPlayPause === true,
    canNext: hasTrack && media.canNext === true,
    canPrevious: hasTrack && media.canPrevious === true,
    showLyrics: showLyrics === true,
    lyricsOffset: Number.isFinite(lyricsOffset) ? lyricsOffset : 0,
    lyrics: { status: 'idle', lines: [], plain: '' },
  };
  const info = lyrics && typeof lyrics === 'object' ? lyrics : {};
  const lyricStatus = ['synced', 'plain', 'loading', 'none', 'error', 'off', 'idle'].includes(info.status) ? info.status : 'idle';
  view.lyrics.status = hasTrack ? lyricStatus : 'idle';
  if (hasTrack && lyricStatus === 'synced' && Array.isArray(info.lines)) {
    view.lyrics.lines = info.lines
      .filter((line) => line && Number.isFinite(line.time))
      .slice(0, MAX_LINES)
      .map((line) => ({ time: Math.max(0, line.time), text: text(line.text) }));
  } else if (hasTrack && lyricStatus === 'plain') {
    view.lyrics.plain = String(info.plain || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').slice(0, MAX_PLAIN);
  }
  return view;
}

/** Índice de la línea que suena (-1 antes de la primera). Las líneas van en orden. */
function currentLineIndex(lines, position) {
  if (!Array.isArray(lines) || !lines.length) return -1;
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (lines[middle].time <= position) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/** Posición actual de la canción, contando lo que pasó desde que se midió. */
function livePosition(view, now = Date.now()) {
  let position = view.position;
  if (view.playing) position += ((now - view.timestamp) / 1000) * view.rate;
  return view.duration > 0 ? Math.min(Math.max(position, 0), view.duration) : Math.max(position, 0);
}

/**
 * Dónde abrir la ventana: la última posición si sigue dentro de alguna
 * pantalla; si no, abajo a la derecha de la pantalla de la isla.
 */
function placeWindow(saved, workAreas, fallbackArea, size) {
  const areas = Array.isArray(workAreas) ? workAreas.filter((area) => area && Number.isFinite(area.width)) : [];
  const fits = (area, x, y) => x >= area.x && y >= area.y && x + size.width <= area.x + area.width && y + size.height <= area.y + area.height;
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const x = Math.round(saved.x);
    const y = Math.round(saved.y);
    const area = areas.find((candidate) => fits(candidate, x, y));
    if (area) return { x, y, ...size };
    // Si solo cambió el tamaño (letra sí/no), la metemos en la pantalla donde estaba.
    const near = areas.find((candidate) => x >= candidate.x && x < candidate.x + candidate.width && y >= candidate.y && y < candidate.y + candidate.height);
    if (near) {
      return {
        x: Math.min(Math.max(x, near.x), near.x + near.width - size.width),
        y: Math.min(Math.max(y, near.y), near.y + near.height - size.height),
        ...size,
      };
    }
  }
  const area = fallbackArea || areas[0] || { x: 0, y: 0, width: 1280, height: 720 };
  return { x: area.x + area.width - size.width - MARGIN, y: area.y + area.height - size.height - MARGIN, ...size };
}

function cleanSavedPosition(value) {
  return value && Number.isFinite(value.x) && Number.isFinite(value.y) && Math.abs(value.x) < 100000 && Math.abs(value.y) < 100000
    ? { x: Math.round(value.x), y: Math.round(value.y) }
    : null;
}

module.exports = { SIZE, COMMANDS, sizeFor, cleanArt, playerView, currentLineIndex, livePosition, placeWindow, cleanSavedPosition };
