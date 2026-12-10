// Las capas comparten la línea de tiempo del documento. Solo existe el efecto
// nativo del fondo visible y conserva su fase al salir de la página.
import { state } from './state.js';
import { onShapeChange } from './island.js';
import { onPanelChange } from './panel.js';
import { getCurrentTab, onTabChange } from './tabs.js';
import { hasTrack, isPlaying, onMediaChange } from './music.js';
import { getMotionScale } from './utils.js';

const TAU = 2 * Math.PI;
const SAMPLES = 40;
const AI_DRIFT = [
  { seconds: 13, phase: 0, x: 13, y: 14, angle: 0, sway: 8, zoom: .08 },
  { seconds: 10, phase: .24, x: 17, y: 19, angle: -24, sway: 19, zoom: .12 },
  { seconds: 14, phase: .58, x: 20, y: 15, angle: 24, sway: 17, zoom: .1 },
];
const MUSIC_DRIFT = [
  { seconds: 12, phase: .02, x: 19, y: 16, angle: 0, sway: 12, zoom: .12 },
  { seconds: 8, phase: .19, x: 17, y: 16, angle: -16, sway: 14, zoom: .13 },
  { seconds: 11, phase: .57, x: 19, y: 19, angle: 13, sway: 16, zoom: .1 },
];

let ai;
let music;
let lyrics;
let activeScene = null;

function makeScene(element, drift) {
  return element && { element, layers: [...element.children], drift, elapsed: 0, rate: 0, effects: [], tracks: null };
}

function pose({ phase, x, y, angle, sway, zoom }, fraction) {
  const a = TAU * ((fraction % 1) + phase);
  const sin = Math.sin(a);
  const cos = Math.cos(a);
  return `translate(${(x * sin).toFixed(2)}%, ${(y * cos).toFixed(2)}%) rotate(${(angle + sway * sin).toFixed(2)}deg) scale(${(1 + zoom * cos).toFixed(4)})`;
}

function stopScene(scene) {
  scene.elapsed = scene.effects[0]?.currentTime ?? scene.elapsed;
  scene.effects.forEach((effect, index) => {
    const drift = scene.drift[index];
    // Congela la última pose mientras termina el fundido de salida.
    scene.layers[index].style.transform = pose(drift, scene.elapsed / (drift.seconds * 1000));
    effect.cancel();
  });
  scene.effects = [];
  delete scene.element.dataset.moving;
}

function startScene(scene, rate) {
  scene.tracks ??= scene.drift.map(drift => Array.from({ length: SAMPLES + 1 }, (_, index) => ({
    transform: pose(drift, index / SAMPLES),
  })));
  const now = document.timeline.currentTime;
  scene.effects = scene.layers.map((layer, index) => {
    const effect = layer.animate(scene.tracks[index], {
      duration: scene.drift[index].seconds * 1000,
      iterations: Infinity,
    });
    effect.playbackRate = rate;
    effect.currentTime = scene.elapsed;
    if (now !== null) effect.startTime = now - scene.elapsed / rate;
    return effect;
  });
  scene.rate = rate;
  scene.element.dataset.moving = 'true';
}

function setScene(next, rate) {
  if (activeScene === next) {
    if (next && next.rate !== rate) {
      next.rate = rate;
      next.effects.forEach(effect => effect.updatePlaybackRate(rate));
    }
    return;
  }
  if (activeScene) stopScene(activeScene);
  activeScene = next;
  if (next) startScene(next, rate);
}

export function syncBackdrop() {
  const tab = state.isExpanded && state.shape === 'expanded' ? getCurrentTab() : '';
  const hasMusic = hasTrack();
  const playing = hasMusic && isPlaying();
  const lyricsOff = state.settings.lyricsVisible === false || lyrics?.dataset.status === 'off';
  const working = Boolean(state.chat?.busy);
  if (ai && ai.element.dataset.working !== String(working)) ai.element.dataset.working = String(working);
  if (music) {
    const solo = String(hasMusic && lyricsOff);
    if (music.element.dataset.solo !== solo) music.element.dataset.solo = solo;
    if (music.element.dataset.playing !== String(playing)) music.element.dataset.playing = String(playing);
    // Sin canción, las corrientes solo dan un toque de color: no ensucian la tarjeta vacía.
    const idle = String(!hasMusic);
    if (music.element.dataset.idle !== idle) music.element.dataset.idle = idle;
  }
  const motionScale = getMotionScale();
  const visibleScene = tab === 'ai' ? ai : tab === 'music' && hasMusic ? music : null;
  const speed = tab === 'ai' ? (working ? 1.75 : 1) : (playing ? 1.25 : .32);
  setScene(motionScale ? visibleScene : null, speed / (motionScale || 1));
}

export function initBackdrop() {
  ai = makeScene(document.querySelector('.ai-backdrop'), AI_DRIFT);
  music = makeScene(document.querySelector('.music-backdrop'), MUSIC_DRIFT);
  lyrics = document.getElementById('lyrics');
  onShapeChange(syncBackdrop);
  onPanelChange(syncBackdrop);
  onTabChange(syncBackdrop);
  onMediaChange(syncBackdrop);
  document.addEventListener('visibilitychange', syncBackdrop);
  const observer = new MutationObserver(syncBackdrop);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion', 'data-animation-suspended'] });
  const player = document.getElementById('player');
  if (player) observer.observe(player, { attributes: true, attributeFilter: ['data-lyrics-visible'] });
  if (lyrics) observer.observe(lyrics, { attributes: true, attributeFilter: ['data-status'] });
  syncBackdrop();
}
