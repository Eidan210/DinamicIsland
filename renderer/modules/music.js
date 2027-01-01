// =============================================================================
//  renderer/modules/music.js — La música (página, isla, burbuja y aviso)
// -----------------------------------------------------------------------------
//  main.js nos pasa lo que cuenta el WinHelper: título, artista, estado,
//  posición, duración y (solo cuando cambia) la carátula.
//
//  La posición llega "a saltos" (las apps solo la actualizan de vez en cuando),
//  así que guardamos la última posición y el momento en que se midió
//  (timestamp) y, mientras suena, calculamos nosotros la actual:
//      posición ahora = posición + (ahora - timestamp) × velocidad
//  Si main la corrige un poco, nos acercamos sin saltos (song-clock.js).
//
//  También: los colores de la carátula (colors.js), deslizar para cambiar de
//  canción (swipe.js) y el botón "Mostrar en la isla".
//  El widget de Home está en renderer/widgets/music.js (usa lo que exportamos aquí).
// =============================================================================

import { $, animate, setText, formatTime, getMotionScale, cssEasing, isMotionReduced } from './utils.js';
import { transientCue } from './transient-motion.js';
import { springEasing } from './spring.js';
import { state } from './state.js';
import { getActivity, onShapeChange, showBanner, updateShape } from './island.js';
import { onPanelChange } from './panel.js';
import { getCurrentTab, onTabChange } from './tabs.js';
import { readPalette } from './colors.js';
import { makeSwipeable } from './swipe.js';
import { createGlide } from './glide.js';
import { settleDrift, songPositionAt } from './song-clock.js';
import { islandOnCanvas, onIslandCanvasChange, whenIslandStill } from './island-canvas.js';
import { createWave } from './wave.js';
import { createProgressWave, WAVE_BACK } from './progress-wave.js';
import {
  formatSongWavePath,
  resolveMediaAppBadge,
  sampleSongWave,
} from './song-wave.js';
import { runOnFrames, stopOnBeat } from './beat.js';
import { testLight, stopLightByName, syncMusicLight } from './light.js';
import { createSongProgress } from './song-progress.js';

const MEDIA_MESSAGES = {
  starting: ['Conectando…', 'Buscando qué suena en Windows'],
  missing: ['Falta el helper de Windows', 'Compílalo con: npm run build:helper'],
  unsupported: ['Solo en Windows', 'La música se lee de la sesión multimedia de Windows'],
  error: ['El helper de Windows se cerró', 'Reintentando…'],
  empty: ['Nada sonando', 'Reproduce algo en Apple Music o en cualquier app'],
};
const BANNER_MS = 4000; // duración del aviso de canción nueva
const MUSIC_GRACE_MS = 1500;

// Pestaña Música...
const playerEl = $('player');
const playerArtWrap = $('player-art-wrap');
const playerArt = $('player-art');
const playerArtGlow = $('player-art-glow');
const playerArtBadge = $('player-art-badge');
const playerArtBadgeIcon = $('player-art-badge-icon');
const playerApp = $('player-app');
const playerStateLabel = $('player-state-label');
const playerTitle = $('player-title');
const playerTitleText = $('player-title-text');
const playerArtist = $('player-artist');
const playerBar = $('player-bar');
const playerWavePath = $('player-wave-path');
const playerFill = $('player-fill');
const playerPlayheadGlide = $('player-playhead-glide');
const songProgress = createSongProgress($('island-song-progress'));
const playheadGlide = createGlide(playerPlayheadGlide);
let progressClock = null;
const barWave = createWave(playerBar, {
  getMedia: () => state.media,
  getProgress: () => state.media.duration > 0 ? getMediaPosition(progressClock ?? Date.now()) / state.media.duration : 0,
  isPlaying: () => hasTrack() && isPlaying() && state.media.duration > 0,
  isVisible: () => state.isExpanded && getCurrentTab() === 'music' && !document.hidden && !fullscreenHidden && !appPaused && !isScrubbing,
  getNow: () => progressClock ?? Date.now(),
});
const progressWave = createProgressWave($('player-ola'));
const progressWaveBack = createProgressWave($('player-ola-fondo'), WAVE_BACK);
const playerElapsed = $('player-elapsed');
const playerRemaining = $('player-remaining');
const mediaPrev = $('media-prev');
const mediaToggle = $('media-toggle');
const mediaNext = $('media-next');
const mediaIsland = $('media-island');
const mediaFloat = $('media-float');
const mediaLyrics = $('media-lyrics');
// ...isla, burbuja y aviso.
const island = $('island');
const activityEl = $('activity');
const bannerEl = $('banner');
const activityArt = $('activity-art');
const bubbleMusic = $('bubble-music');
const bubbleArt = $('bubble-art');
const bannerArt = $('banner-art');
const bannerArtWrap = bannerArt.parentElement;
const bannerLabel = $('banner-label');
const bannerApp = $('banner-app');
const bannerTitle = $('banner-title');
const bannerArtist = $('banner-artist');
const bannerText = bannerEl.querySelector('.banner-text');

