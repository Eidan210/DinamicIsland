// =============================================================================
//  renderer/widgets/music.js — Widget Música
// -----------------------------------------------------------------------------
//  1x1: la carátula (con play/pausa encima al pasar el ratón) y la canción.
//  2x1: además, anterior / play-pausa / siguiente y una barra de progreso.
//  Un toque fuera de los botones abre la página Música.
//  Todo lo de la música lo sabe music.js: aquí solo lo dibujamos.
//
//  La barra de progreso avanza sola con una animación del navegador (de
//  donde va la canción hasta el final, en lo que queda): sin temporizadores.
//  Solo se anima mientras se ve (panel abierto en Home y widget de 2x1).
// =============================================================================

import { $, animate, formatTime, isMotionReduced, setText, SPRING_POP } from '../modules/utils.js';
import { state } from '../modules/state.js';
import { createGlide } from '../modules/glide.js';
import { runOnBeat, stopOnBeat } from '../modules/beat.js';
import {
  formatSongWavePath,
  resolveMediaAppBadge,
  sampleSongWave,
} from '../modules/song-wave.js';
import {
  getMediaArt,
  getMediaPosition,
  hasTrack,
  isPlaying,
  onMediaChange,
  seekTo,
  skipTrack,
  toggleMedia,
  trackKey,
} from '../modules/music.js';

const widget = $('home-music');
const artWrap = $('home-music-art-wrap');
const art = $('home-music-art');
const badge = $('home-music-badge');
const badgeIcon = $('home-music-badge-icon');
const title = $('home-music-title');
const artist = $('home-music-artist');
const artToggle = $('home-music-toggle'); // 1x1: encima de la carátula
const prevButton = $('home-music-prev'); // 2x1
const playButton = $('home-music-play');
const nextButton = $('home-music-next');
const progressBar = $('home-music-progress');
const waveBar = $('home-music-wave-bar');
const wavePath = $('home-wave-path');
const playheadGlideEl = $('home-music-playhead-glide');
const elapsedEl = $('home-music-elapsed');
const durationEl = $('home-music-duration');

const progressGlide = createGlide(progressBar);
const playheadGlide = createGlide(playheadGlideEl);

let shownArt; // la carátula que tiene el <img> (undefined = aún ninguna)
let shownKey = null; // la canción que enseñamos (para animar al cambiar)
let shownWaveSeed = '';
let homeWaveSamples = null;
let homeWavePath = '';
let lastSecond = -1;
let isScrubbing = false;
let listenersReady = false;
let isVisible = () => false;

function canAnimateWave() {
  const { duration } = state.media;
  const pageVisible = typeof document === 'undefined' || !document.hidden;
  return Boolean(
    wavePath
    && homeWaveSamples
    && shownWaveSeed !== 'idle'
    && hasTrack()
    && duration > 0
    && isPlaying()
    && isVisible()
    && widget?.dataset.size === '2x1'
    && !isScrubbing
    && pageVisible
    && !isMotionReduced()
  );
}

function syncHomeWave() {
  if (!canAnimateWave()) {
    stopOnBeat('home-music-wave');
    return;
  }
  runOnBeat('home-music-wave', () => {
    if (!canAnimateWave()) {
      stopOnBeat('home-music-wave');
      return;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    wavePath?.setAttribute('d', formatSongWavePath(homeWaveSamples, {
      phase: now * 0.0024,
      ripple: 0.072,
    }));
    const position = getMediaPosition();
    const sec = Math.floor(position);
    if (sec !== lastSecond) {
      lastSecond = sec;
      if (elapsedEl) setText(elapsedEl, formatTime(position));
      if (waveBar && state.media.duration > 0) {
        waveBar.setAttribute('aria-valuenow', String(Math.round((Math.min(1, position / state.media.duration)) * 100)));
      }
    }
  }, {
    onStop() {
      if (homeWavePath) wavePath?.setAttribute('d', homeWavePath);
    },
  });
}

function render() {
  const { media } = state;
  const track = hasTrack();
  const playing = isPlaying();

  widget.dataset.playing = String(playing);
  widget.dataset.hasTrack = String(track);
  const currentArt = getMediaArt();
  if (currentArt !== shownArt) {
    shownArt = currentArt;
    if (currentArt) art.src = currentArt;
    else art.removeAttribute('src');
    widget.dataset.hasArt = String(Boolean(currentArt));
  }

  if (badge) {
    badge.hidden = !track;
    if (track) {
      const appBadge = resolveMediaAppBadge(media.appName);
      badge.dataset.app = appBadge.app;
      badgeIcon?.setAttribute('href', appBadge.href);
    } else {
      delete badge.dataset.app;
    }
  }

  setText(title, track ? media.title : 'Nada sonando');
  setText(artist, track ? media.artist || media.appName : 'Apple Music o cualquier app');

  artToggle.hidden = !track || !media.canPlayPause;
  for (const button of [artToggle, playButton]) {
    button.dataset.running = String(playing);
    button.setAttribute('aria-label', playing ? 'Pausar' : 'Reproducir');
  }
  playButton.disabled = !track || !media.canPlayPause;
  prevButton.disabled = !track || !media.canPrevious;
  nextButton.disabled = !track || !media.canNext;

  // Canción nueva: la carátula "salta" (no la primera vez que dibujamos)
  const key = track ? trackKey(media) : '';
  if (shownKey !== null && key && key !== shownKey && isVisible()) {
    animate(artWrap, [{ opacity: 0, scale: '0.7' }, { opacity: 1, scale: '1' }], { duration: 480, easing: SPRING_POP });
  }
  shownKey = key;

  const waveSeed = track ? key : 'idle';
  if (waveSeed !== shownWaveSeed) {
    shownWaveSeed = waveSeed;
    homeWaveSamples = sampleSongWave(waveSeed);
    homeWavePath = formatSongWavePath(homeWaveSamples);
    wavePath?.setAttribute('d', homeWavePath);
  }

  renderProgress();
}

function setStaticBarPosition(ratio) {
  const clamped = Math.min(Math.max(ratio, 0), 1);
  const place = `${(clamped - 1) * 100}% 0`;
  if (progressBar) progressBar.style.translate = place;
  if (playheadGlideEl) playheadGlideEl.style.translate = place;
}

/** La barra en onda (solo en 2x1): avanza por compositor y descansa al ocultar/pausar. */
function renderProgress() {
  if (isScrubbing) return;
  const { media } = state;
  const { duration } = media;
  const known = hasTrack() && duration > 0;
  widget.dataset.hasProgress = String(known);
  const canSeek = known && Boolean(media.canSeek);
  widget.dataset.canSeek = String(canSeek);

  if (waveBar) {
    if (canSeek) waveBar.setAttribute('tabindex', '0');
    else waveBar.removeAttribute('tabindex');
  }

  if (!known) {
    progressGlide.cancel();
    playheadGlide.cancel();
    setStaticBarPosition(0);
    lastSecond = -1;
    if (elapsedEl) setText(elapsedEl, '0:00');
    if (durationEl) setText(durationEl, '0:00');
    waveBar?.setAttribute('aria-valuenow', '0');
    syncHomeWave();
    return;
  }

  const now = Date.now();
  const position = getMediaPosition();
  const ratio = Math.min(1, position / duration);
  lastSecond = Math.floor(position);
  if (elapsedEl) setText(elapsedEl, formatTime(position));
  if (durationEl) setText(durationEl, formatTime(duration));
  waveBar?.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));

  const moving = isPlaying() && isVisible() && widget.dataset.size === '2x1';
  if (progressBar && typeof progressBar.animate !== 'function') {
    setStaticBarPosition(ratio);
  }
  progressGlide.sync(media, { playing: moving, now });
  playheadGlide.sync(media, { playing: moving, now });
  syncHomeWave();
}

