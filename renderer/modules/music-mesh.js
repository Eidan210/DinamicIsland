// Fondo vivo de Música: cuatro manchas con los colores de la carátula que flotan
// y se mezclan despacio detrás de la tarjeta del reproductor y de la letra, como
// el fondo animado de Música en iPhone. Va con Web Animations sobre la línea de
// tiempo del documento (lo mueve el compositor, sin temporizadores), solo con la
// página Música a la vista y una canción, más lento en pausa y quieto con
// movimiento reducido.
import { state } from './state.js';
import { onShapeChange } from './island.js';
import { onPanelChange } from './panel.js';
import { getCurrentTab, onTabChange } from './tabs.js';
import { hasTrack, isPlaying, onMediaChange } from './music.js';
import { getMotionScale } from './utils.js';

const TAU = 2 * Math.PI;
const SAMPLES = 48;

// Cada mancha da una vuelta distinta (wobble entero: la vuelta cierra sin salto).
export const MESH_DRIFT = [
  { seconds: 23, phase: 0, x: 24, y: 18, spin: 36, zoom: 0.16, wobble: 2 },
  { seconds: 17, phase: 0.31, x: 20, y: 24, spin: -48, zoom: 0.2, wobble: 3 },
  { seconds: 29, phase: 0.62, x: 28, y: 16, spin: 28, zoom: 0.14, wobble: 2 },
  { seconds: 19, phase: 0.83, x: 18, y: 22, spin: -34, zoom: 0.18, wobble: 3 },
];
export const MESH_RATE = { playing: 1, paused: 0.3 };

export function meshPose({ phase, x, y, spin, zoom, wobble }, fraction) {
  const a = TAU * ((fraction % 1) + phase);
  const sin = Math.sin(a);
  return `translate(${(x * sin).toFixed(2)}%, ${(y * Math.sin(wobble * a + 1.3)).toFixed(2)}%) rotate(${(spin * sin).toFixed(2)}deg) scale(${(1 + zoom * Math.cos(a)).toFixed(4)})`;
}

let scenes = [];
let running = false;
let rate = 0;
let tracks = null;

function start(nextRate) {
  tracks ??= MESH_DRIFT.map(drift => Array.from({ length: SAMPLES + 1 }, (_, index) => ({
    transform: meshPose(drift, index / SAMPLES),
  })));
  const now = document.timeline.currentTime;
  for (const scene of scenes) {
    scene.effects = scene.blobs.map((blob, index) => {
      const drift = MESH_DRIFT[index % MESH_DRIFT.length];
      const effect = blob.animate(tracks[index % tracks.length], { duration: drift.seconds * 1000, iterations: Infinity });
      effect.playbackRate = nextRate;
      effect.currentTime = scene.elapsed + scene.offset;
      if (now !== null) effect.startTime = now - (scene.elapsed + scene.offset) / nextRate;
      return effect;
    });
    scene.element.dataset.moving = 'true';
  }
  running = true;
  rate = nextRate;
}

function stop() {
  for (const scene of scenes) {
    const time = scene.effects[0]?.currentTime;
    if (typeof time === 'number') scene.elapsed = time - scene.offset;
    scene.effects.forEach((effect, index) => {
      const drift = MESH_DRIFT[index % MESH_DRIFT.length];
      // Se queda en la última pose: al volver sigue desde ahí, sin salto.
      scene.blobs[index].style.transform = meshPose(drift, (scene.elapsed + scene.offset) / (drift.seconds * 1000));
      effect.cancel();
    });
    scene.effects = [];
    delete scene.element.dataset.moving;
  }
  running = false;
  rate = 0;
}

export function syncMusicMesh() {
  const visible = state.isExpanded && state.shape === 'expanded' && getCurrentTab() === 'music' && hasTrack();
  const motionScale = getMotionScale();
  const playing = isPlaying();
  for (const scene of scenes) {
    if (scene.element.dataset.playing !== String(playing)) scene.element.dataset.playing = String(playing);
  }
  if (!visible || !motionScale) {
    if (running) stop();
    return;
  }
  const nextRate = (playing ? MESH_RATE.playing : MESH_RATE.paused) / motionScale;
  if (!running) start(nextRate);
  else if (rate !== nextRate) {
    rate = nextRate;
    scenes.forEach(scene => scene.effects.forEach(effect => effect.updatePlaybackRate(nextRate)));
  }
}

export function initMusicMesh() {
  scenes = [...document.querySelectorAll('.music-mesh')].map((element, index) => ({
    element,
    blobs: [...element.children],
    effects: [],
    elapsed: 0,
    // La segunda tarjeta va desfasada: las dos no se mueven a la vez igual.
    offset: index * 7300,
  }));
  if (!scenes.length) return;
  onShapeChange(syncMusicMesh);
  onPanelChange(syncMusicMesh);
  onTabChange(syncMusicMesh);
  onMediaChange(syncMusicMesh);
  document.addEventListener('visibilitychange', syncMusicMesh);
  new MutationObserver(syncMusicMesh).observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-reduce-motion', 'data-animation-suspended'],
  });
  syncMusicMesh();
}