let mediaArt = null; // carátula actual ("data URL") o null
let mediaTicker = null;
let skipDirection = 0; // +1 siguiente / -1 anterior: para animar la carátula hacia ese lado
let skipUntil = 0;
let lastBannerKey = ''; // última canción anunciada con el aviso "Ahora suena"
let lastWaveSeed = ''; // última silueta calculada
let baseWaveSamples = null;
let baseWavePath = '';
let lastWaveFrameAt = -Infinity;
let isScrubbing = false;
let ignoreClickUntil = 0;
let artFling = null; // la carátula saliendo hacia un lado tras deslizar
const mediaListeners = [];
const trackEffects = new Set();
const bannerEffects = new Set();
const trackGhosts = { player: [], banner: [] };
let outgoingCover = null;
let bannerLayoutKey = '';
let bannerMeasure = null;
let lastBannerWidth = 0;
let lastRenderedWavePath = '';
let waveActive = false;
let fullscreenHidden = false;
let appPaused = false;

function cancelEffects(effects) {
  for (const effect of [...effects]) effect.cancel();
  effects.clear();
}

function canAnimateMusic() {
  return !document.hidden && !fullscreenHidden && !appPaused && getMotionScale() > 0;
}

function isPlayerVisible() { return state.isExpanded && getCurrentTab() === 'music' && !islandOnCanvas(); }

function animateMediaElement(effects, element, frames, options) {
  if (!canAnimateMusic()) return;
  const scale = getMotionScale();
  const effect = animate(element, frames, { ...options, duration: options.duration * scale, delay: (options.delay || 0) * scale });
  if (!effect) return null;
  effects.add(effect);
  effect.onfinish = effect.oncancel = () => effects.delete(effect);
  return effect;
}

function cueMusic(effects, element, role, variant) {
  const { frames, opacity, options } = transientCue(role, variant);
  animateMediaElement(effects, element, frames, options);
  animateMediaElement(effects, element, opacity, { ...options, duration: 220, easing: 'ease-out' });
}

/**
 * Copia fantasma de lo que se ve ahora (título, artista, carátula) para que la
 * canción anterior salga hacia arriba mientras la nueva sube desde abajo, en
 * lugar de cambiar el texto de golpe. Se toma antes de pintar la canción nueva.
 */
function ghostOf(element) {
  const parent = element?.parentElement;
  if (!parent || !element.offsetWidth) return null;
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  const clone = element.cloneNode(true);
  for (const node of [clone, ...clone.querySelectorAll('[id]')]) node.removeAttribute('id');
  clone.removeAttribute('aria-live');
  clone.removeAttribute('title');
  clone.classList.remove('is-marquee');
  clone.classList.add('music-ghost');
  clone.setAttribute('aria-hidden', 'true');
  Object.assign(clone.style, {
    position: 'absolute', left: `${element.offsetLeft}px`, top: `${element.offsetTop}px`,
    width: `${element.offsetWidth}px`, height: `${element.offsetHeight}px`, margin: '0', pointerEvents: 'none',
  });
  parent.append(clone);
  return clone;
}

function captureTrackGhosts() {
  releaseTrackGhosts();
  if (!canAnimateMusic()) return;
  if (isPlayerVisible()) trackGhosts.player = [ghostOf(playerTitle), ghostOf(playerArtist)].filter(Boolean);
  if (state.shape === 'banner') trackGhosts.banner = [ghostOf(bannerTitle), ghostOf(bannerArtist), ghostOf(bannerArtWrap)].filter(Boolean);
}

function releaseTrackGhosts(group) {
  for (const key of group ? [group] : Object.keys(trackGhosts)) {
    trackGhosts[key].forEach(ghost => ghost.remove());
    trackGhosts[key] = [];
  }
}

/** La canción que se va: sube, se encoge un poco y se apaga. */
function exitGhosts(effects, group, { x = 0 } = {}) {
  const ghosts = trackGhosts[group];
  trackGhosts[group] = [];
  ghosts.forEach((ghost, index) => {
    const exit = animateMediaElement(effects, ghost, [
      { opacity: 1, translate: '0 0', scale: '1' },
      { opacity: 0, translate: `${x}px -14px`, scale: '.96' },
    ], { duration: 170, delay: index * 20, easing: 'cubic-bezier(.45, 0, .85, .5)', fill: 'forwards' });
    if (exit?.addEventListener) exit.addEventListener('finish', () => ghost.remove(), { once: true });
    else ghost.remove();
  });
}

/** La que llega: sube desde abajo con un muelle suave, una línea tras otra. */
function riseIn(effects, element, index, { x = 0 } = {}) {
  const easing = springEasing({ response: .38, damping: .82, duration: 460 });
  animateMediaElement(effects, element, [
    { translate: `${x}px 13px`, scale: '.985' },
    { translate: '0 0', scale: '1' },
  ], { duration: 460, delay: 105 + index * 45, easing, fill: 'backwards' });
  animateMediaElement(effects, element, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 135 + index * 45, easing: 'ease-out', fill: 'backwards' });
}

function releaseOutgoingCover() {
  outgoingCover?.remove();
  outgoingCover = null;
}

function setPlayerWavePath(nextPath) {
  if (!playerWavePath || !nextPath || nextPath === lastRenderedWavePath) return;
  lastRenderedWavePath = nextPath;
  playerWavePath.setAttribute('d', nextPath);
}

