// The selected view and its content groups share the handoff scheduled by tabs.
import { onTabChange, getCurrentTab } from './tabs.js';
import { onPanelChange } from './panel.js';
import { getSegment, onSegmentChange } from './clip-page.js';
import { state } from './state.js';
import { createMotionGroup, getMotionScale } from './utils.js';
import { planPanelPiece } from './panel-motion.js';

const sections = {
  home: 'Inicio', music: 'Música', ai: 'Inteligencia',
  focus: 'Focus', agenda: 'Agenda', clipboard: 'Portapapeles', note: 'Notas y tareas', gaming: 'Gaming',
};

const arrival = {
  down: { opacity: .44, y: -16, scaleY: .92 },
  up: { opacity: .34, y: 19, scaleY: .93 },
  left: { opacity: .42, x: -29, y: 7, scaleX: .955, scaleY: .97 },
  right: { opacity: .42, x: 29, y: 7, scaleX: .955, scaleY: .97 },
  dial: { opacity: .29, y: 21, scaleX: .85, scaleY: .89 },
  case: { opacity: .37, y: 15, scaleX: .96, scaleY: .88 },
};

// Reuse the same small set of tracks across all pages. Long lists are one
// composited group, so switching to a page with many rows costs the same.
const tracks = Object.fromEntries(Object.entries(arrival).map(([name, pose]) => [
  name, planPanelPiece(pose, name === 'dial' ? { response: .41, damping: .71, duration: 435 } : undefined),
]));
const titleTrack = planPanelPiece({ opacity: .31, y: -9, scaleX: .97, scaleY: .94 }, { response: .26, damping: .74, duration: 275 });

const scenes = {
  home: [
    ['.coucou-hero-card', 'down'],
    ['.widgets', 'case'],
    ['.coucou-pills-card', 'right'],
  ],
  music: [
    ['.player-art-wrap', 'dial'],
    ['.player-info', 'left'],
    ['.lyrics', 'right'],
    ['.player-transport, .player-options', 'up'],
  ],
  ai: [
    ['.ai-head', 'down'],
    ['.ai-sessions-body, .ai-chat-body', 'case'],
  ],
  focus: [
    ['.ring-wrap', 'dial'],
    ['.pomo-side', 'right'],
    ['.focus-presets, .focus-session-plan, .focus-goal', 'up'],
    ['.links', 'right'],
  ],
  agenda: [
    ['.agenda-center', 'down'],
    ['.agenda-left', 'left'],
    ['.agenda-right', 'right'],
  ],
  clipboard: [
    ['.clip-head', 'down'],
    ['.clip-panes', 'case'],
  ],
  note: [
    ['.note-head', 'down'],
    ['.note-panes', 'case'],
  ],
  gaming: [
    ['.gaming-hero', 'left'],
    ['.gaming-telemetry-head', 'right'],
    ['.gaming-metrics', 'case'],
    ['.gaming-insight, .gaming-tools', 'up'],
  ],
};

const isShown = (element) => element?.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true });
// Con el panel dibujado en el lienzo (la isla nueva), el HTML de atrás no se ve: animarlo solo
// obligaba al navegador a medir toda la página en cada cambio de pestaña (se sentía lento).
const drawnOnCanvas = () => document.getElementById('island')?.dataset.michiCanvas === 'on';

export function initStudio() {
  const section = document.getElementById('panel-section');
  const sectionLabel = section.firstChild;
  const greeting = document.getElementById('home-greeting');
  const effects = createMotionGroup();
  let revealFrame = null;
  function cancel() {
    if (revealFrame !== null) cancelAnimationFrame(revealFrame);
    revealFrame = null;
    effects.cancel();
  }
  function play(element, track, delay, scale) {
    effects.play(element, track.keyframes, { duration: track.duration * scale, delay, fill: 'backwards' });
  }
  function enter(handoff) {
    cancel();
    if (!state.isExpanded || !getMotionScale() || handoff?.returning || drawnOnCanvas()) return;
    const start = performance.now();
    revealFrame = requestAnimationFrame(now => {
      revealFrame = null;
      const scale = getMotionScale();
      if (!scale || !state.isExpanded) return;
      const name = getCurrentTab();
      const view = document.querySelector(`.view[data-view="${name}"]`);
      if (!view || !scenes[name]) return;
      const groups = handoff?.direction < 0 ? scenes[name].slice().reverse() : scenes[name];
      const parties = groups.flatMap(([selector, pose], index) => [...view.querySelectorAll(selector)]
        .filter(isShown).map(element => ({ element, track: tracks[pose], delay: 40 + index * 28 })));
      const lead = handoff?.delay ?? 112;
      const elapsed = Math.max(0, now - start);
      for (const { element, track, delay } of parties) {
        play(element, track, Math.max(0, (lead + delay) * scale - elapsed), scale);
      }
    });
  }
  function swapTitle(name) {
    const title = name === 'clipboard' && getSegment() === 'files' ? 'Bandeja de archivos' : sections[name] || 'Tu espacio';
    if (sectionLabel.data !== title) sectionLabel.data = title;
    const scale = getMotionScale();
    if (!state.isExpanded || !scale || drawnOnCanvas()) return;
    const heading = name === 'home' ? greeting : section;
    if (!isShown(heading)) return;
    play(heading, titleTrack, 0, scale);
  }
  onTabChange((name, _previous, handoff) => { enter(handoff); swapTitle(name); });
  onSegmentChange(() => { if (getCurrentTab() === 'clipboard') swapTitle('clipboard'); });
  onPanelChange(expanded => expanded ? enter() : cancel());
  document.getElementById('music-airpods')?.addEventListener('click', event => {
    event.stopPropagation();document.getElementById('airpods-button').click();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  window.notch.onFullscreenChange?.(hidden => { if (hidden) cancel(); });
  window.notch.onPausedChange?.(paused => { if (paused) cancel(); });
  new MutationObserver(() => { if (!getMotionScale()) cancel(); }).observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-reduce-motion', 'data-animations', 'data-animation-suspended'],
  });
}
