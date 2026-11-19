// Presentation only: the existing modules continue to own data and actions.
// Entrances are finite effects (under a second) that are cancelled when the
// scene hides: no animation loop, polling, external assets or dependencies.
import { onTabChange, getCurrentTab } from './tabs.js';
import { onPanelChange } from './panel.js';
import { onMediaChange } from './music.js';
import { getSegment, onSegmentChange } from './clip-page.js';
import { state } from './state.js';
import { animate, cssEasing, getMotionScale, isMotionReduced } from './utils.js';

const sections = {
  home: 'Inicio', music: 'Música', ai: 'Inteligencia',
  focus: 'Focus', agenda: 'Agenda', clipboard: 'Portapapeles', note: 'Notas y tareas', gaming: 'Gaming',
};

// De dónde viene cada pieza al entrar (siempre acaba en su sitio).
const FROM = {
  rise: 'translateY(8px) scale(.985)',
  pop: 'scale(.9)',
  left: 'translateX(-10px) scale(.97)',
  right: 'translateX(10px)',
  fan: 'translateY(10px) scale(.98)',
};

// Qué entra en cada página y en qué orden: [selector, movimiento].
// La IA tiene su propia entrada (ai.js).
const SCENES = {
  gaming: [['.gaming-hero', 'left'], ['.gaming-metric', 'rise'], ['.gaming-insight, .gaming-tools', 'rise']],
  agenda: [['.agenda-left', 'left'], ['.agenda-center', 'rise'], ['.agenda-right', 'right']],
  home: [['.widget:not([hidden])', 'rise']],
  music: [
    ['.player-art-wrap', 'left'],
    ['.player-source, .player-title, .player-artist, .player-progress', 'rise'],
    ['.player-controls .ctrl', 'pop'],
    ['.lyrics', 'right'],
  ],
  focus: [
    ['.focus-card-head', 'rise'],
    ['.ring-wrap', 'pop'],
    ['.pomo-side > *', 'right'],
    ['.focus-presets button', 'pop'],
    ['.pomo-plan, .focus-goal', 'rise'],
    ['.links-head, .workspace-search', 'rise'],
  ],
  clipboard: [
    ['.clip-head .segmented, .clip-tools > *', 'rise'],
    ['.clip-filter-bar button', 'pop'],
    ['.clip, .file, .clip-empty > *', 'fan'],
  ],
  note: [
    ['.note-head > *', 'rise'],
    ['.note-toolbar button', 'pop'],
    ['.note-text, .note-preview, .note-foot', 'rise'],
    ['.tasks-composer > *', 'rise'],
    ['.tasks-list > li, .tasks-empty', 'right'],
  ],
};
const MAX_PIECES = 10; // Las demás piezas entran con la transición de la página.

const isShown = (element) => element.offsetWidth > 0 && element.checkVisibility?.({ visibilityProperty: true }) !== false;

export function initStudio() {
  const section = document.getElementById('panel-section');
  const greeting = document.getElementById('home-greeting');
  const effects = new Map();
  let revealFrame = 0;
  let trackKey = '';
  function cancel() {
    cancelAnimationFrame(revealFrame);revealFrame = 0;
    for (const effect of effects.values()) effect.cancel();
    effects.clear();
  }
  function play(element, keyframes, options) {
    effects.get(element)?.cancel();
    const effect = animate(element, keyframes, options);
    if (!effect) return;
    effects.set(element, effect);
    effect.onfinish = effect.oncancel = () => { if (effects.get(element) === effect) effects.delete(element); };
  }
  function reveal(view, scene) {
    const scale = getMotionScale();
    const spring = cssEasing('--ease-coucou');
    let index = 0;
    for (const [selector, move] of scene) {
      for (const element of view.querySelectorAll(selector)) {
        if (index >= MAX_PIECES) return;
        if (!isShown(element)) continue;
        play(element, [{ opacity: .6, transform: FROM[move] }, { opacity: 1, transform: 'none' }], {
          duration: (move === 'rise' || move === 'right' ? 220 : 280) * scale,
          delay: Math.min(index * 18, 110) * scale,
          easing: move === 'rise' || move === 'right' ? 'cubic-bezier(.18,.85,.22,1.04)' : spring,
          fill: 'backwards',
        });
        index++;
      }
    }
  }
  /** Los anillos se dibujan desde vacío hasta su valor. */
  function drawRings(view) {
    const scale = getMotionScale();
    for (const ring of view.querySelectorAll('.ring-progress')) {
      // Pomodoro owns its progress; a second entrance animation can override a reset.
      if (ring.classList.contains('is-empty') || ring.closest('#pomodoro, #home-focus')) continue;
      if (!isShown(ring.closest('.widget, .ring-wrap') || ring)) continue;
      play(ring, [{ strokeDashoffset: 100 }, { strokeDashoffset: getComputedStyle(ring).strokeDashoffset }], {
        duration: 420 * scale, delay: 60 * scale, easing: cssEasing('--ease-out'), fill: 'backwards',
      });
    }
  }
  function enter() {
    cancel();
    if (!state.isExpanded || document.hidden || isMotionReduced()) return;
    revealFrame = requestAnimationFrame(() => {
      revealFrame = 0;
      const name = getCurrentTab();
      const view = document.querySelector(`.view[data-view="${name}"]`);
      if (!SCENES[name] || !view) return;
      reveal(view, SCENES[name]);
      if (name === 'home' || name === 'focus') drawRings(view);
    });
  }
  function swapTitle(name) {
    section.textContent = name === 'clipboard' && getSegment() === 'files' ? 'Bandeja de archivos' : sections[name] || 'Tu espacio';
    if (!state.isExpanded || isMotionReduced()) return;
    play(name === 'home' ? greeting : section, [{ opacity: .55, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], {
      duration: 190 * getMotionScale(), easing: cssEasing('--ease-out'),
    });
  }
  onTabChange(name => { enter();swapTitle(name); }); // enter() cancela lo anterior: el título va después
  onSegmentChange(() => { if (getCurrentTab() === 'clipboard') swapTitle('clipboard'); });
  onPanelChange(enter);
  onMediaChange(() => {
    const key = `${state.media.title}|${state.media.artist}`;
    if (key === trackKey) return;
    trackKey = key;
    if (getCurrentTab() === 'music') enter();
  });
  document.getElementById('music-airpods')?.addEventListener('click', event => {
    event.stopPropagation();document.getElementById('airpods-button').click();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  window.notch.onFullscreenChange?.(hidden => { if (hidden) cancel(); });
  window.notch.onPausedChange?.(paused => { if (paused) cancel(); });
  new MutationObserver(() => { if (isMotionReduced()) cancel(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
}