/** Mueve suavemente la cresta SVG como ola mientras suena y descansa al pausar. */
function syncWaveMotion() {
  const active = Boolean(
    playerWavePath
    && baseWaveSamples
    && lastWaveSeed !== 'idle'
    && hasTrack()
    && isPlaying()
    && Number(state.media?.duration) > 0
    && !isScrubbing
    && isPlayerVisible()
    && canAnimateMusic()
  );
  if (!active) {
    if (waveActive) {
      waveActive = false;
      stopOnBeat('music-wave');
    }
    return;
  }
  if (waveActive) return;
  waveActive = true;
  runOnFrames('music-wave', (now) => {
    if (!isPlayerVisible() || !canAnimateMusic() || !hasTrack() || !isPlaying() || !baseWaveSamples || lastWaveSeed === 'idle') {
      waveActive = false;
      stopOnBeat('music-wave');
      return;
    }
    if (isScrubbing) {
      setPlayerWavePath(baseWavePath);
      return;
    }
    if (now - lastWaveFrameAt < 78) return;
    lastWaveFrameAt = now;
    setPlayerWavePath(formatSongWavePath(baseWaveSamples, {
      phase: now * 0.0028,
      ripple: 0.062,
    }));
  }, {
    onStop() {
      waveActive = false;
      lastWaveFrameAt = -Infinity;
      setPlayerWavePath(baseWavePath);
    },
  });
}

/** No acumula efectos al saltar canciones ni anima superficies que ya no se ven. */
function syncMusicMotion() {
  const moving = canAnimateMusic();
  if (!moving || !isPlayerVisible()) {
    cancelEffects(trackEffects);
    releaseOutgoingCover();
  }
  const flingInPlayer = artFling?.effect?.target === playerArtWrap;
  if (!moving || (flingInPlayer ? !isPlayerVisible() : !canSwipeIsland())) {
    artFling?.cancel();
    artFling = null;
  }
  if (!moving || state.shape !== 'banner') cancelEffects(bannerEffects);
  syncSongProgress();
  syncWaveMotion();
  refreshProgressGlides();
  updateMediaTicker();
}

function syncSongProgress() {
  songProgress.sync(state.media, {
    visible: state.shape === 'activity' && getActivity() === 'music' && !islandOnCanvas(),
    suspended: document.hidden || fullscreenHidden || appPaused,
  });
}

function readBannerFonts() {
  const read = (element) => {
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      fontWeight: style.fontWeight,
      fontSize: style.fontSize,
      fontFamily: style.fontFamily,
      letterSpacing: style.letterSpacing,
    };
  };
  return {
    label: read(bannerLabel),
    app: read(bannerApp),
    title: read(bannerTitle),
    artist: read(bannerArtist),
  };
}

function sizeBanner(appName, bannerFonts = null) {
  const key = [bannerTitle.textContent, bannerArtist.textContent, appName].join('|');
  if (key === bannerLayoutKey) return;
  bannerLayoutKey = key;
  bannerMeasure ||= document.createElement('canvas').getContext('2d');
  if (!bannerMeasure) return;
  const fonts = bannerFonts || readBannerFonts();
  const widthOf = (element, style) => {
    if (!element || !style) return 0;
    bannerMeasure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const spacing = parseFloat(style.letterSpacing) || 0;
    return bannerMeasure.measureText(element.textContent).width + Math.max(0, element.textContent.length - 1) * spacing;
  };
  const heading = widthOf(bannerLabel, fonts.label) + (appName ? Math.min(114, widthOf(bannerApp, fonts.app) + 7) + 6 : 0);
  // 52 px de carátula + 18 de ecualizador + 20 entre bloques + 28 de márgenes.
  const width = Math.ceil(Math.min(404, Math.max(310, 118 + Math.max(heading, widthOf(bannerTitle, fonts.title), widthOf(bannerArtist, fonts.artist)))));
  if (width !== lastBannerWidth) {
    lastBannerWidth = width;
    island.style.setProperty('--music-banner-width', `${width}px`);
  }
}

/** Si llega otra canción con el aviso abierto, reemplaza solo su contenido. */
function animateBannerChange() {
  cancelEffects(bannerEffects);
  if (!canAnimateMusic() || state.shape !== 'banner') return;
  bannerEl.getAnimations({ subtree: true }).forEach(effect => effect.cancel());
  exitGhosts(bannerEffects, 'banner');
  cueMusic(bannerEffects, bannerArtWrap, 'cover', { x: 0, tilt: 0 });
  // "Ahora sonando · App" se queda quieto: solo cambian título y artista.
  riseIn(bannerEffects, bannerTitle, 0);
  riseIn(bannerEffects, bannerArtist, 1);
}

/** Avisa a `listener()` cada vez que cambia algo de la música (la usa la letra). */
export function onMediaChange(listener) {
  mediaListeners.push(listener);
}

function notifyMediaChange() {
  mediaListeners.forEach((listener) => listener());
}

export function isPlaying() {
  return state.media.status === 'playing';
}

/** ¿Hay algo cargado en alguna app (sonando o en pausa)? */
export function hasTrack() {
  const { media } = state;
  return media.available === 'ok' && Boolean(media.title) && !['none', 'closed'].includes(media.status);
}