function scrubFromPointer(event) {
  if (!waveBar || !(state.media.duration > 0)) return 0;
  const rect = waveBar.getBoundingClientRect();
  if (!(rect.width > 0)) return 0;
  return Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
}

function previewScrub(ratio) {
  const { duration } = state.media;
  if (!(duration > 0)) return 0;
  const targetSeconds = ratio * duration;
  progressGlide.cancel();
  playheadGlide.cancel();
  setStaticBarPosition(ratio);
  lastSecond = Math.floor(targetSeconds);
  if (elapsedEl) setText(elapsedEl, formatTime(targetSeconds));
  waveBar?.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  return targetSeconds;
}

function setupWaveScrub() {
  if (!waveBar) return;
  let activePointerId = null;

  waveBar.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !state.media.canSeek || !(state.media.duration > 0)) return;
    event.stopPropagation();
    isScrubbing = true;
    activePointerId = event.pointerId;
    waveBar.dataset.scrubbing = 'true';
    stopOnBeat('home-music-wave');
    waveBar.setPointerCapture?.(event.pointerId);
    previewScrub(scrubFromPointer(event));
  });

  waveBar.addEventListener('pointermove', (event) => {
    if (!isScrubbing || event.pointerId !== activePointerId) return;
    previewScrub(scrubFromPointer(event));
  });

  const endScrub = (event, commit) => {
    if (!isScrubbing || event.pointerId !== activePointerId) return;
    isScrubbing = false;
    activePointerId = null;
    delete waveBar.dataset.scrubbing;
    waveBar.releasePointerCapture?.(event.pointerId);
    if (commit) seekTo(previewScrub(scrubFromPointer(event)));
    renderProgress();
  };

  waveBar.addEventListener('pointerup', (event) => endScrub(event, true));
  waveBar.addEventListener('pointercancel', (event) => endScrub(event, false));
  waveBar.addEventListener('click', (event) => {
    if (state.media.canSeek && state.media.duration > 0) event.stopPropagation();
  });

  waveBar.addEventListener('keydown', (event) => {
    if (!state.media.canSeek || !(state.media.duration > 0)) return;
    const step = event.shiftKey ? 15 : 5;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      seekTo(getMediaPosition() + step);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      seekTo(getMediaPosition() - step);
    }
  });
}

/** Los botones del widget no cuentan como "tocar el widget" (que abre la página). */
function onButton(button, action) {
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    action();
  });
}

export const musicWidget = {
  type: 'music',
  name: 'Música',
  description: 'Lo que suena, con sus controles',
  icon: 'i-w-music',
  accent: 'var(--music-color)',
  sizes: ['2x1', '1x1'],
  goto: 'music',
  init(context) {
    isVisible = context.isVisible;
    if (!listenersReady) {
      listenersReady = true;
      onButton(artToggle, toggleMedia);
      onButton(playButton, toggleMedia);
      onButton(prevButton, () => skipTrack(-1));
      onButton(nextButton, () => skipTrack(1));
      setupWaveScrub();
      onMediaChange(render);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', renderProgress);
        if (typeof MutationObserver === 'function' && document.documentElement) {
          new MutationObserver(renderProgress).observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-reduce-motion'],
          });
        }
      }
    }
  },
  render,
  // Novedad: una canción que aún no habías visto en Home
  news: () => (hasTrack() ? [`track:${trackKey(state.media)}`] : []),
};
