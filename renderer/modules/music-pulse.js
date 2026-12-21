// =============================================================================
//  renderer/modules/music-pulse.js — La isla al ritmo de la música (Premium)
// -----------------------------------------------------------------------------
//  Mientras se ve la música (la píldora, el aviso de canción o la página
//  Música) le pedimos a main.js que escuche lo que suena. Con lo que llega:
//    • las barritas del ecualizador siguen las bandas de verdad (eq.js),
//    • el brillo con el color de la carátula sube y baja con el volumen,
//    • la carátula da un pequeño salto con cada golpe de graves.
//  Los valores van en variables CSS de una hoja propia (no tocan los atributos
//  de la isla, así island-motion.js no recalcula la forma en cada cuadro), con
//  el reloj compartido de beat.js. Con las animaciones apagadas o el ajuste
//  "musicPulse": false, no se escucha nada.
//
//  También llena la isla de música (data-music-rich en la raíz, solo Premium):
//  la canción y el artista junto a la carátula, y el tiempo transcurrido y el
//  que falta a los lados de la barra. Las medidas están en styles.css.
// =============================================================================

import { $, formatTime, isMotionReduced, setText } from './utils.js';
import { state } from './state.js';
import { runOnFrames, stopOnBeat } from './beat.js';
import { onShapeChange } from './island.js';
import { onPanelChange } from './panel.js';
import { onTabChange } from './tabs.js';
import { isPlaying, onMediaChange } from './music.js';
import { EQ_LIVE } from './eq.js';
import { islandOnCanvas, onIslandCanvasChange } from './island-canvas.js';
import { clearPulse, decayBeat, liveLevel, pulseLook, setPulseFrame, smoothLevel, songPosition } from './music-pulse-core.js';

const island = $('island');
let rule = null;
let wanted = false;
let running = false;
let level = 0;
let beat = 0;
let lastTime = 0;

function ensureRule() {
  if (rule) return rule;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(':root { --music-level: 0; --music-beat: 0; --music-glow-near: 30%; --music-glow-far: 20%; --music-glow-size: 9px; --music-cover: 1; }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  rule = sheet.cssRules[0];
  return rule;
}

function paint() {
  if (islandOnCanvas() && level > 0.01) return; // nadie ve el brillo de HTML: no se recalcula la página
  const look = pulseLook(level, beat);
  const style = ensureRule().style;
  style.setProperty('--music-level', level.toFixed(3));
  style.setProperty('--music-beat', beat.toFixed(3));
  style.setProperty('--music-glow-near', `${look.near}%`);
  style.setProperty('--music-glow-far', `${look.far}%`);
  style.setProperty('--music-glow-size', `${look.size}px`);
  style.setProperty('--music-cover', String(look.cover));
}

function setActive(on) {
  const value = on ? 'on' : '';
  if ((island.dataset.pulse || '') !== value) island.dataset.pulse = value;
}

function stopLoop() {
  if (running) stopOnBeat('music-pulse');
  running = false;
}

function onFrame(now) {
  const dt = now - lastTime;
  lastTime = now;
  level = smoothLevel(level, liveLevel(now), dt);
  beat = decayBeat(beat, dt);
  paint();
  if (!wanted && level < 0.01 && beat < 0.01) {
    level = beat = 0;
    paint();
    setActive(false);
    stopLoop();
  }
}

function startLoop() {
  if (running || isMotionReduced()) return;
  running = true;
  lastTime = performance.now();
  runOnFrames('music-pulse', onFrame, {
    onStop: () => {
      running = false;
      level = beat = 0;
      if (rule) paint();
      setActive(false);
    },
  });
}

function onPulse(frame) {
  if (!wanted) return;
  const now = performance.now();
  if (setPulseFrame(frame, now)) beat = 1;
  if (liveLevel(now) > 0) {
    setActive(true);
    startLoop();
  }
}

function shouldListen() {
  // con la isla en el lienzo nadie usa estos números: escuchar y analizar lo que suena (24 veces por
  // segundo en el helper) era gasto puro
  if (islandOnCanvas()) return false;
  if (state.settings.musicPulse === false || isMotionReduced()) return false;
  if (!isPlaying() || !state.media.title) return false;
  if (island.dataset.glow === 'music') return true;
  return [...document.querySelectorAll('.eq')].some(group => group.matches(EQ_LIVE));
}

function update() {
  const next = shouldListen();
  if (next === wanted) return;
  wanted = next;
  window.notch.plus?.wantPulse?.(next);
  if (!next) clearPulse();
}

let pending = false;
function scheduleUpdate() {
  if (pending) return;
  pending = true;
  queueMicrotask(() => {
    pending = false;
    update();
  });
}

// -----------------------------------------------------------------------------
// La isla de música completa: canción, artista y tiempos.
// -----------------------------------------------------------------------------

let timesTimer = null;

function musicShown() {
  return island.dataset.shape === 'activity' && island.dataset.activity === 'music';
}

function renderSong() {
  const media = state.media || {};
  const song = $('activity-song');
  if (song) {
    song.hidden = !media.title;
    setText($('activity-song-title'), media.title || '');
    setText($('activity-song-artist'), media.artist || media.appName || '');
    song.title = [media.title, media.artist].filter(Boolean).join(' · ');
  }
  renderTimes();
}

function renderTimes() {
  clearTimeout(timesTimer);
  timesTimer = null;
  const times = $('island-song-times');
  const media = state.media || {};
  const duration = Number(media.duration) || 0;
  if (!times) return;
  times.hidden = !(duration > 0 && media.title);
  if (times.hidden || !musicShown() || islandOnCanvas()) return;
  const position = songPosition(media);
  setText($('island-song-elapsed'), formatTime(position));
  setText($('island-song-left'), `-${formatTime(duration - position)}`);
  // Solo mientras suena y se ve: una vez por segundo, justo al cambiar el segundo.
  if (media.status === 'playing') timesTimer = setTimeout(renderTimes, 1000 - (position * 1000) % 1000 + 20);
}

export function initMusicPulse() {
  if (!island) return;
  document.documentElement.dataset.musicRich = 'true';
  onMediaChange(renderSong);
  onShapeChange(renderTimes);
  onIslandCanvasChange(renderTimes);
  renderSong();
  if (!window.notch.plus?.wantPulse) return;
  window.notch.plus.onPulse?.(onPulse);
  onIslandCanvasChange(scheduleUpdate);
  onShapeChange(scheduleUpdate);
  onPanelChange(scheduleUpdate);
  onTabChange(scheduleUpdate);
  onMediaChange(scheduleUpdate);
  window.notch.onSettingsChange?.(scheduleUpdate);
  new MutationObserver(scheduleUpdate).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-reduce-motion'],
  });
  scheduleUpdate();
}