/** "Título|Artista|Álbum": para saber si cambió la canción. */
export function trackKey(media = state.media) {
  return media.title ? `${media.title}|${media.artist}|${media.album}` : '';
}

/** Posición actual en segundos, interpolada mientras suena. */
export function getMediaPosition(now = Date.now()) {
  return songPositionAt(state.media, now);
}

/** main.js nos manda el estado nuevo cada vez que algo cambia. */
function onMediaState(newState) {
  const previousKey = trackKey(state.media);
  const previousArt = mediaArt;
  const nextKey = trackKey({ ...state.media, ...newState });
  if (previousKey && nextKey && nextKey !== previousKey) captureTrackGhosts();
  const wasPlaying = isPlaying();
  const { art, ...rest } = newState;
  const next = { ...state.media, ...rest };
  state.media = { ...next, ...settleDrift(state.media, next) };
  if ('art' in newState) setMediaArt(art);
  if (wasPlaying && !isPlaying()) state.musicGraceUntil = Date.now() + MUSIC_GRACE_MS;

  const key = trackKey(state.media);
  renderMedia({ trackChanged: key !== previousKey, previousArt });
  if (isPlaying() && state.settings.musicActivity) {
    testLight('music');
    syncMusicLight({ trackChanged: key !== previousKey });
  } else {
    stopLightByName('music');
  }

  // Suena una canción que aún no hemos anunciado → aviso "Ahora suena", como
  // la isla dinámica. (Comparamos con la última anunciada y no con el estado
  // anterior porque entre canciones algunas apps pasan por "changing".)
  let replaceBanner = false;
  if (key && isPlaying() && key !== lastBannerKey) {
    lastBannerKey = key;
    if (state.initialized && state.settings.musicActivity && !state.isExpanded) {
      replaceBanner = state.shape === 'banner';
      showBanner(BANNER_MS);
    }
  }
  updateShape();
  if (replaceBanner) animateBannerChange();
  releaseTrackGhosts(); // las copias que no se animaron no se quedan en la isla
  notifyMediaChange();
}

/** Estado inicial al arrancar (lo que ya sonaba no se anuncia otra vez). */
export function loadInitialMedia(mediaState) {
  const { art, ...rest } = mediaState;
  state.media = { ...state.media, ...rest };
  setMediaArt(art);
  lastBannerKey = trackKey(state.media);
}

function setMediaArt(dataUrl) {
  mediaArt = dataUrl || null;
  for (const img of [playerArt, playerArtGlow, activityArt, bubbleArt, bannerArt]) {
    if (mediaArt) img.src = mediaArt;
    else img.removeAttribute('src');
  }
  for (const element of [playerEl, bubbleMusic, bannerEl]) element.dataset.hasArt = String(Boolean(mediaArt));
  updateMusicColors();
}

/** La carátula actual ("data URL") o null. */
export function getMediaArt() {
  return mediaArt;
}

/** Dibuja la música en la pestaña y el aviso. */
export function renderMedia({ trackChanged = false, previousArt = null } = {}) {
  const { media } = state;
  const track = hasTrack();
  const playing = isPlaying();
  const status = media.available !== 'ok' ? media.available : track ? 'ok' : 'empty';
  const [emptyTitle, emptyHint] = MEDIA_MESSAGES[status] || MEDIA_MESSAGES.empty;
  const subtitle = [media.artist, media.album].filter(Boolean).join(' — ');
  const nextBannerKey = [media.title || '', media.artist || '', media.appName || ''].join('|');
  const bannerFonts = nextBannerKey !== bannerLayoutKey ? readBannerFonts() : null;

  // Pestaña Música
  document.documentElement.dataset.musicPlaying = String(playing);
  playerEl.dataset.state = status;
  playerEl.dataset.playing = String(playing);
  playerEl.dataset.canSeek = String(media.canSeek && media.duration > 0);
  playerBar.setAttribute('aria-disabled', String(!track || !media.canSeek || media.duration <= 0));
  playerBar.tabIndex = track && media.canSeek && media.duration > 0 ? 0 : -1;
  setText(playerApp, media.appName || 'Música');
  if (playerStateLabel) setText(playerStateLabel, playing ? 'Reproduciendo' : 'En pausa');
  if (playerArtBadge) {
    playerArtBadge.hidden = !track;
    if (track) {
      const badge = resolveMediaAppBadge(media.appName);
      playerArtBadge.dataset.app = badge.app;
      playerArtBadge.title = badge.label;
      playerArtBadgeIcon?.setAttribute('href', badge.href);
    }
  }
  const waveSeed = track ? trackKey(media) : 'idle';
  if (waveSeed !== lastWaveSeed) {
    lastWaveSeed = waveSeed;
    baseWaveSamples = sampleSongWave(waveSeed);
    baseWavePath = formatSongWavePath(baseWaveSamples);
    setPlayerWavePath(baseWavePath);
  }
  syncWaveMotion();
  const titleChanged = playerTitleText.textContent !== (track ? media.title : emptyTitle);
  setText(playerTitleText, track ? media.title : emptyTitle);
  setText(playerArtist, track ? subtitle : emptyHint);
  playerTitle.title = track ? media.title : '';
  playerArtist.title = track ? subtitle : '';
  mediaToggle.dataset.running = String(playing);
  mediaToggle.setAttribute('aria-label', playing ? 'Pausar' : 'Reproducir');
  mediaToggle.disabled = !media.canPlayPause;
  mediaPrev.disabled = !media.canPrevious;
  mediaNext.disabled = !media.canNext;

  // Aviso "Ahora suena"
  setText(bannerLabel, 'Ahora sonando');
  setText(bannerApp, media.appName || '');
  bannerApp.hidden = !media.appName;
  setText(bannerTitle, media.title);
  setText(bannerArtist, media.artist);
  bannerTitle.title = media.title || '';
  bannerArtist.title = media.artist || '';
  sizeBanner(media.appName || '', bannerFonts);

  renderMediaProgress();
  if (titleChanged && isPlayerVisible()) updateTitleMarquee();
  if (trackChanged && track) animateTrackChange(previousArt);
}

/**
 * Barra de progreso y tiempos (los tiempos cambian una vez por segundo).
 * La onda interpola la posición entre avisos y solo se mueve si Música se ve.
 */
function glideOptions() {
  return {
    playing: hasTrack() && isPlaying() && state.media.duration > 0,
    visible: isPlayerVisible() && !document.hidden && !fullscreenHidden && !appPaused && !isScrubbing,
  };
}

function fractionFromPointer(event) {
  const rect = playerBar.getBoundingClientRect();
  if (rect.width <= 0) return 0;
  return Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
}

function applyDirectProgress(fraction) {
  const { duration } = state.media;
  const clamped = Math.min(1, Math.max(0, fraction));
  const translate = `${((clamped - 1) * 100).toFixed(3)}% 0`;
  if (playerFill) playerFill.style.translate = translate;
  if (playerPlayheadGlide) playerPlayheadGlide.style.translate = translate;
  const seconds = clamped * Math.max(0, duration || 0);
  playerBar.setAttribute('aria-valuemax', String(Math.max(0, duration || 0)));
  playerBar.setAttribute('aria-valuenow', String(Math.floor(seconds)));
  playerBar.setAttribute('aria-valuetext', `${formatTime(seconds)} de ${formatTime(duration || 0)}`);
  setText(playerElapsed, formatTime(seconds));
  setText(playerRemaining, duration > 0 ? `-${formatTime(duration - Math.floor(seconds))}` : '');
}

function refreshProgressGlides(now = Date.now()) {
  progressClock = now;
  try {
    barWave.refresh();
    // La ola de lo ya escuchado solo se mueve si suena, se ve y nadie arrastra.
    const waveMoving = glideOptions().playing && glideOptions().visible && !isMotionReduced();
    progressWave.sync({ moving: waveMoving });
    progressWaveBack.sync({ moving: waveMoving });
    if (!isScrubbing) {
      const opts = glideOptions();
      if (!opts.visible) {
        playheadGlide.cancel();
        if (playerPlayheadGlide) {
          const { duration } = state.media;
          const fraction = duration > 0 ? Math.min(1, Math.max(0, getMediaPosition(now) / duration)) : 0;
          playerPlayheadGlide.style.translate = `${((fraction - 1) * 100).toFixed(3)}% 0`;
        }
        return;
      }
      playheadGlide.sync(state.media, { playing: opts.playing, now });
    }
  } finally {
    progressClock = null;
  }
}

function renderMediaProgress() {
  if (isScrubbing) return;
  const now = Date.now();
  const { duration } = state.media;
  const position = getMediaPosition(now);
  refreshProgressGlides(now);
  playerBar.setAttribute('aria-valuemax', String(Math.max(0, duration)));
  playerBar.setAttribute('aria-valuenow', String(Math.floor(position)));
  playerBar.setAttribute('aria-valuetext', `${formatTime(position)} de ${formatTime(duration)}`);
  setText(playerElapsed, formatTime(position));
  setText(playerRemaining, duration > 0 ? `-${formatTime(Math.max(0, duration - Math.floor(position)))}` : '');
  syncSongProgress();
}

/**
 * Si el título no cabe, se desplaza de lado a lado (marquesina), como en
 * Apple Music. --marquee = cuánto hay que moverlo; --marquee-time, en cuánto.
 */
function updateTitleMarquee() {
  if (playerTitle.classList.contains('is-marquee')) playerTitle.classList.remove('is-marquee');
  const overflow = playerTitleText.scrollWidth - playerTitle.clientWidth;
  if (overflow <= 4) return;
  const seconds = Math.max(5, overflow / 22 + 3);
  playerTitle.style.setProperty('--marquee', `${-overflow - 12}px`);
  playerTitle.style.setProperty('--marquee-time', `${seconds.toFixed(1)}s`);
  // El tramo que se mueve dura el 64 % del ciclo: ~20 saltos por segundo (motion.css), no un dibujo por fotograma.
  playerTitle.style.setProperty('--marquee-steps', String(Math.round(seconds * 0.64 * 20)));
  playerTitle.classList.add('is-marquee');
}

/** La barra avanza una vez por segundo, solo con el panel abierto y mientras suena. */
function updateMediaTicker() {
  const closedAndSeen = state.shape === 'activity' && getActivity() === 'music' && !islandOnCanvas();
  if (!isPlaying() || (!state.isExpanded && !closedAndSeen) || document.hidden || fullscreenHidden || appPaused) {
    clearTimeout(mediaTicker);
    mediaTicker = null;
    return;
  }
  if (mediaTicker) return; // ya está en marcha

  const tick = () => {
    renderMediaProgress();
    // Esperamos justo hasta que cambie el segundo de la canción (+20 ms de margen).
    const msToNextSecond = ((1 - (getMediaPosition() % 1)) * 1000) / (state.media.rate || 1);
    mediaTicker = setTimeout(tick, msToNextSecond + 20);
  };
  tick();
}

/** Canción nueva: la carátula llega desde el lado del botón que pulsaste (o del gesto). */
function animateTrackChange(previousArt) {
  const direction = Date.now() < skipUntil ? skipDirection : 0;
  skipDirection = 0;
  artFling?.cancel(); // la carátula que salió al deslizar deja paso a la nueva
  artFling = null;
  cancelEffects(trackEffects);
  releaseOutgoingCover();
  if (!isPlayerVisible() || !canAnimateMusic()) return;
  const side = direction || 1;
  if (previousArt && mediaArt && previousArt !== mediaArt && playerArt.parentElement) {
    const oldImage = document.createElement('img');
    oldImage.className = 'player-art player-art-outgoing';
    oldImage.alt = '';
    oldImage.setAttribute('aria-hidden', 'true');
    oldImage.src = previousArt;
    playerArt.parentElement.append(oldImage);
    outgoingCover = oldImage;
    const exit = animateMediaElement(trackEffects, oldImage, [
      { opacity: 1, translate: '0 0', scale: '1', rotate: '0deg' },
      { opacity: 0, translate: `${side * -40}px -6px`, scale: '.92', rotate: `${side * -7}deg` },
    ], { duration: 265, easing: 'cubic-bezier(.29, .12, .47, 1)' });
    if (exit?.addEventListener) exit.addEventListener('finish', () => {
      if (outgoingCover === oldImage) releaseOutgoingCover();
    }, { once: true });
    else releaseOutgoingCover();
  }
  cueMusic(trackEffects, mediaArt ? playerArt : playerArtWrap, 'cover', { x: side * 36, tilt: side * 8 });
  // El texto viejo sale hacia arriba y el nuevo sube desde abajo. El botón de
  // reproducir no se toca: no cambia de estado al pasar de canción.
  exitGhosts(trackEffects, 'player', { x: direction * -6 });
  riseIn(trackEffects, playerTitle, 0, { x: direction * 8 });
  riseIn(trackEffects, playerArtist, 1, { x: direction * 5 });
}

/**
 * Los colores de la carátula (colors.js): --music-accent (el más vivo: barras,
 * progreso, ecualizador) y --art-1/2/3 (los 3 principales: degradados de
 * fondo). Las variables están registradas con @property en styles.css, así
 * que pasan de una canción a otra con suavidad.
 */
function updateMusicColors() {
  const root = document.documentElement;
  root.dataset.hasArt = String(Boolean(mediaArt));
  if (!mediaArt) {
    ['--music-accent', '--art-1', '--art-2', '--art-3'].forEach((name) => root.style.removeProperty(name));
    return;
  }
  const art = mediaArt;
  const image = new Image();
  image.onload = () => {
    if (art !== mediaArt) return; // mientras cargaba, ya cambió la carátula
    const compute = () => {
      if (art !== mediaArt) return;
      const palette = readPalette(image);
      if (!palette) return;
      whenIslandStill(() => {
        if (art !== mediaArt) return;
        root.style.setProperty('--music-accent', palette.accent);
        palette.art.forEach((color, index) => root.style.setProperty(`--art-${index + 1}`, color));
      });
    };
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(compute, { timeout: 180 });
    } else {
      setTimeout(compute, 60);
    }
  };
  image.src = art;
}

/** Al pulsar play/pausa cambiamos el botón al momento; el helper lo confirma enseguida. */
export function toggleMedia() {
  const { media } = state;
  if (!media.canPlayPause) return;
  media.position = getMediaPosition();
  media.timestamp = Date.now();
  media.drift = 0;
  media.status = isPlaying() ? 'paused' : 'playing';
  window.notch.media.toggle();
  renderMedia(); // actualiza también el movimiento de la onda
  if (isPlaying() && state.settings.musicActivity) testLight('music');
  else stopLightByName('music');
  updateShape();
  notifyMediaChange();
}

/** Siguiente (+1) o anterior (-1). */
export function skipTrack(direction) {
  skipDirection = direction;
  skipUntil = Date.now() + 4000;
  // La flecha del botón da un pequeño salto hacia su lado.
  const icon = (direction > 0 ? mediaNext : mediaPrev).querySelector('svg');
  if (isPlayerVisible()) animate(icon, [
    { translate: '0 0', scale: 1 },
    { translate: `${direction * 4}px 0`, scale: '.87 1.08', offset: .34 },
    { translate: '0 0', scale: 1 },
  ], { duration: 285 * getMotionScale(), easing: cssEasing('--spring-snappy') });
  if (direction > 0) window.notch.media.next();
  else window.notch.media.previous();
}

/** Salta al segundo indicado (barra de progreso o una línea de la letra), si la app lo permite. */
export function seekTo(seconds) {
  const { media } = state;
  if (!media.canSeek || !Number.isFinite(seconds)) return;
  media.position = media.duration > 0 ? Math.min(Math.max(seconds, 0), media.duration) : Math.max(seconds, 0);
  media.timestamp = Date.now();
  media.drift = 0;
  barWave.cancel();
  playheadGlide.cancel();
  renderMediaProgress();
  window.notch.media.seek(media.position);
  notifyMediaChange();
}

/**
 * Deslizar (swipe) para cambiar de canción, en la isla, en la burbuja o en la
 * página. En la página, la carátula sale hacia el lado del gesto y la nueva
 * entra por el otro (animateTrackChange). En compacto se desplaza el texto
 * mientras la silueta y la zona que recibe clics siguen ancladas.
 */
function swipeTrack(direction) {
  const { media } = state;
  const allowed = direction > 0 ? media.canNext : media.canPrevious;
  const expanded = isPlayerVisible();
  const target = expanded ? playerArtWrap : state.shape === 'banner' ? bannerText : document.querySelector('.activity-trailing');
  if (!allowed) {
    // La app no deja: un pequeño "no" con la cabeza.
    animate(target, [{ translate: '0 0' }, { translate: '-6px 0' }, { translate: '5px 0' }, { translate: '0 0' }], {
      duration: 270 * getMotionScale(),
      easing: 'ease-in-out',
    });
    return;
  }
  skipTrack(direction);
  artFling?.cancel();
  const fling = animate(target, [
    { opacity: 1, translate: '0 0', scale: 1 },
    { opacity: expanded ? .51 : .72, translate: `${(expanded ? -24 : -7) * direction}px 0`, scale: .95, offset: .36 },
    { opacity: 1, translate: '0 0', scale: 1 },
  ], { duration: (expanded ? 380 : 285) * getMotionScale(), easing: cssEasing('--spring-smooth') });
  artFling = fling;
  if (fling) fling.onfinish = fling.oncancel = () => { if (artFling === fling) artFling = null; };
}

/** ¿Se ve la música en la isla (o en el aviso), para poder deslizarla ahí? */
function canSwipeIsland() {
  if (state.isExpanded || !hasTrack()) return false;
  return state.shape === 'banner' || (state.shape === 'activity' && getActivity() === 'music');
}

/** El botón "Mostrar en la isla" refleja el ajuste musicActivity. */
export function renderIslandToggle() {
  const on = state.settings.musicActivity;
  mediaIsland.setAttribute('aria-pressed', String(on));
  mediaIsland.title = on ? 'Se muestra en la isla (pulsa para ocultarla)' : 'No se muestra en la isla (pulsa para mostrarla)';
  if (on && isPlaying()) testLight('music');
  else stopLightByName('music');
  renderFloatToggle();
}

/** El botón del reproductor flotante refleja el ajuste floatingPlayer. */
function renderFloatToggle() {
  if (!mediaFloat) return;
  const open = state.settings.floatingPlayer === true;
  mediaFloat.setAttribute('aria-pressed', String(open));
  mediaFloat.title = open ? 'Cerrar el reproductor flotante' : 'Abrir el reproductor flotante con letra';
}

/** El botón "Mostrar letra" refleja el ajuste lyricsVisible. */
export function renderLyricsToggle() {
  if (!mediaLyrics) return;
  const on = state.settings.lyricsVisible !== false;
  playerEl.dataset.lyricsVisible = String(on);
  mediaLyrics.setAttribute('aria-pressed', String(on));
  mediaLyrics.title = on ? 'Ocultar letra' : 'Mostrar letra';
  const lyricsEl = $('lyrics');
  if (lyricsEl) {
    lyricsEl.dataset.visible = String(on);
    lyricsEl.hidden = false; // el grid y el fundido cierran la columna sin saltar
    lyricsEl.inert = !on;
    lyricsEl.setAttribute('aria-hidden', String(!on));
  }
}

export function initMusic() {
  barWave.init();
  new ResizeObserver(updateTitleMarquee).observe(playerTitle);
  renderLyricsToggle();
  if (mediaLyrics) {
    mediaLyrics.addEventListener('click', () => {
      state.settings.lyricsVisible = !(state.settings.lyricsVisible !== false);
      renderLyricsToggle();
      if (window.notch?.saveSetting) {
        window.notch.saveSetting('lyricsVisible', state.settings.lyricsVisible);
      }
      notifyMediaChange();
    });
  }
  mediaToggle.addEventListener('click', toggleMedia);
  mediaNext.addEventListener('click', () => skipTrack(1));
  mediaPrev.addEventListener('click', () => skipTrack(-1));

  // Arrastrar el cabezal o hacer clic en la silueta → saltar al instante (drag scrubbing).
  let dragPointerId = null;
  let dragStartX = 0;
  let dragMoved = false;
  let lastFraction = 0;

  const endScrub = (event, commit) => {
    if (!isScrubbing || (event && dragPointerId !== null && event.pointerId !== dragPointerId)) return;
    isScrubbing = false;
    delete playerBar.dataset.scrubbing;
    if (event && playerBar.hasPointerCapture?.(event.pointerId)) {
      try { playerBar.releasePointerCapture(event.pointerId); } catch {}
    }
    dragPointerId = null;
    if (commit && state.media.canSeek && state.media.duration > 0) {
      ignoreClickUntil = Date.now() + 260;
      const fraction = event ? fractionFromPointer(event) : lastFraction;
      seekTo(fraction * state.media.duration);
    } else {
      renderMediaProgress();
    }
  };

  playerBar.addEventListener('pointerdown', (event) => {
    const { media } = state;
    if (event.button !== 0 || !media.canSeek || media.duration <= 0) return;
    event.preventDefault();
    dragPointerId = event.pointerId;
    dragStartX = event.clientX;
    dragMoved = false;
    isScrubbing = true;
    lastFraction = fractionFromPointer(event);
    playerBar.dataset.scrubbing = 'true';
    barWave.cancel();
    playheadGlide.cancel();
    try { playerBar.setPointerCapture?.(event.pointerId); } catch {}
    applyDirectProgress(lastFraction);
  });

  playerBar.addEventListener('pointermove', (event) => {
    if (!isScrubbing || (dragPointerId !== null && event.pointerId !== dragPointerId)) return;
    if (Math.abs(event.clientX - dragStartX) > 3) dragMoved = true;
    lastFraction = fractionFromPointer(event);
    applyDirectProgress(lastFraction);
  });

  playerBar.addEventListener('pointerup', (event) => endScrub(event, true));
  playerBar.addEventListener('pointercancel', (event) => endScrub(event, false));
  playerBar.addEventListener('lostpointercapture', (event) => endScrub(event, false));

  playerBar.addEventListener('click', (event) => {
    if (Date.now() < ignoreClickUntil) return;
    const { media } = state;
    if (!media.canSeek || media.duration <= 0) return;
    seekTo(fractionFromPointer(event) * media.duration);
  });
  playerBar.addEventListener('keydown', (event) => {
    const { media } = state;
    if (!media.canSeek || media.duration <= 0) return;
    const position = getMediaPosition();
    const seconds = { ArrowLeft: position - 5, ArrowRight: position + 5, Home: 0, End: media.duration }[event.key];
    if (seconds === undefined) return;
    event.preventDefault(); // las flechas ajustan la canción sin cambiar de pestaña
    seekTo(seconds);
  });

  // "Mostrar en la isla": se guarda en settings.json (musicActivity).
  mediaIsland.addEventListener('click', () => {
    state.settings.musicActivity = !state.settings.musicActivity;
    renderIslandToggle();
    window.notch.media.setActivity(state.settings.musicActivity);
    updateShape();
  });

  // Reproductor flotante: una ventanita con la canción y la letra que puedes arrastrar.
  mediaFloat?.addEventListener('click', async () => {
    const open = state.settings.floatingPlayer !== true;
    state.settings.floatingPlayer = open;
    renderFloatToggle();
    const result = await window.notch.media.setFloating?.(open).catch(() => null);
    if (result && typeof result.open === 'boolean') state.settings.floatingPlayer = result.open;
    renderFloatToggle();
  });

  // Deslizar para cambiar de canción: en la isla, en la burbuja y en la página.
  makeSwipeable(island, { enabled: canSwipeIsland, onSwipe: swipeTrack, moving: () => [activityEl, bannerEl] });
  makeSwipeable(bubbleMusic, {
    enabled: () => !state.isExpanded && bubbleMusic.classList.contains('is-visible') && hasTrack(),
    onSwipe: swipeTrack,
  });
  makeSwipeable(playerEl, {
    enabled: () => state.isExpanded && hasTrack(),
    onSwipe: swipeTrack,
    moving: () => [playerArtWrap],
    // Desde un botón, la barra o la letra no se arrastra (ahí se hace clic).
    ignoreDragFrom: (target) => Boolean(target.closest('button, .bar, .lyrics')),
  });

  window.notch.media.onChange(onMediaState);
  onPanelChange((expanded) => {
    syncMusicMotion();
    refreshProgressGlides();
    if (expanded) {
      renderMediaProgress();
      if (isPlayerVisible()) updateTitleMarquee();
    }
  });
  onTabChange((tab) => {
    syncMusicMotion();
    refreshProgressGlides();
    if (tab === 'music') {
      renderMediaProgress();
      updateTitleMarquee();
    }
  });
  // Cada vez que la isla cambia de forma, la barra se enciende o se apaga.
  onShapeChange(() => { updateMediaTicker(); syncMusicMotion(); refreshProgressGlides(); });
  onIslandCanvasChange(() => { syncMusicMotion(); refreshProgressGlides(); });
  document.addEventListener('visibilitychange', () => { syncMusicMotion(); refreshProgressGlides(); });
  new MutationObserver(() => { syncMusicMotion(); refreshProgressGlides(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
  window.notch.onFullscreenChange?.(hidden => { fullscreenHidden = hidden; syncMusicMotion(); refreshProgressGlides(); });
  window.notch.onPausedChange?.(paused => { appPaused = paused; syncMusicMotion(); refreshProgressGlides(); });
}
